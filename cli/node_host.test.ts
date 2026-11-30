/**
 * Node.js 版のホスト `definy.node-host-script` (docs/raspberry-pi.md) のテスト.
 * seed の文字列を host.mjs に書いて別のプロセスで動かし, 手元の definy サーバーの `definy_run_io` から
 * `definy.deploy-node-host` で HTTP でデプロイし, `definy.replace-node-host` で置き換えられること.
 * `definy.handle-event-service` でデプロイしたホストが, 決めたアカウントの署名済みイベントを `definy_push` で受け付けること (docs/fly-io.md).
 * data-dir に `account.json` があると, その鍵で署名する手元の definy サーバーになり, localhost の安全を確かめ,
 * `secrets.json` のシークレットで I/O をするプログラム (`definy_run_io`) を動かせること (docs/local-server.md)
 */
import { spawn, type ChildProcess } from "node:child_process";
import { request as httpRequest } from "node:http";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { generateAccountCredentials } from "../src/auth.ts";
import { loadSeedModule } from "../src/seed_parts.ts";
import { startLocalServer, type LocalServer } from "./serve.ts";

const workDir = await mkdtemp(join(tmpdir(), "definy-node-host-test-"));
afterAll(() => rm(workDir, { recursive: true, force: true }));

/** seed の文字列のパーツ (`definy.<name>`) の値 */
async function seedString(name: string): Promise<string> {
  const part = (await loadSeedModule("definy")).parts.find(
    (p) => p.name === name,
  );
  return (part!.expression as { readonly "#string": string })["#string"];
}

/** host.mjs を動かし, 待ち受けたポートを返す */
async function startHost(
  hostPath: string,
  dataDir: string,
  extraArgs: ReadonlyArray<string> = [],
): Promise<{ readonly origin: string; readonly child: ChildProcess }> {
  const child = spawn(
    process.execPath,
    [hostPath, "--port", "0", "--data-dir", dataDir, ...extraArgs],
    { stdio: ["ignore", "pipe", "inherit"] },
  );
  const origin = await new Promise<string>((resolve, reject) => {
    let output = "";
    child.stdout!.on("data", (chunk: Buffer) => {
      output += chunk.toString();
      const match = /on (http:\/\/127\.0\.0\.1:\d+)/.exec(output);
      if (match) resolve(match[1]!);
    });
    child.once("exit", (code) =>
      reject(new Error(`the host exited (${code}): ${output}`)),
    );
  });
  return { origin, child };
}

/** fetch では変えられない Host ヘッダーを付けて GET し, ステータスを返す */
function getWithHost(origin: string, host: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const request = httpRequest(
      origin + "/",
      { headers: { Host: host } },
      (response) => {
        response.resume();
        resolve(response.statusCode ?? 0);
      },
    );
    request.once("error", reject);
    request.end();
  });
}

/** 手元のサーバーの MCP のツールを呼び, 最初のテキストを返す */
async function callTool(
  server: LocalServer,
  name: string,
  args: Record<string, unknown>,
): Promise<string> {
  const response = await fetch(server.origin + "/mcp", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${server.token}`,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name, arguments: args },
    }),
  });
  return (
    (await response.json()) as {
      readonly result: {
        readonly content: ReadonlyArray<{ readonly text: string }>;
      };
    }
  ).result.content[0]!.text;
}

/** ホストの `deploy-token` を手元のサーバーのシークレット `node-host-test-token` に入れる */
async function writeHostTokenSecret(
  serverData: string,
  hostData: string,
  origin: string,
): Promise<void> {
  const { mkdir } = await import("node:fs/promises");
  await mkdir(serverData, { recursive: true });
  const token = (await readFile(join(hostData, "deploy-token"), "utf8")).trim();
  await writeFile(
    join(serverData, "secrets.json"),
    JSON.stringify({
      "node-host-test-token": {
        label: "test",
        value: token,
        allowedUrlPrefixes: [origin + "/"],
        updatedMs: 0,
      },
    }),
    { mode: 0o600 },
  );
}

describe("Node.js 版のホスト (definy.node-host-script)", () => {
  it("HTTP でデプロイしたものを動かし, ホスト自身も置き換えられる", async () => {
    const hostPath = join(workDir, "host.mjs");
    const hostData = join(workDir, "host-data");
    const script = await seedString("node-host-script");
    await writeFile(hostPath, script);
    let host = await startHost(hostPath, hostData);
    try {
      expect((await fetch(host.origin + "/")).status).toBe(503);
      const token = (
        await readFile(join(hostData, "deploy-token"), "utf8")
      ).trim();
      expect((await fetch(host.origin + "/__definy/status")).status).toBe(401);

      // 手元のサーバーのシークレットに, ホストのトークンを入れておく
      const serverData = join(workDir, "server-data");
      await writeHostTokenSecret(serverData, hostData, host.origin);
      const server = await startLocalServer({ dataDir: serverData, port: 0 });
      try {
        const runIo = (expression: string) =>
          callTool(server, "definy_run_io", { expression, project: "definy" });
        const secret = `secret("node-host-test-token", "test", [${JSON.stringify(host.origin + "/")}])`;
        const deploy = (text: string) =>
          runIo(`@definy.deploy-node-host(
  url: ${JSON.stringify(host.origin)},
  api_token: ${secret},
  cron: "* * * * *",
  handler: quote({
    fetch: fn(request$0) =>
      #done<@definy.service-io>(#respond({
        status: 200,
        headers: [{name: "content-type", value: "text/plain; charset=utf-8"}],
        body: #text<@definy.http-body>(@core.string-concat(left: ${JSON.stringify(text)}, right: $0.path))
      })),
    scheduled: fn(time_ms$1) =>
      #done<@definy.service-io>(#respond({status: 200, headers: [], body: #text<@definy.http-body>("")}))
  })
)`);

        expect(await deploy("first ")).toContain("done: デプロイしました");
        expect(await (await fetch(host.origin + "/a")).text()).toBe("first /a");
        expect(await deploy("second ")).toContain("done: デプロイしました");
        expect(await (await fetch(host.origin + "/b")).text()).toBe(
          "second /b",
        );

        const admin = (path: string, method: string) =>
          fetch(host.origin + path, {
            method,
            headers: { Authorization: `Bearer ${token}` },
          });
        expect((await admin("/__definy/rollback", "POST")).status).toBe(200);
        expect(await (await fetch(host.origin + "/c")).text()).toBe("first /c");
        const status = (await (
          await admin("/__definy/status", "GET")
        ).json()) as {
          readonly deployments: ReadonlyArray<string>;
          readonly cron: string;
        };
        expect(status.deployments.length).toBe(2);
        expect(status.cron).toBe("* * * * *");

        // 置き換えは新しい JS を確かめてから終了する (systemd などが起動し直す)
        const exited = new Promise<number | null>((resolve) =>
          host.child.once("exit", resolve),
        );
        expect(
          await runIo(
            `@definy.replace-node-host(url: ${JSON.stringify(host.origin)}, api_token: ${secret})`,
          ),
        ).toContain("done: ホストを置き換えました");
        expect(await exited).toBe(0);
        expect(await readFile(hostPath, "utf8")).toBe(script);
        expect(await readFile(join(workDir, "host.prev.mjs"), "utf8")).toBe(
          script,
        );

        // 起動し直しても, 前のデプロイ (戻したもの) のまま動く
        host = await startHost(hostPath, hostData);
        expect(await (await fetch(host.origin + "/d")).text()).toBe("first /d");
      } finally {
        await server.close();
      }
    } finally {
      host.child.kill();
    }
  }, 300_000);

  it("definy.handle-event-service でデプロイすると, 決めたアカウントの署名済みイベントを push で受け付ける", async () => {
    const hostPath = join(workDir, "accept-host.mjs");
    const hostData = join(workDir, "accept-host-data");
    await writeFile(hostPath, await seedString("node-host-script"));
    const host = await startHost(hostPath, hostData);
    const ownerData = join(workDir, "owner-data");
    await writeHostTokenSecret(ownerData, hostData, host.origin);
    const owner = await startLocalServer({
      dataDir: ownerData,
      port: 0,
      accountName: "owner",
    });
    const other = await startLocalServer({
      dataDir: join(workDir, "other-data"),
      port: 0,
      accountName: "other",
    });
    try {
      const rpc = async (method: string, body: unknown) => {
        const response = await fetch(
          `${host.origin}/definy.v1.EventService/${method}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          },
        );
        return {
          status: response.status,
          json: (await response.json()) as Record<string, unknown>,
        };
      };
      expect(
        await callTool(owner, "definy_run_io", {
          project: "definy",
          expression: `@definy.deploy-node-host(
  url: ${JSON.stringify(host.origin)},
  api_token: secret("node-host-test-token", "test", [${JSON.stringify(host.origin + "/")}]),
  cron: "0 0 1 1 *",
  handler: quote({
    fetch: fn(request$0) =>
      @definy.handle-event-service(
        request: $0,
        accept_accounts: [${JSON.stringify(owner.account.accountId)}],
        otherwise: fn() =>
          #done<@definy.service-io>(#respond({status: 200, headers: [], body: #text<@definy.http-body>("page")}))
      ),
    scheduled: fn(time_ms$1) =>
      #done<@definy.service-io>(#respond({status: 200, headers: [], body: #text<@definy.http-body>("")}))
  })
)`,
        }),
      ).toContain("done: デプロイしました");
      expect(await (await fetch(host.origin + "/")).text()).toBe("page");

      // 決めたアカウントのイベント (アカウントの作成と 2 つのコミット) は, 足りない中身も一緒に入る
      // (このホストは写しではなく core を持たないので, core を使わないパーツにする)
      await callTool(owner, "definy_create_project", { project: "accepted" });
      expect(
        await callTool(owner, "definy_commit_parts", {
          project: "accepted",
          branch: "main",
          message: "answer",
          changes: [
            { part: "accepted.answer", type: "Number", expression: "42" },
            {
              part: "accepted.greeting",
              type: "String",
              expression: '"hello"',
            },
          ],
        }),
      ).toContain("Committed 2 part changes");
      expect(
        await callTool(owner, "definy_push", { remote: host.origin }),
      ).toBe(`Pushed 3 of 3 events (${host.origin})`);
      const branches = await rpc("GetProjectBranches", {});
      expect(branches.json["branches"]).toMatchObject([
        { projectName: "accepted", branch: "main", commitCount: 2 },
      ]);

      // 他のアカウントのイベントは断る
      await callTool(other, "definy_create_project", { project: "rejected" });
      const rejected = await callTool(other, "definy_push", {
        remote: host.origin,
      });
      expect(rejected).toContain("Pushed 0 of 2 events");
      expect(rejected).toContain("permission_denied");

      // SubmitEvent で許されていない中身は入れない
      const upload = await rpc("UploadContent", {
        items: [
          {
            contentHash: "47DEQpj8HBSa-_TImW-5JCeuQeRkm5NMpJWZG3hSuFU",
            contentBytes: "",
          },
        ],
      });
      expect(upload.status).toBe(403);
      expect(upload.json["code"]).toBe("permission_denied");
      expect((await rpc("NotAMethod", {})).status).toBe(404);
    } finally {
      await owner.close();
      await other.close();
      host.child.kill();
    }
  }, 300_000);
  it("data-dir に account.json があると, その鍵で署名する手元のサーバーになり, localhost の安全を確かめる", async () => {
    const hostPath = join(workDir, "local-host.mjs");
    const hostData = join(workDir, "local-host-data");
    const { mkdir } = await import("node:fs/promises");
    await mkdir(hostData, { recursive: true });
    const account = await generateAccountCredentials("local-host");
    await writeFile(
      join(hostData, "account.json"),
      JSON.stringify({
        accountName: account.accountName,
        secretKeyBase64: account.secretKeyBase64,
      }),
      { mode: 0o600 },
    );
    await writeFile(hostPath, await seedString("node-host-script"));

    // 鍵を持つホストは 127.0.0.1 の外では待ち受けない
    const refused = spawn(
      process.execPath,
      [hostPath, "--port", "0", "--listen", "0.0.0.0", "--data-dir", hostData],
      { stdio: "ignore" },
    );
    expect(
      await new Promise<number | null>((resolve) =>
        refused.once("exit", resolve),
      ),
    ).toBe(1);

    // 公開サーバーのリリースは取ってこない (下の別のテスト)
    const host = await startHost(hostPath, hostData, ["--no-release"]);
    const deployerData = join(workDir, "deployer-data");
    await writeHostTokenSecret(deployerData, hostData, host.origin);
    const deployer = await startLocalServer({
      dataDir: deployerData,
      port: 0,
    });
    try {
      expect(
        await callTool(deployer, "definy_run_io", {
          project: "definy",
          expression: `@definy.deploy-node-host(
  url: ${JSON.stringify(host.origin)},
  api_token: secret("node-host-test-token", "test", [${JSON.stringify(host.origin + "/")}]),
  cron: "0 0 1 1 *",
  handler: quote({
    fetch: fn(request$0) =>
      @definy.handle-request(request: $0),
    scheduled: fn(time_ms$1) =>
      #done<@definy.service-io>(#respond({status: 200, headers: [], body: #text<@definy.http-body>("")}))
  })
)`,
        }),
      ).toContain("done: デプロイしました");

      const token = (
        await readFile(join(hostData, "mcp-token"), "utf8")
      ).trim();
      const mcp = async (name: string, args: unknown, bearer = token) =>
        await fetch(host.origin + "/mcp", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json, text/event-stream",
            Authorization: `Bearer ${bearer}`,
          },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            method: "tools/call",
            params: { name, arguments: args },
          }),
        });
      const text = async (name: string, args: unknown) =>
        (
          (await (await mcp(name, args)).json()) as {
            readonly result: {
              readonly content: ReadonlyArray<{ readonly text: string }>;
            };
          }
        ).result.content[0]!.text;

      // /mcp はトークンが要る. Host と Origin は 127.0.0.1 と localhost だけ
      expect((await mcp("definy_whoami", {}, "wrong")).status).toBe(401);
      expect(await getWithHost(host.origin, "evil.example")).toBe(403);
      expect(
        (
          await fetch(host.origin + "/healthz", {
            headers: { Origin: "http://evil.example" },
          })
        ).status,
      ).toBe(403);
      const health = await fetch(host.origin + "/healthz");
      expect(await health.json()).toMatchObject({ storage: "node-sqlite" });

      // ブラウザの外からの書き込み (Origin もトークンも無い) は断る
      const branches = (headers: Record<string, string>) =>
        fetch(host.origin + "/definy.v1.EventService/GetProjectBranches", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...headers },
          body: "{}",
        });
      expect((await branches({})).status).toBe(403);
      expect((await branches({ Origin: host.origin })).status).toBe(200);

      // account.json の鍵で署名してコミットし (アカウントの作成も入れて 3 つのイベント), 式も実行できる
      // (このホストは写しではなく core を持たないので, core を使わないパーツにする)
      expect(await text("definy_whoami", {})).toContain(account.accountId);
      await text("definy_create_project", { project: "mine" });
      expect(
        await text("definy_commit_parts", {
          project: "mine",
          branch: "main",
          changes: [{ part: "mine.answer", type: "Number", expression: "42" }],
        }),
      ).toContain("Committed 1 part changes");
      expect(
        await text("definy_run_expression", {
          project: "mine",
          expression: "@mine.answer",
        }),
      ).toBe("42");
      expect(await text("definy_push", { remote: deployer.origin })).toBe(
        `Pushed 3 of 3 events (${deployer.origin})`,
      );

      // I/O をするプログラム (run_wasi_io) も動かす. シークレットは data-dir/secrets.json の値を送る直前に入れる.
      // ここでは自分のデプロイのトークンで自分自身にデプロイし直す (TS のサーバーが要らない).
      // このホストのストアは空から始まるので, deploy-node-host などを使うために definy を pull しておく
      expect(await text("definy_pull", { remote: deployer.origin })).toMatch(
        /^Pulled \d+ of \d+ events/,
      );
      const deployToken = (
        await readFile(join(hostData, "deploy-token"), "utf8")
      ).trim();
      await writeFile(
        join(hostData, "secrets.json"),
        JSON.stringify({
          "self-deploy": {
            label: "self",
            value: deployToken,
            allowedUrlPrefixes: [host.origin + "/"],
            updatedMs: 0,
          },
        }),
        { mode: 0o600 },
      );
      const selfDeploy = (url: string) => `@definy.deploy-node-host(
  url: ${JSON.stringify(url)},
  api_token: secret("self-deploy", "self", [${JSON.stringify(host.origin + "/")}]),
  cron: "0 0 1 1 *",
  handler: quote({
    fetch: fn(request$0) =>
      match @core.equal(left: $0.path, right: "/hello") {
        true =>
          #done<@definy.service-io>(#respond({status: 200, headers: [], body: #text<@definy.http-body>("deployed by itself")})),
        false =>
          @definy.handle-request(request: $0)
      },
    scheduled: fn(time_ms$1) =>
      #done<@definy.service-io>(#respond({status: 200, headers: [], body: #text<@definy.http-body>("")}))
  })
)`;
      expect(
        await text("definy_run_io", {
          project: "definy",
          expression: selfDeploy(host.origin),
        }),
      ).toContain("done: デプロイしました");
      expect(await (await fetch(host.origin + "/hello")).text()).toBe(
        "deployed by itself",
      );
      // 送ってよい宛先でなければシークレットを入れずに止める
      expect(
        await text("definy_run_io", {
          project: "definy",
          expression: selfDeploy(deployer.origin),
        }),
      ).toContain("シークレット「self」は");
    } finally {
      await deployer.close();
      host.child.kill();
    }
  }, 300_000);

  it("手元のサーバーは, 起動するとリリース (host-release の main) を署名とハッシュを確かめてデプロイする", async () => {
    const publisher = await startLocalServer({
      dataDir: join(workDir, "publisher-data"),
      port: 0,
      accountName: "publisher",
    });
    try {
      // リリースを作る: 土台の JS, コンパイルした app.wasm, cron, host.js を host-release の main にコミットする.
      // リリースの host.js は今のものと違うので, 起動した host.js は自分を置き換えて起動し直す
      const releaseHostScript =
        (await seedString("node-host-script")) + "\n// the next host\n";
      await callTool(publisher, "definy_create_project", {
        project: "host-release",
      });
      const wasm = await callTool(publisher, "definy_compile_expression", {
        project: "definy",
        expression: `{
  fetch: fn(request$0) =>
    @definy.handle-request(request: $0),
  scheduled: fn(time_ms$1) =>
    #done<@definy.service-io>(#respond({status: 200, headers: [], body: #text<@definy.http-body>("")}))
}`,
      });
      expect(
        await callTool(publisher, "definy_commit_parts", {
          project: "host-release",
          branch: "main",
          changes: [
            {
              part: "host-release.runtime-script",
              type: "String",
              expression: JSON.stringify(
                await seedString("cloudflare-service-runtime-script"),
              ),
            },
            {
              part: "host-release.app-wasm-base64",
              type: "String",
              expression: JSON.stringify(wasm),
            },
            {
              part: "host-release.cron",
              type: "String",
              expression: JSON.stringify("0 0 1 1 *"),
            },
            {
              part: "host-release.host-script",
              type: "String",
              expression: JSON.stringify(releaseHostScript),
            },
          ],
        }),
      ).toContain("Committed 4 part changes");

      const hostPath = join(workDir, "release-host.mjs");
      await writeFile(hostPath, await seedString("node-host-script"));
      const startWithRelease = async (name: string, releaseAccount: string) => {
        const { mkdir } = await import("node:fs/promises");
        const dataDir = join(workDir, name);
        await mkdir(dataDir, { recursive: true });
        const account = await generateAccountCredentials(name);
        await writeFile(
          join(dataDir, "account.json"),
          JSON.stringify({
            accountName: account.accountName,
            secretKeyBase64: account.secretKeyBase64,
          }),
          { mode: 0o600 },
        );
        const host = await startHost(hostPath, dataDir, [
          "--release-from",
          publisher.origin,
          "--release-account",
          releaseAccount,
        ]);
        const deployToken = (
          await readFile(join(dataDir, "deploy-token"), "utf8")
        ).trim();
        const status = (await (
          await fetch(host.origin + "/__definy/status", {
            headers: { Authorization: `Bearer ${deployToken}` },
          })
        ).json()) as { readonly release: unknown; readonly cron: unknown };
        return { host, status };
      };

      // 決めたアカウントのリリースなら, 空の data-dir でも起動するだけで動く
      const trusted = await startWithRelease(
        "release-trusted",
        publisher.account.accountId,
      );
      try {
        expect(trusted.status.cron).toBe("0 0 1 1 *");
        expect(trusted.status.release).toMatchObject({
          from: publisher.origin,
        });
        expect(
          await (await fetch(trusted.host.origin + "/healthz")).json(),
        ).toMatchObject({ status: "ok", storage: "node-sqlite" });
        expect(await readFile(hostPath, "utf8")).toBe(releaseHostScript);
        expect(
          await readFile(join(workDir, "release-host.prev.mjs"), "utf8"),
        ).toBe(await seedString("node-host-script"));
      } finally {
        trusted.host.child.kill();
      }

      // 別のアカウントの署名なら入れない
      await writeFile(hostPath, await seedString("node-host-script"));
      const other = await generateAccountCredentials("other");
      const untrusted = await startWithRelease(
        "release-untrusted",
        other.accountId,
      );
      try {
        expect(untrusted.status.release).toBeNull();
        expect((await fetch(untrusted.host.origin + "/healthz")).status).toBe(
          503,
        );
      } finally {
        untrusted.host.child.kill();
      }
    } finally {
      await publisher.close();
    }
  }, 300_000);
});
