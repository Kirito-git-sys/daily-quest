# デイリークエスト

毎日3つのクエストをクリアしてレベルを上げる、iPhone向けのPWA（個人用）。

- データは端末の中（localStorage）だけに保存し、外部には送りません
- オフラインで動きます（Service Worker）
- 外部ライブラリ・外部画像は使っていません。背景イラストは `tools/make-scenes.mjs` でコードから生成しています

テスト: `TZ=Asia/Tokyo node tests/run-node.mjs`
