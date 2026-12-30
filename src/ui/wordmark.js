/** The title, laid as courses of cut stone with staggered joints. */
const LETTERS = {
  A: ['01110', '11011', '11111', '11011', '11011'],
  S: ['11111', '11000', '11111', '00011', '11111'],
  H: ['11011', '11011', '11111', '11011', '11011'],
  L: ['11000', '11000', '11000', '11000', '11111'],
  R: ['11110', '11011', '11110', '11011', '11011'],
};
const W = 10;
const H = 13;
const GAP = 1.1;

export function wordmark(text) {
  let out = '';
  let ox = 0;
  let n = 5;
  const rand = () => ((n = (n * 16807) % 2147483647) / 2147483647);
  for (const ch of text) {
    LETTERS[ch].forEach((row, r) => {
      let c = 0;
      while (c < 5) {
        if (row[c] !== '1') { c++; continue; }
        let end = c;
        while (end < 5 && row[end] === '1') end++;
        // Split the course into stones one to three units long, offset per row.
        let x = c;
        let first = r % 2 ? 1 : 2;
        while (x < end) {
          const len = Math.min(end - x, first);
          first = 1 + Math.floor(rand() * 2) + (r % 2);
          const lit = 0.72 + rand() * 0.28;
          out += `<rect x="${(ox + x * W).toFixed(1)}" y="${r * H}" width="${(len * W - GAP).toFixed(1)}" height="${H - GAP}" rx="1" fill-opacity="${lit.toFixed(2)}"/>`;
          x += len;
        }
        c = end;
      }
    });
    ox += 5 * W + 9;
  }
  return `<svg class="wordmark" viewBox="0 0 ${ox - 9} ${5 * H - GAP}" role="img" aria-label="${text}" fill="currentColor">${out}</svg>`;
}
