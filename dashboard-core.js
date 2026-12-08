// ダッシュボードの「やること」と絞り込みの計算（画面に触れない。tests/dashboard-core.test.js で確かめる）
(function(root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./strength-core.js'));
  else root.DashboardCore = factory(root.StrengthCore);
})(typeof self !== 'undefined' ? self : this, function(Strength) {
  const ACTIVE = "暴露期間中";
  const FINISHED = "暴露終了";
  const SOON_DAYS = 14;

  // 「2026/11/30」だけを日付とみなす（「-」や「未定」は null）
  function parseDay(text) {
    const parts = String(text || "").match(/^(\d{4})[\/-](\d{1,2})[\/-](\d{1,2})/);
    return parts ? new Date(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3])) : null;
  }

  function daysUntil(text, today) {
    const day = parseDay(text);
    return day ? Math.round((day - new Date(today.getFullYear(), today.getMonth(), today.getDate())) / 86400000) : null;
  }

  // 日付ごとにまとめる。今日以前は1つにして、古い順に並べる
  function dueTodos(kind, items, today, dateOf, isReached = () => false) {
    const now = [], soon = new Map();
    items.forEach(item => {
      const days = daysUntil(dateOf(item), today);
      if (isReached(item) || (days !== null && days <= 0)) now.push({ id: item.specimen_id, days: days === null ? 0 : Math.min(days, 0) });
      else if (days !== null && days <= SOON_DAYS) soon.set(dateOf(item), [...(soon.get(dateOf(item)) || []), item.specimen_id]);
    });
    now.sort((a, b) => a.days - b.days);
    const todos = [];
    if (now.length) todos.push({ kind, when: "now", date: "", ids: now.map(item => item.id), count: now.length, overdueDays: 0 - now[0].days });
    [...soon].sort((a, b) => daysUntil(a[0], today) - daysUntil(b[0], today))
      .forEach(([date, ids]) => todos.push({ kind, when: "soon", date, ids, count: ids.length, overdueDays: 0 }));
    return todos;
  }

  // measurements・photoNames・log・koguchiNames は、読めていない間は null。読めていない記録からは何も言わない
  function buildTodos({ specimens, measurements, photoNames, log, pieces, koguchiNames, queued, today, isConditioned }) {
    const todos = [];
    const now = (kind, ids, extra = {}) => { if (ids.length) todos.push({ kind, when: "now", date: "", ids, count: ids.length, overdueDays: 0, ...extra }); };
    if (queued) todos.push({ kind: "queue", when: "now", date: "", ids: [], count: queued, overdueDays: 0 });

    const active = specimens.filter(item => item.status === ACTIVE);
    const tracked = new Set(pieces.map(piece => piece.panel));
    [true, false].forEach(inWork => todos.push(...dueTodos("collect", active.filter(item => tracked.has(item.specimen_id) === inWork), today,
      item => item.expected_end, item => Strength.isDue(item, today)).map(todo => ({ ...todo, inWork }))));
    todos.push(...dueTodos("measure", active, today, item => item.next_measurements));

    if (log !== null) {
      const latest = Strength.latestEntries(log);
      const shot = koguchiNames === null ? null : Strength.koguchiShot(koguchiNames);
      const recorded = panel => latest.has(Strength.keyOf(panel, "shopbot"));
      // 試験片を測った記録があれば、ShopBotの記録がなくても加工済み
      const panelOf = new Map(pieces.map(piece => [piece.id, piece.panel]));
      const measured = new Set([...latest.values()].filter(entry => ["weight", "size"].includes(entry.stage)).map(entry => panelOf.get(entry.target_id)));
      const isCut = panel => recorded(panel) || measured.has(panel);
      const finished = specimens.filter(item => item.status === FINISHED).map(item => item.specimen_id).filter(id => !isCut(id));

      if (photoNames !== null) {
        const faces = Strength.crackFaceCounts(photoNames);
        now("crack", finished.filter(id => (faces[id] || 0) < Strength.crackFacesNeeded(id)));
      }
      if (measurements !== null) {
        now("cutweight", finished.filter(id => !(photoNames === null && id.startsWith("CC-")) &&
          !Strength.hasWeightBeforeCutting(id, measurements, photoNames || [], isConditioned)));
      }
      now("register", [...new Set(pieces.map(piece => piece.panel))].filter(panel => measured.has(panel) && !recorded(panel)));

      [...new Set(pieces.map(piece => piece.condition))].forEach(condition => {
        const cutPieces = pieces.filter(piece => piece.condition === condition && recorded(piece.panel));
        if (!cutPieces.length) return;
        const progress = Strength.conditionProgress(condition, cutPieces, latest, specimens, null, shot, today);
        const ids = [...new Set(cutPieces.map(piece => piece.panel))];
        ["detail", "koguchi", "weight", "size", "paint", "gauge", "dry", "test"].forEach(stage => {
          // 全乾は、乾燥前の重量を測った（炉に入れられる）ものだけを数える
          const left = stage === "dry" ? progress.dry.ready : progress[stage].unknown ? 0 : progress[stage].total - progress[stage].done;
          if (left) now(`piece-${stage}`, ids, { condition, count: left });
        });
      });
    }

    return todos;
  }

  // ---------- 絞り込み ----------
  const FACETS = {
    condition: item => String(item.specimen_id || "").split("-")[0],
    material: item => item.material || "",
    status: item => item.status || "",
    location: item => item.current_location || "",
  };

  const emptyFilter = () => ({ condition: new Set(), material: new Set(), status: new Set(), location: new Set(), text: "", daysMin: null, daysMax: null, ids: null });

  function matches(item, filter, exceptFacet = "") {
    const days = Number(item.effective_days) || 0;
    return Object.keys(FACETS).every(name => name === exceptFacet || !filter[name].size || filter[name].has(FACETS[name](item))) &&
      String(item.specimen_id || "").toLowerCase().includes(filter.text.toLowerCase()) &&
      (filter.daysMin === null || days >= filter.daysMin) && (filter.daysMax === null || days <= filter.daysMax) &&
      (!filter.ids || filter.ids.has(item.specimen_id));
  }

  const filterSpecimens = (items, filter) => items.filter(item => matches(item, filter));

  // その項目自身の絞り込みは外して数える（選んだ後も、ほかの選択肢に何件あるかが見えるように）
  function facetCounts(items, filter) {
    return Object.fromEntries(Object.keys(FACETS).map(name => {
      const counts = {};
      items.filter(item => matches(item, filter, name)).forEach(item => {
        const value = FACETS[name](item);
        if (value) counts[value] = (counts[value] || 0) + 1;
      });
      return [name, counts];
    }));
  }

  return { buildTodos, emptyFilter, filterSpecimens, facetCounts, daysUntil, FACETS, ACTIVE, FINISHED };
});
