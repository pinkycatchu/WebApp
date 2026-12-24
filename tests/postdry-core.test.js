// 支圧の試験後の全乾（2026-12-23 研究課_GLT強軸割裂の依頼票）
const test = require('node:test');
const assert = require('node:assert');
const core = require('../strength-core.js');

let n = 0;
const entry = (target_id, stage, item, value, at) => ({ entry_id: `p${++n}`, target_id, stage, item, value, note: '', recorded_at: `2026-12-${at}:00.000Z` });
const PIECES = [
  { id: 'A-S1', panel: 'A', condition: 'OD-CLT-09', test: '支圧', group: 'S', label: 'S1' },
  { id: 'A-S2', panel: 'A', condition: 'OD-CLT-09', test: '支圧', group: 'S', label: 'S2' },
  { id: 'A-MC', panel: 'A', condition: 'OD-CLT-09', test: '含水率', group: '', label: 'MC' },
];
const base = [entry('A', 'shopbot', '', '1', '08T01:00'), entry('A', 'detail', 'tab', '1', '08T01:00'), entry('A', 'detail', 'moisture', '1', '08T01:00')];
const tested = id => [entry(id, 'weight', '', '300', '09T01:00'), ...['width', 'thickness', 'length'].map(item => entry(id, 'size', item, '90', '09T01:00')),
  entry(id, 'test', 'date', '2026-12-10', '10T05:00'), entry(id, 'test', 'mode', '割裂', '10T05:00')];
const progress = log => core.conditionProgress('OD-CLT-09', PIECES, core.latestEntries([...base, ...log]), [{ specimen_id: 'A', status: '暴露終了' }], { A: 5 }, new Set(['A-S1', 'A-S2']));

test('試験後の全乾は支圧の流れの外（任意）。試験した片だけが対象で、「次」や工程の合計に入らない', () => {
  const p = progress([...tested('A-S1'), ...tested('A-S2')]);
  const flow = p.flows['支圧'];
  assert.deepEqual(core.OPTIONAL_FLOWS['支圧'], ['dry']);
  assert.equal(flow.dry, undefined);
  assert.deepEqual([flow.optional.dry.done, flow.optional.dry.total], [0, 2]);
  assert.notEqual(flow.next, 'dry');
  // ホームの「やること」・絞り込みが使う工程の合計は、含水率の片だけ
  assert.deepEqual([p.dry.total, p.dry.ready], [1, 0]);
  const view = core.viewProgress(p, '支圧');
  assert.deepEqual([view.dry.total, view.next === 'dry'], [0, false]);
  assert.equal(view.flows['支圧'].optional.dry.total, 2);
});

test('試験していない片は対象にしない。全乾にした片は済と数える', () => {
  const log = [...tested('A-S1'), entry('A-S1', 'dry', '', '260', '13T06:00'), entry('A-S1', 'drydone', '', '260', '13T06:00')];
  const flow = progress(log).flows['支圧'];
  assert.deepEqual([flow.optional.dry.done, flow.optional.dry.total], [1, 1]);
});

test('乾燥を始めた時刻：含水率の片は乾燥前の重量、支圧は試験後に初めて量った時刻（試験日を直した記録があっても）', () => {
  const fixed = entry('A-S1', 'test', 'date', '2026-11-20', '16T10:00');  // 後から試験日を直した
  const log = [...base, ...tested('A-S1'), fixed, entry('A-MC', 'weight', '', '220', '09T02:00'),
    entry('A-S1', 'dry', '', '280', '11T01:00'), entry('A-S1', 'dry', '', '262', '14T02:00')];
  const latest = core.latestEntries(log);
  assert.equal(core.dryStartedAt(PIECES[2], latest), '2026-12-09T02:00:00.000Z');
  assert.equal(core.dryStartedAt(PIECES[0], latest, core.dryHistory(log, 'A-S1')), '2026-12-11T01:00:00.000Z');
  assert.equal(core.dryStartedAt(PIECES[1], latest, core.dryHistory(log, 'A-S2')), null);
});

test('含水率の計算に使う乾燥前の重量は、支圧では試験の前に測った重量', () => {
  const latest = core.latestEntries([...base, ...tested('A-S1')]);
  assert.equal(core.dryBeforeWeight(PIECES[0], latest), 300);
  assert.equal(core.dryBeforeWeight(PIECES[1], latest), null);
  assert.equal(core.moisturePercent(300, 260).toFixed(2), '15.38');
});

// 縦圧縮・ブロックせん断も試験後に乾かす（2026-12-24 研究課_GLT強軸割裂の依頼票、矢野さん）
test('試験後に乾かす単位：縦圧縮は1本ずつ、ブロックせん断は階段1個で上下の両方を試験してから。φ12の元の片は除く', () => {
  const pieces = [
    { id: 'A-C1', panel: 'A', test: '縦圧縮' }, { id: 'A-C2', panel: 'A', test: '縦圧縮' },
    { id: 'A-B1-U', panel: 'A', test: 'ブロックせん断' }, { id: 'A-B1-L', panel: 'A', test: 'ブロックせん断' },
    { id: 'A-B2-U', panel: 'A', test: 'ブロックせん断' }, { id: 'A-B2-L', panel: 'A', test: 'ブロックせん断' },
    { id: 'A-S1', panel: 'A', test: '支圧', retested: true },
  ];
  const date = id => entry(id, 'test', 'date', '2026-12-22', '22T05:00');
  const latest = core.latestEntries(['A-C1', 'A-B1-U', 'A-B1-L', 'A-B2-U', 'A-S1'].map(date));
  assert.deepEqual(core.postTestDryUnits(pieces, '縦圧縮', latest).map(piece => piece.id), ['A-C1']);
  assert.deepEqual(core.postTestDryUnits(pieces, 'ブロックせん断', latest).map(piece => piece.id), ['A-B1']);
  assert.deepEqual(core.postTestDryUnits(pieces, '支圧', latest), []);
  ['縦圧縮', 'ブロックせん断'].forEach(name => assert.deepEqual(core.OPTIONAL_FLOWS[name], ['dry']));
});

test('ブロックせん断の全乾は、階段の試験前の重量と比べる', () => {
  const unit = { id: 'A-B1', test: 'ブロックせん断' };
  const latest = core.latestEntries([entry('A-B1', 'weight', '', '160', '20T01:00')]);
  assert.equal(core.dryBeforeWeight(unit, latest), 160);
});

test('含水率の片を乾燥前の重量から1日以上あけて炉に入れたときは、炉に入れるときに量った時刻から数える', () => {
  const log = [...base, entry('A-MC', 'weight', '', '220', '09T02:00'), entry('A-MC', 'dry', '', '210', '28T01:00')];
  const latest = core.latestEntries(log);
  assert.equal(core.dryStartedAt(PIECES[2], latest, core.dryHistory(log, 'A-MC')), '2026-12-28T01:00:00.000Z');
  // 量ってすぐ炉に入れ、後で量ったときは今までどおり乾燥前の重量の時刻
  const soon = [...base, entry('A-MC', 'weight', '', '220', '09T02:00'), entry('A-MC', 'dry', '', '205', '09T20:00')];
  assert.equal(core.dryStartedAt(PIECES[2], core.latestEntries(soon), core.dryHistory(soon, 'A-MC')), '2026-12-09T02:00:00.000Z');
});
