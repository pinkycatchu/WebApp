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

  // ===== 予定をアプリで動かす（2026-12-25 矢野さん。docs/superpowers/specs/2026-12-25-reschedule-design.md） =====
  // 記録は stage "move"・item 元の日（schedule.json の日付）・value 先の日。元の日をキーにするので、何度動かしても新しい記録が正
  const MOVE = "move";
  const movable = task => task.count === undefined;  // 乾燥は数で決めるので動かさない

  function applyMoves(schedule, latest) {
    const days = ((schedule && schedule.days) || []).map(day => ({ ...day, tasks: day.tasks.map(task => ({ ...task, ids: [...task.ids] })) }));
    if (!latest) return { ...schedule, days };
    const moves = [];
    days.forEach(day => day.tasks.filter(movable).forEach(task => task.ids.forEach(id => {
      const entry = latest.get(Strength.keyOf(id, MOVE, day.date));
      if (entry && entry.value !== day.date) moves.push({ id, from: day.date, to: String(entry.value), task });
    })));
    moves.forEach(({ id, from, to, task }) => {
      task.ids = task.ids.filter(other => other !== id);
      let day = days.find(other => other.date === to);
      if (!day) { day = { date: to, note: "", tasks: [] }; days.push(day); }
      let target = day.tasks.find(other => movable(other) && other.kind === task.kind && other.title === task.title);
      if (!target) { target = { kind: task.kind, title: task.title, ids: [] }; day.tasks.push(target); }
      if (!target.ids.includes(id)) target.ids.push(id);
      target.moved = { ...(target.moved || {}), [id]: from };
    });
    days.forEach(day => { day.tasks = day.tasks.filter(task => task.ids.length || !movable(task)); });
    days.sort((a, b) => a.date.localeCompare(b.date));
    return { ...schedule, days };
  }

  // 重ねた後の予定で fromDate にある ids を toDate へ動かす記録（entry_id などは送る側で付ける）
  function moveEntries(schedule, ids, fromDate, toDate) {
    const day = ((schedule && schedule.days) || []).find(other => other.date === fromDate);
    const originOf = id => {
      const task = day && day.tasks.find(other => other.moved && other.moved[id]);
      return task ? task.moved[id] : fromDate;
    };
    return ids.map(id => {
      const origin = originOf(id);
      return { target_id: id, stage: MOVE, item: origin, value: origin === toDate ? "" : toDate };
    });
  }

  // 動かした後に、白塗りが試験の2日前より後になる試験片（計画書の決まり）。止めずに確認を出すため
  function moveWarnings(schedule, ids, fromDate, toDate, pieces, latest) {
    const byId = new Map((pieces || []).map(piece => [piece.id, piece]));
    const days = (schedule && schedule.days) || [];
    const dateOf = (id, kind) => {
      const day = days.find(other => other.tasks.some(task => task.kind === kind && task.ids.includes(id)));
      return day && (day.date === fromDate ? toDate : day.date);
    };
    return ids.flatMap(id => {
      const piece = byId.get(id);
      const recorded = piece && latest && latest.get(Strength.keyOf(Strength.weightTarget(piece), "paint", "date"));
      const paint = recorded ? String(recorded.value) : dateOf(id, "paint");
      const test = dateOf(id, "test");
      return paint && test && Strength.paintTooLate(paint, test) ? [`${id}：白塗り ${paint.slice(5)} が試験 ${test.slice(5)} の2日前より後`] : [];
    });
  }

  return { pick, progress, overdue, byPanel, ymd, applyMoves, moveEntries, moveWarnings };
});
