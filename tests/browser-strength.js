// strength.html をブラウザで通しで確かめる（送信はすべて模擬。実データには書かない）
// ローカルサーバーで strength.html を開き、コンソールで: await (await import('/tests/browser-strength.js')).run()
export async function run() {
  const evaluate = code => (0, eval)(code);
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const results = [];
  const check = (name, actual, expected) => {
    const ok = JSON.stringify(actual) === JSON.stringify(expected);
    results.push(ok ? `ok ${name}` : `NG ${name}: ${JSON.stringify(actual)} != ${JSON.stringify(expected)}`);
  };
  const keep = ['strength_queue', 'strength_log_cache', 'strength_hand'].map(key => [key, localStorage.getItem(key)]);
  const realFetch = window.fetch, realAlert = window.showAlert, realConfirm = window.showConfirm;
  const setItem = Storage.prototype.setItem;
  let store = [], mode = 'ok', answer = true, dialogs = [], delay = 0;
  window.fetch = async (url, options) => {
    if (options && options.method === 'POST') {
      const body = JSON.parse(options.body);
      if (delay) await wait(delay);
      if (mode === 'net') throw new Error('net');
      if (mode === 'old') return { json: async () => ({ status: 'error', message: '無効なアクションです。' }) };
      body.entries.forEach(entry => { if (!store.some(row => row.entry_id === entry.entry_id)) store.push(entry); });
      if (mode === 'lost') { mode = 'ok'; throw new Error('応答だけ失われた'); }
      return { json: async () => ({ status: 'success', saved: body.entries.map(entry => entry.entry_id) }) };
    }
    if (String(url).includes('get_strength_log')) {
      if (mode === 'net') throw new Error('net');
      return { json: async () => mode === 'old' ? { status: 'success', data: [{ specimen_id: 'x' }] } : { status: 'success', data: store.slice() } };
    }
    return realFetch(url, options);
  };
  window.showAlert = async message => { dialogs.push(message); };
  window.showConfirm = async message => { dialogs.push(message); return answer; };
  const type = text => [...text].forEach(key => evaluate('pressKey')(key));
  const enter = async text => { type(text); await evaluate('commitValue')(); };
  const reload = async () => { await evaluate('loadLog')(); evaluate('render')(); };
  const label = () => document.getElementById('entry-label').textContent + document.getElementById('entry-panel').textContent;
  const finishAll = async text => { let guard = 0; while (evaluate('session') && guard++ < 500) await enter(text); };
  try {
    localStorage.removeItem('strength_queue'); localStorage.removeItem('strength_log_cache');
    mode = 'old'; await reload();
    check('古いGASでは始められない', [evaluate('logState'), evaluate('canInput()')], ['unsupported', false]);
    evaluate("openCondition('OD-CLT-09')"); await evaluate("startEntry('weight', false)");
    check('古いGASでは入力画面が開かない', evaluate('session'), null);
    mode = 'net'; await reload();
    check('電波も前回の記録もなければ始められない', evaluate('canInput()'), false);
    mode = 'ok'; await reload();
    check('読めれば始められる', evaluate('canInput()'), true);

    const panels = evaluate("panelsOf('OD-CLT-09')");
    dialogs = []; answer = false;
    await evaluate('toggleProcess')(panels[0], 'shopbot', '', 'ShopBot加工');
    check('加工前の注意を出し、やめれば記録しない', [dialogs[0].includes('加工すると測れなくなります'), store.length], [true, 0]);
    answer = true;
    for (const panel of panels) await evaluate('toggleProcess')(panel, 'shopbot', '', 'ShopBot加工');
    await wait(100);
    check('ShopBot加工を記録', [store.length, evaluate("progressOf('OD-CLT-09').shopbot.done")], [panels.length, panels.length]);
    await wait(5);
    await evaluate('toggleProcess')(panels[0], 'shopbot', '', 'ShopBot加工');
    check('取り消せる', evaluate("progressOf('OD-CLT-09').shopbot.done"), panels.length - 1);
    await wait(5);
    await evaluate('toggleProcess')(panels[0], 'shopbot', '', 'ShopBot加工');

    const total = evaluate("targetsFor('weight').length");
    await evaluate("startEntry('weight', false)");
    const first = label();
    type('30'); type('⌫'); type('00.5');
    check('打った数字と1文字消去', document.getElementById('entry-value').textContent, '300.5');
    await Promise.all([evaluate('commitValue')(), evaluate('commitValue')()]);
    await wait(50);
    check('二度押しで1件だけ', [store.filter(entry => entry.stage === 'weight').length, label() !== first], [1, true]);
    dialogs = []; await evaluate('commitValue')();
    check('空では進まない', dialogs.length, 1);
    const second = label();
    await evaluate('skipTarget')();
    check('飛ばす', label() !== second, true);
    await evaluate('moveBack')();
    check('戻る', label(), second);
    answer = false; dialogs = []; await enter('1');
    check('桁違いは確認し、断れば記録しない', [dialogs.length, label()], [1, second]);
    answer = true; type('⌫');

    mode = 'net'; await enter('301'); await wait(50);
    check('電波がなくても進み、送信待ちに残る', [label() !== second, evaluate('getQueue().length')], [true, 1]);
    mode = 'lost'; await evaluate('flushQueue()'); await evaluate('flushQueue()');
    check('応答が失われても二重に書かない', [evaluate('getQueue().length'), store.filter(entry => entry.value === '301').length], [0, 1]);
    delay = 150; await enter('302'); await enter('303'); await wait(700); delay = 0;
    check('送信中に入れた値も消えない', [evaluate('getQueue().length'), store.filter(entry => ['302', '303'].includes(entry.value)).length], [0, 2]);
    await finishAll('300'); await wait(100);
    check('重量を全部入力すると終わる', [evaluate("progressOf('OD-CLT-09').weight.done"), dialogs.at(-1).includes('入力し終えました')], [total, true]);
    const ids = store.filter(entry => entry.stage === 'weight').map(entry => entry.target_id);
    check('同じ試験片に2回入っていない', new Set(ids).size, ids.length);

    await evaluate("startEntry('weight', true)");
    check('測り直しは前の値を入れておかない', document.getElementById('entry-value').textContent, '–');
    await enter('305'); await wait(100);
    check('測り直しは追記される', store.filter(entry => entry.stage === 'weight').length, total + 1);
    evaluate('moveTo(0, 0)'); await evaluate('eraseValue()');
    check('取り消すと残りに戻る', evaluate("progressOf('OD-CLT-09').weight.done"), total - 1);
    evaluate('closeEntry()');

    await evaluate("startEntry('size', false)");
    await enter('90'); await enter('89.5');
    check('幅の次は厚さ、その次は長さ', evaluate('session.item'), 2);
    evaluate('closeEntry()'); await evaluate("startEntry('size', false)");
    check('閉じても続きから', [evaluate('session.index'), evaluate('session.item')], [0, 2]);
    await finishAll('90'); await wait(100);
    const sizes = evaluate("progressOf('OD-CLT-09').size");
    check('寸法を全部入力すると終わる', sizes.done, sizes.total);

    evaluate('openBulk()');
    const checked = [...document.querySelectorAll('#bulk-list input:checked')].length;
    await evaluate('submitBulk()'); await wait(100);
    check('まとめて記録', [checked, store.filter(entry => entry.stage === 'shopbot' && entry.note === '加工日不明').length], [13, 13]);

    Storage.prototype.setItem = () => { throw new Error('quota'); };
    const before = store.length;
    check('端末に残せなければ進まない', [await evaluate('record')([evaluate("makeEntry('x', 'weight', '', '1')")]), store.length], [false, before]);
    Storage.prototype.setItem = setItem;
  } catch (error) {
    results.push('NG 例外: ' + error.stack);
  } finally {
    Storage.prototype.setItem = setItem;
    window.fetch = realFetch; window.showAlert = realAlert; window.showConfirm = realConfirm;
    keep.forEach(([key, value]) => value === null ? localStorage.removeItem(key) : localStorage.setItem(key, value));
  }
  return { ok: results.filter(line => line.startsWith('ok')).length, ng: results.filter(line => !line.startsWith('ok')) };
}
