# HTML の木 (`html` プロジェクト)

HTML 要素の木を表す型, 文字列のエスケープ, 木を文字列にする関数だけを持つ汎用のプロジェクト (2026-11-29)。
html 版の UI ([html-ui.md](html-ui.md)) とは関係なく, どのプロジェクトからも使える。html-ui はこれを使ってページを組み立てる。

- 正本は definy のストアの **`html` プロジェクト** (モジュール `html`, `main` の作成者は opus5.5)。html-ui と同じく
  `seeds/store/` にも GitHub にも置かない。手元のサーバーの MCP (`definy_create_project`, `definy_commit_parts`) で書き,
  `definy_push` で公開サーバーに送る
- 他のプロジェクトからは `@html.to-string` のように参照する。型検査とコンパイルは各プロジェクトの `main` の最新のコミットのパーツを
  見る ([project.md](project.md)「型検査」) ので, 使う側を push する前に `html` を push しておく

## 型

```text
html.attribute = Record{name: String, value: String}
html.node = Union{
  #element(Record{name: String, attributes: List<@html.attribute>, children: List<@html.node>}),
  #text(String)
}
```

- 節は要素とテキストだけ。HTML の文字列をそのまま入れる節 (raw) は作らなかった (2026-11-29 ユーザーの決定)。
  テキストと属性値は `html.to-string` が必ずエスケープするので, 使う側がエスケープを忘れることがない
- 属性値はエスケープ前の文字列。値の無い属性 (`required` など) は値を `""` にする (`required=""` と書かれ, HTML では同じ意味)
- 名前 (要素名・属性名) は確かめない

## 関数

| パーツ                                                        | すること                                                                                                            |
| :------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------ |
| `html.escape-text(text)`                                      | 要素の中身のテキスト: `&` `<` `>` を `&amp;` `&lt;` `&gt;`                                                          |
| `html.escape-attribute(text)`                                 | `"` で囲んだ属性値: `&` `"` `<` `>` を `&amp;` `&quot;` `&lt;` `&gt;`                                               |
| `html.to-string(node)`, `html.nodes-to-string(nodes)`         | 木を文字列に                                                                                                        |
| `html.document-to-string(root)`                               | `<!doctype html>` と根 (ふつうは `html` 要素)                                                                       |
| `html.element(name, attributes, children)`, `html.text(text)` | 節を作る                                                                                                            |
| `html.attribute-of(name, value)`                              | 属性を作る (`{name: ..., value: ...}` と書いても同じ)                                                               |
| `html.concat(lists)`                                          | 節のリストのリストを 1 つのリストに (子をいくつかの部品から作るとき)                                                |
| `html.is-void-element(name)`                                  | 終了タグと子の無い要素か (`area` `base` `br` `col` `embed` `hr` `img` `input` `link` `meta` `source` `track` `wbr`) |
| `html.is-raw-text-element(name)`                              | 中のテキストをエスケープしない要素か (`script` `style` `xmp` `iframe` `noembed` `noframes` `plaintext`)             |

文字列にする規則は HTML の仕様の直列化 (serializing HTML fragments) に合わせた:

- 空要素は `<br>` のように子と終了タグを書かない (子があっても捨てる)
- `script` `style` などの子のテキストはエスケープしない (`html.node-to-string` の `raw_text`)。中に `</script>` があると壊れるのは仕様と同じ
- 属性値の `<` `>` もエスケープする (2025 年に仕様とブラウザが変えた。mutation XSS を防ぐため)。`&nbsp;` (U+00A0) は書き換えない
- `textarea` と `title` の中身はふつうのテキストとしてエスケープする (どちらも `&lt;` を `<` に戻して読むので同じ)

テストは `html.test-*` (`definy_run_tests` `{"project": "html"}`。6 個)。

## 書き方の例

```text
@html.to-string(
  node: @html.element(
    name: "a",
    attributes: [{name: "href", value: @core.string-concat(left: "/p/", right: $0)}],
    children: [@html.text(text: $0)]
  )
)
```

`$0` が `a"<b` なら `<a href="/p/a&quot;&lt;b">a"&lt;b</a>`。

## html-ui を木で組み立てる形にした (2026-11-29)

html-ui は `html-ui.escape` で文字列を直接つないでいたのを, 全てのページを `html.node` の木で組み立てて
`html.document-to-string` で 1 度だけ文字列にする形にした (61 パーツ。`html-ui.escape` は消した)。

- `html-ui.page(language, title, body: List<@html.node>)` がページの枠 (`html` `head` `body` `header` `main`) を作る
- HTML を返していた部品は `@html.node` (1 つの要素) か `List<@html.node>` (0 個以上) を返す。空文字列だった所は `[]`
- `html-ui.text` (表示言語の文字列) は文字列のまま。リンクや `<code>` を含む文は `html-ui.text-nodes(language, en, ja, eo)`
  で言語ごとの節のリストを選ぶ
- 足した部品: `html-ui.text-element(name, text)`, `html-ui.link(href, text)`, `html-ui.labeled(label, control)`,
  `html-ui.option(value, label, selected)`, `html-ui.hidden-json(name, value)`, `html-ui.nodes-join(lists, separator)`
- ページの出力は前と同じ (書き換える前後で手元の 165 ページを HTML のパーサーで読んで比べ, 違いは新しいコミットとパーツの分だけだった)。
  文字列としての違いは 2 つ: テキストの `"` を `&quot;` にしなくなった, 値の無い属性が `required=""` になった。
  404 のページは `html` `head` `body` を持つ文書にした
- 速さはほぼ同じ (手元の Node.js で `/p/definy/main?q=string` 約 0.5 秒, `/h/definy/main` 約 0.65 秒。どちらも書き換え前と誤差の範囲)。
  時間のほとんどはストアの読み込みとテキストの処理で, 木を作って文字列にする分は小さい

気をつけること:

- `core.list-map` などに渡すラムダの引数名は関数の型の引数名 (`item`) と同じにする (違うと `function parameter name does not match`)
- `let` にラムダを置くと型が付かない (部品は別のパーツにする)
- 型を変えたパーツが 61 個あっても, `definy_commit_parts` の 1 回のコミット (型検査込みで約 2.7 秒) で通った

前後の比べ方: 手元のサーバー (`--ui-port 8788`) の html-ui をリンクをたどって保存し (`crawl.mjs`), 2 つのフォルダを
Python の `html.parser` で読んだトークン (タグ, 並べ替えた属性, つないだテキスト) で比べる (`cmp.py`)。
道具とパーツの写しは project-files の `html-tree-2026-11-29/`。
