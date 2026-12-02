このリポジトリにはもうプログラムのコードはありません (2026-12-02 に TypeScript と npm を消した。docs/leave-git-github-cloudflare.md の段階 3)。
definy のパーツ (core, std, definy, html, html-ui, host-release など) の正本は公開サーバー (https://definy-html-narumincho.fly.dev) のストアの
コミットで, 変更は手元の definy サーバー `host.js` の MCP でします (docs/local-server.md「今の使い方」)。

- `host.js` は `curl -o host.js https://definy-html-narumincho.fly.dev/host.js` で取り, 同じフォルダに `package.json` (`{"type":"module"}`) を置いて
  Node.js 26 以上で `node host.js --port 8789 --data-dir <account.json を置いたフォルダ>` で動かす。MCP は `http://127.0.0.1:8789/mcp`
  (`Authorization: Bearer <data-dir/mcp-token>`)。最初に `definy_pull` で fly から全部取ってくる
- ビルトインの main には opus5.5 の鍵 (`account.json`) でないとコミットできない。自分のブランチ (`definy_create_branch`) で変えて
  `definy_run_tests` を `compiled` なしと `compiled: true` の両方で通してから `definy_merge_branch` し, `definy_push` で fly に送る
- 手元のサーバー自身 (MCP のツール, html-ui, 土台の JS, `host.js`) を変えたら `definy_run_io` で `@html-ui.build-release` (project html-ui) を動かして
  リリースを作り直す。コンパイラを変えたら `@definy.build-stage1` で stage1 を作り直す (docs/self-hosting.md)
- fly へのデプロイ (`html-ui.deploy-fly`) はユーザーの確認を取ってから
- クラウドのストアは消えるので, 作業の終わりには必ず `definy_push` で fly に送る

作業で新しく判明したノウハウや definy の仕様があれば docs/ 以下のドキュメントを新しく作るか追記してください
(docs の中の TS のファイル名や `npm run` のコマンドは経緯として残っているもの)。

まともに稼働している本番環境はまだないため破壊的変更を入れても問題ありません。
