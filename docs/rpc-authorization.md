# イベントの検証と RPC の認可

Worker (`worker/index.ts`) が外部から受け取るデータは、以下のルールで検証する。

## SubmitEvent: Ed25519 署名の検証

`signedEventBytes` は次の CBOR を Base64 にしたもの。

```
SignedEvent = { signature: bytes(64), event_binary: tag24(bytes(Event)) }
Event       = { account_id: bytes(32), time: tag1(epoch 秒), content: { CreateAccount | ChangeProfile | ModuleCommit: ... } }
```

`src/signed_event.ts` の `verifySignedEvent` が次を確認し、1 つでも満たさなければ `invalid_argument` (400) を返す。

- 末尾に余分なバイトが無く、上の形をしている
- `event_binary` (tag 24 の中身のバイト列そのもの) に対する `signature` が、`account_id` を公開鍵とする Ed25519 署名として正しい
- `time` がサーバー時刻より 10 分以上未来ではない

ビルトインのシード (`npm run build:seeds` が作る `public/__definy_seed_bundle.json`) は信頼できる経路なので取り込み時には検証しないが、`src/signed_event.test.ts` で全イベントの署名が正しいことをテストしている。

## ブラウザ側での検証

ブラウザはサーバーを信用せず、`GetEvents` / `GetEvent` / `GetProjectBranches` で受け取ったイベントをすべて `src/signed_event.ts` の `verifyEventRecord` で検証してから使う (`src/state/useEvents.ts`)。

- `verifySignedEvent` と同じ署名・形式・時刻のチェック
- `eventHash` が `signedEventBytes` の SHA-256 と一致する
- サーバーが付けたメタデータ (`accountId` / `eventType` / `timeMs`) が署名済みの中身と一致する

結果は `EventRecord.verification` に入る。`invalid` のイベントはモジュール・パーツ・アカウント名の導出には使わず、
イベント一覧・コミット履歴・イベント詳細で「署名が不正」と警告表示する。
この表示の確認方法は [不正な署名のイベントを表示して確認する](./invalid-signature-debug.md) を参照。

## UploadContent: コンテンツハッシュの検証

`contentHash` は `contentBytes` の SHA-256 を URL-safe Base64 (パディング無し) にしたもの。
一致しない項目が 1 つでもあればリクエスト全体を `invalid_argument` で拒否する。
既に保存済みのハッシュは上書きしない (`INSERT OR IGNORE`)。

公開サーバーではない definy のホスト (fly.io など) が `definy.handle-event-service` で受け付けるときは, 決めたアカウントの `SubmitEvent` が
足りないと答えた中身だけを入れる ([fly-io.md](fly-io.md) の「署名済みのイベントを直接受け付ける」)。

例外として、シード中の `stage1` は名前付きのキーで、コンテンツアドレスではない。
`/virtual/wasm/:hash` は内容のハッシュが URL と一致するときだけ `immutable` でキャッシュし、`stage1` は毎回再検証させる。

## RunService: アカウントの認可

`RunService/RunIo` (プログラムをサーバーで動かす, [run-location.md](run-location.md)) は署名付きのリクエストで,
管理者に限る。誰でも使えるとサーバーの HTTP とシークレットを誰でも使えてしまうため。署名が無ければ 401, 管理者でなければ 403。
`RunService/GetRunOptions` は署名が無くてもよい (管理者かどうかを返す)。

管理者は環境変数 `DEFINY_ADMIN_ACCOUNT_IDS` (カンマ・空白区切り) に列挙したアカウント ID。手元のサーバーは自分の鍵のアカウントを足す。
アカウント ID は Base64URL なので大文字小文字を区別する。未設定なら誰も管理者ではない。
(2026-11-28 までは CORS の仲介 `HttpProxyService/Fetch` も同じ認可だった)

### Authorization ヘッダー

`src/rpc_auth.ts` の `createRpcAuthorization` で作り、サーバーの definy (`definy.read-rpc-authorization`. 2026-11-01 までは TypeScript の `verifyRpcAuthorization`) が検証する。
ヘッダーは `definy.parse-rpc-authorization` で読み, 署名するバイト列は `definy.rpc-authorization-message` が作る (SHA-256 は `core.sha256`)。
ホストが渡すのは本文の文字列 (`read_request_text`), 今の時刻 (`read_time`), Ed25519 の検証 (`verify_ed25519`) だけ。
検証のテストは `worker/service_io.test.ts` の「Authorization の署名は definy が確かめる」。

```
Authorization: Definy-Ed25519 <accountId>.<unix 秒>.<署名 (URL-safe Base64)>
```

署名対象は次の 5 行を `\n` で連結した UTF-8 文字列。

```
definy-rpc-v1
<HTTP メソッド (大文字)>
<パス (例: /definy.v1.RunService/RunIo)>
<unix 秒>
<リクエストボディの SHA-256 (URL-safe Base64)>
```

時刻のずれが ±300 秒を超えるものは拒否する (サーバーの時刻はミリ秒を 1000 で割って切り捨てた秒)。ボディもパスも署名に含むので、別のリクエストへの使い回しはできない。
ただし 300 秒以内に同じリクエストを再送すること (リプレイ) は防いでいない。

ヘッダーが無ければ `unauthenticated` (401)、署名は正しいが管理者でなければ `permission_denied` (403) を返す。
