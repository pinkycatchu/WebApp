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
  // φ16で試験した支圧の片の隣の面に、φ12の半孔をあけて試し直す片（ID は「元の試験片ID-D12」。2026-12-23 研究課_GLT強軸割裂）。
  // 元のパネルのタブ取りは済んでいるので、半孔をあけたことをパネルごとの「詳細な加工」の別の項目（hole12）で記録する。
  // 元の片（retested）は試験後に乾かさず、φ12の試験の後に試し直す片のほうで乾かす。木口は元の片の写真を使う
  const isRetest = piece => Boolean(piece.retest_of);
  const detailItemOf = piece => isRetest(piece) ? "hole12" : DETAIL_OF_TEST[piece.test];
  const LIMIT = { weight: 0.20, size: 0.05 };
  const MIN_PEERS = 5;
  // 比べる相手が少ないうちは、桁の打ち間違いだけを拾う
  const ROUGH_RANGE = { weight: [5, 2000], size: [5, 400] };

  const keyOf = (target, stage, item = "") => `${target}|${stage}|${item}`;
  const sizeItems = test => SIZE_ITEMS[test] || [];
  // 重量はすべての試験片で測る（ブロックせん断も。2026-12-02 矢野さん）
  const needsWeight = test => test in SIZE_ITEMS;
  // 重量・寸法は試験ごとに分けて入力・確認する（2026-12-02 矢野さん）。並びは矢野さんの挙げた順
  const TESTS = ["支圧", "ブロックせん断", "縦圧縮", "含水率"];
  // 試験（2026-12-02 矢野さん）：試験日（あれば試験済み）・破壊形態・ブロックせん断は木部破断率。含水率は試験しない
  // 破壊形態の選択肢：支圧は計画書どおり。縦圧縮・ブロックせん断は私の案を矢野さんが採用
  const FAILURE_MODES = {
    "支圧": ["めり込み", "割裂", "接着層付近のせん断", "その他"],
    "縦圧縮": ["座屈（しわ）", "せん断すべり", "割裂", "その他"],
    "ブロックせん断": ["接着層", "木部", "混合", "その他"],
  };
  // ブロックせん断で破壊形態が決まれば木部破断率も決まるもの（2026-12-02 矢野さん）。混合・その他は手で入れる
  const WOOD_FAILURE_BY_MODE = { "接着層": "0", "木部": "100" };
  // 支圧・縦圧縮は破壊形態が複合的に起きるので複数選べる（2026-12-26 矢野さん）。記録は選択肢の順に「・」でつないだ1つの値
  const MULTI_MODE_TESTS = ["支圧", "縦圧縮"];
  const MODE_SEPARATOR = "・";
  const isMultiMode = test => MULTI_MODE_TESTS.includes(test);
  const splitModes = value => String(value || "").split(MODE_SEPARATOR).filter(Boolean);
  function toggleMode(test, current, mode) {
    const chosen = splitModes(current);
    if (!isMultiMode(test)) return chosen.length === 1 && chosen[0] === mode ? "" : mode;
    const next = chosen.includes(mode) ? chosen.filter(other => other !== mode) : [...chosen, mode];
    const order = FAILURE_MODES[test] || [];
    return next.sort((a, b) => order.indexOf(a) - order.indexOf(b)).join(MODE_SEPARATOR);
  }
  const testItems = test => !FAILURE_MODES[test] ? [] : test === "ブロックせん断" ? ["date", "mode", "woodfailure"] : ["date", "mode"];
  const isTested = (piece, latest) => latest.has(keyOf(piece.id, "test", "date"));
  const measureTargets = (stage, test) => stage === "weight" ? needsWeight(test) : stage === "test" ? testItems(test).length > 0 : sizeItems(test).length > 0;
  const itemsFor = (stage, test) => stage === "size" ? sizeItems(test) : stage === "test" ? testItems(test) : [""];
  const isMeasured = (piece, stage, latest) => itemsFor(stage, piece.test).every(item => latest.has(keyOf(piece.id, stage, item)));

  function checkWoodFailure(text) {
    const value = /^\d+(\.\d+)?$/.test(String(text).trim()) ? Number(text) : NaN;
    return value >= 0 && value <= 100 ? { level: "ok", value } : { level: "invalid", message: "木部破断率は 0〜100 の数で入れてください" };
  }

  // 試験日は "YYYY-MM-DD"（日本の日付）。先の日付は打ち間違いとみなす
  function checkTestDate(text, today) {
    const parts = String(text).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const date = parts && new Date(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3]));
    if (!date || date.getMonth() !== Number(parts[2]) - 1) return "試験日を入れてください";
    const end = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    return date > end ? "試験日が先の日付です" : "";
  }
  // ブロックせん断は、上下の接着層（-U・-L）が1個の階段なので、重量は階段1個で量る（2026-12-02 矢野さん）。
  // 記録の target_id は階段のID（例 NE-CLT-00-03-B1）。寸法・試験は今までどおり接着層ごと
  const weightTarget = piece => piece.test === "ブロックせん断" ? piece.id.replace(/-[UL]$/, "") : piece.id;
  function weightUnits(pieces) {
    const units = new Map();
    pieces.forEach(piece => {
      const id = weightTarget(piece);
      if (id === piece.id) { units.set(id, piece); return; }
      const unit = units.get(id);
      if (unit) { unit.dic = unit.dic || piece.dic; return; }
      units.set(id, { ...piece, id, label: String(piece.label || "").replace(/-[UL]$/, ""), group: "", position: "上下の接着層まとめて" });
    });
    return [...units.values()];
  }

  // 白塗り（DIC）：DIC の支圧と、ブロックせん断は階段1個（2026-12-02 矢野さん）。記録は stage "paint"・item "date"
  const paintUnits = pieces => weightUnits(pieces).filter(unit => unit.dic && (unit.test === "支圧" || unit.test === "ブロックせん断"));

  // 白塗りは試験の2日以上前に塗り終える（計画書）。日付は "YYYY-MM-DD"
  function paintTooLate(paintDate, testDate) {
    const days = (Date.parse(testDate) - Date.parse(paintDate)) / 86400000;
    return Number.isFinite(days) && days < 2;
  }

  // ゲージ貼り：xlsx の「ゲージ」列が○の縦圧縮（2026-12-02 矢野さん。つけ間違いをなくすため）。
  // 記録は stage "gauge"：item "faces"（貼った面の数 "2"・"1"・"0"。備考に理由）で済、item "date"（貼った日。貼らないときは付けない）
  const GAUGE_FACES = ["2", "1", "0"];
  const gaugeTargets = pieces => pieces.filter(piece => piece.test === "縦圧縮" && piece.gauge);
  const gaugeRecorded = (piece, latest) => latest.has(keyOf(piece.id, "gauge", "faces"));

  function measureByTest(pieces, stage, latest) {
    const pool = stage === "weight" ? weightUnits(pieces) : pieces;
    return TESTS.map(test => {
      const list = pool.filter(piece => piece.test === test && measureTargets(stage, test));
      return { test, total: list.length, done: list.filter(piece => isMeasured(piece, stage, latest)).length };
    }).filter(row => row.total);
  }

  // 続けて入力する順（2026-12-17 矢野さん）：支圧は条件の中でパネルをまたいで S1・S2…S10、その後に W1・W2…W10。
  // 作業を強軸・弱軸ごとにまとめて行うため。番号はパネルをまたいだ通し番号。ほかの試験は一覧の順のまま
  function entryOrder(pieces) {
    const key = piece => {
      const match = piece.test === "支圧" && String(piece.label || "").match(/^([SW])(\d+)$/);
      return match ? [match[1] === "S" ? 0 : 1, Number(match[2])] : null;
    };
    return pieces.map((piece, index) => ({ piece, index, key: key(piece) })).sort((a, b) => {
      if (!a.key || !b.key) return a.index - b.index;
      return a.key[0] - b.key[0] || a.key[1] - b.key[1] || a.index - b.index;
    }).map(item => item.piece);
  }

  // 試験片ができているか（2026-12-18 研究課の依頼票、矢野さん了承）。ShopBot加工のあと、試験の種類ごとの仕上げ
  // （支圧のタブ取り、縦圧縮・ブロックせん断・含水率の切り出し）を記録したらできている。縦圧縮はv4でShopBotで切らず
  // 後から仕上げるので、ShopBot加工だけでは数えない（未加工の縦圧縮がゲージ貼りに出ていた）。
  // 仕上げを記録する前に測った・試験したものは、できているとみなす（仕上げ済みの30本など）
  function isPieceMade(piece, latest) {
    if (!latest.has(keyOf(piece.panel, "shopbot"))) return false;
    return latest.has(keyOf(piece.panel, "detail", detailItemOf(piece)))
      || isMeasured(piece, "size", latest) || latest.has(keyOf(piece.id, "weight")) || latest.has(keyOf(weightTarget(piece), "weight"))
      || isTested(piece, latest);
  }

  function detailItems(pieces) {
    return ["tab", "hole12", "compression", "shear", "moisture"].filter(item => pieces.some(piece => detailItemOf(piece) === item));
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
  // パネルごと：暴露なしのパネル（NE-）は、暴露のある条件（φ12など）に入っていても回収・割れ撮影がない
  function panelNeedsRecovery(condition, panel) { return needsRecovery(condition) && !String(panel).startsWith("NE-"); }

  const CRACK_FACES = 5;
  const CRACK_FACE_CODES = ["top", "sideA", "sideB", "sideC", "sideD"];
  // 集成材（GLT）は側面A・Cに木口がなく、なぞらない（なぞる前の写真を写す）ので、なぞった後は上面・側面B・Dの3面（2026-12-08 矢野さん）。なぞる前は5面
  function crackFacesFor(panel, phase = "after") {
    return phase === "after" && String(panel).split("-")[1] === "GLT" ? ["top", "sideB", "sideD"] : CRACK_FACE_CODES;
  }
  function crackFacesNeeded(panel, phase = "after") { return crackFacesFor(panel, phase).length; }

  // 割れ写真のファイル名（試験体ID_crack_面_段階_日時）から、撮った面の数をパネルごとに数える。
  // 求めていない面（GLTのなぞった後の側面A・C）は数えない
  function crackFaceCounts(names, phase = "after") {
    const faces = {};
    names.forEach(name => {
      const match = String(name).match(/^(.+)_crack_([^_]+)_(before|after)_/);
      if (match && match[3] === phase && crackFacesFor(match[1], phase).includes(match[2])) (faces[match[1]] = faces[match[1]] || new Set()).add(match[2]);
    });
    return Object.fromEntries(Object.entries(faces).map(([panel, set]) => [panel, set.size]));
  }

  // 支圧面の写真がある試験片
  function koguchiShot(names) {
    return new Set(names.filter(name => name.includes("_koguchi_bearing_")).map(name => name.split("_koguchi_")[0]));
  }

  // 撮ったばかりの写真（shots）は、一覧に出るまで足して数える。一覧に出たら手放す
  function mergeShots(names, shots) {
    const known = new Set(names);
    const pending = shots.filter(name => !known.has(name));
    return { names: [...names, ...pending], pending };
  }

  // 加工前の重量（調湿後）。CCは調湿せずに撮るので、撮影を始めた日以降の重量でもよい
  function hasWeightBeforeCutting(panel, measurements, photoNames, isConditioned) {
    const firstPhoto = photoNames.filter(name => name.startsWith(`${panel}_crack_`))
      .map(name => (name.match(/_(\d{8})_\d{6}\./) || [])[1]).filter(Boolean).sort()[0];
    return measurements.some(row => row.specimen_id === panel && (isConditioned(row) ||
      (panel.startsWith("CC-") && Boolean(firstPhoto) && String(row["測定日時"]).slice(0, 10).replace(/\//g, "") >= firstPhoto)));
  }

  function isDue(specimen, today) {
    if (Number(specimen.planned_days) > 0 && Number(specimen.effective_days) >= Number(specimen.planned_days)) return true;
    const parts = String(specimen.expected_end || "").match(/^(\d{4})[\/-](\d{1,2})[\/-](\d{1,2})/);
    return Boolean(parts) && new Date(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3])) <= today;
  }

  const STAGES = ["recovery", "crack", "shopbot", "detail", "koguchi", "weight", "size", "paint", "gauge", "dry", "test"];
  // パネルの工程（回収・割れ撮影・ShopBot加工）の後は、試験の種類ごとに別の流れ（2026-12-18 研究課の依頼票、矢野さん了承）。
  // 調湿は記録がないので工程にしない。木口撮影は重量・寸法の後（あとでよい）
  const PANEL_STAGES = ["recovery", "crack", "shopbot"];
  const FLOWS = {
    "支圧": ["detail", "weight", "size", "koguchi", "paint", "test"],
    "縦圧縮": ["detail", "weight", "size", "gauge", "test"],
    "ブロックせん断": ["detail", "weight", "size", "paint", "test"],
    "含水率": ["detail", "weight", "dry"],
  };
  // 流れの後の任意の工程（済んでいなくても「次」・残り・工程の合計に入れない）。全部の片を乾かすとは限らないため。
  // 支圧の試験後の全乾（2026-12-23 研究課_GLT強軸割裂の依頼票、矢野さん「試験後の含水率の測定も作業に含めて」）：
  // 記録は含水率の片と同じ dry・drydone を、試験した支圧の片のIDに付ける
  // 縦圧縮・ブロックせん断も試験後に乾かす（2026-12-24 矢野さん、研究課_GLT強軸割裂の依頼票）
  const OPTIONAL_FLOWS = { "支圧": ["dry"], "縦圧縮": ["dry"], "ブロックせん断": ["dry"] };
  // 試験後に乾かす単位。ブロックせん断は試験前の重量と同じ階段1個で、上下（-U・-L）の両方を試験してから。
  // φ12で試し直す片の元（retested）は乾かさない（試し直す片のほうで乾かす）
  function postTestDryUnits(pieces, test, latest) {
    const ofTest = pieces.filter(piece => piece.test === test && !piece.retested);
    if (test !== "ブロックせん断") return ofTest.filter(piece => isTested(piece, latest));
    return weightUnits(ofTest).filter(unit => ofTest.filter(piece => weightTarget(piece) === unit.id).every(piece => isTested(piece, latest)));
  }

  // 乾燥を始めた時刻。炉に入れた時刻の記録はないので、含水率の片は乾燥前の重量を測った時刻から数える。
  // 試験後に乾かす片は、試験後に初めて量った時刻から（炉に入れるときに1回量ってもらう）。
  // 試験の前の重量は何日も前のことがあり、試験の記録は試験日を直すと時刻が後になるので使わない
  // 含水率の片でも、乾燥前の重量から1日以上あけて炉に入れたとき（2026-12-28の24体など）は、炉に入れるときに量った時刻から
  function dryStartedAt(piece, latest, history = []) {
    if (piece.test !== "含水率") return history.length ? history[0].recorded_at : null;
    const entry = latest.get(keyOf(piece.id, "weight"));
    if (!entry) return null;
    const firstDry = history.length ? history[0].recorded_at : null;
    return firstDry && Date.parse(firstDry) - Date.parse(entry.recorded_at) >= 24 * 3600000 ? firstDry : entry.recorded_at;
  }
  // 含水率の計算に使う乾燥前の重量。試験後に乾かす片は、試験の前に測った重量。
  // φ12で試し直す片（-D12）は、半孔をあけた後に量った自分の重量を使う（元の片は乾かさない）
  function dryBeforeWeight(piece, latest) {
    const entry = latest.get(keyOf(piece.id, "weight"));
    return entry ? Number(entry.value) : null;
  }
  const moisturePercent = (before, dry) => (before / dry - 1) * 100;

  // 工程ごとの done／total と、ready（前の工程が済んでいて、今できる数）。next は ready がある最初の工程。
  // 条件の中でパネルの進み具合が違っても、先に進んだパネルの作業が隠れないようにするため。
  // crackFaces・shot は、写真の一覧を読めていない間は null（未撮影と決めつけない）
  // 作業の一覧で試験の種類を選んだとき（2026-12-18 矢野さん）：パネルの工程（回収・割れ撮影・ShopBot加工）と、
  // その種類の流れだけで「次」「すべて済」を決め直す。ほかの種類の工程は 0/0 にする。その種類の試験片がない条件は null
  function viewProgress(progress, test) {
    if (!test) return progress;
    const flow = progress.flows[test];
    if (!flow) return null;
    const empty = { done: 0, total: 0, ready: 0, unknown: false };
    const view = { flows: { [test]: flow } };
    STAGES.forEach(name => { view[name] = PANEL_STAGES.includes(name) ? progress[name] : flow[name] || empty; });
    view.next = [...PANEL_STAGES, ...FLOWS[test]].find(name => view[name].ready > 0) || null;
    view.complete = STAGES.every(name => view[name].done === view[name].total);
    return view;
  }

  function conditionProgress(condition, allPieces, latest, specimens, crackFaces = null, shot = null, today = new Date()) {
    const pieces = allPieces.filter(piece => piece.condition === condition);
    const panels = [...new Set(pieces.map(piece => piece.panel))];
    const exposedPanels = panels.filter(panel => panelNeedsRecovery(condition, panel));
    const specimenOf = panel => specimens.find(item => item.specimen_id === panel);
    const isCut = panel => latest.has(keyOf(panel, "shopbot"));
    const isCollected = panel => !panelNeedsRecovery(condition, panel) || isCut(panel) || (specimenOf(panel) || {}).status === "暴露終了";
    const isPhotographed = panel => !panelNeedsRecovery(condition, panel) || isCut(panel) || Boolean(crackFaces && crackFaces[panel] >= crackFacesNeeded(panel));
    const stage = (list, isDone, isReady, unknown = false) => ({
      done: list.filter(isDone).length, total: list.length, unknown: unknown && list.length > 0,
      ready: unknown ? 0 : list.filter(item => !isDone(item) && isReady(item)).length,
    });
    const progress = {
      recovery: stage(exposedPanels, isCollected, panel => Boolean(specimenOf(panel)) && isDue(specimenOf(panel), today)),
      crack: { ...stage(exposedPanels, isPhotographed, isCollected, crackFaces === null), unknown: crackFaces === null },
      shopbot: stage(panels, isCut, panel => isCollected(panel) && isPhotographed(panel)),
    };
    const made = piece => isPieceMade(piece, latest);
    const measured = piece => isMeasured(piece, "weight", latest) && isMeasured(piece, "size", latest);
    progress.flows = {};
    Object.entries(FLOWS).forEach(([test, steps]) => {
      const ofTest = pieces.filter(piece => piece.test === test);
      if (!ofTest.length) return;
      // 詳細な加工はパネルと項目の組（φ12の試し直しは、元のパネルの hole12）
      const detailUnits = [...new Map(ofTest.map(piece => [`${piece.panel}|${detailItemOf(piece)}`, { panel: piece.panel, item: detailItemOf(piece) }])).values()];
      const lists = {
        detail: () => stage(detailUnits, unit => latest.has(keyOf(unit.panel, "detail", unit.item)), unit => isCut(unit.panel)),
        weight: () => stage(weightUnits(ofTest).filter(piece => measureTargets("weight", piece.test)), piece => isMeasured(piece, "weight", latest), made),
        size: () => stage(ofTest.filter(piece => measureTargets("size", piece.test)), piece => isMeasured(piece, "size", latest), made),
        koguchi: () => ({ ...stage(ofTest.filter(piece => !isRetest(piece)), piece => Boolean(shot && shot.has(piece.id)), piece => made(piece) && isMeasured(piece, "size", latest), shot === null), unknown: shot === null }),
        paint: () => stage(paintUnits(ofTest), unit => latest.has(keyOf(unit.id, "paint", "date")), made),
        gauge: () => stage(gaugeTargets(ofTest), piece => gaugeRecorded(piece, latest), made),
        // 全乾：乾燥中の重量（dry）は何回でも記録でき、「全乾にする」（drydone）で済になる
        dry: () => stage(ofTest, piece => latest.has(keyOf(piece.id, "drydone")), piece => latest.has(keyOf(piece.id, "weight"))),
        // 試験済みでも、破壊形態などがそろうまでは済にしない（残りとして出し続ける）。試験は重量・寸法の後
        test: () => stage(ofTest.filter(piece => measureTargets("test", piece.test)), piece => isMeasured(piece, "test", latest), piece => made(piece) && (measured(piece) || isTested(piece, latest))),
      };
      const flow = {};
      steps.forEach(name => { flow[name] = lists[name](); });
      flow.next = steps.find(name => flow[name].ready > 0) || null;
      const optional = {
        dry: () => {
          return stage(postTestDryUnits(ofTest, test, latest), piece => latest.has(keyOf(piece.id, "drydone")), piece => latest.has(keyOf(piece.id, "weight")));
        },
      };
      flow.optional = {};
      (OPTIONAL_FLOWS[test] || []).forEach(name => { flow.optional[name] = optional[name](); });
      progress.flows[test] = flow;
    });
    // 工程ごとの合計（ホームの「やること」・条件の一覧の絞り込み・予定のリンクが使う）
    STAGES.filter(name => !PANEL_STAGES.includes(name)).forEach(name => {
      const parts = Object.values(progress.flows).map(flow => flow[name]).filter(Boolean);
      progress[name] = {
        done: parts.reduce((sum, part) => sum + part.done, 0), total: parts.reduce((sum, part) => sum + part.total, 0),
        ready: parts.reduce((sum, part) => sum + part.ready, 0), unknown: parts.some(part => part.unknown),
      };
    });
    progress.next = STAGES.find(name => progress[name].ready > 0) || null;
    progress.complete = STAGES.every(name => progress[name].done === progress[name].total);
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

  // パネルの加工前の重量。暴露中の最後の重量と比べる（CCは取り出し直後、ほかは調湿後なので広めに見る）
  function checkPanelWeight(text, previous, panel) {
    const basic = checkValue(text, "weight", []);
    if (basic.level === "invalid") return basic;
    const value = Number(text);
    if (!previous) return value >= 1000 && value <= 30000 ? { level: "ok", message: "" } : { level: "confirm", message: `${text} g は桁が違うかもしれません。` };
    const limit = panel.startsWith("CC-") ? 0.04 : 0.10;
    const ratio = value / previous - 1;
    if (Math.abs(ratio) <= limit + 1e-9) return { level: "ok", message: "" };
    return { level: "confirm", message: `暴露中の最後の重量 ${previous} g から ${ratio > 0 ? "+" : ""}${(ratio * 100).toFixed(1)}% 変わっています。` };
  }

  // 乾燥中の重量を古い順に返す。取り消し（空の値）は、その前の1回だけを消す
  function dryHistory(log, target) {
    const history = [];
    log.filter(entry => entry.target_id === target && entry.stage === "dry")
      .sort((a, b) => Date.parse(a.recorded_at) - Date.parse(b.recorded_at))
      .forEach(entry => { if (String(entry.value) === "") history.pop(); else history.push({ value: Number(entry.value), recorded_at: entry.recorded_at }); });
    return history;
  }

  // before：乾燥前の重量、previous：前回の乾燥中の重量（なければ null）
  function checkDryWeight(text, before, previous) {
    const basic = checkValue(text, "weight", []);
    if (basic.level === "invalid") return basic;
    const value = Number(text);
    if (!before) return { level: "confirm", message: "乾燥前の重量が記録されていません。" };
    const moisture = (before / value - 1) * 100;
    if (value >= before) return { level: "confirm", message: `乾燥前の重量 ${before} g 以上です。` };
    // はかりの誤差ぶん（0.2%）までの増加は見逃す
    if (previous && value > previous * 1.002) return { level: "confirm", message: `前回の ${previous} g より増えています。` };
    if (moisture > 30 || moisture < 3) return { level: "confirm", message: `乾燥前 ${before} g から、含水率 ${moisture.toFixed(1)}% になります。` };
    return { level: "ok", message: "" };
  }

  // 全乾の目安（2026-12-07 矢野さん、CLTのJAS 3079-2:2026 5.5.2 の恒量に合わせた。それまでは約6時間・0.5%）：
  // 乾燥を始めて3日後以降に、6時間以上おいて量った2回の差が0.1%以下。
  // 炉に入れた時刻の記録はないので、乾燥前の重量を測った時刻（startedAt）から数える
  const DRY_DAYS = 3, DRY_INTERVAL_HOURS = 6, DRY_LIMIT = 0.001;
  function dryVerdict(startedAt, history) {
    const earliest = Date.parse(startedAt) + DRY_DAYS * 86400000;
    const late = history.filter(item => Date.parse(item.recorded_at) >= earliest);
    if (!late.length) return { ready: false, compared: null, reason: "乾燥を始めてから3日後に量ります" };
    const last = late[late.length - 1];
    const compared = [...late].reverse().find(item => Date.parse(last.recorded_at) - Date.parse(item.recorded_at) >= DRY_INTERVAL_HOURS * 3600000) || null;
    if (!compared) return { ready: false, compared: null, reason: "6時間以上おいて、もう一度量ります" };
    const change = Math.abs(last.value / compared.value - 1);
    // 0.1%の境目が丸めで見誤られないよう、小数3桁で出す
    const percent = `${(change * 100).toFixed(3)}%`;
    return change <= DRY_LIMIT + 1e-9 ? { ready: true, compared, reason: `6時間以上の変化が ${percent}（0.1%以下）` }
      : { ready: false, compared, reason: `変化が ${percent}（0.1%以下になるまで量ります）` };
  }

  // 入力ミスの確認で比べる相手。含水率は75角（MC）と中央の残材（MC0）で大きさが違うので分ける
  function isPeer(a, b) {
    return a.test === b.test && a.group === b.group && (a.test !== "含水率" || a.label === b.label);
  }

  function isStrengthLog(json) {
    return Boolean(json) && json.status === "success" && Array.isArray(json.data) &&
      json.data.every(row => row && row.entry_id !== undefined && row.target_id !== undefined);
  }

  function mergeLog(serverLog, queue) {
    const known = new Set(serverLog.map(entry => entry.entry_id));
    return [...serverLog, ...queue.filter(entry => !known.has(entry.entry_id))];
  }

  return { keyOf, sizeItems, needsWeight, weightTarget, weightUnits, paintUnits, paintTooLate, GAUGE_FACES, gaugeTargets, gaugeRecorded, TESTS, FAILURE_MODES, WOOD_FAILURE_BY_MODE, isMultiMode, splitModes, toggleMode, testItems, isTested, checkWoodFailure, checkTestDate, measureTargets, isMeasured, measureByTest, entryOrder, isPieceMade, detailItems, latestEntries, needsRecovery, CRACK_FACES, crackFacesFor, crackFacesNeeded, STAGES, PANEL_STAGES, FLOWS, OPTIONAL_FLOWS, postTestDryUnits, dryStartedAt, dryBeforeWeight, moisturePercent, DETAIL_OF_TEST, isRetest, detailItemOf, panelNeedsRecovery, viewProgress, crackFaceCounts, koguchiShot, mergeShots, isDue, checkPanelWeight, dryHistory, checkDryWeight, dryVerdict, isPeer, hasWeightBeforeCutting, conditionProgress, checkValue, isStrengthLog, mergeLog };
});
