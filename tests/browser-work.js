// 「作業」の流れをブラウザで確かめる（カメラと送信はすべて模擬。実データには書かない。読み取りは本物）
// ローカルサーバーの空のページで: await (await import('/tests/browser-work.js')).start() → 1分ほど後に window.workResult
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const until = async (check, limit = 20000) => { for (let t = 0; t < limit; t += 100) { try { if (check()) return true; } catch (e) {} await wait(100); } return false; };

export function start() { run().then(result => { window.workResult = result; }); return 'started'; }

async function run() {
  const results = [];
  const check = (name, actual, expected) => results.push(JSON.stringify(actual) === JSON.stringify(expected) ? `ok ${name}` : `NG ${name}: ${JSON.stringify(actual)}`);
  const keepLocal = ['pending_submissions', 'strength_queue'].map(key => [key, localStorage.getItem(key)]);
  const keepSession = ['work_task', 'work_shots', 'work_photo_cache'].map(key => [key, sessionStorage.getItem(key)]);
  keepLocal.forEach(([key]) => localStorage.removeItem(key));
  keepSession.forEach(([key]) => sessionStorage.removeItem(key));
  const posts = [];
  const server = { mode: 'ok' };
  let frame = null;
  const load = async url => {
    if (frame) frame.remove();
    frame = document.createElement('iframe');
    frame.style.cssText = 'position:fixed;top:0;left:0;width:412px;height:800px;border:0;background:#fff;z-index:99';
    frame.src = '/' + url;
    document.body.appendChild(frame);
    await new Promise(resolve => { frame.onload = resolve; });
    mock();
  };
  const mock = () => {
    const win = frame.contentWindow;
    const real = win.fetch.bind(win);
    win.dialogs = []; win.answer = true;
    win.showAlert = async message => { win.dialogs.push(message); };
    win.showConfirm = async message => { win.dialogs.push(message); return typeof win.answer === 'function' ? win.answer(message) : win.answer; };
    win.fetch = async (url, options) => {
      if (!options || options.method !== 'POST') return real(url, options);
      const body = JSON.parse(options.body); delete body.password; delete body.base64Data;
      if (server.mode === 'net') throw new Error('net');
      posts.push(body);
      if (server.mode === 'reject') return { json: async () => ({ status: 'error', message: '模擬エラー' }) };
      return { json: async () => ({ status: 'success', saved: (body.entries || []).map(entry => entry.entry_id) }) };
    };
    win.navigator.mediaDevices.getUserMedia = async () => {
      const canvas = document.createElement('canvas'); canvas.width = 1200; canvas.height = 1600;
      const context = canvas.getContext('2d'); let k = 0;
      win.setInterval(() => { context.fillStyle = k++ % 2 ? '#964' : '#965'; context.fillRect(0, 0, 1200, 1600); }, 60);
      return canvas.captureStream(15);
    };
    delete win.ImageCapture;
  };
  const ev = code => frame.contentWindow.eval(code);
  const visible = id => !frame.contentDocument.getElementById(id).classList.contains('hidden');
  const shoot = async () => {
    if (!await until(() => visible('camera-overlay') && ev('liveStream'), 8000)) return 'no camera';
    await wait(300);
    const title = frame.contentDocument.getElementById('camera-title').textContent;
    ev('takeLivePhoto()');
    if (!await until(() => visible('review-overlay'), 8000)) return 'no review';
    return title;
  };
  const save = () => ev('saveReviewedPhoto()');
  const at = page => frame.contentWindow.location.pathname.endsWith(page);
  try {
    // ---------- 作業ページ ----------
    await load('strength.html?conditions=OD-CLT-09&stage=recovery');
    check('条件と工程を指定して開く', await until(() => ev("currentCondition === 'OD-CLT-09' && openStage === 'recovery'")), true);
    await until(() => ev('crackFaces !== null && koguchiNames !== null && measurements !== null'));
    ev("specimens.forEach(s => { if (s.specimen_id === 'OD-CLT-09-03') Object.assign(s, { status: '暴露期間中', expected_end: '2099/01/01', effective_days: 1 }) })");
    ev("serverLog = []; saveQueue([]); refreshLatest(); collecting.add('OD-CLT-09-03'); render()");
    ev('answer = false'); await ev('submitCollect()');
    check('回収：期限前は知らせ、断れば送らない', [ev("dialogs.at(-1).includes('予定日より前')"), posts.length], [true, 0]);
    ev('answer = true'); server.mode = 'reject'; await ev('submitCollect()');
    check('回収：断られたら済にせず選択に残す', [ev("collecting.has('OD-CLT-09-03')"), ev("progressOf('OD-CLT-09').recovery.done")], [true, 2]);
    server.mode = 'net'; await ev('submitCollect()');
    check('回収：通信エラーは送信待ちで、済と数えない', [ev("isPendingMove('OD-CLT-09-03')"), ev("progressOf('OD-CLT-09').recovery.done"), ev('collecting.size')], [true, 2, 0]);
    posts.length = 0; server.mode = 'ok'; await ev('flushPendingSubmissions()');
    const move = posts.find(post => post.action === 'episode');
    check('回収：つながったら送り、済になる', [move.specimen_id, move.new_location, move.condition, move.count_exposure, move.note.startsWith('【移動 '), ev("progressOf('OD-CLT-09').recovery.done"), ev('getPending().length')],
      ['OD-CLT-09-03', '回収', '暴露終了', '含めない', true, 3, 0]);

    posts.length = 0; ev("measurements = measurements.filter(row => row.specimen_id !== 'OD-CLT-09-01' || !isConditionedMeasurement(row)); render()");
    await ev("startCutWeight('OD-CLT-09-01')");
    check('加工前の重量：入力画面にパネル名', frame.contentDocument.getElementById('entry-label').textContent, 'OD-CLT-09-01');
    ev("[...'5'].forEach(pressKey)"); ev('answer = false'); await ev('commitValue()');
    check('加工前の重量：桁違いは確認し、断れば送らない', [posts.length, ev('session !== null')], [0, true]);
    ev('answer = true');
    ev("pressKey('⌫'); [...String(lastExposureWeight('OD-CLT-09-01'))].forEach(pressKey)"); await Promise.all([ev('commitValue()'), ev('commitValue()')]);
    check('加工前の重量：ODは調湿後として1回だけ送る', [posts.length, posts[0].action, posts[0].note, ev("hasWeightBeforeCutting('OD-CLT-09-01')"), ev('session')], [1, 'measurement', '【調湿後】', true, null]);
    posts.length = 0; await ev("startCutWeight('CC-CLT-06-01')"); ev("[...String(lastExposureWeight('CC-CLT-06-01'))].forEach(pressKey)"); await ev('commitValue()');
    check('加工前の重量：CCは調湿後の目印を付けない', posts[0].note, '');

    // ---------- 割れ撮影 ----------
    ev("openCondition('OD-CLT-09'); openCapture({ kind: 'crack', phase: 'after', id: 'OD-CLT-09-01', ids: ['OD-CLT-09-01', 'OD-CLT-09-02'] })");
    await until(() => at('crack.html')); await until(() => ev("typeof renderWork === 'function'") && frame.contentDocument.readyState === 'complete'); mock();
    await until(() => ev("currentTargetId() === 'OD-CLT-09-01'"));
    check('割れ：渡したパネルと段階で開く', [ev('currentTargetId()'), ev('currentPhase')], ['OD-CLT-09-01', 'after']);
    const hidden = selector => frame.contentWindow.getComputedStyle(frame.contentDocument.querySelector(selector)).display === 'none';
    check('割れ：選ぶ欄・メニューを隠す', ['#select-section', '#weight-section', '#mode-tabs', 'body > header', '#global-bottom-nav', '#sequence-area'].map(hidden), Array(6).fill(true));
    posts.length = 0; ev('startWork()');
    const titles = [];
    for (let i = 0; i < 5; i++) {
      titles.push(await shoot());
      if (i === 1) { server.mode = 'net'; await save(); await until(() => visible('review-overlay')); check('割れ：保存に失敗したら写真を残して進まない', [visible('review-overlay'), ev('sequence.index')], [true, 1]); server.mode = 'ok'; }
      if (i === 4) ev('answer = true');
      await save();
    }
    check('割れ：5面を正しい名前で保存', posts.map(post => post.filename.replace(/_\d{8}_\d{6}\.jpg$/, '')), ['top', 'sideA', 'sideB', 'sideC', 'sideD'].map(face => `OD-CLT-09-01_crack_${face}_after`));
    check('割れ：カメラの画面に対象が出ている', titles.every(title => title.startsWith('OD-CLT-09-01 ')), true);
    check('割れ：次のパネルは確認してから。カメラは勝手に開かない', [ev('currentTargetId()'), visible('camera-overlay'), at('crack.html')], ['OD-CLT-09-02', false, true]);
    ev('startWork()'); await shoot(); await save(); await until(() => ev('liveStream'));
    ev('cancelCamera()');
    check('割れ：途中でやめても作業に戻る', await until(() => at('strength.html')), true);
    await until(() => frame.contentDocument.readyState === 'complete' && ev("typeof renderCrack === 'function'")); mock();
    await until(() => ev("currentCondition === 'OD-CLT-09' && crackFaces !== null"));
    check('割れ：戻った直後から、撮った分を数える', [ev("openStage"), ev("crackFaces['OD-CLT-09-01']"), ev("crackFaces['OD-CLT-09-02']")], ['crack', 5, 1]);

    // ---------- 木口撮影 ----------
    await until(() => ev('logState') !== 'loading');
    ev("openCapture({ kind: 'koguchi', ids: ['OD-CLT-09-01-S1', 'OD-CLT-09-01-S2'] })");
    await until(() => at('crack.html')); await until(() => ev("typeof renderWork === 'function'") && frame.contentDocument.readyState === 'complete'); mock();
    await until(() => ev("currentTargetId() === 'OD-CLT-09-01-S1' && koguchiApiReady"));
    posts.length = 0; ev('startWork()');
    const first = await shoot(); await save();
    const second = await shoot();
    check('木口：保存すると次の試験片のカメラが開く', [first.split(' ')[0], second.split(' ')[0]], ['OD-CLT-09-01-S1', 'OD-CLT-09-01-S2']);
    await save();
    check('木口：正しい名前で保存', posts.map(post => post.filename.replace(/_\d{8}_\d{6}\.jpg$/, '')), ['OD-CLT-09-01-S1_koguchi_bearing', 'OD-CLT-09-01-S2_koguchi_bearing']);
    check('木口：全部撮ると作業に戻る', await until(() => at('strength.html')), true);

    // ---------- 壊れた呼び出し ----------
    sessionStorage.setItem('work_task', JSON.stringify({ kind: 'crack', phase: 'after', id: 'XX-99', ids: ['XX-99'], condition: 'OD-CLT-09' }));
    frame.src = '/crack.html?from=work&t=1'; await until(() => at('crack.html') && frame.contentDocument.readyState === 'complete' && ev("typeof renderWork === 'function'")); mock();
    check('一覧にない対象では撮らせず、作業に戻す', await until(() => at('strength.html')), true);
    sessionStorage.removeItem('work_task');
    await load('crack.html?from=work&t=2');
    await wait(500);
    const start = frame.contentDocument.getElementById('work-start');
    check('対象が渡されていなければ撮らせない', !start || start.disabled, true);

    // ---------- 今までの撮影ページ ----------
    await load('crack.html?id=CS-CLT-09-01&t=3');
    await until(() => ev("currentTargetId() === 'CS-CLT-09-01'"));
    check('今までの撮影ページは選ぶ欄もメニューも出る', ['#select-section', '#weight-section', '#mode-tabs', 'body > header', '#checklist-section'].map(hidden), Array(5).fill(false));
    check('今までの撮影ページに「作業に戻る」は出ない', hidden('#work-bar'), true);
    ev('startCapture(FACES[0], "live")'); await shoot(); posts.length = 0; await save();
    check('今までの撮影ページで1面だけ保存でき、勝手に進まない', [posts.length, at('crack.html'), visible('camera-overlay')], [1, true, false]);
  } catch (error) {
    results.push('NG 例外: ' + error.stack);
  } finally {
    if (frame) frame.remove();
    keepLocal.forEach(([key, value]) => value === null ? localStorage.removeItem(key) : localStorage.setItem(key, value));
    keepSession.forEach(([key, value]) => value === null ? sessionStorage.removeItem(key) : sessionStorage.setItem(key, value));
  }
  return { ok: results.filter(line => line.startsWith('ok')).length, ng: results.filter(line => !line.startsWith('ok')) };
}
