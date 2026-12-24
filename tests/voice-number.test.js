// 音声入力の聞き取り結果を、数字と「OK」「NG」に分ける
const test = require('node:test');
const assert = require('node:assert');
const { parseUtterance } = require('../voice-number.js');

test('数字はそのまま、単位や空白は落とす', () => {
  assert.deepStrictEqual(parseUtterance("12.3"), { value: "12.3", command: null });
  assert.deepStrictEqual(parseUtterance("12.3グラム"), { value: "12.3", command: null });
  assert.deepStrictEqual(parseUtterance(" 90.12 mm"), { value: "90.12", command: null });
  assert.deepStrictEqual(parseUtterance("１２．３"), { value: "12.3", command: null });
  assert.deepStrictEqual(parseUtterance("1,234.5"), { value: "1234.5", command: null });
});

test('「点」「てん」は小数点', () => {
  assert.deepStrictEqual(parseUtterance("12点3"), { value: "12.3", command: null });
  assert.deepStrictEqual(parseUtterance("12てん34"), { value: "12.34", command: null });
});

test('漢数字：整数は位取り、小数は1桁ずつ', () => {
  assert.deepStrictEqual(parseUtterance("十二点三"), { value: "12.3", command: null });
  assert.deepStrictEqual(parseUtterance("百二十三点四五"), { value: "123.45", command: null });
  assert.deepStrictEqual(parseUtterance("九十点〇五"), { value: "90.05", command: null });
  assert.deepStrictEqual(parseUtterance("千五"), { value: "1005", command: null });
  assert.deepStrictEqual(parseUtterance("零点五"), { value: "0.5", command: null });
});

test('OK・NG（ことばの揺れも）', () => {
  for (const text of ["OK", "ok", "オーケー", "オッケー", "おっけー", "Okay"]) assert.deepStrictEqual(parseUtterance(text), { value: null, command: "ok" }, text);
  for (const text of ["NG", "エヌジー", "えぬじー"]) assert.deepStrictEqual(parseUtterance(text), { value: null, command: "ng" }, text);
});

test('数字に続けてOKと言ったら、値を入れてから確定', () => {
  assert.deepStrictEqual(parseUtterance("12.3 OK"), { value: "12.3", command: "ok" });
  assert.deepStrictEqual(parseUtterance("十二点三オーケー"), { value: "12.3", command: "ok" });
});

test('数字でもOK・NGでもないものは何もしない（聞き違いで値を変えない）', () => {
  assert.deepStrictEqual(parseUtterance("こんにちは"), { value: null, command: null });
  assert.deepStrictEqual(parseUtterance("12.3.4"), { value: null, command: null });
  assert.deepStrictEqual(parseUtterance("点"), { value: null, command: null });
  assert.deepStrictEqual(parseUtterance(""), { value: null, command: null });
});
