/* The variables that stand in a text, and how the text holds them (library core.textruns; the control and the type
 * `variabletext` are made of it, variabletext.js).
 *
 * A text holds a variable as a run of characters: an opening mark, the variable's id written in zero-width characters, and
 * a closing mark. In what is stored that is all it is; in the text card it is also given the variable's name (and a
 * handle), which is what the badge drawn over it shows. Because the run is made of ordinary characters, everything a text
 * field does with text -- typing around it, cutting and pasting it, undoing -- keeps working, and `reconcile` reads back
 * from the field which variables are still in the text, in what order, and which were copied.
 *
 *   stored    OPEN  id  CLOSE                    (invisible)
 *   in field  OPEN  id  space + handle + name + space  CLOSE     (the badge sits over handle..CLOSE; the first
 *                                                   space keeps it apart from what is before it)
 *
 * Which variables a text holds is a list beside it, kept as every list is: { id, value: { var, ... } } -- `var` names the
 * variable, the rest is the business of whoever fills it (how it is written). It imports nothing, so a plugin in a sandbox
 * takes it in as it is.
 */

export const OPEN = "\u2060";
export const CLOSE = "\u2063";
// The handle: a space each side of its mark, so the grip drawn over it is wide enough to sit clear of the badge's
// rounded end.
export const HANDLE = "\u00a0\u2261\u00a0";

const ZW = ["\u200b", "\u200c", "\u200d", "\u2062"];
const ZW_CLASS = "[\\u200B\\u200C\\u200D\\u2062]";
const RUN = () => new RegExp(`${OPEN}(${ZW_CLASS}+)([^${OPEN}${CLOSE}]*)${CLOSE}`, "g");
const COMPACT = () => new RegExp(`${OPEN}(${ZW_CLASS}+)${CLOSE}`, "g");

let seq = 0;
export const newId = (prefix = "e") => `${prefix}${Date.now().toString(36)}${(seq++).toString(36)}`;

export function encodeId(id) {
  let out = "";
  for (const ch of String(id)) {
    const c = ch.charCodeAt(0) & 255;
    out += ZW[(c >> 6) & 3] + ZW[(c >> 4) & 3] + ZW[(c >> 2) & 3] + ZW[c & 3];
  }
  return out;
}

export function decodeId(zw) {
  const chars = [...zw];
  let out = "";
  for (let i = 0; i + 4 <= chars.length; i += 4) {
    const c = (ZW.indexOf(chars[i]) << 6) | (ZW.indexOf(chars[i + 1]) << 4) | (ZW.indexOf(chars[i + 2]) << 2) | ZW.indexOf(chars[i + 3]);
    out += String.fromCharCode(c);
  }
  return out;
}

export const compactRun = (id) => OPEN + encodeId(id) + CLOSE;
// A space before the handle (the gap between two badges, outside the badge) and a wider one after the name (inside
// it, its right edge).
export const runLabel = (label) => "\u00a0" + HANDLE + String(label).replace(/ /g, "\u00a0") + "\u2002";
const fullRun = (id, label) => OPEN + encodeId(id) + runLabel(label) + CLOSE;

// What is stored, as the field shows it: each run given its variable's name.
// A run whose variable is gone is not shown.
export function expand(text, labelOf) {
  return String(text ?? "").replace(COMPACT(), (_whole, zw) => {
    const id = decodeId(zw);
    const label = labelOf(id);
    return label === null || label === undefined ? "" : fullRun(id, label);
  });
}

// The runs in what the field shows: where each stands, whose it is.
export function runsOf(value) {
  const out = [];
  for (const m of String(value ?? "").matchAll(RUN())) {
    out.push({ from: m.index, to: m.index + m[0].length, id: decodeId(m[1]), label: m[2] });
  }
  return out;
}

// The ids of the runs in stored text, in order.
export function idsIn(text) {
  return [...String(text ?? "").matchAll(COMPACT())].map((m) => decodeId(m[1]));
}

// Where a place in the field is, in the stored text.
export function toCompactOffset(value, offset) {
  let shown = 0;
  for (const run of runsOf(value)) {
    if (run.to > offset) break;
    shown += run.to - run.from - compactRun(run.id).length;
  }
  return offset - shown;
}

// What the field now holds, taken back into what is stored, and which
// variables are embedded in it: a run that is whole and whose variable is
// there stays; a run cut into, or whose variable is gone, goes; a run found
// twice (copied) makes a copy of its variable. Whatever is left of a run that
// was broken -- a mark, a name -- is taken out with it.
export function reconcile(value, embeds, labelOf) {
  const byId = new Map(embeds.map((one) => [one.id, one]));
  const seen = new Set();
  const next = [];
  let text = "";
  let at = 0;
  // What is left of a run that was cut into: its opening mark and the name
  // after it, or its closing mark alone.
  const loose = (piece) => {
    let out = "";
    let i = 0;
    while (i < piece.length) {
      const ch = piece[i];
      if (ch === OPEN) {
        let j = i + 1;
        let zw = "";
        while (j < piece.length && ZW.includes(piece[j])) {
          zw += piece[j];
          j += 1;
        }
        const label = labelOf(decodeId(zw));
        if (label !== null && label !== undefined && piece.startsWith(runLabel(label), j)) j += runLabel(label).length;
        i = j;
      } else if (ch === CLOSE) {
        i += 1;
      } else {
        out += ch;
        i += 1;
      }
    }
    return out;
  };
  for (const m of String(value ?? "").matchAll(RUN())) {
    text += loose(value.slice(at, m.index));
    at = m.index + m[0].length;
    const id = decodeId(m[1]);
    const embed = byId.get(id);
    const label = labelOf(id);
    if (!embed || label === null || label === undefined || m[2] !== runLabel(label)) continue;
    let use = embed;
    if (seen.has(id)) use = { ...JSON.parse(JSON.stringify(embed)), id: newId() };
    seen.add(use.id);
    next.push(use);
    text += compactRun(use.id);
  }
  text += loose(String(value ?? "").slice(at));
  return { text, embeds: next };
}

// Stored text with each run written out as what `said(id)` answers (nothing: the run is left out).
export const fill = (text, said) => String(text ?? "").replace(COMPACT(), (_whole, zw) => String(said(decodeId(zw)) ?? ""));

// Runs taken out of stored text: those of the given ids.
export const dropRuns = (text, ids) =>
  String(text ?? "").replace(COMPACT(), (whole, zw) => (ids.has(decodeId(zw)) ? "" : whole));
