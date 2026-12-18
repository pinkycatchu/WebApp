// 実行: node --test tests/
const test = require('node:test');
const assert = require('node:assert');
const core = require('../strength-core.js');

let counter = 0;
const entry = (target_id, stage, item, value, recorded_at = '2026-12-01T00:00:00.000Z', note = '') =>
  ({ entry_id: `e${++counter}`, target_id, stage, item, value, recorded_at, note });
const piece = (id, panel, testName, group = '') => ({ id, panel, condition: 'OD-CLT-09', test: testName, group });
const PIECES = [
  piece('A-01-S1', 'A-01', '支圧', 'S'), piece('A-01-MC0', 'A-01', '含水率'),
  piece('A-02-C1-U', 'A-02', '縦圧縮', '上層'), piece('A-02-B1-U', 'A-02', 'ブロックせん断', '上側の接着層'),
];
const DONE = [{ specimen_id: 'A-01', status: '暴露終了' }, { specimen_id: 'A-02', status: '暴露終了' }];

test('新しい記録が正になる。並びが逆でも同じ', () => {
  const a = entry('x', 'weight', '', '300', '2026-12-01T00:00:00.000Z');
  const b = entry('x', 'weight', '', '310', '2026-12-02T00:00:00.000Z');
  for (const log of [[a, b], [b, a]]) assert.equal(core.latestEntries(log).get('x|weight|').value, '310');
});

test('同時刻なら後の行が正', () => {
  const log = [entry('x', 'weight', '', '1'), entry('x', 'weight', '', '2')];
  assert.equal(core.latestEntries(log).get('x|weight|').value, '2');
});

test('空の値は取り消しで、未測定に戻る', () => {
  const log = [entry('x', 'weight', '', '300'), entry('x', 'weight', '', '', '2026-12-02T00:00:00.000Z')];
  assert.equal(core.latestEntries(log).has('x|weight|'), false);
});

test('試験ごとに測る項目が違う', () => {
  assert.deepEqual(core.sizeItems('支圧'), ['width', 'thickness', 'length']);
  assert.deepEqual(core.sizeItems('ブロックせん断'), ['width', 'length']);
  assert.deepEqual(core.sizeItems('含水率'), []);
  assert.equal(core.needsWeight('ブロックせん断'), true);
  assert.equal(core.needsWeight('含水率'), true);
});

test('重量・寸法の進み具合は試験ごと（パネルをまたいで数える）', () => {
  const pieces = [
    { id: 'P1-S1', panel: 'P1', test: '支圧' }, { id: 'P2-S1', panel: 'P2', test: '支圧' },
    { id: 'P1-B1', panel: 'P1', test: 'ブロックせん断' }, { id: 'P1-C1', panel: 'P1', test: '縦圧縮' }, { id: 'P1-MC', panel: 'P1', test: '含水率' }];
  const latest = core.latestEntries([entry('P1-S1', 'weight', '', '300'), entry('P2-S1', 'weight', '', '301'), entry('P1-B1', 'weight', '', '80'),
    entry('P1-B1', 'size', 'width', '35'), entry('P1-C1', 'size', 'width', '20')]);
  assert.deepEqual(core.measureByTest(pieces, 'weight', latest).map(row => [row.test, row.done, row.total]),
    [['支圧', 2, 2], ['ブロックせん断', 1, 1], ['縦圧縮', 0, 1], ['含水率', 0, 1]]);
  // 寸法は全部の辺がそろって済。含水率は寸法を測らない
  assert.deepEqual(core.measureByTest(pieces, 'size', latest).map(row => [row.test, row.done, row.total]),
    [['支圧', 0, 2], ['ブロックせん断', 0, 1], ['縦圧縮', 0, 1]]);
});

test('ブロックせん断の重量は階段1個で1回（上下の接着層をまとめる）', () => {
  const pieces = [
    { id: 'P-B1-U', panel: 'P', test: 'ブロックせん断', group: '上側の接着層', label: 'B1-U', dic: false },
    { id: 'P-B1-L', panel: 'P', test: 'ブロックせん断', group: '下側の接着層', label: 'B1-L', dic: true },
    { id: 'P-B2-U', panel: 'P', test: 'ブロックせん断', group: '上側の接着層', label: 'B2-U', dic: false },
    { id: 'P-B2-L', panel: 'P', test: 'ブロックせん断', group: '下側の接着層', label: 'B2-L', dic: false },
    { id: 'P-S1', panel: 'P', test: '支圧', group: 'S', label: 'S1' }];
  const units = core.weightUnits(pieces);
  assert.deepEqual(units.map(unit => [unit.id, unit.label, unit.group, unit.dic]),
    [['P-B1', 'B1', '', true], ['P-B2', 'B2', '', false], ['P-S1', 'S1', 'S', undefined]]);
  assert.equal(core.weightTarget(pieces[1]), 'P-B1');
  assert.equal(core.weightTarget(pieces[4]), 'P-S1');
  const latest = core.latestEntries([entry('P-B1', 'weight', '', '80'), entry('P-B2-U', 'size', 'width', '35'), entry('P-B2-U', 'size', 'length', '35')]);
  assert.deepEqual(core.measureByTest(pieces, 'weight', latest).map(row => [row.test, row.done, row.total]), [['支圧', 0, 1], ['ブロックせん断', 1, 2]]);
  // 寸法は接着層ごとのまま
  assert.deepEqual(core.measureByTest(pieces, 'size', latest).map(row => [row.test, row.done, row.total]), [['支圧', 0, 1], ['ブロックせん断', 1, 4]]);
});

test('詳細な加工は、そのパネルにあるものだけ', () => {
  assert.deepEqual(core.detailItems(PIECES.filter(p => p.panel === 'A-01')), ['tab', 'moisture']);
  assert.deepEqual(core.detailItems(PIECES.filter(p => p.panel === 'A-02')), ['compression', 'shear']);
});

test('工程ごとの済みの数', () => {
  const at = log => core.conditionProgress('OD-CLT-09', PIECES, core.latestEntries(log), DONE, {}, new Set());
  const shop = [entry('A-01', 'shopbot', '', '1'), entry('A-02', 'shopbot', '', '1')];
  assert.deepEqual([at(shop).shopbot.done, at(shop).shopbot.total], [2, 2]);
  assert.deepEqual([at(shop).weight.done, at(shop).weight.total], [0, 4]);
  const size = [...shop];
  for (const id of ['A-01-S1', 'A-02-C1-U']) for (const item of ['width', 'thickness', 'length']) size.push(entry(id, 'size', item, '90'));
  for (const item of ['width', 'length']) size.push(entry('A-02-B1-U', 'size', item, '30'));
  assert.deepEqual([at(size).size.done, at(size).size.total], [3, 3]);
});

test('寸法は項目が全部そろって1体と数える', () => {
  const log = [entry('A-01-S1', 'size', 'width', '90'), entry('A-01-S1', 'size', 'thickness', '90')];
  assert.equal(core.conditionProgress('OD-CLT-09', PIECES, core.latestEntries(log), DONE).size.done, 0);
});

test('暴露なしの条件は回収が不要', () => {
  const pieces = [{ ...piece('CC-CLT-12-01-S1', 'CC-CLT-12-01', '支圧', 'S'), condition: 'NE-CLT（追加）' }];
  const progress = core.conditionProgress('NE-CLT（追加）', pieces, new Map(), []);
  assert.deepEqual([progress.recovery.done, progress.recovery.total], [0, 0]);
  assert.equal(progress.next, 'shopbot');
});

test('入力ミスの確認', () => {
  const peers = [300, 301, 299, 302, 298];
  assert.equal(core.checkValue('305', 'weight', peers).level, 'ok');
  assert.equal(core.checkValue('360', 'weight', peers).level, 'ok');
  assert.equal(core.checkValue('361', 'weight', peers).level, 'confirm');
  assert.equal(core.checkValue('30.5', 'weight', peers).level, 'confirm');
  assert.equal(core.checkValue('94.5', 'size', [90, 90, 90, 90, 90]).level, 'ok');
  assert.equal(core.checkValue('95', 'size', [90, 90, 90, 90, 90]).level, 'confirm');
  for (const bad of ['', '.', '0', '-3', 'abc', '9.0.1']) assert.equal(core.checkValue(bad, 'size', []).level, 'invalid', bad);
});

test('記録が5体未満なら桁だけを見る', () => {
  assert.equal(core.checkValue('250', 'weight', [300, 300, 300, 300]).level, 'ok');
  assert.equal(core.checkValue('2', 'weight', []).level, 'confirm');
  assert.equal(core.checkValue('898', 'size', []).level, 'confirm');
});

test('古いGASが返す試験体一覧を、記録と取り違えない', () => {
  assert.equal(core.isStrengthLog({ status: 'success', data: [] }), true);
  assert.equal(core.isStrengthLog({ status: 'success', data: [entry('x', 'weight', '', '1')] }), true);
  assert.equal(core.isStrengthLog({ status: 'success', data: [{ specimen_id: 'A-01' }] }), false);
  assert.equal(core.isStrengthLog({ status: 'error', message: 'x' }), false);
  assert.equal(core.isStrengthLog(null), false);
});

test('送信待ちとシートの記録は entry_id で重ねない', () => {
  const a = entry('x', 'weight', '', '1'), b = entry('y', 'weight', '', '2');
  assert.deepEqual(core.mergeLog([a], [a, b]).map(e => e.entry_id), [a.entry_id, b.entry_id]);
});

test('GLTのなぞった後は上面・側面B・Dの3面で済。A・Cは数えない。なぞる前とCLTは5面', () => {
  const names = ['P-GLT-09-01_crack_sideB_after_20261208_100000.jpg', 'P-GLT-09-01_crack_sideD_after_20261208_100100.jpg',
    'P-GLT-09-01_crack_top_after_20261208_100200.jpg', 'P-GLT-09-01_crack_sideA_after_20261208_100300.jpg', 'P-GLT-09-01_crack_top_before_20261208_090000.jpg', 'P-CLT-09-01_crack_sideB_after_20261208_100000.jpg'];
  assert.deepEqual(core.crackFaceCounts(names), { 'P-GLT-09-01': 3, 'P-CLT-09-01': 1 });
  assert.deepEqual(core.crackFaceCounts(names, 'before'), { 'P-GLT-09-01': 1 });
  assert.deepEqual([core.crackFacesNeeded('P-GLT-09-01'), core.crackFacesNeeded('P-GLT-09-01', 'before'), core.crackFacesNeeded('P-CLT-09-01')], [3, 5, 5]);
});

test('割れ撮影は回収とShopBotの間。なぞった後の5面で済', () => {
  const at = (faces, log = [], specimens = DONE) => core.conditionProgress('OD-CLT-09', PIECES, core.latestEntries(log), specimens, faces);
  const { done, total, unknown } = at({ 'A-01': 5, 'A-02': 4 }).crack;
  assert.deepEqual([done, total, unknown], [1, 2, false]);
  assert.equal(at({ 'A-01': 5, 'A-02': 4 }).next, 'crack');
  assert.equal(at({ 'A-01': 5, 'A-02': 5 }).next, 'shopbot');
});

test('加工済みのパネルは、写真がなくても割れ撮影を求めない（もう撮れない）', () => {
  const log = [entry('A-01', 'shopbot', '', '1'), entry('A-02', 'shopbot', '', '1')];
  const progress = core.conditionProgress('OD-CLT-09', PIECES, core.latestEntries(log), DONE, {});
  assert.deepEqual([progress.crack.done, progress.next], [2, 'detail']);
});

test('写真の一覧を読めていない間は、未撮影と決めつけない', () => {
  const progress = core.conditionProgress('OD-CLT-09', PIECES, new Map(), DONE, null);
  assert.deepEqual([progress.crack.unknown, progress.next], [true, null]);
});

test('暴露なしの条件は割れ撮影が不要', () => {
  const pieces = [{ ...piece('NE-1-S1', 'NE-1', '支圧', 'S'), condition: 'NE-CLT' }];
  assert.equal(core.conditionProgress('NE-CLT', pieces, new Map(), [], {}).crack.total, 0);
});

test('面の数え方：なぞった後だけ、同じ面の撮り直しは1面、似たIDを混ぜない', () => {
  const names = ['A-01_crack_top_after_1.jpg', 'A-01_crack_top_after_2.jpg', 'A-01_crack_sideA_before_1.jpg',
                 'A-01_crack_sideB_after_1.jpg', 'A-011_crack_sideC_after_1.jpg'];
  assert.deepEqual(core.crackFaceCounts(names), { 'A-01': 2, 'A-011': 1 });
});

test('支圧は条件の中で S1…S10、その後に W1…W10 の順に入力する（パネルをまたぐ）', () => {
  const piece = (panel, label) => ({ id: `${panel}-${label}`, panel, test: "支圧", label });
  const pieces = [
    piece("CC-CLT-03-01", "S1"), piece("CC-CLT-03-01", "S2"), piece("CC-CLT-03-01", "W1"), piece("CC-CLT-03-01", "W2"),
    piece("CC-CLT-03-02", "S5"), piece("CC-CLT-03-02", "W5"), piece("CC-CLT-03-03", "W9"), piece("CC-CLT-03-03", "S10"), piece("CC-CLT-03-03", "S9"),
  ];
  assert.deepStrictEqual(core.entryOrder(pieces).map(p => p.label), ["S1", "S2", "S5", "S9", "S10", "W1", "W2", "W5", "W9"]);
  const others = [{ id: "a", test: "縦圧縮", label: "C2-U" }, { id: "b", test: "縦圧縮", label: "C1-U" }];
  assert.deepStrictEqual(core.entryOrder(others).map(p => p.id), ["a", "b"]);
});

test('詳細な加工の記録がなくても、加工済みのパネルの重量は「今できる」に数える（支圧が済んでも工程が消えない）', () => {
  const log = [entry('A-01', 'shopbot', '', '1'), entry('A-02', 'shopbot', '', '1'), entry('A-01', 'detail', 'tab', '1'), entry('A-01', 'detail', 'moisture', '1')];
  const progress = core.conditionProgress('OD-CLT-09', PIECES, core.latestEntries(log), DONE, {});
  const weightOfA02 = core.weightUnits(PIECES.filter(p => p.panel === 'A-02' && p.condition === 'OD-CLT-09')).filter(p => core.measureTargets('weight', p.test)).length;
  assert.ok(weightOfA02 > 0);
  assert.ok(progress.weight.ready >= weightOfA02);
});

test('試験片ができているか：ShopBot加工の後、種類ごとの仕上げ（支圧はタブ取り、縦圧縮は切り出し）の記録で。先に測ったものもできている', () => {
  const compression = { id: 'P-C1-U', panel: 'P', test: '縦圧縮', label: 'C1-U', gauge: true };
  const bearing = { id: 'P-S1', panel: 'P', test: '支圧', label: 'S1', group: 'S' };
  const shopbot = entry('P', 'shopbot', '', '1');
  assert.equal(core.isPieceMade(bearing, core.latestEntries([shopbot])), false);
  assert.equal(core.isPieceMade(bearing, core.latestEntries([shopbot, entry('P', 'detail', 'tab', '1')])), true);
  assert.equal(core.isPieceMade(compression, core.latestEntries([shopbot, entry('P', 'detail', 'tab', '1')])), false);
  assert.equal(core.isPieceMade(compression, core.latestEntries([shopbot, entry('P', 'detail', 'compression', '1')])), true);
  const sized = core.sizeItems('縦圧縮').map(item => entry('P-C1-U', 'size', item, '20'));
  assert.equal(core.isPieceMade(compression, core.latestEntries([shopbot, ...sized])), true);
  assert.equal(core.isPieceMade(compression, core.latestEntries(sized)), false);
});
