# 開発者ガイド

[README](../README.md) に戻る · [配備・リリース](deployment.md)

## 開発と検証

Node.js 20.19 以上が必要です。CI と同じ 22 を推奨します（単体テストに使う Vitest 5 は、Node.js 20 を公式の対応範囲に含めていません）。

```bash
npm ci              # 依存パッケージのインストール
npm run dev         # 開発サーバー（http://localhost:5173/）
npm run typecheck   # 型チェック
npm test            # 単体テスト（Vitest + jsdom）
npm run build       # 型チェック + 本番ビルド（dist/ に出力）
npm run check       # 型チェック + 単体テスト + 本番ビルド（変更後の基本の確認）
npm run preview     # ビルド結果の確認
npm run test:release # リリース用スクリプトのテスト
npm run test:e2e    # E2E テスト（Playwright。事前に npm run build が必要）
```

PR の CI（[ci.yml](../.github/workflows/ci.yml)）は型チェック・単体・ビルド・リリース用スクリプト・配布 ZIP の静的配信・全 E2E を検証します。

E2E テストを初めて実行する場合は `npx playwright install chromium` でブラウザを取得してください。
E2E テストはビルド結果を `/editor/` 配下で配信し、GitHub Pages のサブパス配備を再現して実行します。

## ディレクトリ構成

```
src/
  core/      タブモデル・タブ一覧の絞り込み・画面分割モデル・差分計算・検索・改行コード・文字コード・バックアップ・Markdown 変換（DOM 非依存）
  editor/    CodeMirror の構成、タブごとの EditorState 管理、言語の遅延読み込み、テーマ
  storage/   保存処理（StorageBackend インターフェース、localStorage 実装、自動保存制御、スキーマ）
  files/     ファイルの読み込み・書き出し、ZIP 一括書き出し、差分結果のテキスト化
  ui/        メニュー・タブバー・編集ペイン・ステータスバー・検索パネル・ダイアログ等の UI 部品
  app/       各部品をつなぐアプリ本体、コマンド、メニュー定義、ショートカット
tests/
  unit/      単体テスト
  e2e/       E2E テスト
  release/   リリース用スクリプトのテスト
public/      配布物へそのまま入るファイル（favicon、LICENSE.txt、THIRD-PARTY-NOTICES.txt）
scripts/     リリース用スクリプト、配布 ZIP の確認用サーバー（配布物には含めない）
```

保存処理は `StorageBackend` インターフェース（[src/storage/backend.ts](../src/storage/backend.ts)）で抽象化しており、IndexedDB 等の実装へ差し替えられます。
保存データにはスキーマバージョンを持たせており、形式を変更する場合は [src/storage/schema.ts](../src/storage/schema.ts) の `SCHEMA_VERSION` と `migrate` を更新します（v0.2.0 でスキーマ v2 に更新し、v1 のデータは読み込み時に自動で移行します）。

画面の見た目や操作部品を変更する場合は、先に [デザイン方針](../DESIGN.md) を確認してください。色・寸法の正本は [src/styles/main.css](../src/styles/main.css) のトークンです。

差分比較は、差分の計算と統一差分形式への整形（[src/core/diff.ts](../src/core/diff.ts)）、比較元・比較先の強調表示を各タブの EditorState に持たせる拡張（[src/editor/diffMarks.ts](../src/editor/diffMarks.ts)）、結果表示の読み取り専用ビューの拡張（[src/editor/diffResult.ts](../src/editor/diffResult.ts)）、比較の進行とペイン配置の復元（[src/app/diffController.ts](../src/app/diffController.ts)）に分かれています。結果表示は `EditorManager` の一時的なビュー（タブではない読み取り専用の EditorState）として表示し、ペインのタブの本文・Undo 履歴は退避して、終了後にそのまま復元します。

画面分割は、どのペインにどのタブを表示するかを `PaneLayout`（[src/core/paneLayout.ts](../src/core/paneLayout.ts)）が、ペインごとの CodeMirror の表示を `EditorManager`（[src/editor/editorManager.ts](../src/editor/editorManager.ts)）が担当します。タブの一覧・順序は従来どおり `TabStore` が管理します。

保存データのキーは `webTextEditor:` で始まります。保存スキーマとバックアップ形式は別に管理し、変更時は既存データの読み込み・移行も検証してください。バックアップの利用上の互換性は [利用ガイド](user-guide.md#保存上の注意) を参照してください。

## 利用ライブラリ

- [CodeMirror 6](https://codemirror.net/)（MIT）。差分の計算に `@codemirror/merge` を利用しています
- [marked](https://marked.js.org/)（MIT）
- [DOMPurify](https://github.com/cure53/DOMPurify)（Apache-2.0 / MPL-2.0）
- [fflate](https://github.com/101arrowz/fflate)（MIT）。一括書き出しの ZIP 生成に利用しています

このエディタ自身は [MIT License](../LICENSE) です。ビルドした JavaScript に含まれる第三者のコードの著作権表示と許諾文は、[public/THIRD-PARTY-NOTICES.txt](../public/THIRD-PARTY-NOTICES.txt) にまとめ、自身の許諾文（`public/LICENSE.txt`、ルートの `LICENSE` と同じ内容）とともに `dist/` と配布 ZIP へ同梱します。同梱する依存ライブラリを追加・更新・削除した場合は、この通知を合わせて更新してください。
