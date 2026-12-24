// カレンダーの1日のまとめ
const test = require('node:test');
const assert = require('node:assert');
const Calendar = require('../calendar-core.js');

const day = { date: "2026-12-28", note: "", tasks: [
  { kind: "measure", title: "朝：寸法・重量", ids: ["a", "b", "c"] },
  { kind: "test", title: "試験", ids: ["a", "b", "c"] },
  { kind: "drycheck", title: "乾燥1回目の全乾の確認：支圧", ids: ["x", "y"], count: 56 },
  { kind: "drystart", title: "乾燥2回目を開始：支圧", ids: ["x", "y"], count: 32 },
  { kind: "rework", title: "再加工の後", ids: ["d"] },
] };

test('種類ごとに1行、決まった順、乾燥は確認と開始を分けて数（count）で出す', () => {
  const rows = Calendar.summarizeDay(day);
  assert.deepStrictEqual(rows.map(row => [row.key, row.total]), [["measure", 4], ["test", 3], ["drycheck", 56], ["drystart", 32]]);
  assert.strictEqual(rows[0].done, null);
  assert.strictEqual(rows[0].finished, false);
});

test('済の数：全部の工程が読めたときだけ足す', () => {
  const progress = { measure: { done: ["a", "b", "c"] }, rework: { done: ["d"] }, test: { done: ["a"] }, drycheck: null, drystart: { done: [] } };
  const rows = Calendar.summarizeDay(day, task => progress[task.kind]);
  const byKey = Object.fromEntries(rows.map(row => [row.key, row]));
  assert.deepStrictEqual([byKey.measure.done, byKey.measure.finished], [4, true]);
  assert.deepStrictEqual([byKey.test.done, byKey.test.finished], [1, false]);
  assert.strictEqual(byKey.drycheck.done, null);
  assert.deepStrictEqual([byKey.drystart.done, byKey.drystart.finished], [0, false]);
});

test('工程のない日は空', () => {
  assert.deepStrictEqual(Calendar.summarizeDay({ date: "2026-12-17", note: "測定なし", tasks: [] }), []);
});

test('重量測定日・暴露終了日を日ごとにまとめる（「-」や空は飛ばす）', () => {
  const days = Calendar.specimenDays([
    { specimen_id: "A", next_measurements: "2026/12/24", expected_end: "-" },
    { specimen_id: "B", next_measurements: "2026/12/24", expected_end: "2027/1/5" },
    { specimen_id: "C", next_measurements: "", expected_end: "" },
  ]);
  assert.deepStrictEqual(days.get("2026-12-24"), { weigh: ["A", "B"], end: [] });
  assert.deepStrictEqual(days.get("2027-01-05"), { weigh: [], end: ["B"] });
  assert.strictEqual(days.size, 2);
});

test('週は月曜はじまり（年をまたぐ）', () => {
  assert.deepStrictEqual(Calendar.weekOf("2027-01-01"), ["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"]);
  assert.strictEqual(Calendar.weekOf("2026-12-27")[0], "2026-12-21");
});
