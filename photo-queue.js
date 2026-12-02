// 撮った写真を端末に残し、裏で1枚ずつ送る（tests/photo-queue.test.js で確かめる）。
// 画面の部品は window.PhotoQueue を使う。createPhotoQueue は、保存先と送信を差し替えてテストするため
(function(root, factory) {
  const create = factory();
  if (typeof module === 'object' && module.exports) { module.exports = create; return; }

  const DATABASE = 'photo_queue', STORE = 'photos';
  let database = null;
  function open() {
    if (!database) database = new Promise((resolve, reject) => {
      const request = indexedDB.open(DATABASE, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'filename' });
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => { database = null; reject(request.error); };
    });
    return database;
  }
  // 途中で失敗したら、その操作は全部なかったことになる（5枚のうち3枚だけ残る、ということがない）
  async function transact(mode, work) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE, mode);
      const request = work(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(request && request.result);
      transaction.onerror = transaction.onabort = () => reject(transaction.error || new Error('保存できませんでした'));
    });
  }
  const store = {
    all: async () => (await transact('readonly', photos => photos.getAll())).sort((a, b) => a.created - b.created),
    addAll: records => transact('readwrite', photos => { records.forEach(record => photos.put(record)); }),
    put: record => transact('readwrite', photos => { photos.put(record); }),
    remove: filename => transact('readwrite', photos => { photos.delete(filename); }),
  };

  async function getJson(action) {
    const response = await fetch(`${window.GAS_API_URL_GLOBAL}?password=${encodeURIComponent(window.appPassword)}&action=${action}`);
    return response.json();
  }
  async function listNames(kind) {
    const json = await getJson({ koguchi: 'get_koguchi_photos', test: 'get_test_photos' }[kind] || 'get_crack_photos');
    // GAS が知らない action には試験体一覧（name のない行）を返す
    if (json.status !== 'success' || json.data.some(row => row.name === undefined)) throw new Error('写真の一覧を確かめられません');
    return json.data.map(photo => photo.name);
  }
  async function send(record) {
    const base64Data = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(record.blob);
    });
    const response = await fetch(window.GAS_API_URL_GLOBAL, {
      method: 'POST', headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify({ action: 'upload_photo', password: window.appPassword, filename: record.filename, base64Data, contentType: record.blob.type || 'image/jpeg' })
    });
    return response.json();
  }

  const queue = create.createPhotoQueue({ store, send, listNames, now: () => Date.now() });
  const listeners = [];
  let status = { names: [], error: '', sending: false };
  async function refresh(change = {}) {
    try { status = { ...status, ...change, names: await queue.names() }; } catch (e) { status = { ...status, ...change }; }
    listeners.forEach(listener => listener(status));
    return status;
  }

  let timer = null;
  async function flush({ force = false } = {}) {
    // 通し確認のときに、本物へ送ってしまわないための止め具
    if (!window.appPassword || (!force && sessionStorage.getItem('photo_queue_pause'))) return refresh();
    const work = async () => {
      await refresh({ sending: true });
      const result = await queue.flush(() => refresh());
      await refresh({ sending: false, error: result.error });
      clearTimeout(timer);
      if (status.names.length) timer = setTimeout(() => flush(), result.waiting ? 30000 : 60000);
    };
    // 別のタブが送っている間は、二重に送らない
    if (navigator.locks) await navigator.locks.request('photo_queue', { ifAvailable: true }, lock => lock ? work() : refresh());
    else await work();
    return status;
  }

  root.PhotoQueue = {
    async add(photos) {
      await queue.add(photos);
      // ブラウザが空き容量のために勝手に消さないように頼む（断られても動作は変わらない）
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
      await refresh();
      flush();
    },
    names: () => queue.names(),
    flush, refresh,
    onChange(listener) { listeners.push(listener); listener(status); },
  };
  window.addEventListener('online', () => flush());
  window.addEventListener('DOMContentLoaded', () => flush());
  window.addEventListener('pageshow', event => { if (event.persisted) flush(); });
})(typeof self !== 'undefined' ? self : this, function() {
  // 送った直後に応答が失われても、相手はまだ保存中のことがある。すぐ送り直すと二重になるので待つ
  const RETRY_AFTER_MS = 60000;
  // 試験の写真（_test_、2026-12-02）も木口と同じく、GASが振り分けに対応してから送る
  const kindOf = filename => filename.includes('_koguchi_') ? 'koguchi' : filename.includes('_test_') ? 'test' : 'crack';
  const needsCheck = kind => kind === 'koguchi' || kind === 'test';

  function createPhotoQueue({ store, send, listNames, now }) {
    let running = null;
    let order = 0;

    async function add(photos) {
      const created = now();
      await store.addAll(photos.map(photo => ({ filename: photo.filename, blob: photo.blob, created: created + (order++) / 1000, attemptedAt: 0 })));
    }

    async function names() { return (await store.all()).map(record => record.filename); }

    async function run(onProgress) {
      const result = { error: '', waiting: false };
      const tried = new Set();
      const lists = {};
      const listed = kind => lists[kind] || (lists[kind] = listNames(kind).then(list => new Set(list)));
      for (;;) {
        const record = (await store.all()).find(item => !tried.has(item.filename));
        if (!record) return result;
        tried.add(record.filename);
        const kind = kindOf(record.filename);
        if (record.attemptedAt && now() - record.attemptedAt < RETRY_AFTER_MS) { result.waiting = true; continue; }
        // 木口・試験はGASの対応を、一度送ろうとした写真は保存済みでないことを、確かめてから送る
        if (record.attemptedAt || needsCheck(kind)) {
          let known;
          try { known = await listed(kind); } catch (e) { result.error = '写真の一覧を確かめられません'; continue; }
          if (record.attemptedAt && known.has(record.filename)) {
            await store.remove(record.filename);
            if (onProgress) await onProgress();
            continue;
          }
        }
        try { await store.put({ ...record, attemptedAt: now() }); } catch (e) { result.error = '端末に記録できません'; return result; }
        let response;
        try { response = await send(record); } catch (e) { result.error = '通信できません'; return result; }
        if (response.status === 'success') {
          await store.remove(record.filename);
        } else {
          // はっきり断られたので保存されていない。次はすぐ送り直してよい
          try { await store.put({ ...record, attemptedAt: 0 }); } catch (e) { /* 印が残っても、一覧を確かめて送り直すだけ */ }
          if (response.status === 'auth_error') { result.error = 'ログインし直してください'; return result; }
          result.error = response.message || '保存できませんでした';
        }
        if (onProgress) await onProgress();
      }
    }

    function flush(onProgress) {
      if (!running) running = run(onProgress).finally(() => { running = null; });
      return running;
    }

    return { add, names, flush };
  }

  return { createPhotoQueue };
});
