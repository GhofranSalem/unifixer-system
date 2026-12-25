// Arabic text helpers shared by services and notifications.
// Search must find "أحمد" when staff type "احمد", and 010… when they type ٠١٠….
const FOLD = [
  ['أ', 'ا'], ['إ', 'ا'], ['آ', 'ا'], ['ٱ', 'ا'], ['ى', 'ي'], ['ئ', 'ي'], ['ؤ', 'و'], ['ة', 'ه'], ['ـ', ''],
  ...[...'\u064B\u064C\u064D\u064E\u064F\u0650\u0651\u0652'].map((c) => [c, '']), // tashkeel
  ...[...'٠١٢٣٤٥٦٧٨٩'].map((c, i) => [c, String(i)]),
  ...[...'۰۱۲۳۴۵۶۷۸۹'].map((c, i) => [c, String(i)]),
];
const MAP = new Map(FOLD);
const fold = (v) => [...String(v ?? '')].map((c) => (MAP.has(c) ? MAP.get(c) : c)).join('').toLowerCase().trim();
// The same folding as a SQL expression (values come from the constant table above, never from input).
const foldSql = (expr) => `lower(${FOLD.reduce((e, [a, b]) => `replace(${e},'${a}','${b}')`, expr)})`;
const latinDigits = (v) => String(v ?? '').replace(/[٠-٩]/g, (c) => c.charCodeAt(0) - 0x660).replace(/[۰-۹]/g, (c) => c.charCodeAt(0) - 0x6f0);

// Digits to look for in stored phone numbers, or '' when the text isn't a phone number.
// Long numbers compare on the last 10 digits, so 010…, +2010… and 002010… all match each other.
function phoneQuery(q) {
  const t = latinDigits(q).trim();
  if (!/^[\d\s()+-]+$/.test(t)) return '';
  const digits = t.replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : digits;
}
// International number without "+", as WhatsApp links need. '' when it isn't a usable mobile number.
function intlPhone(phone) {
  const t = latinDigits(phone).trim();
  const digits = t.replace(/\D/g, '').replace(/^00/, '');
  const eg = digits.match(/^(?:20|0)?(1[0125]\d{8})$/);
  if (eg) return '20' + eg[1];
  return /^(\+|00)/.test(t) && digits.length >= 10 && digits.length <= 15 ? digits : '';
}

module.exports = { fold, foldSql, latinDigits, phoneQuery, intlPhone };
