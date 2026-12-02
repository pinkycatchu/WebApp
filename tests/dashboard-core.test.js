const test = require('node:test');
const assert = require('node:assert');
const core = require('../dashboard-core.js');

const TODAY = new Date(2026, 10, 30);
const specimen = (specimen_id, status, extra = {}) => ({ specimen_id, status, material: 'CLT', current_location: '', planned_days: 270, effective_days: 100, next_measurements: '', expected_end: '', ...extra });
const ACTIVE = '暴露期間中', DONE = '暴露終了';
const base = { specimens: [], measurements: [], photoNames: [], log: [], pieces: [], koguchiNames: [], queued: 0, today: TODAY, isConditioned: row => row.備考 === '【調湿後】' };
const build = extra => core.buildTodos({ ...base, ...extra });
const find = (todos, kind) => todos.filter(todo => todo.kind === kind);
const five = id => ['top', 'sideA', 'sideB', 'sideC', 'sideD'].map(face => `${id}_crack_${face}_after_20261201_100000.jpg`);
let n = 0;
const entry = (target_id, stage, item = '', value = '1') => ({ entry_id: `d${++n}`, target_id, stage, item, value, note: '', recorded_at: '2026-11-30T00:00:00.000Z' });
const piece = (id, panel, testName = '支圧') => ({ id, panel, condition: 'OD-CLT-09', test: testName, group: 'S' });

test('重量測定：今日以前は今、14日後まではもうすぐ、15日後は出さない', () => {
  const todos = find(build({ specimens: [
    specimen('A', ACTIVE, { next_measurements: '2026/11/30' }), specimen('B', ACTIVE, { next_measurements: '2026/10/30' }),
    specimen('C', ACTIVE, { next_measurements: '2026/12/14' }), specimen('D', ACTIVE, { next_measurements: '2026/12/15' })] }), 'measure');
  assert.deepEqual(todos.map(todo => [todo.when, todo.ids]), [['now', ['B', 'A']], ['soon', ['C']]]);
  assert.equal(todos[0].overdueDays, 31);
});

test('重量測定は暴露期間中だけ（回収済み・暴露前に残った次回測定日は無視）', () => {
  const next = { next_measurements: '2026/10/30' };
  assert.deepEqual(find(build({ specimens: [specimen('A', DONE, next), specimen('B', '暴露前', next)] }), 'measure'), []);
});

test('回収：終了日を過ぎたか日数に達したら今、14日以内は日付ごとにもうすぐ', () => {
  const todos = find(build({ specimens: [
    specimen('A', ACTIVE, { expected_end: '2026/11/29' }), specimen('B', ACTIVE, { effective_days: 270, expected_end: '2027/01/01' }),
    specimen('C', ACTIVE, { expected_end: '2026/12/07' }), specimen('D', ACTIVE, { expected_end: '2026/12/10' }),
    specimen('E', ACTIVE, { planned_days: 0, effective_days: 5 })] }), 'collect');
  assert.deepEqual(todos.map(todo => [todo.when, todo.date, todo.ids]),
    [['now', '', ['A', 'B']], ['soon', '2026/12/07', ['C']], ['soon', '2026/12/10', ['D']]]);
});

test('日付が壊れていても落ちない', () => {
  assert.deepEqual(build({ specimens: [specimen('A', ACTIVE, { expected_end: '未定', next_measurements: '-' })] }), []);
});

test('割れ撮影：暴露終了で5面そろっていないもの。加工済みは出さない', () => {
  const specimens = ['A', 'B', 'C', 'D'].map(id => specimen(id, DONE));
  const todos = build({ specimens, photoNames: five('A'), pieces: [piece('C-S1', 'C'), piece('D-S1', 'D')],
    log: [entry('C', 'shopbot'), entry('D-S1', 'weight', '', '300')] });
  assert.deepEqual(find(todos, 'crack')[0].ids, ['B']);
  assert.deepEqual(find(todos, 'cutweight')[0].ids, ['A', 'B']);
});

test('測った試験片があるのにShopBotの記録がないパネルは、加工済みの登録を促す', () => {
  const todos = build({ specimens: [specimen('D', DONE)], pieces: [piece('D-S1', 'D')], log: [entry('D-S1', 'weight', '', '300')], koguchiNames: null });
  assert.deepEqual(todos.map(todo => todo.kind), ['register']);
});

test('加工前の重量：調湿後の記録があれば出さない。CCは撮影開始日以降の重量でもよい', () => {
  const row = (specimen_id, 測定日時, 備考 = '') => ({ specimen_id, 測定日時, 備考 });
  const specimens = ['OD-1', 'OD-2', 'CC-1', 'CC-2'].map(id => specimen(id, DONE));
  const photoNames = ['OD-1', 'OD-2', 'CC-1', 'CC-2'].flatMap(five);
  const todos = build({ specimens, photoNames, measurements: [
    row('OD-1', '2026/12/01', '【調湿後】'), row('OD-2', '2026/12/01'), row('CC-1', '2026/12/01 09:00'), row('CC-2', '2026/11/30')] });
  assert.deepEqual(find(todos, 'cutweight')[0].ids, ['OD-2', 'CC-2']);
});

test('加工の続き・重量・寸法・試験は、ShopBot加工が済んだパネルだけを条件ごとに数える', () => {
  const pieces = [piece('A-S1', 'A'), piece('A-S2', 'A'), piece('B-S1', 'B')];
  const at = log => build({ specimens: [specimen('A', DONE), specimen('B', ACTIVE)], pieces, log }).filter(todo => todo.kind.startsWith('piece'));
  assert.deepEqual(at([]), []);
  const todos = at([entry('A', 'shopbot'), entry('A-S1', 'weight', '', '300')]);
  assert.deepEqual(todos.map(todo => [todo.kind, todo.condition, todo.count]),
    [['piece-detail', 'OD-CLT-09', 1], ['piece-koguchi', 'OD-CLT-09', 2], ['piece-weight', 'OD-CLT-09', 1], ['piece-size', 'OD-CLT-09', 2], ['piece-test', 'OD-CLT-09', 2]]);
  assert.deepEqual(todos[0].ids, ['A']);
});

test('読めていない記録からは何も言わない', () => {
  const specimens = [specimen('A', DONE)];
  assert.deepEqual(build({ specimens, photoNames: null, measurements: null, log: null }), []);
  assert.deepEqual(build({ specimens, log: null }), [], '加工済みか分からない間は、撮影も重量も求めない');
  assert.deepEqual(build({ specimens, photoNames: null }).map(todo => todo.kind), ['cutweight']);
  assert.deepEqual(build({ specimens: [specimen('CC-1', DONE)], photoNames: null }), [], 'CCは写真がないと重量を判定できない');
});

test('送信待ち', () => {
  assert.deepEqual(build({ queued: 3 }).map(todo => [todo.kind, todo.when, todo.count]), [['queue', 'now', 3]]);
});

test('木口は、ShopBot加工が済んだパネルの支圧試験片だけを数える。読めていなければ出さない', () => {
  const pieces = [piece('A-S1', 'A'), piece('A-S2', 'A'), piece('A-MC', 'A', '含水率'), piece('B-S1', 'B')];
  const at = koguchiNames => find(build({ pieces, koguchiNames, log: [entry('A', 'shopbot')] }), 'piece-koguchi').map(todo => todo.count);
  assert.deepEqual(at(['A-S1_koguchi_bearing_1.jpg', 'A-S2_koguchi_opposite_1.jpg']), [1]);
  assert.deepEqual(at(null), []);
});

test('回収は、作業の一覧にあるものとないものを分ける', () => {
  const todos = find(build({ specimens: [specimen('A', ACTIVE, { expected_end: '2026/11/30' }), specimen('X', ACTIVE, { expected_end: '2026/11/30' })], pieces: [piece('A-S1', 'A')] }), 'collect');
  assert.deepEqual(todos.map(todo => [todo.inWork, todo.ids]), [[true, ['A']], [false, ['X']]]);
});

test('絞り込み：同じ項目の中はどれか、項目どうしはすべて', () => {
  const items = [specimen('OD-CLT-1', ACTIVE), specimen('OD-GLT-1', DONE, { material: '集成材' }), specimen('CS-CLT-1', DONE)];
  const filter = extra => core.filterSpecimens(items, { ...core.emptyFilter(), ...extra }).map(item => item.specimen_id);
  assert.deepEqual(filter({}), ['OD-CLT-1', 'OD-GLT-1', 'CS-CLT-1']);
  assert.deepEqual(filter({ condition: new Set(['OD', 'CS']), status: new Set([DONE]) }), ['OD-GLT-1', 'CS-CLT-1']);
  assert.deepEqual(filter({ material: new Set(['集成材']) }), ['OD-GLT-1']);
  assert.deepEqual(filter({ text: 'cs-' }), ['CS-CLT-1']);
  assert.deepEqual(filter({ daysMin: 101 }), []);
  assert.deepEqual(filter({ ids: new Set(['OD-CLT-1']) }), ['OD-CLT-1']);
});

test('ボタンの件数は、ほかの項目の絞り込みだけを反映する', () => {
  const items = [specimen('OD-CLT-1', ACTIVE), specimen('OD-CLT-2', DONE), specimen('CS-CLT-1', DONE)];
  const counts = core.facetCounts(items, { ...core.emptyFilter(), condition: new Set(['OD']) });
  assert.deepEqual(counts.condition, { OD: 2, CS: 1 });
  assert.deepEqual(counts.status, { [ACTIVE]: 1, [DONE]: 1 });
});
