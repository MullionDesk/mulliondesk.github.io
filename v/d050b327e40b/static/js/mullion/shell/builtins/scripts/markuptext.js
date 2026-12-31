/* A text kept as markup and written as text (control `markuptext`): the shell's text card with the decorations in the text as
 * its marks (render/textmarks.js). A decoration (`<strong>…</strong>`) is not shown as its tags but as a mark with a handle
 * round the words it is on; a new line is a line break (`<br>`) with a mark at the end of its line. So what the field holds
 * (the "display") is not the markup: each decoration is a handle character with its number after it (in characters that have
 * no width), and an end character; the markup is made back from it.
 *
 *   decorations  [{ tag, icon, title?, attrs?, tool? }] -- the decorations there are: the icon and the words of each one's
 *                handle, and in the bar shown while a range is selected a tool that puts it round the range (not one whose
 *                `tool` is false). A decoration of the text that is not among them is shown by its tag
 *   words        the words a decoration is put round where nothing is selected
 *
 * A decoration is also put round what is selected from outside, as the texts before and after it (`wrap`: items.wrapText).
 * What the text says of itself is only ever read: it is markup in an inert document, and shown as text.
 */

const OPEN = "\u2003";
const CLOSE = "\u2064";
const DIGITS = ["\u200B", "\u200C", "\u200D", "\u2062"];
const DIGIT = `[${DIGITS.join("")}]`;
const MARKS = () => new RegExp(`${OPEN}(${DIGIT}*)|${CLOSE}`, "g");
const bare = (text) => text.replace(new RegExp(`[${OPEN}${CLOSE}${DIGITS.join("")}]`, "g"), "");
const encodeId = (n) => [...n.toString(4)].map((d) => DIGITS[Number(d)]).join("");
const decodeId = (zw) => parseInt([...zw].map((c) => DIGITS.indexOf(c)).join(""), 4);
const escapeText = (text) => String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escapeAttr = (value) => String(value).replace(/&/g, "&amp;").replace(/"/g, "&quot;");
const openTag = (tag, attrs) => `<${tag}${Object.entries(attrs || {}).map(([k, v]) => ` ${k}="${escapeAttr(v)}"`).join("")}>`;
const tagOf = (open) => (/^<([a-z][a-z0-9]*)/i.exec(open) || [, "span"])[1].toLowerCase();

// Where each decoration of a display opens (and how long its mark is) and closes, in matching pairs. A mark without its
// pair is only a character.
function pairsOf(display) {
  const stack = [];
  const pairs = [];
  for (const m of display.matchAll(MARKS())) {
    if (m[0] !== CLOSE) stack.push({ from: m.index, to: m.index + m[0].length, id: m[1] ? decodeId(m[1]) : NaN });
    else if (stack.length) pairs.push({ open: stack.pop(), close: { from: m.index, to: m.index + 1 } });
  }
  return pairs;
}

const add = (card, open, close) => {
  const id = card.next++;
  card.decos.set(id, { open, close });
  return id;
};

// The display of some markup, its decorations numbered in `card`.
function expand(box, card) {
  let out = "";
  const walk = (node) => {
    for (const child of node.childNodes) {
      if (child.nodeType === 3) out += bare(child.nodeValue.replace(/\s*\n\s*/g, " "));
      else if (child.nodeType === 1) {
        const tag = child.tagName.toLowerCase();
        if (tag === "br") {
          out += "\n";
          continue;
        }
        out += OPEN + encodeId(add(card, openTag(tag, Object.fromEntries([...child.attributes].map((one) => [one.name, one.value]))), `</${tag}>`));
        walk(child);
        out += CLOSE;
      }
    }
  };
  walk(box);
  // A line break at the very end of a page's text shows nothing: the last one is only the place for the line that is not
  // there yet (see toMarkup).
  return out.endsWith("\n") ? out.slice(0, -1) : out;
}

// The markup of a display (or of the part of it before `end`, its open decorations left open): a mark without its pair, or
// of a number nobody knows, is let go (the words stay), a new line is a line break.
function toMarkup(display, card) {
  const said = new Map();
  for (const { open, close } of pairsOf(display)) {
    const deco = card.decos.get(open.id);
    if (deco) said.set(open.from, deco.open).set(close.from, deco.close);
  }
  let out = "";
  let at = 0;
  const text = (to) => (out += display.slice(at, to).split("\n").map((line) => escapeText(bare(line))).join("<br>"));
  for (const m of display.matchAll(MARKS())) {
    text(m.index);
    at = m.index + m[0].length;
    out += said.get(m.index) || "";
  }
  text(display.length);
  // A new line at the very end is made to show: the browser takes the last `<br>` of a block for nothing, so one more
  // stands for the line that is waiting.
  return display.endsWith("\n") ? `${out}<br>` : out;
}

// The range a decoration may be put on: the pair of a mark is not cut in two, nor is a mark in itself.
function balanced(display, from, to) {
  const pairs = pairsOf(display);
  let a = from;
  let b = to;
  for (let again = true; again; ) {
    const [was, then] = [a, b];
    for (const { open, close } of pairs) {
      if (a > open.from && a < open.to) a = open.from;
      if (b > open.from && b < open.to) b = open.to;
      const openIn = open.from >= a && open.to <= b;
      const closeIn = close.from >= a && close.to <= b;
      if (openIn && !closeIn) b = close.to;
      else if (closeIn && !openIn) a = open.from;
    }
    again = a !== was || b !== then;
  }
  return [a, b];
}

// Put round `from..to` (the caret, where nothing is selected: round `words`; with no words, at the end of what is selected).
function putRound(card, open, close, words, display, from, to) {
  const [a, b] = balanced(display, from, to);
  const start = OPEN + encodeId(add(card, open, close));
  return words === null ? { from: b, to: b, text: start + CLOSE } : { from: a, to: b, text: start + (display.slice(a, b) || words) + CLOSE };
}

// The one element some texts open and close (`<a href="#">`, `</a>`), as a decoration of the card has it; null for anything else.
function elementOf(markup, before, after) {
  const box = markup.parse(`${before}${after}`);
  const only = box.childNodes.length === 1 && box.firstChild.nodeType === 1 && !box.firstChild.childNodes.length ? box.firstChild : null;
  if (!only || only.tagName === "BR") return null;
  const tag = only.tagName.toLowerCase();
  return { open: openTag(tag, Object.fromEntries([...only.attributes].map((one) => [one.name, one.value]))), close: `</${tag}>` };
}

export const textmarks = {
  markuptext: ({ core }) => {
    // Each card's numbering of its decorations, and the markup it last showed (kept while it is the markup the field itself
    // made, so the numbers stay): by the card's key.
    const cards = new Map();
    const cardOf = (desc) => {
      const key = desc.place || desc.key || "";
      if (!cards.has(key)) cards.set(key, { decos: new Map(), next: 1, markup: null, display: "" });
      return cards.get(key);
    };
    const known = (desc) => (Array.isArray(desc.params.decorations) ? desc.params.decorations : []).filter((one) => one && typeof one.tag === "string" && /^[a-z][a-z0-9]*$/.test(one.tag));
    const wordsOf = (desc) => core.t(desc.params.words || "mu.vtype.text");
    return {
      breaks: true,
      display(desc) {
        const card = cardOf(desc);
        const markup = String(desc.value ?? "");
        if (card.markup !== markup) Object.assign(card, { markup, display: expand(core.markup.parse(markup), card) });
        return card.display;
      },
      store(display, desc) {
        const card = cardOf(desc);
        return Object.assign(card, { markup: toMarkup(display, card), display }).markup;
      },
      // A decoration: a mark from its handle to its end, nested as the decorations are; the handle (its first character)
      // shows the decoration's icon, and the handle's number goes with it.
      marks(display, desc) {
        const card = cardOf(desc);
        const named = new Map(known(desc).map((one) => [one.tag, one]));
        return pairsOf(display).map(({ open, close }) => {
          const said = card.decos.get(open.id)?.open || "<span>";
          const tag = tagOf(said);
          const icon = /\bbi-([a-z0-9-]+)/.exec(said)?.[1] || named.get(tag)?.icon || "braces";
          return { from: open.from, to: close.to, grip: [open.from, open.from + 1], atom: [open.from, open.to], icon, title: named.get(tag)?.title ? core.t(named.get(tag).title) : tag, tag };
        });
      },
      copy: (desc) => String(desc.value ?? ""),
      tools(desc) {
        const card = cardOf(desc);
        return known(desc).filter((one) => one.tool !== false).map((one) => ({
          key: one.tag,
          icon: one.icon || "braces",
          title: one.title ? core.t(one.title) : one.tag,
          wrap: (display, from, to) => putRound(card, openTag(one.tag, one.attrs), `</${one.tag}>`, wordsOf(desc), display, from, to),
        }));
      },
      wrap(desc, { before, after, words }) {
        const made = elementOf(core.markup, before, after);
        if (!made) return null;
        return (display, from, to) => putRound(cardOf(desc), made.open, made.close, words, display, from, to);
      },
    };
  },
};
