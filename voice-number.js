// 音声入力（strength.html の数字の入力画面、2026-12-24）の聞き取り結果を、数字と「OK」「NG」に分ける。
// 聞き取りは Chrome の SpeechRecognition。数字は「12.3」で返ることが多いが、「十二点三」「12点3」もあるので両方を受ける。
// テストは tests/voice-number.test.js
(function(root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.VoiceNumber = factory();
})(typeof self !== 'undefined' ? self : this, function() {
  const OK_WORDS = /(okay|ok|オーケー|オッケー|おーけー|おっけー)$/i;
  const NG_WORDS = /(ng|エヌジー|えぬじー)$/i;
  const UNITS = /(ミリメートル|ミリ|mm|グラム|g)$/i;
  const KANJI_DIGITS = { "〇": 0, "零": 0, "一": 1, "二": 2, "三": 3, "四": 4, "五": 5, "六": 6, "七": 7, "八": 8, "九": 9 };
  const KANJI_UNITS = { "十": 10, "百": 100, "千": 1000 };

  // 「百二十三」→ 123。位の字がなければ「二〇」→ 20 のように並べて読む
  function kanjiInteger(text) {
    let total = 0, current = 0, sawDigit = false;
    for (const char of text) {
      if (char in KANJI_DIGITS) { current = current * 10 + KANJI_DIGITS[char]; sawDigit = true; }
      else if (char in KANJI_UNITS) { total += (current || 1) * KANJI_UNITS[char]; current = 0; sawDigit = true; }
      else return null;
    }
    return sawDigit ? String(total + current) : null;
  }

  function toDigits(part, isFraction) {
    if (/^\d+$/.test(part)) return part;
    if (!part) return null;
    // 小数の後ろは位取りせず1桁ずつ（「点四五」は .45）
    if (isFraction) return [...part].every(char => char in KANJI_DIGITS) ? [...part].map(char => KANJI_DIGITS[char]).join("") : null;
    return kanjiInteger(part);
  }

  function parseNumber(text) {
    const cleaned = text.replace(UNITS, "").replace(/(点|てん|ポイント)/g, ".");
    if (!cleaned) return null;
    const parts = cleaned.split(".");
    if (parts.length > 2) return null;
    const whole = toDigits(parts[0], false);
    if (whole === null) return null;
    if (parts.length === 1) return whole;
    const fraction = toDigits(parts[1], true);
    return fraction === null ? null : `${whole}.${fraction}`;
  }

  function parseUtterance(raw) {
    let text = String(raw || "").normalize("NFKC").replace(/[\s,、。]/g, "");
    let command = null;
    if (OK_WORDS.test(text)) { command = "ok"; text = text.replace(OK_WORDS, ""); }
    else if (NG_WORDS.test(text)) { command = "ng"; text = text.replace(NG_WORDS, ""); }
    const value = text ? parseNumber(text) : null;
    // 数字に読めないことばが混じっていたら、OK・NGも聞かなかったことにする（聞き違いで進めない）
    if (text && value === null) return { value: null, command: null };
    return { value, command };
  }

  return { parseUtterance };
});
