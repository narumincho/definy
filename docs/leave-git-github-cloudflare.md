# git・GitHub・Cloudflare をやめる道筋 (2026-11-29, 計画案)

ユーザーの依頼 (2026-11-29): definy を git・GitHub・Cloudflare なしで回したい。どう進めるのがよいか。
この文書は計画の案で, まだ実装していない。決まったことはここを書き直す。

## 結論

- **置き換え先**: 公開サーバーは fly.io のホスト (`definy-html-narumincho`, `host.js`) に一本化し, 正本は definy のストア
  (署名済みイベント) にする。手元のサーバーも同じ `host.js` で動かし, TypeScript と `npm` を使わない。
  変更の提案と取り込みは PR ではなく definy のブランチとマージ, CI は手元の `definy_run_tests`, デプロイは definy の `wasi.io` の式
- **順番**: 消えると困るもの (バックアップ) を先に作り, 次に公開サーバーを fly に移し, 最後に手元のサーバーと TS を definy に置き換えてから
  Cloudflare と GitHub を止める。git をやめるのは一番最後 (手元のサーバーが git から来ているため)
- **最初の一歩**: fly のバックアップを Cloudflare 抜きで作る (下の 0 段目)。今 fly にだけ push したイベントは fly のボリュームにしか無い

## 今の依存 (2026-11-29, main cde3405)

| もの                               | git / GitHub / Cloudflare への依存                                                                                                                                                                                                    |
| :--------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 手元のサーバー `npm run serve`     | TS (`cli/`, `worker/`, `src/`。テスト以外の空行でない行で約 4.2 万行, 生成物を含む) と `npm` の依存を GitHub から clone して動かす。能力 (`worker/service_io.ts`: SQLite, 署名 `sign_mcp_account`, `run_wasi_io`, シークレット) も TS |
| ビルトインの正本 `seeds/store/`    | opus5.5 が署名したイベントと中身 (55 イベント, 1507 個, 15MB) を git で配る。`build:seeds` がそこから seed の束を作り, 手元のサーバーと公開サーバーはそれを入れて起動する                                                             |
| コンパイラ `wasm/stage1.wasm`      | git に置いたバイナリ (再生成は `npm run build:stage1`, TS)。公開サーバーの CAS (`/virtual/wasm/stage1`) にも同じものがある                                                                                                            |
| docs (`docs/` 67 個)               | git。プロジェクトのメモリも「ノウハウは docs/ に」としている                                                                                                                                                                          |
| CI (`.github/workflows/`)          | PR ごとに Prettier・oxlint・tsc・vitest (約 670 件)・Vite ビルド・Playwright。main への push で `void deploy`                                                                                                                         |
| PR の運用                          | 変更の提案, レビュー, マージ (小さいものは Claude), スクリーンショットの添付。Claude のクラウドのセッションも GitHub から clone して作業する                                                                                          |
| 公開サーバー definy.narumincho.com | Cloudflare Workers + D1 `definy-db`。`/mcp`, RPC, `/virtual/wasm/stage1`, `/about/` の紹介スライド (React, `src/story`), パーツの HTTP サーバー `*-definy.narumincho.com`                                                             |
| 公開 html 版 definy-html           | Cloudflare Workers + D1。`html-ui.deploy` が Cloudflare の API でデプロイする (読み取り専用の写し)                                                                                                                                    |
| fly の html 版                     | 最初の起動で `host.mjs` を **definy.narumincho.com の `/mcp`** から取る (`fly/fly.toml`)。Cron の `mirror-pull` も definy.narumincho.com から。`fly.toml` 自体も git にある                                                           |
| html-ui のパーツ                   | ブラウザ実行の stage1, `/about` やシークレットのページのリンクが definy.narumincho.com を指す                                                                                                                                         |
| デプロイのパーツ                   | `definy.deploy-to-cloudflare-workers`, `sample.deploy-self-hosted-definy-server`, `html-ui.deploy` は Cloudflare の API                                                                                                               |
| バックアップの案                   | Litestream → R2 (Cloudflare) の案だけで, まだ無い                                                                                                                                                                                     |
| ドメイン narumincho.com            | DNS が Cloudflare にある (definy.narumincho.com, `*-definy`)                                                                                                                                                                          |

まだ main に入っていないもの: React と Vite を消す PR #937, html-ui の `fly-deploy` ブランチ
(`deploy-fly` を `definy.handle-event-service` の形にしたもの。main の `deploy-fly` は古い形のまま)。

## 置き換え先

| 今                                        | 置き換え先                                                                                                                                                |
| :---------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GitHub の PR とレビュー                   | definy のブランチ (作成者だけがコミット) とマージ (`definy_merge_branch`)。差分と履歴は html-ui のページ                                                  |
| git の履歴                                | definy のコミットの履歴 (署名付き, 中身はハッシュで名前が付く)                                                                                            |
| GitHub Actions のテスト                   | push の前に手元で `definy_run_tests` (と型検査)。結果をコミットに添える仕組みは後で                                                                       |
| GitHub Actions のデプロイ (`void deploy`) | 手元の html-ui か MCP の `definy_run_io` で `definy.deploy-node-host` (今の fly と同じ)                                                                   |
| `seeds/store/` と `build:seeds`           | ストアそのもの。新しいストアは空から始めて公開サーバーから pull する (写しと同じ)                                                                         |
| `wasm/stage1.wasm`                        | CAS の stage1 (ハッシュで指す)。作り直しは definy のパーツで (`stage1_fixed_point` と同じく自分で自分をコンパイルして一致を確かめる)                      |
| docs/                                     | definy のプロジェクト `docs` (案): 1 文書 1 パーツの文字列で, html-ui が表示する。仕様はパーツの説明にも                                                  |
| Cloudflare Workers + D1 (公開サーバー)    | fly の `host.js` に service の wasm (`definy.handle-request`) をデプロイする                                                                              |
| Cloudflare の R2 (バックアップ案)         | 写しを複数持つ: 手元の Mac のストアが fly を定期的に pull する + (できれば) 2 つ目の fly app が写しになる。イベントは署名付きなのでどの写しからでも戻せる |
| `npm run serve` (TS)                      | 手元でも `node host.js` を動かし, 手元用の service (MCP, 自分の鍵で署名, `run_wasi_io`, シークレット) をデプロイする                                      |
| Cloudflare の DNS                         | **そのまま使う** (2026-11-29 ユーザー決定)。fly には CNAME と `fly certs add` で独自ドメインを向けられる                                                  |

## 段階 (依存の少ない順)

各段は前の段だけに依存する。終わった段から, もう要らなくなったものを消す。

### 0. バックアップと main の整理 (小さい)

- html-ui の `fly-deploy` ブランチを main に取り込む (main から deploy し直しても受け付けが消えないように)
- 手元の Mac のサーバーが fly を定期的に `definy_pull` する (launchd などで MCP を叩く)。これで Mac のストアが fly の写し = バックアップになる
- 戻す手順を確かめる: 空のストアに Mac から `definy_push` して, fly と同じイベントがそろうこと
- 残るリスク: Mac が止まっている間の分は無い。fly のボリュームのスナップショット (日次) も併せて使う (保持日数と料金はまだ確かめていない)

#### 0 段目の結果 (2026-11-29, 済)

- html-ui の `fly-deploy` を main に取り込んだ (コミット `Ecq9unSj…`)。fly と公開サーバーの両方に push したので, fly にだけあった `0Ue3_1jy…` も公開サーバーに入った
- バックアップのパーツを html-ui の main に足した (公開サーバーと fly に push 済み):
  - `html-ui.deploy-backup`: 手元の PC の `http://127.0.0.1:8790` のホストへ `definy.deploy-node-host` でデプロイする。
    `fetch` は `definy.handle-event-service` (`accept_accounts: []` なので読み取りだけ) と読み取り専用の html-ui, `scheduled` は fly からの `definy.mirror-pull` (300 イベント, 3000 個の中身)
  - `html-ui.backup-deploy-token` (シークレット), `html-ui.replace-backup-host`
- **ホストは常駐させない** (ユーザーの決定: 常に Mac で動かさなくてよく, Claude Code が作業のときに起動する)。動いている間だけ Cron `* * * * *` で毎分 fly から取り込む。
  fly の Machine は取り込みのたびに起きるので, 動かしっぱなしにはしない
- ユーザーの Mac: `~/definy-backup/host.js` (`definy.node-host-script`) と `package.json` (`{"type": "module"}`), データは `~/.definy-backup`。
  同期は `~/definy-backup/sync.sh` (ホストが止まっていれば起動 → 取り込みが追いつくまで待つ → 起動したものは止める。終了コード 0 = 追いついた, 1 = 失敗か 900 秒の時間切れ, 2 = 取り込めないイベントが残る。
  node は fnm の v26.13.0 の絶対パスで, 変えるときは環境変数 `DEFINY_NODE`)。sync.sh は Mac にだけあり, definy のパーツにはまだしていない
- 最初の取り込み: Cron 1 回で 109 イベント (中身 1869 個) を 13.2 秒。RSS の最大は約 860MB, 落ち着いて約 130MB。2 回目の sync.sh は 26 秒
- 戻す試し: 新しい DEFINY_HOME の手元のサーバーで `definy_pull {"remote": "http://127.0.0.1:8790"}` → 54 件 (残りは起動時の seed) を 6 秒で取り込み, fly・写し・戻したストアの 8 ブランチの最新のハッシュとコミット数が全て同じだった。
  seed の無い本当に空のストアに戻す試しはまだ (2 段目の `host.js` の手元のサーバーでする)
- fly のボリューム (`vol_vz8900ogoj2yq9qv`, 1GB) は自動スナップショットが有効 (`auto_backup_enabled: true`, 保持 5 日)。作成 (2026-11-29 01:56Z) から約 9 時間の時点ではまだ 0 個。
  2026-11-30 03:00Z に確かめると 1 個あった: `vs_2yApz6Aaap0txp5j7N21Bxj` (2026-11-30 01:57Z 作成, 110 MiB, 保持 5 日)。最初のスナップショットはボリュームの作成からおよそ 24 時間後にできる
- 戻す手順: 新しいストアの手元のサーバーから `definy_pull {"remote": "http://127.0.0.1:8790"}` (先に sync.sh で写しのホストを動かす) → 戻したい先 (新しい fly など) へ `definy_push`
- 残る穴: 写しは sync.sh を動かした時点まで。fly にだけ push してから sync.sh までの間のイベントは, push した側のストアと fly にしかない。
  Claude のクラウドのストアは消えるので, クラウドから fly に push したら公開サーバーにも push するか, 作業の終わりに Mac で sync.sh を動かす

### 1. 公開サーバーを fly にする (Cloudflare の公開サーバーから離れる)

- fly のホストに html-ui だけでなく service の wasm (`/mcp` の読み取り, RPC, `/virtual/wasm/stage1`) も載せる
- `fly.toml` の `host.mjs` の取得元と html-ui のリンク・ブラウザ実行の stage1 を fly に向ける
- fly の `mirror-pull` を止め, 手元から fly にだけ push する。definy.narumincho.com は逆に fly の写しにするか, 読み取り専用で残す
- 残るリスク: **fly の無料枠**。公開サーバーになるとクローラーなどで Machine が起きている時間が増える。1GB を nrt で常に動かすと月 5 ドルを超え,
  超えた分は自動で請求される (上限は無い)。Cloudflare のキャッシュも無くなる。`robots.txt`, 応答のキャッシュ, 512MB で足りるかの測定, 使用量の確認を一緒にする
- 残るリスク: Machine 1 台・ボリューム 1 つなので, 壊れると直すまで止まる (データは 0 段目の写しから戻す)

#### 1 段目の進み具合 (2026-11-29)

- 2026-11-29 ユーザー: クローラー対策 (`robots.txt` など) は要らない (そんなに来ない)。公開の名前は当面 `definy-html-narumincho.fly.dev` のまま
- html-ui の main に `html-ui.fly-handle` / `html-ui.fly-scheduled` / `html-ui.public-server-url` / `html-ui.stage1-wasm-base64` (`/stage1.wasm`) を足し,
  `html-ui.deploy-fly` をそれを使う形にした (コミット `l94l1jJa…`, fly に push 済み。公開サーバーには push しない)。詳しくは [fly-io.md](fly-io.md)「公開サーバーにした」
- ビルトインの definy: `definy_pull` / `definy_push` の既定の相手を fly にし, 自分のアカウントの無いサーバーでは `definy_pull` を断る (このブランチの PR)
- fly へのデプロイはユーザーの確認のあと 2026-11-29 に済んだ: `2026-11-29T12-39-17-459Z-64599d` (公開サーバー化), `2026-11-29T15-24-30-693Z-1bf257` (`/mcp` を足した)。
  html-ui の main は `QS5noHHI…`。`/`, `/stage1.wasm`, `/p/html-ui/main`, `/healthz`, `/mcp` (25 ツール), Cron (mirror-pull なし) が動くこと,
  `/mcp` の `definy_pull` が断られることを確かめた。`fly.toml` の `host.mjs` の取得元を fly にした。**1 段目はここまでで済み**
- 初めのリクエストはデプロイの直後で 16〜20 秒かかる (wasm の読み込み)。`/virtual/wasm/stage1` は fly では 404 (seed が無いため。`/stage1.wasm` を使う)
- 空の fly に `definy_push` で戻すことはできない (古いコミットが今の型検査を通らない)。戻すのはストアのファイル (`store.sqlite`) を写す

### 2. 手元のサーバーを `host.js` にする (TS の `npm run serve` から離れる)

- `definy.cloudflare-service-runtime-script` (土台の JS) に, 今 `worker/service_io.ts` が渡している能力を足す: 手元の鍵での署名, `run_wasi_io`, シークレット,
  ホストの設定, localhost の安全 (Host / Origin の確認, MCP のトークン)
- 手元用の service をビルドした「リリース」(土台の JS と app.wasm) を opus5.5 で署名して公開サーバーに置き, `host.js` が取ってきて署名を確かめて動かす
- 新しいストアは空から始めて公開サーバーから pull する (`seeds/store/` と `build:seeds` が要らなくなる)
- ここまで来ると, ビルトインの変更は手元の `host.js` → fly への push だけで回り, `seeds/store/` の書き出しと PR が要らなくなる
- 残るリスク: **ブートストラップ**。初めての PC は `host.js` (349 行の JS) を HTTPS で取ってくるしかない。取ってくる URL と,
  `host.js` が信じるアカウント ID (opus5.5) とリリースのハッシュをどこに書いておくかを決める (下の「決めること」)

#### 2 段目の進み具合 (2026-11-30)

2026-11-30 ユーザー: 段階 2 は (1) 手元の鍵での署名と localhost の安全 → (2) `run_wasi_io` とシークレット → (3) 署名済みのリリース →
(4) 空のストアから始める, の順で進める。(3) で `host.js` が信じるもの (opus5.5 の ID とリリースのハッシュ) は `host.js` の中に書く案。

- (1) 済: `account.json` があれば `host.js` がその鍵で署名し, localhost の安全を確かめる。html-ui に `html-ui.deploy-local`。
  詳しくは [local-server.md](local-server.md)「`host.js` で手元のサーバーを動かす」
- (2) 済: `host.js` が I/O をするプログラム (`run_wasi_io`) を動かし, シークレット (`secrets.json`) を読み書きする。
  最初の 1 回のあとは, `host.js` が自分自身にデプロイし直せる (TS のサーバーが要らない)
- (3) 済: `host.js` が起動すると fly の `host-release` の main (署名済みのコミット) を確かめてデプロイする。最初のデプロイにも TS が要らない。
  信じるもの (opus5.5 の ID と fly の URL) は `host.js` の中に書いた。`host.js` 自身もリリースに入れ, 署名を確かめて置き換える (ユーザーの案)。
  詳しくは [local-server.md](local-server.md)「リリース」
- (4) 済: 空のストアの `host.js` が fly からリリースと全てのイベントを取ってきて, fly と同じになる。
  初めての PC は fly の `/host.js` (`html-ui.release-host-script`) から `host.js` を取ってくる。`npm run export:store` も `host.js` から書き出せる。
  詳しくは [local-server.md](local-server.md)「空のストアから始める」
  2026-11-30 10:05Z に fly にデプロイした (`2026-11-30T10-05-11-149Z-4be055`, html-ui main `rmGgp75A…`)。fly の `/host.js` はリリース `GBYBaM1I…` の `host.js` とバイト単位で同じだった。**2 段目はここまでで済み**

### 3. 検証とビルドを definy に (TS のテストと CI から離れる)

- E2E と大事な TS のテストを definy のテストに移す (2026-11-10 の方針どおり, 消す TS のテストは一緒に消す)
- stage1 の作り直しとリリースのビルドを definy のパーツにする
- `cli/`, `worker/`, `src/`, `scripts/`, `pages/`, `e2e/` と `npm` の依存を消す。Node.js 本体は `host.js` を動かすのに残る

#### 3 段目の結果 (2026-12-02)

ユーザー「段階 3 に取り組んでください」(2026-12-02)。2 つに分けた。

**3-1 definy 側 (ストアのコミット, fly に push 済み。git の変更は無い)**

- `definy_run_tests` に `compiled: true` を足した: テストを `core.compile-to-wasm` でコンパイルした Wasm で動かす
  (TS の `src/stage1_conformance.test.ts` の代わり)。`definy` 138 件, `html` 6 件が評価とコンパイルの両方で通る ([local-server.md](local-server.md)「テスト」)
- stage1 を definy のプログラム `definy.build-stage1` で作れるようにした (TS の `npm run build:stage1` の代わり)。
  2 つのリリースで同じバイト列になる (不動点) ([self-hosting.md](self-hosting.md)「definy で stage1 を作り直す」)
- リリースを definy のプログラム `html-ui.build-release` で作れるようにした (MCP の 3 手順の代わり。`definy_push` は別)。
  これで作ったリリース `TB8QL5hZ…` を fly に push し, 空の data-dir の `host.js` が入れて動くことを確かめた ([local-server.md](local-server.md)「リリースの作り方」)
- MCP のツールの説明とエラーの「npm run serve」を「node host.js」にした
- コミット: definy main `HHhH6iL3…` (ブランチ `compiled-tests` の取り込み), html-ui main `H1ryuUov…` (ブランチ `build-release` の取り込み), host-release main `TB8QL5hZ…`

**3-2 リポジトリから TS と npm を消した (この PR)**

- 消したもの: `cli/`, `worker/`, `src/`, `scripts/`, `pages/`, `middleware/`, `e2e/`, `conformance/`, `seeds/` (`seeds/store/`), `wasm/` (`stage1.wasm`),
  `public/` と `assets/` (React の UI と紹介スライドの画像), `package.json` などの npm と TS・Vite・Void・Playwright の設定, `.github/` (CI と main への push でのデプロイ),
  `.vscode/`, `.claude/launch.json`, `.node-version`
- 残したもの: `docs/` (段階 4 で definy へ), `fly/fly.toml`, `proto/` (RPC の形の説明), README, CLAUDE.md
- 消えて困らない理由: 手元のサーバーは `host.js` (段階 2), 正本は fly のストア, テストは `definy_run_tests`, stage1 とリリースは definy のプログラム (3-1)
- 消えたテスト: TS の Vitest 約 670 件と Playwright の E2E (React の UI)。2026-11-10 のユーザーの方針 (消す TS のテストは一緒に消し,
  大事なもの = E2E と適合テストだけ definy に) のとおり。適合テストは definy のテスト (`conformance.test-*`) を評価とコンパイルの両方で動かす形で残った。
  型検査を通らない式の適合テスト 12 件 (`conformance/eval_cases.json`) と, `host.js` を Node.js で起動して確かめるテスト (`cli/node_host.test.ts`) は definy に移していない
- definy.narumincho.com (Cloudflare の Worker, React の UI, `/about/` の紹介スライド) は今デプロイされているものが動き続ける。
  ソースが無くなったのでデプロイし直せない (止めるのは 5 段目)。Mac の `npm run serve` (TS の手元のサーバー) も使えなくなるので `host.js` に移る
- docs の中の TS のファイル名・`npm run` のコマンドは経緯として残した (主な文書には冒頭に注意書き)

### 4. docs と作業の仕方を definy に

- docs/ を definy のプロジェクト (案 `docs`) に移し, html-ui で読めるようにする。プロジェクトのメモリの「docs/ に書く」を書き換える
- Claude の作業: クラウドのセッションは GitHub の clone ではなく, 自分の `host.js` を立てて fly から pull し, ブランチにコミットして push する。
  重い作業はユーザーの Mac (Remote Control) で。スクリーンショットはプロジェクトのファイルに

### 5. Cloudflare と GitHub を止める

- definy.narumincho.com (Worker, D1 `definy-db`, `*-definy` のルート) と definy-html (Worker, D1) を消す。消す前に D1 を書き出して取っておく
- `definy.deploy-to-cloudflare-workers` など Cloudflare 向けのパーツを消すか残すかを決める
- 紹介スライド (`/about/`, React) は html-ui の `/about` に置き換えるか, やめる
- DNS (narumincho.com) は Cloudflare のまま残す。definy.narumincho.com の名前を fly に向け直すかはここで決める (1 段目では fly.dev の名前のまま)
- GitHub のリポジトリはアーカイブ (読み取り専用) にして README で fly を案内する。消すと git の履歴 (TS と docs の経緯) も消える

## どの段でも残るリスク

- **署名鍵**: git が無くなると, 正しさの根拠は opus5.5 の署名だけになる。鍵を失くすとビルトインの main にコミットできず, 漏れると
  そのアカウントで何でもコミット・リリースできる (手元の `host.js` が取ってくるリリースも)。鍵を入れ替える (アカウントを移す) 仕組みがまだ無い。
  鍵はパスワードマネージャーにも保管し, Claude 用に別のアカウントを作ってユーザーがマージする形にすると被害を小さくできる ([yubikey.md](yubikey.md) の複数鍵の案)
- **fly 1 社に寄る**: 料金やプランの変更 (2026-11-23 に Free プランが再導入されたばかり) で困ったときの逃げ先は, 同じ `host.js` が動く所 (手元の Mac, VPS)。
  `host.js` は Node.js の組み込みだけなので移しやすい
- **レビューのしやすさ**: GitHub の PR の差分・コメントの代わりになる画面が html-ui にまだ足りない (コメントは無い)

## 決まったこと (2026-11-29, ユーザー)

- DNS (narumincho.com) は Cloudflare をそのまま使う。「Cloudflare なし」は Workers・D1・R2 などをやめること
- `host.mjs` のような JS は definy のパーツの文字列に入れる (今の `definy.node-host-script` と同じ)。
  置くときは拡張子を `.mjs` ではなく `.js` にし, 同じフォルダに `package.json` (`{"type": "module"}`) を置く。
  この文書でも以下 `host.js` と呼ぶ (今の fly と `definy.node-host-script` の中の名前は `host.mjs` のまま。次に `definy.node-host-script` を変えるときにそろえる)
- 段階 0 から始める

## 決めること (ユーザー)

1. ~~「Cloudflare なし」に DNS (narumincho.com) も入るか~~ → 入らない。DNS は Cloudflare のまま (2026-11-29)
2. 紹介スライド (`/about/`) を html-ui に作り直すか, やめるか
3. GitHub のリポジトリは最後にアーカイブか, 消すか (おすすめはアーカイブ)
4. ブートストラップで最初に信じるもの (`host.js` を取る URL, opus5.5 のアカウント ID, リリースのハッシュ) をどこに書いておくか。
   案: 公開サーバーの決まった URL と, ユーザーが手元に保管するメモ (README の代わり)

関連: [mcp-self-hosting.md](mcp-self-hosting.md) (完全セルフホストの計画), [fly-io.md](fly-io.md), [raspberry-pi.md](raspberry-pi.md) (`host.mjs`),
[source-in-store.md](source-in-store.md) (`seeds/store/`), [local-server.md](local-server.md)
