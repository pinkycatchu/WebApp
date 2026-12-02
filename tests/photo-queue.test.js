const test = require('node:test');
const assert = require('node:assert');
const { createPhotoQueue } = require('../photo-queue.js');

// 端末の保存先の代わり
function memoryStore() {
  const map = new Map();
  return {
    map, failAdd: false, failPut: false,
    async all() { return [...map.values()].sort((a, b) => a.created - b.created); },
    async addAll(records) { if (this.failAdd) throw new Error('quota'); records.forEach(record => map.set(record.filename, record)); },
    async put(record) { if (this.failPut) throw new Error('quota'); map.set(record.filename, record); },
    async remove(filename) { map.delete(filename); },
  };
}
const photo = name => ({ filename: name, blob: name + '-bytes' });
function setup(overrides = {}) {
  const state = { time: 1000000, sent: [], listed: [], listCalls: 0, behave: () => ({ status: 'success' }) };
  const store = memoryStore();
  const queue = createPhotoQueue({
    store,
    now: () => state.time,
    send: async record => { state.sent.push(record.filename); return state.behave(record); },
    listNames: async kind => { state.listCalls++; if (overrides.listFails) throw new Error('net'); return overrides.list ? overrides.list(kind) : state.listed; },
  });
  return { state, store, queue };
}
const A = 'P_crack_top_after_1.jpg', B = 'P_crack_sideA_after_2.jpg', K = 'P-S1_koguchi_bearing_3.jpg';

test('撮った順に1枚ずつ送り、送れたものだけ消す', async () => {
  const { state, queue } = setup();
  await queue.add([photo(A), photo(B)]);
  assert.deepEqual(await queue.names(), [A, B]);
  await queue.flush();
  assert.deepEqual([state.sent, await queue.names()], [[A, B], []]);
});

test('端末に残せなければ add は失敗し、1枚も残ったことにしない', async () => {
  const { store, queue } = setup();
  store.failAdd = true;
  await assert.rejects(queue.add([photo(A), photo(B)]));
  assert.deepEqual(await queue.names(), []);
});

test('断られた写真は残り、ほかの写真は続けて送る', async () => {
  const { state, queue } = setup();
  state.behave = record => record.filename === A ? { status: 'error', message: '容量' } : { status: 'success' };
  await queue.add([photo(A), photo(B)]);
  const result = await queue.flush();
  assert.deepEqual([await queue.names(), result.error], [[A], '容量']);
});

test('通信エラーならそこで止め、全部残す', async () => {
  const { state, queue } = setup();
  state.behave = () => { throw new Error('net'); };
  await queue.add([photo(A), photo(B)]);
  const result = await queue.flush();
  assert.deepEqual([state.sent, await queue.names(), result.error], [[A], [A, B], '通信できません']);
});

test('合言葉の誤りなら止める', async () => {
  const { state, queue } = setup();
  state.behave = () => ({ status: 'auth_error' });
  await queue.add([photo(A), photo(B)]);
  assert.equal((await queue.flush()).error, 'ログインし直してください');
  assert.deepEqual([state.sent, await queue.names()], [[A], [A, B]]);
});

test('応答だけ失われた写真は、一覧にあれば送らずに消す（二重に保存しない）', async () => {
  const { state, queue } = setup();
  state.behave = () => { throw new Error('net'); };
  await queue.add([photo(A)]);
  await queue.flush();
  state.listed = [A]; state.time += 120000; state.behave = () => ({ status: 'success' });
  await queue.flush();
  assert.deepEqual([state.sent, await queue.names()], [[A], []]);
});

test('一度送ろうとした写真は、一覧になければ送り直す', async () => {
  const { state, queue } = setup();
  state.behave = () => { throw new Error('net'); };
  await queue.add([photo(A)]);
  await queue.flush();
  state.time += 120000; state.behave = () => ({ status: 'success' });
  await queue.flush();
  assert.deepEqual([state.sent, await queue.names()], [[A, A], []]);
});

test('送ろうとした直後は、相手がまだ保存中かもしれないので送り直さない。ほかの写真は送る', async () => {
  const { state, queue } = setup();
  state.behave = () => { throw new Error('net'); };
  await queue.add([photo(A)]);
  await queue.flush();
  state.time += 10000; state.behave = () => ({ status: 'success' });
  await queue.add([photo(B)]);
  const result = await queue.flush();
  assert.deepEqual([state.sent, await queue.names(), result.waiting], [[A, B], [A], true]);
});

test('一覧を確かめられない間は、一度送ろうとした写真を送らない', async () => {
  const { state, queue } = setup({ listFails: true });
  state.behave = () => { throw new Error('net'); };
  await queue.add([photo(A)]);
  await queue.flush();
  state.time += 120000; state.behave = () => ({ status: 'success' });
  await queue.flush();
  assert.deepEqual([state.sent, await queue.names()], [[A], [A]]);
});

test('木口は、GASが木口に対応していると確かめてから送る（ギャラリーに紛れ込ませない）', async () => {
  const old = setup({ list: kind => { if (kind === 'koguchi') throw new Error('未対応'); return []; } });
  await old.queue.add([photo(K), photo(A)]);
  await old.queue.flush();
  assert.deepEqual([old.state.sent, await old.queue.names()], [[A], [K]]);
  const ready = setup();
  await ready.queue.add([photo(K)]);
  await ready.queue.flush();
  assert.deepEqual(ready.state.sent, [K]);
});

test('試験の写真も、GASが対応していると確かめてから送る', async () => {
  const T = 'P-S1_test_破壊後_20261202_153000.jpg';
  const old = setup({ list: kind => { if (kind === 'test') throw new Error('未対応'); return []; } });
  await old.queue.add([photo(T), photo(A)]);
  await old.queue.flush();
  assert.deepEqual([old.state.sent, await old.queue.names()], [[A], [T]]);
  const ready = setup();
  await ready.queue.add([photo(T)]);
  await ready.queue.flush();
  assert.deepEqual(ready.state.sent, [T]);
});

test('送る前の印を端末に残せなければ送らない（応答が失われたとき見分けられなくなる）', async () => {
  const { state, store, queue } = setup();
  await queue.add([photo(A)]);
  store.failPut = true;
  await queue.flush();
  assert.deepEqual([state.sent, await queue.names()], [[], [A]]);
});

test('同時に呼んでも1回ずつしか送らない', async () => {
  const { state, queue } = setup();
  await queue.add([photo(A), photo(B)]);
  await Promise.all([queue.flush(), queue.flush()]);
  assert.deepEqual(state.sent, [A, B]);
});

test('送っている間に足された写真も、続けて送る', async () => {
  const { state, queue } = setup();
  await queue.add([photo(A)]);
  state.behave = async record => { if (record.filename === A) await queue.add([photo(B)]); return { status: 'success' }; };
  await queue.flush();
  assert.deepEqual([state.sent, await queue.names()], [[A, B], []]);
});
