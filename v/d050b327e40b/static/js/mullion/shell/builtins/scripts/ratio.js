/* The aspect ratio of an image size, in words: the image size frame (sizeframe.js) and the image size editor
 * (plugins/imagesize, as the library core.ratio) say a ratio the same way. Pure: it imports nothing.
 */

const gcd = (a, b) => (b ? gcd(b, a % b) : a);

// The ratio of two lengths as "a:b": the lengths themselves reduced when that stays short (1216 × 832 is
// 19:13), else the nearest one with a short second term (1000 × 1024 is about 40:41).
export function ratioText(width, height) {
  const w = Math.round(Number(width));
  const h = Math.round(Number(height));
  if (!(w > 0 && h > 0)) return "";
  const g = gcd(w, h);
  if (w / g <= 64 && h / g <= 64) return `${w / g}:${h / g}`;
  const [a, b] = nearestFraction(w / h, 32);
  return `${a}:${b}`;
}

// The fraction nearest to x whose denominator is at most `limit` (continued fractions).
export function nearestFraction(x, limit = 32) {
  let [h0, h1, k0, k1] = [0, 1, 1, 0];
  let rest = x;
  for (let i = 0; i < 32; i++) {
    const a = Math.floor(rest);
    const [h2, k2] = [a * h1 + h0, a * k1 + k0];
    if (k2 > limit) break;
    [h0, h1, k0, k1] = [h1, h2, k1, k2];
    if (Math.abs(rest - a) < 1e-9) break;
    rest = 1 / (rest - a);
  }
  return [h1, k1 || 1];
}
