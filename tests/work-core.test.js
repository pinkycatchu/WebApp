const test = require('node:test');
const assert = require('node:assert');
const core = require('../strength-core.js');

const TODAY = new Date(2026, 11, 1);
let n = 0;
const entry = (target_id, stage, item = '', value = '1') => ({ entry_id: `w${++n}`, target_id, stage, item, value, note: '', recorded_at: '2026-12-01T00:00:00.000Z' });
const piece = (id, panel, testName = '支圧') => ({ id, panel, condition: 'OD-CLT-09', test: testName, group: 'S' });
const PIECES = [piece('A-S1', 'A'), piece('A-S2', 'A'), piece('B-S1', 'B')];
const collected = id => ({ specimen_id: id, status: '暴露終了' });
const exposed = (id, expected_end, extra = {}) => ({ specimen_id: id, status: '暴露期間中', expected_end, planned_days: 270, effective_days: 260, ...extra });
const at = ({ specimens = [collected('A'), collected('B')], faces = {}, log = [], shot = [] } = {}) =>
  core.conditionProgress('OD-CLT-09', PIECES, core.latestEntries(log), specimens, faces, shot && new Set(shot), TODAY);
const cut = panel => [entry(panel, 'shopbot'), entry(panel, 'detail', 'tab')];

test('先に回収したパネルの割れ撮影が、期限前の未回収に隠れない', () => {
  const progress = at({ specimens: [collected('A'), exposed('B', '2026/12/07')] });
  assert.equal(progress.next, 'crack');
  assert.deepEqual([progress.recovery.done, progress.recovery.total, progress.recovery.ready], [1, 2, 0]);
  assert.equal(progress.crack.ready, 1);
});

test('回収は、終了予定日か計画日数に達したら「今できること」になる', () => {
  assert.equal(at({ specimens: [collected('A'), exposed('B', '2026/12/01')] }).next, 'recovery');
  assert.equal(at({ specimens: [collected('A'), exposed('B', '2026/12/02')] }).next, 'crack');
  assert.equal(at({ specimens: [collected('A'), exposed('B', '', { effective_days: 270 })] }).next, 'recovery');
});

test('今できることがなければ next は null（期限待ち）', () => {
  assert.equal(at({ specimens: [exposed('A', '2026/12/10'), exposed('B', '2026/12/10')] }).next, null);
});

test('割れ撮影が済んだパネルだけが、ShopBotで今できることになる', () => {
  const progress = at({ faces: { A: 5 } });
  assert.deepEqual([progress.crack.ready, progress.shopbot.ready, progress.next], [1, 1, 'crack']);
});

// 2026-12-18 種類ごとの流れ：支圧は タブ取り → 重量・寸法 → 木口撮影。木口は寸法を測った試験片から
test('木口は寸法を測った支圧試験片から。支圧面の写真で済', () => {
  const sized = id => ['width', 'thickness', 'length'].map(item => entry(id, 'size', item, '90'));
  const log = [...cut('A'), ...cut('B')];
  assert.equal(at({ log }).next, 'weight');
  const progress = at({ log: [...log, ...sized('A-S1'), ...sized('A-S2')], shot: ['A-S1'] });
  assert.deepEqual([progress.koguchi.done, progress.koguchi.total, progress.koguchi.ready], [1, 3, 1]);
  assert.equal(progress.flows['支圧'].next, 'weight');
});

test('タブ取り（詳細な加工）が済むまで、支圧は測れない。ShopBot加工だけなら次は詳細な加工', () => {
  const progress = at({ log: [entry('A', 'shopbot'), entry('B', 'shopbot')] });
  assert.deepEqual([progress.detail.ready, progress.weight.ready, progress.koguchi.ready, progress.next], [2, 0, 0, 'detail']);
});

test('木口の写真を読めていない間は、未撮影と決めつけず次へ進める', () => {
  const progress = at({ log: [...cut('A'), ...cut('B')], shot: null });
  assert.deepEqual([progress.koguchi.unknown, progress.koguchi.ready, progress.next], [true, 0, 'weight']);
});

test('割れ写真を読めていない間は、ShopBotも促さない', () => {
  const progress = at({ faces: null });
  assert.deepEqual([progress.crack.ready, progress.shopbot.ready, progress.next], [0, 0, null]);
});

test('全部済んだら complete', () => {
  const log = [...cut('A'), ...cut('B'), ...PIECES.flatMap(p => [entry(p.id, 'weight', '', '300'), entry(p.id, 'test', 'date', '2026-12-01'), entry(p.id, 'test', 'mode', 'めり込み'), ...['width', 'thickness', 'length'].map(item => entry(p.id, 'size', item, '90'))])];
  assert.equal(at({ log, shot: PIECES.map(p => p.id) }).complete, true);
  assert.equal(at({ log, shot: ['A-S1'] }).complete, false);
  assert.equal(at({ log, shot: null }).complete, false);
});

test('木口の写真：支圧面だけを数える', () => {
  assert.deepEqual([...core.koguchiShot(['A-S1_koguchi_bearing_1.jpg', 'A-S2_koguchi_opposite_1.jpg', 'A-S1_koguchi_bearing_2.jpg'])], ['A-S1']);
});

test('割れの面：段階を指定して数える', () => {
  const names = ['A_crack_top_before_1.jpg', 'A_crack_sideA_before_1.jpg', 'A_crack_top_after_1.jpg'];
  assert.deepEqual(core.crackFaceCounts(names, 'before'), { A: 2 });
  assert.deepEqual(core.crackFaceCounts(names), { A: 1 });
});

test('撮ったばかりの写真は、一覧に出るまで足して数え、出たら手放す', () => {
  assert.deepEqual(core.mergeShots(['a'], ['a', 'b']), { names: ['a', 'b'], pending: ['b'] });
  assert.deepEqual(core.mergeShots(['a', 'b'], ['b']), { names: ['a', 'b'], pending: [] });
});

test('加工前の重量の確認：条件ごとのしきい値、相手がなければ桁だけ', () => {
  assert.equal(core.checkPanelWeight('5400', 5000, 'OD-CLT-09-01').level, 'ok');
  assert.equal(core.checkPanelWeight('5600', 5000, 'OD-CLT-09-01').level, 'confirm');
  assert.equal(core.checkPanelWeight('5150', 5000, 'CC-CLT-06-01').level, 'ok');
  assert.equal(core.checkPanelWeight('5250', 5000, 'CC-CLT-06-01').level, 'confirm');
  assert.equal(core.checkPanelWeight('500', null, 'OD-1').level, 'confirm');
  assert.equal(core.checkPanelWeight('5000', null, 'OD-1').level, 'ok');
  assert.equal(core.checkPanelWeight('', 5000, 'OD-1').level, 'invalid');
});

test('種類ごとの流れ：縦圧縮は切り出しまで測れず、支圧は先に進める。ゲージは仕上げた縦圧縮だけ', () => {
  const pieces = [piece('A-S1', 'A'), { ...piece('A-C1-U', 'A', '縦圧縮'), gauge: true }];
  const at2 = log => core.conditionProgress('OD-CLT-09', pieces, core.latestEntries(log), [collected('A')], { A: 5 }, new Set(), TODAY);
  const base = [entry('A', 'shopbot'), entry('A', 'detail', 'tab')];
  let progress = at2(base);
  assert.deepEqual(Object.keys(progress.flows), ['支圧', '縦圧縮']);
  assert.deepEqual([progress.flows['支圧'].next, progress.flows['縦圧縮'].next], ['weight', 'detail']);
  assert.deepEqual([progress.gauge.total, progress.gauge.ready], [1, 0]);
  progress = at2([...base, entry('A', 'detail', 'compression')]);
  assert.deepEqual([progress.flows['縦圧縮'].next, progress.gauge.ready], ['weight', 1]);
});

test('種類を選んだ見え方：パネルの工程とその種類の流れだけで「次」「すべて済」を決める', () => {
  const pieces = [piece('A-S1', 'A'), { ...piece('A-C1-U', 'A', '縦圧縮'), gauge: true }];
  const at2 = log => core.conditionProgress('OD-CLT-09', pieces, core.latestEntries(log), [collected('A')], { A: 5 }, new Set(), TODAY);
  const progress = at2([entry('A', 'shopbot'), entry('A', 'detail', 'tab')]);
  const bearing = core.viewProgress(progress, '支圧'), compression = core.viewProgress(progress, '縦圧縮');
  assert.deepEqual([bearing.next, compression.next], ['weight', 'detail']);
  assert.deepEqual([compression.gauge.total, bearing.gauge.total, compression.koguchi.total], [1, 0, 0]);
  assert.deepEqual(Object.keys(compression.flows), ['縦圧縮']);
  assert.equal(core.viewProgress(progress, 'ブロックせん断'), null);
  assert.equal(core.viewProgress(progress, ''), progress);
  // 回収前はどの種類でも「次：回収…」側（パネルの工程が先）
  const before = core.conditionProgress('OD-CLT-09', pieces, new Map(), [collected('A')], {}, new Set(), TODAY);
  assert.equal(core.viewProgress(before, '縦圧縮').next, 'crack');
});
