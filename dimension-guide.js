// 寸法をどこで測るかの定義と図（2026-11-30 矢野さんが確認。各辺1か所）。
// 支圧の厚さは解析の式（支圧応力＝荷重÷(接合具径×厚さ)）の「半孔に沿った長さ」。変えるときは研究課の解析とそろえる
window.DimensionGuide = (function() {
  const COLORS = { width: "#e4572e", thickness: "#1b7f5c", length: "#2563c9" };
  const TEXTS = {
    "支圧": { width: ["幅", "半孔を横切る"], thickness: ["厚さ", "半孔に沿って"], length: ["長さ", "半孔の面→反対の面"] },
    "縦圧縮": { width: ["幅", "残りの方向"], thickness: ["厚さ", "パネルの厚さ方向"], length: ["長さ", "繊維の方向"] },
    "ブロックせん断": { width: ["幅", "力と直角"], length: ["長さ", "力の方向（段差は除く）"] },
  };
  const NOTES = {
    "支圧": { length: "半孔の底ではなく、面の平らな所で測る", thickness: "3層が重なる方向。応力の計算に使う" },
    "縦圧縮": { thickness: "層の重なる方向", length: "力をかける方向（約60）" },
    "ブロックせん断": { width: "せん断面（接着層）の幅", length: "せん断面（接着層）の長さ" },
  };

  // 斜めから見た投影。x：右奥、y：左奥、z：上
  const point = (x, y, z) => [100 + 0.87 * (x - y), 150 - 0.5 * (x + y) - z];
  const polygon = (points, fill) => `<polygon points="${points.map(p => point(...p).map(n => n.toFixed(1)).join(',')).join(' ')}" fill="${fill}" stroke="#5b4526" stroke-width="1" stroke-linejoin="round"/>`;
  const segment = (a, b, color, width, extra = "") => {
    const [x1, y1] = point(...a), [x2, y2] = point(...b);
    return `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${color}" stroke-width="${width}" ${extra}/>`;
  };
  const box = (dx, dy, dz) => polygon([[0, 0, 0], [dx, 0, 0], [dx, 0, dz], [0, 0, dz]], "#e6cfa6") +
    polygon([[0, 0, 0], [0, dy, 0], [0, dy, dz], [0, 0, dz]], "#d9bd8c") + polygon([[0, 0, dz], [dx, 0, dz], [dx, dy, dz], [0, dy, dz]], "#f3e2c4");

  // 測る辺だけ太い色の矢印にし、ほかの辺は薄い灰色にする
  function edges(item, list) {
    return Object.entries(list).map(([name, [a, b]]) => name === item
      ? segment(a, b, COLORS[name], 5, 'marker-start="url(#dimension-arrow-' + item + ')" marker-end="url(#dimension-arrow-' + item + ')"')
      : segment(a, b, "#d6d3d1", 2)).join("");
  }

  // 半孔は x の中央を y 方向（厚さ・3層が重なる方向）に通る
  function bearing(item) {
    const size = 70, radius = 8, middle = size / 2;
    const arc = y => Array.from({ length: 13 }, (_, i) => { const t = Math.PI * i / 12; return [middle - radius * Math.cos(t), y, size - radius * Math.sin(t)]; });
    return polygon([[0, 0, 0], [size, 0, 0], [size, 0, size], ...arc(0).reverse(), [0, 0, size]], "#e6cfa6") +
      polygon([[0, 0, 0], [0, size, 0], [0, size, size], [0, 0, size]], "#d9bd8c") +
      polygon([[0, 0, size], [middle - radius, 0, size], [middle - radius, size, size], [0, size, size]], "#f3e2c4") +
      polygon([[middle + radius, 0, size], [size, 0, size], [size, size, size], [middle + radius, size, size]], "#f3e2c4") +
      polygon([...arc(0), ...arc(size).reverse()], "#b98f57") +
      [1, 2].map(i => { const y = size * i / 3; return segment([0, y, 0], [0, y, size], "#5b4526", 1.2) + segment([0, y, size], [middle - radius, y, size], "#5b4526", 1.2) + segment([middle + radius, y, size], [size, y, size], "#5b4526", 1.2); }).join("") +
      edges(item, { width: [[0, -9, 0], [size, -9, 0]], thickness: [[-9, 0, 0], [-9, size, 0]], length: [[size + 9, 0, 0], [size + 9, 0, size]] });
  }

  function compression(item) {
    return box(30, 30, 90) + edges(item, { width: [[0, -8, 0], [30, -8, 0]], thickness: [[-8, 0, 0], [-8, 30, 0]], length: [[38, 0, 0], [38, 0, 90]] });
  }

  function shear(item) {
    const face = 62, step = 9, height = 26;
    return box(face + step, face, height) + polygon([[0, 0, height], [face, 0, height], [face, face, height], [0, face, height]], "#ffe58a") +
      segment([face + step + 34, face / 2, height], [face + step + 8, face / 2, height], "#1c1917", 3, 'marker-end="url(#force-arrow)"') +
      edges(item, { length: [[0, -8, height], [face, -8, height]], width: [[-8, 0, height], [-8, face, height]] });
  }

  const label = (test, item) => (TEXTS[test] && TEXTS[test][item] || ["", ""]);
  const note = (test, item) => (NOTES[test] && NOTES[test][item]) || "";
  const color = item => COLORS[item];

  function svg(test, item) {
    const draw = { "支圧": bearing, "縦圧縮": compression, "ブロックせん断": shear }[test];
    if (!draw) return "";
    const [name, where] = label(test, item);
    return `<svg viewBox="10 0 180 175" class="h-full mx-auto" role="img" aria-label="${name}：${where}">
      <defs><marker id="dimension-arrow-${item}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="3.4" markerHeight="3.4" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="${COLORS[item]}"/></marker>
      <marker id="force-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="4" markerHeight="4" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="#1c1917"/></marker></defs>${draw(item)}</svg>`;
  }

  return { svg, label, note, color };
})();
