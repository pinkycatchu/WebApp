// 木口のまとめ撮り（2026-12-17 研究課の依頼票）：1パネル分の支圧試験片を並べて1枚で撮り、マス目で切り出す。
// 座標はどれも「撮った人から見た向き」（写真の上＝並べた試験片の奥）。テストは tests/koguchi-grid.test.js
(function(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.KoguchiGrid = api;
})(typeof self !== 'undefined' ? self : this, function() {
  const FIT = 0.85;     // マス目全体が画面に占める割合の上限。端はレンズのゆがみが大きいので中央に寄せる
  const GAP = 0.15;     // マスの間（マス1辺に対する割合）。試験片どうしを離して置き、切り分けやすくする
  const MARGIN = 0.12;  // 切り出しの余白（マス1辺に対する割合）。少しずれて置いても4辺が入るように
  const PIECE_MM = 90;  // 支圧試験片の1辺（約90 mm角）

  // 上の段に強軸S、下の段に弱軸Wを番号順。片方しかなければ1段
  function gridLayout(pieces) {
    const rowsOf = ['S', 'W'].map(direction => pieces.filter(piece => piece.direction === direction)
      .sort((a, b) => a.number - b.number)).filter(row => row.length);
    const cols = Math.max(1, ...rowsOf.map(row => row.length));
    const cells = rowsOf.flatMap((row, rowIndex) => row.map((piece, col) => ({ id: piece.id, row: rowIndex, col })));
    return { cols, rows: rowsOf.length, cells };
  }

  // 幅 width・高さ height の画面に置くマス目（撮った人から見た向き）
  function gridRects(layout, width, height) {
    const units = { width: layout.cols + GAP * (layout.cols - 1), height: layout.rows + GAP * (layout.rows - 1) };
    const cell = Math.min(width * FIT / units.width, height * FIT / units.height);
    const frame = { width: cell * units.width, height: cell * units.height };
    frame.x = (width - frame.width) / 2;
    frame.y = (height - frame.height) / 2;
    const cells = layout.cells.map(item => ({ ...item,
      x: frame.x + item.col * cell * (1 + GAP), y: frame.y + item.row * cell * (1 + GAP), width: cell, height: cell }));
    return { frame, cells };
  }

  // 映像は静止画の中央部分（同じ縦横比で一番大きく取った範囲）とみなす。機種によって静止画は4:3、映像は16:9などと違うため
  function videoRegion(photoWidth, photoHeight, videoAspect) {
    const width = Math.min(photoWidth, photoHeight * videoAspect);
    const height = width / videoAspect;
    return { x: Math.round((photoWidth - width) / 2), y: Math.round((photoHeight - height) / 2), width: Math.round(width), height: Math.round(height) };
  }

  // 静止画（向きを直した後）の中で、試験片ごとに切り出す範囲（整数の画素。写真の外は切る）
  function cropRects(layout, photoWidth, photoHeight, videoAspect) {
    const region = videoRegion(photoWidth, photoHeight, videoAspect);
    return gridRects(layout, region.width, region.height).cells.map(cell => {
      const pad = cell.width * MARGIN;
      const left = Math.max(0, Math.floor(region.x + cell.x - pad));
      const top = Math.max(0, Math.floor(region.y + cell.y - pad));
      const right = Math.min(photoWidth, Math.ceil(region.x + cell.x + cell.width + pad));
      const bottom = Math.min(photoHeight, Math.ceil(region.y + cell.y + cell.height + pad));
      return { id: cell.id, x: left, y: top, width: right - left, height: bottom - top };
    });
  }

  // マスいっぱいに置いたときの 1 mm あたりの画素数（年輪の境目を読める目安は約9）
  function pixelsPerMm(layout, photoWidth, photoHeight, videoAspect) {
    const region = videoRegion(photoWidth, photoHeight, videoAspect);
    return gridRects(layout, region.width, region.height).cells[0].width / PIECE_MM;
  }

  // 撮った人から見た点を、画面の点にする。横持ち（スマホの上端を左）では、人の上が画面の右、人の左が画面の上
  function toScreen(point, screenWidth, sideways) {
    return sideways ? { x: screenWidth - point.y, y: point.x } : { x: point.x, y: point.y };
  }

  return { gridLayout, gridRects, videoRegion, cropRects, pixelsPerMm, toScreen, PIECE_MM };
});
