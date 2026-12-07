const test = require('node:test');
const assert = require('node:assert');
const core = require('../strength-core.js');
const dash = require('../dashboard-core.js');

let n = 0;
const entry = (stage, value, at, target_id = 'A-MC', note = '') => ({ entry_id: `y${++n}`, target_id, stage, item: '', value, note, recorded_at: `2026-12-${at}:00.000Z` });
const PIECES = [{ id: 'A-MC', panel: 'A', condition: 'OD-CLT-09', test: '含水率', group: '', label: 'MC' }];
const cut = [entry('shopbot', '1', '08T01:00', 'A'), { ...entry('detail', '1', '08T01:00', 'A'), item: 'moisture' }];
const progress = log => core.conditionProgress('OD-CLT-09', PIECES, core.latestEntries([...cut, ...log]), [{ specimen_id: 'A', status: '暴露終了' }], { A: 5 }, new Set());

test('含水率は寸法を測らない', () => {
  assert.deepEqual(core.sizeItems('含水率'), []);
  assert.equal(progress([]).size.total, 0);
});

test('全乾は試験の前の工程。乾燥前の重量を測ったら今できることになり、「全乾にする」で済', () => {
  assert.equal(core.STAGES.at(-2), 'dry');
  assert.deepEqual([progress([]).dry.total, progress([]).dry.ready, progress([]).next], [1, 0, 'weight']);
  const weighed = [entry('weight', '220', '09T01:00')];
  assert.deepEqual([progress(weighed).dry.ready, progress(weighed).next], [1, 'dry']);
  const drying = [...weighed, entry('dry', '198', '11T01:00')];
  assert.deepEqual([progress(drying).dry.done, progress(drying).complete], [0, false]);
  const done = [...drying, entry('drydone', '198', '12T01:00')];
  assert.deepEqual([progress(done).dry.done, progress(done).next, progress(done).complete], [1, null, true]);
});

test('全乾を取り消すと、また残りに戻る', () => {
  const log = [entry('weight', '220', '09T01:00'), entry('dry', '198', '11T01:00'), entry('drydone', '198', '12T01:00'), entry('drydone', '', '13T01:00')];
  assert.deepEqual([progress(log).dry.done, progress(log).dry.ready], [0, 1]);
});

test('乾燥中の重量は古い順に残り、取り消しは最後の1回だけを消す', () => {
  const log = [entry('dry', '199', '12T01:00'), entry('dry', '205', '11T01:00'), entry('dry', '1', '11T02:00', 'B-MC')];
  assert.deepEqual(core.dryHistory(log, 'A-MC').map(item => item.value), [205, 199]);
  assert.deepEqual(core.dryHistory([...log, entry('dry', '', '12T02:00')], 'A-MC').map(item => item.value), [205]);
  assert.deepEqual(core.dryHistory([...log, entry('dry', '', '12T02:00'), entry('dry', '198', '12T03:00')], 'A-MC').map(item => item.value), [205, 198]);
});

test('全乾重量の入力ミスの確認', () => {
  const level = (text, before, previous) => core.checkDryWeight(text, before, previous).level;
  assert.equal(level('200', 220, null), 'ok');
  assert.equal(level('199.9', 220, 200), 'ok');
  assert.equal(level('200.1', 220, 200), 'ok');
  assert.equal(level('221', 220, null), 'confirm');
  assert.equal(level('220', 220, null), 'confirm');
  assert.equal(level('203', 220, 200), 'confirm');
  assert.equal(level('20', 220, null), 'confirm');
  assert.equal(level('219', 220, null), 'confirm');
  assert.equal(level('200', null, null), 'confirm');
  for (const bad of ['', '0', 'abc']) assert.equal(level(bad, 220, null), 'invalid');
});

test('全乾の目安：3日後以降に、6時間以上おいた2回の差が0.1%以下（JAS 3079-2）', () => {
  const at = text => `2026-12-${text}:00.000Z`;
  const verdict = (...readings) => core.dryVerdict(at('08T00:00'), readings.map(([time, value]) => ({ recorded_at: at(time), value })));
  assert.equal(verdict(['11T00:00', 200], ['11T06:00', 199.8]).ready, true);
  assert.equal(verdict(['11T00:00', 200], ['11T06:00', 199.79]).ready, false);
  assert.equal(verdict(['11T00:00', 200], ['11T06:00', 199]).ready, false);
  assert.equal(verdict(['11T00:00', 200], ['11T06:00', 200.2]).ready, true);
  assert.equal(verdict(['11T00:00', 200], ['11T06:00', 200]).ready, true);
  assert.equal(verdict(['11T00:00', 200], ['11T05:59', 200]).ready, false);
  // 1回目も3日たってから量ったものでなければならない
  assert.equal(verdict(['10T00:00', 200], ['11T06:00', 200]).ready, false);
  assert.equal(verdict(['11T00:00', 200]).ready, false);
  assert.equal(verdict().ready, false);
  // 直前の値が近すぎるときは、6時間以上前の値のうち一番新しいものと比べる
  const result = verdict(['11T00:00', 210], ['11T06:00', 200], ['11T12:00', 199.9], ['11T12:10', 199.85]);
  assert.deepEqual([result.ready, result.compared.value], [true, 200]);
  assert.equal(core.dryVerdict('こわれた日時', [{ recorded_at: at('11T00:00'), value: 200 }, { recorded_at: at('11T06:00'), value: 200 }]).ready, false);
});

test('全乾の目安：足りないものを言葉で示す', () => {
  const at = text => `2026-12-${text}:00.000Z`;
  const reason = (...readings) => core.dryVerdict(at('08T00:00'), readings.map(([time, value]) => ({ recorded_at: at(time), value }))).reason;
  assert.match(reason(['10T00:00', 200]), /3日/);
  assert.match(reason(['11T00:00', 200]), /6時間以上/);
  assert.match(reason(['11T00:00', 200], ['11T06:00', 190]), /5\.000%/);
});

test('比べる相手：含水率は、75角と中央の残材を混ぜない', () => {
  const mc = { test: '含水率', group: '', label: 'MC' }, mc0 = { test: '含水率', group: '', label: 'MC0' };
  const s1 = { test: '支圧', group: 'S', label: 'S1' }, s2 = { test: '支圧', group: 'S', label: 'S2' }, w1 = { test: '支圧', group: 'W', label: 'W1' };
  assert.deepEqual([core.isPeer(mc, mc0), core.isPeer(mc, mc), core.isPeer(s1, s2), core.isPeer(s1, w1)], [false, true, true, false]);
});

test('ホーム：乾燥前の重量を測った試験片だけを、全乾の残りとして出す', () => {
  const todos = log => dash.buildTodos({ specimens: [], measurements: [], photoNames: [], log: [...cut, ...log], pieces: PIECES, koguchiNames: [], queued: 0,
    today: new Date(2026, 11, 12), isConditioned: () => false }).filter(todo => todo.kind === 'piece-dry').map(todo => todo.count);
  assert.deepEqual(todos([]), []);
  assert.deepEqual(todos([entry('weight', '220', '09T01:00')]), [1]);
  assert.deepEqual(todos([entry('weight', '220', '09T01:00'), entry('drydone', '198', '12T01:00')]), []);
});
