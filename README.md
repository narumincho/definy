# definy

シンプルな純粋関数型言語でビジュアルプログラミング言語, 実用を目指して開発しているプログラミング言語

![definyのスクリーンショット](https://repository-images.githubusercontent.com/168463361/72534f00-ec72-11e9-94f3-370ab473bc28)

- [vibe coding版definy](https://definy.narumincho.com/)
  開発中のためデータをよく削除しています
- [firebase版definy](https://definy.app/)

## 構成 (2026-12-02)

TypeScript と npm は使わず, definy のパーツだけで動いています ([git・GitHub・Cloudflare をやめる道筋](docs/leave-git-github-cloudflare.md) の段階 3)。

- 公開サーバー: [definy-html-narumincho.fly.dev](https://definy-html-narumincho.fly.dev/) (fly.io)。definy の `host.js` が, definy で書いた
  サーバー (`html-ui.fly-handle`) をコンパイルした Wasm を動かす。パーツの正本はここのストアの署名済みのコミット
- 手元のサーバー: 同じ `host.js` を Node.js 26 以上で動かす。MCP (`/mcp`) でパーツを読み書き・テスト・実行し, 公開サーバーと同期する

```sh
curl -o host.js https://definy-html-narumincho.fly.dev/host.js
echo '{"type":"module"}' > package.json
node host.js --port 8789 --data-dir ~/.definy-local   # data-dir に account.json (鍵) を置くと, その鍵で署名する
```

詳しくは [docs/local-server.md](docs/local-server.md) の「今の使い方」。

## ディレクトリ

- `docs/`: 設計とノウハウ。TypeScript があったころのファイル名やコマンドも経緯として残っている
- `fly/fly.toml`: fly.io の公開サーバーの設定 ([docs/fly-io.md](docs/fly-io.md))
- `proto/`: RPC の形の説明 ([docs/connect-rpc.md](docs/connect-rpc.md))

TypeScript + React + Void 版 (definy.narumincho.com) のソースは, git の履歴 (2026-12-02 より前) にある。
