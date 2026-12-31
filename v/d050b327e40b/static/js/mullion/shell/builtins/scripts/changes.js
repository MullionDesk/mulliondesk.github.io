/* changes: a list of differences (git-style), from the value's `changes` method -- { title, rows: [{ id, label,
 * before, after }] }. Each row is what it is called, the words before (−) and the words after (+); in a change the
 * characters that differ are marked in both, and a long stretch they share is cut to its ends (…). */

const el = (tag, className, props = {}) => Object.assign(document.createElement(tag), className ? { className } : {}, props);

// The longest common run of characters of two middles (their common ends already off), as [same, inA, inB] steps.
// Too long to work out: all of it differs.
const MOST = 4e6;
function steps(a, b) {
  if (!a.length || !b.length || a.length * b.length > MOST) return [...a.map(() => -1), ...b.map(() => 1)];
  const wide = b.length + 1;
  const best = new Uint32Array((a.length + 1) * wide);
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      best[i * wide + j] = a[i] === b[j] ? best[(i + 1) * wide + j + 1] + 1 : Math.max(best[(i + 1) * wide + j], best[i * wide + j + 1]);
    }
  }
  const out = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      out.push(0);
      i += 1;
      j += 1;
    } else if (j >= b.length || (i < a.length && best[(i + 1) * wide + j] >= best[i * wide + j + 1])) {
      out.push(-1);
      i += 1;
    } else {
      out.push(1);
      j += 1;
    }
  }
  return out;
}

// One side's characters as runs of { text, changed }.
const runs = (chars, marks) => {
  const out = [];
  chars.forEach((ch, at) => {
    const changed = marks[at];
    const last = out[out.length - 1];
    if (last && last.changed === changed) last.text += ch;
    else out.push({ text: ch, changed });
  });
  return out;
};

// Two texts as their runs, what differs marked in each. A lone character the two happen to share between changes is
// marked with them (else Japanese comes out speckled); two texts with little in common are not marked at all -- the
// whole line is the difference.
export function inlineDiff(before, after) {
  const a = [...String(before ?? "")];
  const b = [...String(after ?? "")];
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head += 1;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail += 1;
  const marked = steps(a.slice(head, a.length - tail), b.slice(head, b.length - tail));
  const ina = a.map(() => false);
  const inb = b.map(() => false);
  let i = head;
  let j = head;
  let same = 0;
  for (const step of marked) {
    if (step < 0) ina[i++] = true;
    else if (step > 0) inb[j++] = true;
    else {
      same += 1;
      i += 1;
      j += 1;
    }
  }
  if (head + tail + same < Math.max(a.length, b.length) * 0.3) return { before: runs(a, a.map(() => false)), after: runs(b, b.map(() => false)) };
  for (const marks of [ina, inb]) {
    for (let at = 1; at < marks.length - 1; at += 1) if (!marks[at] && marks[at - 1] && marks[at + 1]) marks[at] = true;
  }
  return { before: runs(a, ina), after: runs(b, inb) };
}

// A long stretch both sides share, in a change: its ends alone, so that what differs is in sight.
const LONG = 80;
const AROUND = 30;
export function shortened(parts) {
  return parts.map((part, at) => {
    const chars = [...part.text];
    if (part.changed || chars.length <= LONG) return part;
    const head = at > 0 ? chars.slice(0, AROUND).join("") : "";
    const tail = at < parts.length - 1 ? chars.slice(-AROUND).join("") : "";
    return { text: `${head}…${tail}`, changed: false };
  });
}

const line = (kind, parts) => {
  const row = el("div", `mu-change-line is-${kind}`);
  const words = el("span", "mu-change-text");
  words.append(...parts.map((part) => (part.changed ? el("mark", "mu-change-mark", { textContent: part.text }) : document.createTextNode(part.text))));
  row.append(el("span", "mu-change-sign", { textContent: kind === "before" ? "−" : "+" }), words);
  return row;
};

const entry = (row) => {
  const before = String(row.before ?? "");
  const after = String(row.after ?? "");
  const both = before && after ? inlineDiff(before, after) : null;
  const box = el("div", "mu-change");
  if (row.label) box.append(el("div", "mu-change-label", { textContent: row.label }));
  // (Nothing picked out in either: the two lines differ throughout, and are shown whole.)
  const picked = both && [...both.before, ...both.after].some((part) => part.changed);
  if (before) box.append(line("before", picked ? shortened(both.before) : [{ text: before }]));
  if (after) box.append(line("after", picked ? shortened(both.after) : [{ text: after }]));
  return box;
};

function changes() {
  const update = (host, desc) => {
    const value = desc.property?.changes?.() || {};
    const rows = (Array.isArray(value.rows) ? value.rows : []).filter((one) => one && typeof one === "object");
    const title = String(value.title || "");
    const signature = JSON.stringify([title, rows]);
    if (host.__signature === signature) return;
    host.__signature = signature;
    host.replaceChildren(
      ...(title ? [el("div", "mu-changes-title", { textContent: title })] : []),
      ...rows.map(entry)
    );
    if (!title && !rows.length && desc.params.empty) host.append(el("div", "mu-changes-title", { textContent: desc.params.empty }));
  };
  return {
    render(desc) {
      const host = el("div", "mu-changes");
      update(host, desc);
      return host;
    },
    update,
  };
}

export const controls = { changes };
