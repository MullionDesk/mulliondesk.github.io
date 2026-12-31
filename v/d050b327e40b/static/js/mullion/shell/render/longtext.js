/* longtext: a long text put into a textarea nobody types in, while the person types somewhere else (a link's or a share's
 * other end).
 *
 * A browser lays the whole text of a textarea out again when it is given a new one, however little of it changed: some 80 to
 * 200 ms at 200 KB, for each textarea that shows it, with the page held meanwhile. (Only what is typed into it is laid out
 * by its line.) So a text that was measured to take long is put in when the hand has rested, and one textarea at a time, so
 * that a key pressed meanwhile waits for one of them at most. Everything else is drawn at the pause meanwhile, and what is kept
 * (the property) was written at the key.
 *
 * A textarea that is behind is never worked with: a press in its window, or the focus coming to it, puts its text in first
 * (`catchUpAt`, items.js handMoves); written into while behind, it would write the old text back through a share. */
const LONG = 10000; // characters: a shorter text is always put in at once
const LAID_MOST = 16; // ms: a text laid out within a frame follows every key
const REST = 800; // ms without a key

let typedAt = -Infinity;
let timer = 0;
const costs = new WeakMap(); // textarea -> ms its last long text took to be laid out
const waiting = new Map(); // textarea -> { text, after }

// A key was typed into a control (items.js deferRedraw).
export function noteTyped() {
  typedAt = performance.now();
}

// Whether a text waits: nothing is drawn as it is typed then (items.js), as the end that shows it is behind anyway.
export const textsWait = () => waiting.size > 0;

// The typing is over for another reason (an undo, another layout, for which the windows are made anew): nothing waits any more.
export function endTyping() {
  typedAt = -Infinity;
  for (const [area, { text }] of waiting) area.value = text;
  waiting.clear();
}

// `after`: what is drawn from the textarea's text, run once a text that had to wait is in.
export function putText(area, given, after = null) {
  // (As the textarea keeps it: compared with another, its text would be put in again at every redraw.)
  const text = given.includes("\r") ? given.replace(/\r\n?/g, "\n") : given;
  if (area.value === text) {
    waiting.delete(area);
    return;
  }
  const slow = text.length >= LONG && (costs.get(area) ?? Infinity) > LAID_MOST;
  if (slow && performance.now() - typedAt < REST) {
    waiting.set(area, { text, after });
    if (!timer) timer = setTimeout(putNext, REST);
    return;
  }
  waiting.delete(area);
  lay(area, text);
}

export function catchUp(area) {
  const late = waiting.get(area);
  if (!late) return;
  waiting.delete(area);
  // Given a new text, a textarea puts its caret at the end.
  const { selectionStart, selectionEnd, selectionDirection } = area;
  lay(area, late.text);
  area.setSelectionRange(selectionStart, selectionEnd, selectionDirection);
  if (late.after) late.after();
}

function lay(area, text) {
  if (text.length < LONG) {
    area.value = text;
    return;
  }
  // (Read before too: what else waits to be laid out is not this text's.)
  const shown = area.clientHeight > 0;
  const began = performance.now();
  area.value = text;
  if (shown && area.clientHeight > 0) costs.set(area, performance.now() - began);
}

function putNext() {
  const rest = REST - (performance.now() - typedAt);
  timer = rest > 0 ? setTimeout(putNext, rest) : 0;
  if (timer) return;
  const [area] = waiting.keys();
  if (!area) return;
  catchUp(area);
  // (A key that came meanwhile is heard before the next.)
  if (waiting.size) timer = setTimeout(putNext, 30);
}

// Those in the window `target` is in.
export function catchUpAt(target) {
  for (const area of [...waiting.keys()]) if ((area.closest(".mu-window") || area).contains(target)) catchUp(area);
}
