// 試験の予定（data/schedule.json）から、今日の予定と済の数を出す
const test = require('node:test');
const assert = require('node:assert');
const Strength = require('../strength-core.js');
const Schedule = require('../schedule-core.js');

const pieces = [
  { id: "NE-CLT-00-03-C1-U", panel: "NE-CLT-00-03", test: "縦圧縮", gauge: true, dic: false },
  { id: "NE-CLT-00-03-C1-M", panel: "NE-CLT-00-03", test: "縦圧縮", gauge: false, dic: false },
  { id: "NE-CLT-00-03-B1-U", panel: "NE-CLT-00-03", test: "ブロックせん断", gauge: false, dic: true },
  { id: "NE-CLT-00-03-B1-L", panel: "NE-CLT-00-03", test: "ブロックせん断", gauge: false, dic: true },
  { id: "NE-GLT-00-01-S1", panel: "NE-GLT-00-01", test: "支圧", gauge: false, dic: false },
];
const entry = (target, stage, item, value = "x") => ({ entry_id: `${target}${stage}${item}`, recorded_at: "2026-12-18T01:00:00Z", target_id: target, stage, item, value, note: "" });
const schedule = { days: [
  { date: "2026-12-17", note: "測定なし", tasks: [] },
  { date: "2026-12-18", note: "", tasks: [
    { kind: "measure", title: "朝", ids: ["NE-CLT-00-03-C1-U", "NE-CLT-00-03-C1-M", "NE-CLT-00-03-B1-U", "NE-CLT-00-03-B1-L"] },
    { kind: "gauge", title: "ゲージ", ids: ["NE-CLT-00-03-C1-U"] },
    { kind: "test", title: "試験", ids: ["NE-CLT-00-03-C1-U", "NE-CLT-00-03-C1-M"] },
  ] },
  { date: "2026-12-22", note: "", tasks: [{ kind: "paint", title: "白塗り", ids: ["NE-CLT-00-03-B1-U", "NE-CLT-00-03-B1-L"] }] },
] };

test('今日の予定と、その次の予定を選ぶ（日付は端末の日付）', () => {
  const { today, next } = Schedule.pick(schedule, new Date(2026, 11, 18, 9));
  assert.strictEqual(today.date, "2026-12-18");
  assert.strictEqual(next.date, "2026-12-22");
  const gap = Schedule.pick(schedule, new Date(2026, 11, 20));
  assert.strictEqual(gap.today, null);
  assert.strictEqual(gap.next.date, "2026-12-22");
  assert.deepStrictEqual(Schedule.pick(schedule, new Date(2027, 0, 9)), { today: null, next: null });
});

test('測定は、重量と寸法がそろって済。ブロックせん断の重量は階段で量る', () => {
  const latest = Strength.latestEntries([
    entry("NE-CLT-00-03-C1-U", "weight", ""), entry("NE-CLT-00-03-C1-U", "size", "width"),
    entry("NE-CLT-00-03-C1-U", "size", "thickness"), entry("NE-CLT-00-03-C1-U", "size", "length"),
    entry("NE-CLT-00-03-C1-M", "weight", ""),
    entry("NE-CLT-00-03-B1", "weight", ""), entry("NE-CLT-00-03-B1-U", "size", "width"), entry("NE-CLT-00-03-B1-U", "size", "length"),
  ]);
  const progress = Schedule.progress(schedule.days[1].tasks[0], pieces, latest);
  assert.deepStrictEqual(progress.done, ["NE-CLT-00-03-C1-U", "NE-CLT-00-03-B1-U"]);
  assert.strictEqual(progress.total, 4);
});

test('ゲージ・試験・白塗り（ブロックせん断は階段）の済', () => {
  const latest = Strength.latestEntries([
    entry("NE-CLT-00-03-C1-U", "gauge", "faces", "2"), entry("NE-CLT-00-03-C1-M", "test", "date", "2026-12-18"),
    entry("NE-CLT-00-03-B1", "paint", "date", "2026-12-22"),
  ]);
  assert.deepStrictEqual(Schedule.progress(schedule.days[1].tasks[1], pieces, latest).done, ["NE-CLT-00-03-C1-U"]);
  assert.deepStrictEqual(Schedule.progress(schedule.days[1].tasks[2], pieces, latest).done, ["NE-CLT-00-03-C1-M"]);
  assert.strictEqual(Schedule.progress(schedule.days[2].tasks[0], pieces, latest).done.length, 2);
});

test('取り消した記録（空の値）は済にしない', () => {
  const latest = Strength.latestEntries([
    entry("NE-CLT-00-03-C1-M", "test", "date", "2026-12-18"),
    { ...entry("NE-CLT-00-03-C1-M", "test", "date", ""), entry_id: "undo", recorded_at: "2026-12-18T02:00:00Z" },
  ]);
  assert.deepStrictEqual(Schedule.progress(schedule.days[1].tasks[2], pieces, latest).done, []);
});

test('一覧にない試験片（書き出し前など）は、済にせず「不明」に数える', () => {
  const progress = Schedule.progress({ kind: "test", ids: ["NE-CLT-00-03-S10"] }, pieces, new Map());
  assert.deepStrictEqual([progress.total, progress.done.length, progress.unknown], [1, 0, ["NE-CLT-00-03-S10"]]);
});

test('パネルごとにまとめる（並びは予定のまま）', () => {
  assert.deepStrictEqual(Schedule.byPanel(["NE-GLT-00-01-S1", "NE-CLT-00-03-C1-U", "NE-GLT-00-01-W1"]),
    [{ panel: "NE-GLT-00-01", ids: ["NE-GLT-00-01-S1", "NE-GLT-00-01-W1"] }, { panel: "NE-CLT-00-03", ids: ["NE-CLT-00-03-C1-U"] }]);
});

test('加工は、そのパネルの詳細な加工（縦圧縮なら compression）の記録で済', () => {
  const task = { kind: "process", ids: ["NE-CLT-00-03-C1-U", "NE-CLT-00-03-C1-M"] };
  assert.strictEqual(Schedule.progress(task, pieces, new Map()).done.length, 0);
  const latest = Strength.latestEntries([entry("NE-CLT-00-03", "detail", "compression", "2026-12-24")]);
  assert.strictEqual(Schedule.progress(task, pieces, latest).done.length, 2);
});

test('前の日の残り：今日より前の予定で、済んでいない試験片を工程ごとに集める', () => {
  const latest = Strength.latestEntries([entry("NE-CLT-00-03-C1-M", "test", "date", "2026-12-18"), entry("NE-CLT-00-03-C1-U", "gauge", "faces", "2")]);
  const left = Schedule.overdue(schedule, new Date(2026, 11, 23), pieces, latest);
  assert.deepStrictEqual(left.map(item => [item.date, item.kind, item.ids]), [
    ["2026-12-18", "measure", ["NE-CLT-00-03-C1-U", "NE-CLT-00-03-C1-M", "NE-CLT-00-03-B1-U", "NE-CLT-00-03-B1-L"]],
    ["2026-12-18", "test", ["NE-CLT-00-03-C1-U"]],
    ["2026-12-22", "paint", ["NE-CLT-00-03-B1-U", "NE-CLT-00-03-B1-L"]],
  ]);
  // 今日の分は「残り」に入れない。済んだ工程も出さない
  assert.deepStrictEqual(Schedule.overdue(schedule, new Date(2026, 11, 18), pieces, latest), []);
});

test('乾燥は数で数える：候補のうち、前の回より後の count 体ぶんがこの回の済。足りなければ前の日の残りに「あとN体」', () => {
  const ids = ["A-S1", "A-S2", "A-S3", "A-S4"];
  const dryPieces = ids.map(id => ({ id, panel: "A", test: "支圧", dic: false }));
  const dry = { days: [{ date: "2026-12-24", note: "", tasks: [
    { kind: "drystart", title: "1回目", ids: ids.slice(0, 2), count: 2, before: 0 },
  ] }, { date: "2026-12-28", note: "", tasks: [
    { kind: "drycheck", title: "1回目の確認", ids: ids.slice(0, 2), count: 2, before: 0 },
    { kind: "drystart", title: "2回目", ids, count: 2, before: 2 },
  ] }] };
  const latest = Strength.latestEntries([entry("A-S1", "dry", ""), entry("A-S2", "dry", ""), entry("A-S3", "dry", ""), entry("A-S1", "drydone", "")]);
  const second = Schedule.progress(dry.days[1].tasks[1], dryPieces, latest);
  assert.deepStrictEqual([second.done.length, second.total, second.counted], [1, 2, true]);
  assert.strictEqual(Schedule.progress(dry.days[1].tasks[0], dryPieces, latest).done.length, 1);
  const left = Schedule.overdue(dry, new Date(2026, 11, 29), dryPieces, latest);
  assert.deepStrictEqual(left.map(item => [item.title, item.short]), [["1回目の確認", 1], ["2回目", 1]]);
});

test('φ12で試し直す片の加工は、元のパネルの半孔あけの記録で見る', () => {
  const piece = { id: "A-S1-D12", panel: "A", test: "支圧", retest_of: "A-S1", dic: false };
  const task = { kind: "process", title: "半孔", ids: [piece.id] };
  assert.strictEqual(Schedule.progress(task, [piece], Strength.latestEntries([entry("A", "detail", "tab")])).done.length, 0);
  assert.strictEqual(Schedule.progress(task, [piece], Strength.latestEntries([entry("A", "detail", "hole12")])).done.length, 1);
});

test('乾燥のブロックせん断は階段のID（試験片の一覧にない）で数える', () => {
  const pieces = [{ id: 'A-B1-U', panel: 'A', test: 'ブロックせん断' }, { id: 'A-B1-L', panel: 'A', test: 'ブロックせん断' }];
  const latest = Strength.latestEntries([{ entry_id: 'x', recorded_at: '2026-12-24T01:00:00.000Z', target_id: 'A-B1', stage: 'dry', item: '', value: '150', note: '' }]);
  const result = Schedule.progress({ kind: 'drystart', title: '1回目', ids: ['A-B1', 'A-B2'], count: 1, before: 0 }, pieces, latest);
  assert.deepStrictEqual([result.done, result.total, result.unknown], [['A-B1'], 1, []]);
});

// 予定をアプリで動かす（2026-12-25）。記録は stage "move"、item は元の日、value は先の日
const move = (target, from, to, at = "2026-12-18T02:00:00Z") => ({ entry_id: `${target}${from}${to}${at}`, recorded_at: at, target_id: target, stage: "move", item: from, value: to, note: "" });
const taskOf = (sched, date, kind) => ((sched.days.find(day => day.date === date) || { tasks: [] }).tasks.find(task => task.kind === kind));

test('試験片を動かすと、その日の工程がまとめて先の日へ移る', () => {
  const moved = Schedule.applyMoves(schedule, Strength.latestEntries([move("NE-CLT-00-03-C1-U", "2026-12-18", "2026-12-19")]));
  ["measure", "gauge", "test"].forEach(kind => {
    assert.ok(!(taskOf(moved, "2026-12-18", kind) || { ids: [] }).ids.includes("NE-CLT-00-03-C1-U"), kind);
    assert.deepStrictEqual(taskOf(moved, "2026-12-19", kind).ids, ["NE-CLT-00-03-C1-U"]);
    assert.strictEqual(taskOf(moved, "2026-12-19", kind).moved["NE-CLT-00-03-C1-U"], "2026-12-18");
  });
  // 空になったゲージの工程は消える。元の予定は変えない
  assert.strictEqual(taskOf(moved, "2026-12-18", "gauge"), undefined);
  assert.ok(taskOf(schedule, "2026-12-18", "gauge"));
  // 日は日付順に並ぶ
  assert.deepStrictEqual(moved.days.map(day => day.date), ["2026-12-17", "2026-12-18", "2026-12-19", "2026-12-22"]);
});

test('先の日に同じ工程があれば足し、記録の取り消しで元に戻る', () => {
  const latest = Strength.latestEntries([move("NE-CLT-00-03-B1-U", "2026-12-22", "2026-12-18")]);
  const moved = Schedule.applyMoves(schedule, latest);
  assert.deepStrictEqual(taskOf(moved, "2026-12-18", "paint").ids, ["NE-CLT-00-03-B1-U"]);
  assert.deepStrictEqual(taskOf(moved, "2026-12-22", "paint").ids, ["NE-CLT-00-03-B1-L"]);
  const measure = taskOf(Schedule.applyMoves(schedule, Strength.latestEntries([move("NE-CLT-00-03-B1-U", "2026-12-22", "2026-12-18"), move("NE-CLT-00-03-C1-M", "2026-12-17", "2026-12-18")])), "2026-12-18", "measure");
  assert.strictEqual(new Set(measure.ids).size, measure.ids.length);
  const undone = Schedule.applyMoves(schedule, Strength.latestEntries([move("NE-CLT-00-03-B1-U", "2026-12-22", "2026-12-18"), move("NE-CLT-00-03-B1-U", "2026-12-22", "", "2026-12-18T03:00:00Z")]));
  assert.deepStrictEqual(taskOf(undone, "2026-12-22", "paint").ids, ["NE-CLT-00-03-B1-U", "NE-CLT-00-03-B1-L"]);
  assert.strictEqual(taskOf(undone, "2026-12-18", "paint"), undefined);
});

test('動かした先からまた動かすときは、元の日をキーにする。元の日へ戻すときは空を書く', () => {
  const once = Schedule.applyMoves(schedule, Strength.latestEntries([move("NE-CLT-00-03-C1-U", "2026-12-18", "2026-12-19")]));
  assert.deepStrictEqual(Schedule.moveEntries(once, ["NE-CLT-00-03-C1-U"], "2026-12-19", "2027-01-04"),
    [{ target_id: "NE-CLT-00-03-C1-U", stage: "move", item: "2026-12-18", value: "2027-01-04" }]);
  assert.deepStrictEqual(Schedule.moveEntries(once, ["NE-CLT-00-03-C1-U"], "2026-12-19", "2026-12-18"),
    [{ target_id: "NE-CLT-00-03-C1-U", stage: "move", item: "2026-12-18", value: "" }]);
  assert.deepStrictEqual(Schedule.moveEntries(schedule, ["NE-CLT-00-03-C1-M"], "2026-12-18", "2026-12-20"),
    [{ target_id: "NE-CLT-00-03-C1-M", stage: "move", item: "2026-12-18", value: "2026-12-20" }]);
});

test('乾燥（数で決める工程）は動かさない', () => {
  const withDry = { days: [{ date: "2026-12-24", note: "", tasks: [
    { kind: "drystart", title: "乾燥", ids: ["NE-GLT-00-01-S1"], count: 1, before: 0 },
    { kind: "test", title: "試験", ids: ["NE-GLT-00-01-S1"] },
  ] }] };
  const moved = Schedule.applyMoves(withDry, Strength.latestEntries([move("NE-GLT-00-01-S1", "2026-12-24", "2026-12-25")]));
  assert.deepStrictEqual(taskOf(moved, "2026-12-24", "drystart").ids, ["NE-GLT-00-01-S1"]);
  assert.deepStrictEqual(taskOf(moved, "2026-12-25", "test").ids, ["NE-GLT-00-01-S1"]);
  assert.strictEqual(taskOf(moved, "2026-12-25", "drystart"), undefined);
});

test('白塗りが試験の2日前より後になるときは知らせる', () => {
  const withTest = { days: [...schedule.days, { date: "2026-12-26", note: "", tasks: [{ kind: "test", title: "試験", ids: ["NE-CLT-00-03-B1-U", "NE-CLT-00-03-B1-L"] }] }] };
  assert.strictEqual(Schedule.moveWarnings(withTest, ["NE-CLT-00-03-B1-U"], "2026-12-26", "2026-12-23", pieces, new Map()).length, 1);
  assert.strictEqual(Schedule.moveWarnings(withTest, ["NE-CLT-00-03-B1-U"], "2026-12-26", "2026-12-24", pieces, new Map()).length, 0);
  // 白塗りを動かすときも見る
  assert.strictEqual(Schedule.moveWarnings(withTest, ["NE-CLT-00-03-B1-L"], "2026-12-22", "2026-12-25", pieces, new Map()).length, 1);
  // 塗った記録があれば、その日で見る
  const painted = Strength.latestEntries([entry("NE-CLT-00-03-B1", "paint", "date", "2026-12-20")]);
  assert.strictEqual(Schedule.moveWarnings(withTest, ["NE-CLT-00-03-B1-U"], "2026-12-26", "2026-12-23", pieces, painted).length, 0);
});
