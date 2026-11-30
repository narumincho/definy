# fly.io の無料枠で html 版を動かす (2026-11-28)

html 版 (ストアの `html-ui` プロジェクト. [html-ui.md](html-ui.md)) を, ラズパイの代わりに fly.io で動かす。
動かすものはラズパイ向けに作った Node.js 版のホスト `definy.node-host-script` (`host.mjs`. [raspberry-pi.md](raspberry-pi.md)) そのもので,
fly 向けに変えたのは起動の設定 [`fly/fly.toml`](../fly/fly.toml) だけ。

ユーザーの決定:

- 2026-11-28: ラズパイ 4 は電気代がかかるのでやめ, fly.io の無料枠に収める。**1GB の Machine を使っていないときは止める** (常に動かす 512MB ではなく)

## fly.io の料金 (2026-11-28 に公式で確かめた)

出典: [fly.io/pricing.md](https://fly.io/pricing.md), [Introducing the Free plan](https://fly.io/changelog/introducing-the-free-plan/) (2026-11-23)

- **2026-11-23 に Free プランができた**。毎月 5 ドル分の利用 (Machine, Postgres, ボリューム, 帯域, ネットワーク) が無料。
  Machine は 3 台まで, ユーザーは 1 人, **カードの登録が要る**
- **5 ドルを超えると止まらず Pay As You Go に移って請求される** (使える額の上限は設定できない)。なので使い方のほうで収める
- カード無しの試用は 1 ドル分だけ。前に調べた「5 ドル未満の請求は免除」は今の公式のページには無い
- 2024-10 より前からある組織の Hobby などの古い無料枠は, 新しい組織には無い

| 項目                          | 料金 (月)                                                  |
| :---------------------------- | :--------------------------------------------------------- |
| shared-cpu-1x 256MB           | 2.19 ドル (iad) / 2.87 ドル (nrt, 東京は 1.308 倍)         |
| shared-cpu-1x 512MB           | 約 3.69 ドル (iad) / 約 4.83 ドル (nrt)                    |
| shared-cpu-1x 1GB             | 約 6.70 ドル (iad) / 約 8.76 ドル (nrt)                    |
| 動いている Machine            | 秒単位の課金                                               |
| 止めた (suspend した) Machine | rootfs 0.15 ドル / GB だけ (CPU とメモリは無料)            |
| ボリューム                    | 0.15 ドル / GB (止めていても全容量)                        |
| 外への転送                    | 0.02 ドル / GB (北米・欧州), 0.04 ドル / GB (アジア太平洋) |
| 専用 IPv4                     | 2 ドル。共有 IPv4 と IPv6 は無料                           |

## 無料枠に収める工夫

ホストのメモリは, 取り込み (`mirror-pull`. `limit: 20, content_limit: 300`) の最中が最大約 690MB, 落ち着くと約 380MB だった
([raspberry-pi.md](raspberry-pi.md) の「ARM で動くか」)。512MB を常に動かすと東京で約 4.83 ドル + ボリュームで 5 ドルぎりぎりで, 取り込みの最中はメモリが足りない。そこで:

1. **東京 (nrt) の shared-cpu-1x 1GB を `auto_stop_machines = "suspend"` にする**。fly のプロキシは数分間リクエストが無いと Machine を止め,
   次のリクエストで動かす。suspend はメモリごと止めるので, 再開は数百ミリ秒で, ホストのメモリのキャッシュ (読んだコミットなど) も残る
   (`stop` だと起動し直しで 2 秒以上 + キャッシュが空)。suspend の条件 (メモリ 2GB 以下, スワップ無し, schedule 無し) を満たす。
   動いている時間が 1 日 3 時間なら, 1GB でも月約 1.1 ドル
2. **Cron は止めなくてよい**。止めるかどうかを決めるのは外から来るリクエストだけで, 中の `setTimeout` や外への `fetch` (`mirror-pull`) は数えない。
   動いている間は毎分取り込み, 止まっている間は Cron も止まり, 再開すると続きから動く
3. **専用 IPv4 は取らない** (月 2 ドル)。`fly deploy` が最初に聞いてきたら断る。共有 IPv4 と IPv6 で `https://<アプリ名>.fly.dev` に届く
4. **ボリュームは 1GB** (月 0.15 ドル)。今のストアは約 35MB
5. **Docker のイメージを作らない**。`[build] image = "node:26-slim"` で公式のイメージをそのまま使い, ホストの JS はボリュームに置く。
   ビルドが無いので `fly deploy` は速く, リポジトリも要らない (`fly.toml` 1 つだけ)

合計の見込み: rootfs (node:26-slim 約 0.25GB) 約 0.04 ドル + ボリューム 0.15 ドル + 動いている時間の分 + 転送 (ページは小さいので月数セント)。

### 5 ドルを超えそうなとき

一番危ないのは, **ボットが絶えずアクセスして Machine が止まらない** こと。1GB を 1 か月動かし続けると約 8.76 ドルになる。

- fly のダッシュボードの「Billing」で今月の使った額を時々見る
- 止まらないようなら, `robots.txt` を返す, Cloudflare を前に置いてページをキャッシュする (下の「独自ドメイン」), 512MB に下げる (`fly scale memory 512`) のどれか

## 構成

```text
手元の PC (npm run serve)                                        fly.io の Machine (nrt, 1GB, 使っていないときは suspend)
  @definy.deploy-node-host(...)  -- HTTPS -->  https://<アプリ>.fly.dev/__definy/deploy  ─┐
  @definy.replace-node-host(...) -- HTTPS -->  https://<アプリ>.fly.dev/__definy/host    ─┤  node /data/host.mjs
                                                                                           │    (--listen 0.0.0.0 --port 8080)
ブラウザ -- https://<アプリ>.fly.dev --> fly のプロキシ (TLS) ------------------------------┘
                                                                     ボリューム /data: host.mjs, host/ (deploy-token, store.sqlite, deployments/)
                                                     Cron で definy.mirror-pull <-- definy.narumincho.com
```

ラズパイとの違い:

| ラズパイ                    | fly.io                                                                            |
| :-------------------------- | :-------------------------------------------------------------------------------- |
| systemd の `Restart=always` | `[[restart]] policy = "always"` (ホストの置き換えは exit 0 で終わるため)          |
| Cloudflare Tunnel           | fly のプロキシが TLS を持つ。`<アプリ>.fly.dev` か `fly certs add` で独自ドメイン |
| `~/definy-host/host.mjs`    | ボリュームの `/data/host.mjs`。無ければ最初の起動で `/mcp` から取ってくる         |
| `--data-dir ~/.definy-host` | `--data-dir /data/host`                                                           |
| 常に動いている              | リクエストが無いと suspend                                                        |
| SSH で直す                  | `fly ssh console`                                                                 |

`host.mjs` を `/data` (ボリューム) に置くのは, `PUT /__definy/host` で置き換えたファイルが再起動のあとも残るようにするため
(ホストは自分と同じフォルダに `host.next.mjs` と `host.prev.mjs` を書く)。イメージの中に置くと, Machine を作り直したとき最初の版に戻る。

## 手順 (ユーザーがすること)

**前提**: `definy.node-host-script` が公開サーバーに入っていること (PR #938 のマージとデプロイの後)。
2026-11-28 の時点では公開の `/mcp` の `definy_get_part` が「Part definy.node-host-script was not found」を返す。

### 1. fly.io のアカウント

1. <https://fly.io/app/sign-up?plan=free> で Free プランのアカウントを作り, カードを登録する
2. 手元の PC に flyctl を入れる (`brew install flyctl`) → `fly auth login`

### 2. アプリとボリュームを作ってデプロイ

`fly/fly.toml` の `app` を自分の名前 (例 `definy-html-narumincho`。`<名前>.fly.dev` になる) に変えてから:

```sh
cd fly
fly apps create definy-html-narumincho
fly volumes create definy_data --region nrt --size 1 --yes
fly deploy --ha=false          # Machine を 1 台だけ作る (既定は 2 台)
```

- `--ha=false` を付けないと Machine が 2 台できて, 料金が倍になる (しかもボリュームは 1 つなので片方が起動できない)
- 専用 IPv4 を聞かれたら断る。あとから付いていたら `fly ips list` で確かめ, `fly ips release <IPv4>` で外す (共有 IPv4 が残る)

確かめる:

```sh
curl -i https://definy-html-narumincho.fly.dev/         # 「Nothing is deployed yet」(503) ならホストは動いている
fly logs                                                # ホストのログ
fly ssh console -C "cat /data/host/deploy-token"        # デプロイのトークン (手元の PC のシークレットに入れる)
```

`fly ssh console` は止まっている (suspend) Machine を起こさず, 「It may be unhealthy or not have been deployed yet」で失敗する。先に公開 URL にアクセスして起こす
(`curl -s -o /dev/null https://definy-html-narumincho.fly.dev/ && fly ssh console ...`)。

### 3. 手元の PC から html-ui をデプロイ

ラズパイの手順 5 ([raspberry-pi.md](raspberry-pi.md)) と同じ。パーツの名前と URL だけ変える:

```text
html-ui.fly-deploy-token : Secret
  = secret("fly-deploy-token-<ランダム>", "fly.io のデプロイのトークン", ["https://definy-html-narumincho.fly.dev/"])

html-ui.deploy-fly : @wasi.io
  = @definy.deploy-node-host(
      url: "https://definy-html-narumincho.fly.dev",
      api_token: @html-ui.fly-deploy-token,
      cron: "* * * * *",
      handler: quote({
        fetch: fn(request$0) => @html-ui.handle(editable: false, request: $0),
        scheduled: fn(time_ms$1) =>
          @definy.service-io-then-respond(
            io: @definy.mirror-pull(remote: "https://definy.narumincho.com", limit: 20, content_limit: 300),
            respond: fn(response$2) =>
              @definy.warm-commit-cache(limit: 20, then: fn(count$3) => #done<@definy.service-io>(#respond($2)))
          )
      })
    )

html-ui.replace-fly-host : @wasi.io
  = @definy.replace-node-host(url: "https://definy-html-narumincho.fly.dev", api_token: @html-ui.fly-deploy-token)
```

この 3 つは 2026-11-29 に html-ui の main に入れ, 公開サーバーに push した。トークンは手元の html-ui の `html-ui.fly-deploy-token` のページの
**「シークレットの値」** の欄に入れる (手元のサーバーの `secrets.json` に入る)。上にある「このブラウザのシークレットの値」は `localStorage` に入るだけで, `definy_run_io` では使われない。
実行は `html-ui.deploy-fly` のページか, MCP の `definy_run_io {"expression": "@html-ui.deploy-fly", "project": "html-ui"}`。

**最初の取り込みの間は Machine を起こしておく**。空のストアが追いつくまで Cron 8 回 (約 8 分) かかり, その間にリクエストが無いと suspend して止まる
(止まっても次に起きたときに続きから取り込むので, 壊れはしない)。早く済ませたいときは, 追いつくまで別の端末で
`while true; do curl -s -o /dev/null https://definy-html-narumincho.fly.dev/; sleep 60; done` を動かしておく。

### 更新

- html-ui を変えたら `html-ui.deploy-fly` を実行し直す (`fly deploy` は要らない)
- `definy.node-host-script` が変わったら `html-ui.replace-fly-host` を実行する
- `fly.toml` を変えたときだけ `fly deploy` (ボリュームの `host.mjs` とデプロイはそのまま残る)
- 戻す: `curl -X POST -H "Authorization: Bearer <トークン>" https://definy-html-narumincho.fly.dev/__definy/rollback`
- ホストの新しい版が起動後に壊れたとき: `fly ssh console` で `cp /data/host.prev.mjs /data/host.mjs` → `fly machine restart`

### 独自ドメイン (任意)

`html.narumincho.com` のようにしたいとき:

1. `fly certs add html.narumincho.com`
2. Cloudflare の DNS に `html` の CNAME を `definy-html-narumincho.fly.dev` で作る。**はじめはプロキシを切る (灰色の雲)**。
   fly が Let's Encrypt の証明書を取れたら (`fly certs check html.narumincho.com`), プロキシ (オレンジの雲) にしてもよい
3. Cloudflare のプロキシにすると, キャッシュのルールで GET のページを Cloudflare に覚えさせ, Machine を起こす回数を減らせる

証明書の料金は公式の料金のページに書かれていない (他のサイトには「1 ホスト名 0.10 ドル / 月, 最初の 10 個は無料」とある。まだ確かめていない)。

## 手元で確かめたこと (2026-11-28, クラウドのコンテナ, Node.js v26.13.1)

`fly.toml` の `[experimental] cmd` を `/data` を一時フォルダに読み替えて動かし, `/mcp` の代わりに `definy_get_part` と同じ形を返すサーバーを立てた:

- ボリュームに `host.mjs` が無いとき, 取ってきて置き, `--listen 0.0.0.0` で起動する。`/` は 503, `/__definy/status` はトークンで 200
- 置かれた `host.mjs` はパーツの文字列と同じバイト列

まだ試していないこと:

- html-ui をデプロイした状態での, suspend からの再開の時間と, 再開後の最初のページの速さ (ホストだけのときは下の 0.67 秒)
- 動いている時間が 1 か月でどれくらいになるか (料金)

## 実際にデプロイして確かめたこと (2026-11-29, `definy-html-narumincho`, flyctl v0.5.19)

- `fly apps create` → `fly volumes create` → `fly deploy --ha=false` で, Machine 1 台 (nrt, shared-cpu-1x 1GB) とボリューム 1 つ (1GB) だけができた。
  `fly deploy` は専用 IPv4 を聞かず, 共有 IPv4 と IPv6 (専用) だけを割り当てた
- 最初の起動 (ボリュームの初期化と `host.mjs` の取得を含む) は, Machine の起動から約 4 秒でホストが待ち受けを始めた
- `/` は 503 (Nothing is deployed yet), `/__definy/status` はトークン無しで 401
- 最後のリクエストから約 7 分で suspend になった (プロキシのログは `autosuspending machine`)。次のリクエストで再び動き, 同じ 503 を返した
- suspend からの最初の応答は 0.67 秒 (手元から TLS も込み, 1 回だけ測った。ホストは何もデプロイしていない 503 の応答)
- `html-ui.deploy-fly` は約 2.4 秒 (`get_parts` 1118 個, `PUT /__definy/deploy` 565KB) で終わった
- デプロイの直後, 最初の Cron が動くまでの間は `/` が 500 (`no such table: events`) を返す。Cron が表を作ると 200 になる
- 空のストアが追いつくまで約 8 分半 (98 件。起こしておいた)。ページは起動中で 0.04〜0.11 秒
- 取り込みは毎回 4 件を失敗として報告する。3 件は署名の検証を試すための誤りのイベント ([html-ui.md](html-ui.md))。
  残りの `create_account` (`K6K9xb2bzRmY0OTsFOWCbFXlgzmnb0HA8ORo4A-ipk4`, `content must be a value of core.event-content`) は手元の `definy_pull` でも断られる (理由は下の「取り込みで毎回断られる 4 つのイベント」)
- ホストのメモリは, 取り込みの最中の最大 (VmHWM) が約 352MB, 落ち着くと約 183〜244MB (1GB のうち)。ストアは約 32MB
- デプロイの前に `<アプリ名>.fly.dev` を引くと「存在しない」が数分キャッシュされ, デプロイの直後は手元から引けなかった (1.1.1.1 では引けた)
- `fly auth login` は対話できない端末では URL を出して, ブラウザで承認されるまで (15 分以内) 待つ。動かしたままにしておく

## 署名済みのイベントを直接受け付ける (2026-11-29)

ユーザーの依頼: fly が署名済みのイベントを直接受け付け, 手元の `npm run serve` から公開サーバー (`definy.narumincho.com`) を通さずに push できるようにする。

handler の `fetch` を `definy.handle-event-service` で包むと, `/definy.v1.EventService/*` をホストが受け付け, 他のパスは今までどおり html-ui が返す。
検査は公開サーバーの `SubmitEvent` と同じ definy の処理 (`definy.submit-event`: 署名, 規則 `core.check-event`, 型検査 `definy.check-commit`) で,
ホストの JS (`definy.node-host-script`, `definy.cloudflare-service-runtime-script`) は変えていない (要る I/O は全て既にある)。

```text
html-ui.deploy-fly : @wasi.io
  = @definy.deploy-node-host(
      url: "https://definy-html-narumincho.fly.dev",
      api_token: @html-ui.fly-deploy-token,
      cron: "* * * * *",
      handler: quote({
        fetch: fn(request$0) =>
          @definy.handle-event-service(
            request: $0,
            accept_accounts: ["-mTiIcLsq3lHIa0dsT8Z_mo47RLkGLPjRHTbFDotcJ8"],
            otherwise: fn() => @html-ui.handle(editable: false, request: $0)
          ),
        scheduled: ... (今までと同じ)
      })
    )
```

`accept_accounts` は受け付けるアカウント ID の一覧 (上はアカウント opus5.5)。これを入れて `html-ui.deploy-fly` を実行し直すと, 手元から

```text
definy_push {"remote": "https://definy-html-narumincho.fly.dev"}
```

で送れる (手元のサーバーの MCP。中身は今までの push と同じ `SubmitEvent` → 足りない中身を `UploadContent` → もう一度 `SubmitEvent`)。
`definy_pull {"remote": "https://definy-html-narumincho.fly.dev"}` で fly から取ってくることもできる。

| メソッド                                                                          | すること                                                                                                                                                                                     |
| :-------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GetEvents`, `GetEvent`, `GetContent`, `CheckMissingHashes`, `GetProjectBranches` | `definy.handle-rpc` と同じ (誰でも読める)                                                                                                                                                    |
| `SubmitEvent` (`definy.accept-submit-event`)                                      | 署名を確かめ, `accept_accounts` に無いアカウントは 403 `permission_denied`。あれば, そのイベントの中身のうちまだ無いものを表 `upload_allowances` に入れてから `definy.submit-event` に続ける |
| `UploadContent` (`definy.accept-upload-content`)                                  | 全ての中身のハッシュが `upload_allowances` にあるときだけ `definy.upload-content` で入れる (無ければ 403)。入れる分の許可は消す                                                              |
| それ以外 (`RunService/*` など)                                                    | `EventService` のほかのメソッドは 404 `unimplemented`。`/definy.v1.EventService/` で始まらないパスは `otherwise` (html-ui) に渡す                                                            |

決めたこと (Claude が決めた。違えば変える):

- **受け付けるアカウントを決める**。公開サーバーは誰のイベントも受け付けるが, fly は無料枠 (ボリューム 1GB, 月 5 ドル) に収めたいので, 知らない人のコミットや中身でストアを埋められないようにする
- **`UploadContent` は先に `SubmitEvent` が「足りない」と答えた中身だけ**。今の push の順番 (先に `SubmitEvent`) のままで使え, 手元のサーバーにも公開サーバーにも変更が要らない。
  `UploadContent` に署名 (`Authorization: Definy-Ed25519`. [rpc-authorization.md](rpc-authorization.md)) を求める案もあったが, push 側の変更が要るのでやめた
- 規則で断られる (例: 親のコミットが無い) イベントでも, 許可した中身は入ることがある (中身はハッシュで名前の付いたものなので害は無い)
- 写しの取り込み (`scheduled` の `definy.mirror-pull`) はそのまま続ける。fly には「公開サーバーのイベント全部」と「fly に直接 push したイベント」が入る

気をつけること:

- **fly にだけ push したイベントは, fly のボリュームにしか無い**。fly のストアが正になるので, 公開サーバーにも push するか, バックアップ ([raspberry-pi.md](raspberry-pi.md) の「R2 へのバックアップ」の Litestream) が要る。
  両方に push しても同じイベント (同じハッシュ) なので, 後で取り込むときに重ならない
- 同じブランチに, fly と公開サーバーへ別々のコミットを push すると枝分かれする (片方の写しの取り込みが規則で断られる)。push する先はそろえる
- 型検査は fly の Machine で動く (Workers のような CPU の上限は無い)。検査の間はホストのイベントループが止まり, ページの応答が待たされる
- 写しの取り込みと同じく, 表は `definy.ensure-seeded` が作る (デプロイ直後に `no such table: events` にならない)

確かめたこと (クラウドのコンテナ, Node.js v26.13.1):

- `cli/node_host.test.ts` の「definy.handle-event-service でデプロイすると…」: 手元のサーバー 2 つとホストを動かし,
  決めたアカウントの 3 イベント (アカウントの作成と 2 つのコミット) が `definy_push` で入り, 他のアカウントは `permission_denied`, 許されていない `UploadContent` は 403
- core を使うパーツのコミットは, ホストに core が無いと型検査で `part_not_found` になる。fly は写しで core を持っているので問題ない (テストは core を使わないパーツにした)

## 取り込みで毎回断られる 4 つのイベント

`mirror-pull` は毎回「Mirrored 0 of 4」のように 4 つ断られる。どれも直さなくてよい:

- 3 つは seed にある, わざと署名を誤らせたイベント (`src/invalid_signature_samples.ts`, [invalid-signature-debug.md](invalid-signature-debug.md))。Ed25519 の検証で落ちる
- 1 つは `create_account` の `K6K9xb2bzRmY0OTsFOWCbFXlgzmnb0HA8ORo4A-ipk4` (アカウント `AYXdWsy2…`, 名前 `deploy-test`, 2026-10-24)。
  中身のタグが古い形の `CreateAccount` (今は `#create_account`) なので `content must be a value of core.event-content` で断られる (2026-11-29 に CBOR を読んで確かめた)。
  公開サーバーには形を確かめる前に入ったもので, 読めないまま残っている

## 公開サーバーにした (2026-11-29)

[leave-git-github-cloudflare.md](leave-git-github-cloudflare.md) の段階 1。fly のホストを definy の公開サーバーにし, definy.narumincho.com (Cloudflare) からの取り込みをやめた。
`html-ui.deploy-fly` の handler は 2 つのパーツにした:

- `html-ui.fly-handle`: `/definy.v1.EventService/*` は `definy.handle-event-service` (accept_accounts は opus5.5),
  `/healthz`・ほかの RPC (`RunService/*`)・`/virtual/wasm/` は `definy.handle-request`, それ以外は読み取り専用の html-ui
- `html-ui.fly-scheduled`: 表を作る (`definy.ensure-seeded`) とコミットのキャッシュを温める (`definy.warm-commit-cache`) だけ。`mirror-pull` はしない

決めたこと:

- `/mcp` も配る (`definy.handle-request` に渡す)。ただしアカウントの無いサーバーでは `definy_pull` を断る (ビルトインの definy の変更, PR #949)。
  断らないと, 誰でも好きなサーバーから誰のイベントでも fly のストアに取り込ませられる (`accept_accounts` を素通りする)。
  2026-11-29 に fly で `definy_pull` を呼び「This server has no account of its own, so definy_pull is off…」が返ることを確かめた。
  `fly.toml` の `host.mjs` の取得元もこの `/mcp` にした
- ブラウザ実行の stage1 は, html-ui の `/stage1.wasm` (パーツ `html-ui.stage1-wasm-base64`, リポジトリの `wasm/stage1.wasm` の写し) にした。
  fly は seed を持たない写しから始まったので, CAS のキー `stage1` (`/virtual/wasm/stage1`) が無い。**コンパイラを変えたら `html-ui.stage1-wasm-base64` も直す**
- html-ui のホームの pull/push の相手は `html-ui.public-server-url` (fly)。手元のサーバーの `definy_pull` / `definy_push` の既定も fly にした
- 公開サーバー (definy.narumincho.com) と Cloudflare の definy-html はその時点の内容で止まる (段階 5 で消す)。fly から Cloudflare へは送らない

### 空の fly に戻すとき

空のホストに手元から `definy_push` すると, 古い html-ui のコミットが型検査の `part_not_found` で断られ, 後のコミットも「親が最新でない」で全て断られる
(2026-11-29 に手元のホストで試した。`SubmitEvent` は今の規則と型で確かめるので, 昔の seed のパーツを使うコミットが通らない)。
戻すときはストアのファイルを写す: Mac の写し (`~/.definy-backup/store.sqlite`) か fly のボリュームのスナップショット (`fly volumes create --snapshot-id`) を新しいボリュームの `/data/host/store.sqlite` に置いてからデプロイする。
ボリュームの自動スナップショットは 1 日 1 回, 保持 5 日 (`fly volumes snapshots list vol_vz8900ogoj2yq9qv`)。最初のものは作成のおよそ 24 時間後にできた
(2026-11-30 01:57Z の `vs_2yApz6Aaap0txp5j7N21Bxj`, 110 MiB)。
スナップショットでなく Mac の写しから戻すときは `/data/host.mjs` も置く (`~/definy-backup/host.js` を写す)。`fly.toml` の取得元はこのアプリ自身の `/mcp` なので, 空のボリュームでは取ってこられない

## 残り

1. `/healthz` が fly でも `runtime: cloudflare-workers` / `storage: cloudflare-d1` と出る (土台の JS が Cloudflare 用の名前のまま)。段階 2 で土台の JS を直すときに一緒に直す
2. 実際の料金の数字をこの文書に書く (1 か月動かしてから)。html-ui をデプロイした状態での suspend からの再開の時間も測る
