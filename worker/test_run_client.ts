/**
 * テスト用の `RunService` のクライアント (docs/run-location.md). React の UI (src/wasi_io_browser.ts) が使っていたものを,
 * UI を削除したあとも Worker と手元のサーバーの `RunService` を確かめるためにテストに移した
 */
import type { AccountCredentials } from "../src/auth.ts";
import { bytesToBase64 } from "../src/base64.ts";
import { encodeCborItem } from "../src/cbor.ts";
import { createRpcAuthorization } from "../src/rpc_auth.ts";

export const RUN_OPTIONS_PATH = "/definy.v1.RunService/GetRunOptions";
export const RUN_IO_PATH = "/definy.v1.RunService/RunIo";

/** サーバーで動かすプログラム (コンパイルした Wasm と, 実行時に要るパーツの式) */
export type ServerRunProgram = {
  readonly wasm: Uint8Array;
  readonly parts: ReadonlyArray<{
    readonly id: string;
    readonly expression: unknown;
  }>;
};

/** サーバーで動かした結果 */
export type ServerRunResult = {
  readonly ok: boolean;
  readonly message: string;
  readonly steps: ReadonlyArray<string>;
};

/** 署名付きで JSON の RPC を送る */
async function signedRpc(
  path: string,
  request: unknown,
  credentials: AccountCredentials | null,
  fetchFn: typeof fetch,
): Promise<Response> {
  const body = JSON.stringify(request);
  return await fetchFn(path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(credentials === null
        ? {}
        : {
            Authorization: await createRpcAuthorization(
              credentials,
              "POST",
              path,
              body,
            ),
          }),
    },
    body,
  });
}

/** `RunService/GetRunOptions` の応答 */
export type RunOptions = {
  /** このアカウントがサーバーの管理者 (`DEFINY_ADMIN_ACCOUNT_IDS`) か */
  readonly administrator: boolean;
  /** サーバーがプログラムを実行できるか (Node.js の definy サーバーだけ. Cloudflare Workers はできない) */
  readonly serverRun: boolean;
};

/**
 * このアカウントがどこでプログラムを動かせるか (`RunService/GetRunOptions`). `credentials` が `null` なら署名しない.
 * 聞けなければどちらも false
 */
export async function fetchRunOptions(
  credentials: AccountCredentials | null,
  fetchFn: typeof fetch = fetch,
): Promise<RunOptions> {
  try {
    const response = await signedRpc(
      RUN_OPTIONS_PATH,
      {},
      credentials,
      fetchFn,
    );
    if (!response.ok) {
      return { administrator: false, serverRun: false };
    }
    const json = (await response.json()) as Partial<RunOptions>;
    return {
      administrator: json.administrator === true,
      serverRun: json.serverRun === true,
    };
  } catch {
    return { administrator: false, serverRun: false };
  }
}

/**
 * コンパイルした `wasi.io` のプログラムをサーバーで最後まで動かす (`RunService/RunIo`. 管理者だけ).
 * パーツの式はストアの中身と同じ CBOR (Base64) で送る. サーバーに断られたときも `ok: false` の結果にする
 */
export async function runIoOnServer(
  program: ServerRunProgram,
  credentials: AccountCredentials,
  fetchFn: typeof fetch = fetch,
): Promise<ServerRunResult> {
  try {
    const response = await signedRpc(
      RUN_IO_PATH,
      {
        wasmBase64: bytesToBase64(program.wasm),
        parts: program.parts.map((part) => ({
          id: part.id,
          cbor: bytesToBase64(encodeCborItem(part.expression)),
        })),
      },
      credentials,
      fetchFn,
    );
    if (!response.ok) {
      const text = await response.text();
      let message = text;
      try {
        message =
          (JSON.parse(text) as { readonly message?: string }).message ?? text;
      } catch {
        // JSON でなければ本文のまま
      }
      return {
        ok: false,
        message: `サーバーで実行できませんでした (${response.status}): ${message}`,
        steps: [],
      };
    }
    const json = (await response.json()) as ServerRunResult;
    return { ok: json.ok, message: json.message, steps: json.steps };
  } catch (e) {
    return {
      ok: false,
      message: e instanceof Error ? e.message : String(e),
      steps: [],
    };
  }
}
