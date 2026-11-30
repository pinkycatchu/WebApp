// 強度試験の工程記録の計算（画面に触れない。tests/strength-core.test.js で確かめる）
// 記録は追記だけで、「今の状態」は記録の全体から毎回計算する
(function(root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.StrengthCore = factory();
})(typeof self !== 'undefined' ? self : this, function() {
  const SIZE_ITEMS = {
    "支圧": ["width", "thickness", "length"],
    "縦圧縮": ["width", "thickness", "length"],
    "ブロックせん断": ["width", "length"],  // せん断面の幅と長さ
    "含水率": [],
  };
  const DETAIL_OF_TEST = { "支圧": "tab", "縦圧縮": "compression", "ブロックせん断": "shear", "含水率": "moisture" };
  const LIMIT = { weight: 0.20, size: 0.05 };
  const MIN_PEERS = 5;
  // 比べる相手が少ないうちは、桁の打ち間違いだけを拾う
  const ROUGH_RANGE = { weight: [5, 2000], size: [5, 400] };

  const keyOf = (target, stage, item = "") => `${target}|${stage}|${item}`;
  const sizeItems = test => SIZE_ITEMS[test] || [];
  const needsWeight = test => test !== "ブロックせん断";

  function detailItems(pieces) {
    return ["支圧", "縦圧縮", "ブロックせん断", "含水率"]
      .filter(test => pieces.some(piece => piece.test === test)).map(test => DETAIL_OF_TEST[test]);
  }

  function latestEntries(log) {
    const latest = new Map();
    log.forEach(entry => {
      const key = keyOf(entry.target_id, entry.stage, entry.item);
      const current = latest.get(key);
      if (!current || Date.parse(entry.recorded_at) >= Date.parse(current.recorded_at)) latest.set(key, entry);
    });
    // 空の値は取り消し
    [...latest].forEach(([key, entry]) => { if (String(entry.value) === "") latest.delete(key); });
    return latest;
  }

  function needsRecovery(condition) { return !condition.startsWith("NE-"); }

  const CRACK_FACES = 5;

  // 割れ写真のファイル名（試験体ID_crack_面_段階_日時）から、なぞった後の面の数をパネルごとに数える
  function crackFaceCounts(names) {
    const faces = {};
    names.forEach(name => {
      const match = String(name).match(/^(.+)_crack_([^_]+)_after_/);
      if (match) (faces[match[1]] = faces[match[1]] || new Set()).add(match[2]);
    });
    return Object.fromEntries(Object.entries(faces).map(([panel, set]) => [panel, set.size]));
  }

  // 加工前の重量（調湿後）。CCは調湿せずに撮るので、撮影を始めた日以降の重量でもよい
  function hasWeightBeforeCutting(panel, measurements, photoNames, isConditioned) {
    const firstPhoto = photoNames.filter(name => name.startsWith(`${panel}_crack_`))
      .map(name => (name.match(/_(\d{8})_\d{6}\./) || [])[1]).filter(Boolean).sort()[0];
    return measurements.some(row => row.specimen_id === panel && (isConditioned(row) ||
      (panel.startsWith("CC-") && Boolean(firstPhoto) && String(row["測定日時"]).slice(0, 10).replace(/\//g, "") >= firstPhoto)));
  }

  // crackFaces は crackFaceCounts の結果。写真の一覧を読めていない間は null（未撮影と決めつけない）
  function conditionProgress(condition, allPieces, latest, specimens, crackFaces = null) {
    const pieces = allPieces.filter(piece => piece.condition === condition);
    const panels = [...new Set(pieces.map(piece => piece.panel))];
    const piecesOf = panel => pieces.filter(piece => piece.panel === panel);
    const count = (list, isDone) => ({ done: list.filter(isDone).length, total: list.length });
    const statusOf = panel => (specimens.find(item => item.specimen_id === panel) || {}).status;

    const details = panels.flatMap(panel => detailItems(piecesOf(panel)).map(item => keyOf(panel, "detail", item)));
    const progress = {
      recovery: count(needsRecovery(condition) ? panels : [],
        panel => statusOf(panel) === "暴露終了" || latest.has(keyOf(panel, "shopbot"))),
      // 加工したパネルはもう撮れないので、写真がなくても求めない
      crack: { ...count(needsRecovery(condition) ? panels : [],
        panel => latest.has(keyOf(panel, "shopbot")) || Boolean(crackFaces && crackFaces[panel] >= CRACK_FACES)),
        unknown: crackFaces === null },
      shopbot: count(panels, panel => latest.has(keyOf(panel, "shopbot"))),
      detail: count(details, key => latest.has(key)),
      weight: count(pieces.filter(piece => needsWeight(piece.test)), piece => latest.has(keyOf(piece.id, "weight"))),
      size: count(pieces.filter(piece => sizeItems(piece.test).length),
        piece => sizeItems(piece.test).every(item => latest.has(keyOf(piece.id, "size", item)))),
    };
    progress.next = ["recovery", "crack", "shopbot", "detail", "weight", "size"]
      .find(stage => !progress[stage].unknown && progress[stage].done < progress[stage].total) || null;
    return progress;
  }

  function median(values) {
    const sorted = [...values].sort((a, b) => a - b);
    const middle = sorted.length >> 1;
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  }

  function checkValue(text, kind, peers) {
    const value = Number(text);
    if (!/^\d+(\.\d+)?$|^\d*\.\d+$/.test(String(text)) || !(value > 0)) {
      return { level: "invalid", message: "数値を入力してください。" };
    }
    if (peers.length < MIN_PEERS) {
      const [low, high] = ROUGH_RANGE[kind];
      return value >= low && value <= high ? { level: "ok", message: "" }
        : { level: "confirm", message: `${text} は桁が違うかもしれません。` };
    }
    const center = median(peers);
    const ratio = value / center - 1;
    // 小数の誤差で、しきい値ちょうどの値を外れ扱いにしない
    if (Math.abs(ratio) <= LIMIT[kind] + 1e-9) return { level: "ok", message: "" };
    return { level: "confirm", message: `同じ種類の試験片の中央値 ${Number(center.toFixed(2))} から ${ratio > 0 ? "+" : ""}${(ratio * 100).toFixed(0)}% 離れています。` };
  }

  function isStrengthLog(json) {
    return Boolean(json) && json.status === "success" && Array.isArray(json.data) &&
      json.data.every(row => row && row.entry_id !== undefined && row.target_id !== undefined);
  }

  function mergeLog(serverLog, queue) {
    const known = new Set(serverLog.map(entry => entry.entry_id));
    return [...serverLog, ...queue.filter(entry => !known.has(entry.entry_id))];
  }

  return { keyOf, sizeItems, needsWeight, detailItems, latestEntries, needsRecovery, CRACK_FACES, crackFaceCounts, hasWeightBeforeCutting, conditionProgress, checkValue, isStrengthLog, mergeLog };
});
