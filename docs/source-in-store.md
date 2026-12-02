# 正本を seeds JSON から definy のストアへ移す

> [!NOTE]
> 2026-12-02 に `seeds/store/`, `npm run export:store`, `npm run build:seeds` を消した ([leave-git-github-cloudflare.md](leave-git-github-cloudflare.md) の段階 3)。
> 今の正本は公開サーバー (fly, `https://definy-html-narumincho.fly.dev`) のストアのコミット (opus5.5 の署名) で, git には置かない。
> 編集は手元の `host.js` の MCP で `definy_commit_parts` → `definy_push` ([local-server.md](local-server.md)「今の使い方」)。
> バックアップは手元の Mac の写し (`~/definy-backup/sync.sh`) と fly のボリュームのスナップショット。この文書は経緯として残す。


[mcp-self-hosting.md](mcp-self-hosting.md) の 4 段目の計画 (2026-11-08)。
今は `seeds/*.json` が definy / core / std / wasi / wasm / sample / story のパーツの正本で,
人間やエージェントが JSON を直接書き換え, `npm run build:seeds` が開発用のシステムアカウントの鍵で署名したイベントにする。
これを, **definy のストアのコミット (自分の鍵で署名したもの) を正本** にし,
変更は手元のサーバー (`npm run serve`) の MCP (`definy_commit_parts`) でするように変える。

## 今の seeds の使われ方 (2026-11-08 に調べた)

| 使う所                                                    | 何をしているか                                                                                                                         |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `scripts/generate_seed_bundle.ts` (`npm run build:seeds`) | seeds を開発用のシステムアカウントの鍵で署名したイベント (2019-01-31T04:36:01Z から 1 秒) にし `public/__definy_seed_bundle.json` へ。 |
|                                                           | 同時に seeds のパーツを stage1 でコンパイルして `wasm/service.wasm` などサーバーの wasm 10 個を作る                                    |
| サーバー (Worker, 手元のサーバー)                         | `definy.ensure-seeded` が指紋の違う seed バンドルを D1 / SQLite に入れ, 新しい seed に無いシステムアカウントのイベントを消す           |
| `definy_pull` / `definy_push`                             | seed のイベントは同期しない (サーバーごとに自分の seed を入れるので)                                                                   |
| `scripts/regenerate_stage1.ts`                            | seeds の `core.compile-to-wasm` から `wasm/stage1.wasm` を作り直す                                                                     |
| `scripts/generate_value_decoders.ts`                      | 型パーツの宣言から `core.value-to-*` を生成し `seeds/core.json` に書き込む                                                             |
| `scripts/export_seeds.ts` (`npm run export:seeds`)        | サーバーのシステムアカウントの `main` の最新のコミットを seeds に書き戻す                                                              |
| Vitest のテスト約 15 個, `src/story/*`                    | `seeds/*.json` を直接読んでパーツを探す                                                                                                |
| `seeds/schemas/`, `scripts/generate_seed_schema.ts`       | seeds の JSON Schema (エディタでの手書き用)                                                                                            |

`html-ui` プロジェクトは既にストアだけで管理している ([html-ui.md](html-ui.md))。

## 問題

- システムアカウントの開発用の鍵はリポジトリにあって誰でも署名できる。今は seed のイベントを同期しないので害が無いが,
  正本をストアに置いて公開サーバーと同期するなら, 本当の持ち主の鍵で署名したコミットでないといけない
- サーバーの wasm (service.wasm など) はビルドのときに作るので, ビルド (GitHub Actions) がパーツを読める所に正本が要る
- 公開サーバー (Workers の無料プラン) は 1 回のリクエストの CPU が約 2 秒で止まる ([html-ui.md](html-ui.md))。
  definy プロジェクト全体 (パーツ約 1000) の最初のコミットを公開サーバーの `SubmitEvent` で型検査させると上限を超える見込み
- 言語の変更 (`core.expression` の形を変えるなど) をしたコミットは, 古いサーバーの型チェッカーでは通らない。
  今は seed を検査せずにストアに入れるので問題にならない

## 方針

1. **持ち主を narumincho のアカウントにする**。definy / sample / story のプロジェクトの `main` の作成者は
   アカウント narumincho (`-mTiIcLsq3lHIa0dsT8Z_mo47RLkGLPjRHTbFDotcJ8`. html-ui と同じ)。
   システムアカウントと開発用の鍵による seed の署名は無くす
2. **リポジトリには署名済みのイベントと中身をそのまま置く** (`seeds/store/`。手では書かない)。
   - `seeds/store/events/<イベントのハッシュ>` (署名済みの `SignedEvent` の CBOR) と
     `seeds/store/contents/<中身のハッシュ>` (パーツの定義の式の CBOR)。
     内容アドレスのファイルなので, 変わらないパーツは git でも同じファイルのまま
   - `seeds/store/heads.json`: プロジェクトごとに, ビルドに使う `main` のコミットのハッシュ
   - 中身はアカウント作成と, 各プロジェクトの `main` の先頭までのコミット (と使う中身)。
     ストア (手元のサーバー) から `npm run export:store` (仮) で書き出す
3. **ビルドは `seeds/store/` から読む**。`npm run build:seeds` は署名し直さず, そのイベントをそのまま seed バンドルにし,
   `heads.json` のコミットのパーツからサーバーの wasm を作る。テストや scripts も `seeds/*.json` の代わりに
   同じ読み込み (`src/store_seed.ts` 仮) からパーツを探す
4. **サーバーは今と同じく seed バンドルを検査せずに入れる**。これで最初の大きなコミットや言語の変更も,
   公開サーバーの `SubmitEvent` の上限や古い型チェッカーを通らずに入る (検査はビルド前に手元のサーバーでしている)。
   seed のイベントは本物のイベントなので同期してよい (`definy.sync-is-seed-event` は消す)
5. **変更の流れ**: 手元のサーバーで `definy_commit_parts` → `npm run export:store` → PR (TypeScript の変更と一緒に)。
   マージされてデプロイされると公開サーバーにも入る。他の人は `definy_pull` で取り込める。
   main 以外のブランチでの試しは今の definy のブランチの仕組みで, 公開サーバーに push してよい

GitHub はビルドの入力 (どのコミットを使うか) を決める場所として残り, 正本の編集は definy のストアでする。
Git でいう「サブモジュールのコミットを固定する」のに近い。html-ui はビルドに要らないので今どおり seeds に置かない。

### 他の案

- **ビルドが公開サーバーから読む** (リポジトリには `heads.json` のハッシュだけ): リポジトリは小さいが, CI が公開サーバーに頼り,
  PR のコミットを先に公開サーバーへ push する必要があり, 上の CPU の上限と言語の変更の問題に当たる
- **今の `export:seeds` の JSON をそのまま使う**: 手で書けてしまい正本が 2 つになる。署名が手元の鍵と合わない

## 段階

1. この計画 (docs) — PR #905
2. 読み書きの道具: `seeds/store/` の形式, ストアから書き出す `npm run export:store`, そこから seed バンドルとパーツを読む
   `src/store_seed.ts`。この段では `seeds/*.json` から作った seed とバイト単位で同じパーツになることをテストで確かめる — 済 (下の「書き出しと読み込み」)
3. 移行 — 済 (下の「移行 (3 段目)」): seeds の JSON の内容をアカウント opus5.5 (元 narumincho) の鍵でコミットして `seeds/store/` に置き,
   ビルド (`npm run build:seeds`) を `seeds/store/` から読むように切り替えた。seed の入れ替えの削除の規則を直し, `export:seeds` を消した。
   移行の途中の編集は `seeds/*.json` を直して `npm run commit:seeds`
4. 片付け — 済 (下の「片付け (4 段目)」と「編集の流れ」): `seeds/*.json`, `seeds/projects/`, JSON Schema (`module-seed.schema.json`),
   `commit:seeds`, 開発用のシステムアカウントの鍵を消した。テストとスクリプトは `seeds/store/` を読む。
   `generate_value_decoders.ts` は生成したパーツを `seeds/store/` にコミットする
5. 公開サーバーへの反映 — 済 (#910 のデプロイ, 2026-11-09): seed の入れ替えでシステムアカウントの古いイベントが消え, opus5.5 のコミットが入った

## 気をつけること

- 手元のストアにはもうシステムアカウントの definy プロジェクトがあるので, 移行は新しい `DEFINY_HOME` で始める
  (古いコミットの上には narumincho はコミットできない: `not_branch_creator`)
- テスト (Vitest) が開発用の鍵でコミットを作っている所は,narumincho の鍵はリポジトリに置けないので,
  テストで作るコミットは別のテスト用のアカウントで, 別のプロジェクトにする
- エージェントがクラウドで core を変えるには narumincho の鍵が要る (今は project files にある)

## 書き出しと読み込み (2 段目)

```sh
npm run export:store http://127.0.0.1:8787                     # 手元のサーバーから seeds/store/ へ
npm run export:store <baseUrl> -- --account=<ID> --projects=definy,sample --out=<dir>
```

- `src/store_export.ts` の `exportStoreSeed`: サーバーの `GetEvents` を全て読み (署名の正しいものだけ),
  アカウント `--account` の `main` の最新のコミットをプロジェクトごとに選び (`heads.json`), 親と取り込んだコミットをたどる。
  コミットの作者の `create_account` と, たどった全てのコミットのパーツの中身 (`GetContent` を 200 個ずつ) も書き出す。
  `--account` を省くと `$DEFINY_HOME/account.json` (無ければ `~/.definy/account.json`) のアカウント。
  ID が `-` で始まるので `--account=<ID>` と `=` でつなぐ
- `src/store_seed.ts` の `writeStoreSeed`: ハッシュの名前のファイルにする。前からあるファイルは消さない
  (古いコミットの中身も残るので, 祖先のコミットを他のサーバーが読める)
- `readStoreSeed`: ファイル名のハッシュと中身が合うか, `heads.json` のコミットの署名が正しいかを確かめ,
  seed バンドル (`SeedBundle`, イベントは新しい順) と `heads.json` のコミットのパーツの中身を返す。
  `storeSeedPartExpressions` はパーツ ID → 式 (`loadSeedPartExpressions` と同じ形)
- 確かめたこと (`src/store_seed.test.ts`): 今の seed で始めたサーバーからシステムアカウントで書き出して読み直すと,
  パーツの式が `seeds/*.json` を読んだものと全て同じで, `definy.handle-request` をコンパイルした wasm も
  `wasm/service.wasm` とバイト単位で同じ。CAS の中身を `decodePartDefinition` で読んで `partContentItem` で書き直すと
  1071 個全て同じハッシュになる
- 公開サーバーから html-ui (narumincho) を書き出すと 10 イベント (コミット 9 とアカウント作成) と中身 88 個で, 1 秒ほど

## 移行 (3 段目, 2026-11-09)

- 持ち主: アカウント `-mTiIcLsq3lHIa0dsT8Z_mo47RLkGLPjRHTbFDotcJ8`。2026-11-07 に narumincho の名前で公開サーバーに作り (html-ui の作者),
  2026-11-08 にユーザーの指示で opus5.5 に名前を変えた (`create_account` の出し直し. [event.md](event.md))。
  `seeds/store/` には, 公開サーバーにある元の `create_account` と, 名前を変える `create_account` と, プロジェクト
  `definy` / `sample` / `story` の最初のコミット (親なし, `seeds/*.json` の中身) が入っている
- ビルド: `scripts/generate_seed_bundle.ts` は `readStoreSeed` のイベントと中身に, 署名が不正なサンプル
  ([invalid-signature-debug.md](invalid-signature-debug.md)) を足したものを seed バンドルにする。サーバーの wasm は
  `heads.json` のコミットのパーツ (`storeSeedPartExpressions`) からコンパイルする
- seed の入れ替え (`definy.store-seed-statements`): 消すのは古い seed の時刻 (2019-01-31T04:36:01Z からの 1 秒) の
  イベントのうちバンドルに無いものだけにした。以前の「seed のアカウントのイベントのうちバンドルに無いもの」のままだと,
  公開サーバーの opus5.5 の html-ui のコミットがデプロイで消える ([system-account.md](system-account.md))
- 同期: seed のイベントは今の時刻の本物のイベントなので, `definy_pull` / `definy_push` でもそのまま送れる。
  `definy.sync-is-seed-event` (古い seed の時刻のイベントを送らない) は署名が不正なサンプルのために残した
- `src/store_seed.test.ts`: `seeds/store/` の seed で始めたサーバーから `export:store` すると同じ `heads.json` とイベントになり,
  パーツの式が `seeds/*.json` と全て同じ (違えば `npm run commit:seeds` を忘れている) で, service の wasm が同じになる
- テストで seed のプロジェクトを編集するもの: 開発用のシステムアカウントは main の作成者でなくなったので,
  新しいアカウントで新しいブランチを作って編集する (worker/type_check.test.ts の組み込みのパーツのテスト,
  e2e/ui.test.ts の `createEditor` / `loginAsEditor`。main と同じ中身のコミットを `branch` を変えて出す。中身はサーバーにあるので送らない)
- 鍵: `/mnt/project-files/html-ui/account-narumincho.json` (Claude のプロジェクトのファイル)。`npm run commit:seeds` は
  `$DEFINY_HOME/account.json` を読むので, その `accountName` を opus5.5 にしたコピーを置く

## 片付け (4 段目, 2026-11-10)

- ビルトインのパーツを読むのは `src/seed_parts.ts`: `loadSeedModule(name)` / `loadSeedModules()` (`heads.json` のコミットのモジュール.
  パーツの参照はパーツ ID の文字列), `loadSeedPartExpressions()` (パーツ ID → 式), `loadSeedPartNames()` (パーツ ID → `module.name`),
  `toPartPlaceholders` (パーツ ID を `{"$part": ...}` に戻す)。`readStoreSeed` は 1 プロセスで 1 回だけ (`loadStoreSeed`)
- `seeds/schemas/event-types.json` (ブラウザと Worker がイベントの形の検査に使う) は残した。`npm run build:schema` が
  `seeds/store/` の core の型パーツから, 参照を `{"$part": ...}` に戻して書く。`module-seed.schema.json` (JSON を手で書くための
  JSON Schema) は消した
- 紹介スライドの値 `story.slides` はブラウザで読むので, `npm run build:seeds` が `src/story/story_slides.generated.json` に書き出す。
  `npm run check` (tsc) が `build:seeds` より前に動くので指紋と同じくコミットする。`src/seed_bundle.test.ts` が `seeds/store/` と同じかを確かめる
- `scripts/generate_value_decoders.ts`: core の型パーツの宣言 (パーツ ID の参照) から `core.value-to-*` / `core.*-to-value` を作り,
  違えば `src/store_commit.ts` の `commitStoreSeedProject` で definy プロジェクトの次のコミットにして `seeds/store/` に書く
  (`--check` は比べるだけ)。`src/value_decoders.test.ts` も比べる
- `scripts/regenerate_stage1.ts` は `seeds/store/` のパーツを読む (コミットはしない)
- 署名が不正なイベントのサンプルのなりすまし先は, 開発用のシステムアカウントから definy の `main` の作者 (opus5.5) に変えた
  (seed バンドルの指紋が変わるので, 次のデプロイで seed の入れ替えが 1 回起きる)

## 編集の流れ

正本は `seeds/store/` (opus5.5 の署名) なので, 変えるには opus5.5 の鍵が要る (Claude はプロジェクトのファイル
`/mnt/project-files/html-ui/account-narumincho.json` の `accountName` を opus5.5 にしたコピーを `$DEFINY_HOME/account.json` に置く)。
ユーザーの Mac では, リポジトリ直下の `.definy-home/` (git 管理外. `.gitignore`) を `DEFINY_HOME` にして鍵を置く (2026-11-18 ユーザーの決定)。

ふつうの変更 (型検査を通るもの) は手元のサーバーの MCP でする:

```sh
npm run build:seeds                     # seed バンドルと wasm を seeds/store から作る
DEFINY_HOME=<鍵を置いたフォルダ> npm run serve -- --port 8787 --ui-port off
# MCP の definy_commit_parts で project: "definy" / "sample" / "story", branch: "main" にコミットする
DEFINY_HOME=<同じフォルダ> npm run export:store http://127.0.0.1:8787   # seeds/store/ に書き出す
npm run build:seeds                     # 指紋と story_slides.generated.json を更新
```

- `npm run serve` の代わりに, 空のストアから始めて fly から pull した `host.js` の手元のサーバーでもよい
  (local-server.md「空のストアから始める」。`DEFINY_HOME=<host.js の data-dir> npm run export:store http://127.0.0.1:8789` で書き出せる)。
  そのときの `main` の最新は fly のもの
- 新しい `DEFINY_HOME` で始めると, 起動時に `seeds/store/` の seed が入るので `main` の最新は `heads.json` のコミットになる。
  前の作業のストアが残っていると, そのコミットの上に積まれる (書き出すと `heads.json` もそれになる)
- `definy_commit_parts` は公開サーバーと同じ型検査を通す。2026-11-10 に sample に 1 パーツ足して 4 秒ほど,
  書き出しで増えるのは新しいコミットのイベント 1 つと中身 1 つ (変わらないパーツは同じファイルのまま)
- `export:store` はアカウントの `main` の最新のコミットを選ぶので, ブランチで作業したら `main` に取り込んでから書き出す

今のサーバーの型チェッカーでは通らない変更 (言語の変更, 型パーツから機械的に作るパーツ) は, サーバーを通さずに
`src/store_commit.ts` の `commitStoreSeedProject({ projectName, message, update })` で `seeds/store/` に直接コミットする
(`update` は今のモジュールを受け取って新しいモジュールを返す。同じ鍵が要る)。例は `scripts/generate_value_decoders.ts`。
