# 強度試験の入力ページ Implementation Plan

**Goal:** スマホで工程（回収→ShopBot→詳細な加工→重量→寸法）を記録し、重量・寸法を連続入力する。
**Architecture:** 追記だけの記録（`Strength_Log`）から今の状態を計算する。計算は `strength-core.js`（DOMに触れない）、画面は `strength.html`、保存はGAS。
**Spec:** `docs/superpowers/specs/2026-11-30-strength-input-design.md`
**実行:** このセッションで順に行う。公開（push）は矢野さんが画面を見てから。

## Global Constraints
- 記録の列：`entry_id, recorded_at, target_id, stage, item, value, note`。書き換えず追記する。
- stage／item：`shopbot`／`""`、`detail`／`tab|compression|shear|moisture`、`weight`／`""`、`size`／`width|thickness|length`
- 確認のしきい値：重量±20%、寸法±5%。同じ試験・同じ方向（層）の記録が5体未満のときは桁だけを見る。
- 公開リポジトリに重量・寸法・合言葉を置かない。数字キーは左右どちらの片手でも打てる。

## Review Focus
1. 送信の応答だけが失われて再送された → `entry_id` が同じなら二重に書かない（Task 3）
2. GASが古いまま → 入力を始めさせない。試験体一覧を記録と取り違えない（Task 1）
3. 送信中に次の値を入れた → 送信待ちから消えない（Task 4）
4. 取り消した値 → 未測定に戻り、残りの数に入る（Task 1）
5. シートが文字を数値や日付に変える → 文字として書き、表示どおりに読む（Task 3）

## Task 1: `strength-core.js`（Test: `tests/strength-core.test.js`）
- `latestEntries(log) -> Map`（キー `target|stage|item`。`recorded_at` が新しいもの。同時刻は後の行。空の値は取り消し）
- `sizeItems(test) -> string[]`、`detailItems(pieces) -> string[]`、`needsWeight(test) -> boolean`
- `conditionProgress(condition, pieces, latest, specimens) -> {recovery, shopbot, detail, weight, size, next}`
- `checkValue(value, kind, peers) -> {level: "ok"|"confirm"|"invalid", message}`
- `isStrengthLog(json) -> boolean`、`mergeLog(serverLog, queue) -> log`
- [ ] テスト → 失敗を確認 → 実装 → 成功を確認

## Task 2: `scripts/export_strength_pieces.py` → `data/strength_pieces.json`
- `{source, processed_hint: [panel], pieces: [{id, panel, condition, test, group, label, position, dic, note}]}`。433行、IDの重複なし。
- [ ] 書き出して件数と、重量・寸法が入っていないことを確認

## Task 3: GAS全文ファイル（`C:\Users\pinky\UTokyo\Labo\GAS\`、リポジトリの外）
- POST `strength_log` `{entries}` → `{status, saved: [entry_id]}`、GET `get_strength_log` → `{status, data}`
- [ ] 模擬環境で、新規・二重・不正な行・同時書き込み・既存の全機能を確認

## Task 4: `strength.html`、`header.js` のメニュー
- [ ] 送信を模擬に替えて、工程の記録、重量・寸法の連続入力、取り消し、測り直し、通信断、送信中の追加入力を確認
- [ ] 412×842と横画面で表示を確認
