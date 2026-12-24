// カレンダー（calendar.html、2026-12-24）：1日の予定を、月のマスに出す短い行にまとめる。
// 試験の予定は data/schedule.json、重量測定・暴露終了は Specimens の列から。テストは tests/calendar-core.test.js
(function(root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CalendarCore = factory();
})(typeof self !== 'undefined' ? self : this, function() {
  // マスに出す順。測定と再加工の後の測定は、どちらも「測定」にまとめる
  const GROUPS = [
    { key: "process", icon: "🪚", label: "加工", kinds: ["process"] },
    { key: "measure", icon: "📏", label: "測定", kinds: ["measure", "rework"] },
    { key: "gauge", icon: "🏷️", label: "ゲージ", kinds: ["gauge"] },
    { key: "paint", icon: "🎨", label: "白塗り", kinds: ["paint"] },
    { key: "test", icon: "🧪", label: "試験", kinds: ["test"] },
    // 乾燥は「確認」と「開始」で数の意味が違うので分ける（足すと何の数か分からない）
    { key: "drycheck", icon: "🌡️", label: "全乾確認", kinds: ["drycheck"] },
    { key: "drystart", icon: "🔥", label: "乾燥開始", kinds: ["drystart"] },
  ];

  const taskSize = task => task.count !== undefined ? task.count : task.ids.length;

  // 1日の工程を種類ごとに1行へ。progressOf(task) が { done: [...], total } を返せば、済の数も足す（記録が読めないときは null）
  function summarizeDay(day, progressOf) {
    return GROUPS.map(group => {
      const tasks = day.tasks.filter(task => group.kinds.includes(task.kind));
      if (!tasks.length) return null;
      const total = tasks.reduce((sum, task) => sum + taskSize(task), 0);
      const progresses = progressOf ? tasks.map(progressOf) : null;
      const done = progresses && progresses.every(Boolean) ? progresses.reduce((sum, progress) => sum + progress.done.length, 0) : null;
      return { key: group.key, icon: group.icon, label: group.label, total, done, finished: done !== null && done >= total };
    }).filter(Boolean);
  }

  // "2026/12/24" や "2026-12-24" を "2026-12-24" に。日付でなければ null
  function toIsoDate(text) {
    const parts = String(text || "").match(/(\d{4})[\/-](\d{1,2})[\/-](\d{1,2})/);
    return parts ? `${parts[1]}-${parts[2].padStart(2, "0")}-${parts[3].padStart(2, "0")}` : null;
  }

  // 試験体ごとの重量測定日・暴露終了予定日を、日ごとの試験体IDの一覧にまとめる
  function specimenDays(specimens) {
    const days = new Map();
    const add = (date, kind, id) => {
      if (!date) return;
      if (!days.has(date)) days.set(date, { weigh: [], end: [] });
      days.get(date)[kind].push(id);
    };
    specimens.forEach(item => {
      add(toIsoDate(item.next_measurements), "weigh", item.specimen_id);
      add(toIsoDate(item.expected_end), "end", item.specimen_id);
    });
    return days;
  }

  // その日を含む週（月曜はじまり）の7日
  function weekOf(isoDate) {
    const [year, month, date] = isoDate.split("-").map(Number);
    const start = new Date(year, month - 1, date);
    start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
    return Array.from({ length: 7 }, (_, offset) => {
      const day = new Date(start.getFullYear(), start.getMonth(), start.getDate() + offset);
      return `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
    });
  }

  return { GROUPS, summarizeDay, specimenDays, toIsoDate, weekOf };
});
