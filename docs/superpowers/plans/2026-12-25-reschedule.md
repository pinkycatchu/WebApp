# 予定をアプリで動かす Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 試験片ごとに、その日の予定（工程をまとめて）を別の日へ動かせるようにし、ホームとカレンダーに反映する。

**Architecture:** 動かした記録を `Strength_Log`（stage `move`、item 元の日、value 先の日）に追記し、`schedule-core.js` の `applyMoves` で schedule.json に重ねてから表示する。ダイアログと送信は新しい共通部品 `reschedule.js`。

**Tech Stack:** プレーンJS（UMD）、node:test、Python unittest。

**Spec:** `docs/superpowers/specs/2026-12-25-reschedule-design.md`

## Global Constraints
- `alert()`/`confirm()` は使わず `window.showAlert`/`showConfirm`。
- 色は DESIGN.md（シアン `#3ba6f1`/`#3398e1`、stone、警告は red）。
- 共通部品を変えたら全ページの `?v=` を `20261225a` に上げる。
- GASは変えない。記録は追記だけ、空の値は取り消し。
- 乾燥（`count` のある工程）は動かさない。

## Review Focus
- 動かした先でまた動かす（12/29→12/30→1/4）：元の日（12/29）をキーにして1件になる。
- 元の日へ戻す：空の値を書き、`moved` の印が消える。
- 先の日に同じ kind・title の工程がある：その工程に足す（重複IDを作らない）。
- 動かした結果、元の日の工程が空：工程を消す（済の数が 0/0 にならない）。
- 送信できない（オフライン）：`strength_queue` に残り、表示は動いた後のまま。

---

### Task 1: `schedule-core.js` に重ね方と記録・注意を足す

**Files:** Modify `schedule-core.js`; Test `tests/schedule-core.test.js`

**Interfaces (Produces):**
- `applyMoves(schedule, latest) -> schedule`（新しいオブジェクト。動かした ID は先の工程の `moved[id] = 元の日`）
- `moveEntries(schedule, ids, fromDate, toDate) -> [{target_id, stage:"move", item, value}]`（`schedule` は重ねた後。item は `moved[id]` か fromDate。toDate が元の日なら value は ""）
- `moveWarnings(schedule, ids, toDate, latest) -> string[]`（重ねた後の予定で、ids の白塗りの日と試験の日を見る。白塗りの記録があればその日。`Strength.paintTooLate`）

- [ ] テスト：12/18 の C1-U を 12/19 へ → 12/18 の measure・gauge・test から消え、12/19 に同じ3工程ができ `moved` が 12/18。
- [ ] テスト：連続移動・元に戻す・同じ工程に足す・空の工程を消す・乾燥は動かない（Review Focus）。
- [ ] テスト：B1-U の試験を白塗り 12/22 の翌日へ → 注意1件。2日後なら 0件。
- [ ] 実装、`node --test "tests/*.test.js"` 全部 pass、commit。

### Task 2: `reschedule.js`（ダイアログと送信）

**Files:** Create `reschedule.js`

**Interfaces (Produces):** `window.Reschedule.open({ schedule, fromDate, ids, toDate?, latest, onSaved })`。パネルごとのチェック（既定すべて）、`toDate` 未指定なら日付入力。`moveWarnings` があれば `showConfirm`。保存は `strength_queue` に追記→ `strength_log` をPOST→保存できたものを除く。`onSaved()` で呼び出し元が描き直す。

- [ ] 実装、commit（画面の確認は Task 4）。

### Task 3: ホームとカレンダーにつなぐ

**Files:** Modify `index.html`, `calendar.html`, 全ページの `?v=`

- [ ] index：`renderSchedule` で `applyMoves` 後の予定を使う。「前の日の残り」のパネル行に「別の日へ」。今日の予定の下に「先の予定から持ってくる」（今日より後の14日、日・パネルごと、押すと toDate=今日）。動かした片に「12/29から」。古い「クロコに頼んで」の一文を差し替え。
- [ ] calendar：`loadLog` 後に `applyMoves` した予定で描く。日の画面のパネルごとに「別の日へ」。動かした片に元の日。
- [ ] `?v=` を全ページ 20261225a に。

### Task 4: 取り込みスクリプトと確認

**Files:** Modify `scripts/import_strength_log.py`（`IGNORED_STAGES` に `move`）, `tests/test_import_strength_log.py`, `CLAUDE.md`

- [ ] テスト：move の記録は problems に出ない。Python tests OK。
- [ ] ブラウザで模擬（GASのfetchをスタブ）：ホームとカレンダーで動かし、表示と送った記録を確認。
- [ ] CLAUDE.md に一段落、commit。
