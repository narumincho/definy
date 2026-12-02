このリポジトリにはもうプログラムのコードもドキュメントもありません (2026-12-02。TypeScript と npm は段階 3, docs/ は段階 4 で消した)。
definy のパーツの正本は公開サーバー (https://definy-html-narumincho.fly.dev) のストアのコミットで, 変更は手元の definy サーバー `host.js` の MCP でします。

- ドキュメントは definy のプロジェクト `docs` (モジュール `docs`, 1 文書 1 パーツの Markdown の String)。
  読むのは https://definy-html-narumincho.fly.dev/docs か MCP の `definy_get_part {"project": "docs", "part": "docs.<名前>"}`。
  まず `docs.local-server` (手元のサーバーの使い方) と `docs.docs` (文書の読み書き) を読む
- `host.js` は `curl -o host.js https://definy-html-narumincho.fly.dev/host.js` で取り, 同じフォルダに `package.json` (`{"type":"module"}`) を置いて
  Node.js 26 以上で `node host.js --port 8789 --data-dir <account.json を置いたフォルダ>` で動かす。MCP は `http://127.0.0.1:8789/mcp`
  (`Authorization: Bearer <data-dir/mcp-token>`)。最初に `definy_pull` で fly から全部取ってくる
- 自分のブランチで変えて `definy_run_tests` を `compiled` なしと `compiled: true` の両方で通してから `definy_merge_branch` し, `definy_push` で fly に送る
- 作業で新しく判明したノウハウや definy の仕様は, `docs` のパーツを新しく作るか追記する (`docs.docs` の「書く」)

まともに稼働している本番環境はまだないため破壊的変更を入れても問題ありません。
