const test = require('node:test');
const assert = require('node:assert');
const core = require('../strength-core.js');

let n = 0;
const entry = (target_id, stage, item, value, recorded_at = '2026-12-02T01:00:00.000Z', note = '') => ({ entry_id: `t${++n}`, target_id, stage, item, value, note, recorded_at });
const PIECES = [
  { id: 'A-S1', panel: 'A', condition: 'OD-CLT-09', test: '支圧', group: 'S' },
  { id: 'A-B1', panel: 'A', condition: 'OD-CLT-09', test: 'ブロックせん断', group: '上' },
  { id: 'A-C1', panel: 'A', condition: 'OD-CLT-09', test: '縦圧縮', group: '上' },
  { id: 'A-MC', panel: 'A', condition: 'OD-CLT-09', test: '含水率', group: '', label: 'MC' },
];
const cut = [entry('A', 'shopbot', '', '1'), ...['tab', 'shear', 'compression', 'moisture'].map(item => entry('A', 'detail', item, '1'))];
const progress = log => core.conditionProgress('OD-CLT-09', PIECES, core.latestEntries([...cut, ...log]), [{ specimen_id: 'A', status: '暴露終了' }], { A: 5 }, new Set(['A-S1']));

test('試験は最後の工程で、含水率は試験しない', () => {
  assert.equal(core.STAGES.at(-1), 'test');
  // 試験は重量・寸法の後（2026-12-18 種類ごとの流れ）。測る前は今できる数に入れない
  assert.deepEqual([progress([]).test.total, progress([]).test.ready], [3, 0]);
});

test('試験の項目：ブロックせん断だけ木部破断率がある', () => {
  assert.deepEqual(core.testItems('支圧'), ['date', 'mode']);
  assert.deepEqual(core.testItems('ブロックせん断'), ['date', 'mode', 'woodfailure']);
  assert.deepEqual(core.testItems('含水率'), []);
  assert.deepEqual(core.FAILURE_MODES['支圧'], ['めり込み', '割裂', '接着層付近のせん断', 'その他']);
  assert.deepEqual(core.FAILURE_MODES['縦圧縮'], ['座屈（しわ）', 'せん断すべり', '割裂', 'その他']);
  assert.deepEqual(core.FAILURE_MODES['ブロックせん断'], ['接着層', '木部', '混合', 'その他']);
});

test('試験日・破壊形態（・木部破断率）がそろって済。試験日だけなら「試験済み」だが済ではない', () => {
  const dated = [entry('A-S1', 'test', 'date', '2026-12-02'), entry('A-B1', 'test', 'date', '2026-12-02'), entry('A-B1', 'test', 'mode', '木部')];
  assert.equal(progress(dated).test.done, 0);
  const latest = core.latestEntries(dated);
  assert.deepEqual(PIECES.slice(0, 3).map(piece => core.isTested(piece, latest)), [true, true, false]);
  const full = [...dated, entry('A-S1', 'test', 'mode', 'めり込み'), entry('A-B1', 'test', 'woodfailure', '0')];
  assert.equal(progress(full).test.done, 2);
  assert.deepEqual(core.measureByTest(PIECES, 'test', core.latestEntries(full)).map(row => [row.test, row.done, row.total]),
    [['支圧', 1, 1], ['ブロックせん断', 1, 1], ['縦圧縮', 0, 1]]);
});

test('試験日を取り消すと、試験していないことになる', () => {
  const log = [entry('A-S1', 'test', 'date', '2026-12-02'), entry('A-S1', 'test', 'date', '', '2026-12-02T02:00:00.000Z')];
  assert.equal(core.isTested(PIECES[0], core.latestEntries(log)), false);
});

test('白塗り：DICの支圧と、ブロックせん断は階段1個。日付があれば済', () => {
  const pieces = [
    { id: 'A-S1', panel: 'A', condition: 'OD-CLT-09', test: '支圧', group: 'S', label: 'S1', dic: true },
    { id: 'A-S2', panel: 'A', condition: 'OD-CLT-09', test: '支圧', group: 'S', label: 'S2', dic: false },
    { id: 'A-B2-U', panel: 'A', condition: 'OD-CLT-09', test: 'ブロックせん断', group: '上', label: 'B2-U', dic: true },
    { id: 'A-B2-L', panel: 'A', condition: 'OD-CLT-09', test: 'ブロックせん断', group: '下', label: 'B2-L', dic: true },
  ];
  assert.deepEqual(core.paintUnits(pieces).map(unit => unit.id), ['A-S1', 'A-B2']);
  const at = log => core.conditionProgress('OD-CLT-09', pieces, core.latestEntries([...cut, ...log]), [{ specimen_id: 'A', status: '暴露終了' }], { A: 5 }, new Set());
  assert.deepEqual([at([]).paint.total, at([]).paint.ready, at([]).paint.done], [2, 2, 0]);
  assert.equal(at([entry('A-S1', 'paint', 'date', '2026-12-01'), entry('A-B2', 'paint', 'date', '2026-12-01')]).paint.done, 2);
  assert.equal(core.STAGES.indexOf('paint'), core.STAGES.indexOf('size') + 1);
});

test('白塗りは試験の2日以上前', () => {
  assert.equal(core.paintTooLate('2026-12-01', '2026-12-03'), false);
  assert.equal(core.paintTooLate('2026-12-02', '2026-12-03'), true);
  assert.equal(core.paintTooLate('2026-12-03', '2026-12-03'), true);
  assert.equal(core.paintTooLate('', '2026-12-03'), false);
});

test('ゲージ貼り：ゲージ○の縦圧縮だけ。面の数を記録すれば済（貼らないも済）', () => {
  const pieces = [
    { id: 'A-C1', panel: 'A', condition: 'OD-CLT-09', test: '縦圧縮', group: '上', label: 'C1', gauge: true },
    { id: 'A-C2', panel: 'A', condition: 'OD-CLT-09', test: '縦圧縮', group: '上', label: 'C2', gauge: true },
    { id: 'A-C3', panel: 'A', condition: 'OD-CLT-09', test: '縦圧縮', group: '中', label: 'C3', gauge: false },
  ];
  assert.deepEqual(core.gaugeTargets(pieces).map(piece => piece.id), ['A-C1', 'A-C2']);
  const at = log => core.conditionProgress('OD-CLT-09', pieces, core.latestEntries([...cut, ...log]), [{ specimen_id: 'A', status: '暴露終了' }], { A: 5 }, new Set());
  assert.deepEqual([at([]).gauge.total, at([]).gauge.ready, at([]).gauge.done], [2, 2, 0]);
  assert.equal(at([entry('A-C1', 'gauge', 'faces', '2'), entry('A-C2', 'gauge', 'faces', '0', undefined, '両面に節')]).gauge.done, 2);
  assert.equal(at([entry('A-C1', 'gauge', 'faces', '2'), entry('A-C1', 'gauge', 'faces', '', '2026-12-02T02:00:00.000Z')]).gauge.done, 0);
  assert.equal(core.STAGES.indexOf('gauge'), core.STAGES.indexOf('paint') + 1);
});

test('試験のメモは任意で、済かどうかに関わらない', () => {
  const piece = PIECES.find(item => item.test === '縦圧縮');
  const latest = core.latestEntries([entry('A-C1', 'test', 'date', '2026-12-01'), entry('A-C1', 'test', 'mode', '座屈（しわ）')]);
  assert.equal(core.isMeasured(piece, 'test', latest), true);
  assert.equal(core.isMeasured(piece, 'test', core.latestEntries([entry('A-C1', 'test', 'memo', '節')])), false);
});

test('ブロックせん断：接着層は木部破断率0%、木部は100%。混合・その他は決めない', () => {
  assert.deepEqual(core.WOOD_FAILURE_BY_MODE, { '接着層': '0', '木部': '100' });
  core.FAILURE_MODES['ブロックせん断'].filter(mode => !(mode in core.WOOD_FAILURE_BY_MODE)).forEach(mode => assert.ok(['混合', 'その他'].includes(mode)));
});

test('木部破断率は0〜100%', () => {
  const level = text => core.checkWoodFailure(text).level;
  for (const ok of ['0', '35', '100', '72.5']) assert.equal(level(ok), 'ok');
  for (const bad of ['', '-1', '101', 'abc', '1e3']) assert.equal(level(bad), 'invalid');
});

test('試験日は今日まで。先の日付や形の違うものは受け付けない', () => {
  const today = new Date(2026, 11, 2);
  assert.equal(core.checkTestDate('2026-12-02', today), '');
  assert.equal(core.checkTestDate('2026-11-18', today), '');
  assert.match(core.checkTestDate('2026-12-03', today), /先の日付/);
  assert.match(core.checkTestDate('', today), /試験日/);
  assert.match(core.checkTestDate('2026/12/02', today), /試験日/);
  assert.match(core.checkTestDate('2026-02-30', today), /試験日/);
});

test('支圧の破壊形態は複数選べ、選択肢の順に「・」でつなぐ（2026-12-26 矢野さん）', () => {
  assert.ok(core.FAILURE_MODES['支圧'].includes('接着層付近のせん断'));
  assert.ok(core.isMultiMode('支圧'));
  assert.ok(core.isMultiMode('縦圧縮'));
  assert.ok(!core.isMultiMode('ブロックせん断'));
  assert.equal(core.toggleMode('縦圧縮', '割裂', '座屈（しわ）'), '座屈（しわ）・割裂');
  assert.equal(core.toggleMode('支圧', 'めり込み', '割裂'), 'めり込み・割裂');
  assert.equal(core.toggleMode('支圧', '割裂・めり込み', '接着層付近のせん断'), 'めり込み・割裂・接着層付近のせん断');
  assert.equal(core.toggleMode('支圧', 'めり込み・割裂', 'めり込み'), '割裂');
  // 1つしか選べない試験は、押したものに替わる
  assert.equal(core.toggleMode('ブロックせん断', '接着層', '木部'), '木部');
  assert.equal(core.toggleMode('ブロックせん断', '木部', '木部'), '');
  assert.deepEqual(core.splitModes('めり込み・その他'), ['めり込み', 'その他']);
  assert.deepEqual(core.splitModes(''), []);
});
