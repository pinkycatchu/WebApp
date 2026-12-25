// 予定をアプリで動かす（2026-12-25 矢野さん）。ホーム（index.html）とカレンダー（calendar.html）の共通部品。
// 試験片を選び、その日の工程をまとめて別の日へ動かす。記録は Strength_Log（stage "move"）に追記し、
// 重ね方は schedule-core.js の applyMoves。設計は docs/superpowers/specs/2026-12-25-reschedule-design.md
(function() {
  const QUEUE_KEY = 'strength_queue';  // strength.html と同じ送信待ち（GAS は同じ entry_id を二重に書かない）
  const escapeHtml = text => String(text).replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
  const labelOf = id => id.split("-").slice(4).join("-");
  const md = iso => { const [, month, date] = iso.split("-").map(Number); return `${month}/${date}`; };
  const addDays = (iso, days) => { const [year, month, date] = iso.split("-").map(Number); return ScheduleCore.ymd(new Date(year, month - 1, date + days)); };

  const getQueue = () => { try { return JSON.parse(localStorage.getItem(QUEUE_KEY)) || []; } catch (e) { return []; } };
  const saveQueue = queue => { try { localStorage.setItem(QUEUE_KEY, JSON.stringify(queue)); return true; } catch (e) { return false; } };
  function makeEntry(fields) {
    const id = window.crypto && crypto.randomUUID ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
    return { entry_id: id, recorded_at: new Date().toISOString(), note: "", ...fields };
  }

  // 送信待ちを送る。送れなくても端末に残り、次に開いたとき（または「作業」のページ）で送る
  // このページで送れた記録。読み込んだときの記録には入っていないので、表示に足す
  const sent = [];
  const recent = () => [...sent, ...getQueue()];
  let flushing = false;
  async function flush() {
    if (flushing || !getQueue().length) return;
    flushing = true;
    try {
      while (getQueue().length) {
        const batch = getQueue().slice(0, 50);
        const response = await fetch(window.GAS_API_URL_GLOBAL, {
          method: 'POST', headers: { 'Content-Type': 'text/plain' },
          body: JSON.stringify({ action: "strength_log", password: window.appPassword, entries: batch })
        });
        const result = await response.json();
        if (result.status !== "success" || !Array.isArray(result.saved) || !result.saved.length) break;
        const saved = new Set(result.saved);
        sent.push(...batch.filter(entry => saved.has(entry.entry_id)));
        if (!saveQueue(getQueue().filter(entry => !saved.has(entry.entry_id)))) break;
      }
    } catch (e) { /* 電波が悪いときは端末に残す */ }
    finally { flushing = false; }
  }

  // 動かした試験片に付ける「12/29から」
  const movedFrom = (task, id) => task.moved && task.moved[id] ? `<span class="text-[10px] text-[#3398e1] ml-0.5">${md(task.moved[id])}から</span>` : "";

  // ボタンの HTML。押したときの予定・記録は、ページが Reschedule.context に入れた関数から取る
  function buttonHtml(fromDate, ids, toDate, label) {
    return `<button type="button" class="text-[11px] rounded-full border border-[#3ba6f1] text-[#3398e1] bg-white px-2 py-0.5 hover:bg-[#c1e1f7]/40"
      data-from="${escapeHtml(fromDate)}" data-ids="${escapeHtml(ids.join(","))}" data-to="${escapeHtml(toDate || "")}"
      onclick="event.stopPropagation(); event.preventDefault(); Reschedule.fromButton(this)">${escapeHtml(label || (toDate ? "今日に持ってくる" : "別の日へ"))}</button>`;
  }
  function fromButton(button) {
    open({ fromDate: button.dataset.from, ids: button.dataset.ids.split(",").filter(Boolean), toDate: button.dataset.to || null });
  }

  // 選んだ試験片の、fromDate の工程をまとめて動かすダイアログ
  function open({ fromDate, ids, toDate }) {
    const context = window.Reschedule.context && window.Reschedule.context();
    if (!context || !context.schedule) return;
    const { schedule, pieces, latest, onSaved } = context;
    const day = schedule.days.find(other => other.date === fromDate);
    const kindsOf = id => day ? day.tasks.filter(task => task.count === undefined && task.ids.includes(id)).map(task => task.title) : [];
    const today = ScheduleCore.ymd(new Date());
    document.getElementById('reschedule-overlay')?.remove();
    const overlay = document.createElement('div');
    overlay.id = 'reschedule-overlay';
    overlay.className = 'fixed inset-0 bg-stone-900/60 backdrop-blur-sm flex items-end sm:items-center justify-center z-[70]';
    const groups = ScheduleCore.byPanel(ids);
    overlay.innerHTML = `
      <div class="bg-white w-full sm:max-w-md rounded-t-[10px] sm:rounded-[10px] shadow-[0_12px_45px_rgba(17,12,46,0.12)] p-5 max-h-[85vh] overflow-y-auto">
        <h3 class="font-display text-lg text-stone-950">${toDate ? "今日に持ってくる" : "別の日へ動かす"}</h3>
        <p class="text-xs text-stone-500 mb-3">${md(fromDate)} の予定から。選んだ試験片の、その日の工程（${escapeHtml([...new Set(ids.flatMap(kindsOf))].join("・"))}）をまとめて動かします。</p>
        ${groups.map(group => `<div class="py-2 border-t border-stone-100">
          <label class="flex items-center gap-2 text-sm font-semibold text-stone-800"><input type="checkbox" checked data-panel="${escapeHtml(group.panel)}" class="w-4 h-4 accent-[#3ba6f1]"> ${escapeHtml(group.panel)}</label>
          <div class="flex flex-wrap gap-x-3 gap-y-1 mt-1 pl-6">
            ${group.ids.map(id => `<label class="flex items-center gap-1 text-xs text-stone-700"><input type="checkbox" checked data-id="${escapeHtml(id)}" data-of="${escapeHtml(group.panel)}" class="w-4 h-4 accent-[#3ba6f1]">${escapeHtml(labelOf(id) || id)}</label>`).join("")}
          </div></div>`).join("")}
        ${toDate ? "" : `<div class="border-t border-stone-100 pt-3 mt-1">
          <p class="text-sm font-semibold text-stone-800 mb-2">動かす先の日</p>
          <div class="flex flex-wrap items-center gap-2">
            <button type="button" data-day="${today}" class="text-xs rounded-full border border-stone-300 px-3 py-1">今日</button>
            <button type="button" data-day="${addDays(today, 1)}" class="text-xs rounded-full border border-stone-300 px-3 py-1">明日</button>
            <input type="date" id="reschedule-date" class="rounded-[6px] border border-stone-300 px-2 py-1 text-sm" value="${addDays(fromDate < today ? today : fromDate, 1)}">
          </div></div>`}
        <p id="reschedule-error" class="text-xs text-red-600 mt-2 hidden"></p>
        <div class="flex justify-end gap-2 mt-4">
          <button type="button" data-action="cancel" class="rounded-full border border-stone-300 px-5 py-2 text-sm">やめる</button>
          <button type="button" data-action="save" class="rounded-full bg-[#3ba6f1] text-white px-5 py-2 text-sm font-semibold">動かす</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);
    const close = () => overlay.remove();
    const dateInput = overlay.querySelector('#reschedule-date');
    const error = message => { const line = overlay.querySelector('#reschedule-error'); line.textContent = message; line.classList.toggle('hidden', !message); };
    overlay.addEventListener('click', async event => {
      if (event.target === overlay || event.target.dataset.action === "cancel") return close();
      if (event.target.dataset.day) { dateInput.value = event.target.dataset.day; return; }
      if (event.target.dataset.action !== "save") return;
      const chosen = [...overlay.querySelectorAll('input[data-id]:checked')].map(input => input.dataset.id);
      const target = toDate || (dateInput && dateInput.value);
      if (!chosen.length) return error("試験片を選んでください。");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(target || "")) return error("動かす先の日を選んでください。");
      if (target === fromDate) return error("同じ日です。");
      const warnings = ScheduleCore.moveWarnings(schedule, chosen, fromDate, target, pieces, latest);
      if (warnings.length && !(await window.showConfirm(`白塗りが試験の2日前より後になります。\n${warnings.join("\n")}\nこのまま動かしますか？`))) return;
      const entries = ScheduleCore.moveEntries(schedule, chosen, fromDate, target).map(makeEntry);
      if (!saveQueue([...getQueue(), ...entries])) return error("端末に記録を残せませんでした（空き容量不足など）。");
      close();
      if (onSaved) onSaved();
      await flush();
      if (onSaved) onSaved();
    });
    // パネルのチェックで、その中の試験片をまとめて入れ切り
    overlay.addEventListener('change', event => {
      const panel = event.target.dataset.panel;
      if (panel) overlay.querySelectorAll(`input[data-of="${CSS.escape(panel)}"]`).forEach(input => { input.checked = event.target.checked; });
    });
  }

  window.Reschedule = { open, fromButton, buttonHtml, movedFrom, flush, getQueue, recent, context: null };
})();
