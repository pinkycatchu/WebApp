// 木口のまとめ撮り（1パネル分を並べて1枚で撮る）の並べ方と切り出し位置
const test = require('node:test');
const assert = require('node:assert');
const Grid = require('../koguchi-grid.js');

const piece = (direction, number) => ({ id: `CC-CLT-03-01-${direction}${number}`, direction, number });

test('No.1 は上の段に S1〜S4、下の段に W1〜W4 の4×2', () => {
  const layout = Grid.gridLayout([piece('W', 2), piece('S', 3), piece('S', 1), piece('W', 1), piece('S', 4), piece('W', 4), piece('S', 2), piece('W', 3)]);
  assert.deepStrictEqual([layout.cols, layout.rows], [4, 2]);
  assert.deepStrictEqual(layout.cells.filter(cell => cell.row === 0).map(cell => cell.id.slice(-2)), ['S1', 'S2', 'S3', 'S4']);
  assert.deepStrictEqual(layout.cells.filter(cell => cell.row === 1).map(cell => cell.id.slice(-2)), ['W1', 'W2', 'W3', 'W4']);
});

test('4体のパネルは2×2、2体なら1列2段、3体は空きのある2×2', () => {
  assert.deepStrictEqual(dims([piece('S', 9), piece('S', 10), piece('W', 9), piece('W', 10)]), [2, 2]);
  assert.deepStrictEqual(dims([piece('S', 9), piece('W', 9)]), [1, 2]);
  const three = Grid.gridLayout([piece('S', 9), piece('S', 10), piece('W', 9)]);
  assert.deepStrictEqual([three.cols, three.rows, three.cells.length], [2, 2, 3]);
});

test('片方の向きしかなければ1段', () => {
  assert.deepStrictEqual(dims([piece('W', 11), piece('W', 12)]), [2, 1]);
});

test('マス目は画面の中央にあり、端（外側の7.5%）には置かない', () => {
  const layout = Grid.gridLayout([1, 2, 3, 4].flatMap(n => [piece('S', n), piece('W', n)]));
  const { frame, cells } = Grid.gridRects(layout, 1600, 900);
  assert.ok(Math.abs(frame.x + frame.width / 2 - 800) < 1e-6 && Math.abs(frame.y + frame.height / 2 - 450) < 1e-6);
  assert.ok(frame.x >= 1600 * 0.075 - 1e-6 && frame.y >= 900 * 0.075 - 1e-6);
  // 試験片は正方形（約90 mm角）なので、マスも正方形
  cells.forEach(cell => assert.ok(Math.abs(cell.width - cell.height) < 1e-6));
  // 試験片どうしを離して置けるよう、マスの間をあける
  assert.ok(cells[1].x - (cells[0].x + cells[0].width) > 0);
});

test('映像が静止画の中央部分のとき（静止画4:3・映像16:9）は、上下を切った位置に直す', () => {
  assert.deepStrictEqual(Grid.videoRegion(4000, 3000, 16 / 9), { x: 0, y: 375, width: 4000, height: 2250 });
  assert.deepStrictEqual(Grid.videoRegion(4000, 3000, 4 / 3), { x: 0, y: 0, width: 4000, height: 3000 });
  assert.deepStrictEqual(Grid.videoRegion(3000, 3000, 4 / 3), { x: 0, y: 375, width: 3000, height: 2250 });
});

test('切り出しはマスより余白の分だけ広く、写真の外にはみ出さない', () => {
  const layout = Grid.gridLayout([1, 2, 3, 4].flatMap(n => [piece('S', n), piece('W', n)]));
  const crops = Grid.cropRects(layout, 4000, 3000, 16 / 9);
  assert.strictEqual(crops.length, 8);
  const cellSize = Grid.gridRects(layout, 4000, 2250).cells[0].width;
  crops.forEach(crop => {
    assert.ok(Number.isInteger(crop.x) && Number.isInteger(crop.width));
    assert.ok(crop.x >= 0 && crop.y >= 0 && crop.x + crop.width <= 4000 && crop.y + crop.height <= 3000);
    assert.ok(crop.width > cellSize * 1.15);
  });
  // 上の段（S）は下の段（W）より上
  assert.ok(crops.find(crop => crop.id.endsWith('S1')).y < crops.find(crop => crop.id.endsWith('W1')).y);
  // 12MPの4:3で4×2でも、1 mm あたり約8画素は取れる（年輪の境目の目安は約9 px/mm）
  assert.ok(Grid.pixelsPerMm(layout, 4000, 3000, 16 / 9) > 7.5);
});

test('横持ち（画面の右が上）では、写真の上の段が画面の右の列になる', () => {
  const layout = Grid.gridLayout([piece('S', 1), piece('S', 2), piece('W', 1), piece('W', 2)]);
  const screen = Grid.toScreen({ x: 10, y: 20 }, 400, true);
  assert.deepStrictEqual(screen, { x: 380, y: 10 });
  assert.deepStrictEqual(Grid.toScreen({ x: 10, y: 20 }, 400, false), { x: 10, y: 20 });
  assert.ok(layout);
});

function dims(pieces) {
  const layout = Grid.gridLayout(pieces);
  return [layout.cols, layout.rows];
}
