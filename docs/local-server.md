# 手元の definy サーバー (`host.js`)

手元のコンピューターで動かす definy のサーバー。MCP のクライアント (Claude Code など) は
`http://127.0.0.1:<port>/mcp` に Streamable HTTP でつなぐ。書き込みのツールは手元の鍵で署名する。
計画の中の位置は [mcp-self-hosting.md](mcp-self-hosting.md) の 2 段目と [leave-git-github-cloudflare.md](leave-git-github-cloudflare.md) の段階 2・3。

2026-12-02 に TypeScript の `definy serve` (`npm run serve`, `cli/`) をリポジトリから消した (段階 3)。今は definy のパーツの
`host.js` (`definy.node-host-script`) だけを使う。下の「`definy serve` (TS, 2026-12-02 に削除)」から「安全」までの節は
TS のサーバーの説明だが, MCP のツールの動き (式の実行, テスト, 同期, `definy_run_io`) は `host.js` でも同じ (どちらも
definy の `definy.handle-request` の wasm が答える)。

## 今の使い方 (2026-12-02)

```sh
mkdir -p ~/definy-local && cd ~/definy-local
curl -o host.js https://definy-html-narumincho.fly.dev/host.js   # Node.js 26 以上 (node:sqlite と module.registerHooks を使う)
echo '{"type":"module"}' > package.json
mkdir -p ~/.definy-local && cp <鍵>/account.json ~/.definy-local/  # {"accountName", "secretKeyBase64"} (パーミッション 600)
node host.js --port 8789 --data-dir ~/.definy-local              # 起動すると fly のリリースを確かめて入れる
claude mcp add --transport http definy-local http://127.0.0.1:8789/mcp --header "Authorization: Bearer $(cat ~/.definy-local/mcp-token)"
```

1. `definy_pull` で公開サーバー (fly) から全部取ってくる (空のストアから 130 件ほど, 1 分弱)
2. `definy_create_branch` で自分のブランチを作り, `definy_commit_parts` でパーツを変える (コミットのたびに型検査される)
3. `definy_run_tests` (下の「テスト」) を `compiled` なしと `compiled: true` の両方で, 変えたプロジェクト (`definy`, `html` など) で通す
4. `definy_merge_branch` で `main` に取り込み, `definy_push` で fly に送る
5. 手元のサーバー自身 (MCP のツール, html-ui, 土台の JS, `host.js`) を変えたら, リリースを作り直す (下の「リリースの作り方」)。
   fly のサーバー (`html-ui.fly-handle` など) を変えたら `html-ui.deploy-fly` でデプロイし直す ([fly-io.md](fly-io.md)。ユーザーの確認が要る)
6. コンパイラを変えたら `definy.build-stage1` で stage1 を作り直す ([self-hosting.md](self-hosting.md)「definy で stage1 を作り直す」)

opus5.5 の鍵の `account.json` でないと, ビルトイン (`definy`, `html-ui`, `host-release` など) の `main` にはコミットできない。

## `definy serve` (TS, 2026-12-02 に削除)

以下は TS のサーバーの説明 (経緯として残す)。

```sh
npm run build:seeds   # seed バンドルと service の wasm を作る (Node.js 26 以上)
npm run serve         # = node cli/definy.ts serve
```

起動すると MCP クライアントに足すコマンドを表示する。

```sh
claude mcp add --transport http definy-local http://127.0.0.1:8787/mcp --header "Authorization: Bearer <token>"
```

| オプション       | 既定                          | 意味                                             |
| ---------------- | ----------------------------- | ------------------------------------------------ |
| `--port`         | `8787`                        | 待ち受けるポート (0 なら空いたもの)              |
| `--ui-port`      | `8788`                        | HTML の UI のポート (`off` で配らない)           |
| `--data-dir`     | `$DEFINY_HOME` か `~/.definy` | ストア・鍵・トークン・シークレットを置くフォルダ |
| `--account-name` | `local`                       | 鍵を新しく作るときのアカウントの名前             |

## 中身

- `cli/definy.ts`: コマンドの入口。`*.wasm?module` を `WebAssembly.Module` として読むフック (`module.registerHooks`) を
  登録してから `cli/serve.ts` を動的に import する (フックは読み込む前に登録しないと効かない。vitest.config.ts のプラグインと同じ役目)
- `cli/serve.ts` の `startLocalServer`: `node:http` のリクエストを fetch の `Request` にして Worker と同じ
  `handleWorkerRequest` (中身は definy の `definy.handle-request` の wasm) に渡す
  - ストア: `<data-dir>/store.sqlite`。`worker/sqlite_d1.ts` が `node:sqlite` を D1 のように見せる (テストのメモリ上の D1 と同じもの)
  - seed: 起動時に `public/__definy_seed_bundle.json` を `WorkerStore.seedD1` で入れる (指紋が同じなら入れ直さない)
  - 鍵: `<data-dir>/account.json` (`accountName` と `secretKeyBase64`, パーミッション 600)。無ければ作る。
    Worker の `DEFINY_MCP_ACCOUNT_SECRET_KEY` / `DEFINY_MCP_ACCOUNT_NAME` として渡すので, 書き込みのツールは
    Worker の専用アカウントと同じ仕組みで手元の鍵の署名になる ([mcp.md](mcp.md))
- 静的アセット (今の React の UI) は配らない。HTML だけの UI は `--ui-port` で配る (下の「HTML の UI」)

## 式の実行 (`definy_run_expression`, `definy_compile_expression`)

公開サーバーでは式を実行しないので, 手元のサーバーだけのツール。

```json
{ "expression": "@local.double(value: 21)", "project": "sample", "branch": "w" }
```

は `42` を返す。

- 中身は definy の `definy.mcp-run-expression`。式は `definy.parse-expression-text` で読み,
  definy 製の評価器 `core.eval-value` で評価する (stage1 でコンパイルはしない)
- `project` (と `branch`。既定は `main`) を渡すと, そのブランチのコミットのパーツを全て使う。
  それ以外のパーツは, 参照をたどって最新の main のコミットから読む
  (`definy.collect-evaluation-parts`。ユーザーが作った定義のパーツの評価と同じもの)
- 値は `definy.value-literal` でリテラルの式にしてから `definy.expression-text` で書く。
  浮動小数は値をちょうど表す最も少ない 10 進の桁 (17 桁まで) の `float(仮数, 指数)`。
  クロージャは捕捉した変数を除いた `fn` の式。unit は `{}`
- 実行の前に型検査をする (2026-11-10, `definy.run-expression-type-check`)。型環境はコミットの型検査 (`definy.check-commit`) と同じで,
  全プロジェクトの main の最新のパーツに `project` / `branch` のコミットのパーツを重ねたもの。式は期待する型なしで
  `core.type-check` で検査するので, 期待する型の無い位置に書けないもの (ラムダだけ, 型のパーツの無い `#some(...)` など) は
  型エラーになる。型エラーなら `The expression has a type error: type_mismatch (...)` を返して実行しない。
  definy のパーツ約 1000 の型環境を作っても, 解決のキャッシュが効くので 0.2〜0.6 秒ほど
- 止まらない式は返らない (手元のサーバーなので, 止めるにはサーバーを止める)
- `definy_compile_expression` は同じ引数で, 式を `core.compile-to-wasm` で Wasm GC のモジュールにして Base64 で返す (HTML の UI に使う)
- 実行・コンパイルしてよいかはホストの能力 `read_host_settings` の `run_expressions` で決まる。
  `cli/serve.ts` が `DEFINY_RUN_EXPRESSIONS: "1"` を渡す。Worker はこれを設定しないので, 公開サーバーの `/mcp` は
  "Running expressions is disabled on this server" のエラーを返す

## テスト (`definy_run_tests`)

TypeScript の Vitest を使わずに definy のパーツを確かめるための手元のサーバーだけのツール (2026-11-10。
[mcp-self-hosting.md](mcp-self-hosting.md) の「検証を definy で」)。

```json
{ "project": "definy", "branch": "main", "prefix": "std." }
```

- テストは **名前が `test-` で始まり型が `Boolean` のパーツ** (`std.test-string-join` など)。値が `true` なら通る
- `project` の `branch` (既定は `main`) のコミットのテストを全て `core.eval-value` で評価する。`prefix` を渡すと
  `モジュール.名前` がそれで始まるものだけ
- 結果はテストごとの `ok std.test-string-join` か `FAILED std.test-wrong (the value is false, not true)` の行と,
  最後の `2 passed, 1 failed`。1 つでも落ちれば `isError`
- テストもコミットの型検査を通るので, 書いて試すときは自分のブランチ (`definy_create_branch`) にコミットしてから動かす
- 中身は `definy.mcp-run-tests` (コミットとパーツの読み方は `definy_run_expression` と同じ), `definy.collect-test-parts`, `definy.report-tests`。
- `compiled: true` (2026-12-02) を渡すと, `core.eval-value` で評価する代わりに, テストを `core.compile-to-wasm` でコンパイルした Wasm で動かす
  (TS の `src/stage1_conformance.test.ts` の代わり。評価器とコンパイラの両方を確かめる)。テストのパーツの参照を並べた式
  (`definy.compiled-tests-expression`: `definy.compiled-tests-io` に `{name, passed: @テスト}` の並びを渡す) をコンパイルし,
  `run_wasi_io` で 1 つのプログラムとして動かす (`definy.run-compiled-tests`)。プログラムは値が true でないテストの名前を 1 行ずつ
  `done` に入れて終わり, 結果は評価のときと同じ形 (`definy.report-test-results`)。失敗したテストの値は `false` と書く
  (Boolean で true でなければ false)。プログラムが途中で止まる (trap) と `The compiled tests did not end: <理由>` で,
  どのテストかは分からない (そのときは `prefix` で絞る)
- 2026-12-02 の時点で `definy` は 138 件 (評価 0.7 秒, コンパイル 1.8 秒。最初の 1 回は 24 秒), `html` は 6 件。どちらも両方で通る。
  `html-ui`・`sample` にテストは無い
- 型検査を通らない式の適合テスト (TS の `conformance/eval_cases.json` に残っていた 12 件) は definy のテストにできないので, TS と一緒に消した
  ヘルパーのパーツに `test-` で始まる名前を付けるとテストと見なされるので付けない (型が Boolean でなければ選ばれない)

## HTML の UI (`--ui-port`, `cli/html_ui.ts`)

ストアの `html-ui` プロジェクト ([html-ui.md](html-ui.md)) を `http://127.0.0.1:8788` で配る。公開の definy-html と違い,
パーツの編集とコミットができ, 署名は手元の鍵でする。

- `fn(request) => @html-ui.handle(editable: true, request: request)` (`Fn(request: @definy.http-request) -> @definy.service-io`) を
  MCP の `definy_compile_expression` (`definy.mcp-compile-expression`) で Wasm にし, `handleWorkerRequest` の `service` に渡して
  `definy.handle-request` と同じホストの能力 (ストア, 手元の鍵での署名など) で動かす。
  html-ui はストアを直接読み (`definy_get_project` などのツールの関数や `definy.handle-rpc` をそのまま呼ぶ), HTTP で MCP を呼ばない
- コンパイル (約 1 秒) は 1 度だけして使い回す。リクエストごとに `GetProjectBranches` を読み, どれかのプロジェクトの `main` の
  最新のコミットが変わっていたらコンパイルし直す (html-ui 以外のパーツは各プロジェクトの最新の main から読むため)
- `html-ui` がまだストアに無ければ 503 で `definy_pull` するように伝える。公開サーバーから取り込めば使える
- 検査は `/mcp` と同じ Host と Origin に加えて, GET と HEAD 以外には Origin を求める (トークンなしで書き込めるので, 他のサイトのページからの
  フォームの送信を断る)

## I/O をするプログラムの実行 (`definy_run_io`) とシークレット (2026-11-21)

React の UI の実行パネルはブラウザで `wasi.io` のプログラム (`html-ui.deploy` など) を動かしていた。HTML の UI と MCP からも動かせるように,
手元のサーバーだけの能力を足した。

```json
{ "expression": "@html-ui.deploy", "project": "html-ui" }
```

- `definy.mcp-run-io` は `definy_compile_expression` と同じく式を型検査してパーツを集め, `core.compile-to-wasm` で Wasm にして,
  ホストの能力 `run_wasi_io` (`{wasm, parts, then}`) に渡す。`parts` は集めた全てのパーツの式を CAS と同じ CBOR (Base64) にしたもの
  (`definy.expression-cbor-base64`) で, ホストは `get_parts` にこれで答える (`decodeCborItem` で JSON AST に戻す)
- 集めるパーツは **quote の中の参照も含める** (`definy.run-io-frontier` は `core.expression-part-references`)。
  `definy_evaluate` と同じ `definy.run-expression-frontier` (quote の中を除く) を使っていたら, `html-ui.deploy` の `handler: quote({...})` の中だけで
  参照する `definy.mirror-pull` と `definy.warm-commit-cache` が `get_parts` で見つからず, デプロイは成功するのに definy-html の Cron が毎分例外になった (2026-11-21)。
  `get_parts` の結果に `見つからない: ...` が出たら, このように渡すパーツが足りていない
- ホスト (`ServiceIoHost.localIo`, `cli/local_io.ts`) は `src/wasi_io.ts` の `runWasiIo` で `done` まで動かす (ブラウザの実行パネルと同じもの)。
  HTTP は Node.js の fetch で送るので CORS の制約は無い。MCP のアカウントが管理者 (手元のサーバーは自分の鍵のアカウントを管理者に足す) のときだけ動かす
  ([run-location.md](run-location.md))。ブラウザからは署名付きの `RunService/RunIo` でも動かせる。結果は `done: <メッセージ>` か `error: <理由>` と, I/O ごとの 1 行
  (`formatWasiIoStep`)。definy の Worker (公開サーバー) は `localIo` を持たないので `Running I/O programs is disabled on this server` を返す
- シークレットの値は `<data-dir>/secrets.json` (パーミッション 600) に `{ID: {label, value, allowedUrlPrefixes, updatedMs}}` で置く。
  ホストの能力 `read_secrets` (値は返さない) と `write_secret` (値が空なら消す) で読み書きする。**MCP のツールにはしない** (AI のクライアントに値を渡さない)。
  HTML の UI のシークレットのパーツのページ (`html-ui.secret-form`) と `/secrets` (`html-ui.secrets-page`) だけが使う。
  送ってよい宛先は値を入れたときのもの (パーツの式からフォームが取る。[secret.md](secret.md) と同じ考え方)
- テスト: `cli/serve.test.ts` (偽の fetch で, シークレットのヘッダーが値を入れて送られること)

## 公開サーバーとの同期 (`definy_pull` / `definy_push`)

どちらも引数は `{"remote": "https://definy-html-narumincho.fly.dev"}` (省略時はこれ, 末尾の `/` は除く)。
2026-11-29 に既定を definy.narumincho.com (Cloudflare) から fly.io の公開サーバーに変えた ([leave-git-github-cloudflare.md](leave-git-github-cloudflare.md) の段階 1)。
相手の EventService の RPC を能力 `http_fetch` で呼ぶ ([service.md](service.md))。

- `definy_pull` は自分のアカウント (MCP のアカウント) を持つサーバーでだけ動く (2026-11-29)。アカウントの無い公開サーバー (fly) で動くと,
  誰でも好きなサーバーから誰のイベントでも取り込ませられ, fly の `accept_accounts` を素通りできてしまうため
- `definy_pull` (`definy.mcp-pull`): 相手の全てのイベント (`GetEvents` を 500 件ずつ) のうち, このサーバーに無いものを
  古い順に `definy.mirror-submit` で入れる。`missing_content` なら相手の `GetContent` で中身を読み,
  このサーバーの `UploadContent` に入れてからもう一度渡す
  - 2026-11-10 から, definy-html の写しと同じく署名と中身だけ確かめ, イベントの規則と型は確かめない (相手が受け付けたときに確かめている)。
    `SubmitEvent` と同じ検査だと, 今の seed の型検査を通らない古いコミット (html-ui の初めの方など) で落ち,
    そのブランチの後のコミットも「親が最新でない」で全て断られて, 新しいストアに取り込めなかった
- `definy_push` (`definy.mcp-push`): このサーバーの MCP のアカウント (`account.json`) のイベントのうち,
  相手に無いものを古い順に相手の `SubmitEvent` に送る。中身はこのサーバーのストアから読み, 相手の `UploadContent` に送る。
  取り込んだ他人のイベントは送らない
- seed バンドルのイベント (2019-01-31T04:36:01Z からの 1 秒以内. [system-account.md](system-account.md)) は
  どちらでも同期しない (`definy.sync-is-seed-event`)。サーバーはそれぞれ自分の seed を入れるので, 版の違う seed の
  `main` のコミットを取り込むと「親が最新のコミットでない」と断られる
- 結果は `Pulled 7 of 8 events (https://definy-html-narumincho.fly.dev)` と, 失敗したイベントごとの `- <種類> <ハッシュ>: <理由>` の行。
  1 つでも失敗すれば `isError`。失敗しても残りのイベントは続ける
- どちらに無いかはイベントのハッシュで比べる (全てのイベントを読むので, イベントが増えたら差分の RPC が要る)
- JSON の応答は definy の `definy.parse-json` で読む。数は整数だけ読める (`timeMs` などの RPC の応答は整数だけ)
- `GetEvents` は `time_ms` の新しい順。同じミリ秒のイベント (アカウントの作成とその直後のコミットなど) は
  `rowid` の新しい順にした (古い順に並べ直したとき, 先に入れたものが先になるように)
- 2026-11-07 時点の公開サーバーには, 今の形式で読めない古い `create_account` (`K6K9xb2b…`, 2026-10-24) が 1 つあり,
  `definy_pull` は毎回それを失敗として報告する

## 安全

`127.0.0.1` だけで待ち受けても, ブラウザで開いた他のサイトのページからのリクエストは届く。`cli/local_security.ts` で次を確かめる。

- Host が `127.0.0.1:<port>` か `localhost:<port>` (DNS rebinding を防ぐ)。違えば 403
- Origin があれば `http://127.0.0.1:<port>` か `http://localhost:<port>`。違えば 403
- `/mcp` は `Authorization: Bearer <token>` が要る。トークンは `<data-dir>/mcp-token` (パーミッション 600) に置き,
  再起動しても同じものを使う (MCP クライアントの設定を書き換えなくてよい)。消すと次の起動で作り直す

## `host.js` で手元のサーバーを動かす (2026-11-30, 段階 2 の 1)

[leave-git-github-cloudflare.md](leave-git-github-cloudflare.md) の段階 2 の最初。TS の `npm run serve` の代わりに,
definy のパーツ `definy.node-host-script` (`host.js`) を手元の definy サーバーにする途中。

- `host.js` の data-dir に `account.json` (`{"accountName", "secretKeyBase64"}`, `definy serve` と同じ形) を置くと, その鍵で署名する。
  土台の JS (`definy.cloudflare-service-runtime-script`) は env の `DEFINY_MCP_ACCOUNT_SECRET_KEY` / `DEFINY_MCP_ACCOUNT_NAME` があれば
  `read_mcp_account` / `sign_mcp_account` に答える (Worker の secret と同じ名前)。`host.js` は `account.json` からそれを入れ,
  そのアカウントを管理者 (`DEFINY_ADMIN_ACCOUNT_IDS`) にし, 式の実行 (`DEFINY_RUN_EXPRESSIONS=1`) も許す。`account.json` が無ければ (fly など) 今までどおり
- 鍵を持つので, `account.json` があると `127.0.0.1` / `localhost` / `::1` 以外では起動しない。リクエストは上の「安全」と同じに確かめる:
  Host と Origin, `/mcp` の `Authorization: Bearer <data-dir/mcp-token>`。HTML の UI も同じポートなので, `GET` と `HEAD` 以外は
  Origin かトークンが要る (ブラウザは書き込みに必ず Origin を付ける)。`/__definy/` (デプロイ) はこれまでどおり `deploy-token`
- `/healthz` の `storage` は `node-sqlite` になった (土台の JS は env の `DEFINY_STORAGE_NAME` を使う)。`runtime` は `definy.handle-request` に
  `cloudflare-workers` と書いてあるので変わらない
- I/O をするプログラム (`run_wasi_io`, MCP の `definy_run_io`, html-ui の実行) も動かす (2026-11-30, 段階 2 の 2)。
  土台の JS に `src/wasi_io.ts` と同じ処理 (`outgoing_request` と `get_parts`, パーツの CBOR の読み方も同じ) を入れ,
  `all` / `race` / `sleep` などはサーバーの処理と同じ `runIo` で動かす。env に `LOCAL_IO` があるホストだけ動かし, 無ければ
  「Running I/O programs is disabled on this server」(fly など)。シークレットは `data-dir/secrets.json` (`definy serve` と同じ形,
  パーミッション 600)。`host.js` が `LOCAL_IO` (`readSecrets` は値を返さない, `getSecret`, `writeSecret`) で渡し, 値は送る直前に入れる。
  html-ui のシークレットのページ (`/api/secret`) で入れられる
- 中身は html-ui の `html-ui.deploy-local` (`http://127.0.0.1:8789` に, 編集できる html-ui と `/mcp` などをデプロイする。
  振り分けは `html-ui.local-handle`, トークンはシークレット `html-ui.local-deploy-token`)

使い方 (リリースが fly にあれば, 下の「リリース」のとおり `host.js` を起動するだけでよい。リリースを使わないときは, 最初のデプロイだけ TS のサーバーの `definy_run_io` から。あとは `host.js` の `/mcp` から自分自身にデプロイし直せる):

```sh
mkdir -p ~/.definy-local && cp "$DEFINY_HOME/account.json" ~/.definy-local/   # 鍵を写す (パーミッション 600 のまま)
node host.js --port 8789 --data-dir ~/.definy-local                         # 初回に deploy-token と mcp-token を作る
# TS のサーバーの HTML の UI のシークレットのページで html-ui.local-deploy-token に ~/.definy-local/deploy-token を入れ,
# MCP の definy_run_io で @html-ui.deploy-local (project html-ui) を動かす
# 新しいストアは空 (seed を持たない) なので, host.js の /mcp の definy_pull で fly から取ってくる
# そのあと host.js の HTML の UI (http://127.0.0.1:8789/p/html-ui/main/html-ui.local-deploy-token) でトークンを入れれば,
# host.js の /mcp の definy_run_io で @html-ui.deploy-local を動かして自分自身をデプロイし直せる
```

2026-11-30 にクラウドで試した: 新しい鍵で `definy_whoami`, fly からの `definy_pull` (118 件, 40 秒), `definy_create_project`,
`definy_commit_parts`, `definy_run_expression`, 編集できる html-ui のページ, TS のサーバーへの `definy_push` が動き,
トークン無しの `/mcp` は 401, 違う Host・Origin と Origin の無い POST は 403 になった (`cli/node_host.test.ts` にもある)。

2026-11-30 (段階 2 の 2): クラウドで `host.js` の HTML の UI からシークレットを入れ (Origin の無い `/api/secret` は 403),
`host.js` の `/mcp` の `definy_run_io` で自分自身にデプロイし直せた (TS のサーバーを通らない)。`cli/node_host.test.ts` にもある。

### リリース (2026-11-30, 段階 2 の 3)

最初のデプロイにも TS のサーバーが要らないように, `host.js` は手元のサーバーとして起動すると, 公開サーバー (fly) から「リリース」を取ってきてデプロイする。

- リリースは definy のプロジェクト `host-release` の main の最新のコミット。パーツは 4 つ: `host-release.runtime-script` (土台の JS の写し, `worker.js`),
  `host-release.app-wasm-base64` (`{fetch: @html-ui.local-handle, scheduled: @html-ui.fly-scheduled}` をコンパイルした `app.wasm`), `host-release.cron`,
  `host-release.host-script` (`host.js` = `definy.node-host-script` の写し)
- 2026-11-30 ユーザー: `host.js` も definy のパーツとしてリリースに含める。`host.js` はリリースの `host-script` が自分のファイルと違えば,
  先に自分を置き換え (`--self-test` が通ってから。前のものは `host.prev.js`), 同じ引数で起動し直し, 新しい `host.js` が app.wasm を入れる。
  動いている間の `install-release` では置き換えだけして, 次の起動から新しい `host.js` になる
- `host.js` は `GetProjectBranches` の `signedEventBytes` (署名済みのコミット) と `GetContent` (パーツの中身) だけを使う。
  コミットの署名を `host.js` に書いた `RELEASE_ACCOUNT_ID` (opus5.5) の公開鍵で確かめ, プロジェクトと branch を確かめ,
  中身はコミットに書いてある content hash (SHA-256) と比べる。だから公開サーバーや通り道がリリースを書き換えても入らない
- 信じるもの (ユーザーの決定待ちの案): `RELEASE_ACCOUNT_ID` と `RELEASE_SOURCE` (`https://definy-html-narumincho.fly.dev`) を `host.js` の中に書く。
  `host.js` 自体は最初に HTTPS で取ってくるしかない (fly の `/host.js`。下の「空のストアから始める」)
- 起動のたびに新しいリリースが無いか見て, 新しければ入れる。手でデプロイした (`PUT /__definy/deploy`, `html-ui.deploy-local`) ものは置き換えない。
  今のリリースより古いものは入れない (古い署名済みのコミットを見せられても戻らない)。取ってこられなければ今のデプロイのまま動く
- `POST /__definy/install-release` (deploy-token) で今すぐ入れる (手でデプロイしたものも置き換える)。`GET /__definy/status` の `release` に入れたもの
- `--release-from <url>` と `--release-account <id>` はテストや自分で作ったリリース用, `--no-release` で取ってこない

#### リリースの作り方 (2026-12-02 から definy のプログラム `html-ui.build-release`)

1. html-ui のシークレット `html-ui.local-mcp-token` に手元の `host.js` の `data-dir/mcp-token` の値を入れる
   (html-ui のシークレットのページ。送り先は `http://127.0.0.1:8789/mcp` だけ)
2. MCP の `definy_run_io` で `{"expression": "@html-ui.build-release", "project": "html-ui"}` を動かす。
   `html-ui.commit-release` が handler (`html-ui.deploy-local` と同じ `{fetch: @html-ui.local-handle, scheduled: @html-ui.fly-scheduled}`) を
   `get_parts` で読んで `core.compile-to-wasm` でコンパイルし, 自分の `/mcp` の `definy_commit_parts` で `host-release` の main に
   `runtime-script` (`definy.cloudflare-service-runtime-script`), `app-wasm-base64`, `host-script` (`definy.node-host-script`) をコミットする
   (`cron` は変えない)。結果は `done: HTTP 200: <MCP の応答>`。10 秒ほど
3. 試す: `PUT /__definy/deploy` で同じファイルを手元にデプロイして (または別の data-dir の `host.js` に `--release-from` で入れて) MCP や html-ui を動かす
4. `definy_push` で fly に送る。手元の `host.js` は次の起動 (か `POST /__definy/install-release`) で新しいリリースを入れる

2026-12-02 に `TB8QL5hZ…` をこれで作って fly に push し, 空の data-dir の `host.js` が取ってきて入れられることを確かめた
(app.wasm は 659,538 バイト。下の MCP の手順の `definy_compile_expression` だと, プロジェクトの使わないパーツも入って 772,483 バイトになる)。

以前の手順 (opus5.5 の鍵の手元のサーバーの MCP で。今も使える):

1. `definy_compile_expression` (project `html-ui`) で `{fetch: fn(request$0) => @html-ui.local-handle(request: $0), scheduled: fn(time_ms$1) => @html-ui.fly-scheduled(time_ms: $1)}` を app.wasm (Base64) にする
2. `definy_commit_parts` で `host-release` の main に `runtime-script` (`definy.cloudflare-service-runtime-script` の文字列), `app-wasm-base64`, `cron`,
   `host-script` (`definy.node-host-script` の文字列) をコミットする
3. `definy_push` で fly に送る

2026-11-30 にクラウドで試した: 空の data フォルダ (`account.json` だけ) の `host.js` が起動の 0.1 秒でリリースを入れ, `/mcp` と html-ui が動いた。
2 回目の起動は「already up to date」, 別のアカウントを信じる設定では「the release is not by …」で入れない。
リリースの `host-script` が違うと, 自分を置き換えて起動し直してから入れた (`cli/node_host.test.ts` にもある)。

注意:

- ほかのサーバーから手元の `host.js` に `definy_push` はできない (Origin もトークンも無い書き込みは断る)。手元に入れるのは `host.js` の `definy_pull` で

- html-ui はデプロイしたときに wasm にしたものが動く。TS のサーバーの `--ui-port` と違い, ストアの html-ui を直しても
  デプロイし直すまで変わらない
- TS のサーバーと同じ data-dir は使わない (TS のサーバーのストアは seed から始め, `host.js` の写しは空から始めるので中身の作りが違う)。
  鍵 (`account.json`) だけ写す

### 空のストアから始める (2026-11-30, 段階 2 の 4)

新しい PC では git も GitHub も TS のサーバーも使わずに, `host.js` と鍵だけで手元の definy サーバーを始められる。

```sh
mkdir -p ~/definy-local && cd ~/definy-local
curl -o host.js https://definy-html-narumincho.fly.dev/host.js   # リリースの host.js (下の説明)
echo '{"type":"module"}' > package.json                          # host.js は ES Modules
mkdir -p ~/.definy-local && cp <鍵>/account.json ~/.definy-local/ # 鍵だけ写す (パーミッション 600 のまま)
node host.js --port 8789 --data-dir ~/.definy-local              # 起動するとリリースを確かめて入れる
# あとは http://127.0.0.1:8789/mcp (Authorization: Bearer <~/.definy-local/mcp-token>) の definy_pull で fly から全部取ってくる
```

- fly の `/host.js` は `html-ui.release-host-script` が返す。`host-release` の main の最新のコミットの `host-release.host-script`
  (fly と手元の両方の `html-ui.fly-handle` / `html-ui.local-handle` で)。応答の `x-definy-release` はそのコミットのイベントのハッシュ。
  信じるのが HTTPS だけなのはこの最初の 1 回で, そのあとのリリースは `host.js` が署名を確かめる
- ストアは空から始まる (seed を持たない)。`definy_pull` は 130 件, 50 秒ほどで, 11 ブランチ全部のハッシュが fly と同じになった。
  古いコミットも型検査で断られずに入る (`definy_push` で空の fly に戻せないのとは違う)
- 2026-11-30 にクラウドで試した: 空のストアの `host.js` (opus5.5 の鍵) で, `definy_run_expression`, `definy_compile_expression` (リリースの app.wasm, 3 秒),
  ブランチを作ってのコミット, html-ui の main へのコミット (`/host.js` を足した変更) ができた。
  `DEFINY_HOME=~/.definy-local npm run export:store http://127.0.0.1:8789` も `host.js` から書き出せ, 書き出した `seeds/store/` はリポジトリと同じだった
  (`src/store_export.ts` が Origin を付けるようにした。`host.js` は Origin の無い POST を断るため)
- なので, ビルトインの編集 (source-in-store.md「編集の流れ」) の `npm run serve` は `host.js` に置き換えられる。
  `npm run build:seeds` と TS のテストは段階 3 まで残る

## 知見

- definy プロジェクト (パーツが約 1000) のブランチを作ると, 署名した `SignedEvent` が数百 KB になる。
  `std.bytes-to-base64` / `core.bytes-to-base64url` が 3 バイトごとに末尾でない再帰をしていたので,
  V8 の既定のスタックでは `Maximum call stack size exceeded` になった (Cloudflare Workers でも同じはず)。
  `*-groups` で範囲を半分に分けて符号化するようにした (再帰の深さは log, コピーは n log n)。
  長いリストを 1 要素ずつ末尾でない再帰で処理するパーツは同じ問題を起こすので, 末尾再帰か分割統治にする
- service の wasm の中で溢れた関数は, スタックトレースの `wasm-function[N]` から分かる。
  関数の番号は 37 (2026-11-20 より前は 33) から式の中の関数, その後ろに `collectReferencedParts` が集めた順に各パーツの中の関数
  (`#function` の数) が並ぶ ([wasm-gc.md](wasm-gc.md), [self-hosting.md](self-hosting.md) の関数の番号の付け方) ので,
  パーツの関数の数を数えれば, どのパーツか求められる
- 関数の型の変数をそのまま引数に渡す (`sync: $0`) と型検査が `function_not_called` にする ([call-syntax.md](call-syntax.md))。
  `sync: fn(event$1, then$2) => $0(event: $1, then: $2)` のように包む
