// 試験の予定（data/schedule.json、scripts/make_schedule.py で作る）から、今日の予定と済の数を出す（2026-12-17）。
// 済の決め方は「作業」と同じ strength-core.js を使う。テストは tests/schedule-core.test.js
(function(root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./strength-core.js'));
  else root.ScheduleCore = factory(root.StrengthCore);
})(typeof self !== 'undefined' ? self : this, function(Strength) {
  const ymd = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

  // 今日の予定（なければ null）と、今日より後の最初の予定
  function pick(schedule, now) {
    const today = ymd(now);
    const days = (schedule && schedule.days) || [];
    return { today: days.find(day => day.date === today) || null, next: days.find(day => day.date > today) || null };
  }

  const has = (latest, target, stage, item = "") => latest.has(Strength.keyOf(target, stage, item));
  const DONE = {
    // 重量（ブロックせん断は階段1個で量る）と寸法がそろう。含水率は寸法を測らない
    measure: (piece, latest) => Strength.isMeasured({ ...piece, id: Strength.weightTarget(piece) }, "weight", latest) && Strength.isMeasured(piece, "size", latest),
    gauge: (piece, latest) => Strength.gaugeRecorded(piece, latest),
    test: (piece, latest) => Strength.isTested(piece, latest),
    paint: (piece, latest) => has(latest, Strength.weightTarget(piece), "paint", "date"),
  };
  // 再加工したかは記録がないので、その後の測定で見る
  DONE.rework = DONE.measure;
  // 加工（12/24のNEの縦圧縮など）：そのパネルの「詳細な加工」の記録で見る（φ12で試し直す片は半孔あけ）
  DONE.process = (piece, latest) => has(latest, piece.panel, "detail", Strength.detailItemOf(piece));
  // 試験後の乾燥（2026-12-23）：炉に入れるときに1回量ったら開始、「全乾にする」で確認済み
  DONE.drystart = (piece, latest) => has(latest, piece.id, "dry") || has(latest, piece.id, "drydone");
  DONE.drycheck = (piece, latest) => has(latest, piece.id, "drydone");

  // 工程1つの済。一覧にない試験片（書き出しの前など）は済にせず unknown に入れる
  function progress(task, pieces, latest) {
    const byId = new Map(pieces.map(piece => [piece.id, piece]));
    const isDone = DONE[task.kind] || (() => false);
    const done = [], unknown = [];
    task.ids.forEach(id => {
      // 乾燥のブロックせん断は階段1個（試験片の一覧にないID）で数える
      const piece = byId.get(id) || (task.count !== undefined ? { id } : null);
      if (!piece) unknown.push(id);
      else if (isDone(piece, latest)) done.push(id);
    });
    // 数で決める工程（乾燥）：ids は候補で、どの片かは決めない。前の回（before）より後の count 体ぶんを、この回の済とする
    if (task.count !== undefined) {
      const before = task.before || 0;
      return { total: task.count, done: done.slice(before, before + task.count), unknown, counted: true };
    }
    return { total: task.ids.length, done, unknown };
  }

  // 前の日の残り：今日より前の予定で、済んでいない試験片（日付・工程ごと）。組み直す前でも遅れが目に入るように
  function overdue(schedule, now, pieces, latest) {
    const today = ymd(now);
    return ((schedule && schedule.days) || []).filter(day => day.date < today).flatMap(day => day.tasks.map(task => {
      const result = progress(task, pieces, latest);
      if (result.counted) return { date: day.date, kind: task.kind, title: task.title, ids: [], short: result.total - result.done.length };
      const done = new Set(result.done);
      return { date: day.date, kind: task.kind, title: task.title, ids: task.ids.filter(id => !done.has(id)), short: 0 };
    })).filter(item => item.ids.length || item.short > 0);
  }

  // パネルごとにまとめる（並びは予定のまま）
  function byPanel(ids) {
    const groups = [];
    ids.forEach(id => {
      const panel = id.split("-").slice(0, 4).join("-");
      const group = groups.find(item => item.panel === panel);
      if (group) group.ids.push(id); else groups.push({ panel, ids: [id] });
    });
    return groups;
  }

  return { pick, progress, overdue, byPanel, ymd };
});
