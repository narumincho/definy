# コミットするファイルと生成するファイル

> [!NOTE]
> 2026-12-02 に TS のビルド (`npm run build:seeds`, `wasm/*.wasm`, `public/`) を消した ([leave-git-github-cloudflare.md](leave-git-github-cloudflare.md) の段階 3)。
> 今のビルドは definy のプログラム (リリースは `html-ui.build-release`, stage1 は `definy.build-stage1`)。この文書は経緯として残す。


seed やコンパイラから作れるものはコミットせず、`npm run dev` / `npm run build` / `npm test` のたびに作る。

| ファイル                                | コミット | 作り方・理由                                                                                                                                                                                                                                                                 |
| --------------------------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `seeds/store/`                          | する     | ビルトインのプロジェクトの正本 (opus5.5 が署名したイベントと中身. [source-in-store.md](source-in-store.md))                                                                                                                                                                  |
| `wasm/stage1.wasm`                      | する     | definy 製コンパイラ自身のバイナリ。stage1 は今の stage1 でしかコンパイルできないので、ブートストラップの種として残す。再生成は `npm run build:stage1` ([self-hosting.md](self-hosting.md))                                                                                   |
| `seeds/seed_bundle_fingerprint.json`    | する     | seed バンドルの指紋。Worker が import するので型検査 (`npm run check`) の時点で必要。`npm run build:seeds` が書き、`src/seed_bundle.test.ts` が seed と一致するか確かめる                                                                                                    |
| `src/story/story_slides.generated.json` | する     | 紹介スライドの値 `story.slides` の式。ブラウザが読むので `npm run check` の時点で必要。`npm run build:seeds` が書き、`src/seed_bundle.test.ts` が `seeds/store/` と一致するか確かめる                                                                                        |
| `wasm/type_checker.wasm`                | しない   | `npm run build:seeds` が seed の `core.type-check-against` を stage1 でコンパイルして作る。Worker が `?module` で取り込み, `SubmitEvent` の型検査に使う ([self-hosting.md](self-hosting.md) の「definy 製型チェッカーの実行」)。`dev` / `build` の前と Vitest の起動時に作る |
| `public/__definy_seed_bundle.json`      | しない   | `npm run build:seeds` (`scripts/generate_seed_bundle.ts`) が `seeds/store/` と `wasm/stage1.wasm` から作る。Ed25519 の署名は決定的なので何度作っても同じになる。`dev` / `build` の前と Vitest の起動時 (`src/test_global_setup.ts`) に作る                                   |

## stage1.wasm の配信

- ブラウザ: `src/wasm_browser.ts` が `new URL("../wasm/stage1.wasm", import.meta.url)` で参照し、Vite がハッシュ付きの静的アセット (`/assets/stage1-<hash>.wasm`) として出力する。
  `import url from "../wasm/stage1.wasm?url"` は Void の dev サーバーがその JS モジュールを `Content-Type: application/wasm` で返し、ブラウザが読み込めないので使わない
- Worker: 使わない (以前は `DeployService` のために `?module` でバンドルに入れていた。デプロイはブラウザで動かすようにした, [cloudflare-workers.md](cloudflare-workers.md))

以前は `public/stage1.wasm` (コピー)、`seeds/seed_bundle.json` と `public/__definy_seed_bundle.json` (同じ内容の 2 つ)、seed バンドルの CAS の `stage1` キー (base64) と、同じものを何重にもコミットしていた。

- seed バンドルの CAS の `stage1` キーは 2026-11-29 に戻した (コミットはしない。`npm run build:seeds` が `wasm/stage1.wasm` から入れる)。
  `GET /virtual/wasm/stage1` で配り, html 版のブラウザ実行が式をコンパイルするのに使う ([run-location.md](run-location.md))
