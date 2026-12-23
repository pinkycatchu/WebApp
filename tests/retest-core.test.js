// φ12の試し直し（-D12）と、暴露試験体の一覧にない余りのパネル（2026-12-23 研究課_GLT強軸割裂の依頼票）
const test = require('node:test');
const assert = require('node:assert');
const core = require('../strength-core.js');

let n = 0;
const entry = (target_id, stage, item, value = '1', at = '20T01:00') => ({ entry_id: `r${++n}`, target_id, stage, item, value, note: '', recorded_at: `2026-12-${at}:00.000Z` });
const PIECES = [
  { id: 'OD-CLT-03-01-S1', panel: 'OD-CLT-03-01', condition: 'OD-CLT-03', test: '支圧', group: 'S', label: 'S1', retested: true },
  { id: 'OD-CLT-03-01-S2', panel: 'OD-CLT-03-01', condition: 'OD-CLT-03', test: '支圧', group: 'S', label: 'S2' },
  { id: 'OD-CLT-03-01-S1-D12', panel: 'OD-CLT-03-01', condition: 'φ12', test: '支圧', group: 'W', label: 'S1-D12', retest_of: 'OD-CLT-03-01-S1' },
  { id: 'NE-CLT-00-04-S11', panel: 'NE-CLT-00-04', condition: 'φ12', test: '支圧', group: 'S', label: 'S11' },
];
const SPECIMENS = [{ specimen_id: 'OD-CLT-03-01', status: '暴露終了' }];  // NE-CLT-00-04 は暴露試験体の一覧にない
const tested = id => [entry(id, 'weight', '', '300'), ...['width', 'thickness', 'length'].map(item => entry(id, 'size', item, '90')),
  entry(id, 'test', 'date', '2026-12-20'), entry(id, 'test', 'mode', '割裂')];
const cut = [entry('OD-CLT-03-01', 'shopbot', ''), entry('OD-CLT-03-01', 'detail', 'tab')];
const progress = (condition, log) => core.conditionProgress(condition, PIECES, core.latestEntries(log), SPECIMENS, { 'OD-CLT-03-01': 5 }, new Set());

test('試し直す片は、元のパネルのタブ取りではなく「φ12の半孔」（hole12）の記録でできたことになる', () => {
  const [, , retest] = PIECES;
  assert.equal(core.detailItemOf(retest), 'hole12');
  assert.equal(core.isPieceMade(retest, core.latestEntries(cut)), false);
  assert.equal(core.isPieceMade(retest, core.latestEntries([...cut, entry('OD-CLT-03-01', 'detail', 'hole12')])), true);
  assert.deepEqual(core.detailItems(PIECES.filter(piece => piece.panel === 'OD-CLT-03-01')), ['tab', 'hole12']);
  const before = progress('φ12', cut).flows['支圧'];
  assert.deepEqual([before.detail.done, before.detail.total, before.weight.ready], [0, 2, 0]);
  const after = progress('φ12', [...cut, entry('OD-CLT-03-01', 'detail', 'hole12')]).flows['支圧'];
  assert.deepEqual([after.detail.done, after.weight.ready], [1, 1]);
});

test('暴露なしの余りのパネルは、暴露のある条件（φ12）に入っていても回収・割れ撮影がない', () => {
  const p = progress('φ12', cut);
  assert.deepEqual([p.recovery.total, p.crack.total], [1, 1]);
  assert.equal(core.panelNeedsRecovery('φ12', 'NE-CLT-00-04'), false);
  assert.equal(core.panelNeedsRecovery('φ12', 'OD-CLT-03-01'), true);
  assert.deepEqual([p.shopbot.total, p.shopbot.ready], [2, 1]);
});

test('元の片は試験後に乾かさない。試し直す片は木口撮影の対象にしない', () => {
  const log = [...cut, entry('OD-CLT-03-01', 'detail', 'hole12'), ...tested('OD-CLT-03-01-S1'), ...tested('OD-CLT-03-01-S2'), ...tested('OD-CLT-03-01-S1-D12')];
  assert.equal(progress('OD-CLT-03', log).flows['支圧'].optional.dry.total, 1);
  const retest = progress('φ12', log).flows['支圧'];
  assert.equal(retest.optional.dry.total, 1);
  assert.equal(retest.koguchi.total, 1);
});
