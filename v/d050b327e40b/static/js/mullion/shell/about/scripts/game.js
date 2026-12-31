/* The pane puzzle on the shell's canvas (its rules: puzzle.js). It is played as Mullion's windows are arranged, and looks
 * so (shell/static/css/mullion.css: .mu-titlebar, .mu-seg, .mu-resize-overlay, .mu-guide): a divider is dragged, with the
 * percentages it stops at; a window is carried by its grip -- or, where the setting has it, its grip is clicked -- onto a
 * guide of another. A window that is as in the sample is lit; when all are, the next stage comes, and after the last the
 * icon it was. */
import { drawLogo } from "./logo.js";
import { STAGES, STEPS, OPEN, begin, copyOf, isDone, layOut, litOf, place, slide, swap } from "./puzzle.js";

// The words (about.js initialize).
let t;
export const speak = (words) => { t = words; };

const SEAM = 6; // px between two windows
const REACH = 7; // px either side of a divider that take it
const GRIP = 20; // px of a bar that are its grip
const CLEARED = 1000; // ms the finished stage is shown
const TURNED = 900; // ms the last one takes to become the icon

function start(state, index) {
  const { tree, target, way } = begin(STAGES[index]);
  Object.assign(state, { index, tree, target, way, par: way.length, first: copyOf(tree), moves: 0, phase: "play", drag: null, over: null, shown: new Map() });
  state.wanted = layOut(target).panes;
}

const newGame = (state) => {
  state.total = { moves: 0, par: 0 };
  start(state, 0);
};

// Where things go in the room there is: the sample beside the board with the words under it, or above the board with the
// stage beside it and what can be done under the board.
function placesOf({ width, height }, line) {
  const gap = 16;
  if (width > height * 1.15) {
    const side = Math.max(120, Math.min(width * 0.32, height * 0.55));
    const size = Math.max(40, Math.min(height - gap * 2, width - side - gap * 3));
    const left = Math.max(gap, (width - size - side - gap) / 2);
    const top = (height - size) / 2;
    const sample = Math.min(side, size * 0.5);
    return { sample: { x: left, y: top, size: sample }, words: { x: left, y: top + sample + 14, width: side }, board: { x: left + side + gap, y: top, size } };
  }
  const size = Math.max(40, Math.min(width - gap * 2, (height - gap * 3 - line * 3) / 1.42));
  const sample = size * 0.42;
  const left = (width - size) / 2;
  const top = Math.max(gap, (height - size - sample - gap * 2 - line * 3) / 2);
  return { sample: { x: left, y: top, size: sample }, words: { x: left + sample + gap, y: top, width: size - sample - gap }, hints: { x: left, y: top + sample + size + gap * 2, width: size }, board: { x: left, y: top + sample + gap, size } };
}

const within = ({ x, y, w, h }, px, py) => px >= x && px < x + w && py >= y && py < y + h;
const scaled = (one, { x, y, size }) => ({ ...one, x: x + one.x * size, y: y + one.y * size, w: one.w * size, h: one.h * size });
// A window's frame in the place it has, the divider's room taken off; its bar.
const frameOf = (one, seam = SEAM) => ({ x: one.x + seam / 2, y: one.y + seam / 2, w: Math.max(2, one.w - seam), h: Math.max(2, one.h - seam) });
// (Of a low window most is its bar, as of a folded one: there is still a grip to take.)
const barOf = (frame, theme) => ({ ...frame, h: Math.min(theme.fontSize * 1.85, Math.max(frame.h * 0.5, Math.min(frame.h, 16))) });

/** Where a window's guides are, as the shell's are: a side each, and the middle to change round. */
export function guidesOf({ x, y, w, h }) {
  const pill = Math.min(w * 0.4, 96);
  return [
    { side: "up", x: x + w * 0.28, y: y + 4, w: w * 0.44, h: h * 0.28 },
    { side: "down", x: x + w * 0.28, y: y + h * 0.72 - 4, w: w * 0.44, h: h * 0.28 },
    { side: "left", x: x + 4, y: y + h * 0.28, w: w * 0.28, h: h * 0.44 },
    { side: "right", x: x + w * 0.72 - 4, y: y + h * 0.28, w: w * 0.28, h: h * 0.44 },
    { side: "swap", x: x + (w - pill) / 2, y: y + h / 2 - Math.min(16, h * 0.18), w: pill, h: Math.min(32, h * 0.36) },
  ];
}

// Text in lines no wider than there is room: broken between words, and anywhere in Japanese.
function linesOf(g, text, width) {
  const lines = [""];
  for (const part of text.match(/[\w'’-]+[ ,.:]*|./gu) || []) {
    if (lines.at(-1) && g.measureText(lines.at(-1) + part.trimEnd()).width > width) lines.push("");
    lines[lines.length - 1] += part;
  }
  return lines;
}

// ---- drawing ----

const fill = (g, color, alpha, draw) => {
  g.save();
  g.globalAlpha *= alpha;
  g.fillStyle = color;
  draw();
  g.restore();
};
const box = (g, { x, y, w, h }, corners) => {
  g.beginPath();
  g.roundRect(x, y, w, h, corners);
};

// Each colour its own mark, so that two alike can be told apart unlit.
function drawMark(g, color, colors, x, y, r) {
  const kind = colors.indexOf(color);
  g.beginPath();
  if (kind === 0) g.arc(x, y, r, 0, Math.PI * 2);
  else {
    const [corners, turned] = [[3, -90], [4, -45], [4, 0], [6, 0], [3, 90]][kind - 1] || [8, 0];
    for (let i = 0; i < corners; i++) {
      const a = ((turned + (360 / corners) * i) * Math.PI) / 180;
      g[i ? "lineTo" : "moveTo"](x + Math.cos(a) * r, y + Math.sin(a) * r);
    }
    g.closePath();
  }
  g.fill();
}

// What a window shows: its colour and mark, all of it lit or not. One that is open shows what is behind.
function drawPane(g, theme, colors, color, frame, light, corners) {
  const { x, y, w, h } = frame;
  if (color === OPEN) return;
  fill(g, color, 0.25 + 0.75 * light, () => { box(g, frame, corners); g.fill(); });
  fill(g, "#ffffff", 0.45 + 0.45 * light, () => drawMark(g, color, colors, x + w / 2, y + h / 2, Math.min(9, w * 0.25, h * 0.25)));
}

function drawFrame(g, theme, frame, corners, color = theme.border) {
  g.strokeStyle = color;
  g.lineWidth = 1;
  box(g, { x: frame.x + 0.5, y: frame.y + 0.5, w: frame.w - 1, h: frame.h - 1 }, corners);
  g.stroke();
}

function drawBar(g, theme, colors, color, bar, corners) {
  fill(g, theme.bg, 1, () => { box(g, bar, corners); g.fill(); });
  fill(g, theme.accent, 0.18, () => { box(g, bar, corners); g.fill(); });
  // The grip: two rows of dots.
  const step = Math.min(3.2, bar.h / 7);
  fill(g, theme.muted, 1, () => {
    for (let i = 0; i < 10; i++) g.fillRect(bar.x + 7 + (i % 2) * 3.4, bar.y + bar.h / 2 + (Math.floor(i / 2) - 2) * step - 0.8, 1.7, 1.7);
  });
  // Its icon in the middle, where there is room beside the grip.
  if (color !== OPEN && bar.w > GRIP * 2 + 12) fill(g, color, 1, () => drawMark(g, color, colors, bar.x + bar.w / 2, bar.y + bar.h / 2, Math.min(5, bar.h * 0.25)));
}

function drawWindow(g, theme, colors, one, frame, light) {
  const bar = barOf(frame, theme);
  drawPane(g, theme, colors, one.color, { x: frame.x, y: frame.y + bar.h, w: frame.w, h: frame.h - bar.h }, light, [0, 0, 5, 5]);
  drawBar(g, theme, colors, one.color, bar, [5, 5, 0, 0]);
  drawFrame(g, theme, frame, 5);
}

const ARROWS = { up: 0, right: 90, down: 180, left: 270 };
function drawArrow(g, x, y, turned, size) {
  g.save();
  g.translate(x, y);
  g.rotate((turned * Math.PI) / 180);
  g.beginPath();
  g.moveTo(0, size);
  g.lineTo(0, -size);
  g.moveTo(-size * 0.6, -size * 0.4);
  g.lineTo(0, -size);
  g.lineTo(size * 0.6, -size * 0.4);
  g.stroke();
  g.restore();
}

function drawGuides(surface, g, theme, frame, over) {
  fill(g, theme.bg, 0.7, () => { box(g, frame, 5); g.fill(); });
  fill(g, theme.accent, 0.1, () => { box(g, frame, 5); g.fill(); });
  for (const guide of guidesOf(frame)) {
    const on = guide.side === over;
    const corners = guide.side === "swap" ? guide.h / 2 : 5;
    const { x, y, w, h } = guide;
    g.save();
    fill(g, theme.bg, 0.85, () => { box(g, guide, corners); g.fill(); });
    fill(g, theme.accent, on ? 0.45 : 0.14, () => { box(g, guide, corners); g.fill(); });
    g.strokeStyle = theme.accent;
    g.lineWidth = 2;
    if (!on) g.setLineDash([5, 3]);
    box(g, { x: x + 1, y: y + 1, w: w - 2, h: h - 2 }, corners);
    g.stroke();
    g.setLineDash([]);
    g.strokeStyle = on ? theme.fg : theme.accent;
    g.fillStyle = g.strokeStyle;
    g.lineWidth = 1.3;
    const size = Math.min(5, h * 0.25, w * 0.25);
    if (guide.side !== "swap") drawArrow(g, x + w / 2, y + h / 2, ARROWS[guide.side], size);
    else {
      const word = t("about.game.swap");
      g.font = `${theme.fontSize * 0.9}px ${theme.sans}`;
      const wide = g.measureText(word).width;
      const said = wide + size * 2 + 22 <= w;
      const at = said ? x + (w - wide - size * 2 - 6) / 2 + size : x + w / 2;
      drawArrow(g, at, y + h / 2 - 3, ARROWS.right, size);
      drawArrow(g, at, y + h / 2 + 3, ARROWS.left, size);
      if (said) {
        g.textAlign = "left";
        g.textBaseline = "middle";
        g.fillText(word, at + size + 6, y + h / 2);
      }
    }
    g.restore();
  }
}

// The divider the pointer has, lit; while it is moved, where it stops and how much each side has.
function drawDivider(g, theme, divider, board, moving) {
  const at = scaled(divider, board);
  const whole = scaled(divider.whole, board);
  const across = divider.dir === "row";
  if (moving) {
    fill(g, theme.accent, 0.08, () => g.fillRect(whole.x, whole.y, whole.w, whole.h));
    g.save();
    g.strokeStyle = theme.accent;
    g.fillStyle = theme.accent;
    g.font = `${theme.fontSize * 0.72}px ${theme.mono}`;
    g.textAlign = "left";
    g.textBaseline = "top";
    g.setLineDash([3, 3]);
    g.lineWidth = 1;
    for (const part of [0.25, 0.5, 0.75]) {
      const on = part * STEPS === divider.at;
      const [x, y] = across ? [whole.x + whole.w * part, whole.y] : [whole.x, whole.y + whole.h * part];
      if (!on) {
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(across ? x : x + whole.w, across ? y + whole.h : y);
        g.stroke();
      }
      g.fillStyle = on ? theme.fg : theme.accent;
      g.fillText(`${part * 100}%`, across ? x + 5 : x + 34, across ? y + 32 : y + 5);
    }
    g.restore();
  }
  g.fillStyle = theme.accent;
  box(g, across ? { x: at.x - SEAM / 2, y: at.y, w: SEAM, h: at.h } : { x: at.x, y: at.y - SEAM / 2, w: at.w, h: SEAM }, 3);
  g.fill();
  if (!moving) return;
  const first = Math.round((divider.at / STEPS) * 100);
  const text = `${first}% / ${100 - first}%`;
  g.font = `${theme.fontSize * 0.85}px ${theme.mono}`;
  const wide = g.measureText(text).width + 12;
  const [x, y] = [at.x + at.w / 2, at.y + at.h / 2];
  box(g, { x: x - wide / 2, y: y - 9, w: wide, h: 18 }, 9);
  g.fill();
  g.fillStyle = theme.bg;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(text, x, y + 0.5);
}

// Moves what is shown a step on towards what is; whether it is there.
function settle(state, panes, lit, now) {
  const step = state.drag?.kind === "divider" ? 1 : 1 - Math.exp(-(now - (state.last || now)) / 70);
  let still = true;
  for (const one of panes) {
    const goal = { x: one.x, y: one.y, w: one.w, h: one.h, light: lit.has(one.id) ? 1 : 0 };
    const at = state.shown.get(one.id) || { ...goal, light: 0 };
    for (const key of Object.keys(goal)) {
      const left = goal[key] - at[key];
      if (Math.abs(left) < 0.002) at[key] = goal[key];
      else {
        at[key] += left * step;
        still = false;
      }
    }
    state.shown.set(one.id, at);
  }
  return still;
}

function drawWords(surface, g, theme, state, { words, hints }) {
  const small = theme.fontSize;
  let { x, y: top, width } = words;
  const say = (text, { size = small, color = theme.fg, weight = 400, after = 6 } = {}) => {
    g.font = `${weight} ${size}px ${theme.sans}`;
    g.fillStyle = color;
    for (const line of linesOf(g, text, width)) {
      g.fillText(line, x, top);
      top += size * 1.4;
    }
    top += after;
  };
  g.textAlign = "left";
  g.textBaseline = "top";
  say(t("about.game.stage", { at: state.index + 1, all: STAGES.length }), { size: small * 1.25, weight: 600 });
  say(t("about.game.moves", { moves: state.moves, par: state.par }), { after: 12 });
  if (hints) ({ x, y: top, width } = hints);
  say(t("about.game.slide"), { color: theme.muted });
  say(t(surface.gripClick ? "about.game.moveClick" : "about.game.move"), { color: theme.muted });
}

function drawSample(g, theme, state, place, alpha = 1) {
  const colors = colorsOf(state);
  g.save();
  g.globalAlpha = alpha;
  for (const one of state.wanted) {
    const frame = frameOf(scaled(one, place), 3);
    drawPane(g, theme, colors, one.color, frame, 1, 3);
    if (one.color === OPEN) drawFrame(g, theme, frame, 3);
  }
  g.restore();
}

function drawEnd(surface, g, theme, state, now) {
  const { width, height } = surface.size;
  const past = Math.min(1, (now - state.since) / TURNED);
  const size = Math.max(48, Math.min(width * 0.5, height * 0.5, 260));
  const small = theme.fontSize;
  const [left, top] = [(width - size) / 2, Math.max(8, (height - size - small * 5) / 2)];
  drawSample(g, theme, state, { x: left, y: top, size }, 1 - past);
  g.globalAlpha = past;
  drawLogo(g, left, top, size);
  g.textAlign = "center";
  g.textBaseline = "top";
  g.fillStyle = theme.fg;
  g.font = `600 ${small * 1.6}px ${theme.sans}`;
  g.fillText(t("about.game.done"), width / 2, top + size + small);
  g.font = `${small}px ${theme.sans}`;
  g.fillStyle = theme.muted;
  g.fillText(t("about.game.moves", state.total), width / 2, top + size + small * 3.4);
  g.globalAlpha = 1;
  return past === 1;
}

const colorsOf = (state) => state.wanted.map((one) => one.color).filter((color) => color !== OPEN);
// The window on its way: carried past its first pixels, or waiting for a guide to be clicked.
const carried = (state) => (state.drag?.kind === "grip" && (state.drag.moved || state.drag.waits) ? state.drag : null);

function draw(surface) {
  const state = surface.game;
  const { width, height, ratio } = surface.size;
  const theme = surface.theme();
  const g = surface.canvas.getContext("2d");
  const now = performance.now();
  g.setTransform(ratio, 0, 0, ratio, 0, 0);
  g.clearRect(0, 0, width, height);
  g.globalAlpha = 1;

  if (state.phase === "clear" && now - state.since > CLEARED) {
    if (state.index + 1 < STAGES.length) start(state, state.index + 1);
    else Object.assign(state, { phase: "end", since: now });
  }
  const ended = state.phase === "end";
  surface.setTools([
    { key: "reset", verb: "reset", title: t("about.game.reset"), hidden: ended, run: () => { if (state.phase === "play") { Object.assign(state, { tree: copyOf(state.first), moves: 0, drag: null, over: null }); surface.requestDraw(); } } },
    { key: "start", verb: "start", title: t("about.game.again"), hidden: !ended, run: () => { newGame(state); surface.requestDraw(); } },
  ]);

  let still;
  if (ended) still = drawEnd(surface, g, theme, state, now);
  else {
    const { sample, board, ...texts } = placesOf(surface.size, theme.fontSize * 1.6);
    const { panes, dividers } = layOut(state.tree);
    const colors = colorsOf(state);
    Object.assign(state, { board, theme });
    still = settle(state, panes, litOf(state.tree, state.target), now) && state.phase === "play";
    drawSample(g, theme, state, sample);
    drawWords(surface, g, theme, state, texts);
    const held = carried(state);
    for (const one of panes) {
      const at = state.shown.get(one.id);
      const frame = frameOf(scaled(at, board));
      g.save();
      if (held?.id === one.id) g.globalAlpha = 0.45;
      drawWindow(g, theme, colors, one, frame, at.light);
      g.restore();
      if (!held || held.id === one.id) continue;
      const over = held.guide?.id === one.id ? held.guide.side : "";
      drawGuides(surface, g, theme, frame, over);
      if (over) {
        g.strokeStyle = theme.accent;
        g.lineWidth = 2;
        box(g, { x: frame.x + 1, y: frame.y + 1, w: frame.w - 2, h: frame.h - 2 }, 5);
        g.stroke();
      }
    }
    const lit = state.phase !== "play" || held ? null : state.drag?.kind === "divider" ? state.drag : state.over?.kind === "divider" ? state.over : null;
    const divider = lit && dividers.find((one) => one.id === lit.id);
    if (divider) drawDivider(g, theme, divider, board, state.drag?.kind === "divider");
    if (held && !held.waits) {
      // What goes with the pointer is its bar, held where it was taken.
      const one = panes.find((pane) => pane.id === held.id);
      const bar = barOf(frameOf(scaled(one, board)), theme);
      const ghost = { ...bar, x: held.x - (held.fromX - bar.x), y: held.y - (held.fromY - bar.y) };
      g.save();
      g.globalAlpha = 0.85;
      drawBar(g, theme, colors, one.color, ghost, 5);
      drawFrame(g, theme, ghost, 5, theme.accent);
      g.restore();
    }
  }
  state.last = still ? 0 : now;
  if (!still && !state.waiting) {
    state.waiting = true;
    surface.nextFrame(() => {
      state.waiting = false;
      if (surface.game === state) draw(surface);
    });
  }
}

// ---- the pointer ----

const frames = (state) => layOut(state.tree).panes.map((one) => ({ id: one.id, frame: frameOf(scaled(one, state.board)) }));

// What is under the pointer: a window's grip, or the nearest divider in reach.
function under(state, x, y) {
  if (!state.board) return null;
  const grip = frames(state).find((one) => within({ ...barOf(one.frame, state.theme), w: Math.min(GRIP, one.frame.w) }, x, y));
  if (grip) return { kind: "grip", id: grip.id };
  const near = layOut(state.tree).dividers.map((one) => {
    const at = scaled(one, state.board);
    const along = one.dir === "row" ? y >= at.y && y <= at.y + at.h : x >= at.x && x <= at.x + at.w;
    return { kind: "divider", id: one.id, dir: one.dir, off: along ? Math.abs(one.dir === "row" ? x - at.x : y - at.y) : Infinity };
  }).filter((one) => one.off <= REACH).sort((a, b) => a.off - b.off)[0];
  return near || null;
}

function guideAt(state, moving, x, y) {
  for (const { id, frame } of frames(state)) {
    if (id === moving) continue;
    const guide = guidesOf(frame).findLast((one) => within(one, x, y));
    if (guide) return { id, side: guide.side };
  }
  return null;
}

const cursorOf = (one, held) => (!one ? "" : one.kind === "grip" ? (held ? "grabbing" : "grab") : one.dir === "row" ? "col-resize" : "row-resize");

function moved(surface, state) {
  state.moves += 1;
  if (!isDone(state.tree, state.target)) return;
  state.total.moves += state.moves;
  state.total.par += state.par;
  Object.assign(state, { phase: "clear", since: performance.now(), over: null });
  surface.setCursor("");
}

function put(surface, state, id, guide) {
  state.tree = guide.side === "swap" ? swap(state.tree, id, guide.id) : place(state.tree, id, guide.id, guide.side);
  moved(surface, state);
}

function pointer(surface, { kind, x, y, button = 0 }) {
  const state = surface.game;
  if (state.phase !== "play") return;
  const { drag } = state;
  if (kind === "down" && button === 0) {
    if (drag?.waits) {
      // A guide takes it; anywhere else leaves it be.
      state.drag = null;
      const guide = guideAt(state, drag.id, x, y);
      if (guide) put(surface, state, drag.id, guide);
      state.over = null;
      surface.setCursor("");
      return surface.requestDraw();
    }
    const one = under(state, x, y);
    state.drag = one && { ...one, x, y, fromX: x, fromY: y, moved: false, guide: null, was: one.kind === "divider" ? layOut(state.tree).dividers.find((other) => other.id === one.id).at : 0 };
    surface.setCursor(cursorOf(one, true));
  } else if (kind === "move" && drag?.waits) {
    drag.guide = guideAt(state, drag.id, x, y);
    surface.setCursor(drag.guide ? "pointer" : "");
  } else if (kind === "move" && drag) {
    Object.assign(drag, { x, y, moved: drag.moved || Math.hypot(x - drag.fromX, y - drag.fromY) > 4 });
    if (!drag.moved) return;
    if (drag.kind === "divider") {
      const whole = scaled(layOut(state.tree).dividers.find((one) => one.id === drag.id).whole, state.board);
      slide(state.tree, drag.id, (drag.dir === "row" ? (x - whole.x) / whole.w : (y - whole.y) / whole.h) * STEPS);
    } else drag.guide = guideAt(state, drag.id, x, y);
  } else if (kind === "move") {
    const one = under(state, x, y);
    surface.setCursor(cursorOf(one, false));
    if (one?.id === state.over?.id && one?.kind === state.over?.kind) return;
    state.over = one;
  } else if (kind === "up" && drag && !drag.waits) {
    state.drag = null;
    if (drag.kind === "divider") {
      if (drag.moved && layOut(state.tree).dividers.find((one) => one.id === drag.id).at !== drag.was) moved(surface, state);
    } else if (drag.guide) put(surface, state, drag.id, drag.guide);
    else if (!drag.moved && surface.gripClick) state.drag = { ...drag, waits: true };
    if (state.phase === "play" && !state.drag) {
      state.over = under(state, x, y);
      surface.setCursor(cursorOf(state.over, false));
    }
  } else if (kind === "cancel" && drag && !drag.waits) leave(state);
  else if (kind === "leave" && !drag) state.over = null;
  else return;
  surface.requestDraw();
}

function leave(state) {
  const { drag } = state;
  if (drag.kind === "divider") slide(state.tree, drag.id, drag.was);
  state.drag = null;
}

export const puzzle = {
  attach(surface) {
    surface.game = {};
    newGame(surface.game);
  },
  draw,
  pointer,
  // Escape leaves what is on its way where it was.
  key(surface, { key }) {
    if (key !== "Escape" || !surface.game.drag) return false;
    leave(surface.game);
    surface.setCursor("");
    surface.requestDraw();
    return true;
  },
};
