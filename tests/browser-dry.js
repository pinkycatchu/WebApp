// 含水率の全乾の流れをブラウザで確かめる（送信はすべて模擬。実データには書かない）
// strength.html を開き、コンソールで: await (await import('/tests/browser-dry.js')).run()
export async function run() {
  const ev = code => (0, eval)(code);
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const results = [];
  const check = (name, actual, expected) => results.push(JSON.stringify(actual) === JSON.stringify(expected) ? `ok ${name}` : `NG ${name}: ${JSON.stringify(actual)}`);
  const keep = ['strength_queue', 'strength_log_cache'].map(key => [key, localStorage.getItem(key)]);
  const realFetch = window.fetch, realAlert = window.showAlert, realConfirm = window.showConfirm;
  let store = [], dialogs = [], answer = true;
  window.fetch = async (url, options) => {
    if (options && options.method === 'POST') { const body = JSON.parse(options.body); store.push(...body.entries); return { json: async () => ({ status: 'success', saved: body.entries.map(entry => entry.entry_id) }) }; }
    if (String(url).includes('get_strength_log')) return { json: async () => ({ status: 'success', data: store.slice() }) };
    return realFetch(url, options);
  };
  window.showAlert = async message => { dialogs.push(message); };
  window.showConfirm = async message => { dialogs.push(message); return answer; };
  const enter = async text => { [...text].forEach(key => ev('pressKey')(key)); await ev('commitValue')(); await wait(8); };
  const count = stage => store.filter(entry => entry.stage === stage).length;
  try {
    keep.forEach(([key]) => localStorage.removeItem(key));
    await ev('loadLog')();
    ev("openCondition('OD-CLT-09')");
    const ids = ev("pieces.filter(p => p.condition === 'OD-CLT-09' && p.test === '含水率').map(p => p.id)");
    for (const panel of ev("panelsOf('OD-CLT-09')")) await ev('record')([ev('makeEntry')(panel, 'shopbot', '', '1')]);
    check('寸法の対象に含水率がない', ev("targetsFor('size').some(p => p.test === '含水率')"), false);
    check('乾燥前の重量がなければ量れない', ev("targetsFor('dry').length"), 0);
    // 5体以上の仲間がいても、75角と残材の大きさの違いでは警告しない
    const others = ev("pieces.filter(p => p.test === '含水率' && p.condition !== 'OD-CLT-09')");
    await ev('record')(others.map(p => ev('makeEntry')(p.id, 'weight', '', p.label === 'MC' ? '210' : '400')));
    await ev("startEntry('weight', false)");
    ev(`moveTo(session.order.findIndex(p => p.id === '${ids[0]}'), 0)`);
    dialogs = []; await enter(ids[0].endsWith('MC0') ? '395' : '212');
    check('乾燥前：大きさの違う試験片と比べて警告しない', dialogs, []);
    ev('closeEntry()');
    for (const id of ids.slice(1)) await ev('record')([ev('makeEntry')(id, 'weight', '', id.endsWith('MC0') ? '400' : '210')]);
    check('乾燥前を測ったものが対象になる', ev("targetsFor('dry').map(p => p.id)"), ids);

    const before = ids.map(id => Number(ev(`weightOf(pieces.find(p => p.id === '${id}'))`)));
    ev("openStage = 'dry'; render()");
    check('量る前は「全乾にする」を出さない', [...document.querySelectorAll('#stage-list button')].some(button => button.textContent.startsWith('全乾にする')), false);
    await ev("startEntry('dry', true)");
    answer = false; dialogs = []; await enter(String(before[0] + 1));
    check('乾燥前以上の値は確認し、断れば記録しない', [dialogs.length, dialogs[0].includes('以上です'), count('dry')], [1, true, 0]);
    ev("typed = ''"); answer = true;
    for (const weight of before) await enter((weight * 0.92).toFixed(1));
    check('全部量ると終わり、済にはならない', [ev('session'), count('dry'), ev("progressOf('OD-CLT-09').dry.done")], [null, ids.length, 0]);
    await ev("startEntry('dry', true)");
    check('2回目は空から入れる（前の値が残らない）', document.getElementById('entry-value').textContent, '–');
    for (const weight of before) await enter((weight * 0.9).toFixed(1));
    check('2回目も追記される', count('dry'), ids.length * 2);
    ev("openStage = 'dry'; render()");
    const text = document.getElementById('stage-list').innerText;
    check('前回との差と含水率が出る', [text.includes('-2.'), text.includes('今の含水率')], [true, true]);

    const first = ev(`pieces.find(p => p.id === '${ids[0]}')`);
    const finish = () => ev('finishDry')(first, before[0], ev('Core.dryHistory')(ev('fullLog()'), ids[0]), ev('Core.dryVerdict')(ev(`latest.get(Core.keyOf('${ids[0]}', 'weight')).recorded_at`), ev('Core.dryHistory')(ev('fullLog()'), ids[0])));
    answer = false; dialogs = []; await finish();
    check('目安を満たしていなければ知らせ、断れば記録しない', [dialogs[0].includes('目安を満たしていません'), dialogs[0].includes('3日後'), count('drydone')], [true, true, 0]);
    answer = true; await finish(); await wait(50);
    const done = store.find(entry => entry.stage === 'drydone'), last = store.filter(entry => entry.stage === 'dry' && entry.target_id === ids[0]).at(-1);
    check('最後に量った重量と、その日時が残る', [done.value, done.note], [last.value, last.recorded_at]);
    check('全乾にしたものは、次に量る対象から外れる', [ev("targetsFor('dry').length"), ev("progressOf('OD-CLT-09').dry.done")], [ids.length - 1, 1]);
    await ev("startEntry('weight', true)");
    ev(`moveTo(session.order.findIndex(p => p.id === '${ids[0]}'), 0)`);
    answer = false; dialogs = []; const weights = count('weight'); await enter(String(last.value));
    check('乾燥後の値を「重量」に入れようとすると止める', [dialogs[0].includes('乾燥前の重量'), count('weight') - weights], [true, 0]);
    ev('closeEntry()'); answer = true;
    await wait(8); await ev('cancelDry')(first);
    check('全乾を取り消すと残りに戻り、量った重量は残る', [ev("progressOf('OD-CLT-09').dry.done"), ev('Core.dryHistory')(ev('fullLog()'), ids[0]).length], [0, 2]);
  } catch (error) {
    results.push('NG 例外: ' + error.stack);
  } finally {
    window.fetch = realFetch; window.showAlert = realAlert; window.showConfirm = realConfirm;
    keep.forEach(([key, value]) => value === null ? localStorage.removeItem(key) : localStorage.setItem(key, value));
  }
  return { ok: results.filter(line => line.startsWith('ok')).length, ng: results.filter(line => !line.startsWith('ok')) };
}
