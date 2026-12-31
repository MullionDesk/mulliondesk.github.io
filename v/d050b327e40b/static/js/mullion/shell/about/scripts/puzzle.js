/* The pane puzzle's rules: a window divided as Mullion divides one, to be put back as the sample is, by what Mullion's
 * windows are arranged by: a divider moved, a pane put beside another, two changed round.
 *
 * A division is { id, dir: "row" | "col", at, a, b } -- `at` twelfths of it are a's -- and a pane { id, color }.
 * Nothing here draws. */
import { LOGO } from "./logo.js";

export const STEPS = 12;
export const OPEN = "open"; // what is behind the window shows through
const [LEAST, MOST] = [1, 11];
const THIN = 0.1; // of the board: a pane thinner than this is hard to take hold of

const row = (at, a, b) => ({ dir: "row", at, a, b });
const col = (at, a, b) => ({ dir: "col", at, a, b });
const [blue, violet, pink, green, amber, red] = ["#5b8edd", "#917edd", "#f77dc4", "#3fb8a6", "#f0b04d", "#ee7468"];

// What is to be made, and how much of it is undone at the start: dividers moved, panes changed round, panes put
// beside another. Each stage brings in one thing.
export const STAGES = [
  { target: row(4, blue, col(7, violet, pink)), slide: 2, swap: 0, place: 0 },
  { target: col(4, row(8, blue, green), row(5, amber, violet)), slide: 1, swap: 2, place: 0 },
  { target: row(5, col(8, green, red), col(4, violet, amber)), slide: 1, swap: 0, place: 1 },
  { target: col(3, amber, row(7, col(5, blue, pink), col(8, row(6, green, violet), red))), slide: 1, swap: 1, place: 2 },
  // The icon itself.
  {
    target: row(3, col(5, LOGO.leftTop, LOGO.leftFoot), row(8, col(2, OPEN, col(8, LOGO.middle, OPEN)), col(5, LOGO.rightTop, LOGO.rightFoot))),
    slide: 2, swap: 2, place: 2,
  },
];

export const copyOf = (node, id = "p") => (typeof node === "string" ? { id, color: node }
  : node.dir ? { ...node, id: node.id || id, a: copyOf(node.a, `${id}a`), b: copyOf(node.b, `${id}b`) } : { ...node });

/** Where everything is, in a square 1 wide: the panes, and the dividers between them. */
export function layOut(tree) {
  const panes = [];
  const dividers = [];
  const walk = (node, x, y, w, h) => {
    if (!node.dir) return void panes.push({ id: node.id, color: node.color, x, y, w, h });
    const part = node.at / STEPS;
    const whole = { x, y, w, h };
    if (node.dir === "row") {
      dividers.push({ id: node.id, dir: "row", at: node.at, whole, x: x + w * part, y, w: 0, h });
      walk(node.a, x, y, w * part, h);
      walk(node.b, x + w * part, y, w * (1 - part), h);
    } else {
      dividers.push({ id: node.id, dir: "col", at: node.at, whole, x, y: y + h * part, w, h: 0 });
      walk(node.a, x, y, w, h * part);
      walk(node.b, x, y + h * part, w, h * (1 - part));
    }
  };
  walk(tree, 0, 0, 1, 1);
  return { panes, dividers };
}

/** The ids of the panes that are as the sample has them: the place, the size and the colour. */
export function litOf(tree, target) {
  const wanted = layOut(target).panes;
  const same = (one, other) => one.color === other.color && ["x", "y", "w", "h"].every((key) => Math.abs(one[key] - other[key]) < 1e-6);
  return new Set(layOut(tree).panes.filter((one) => wanted.some((other) => same(one, other))).map((one) => one.id));
}

export const isDone = (tree, target) => litOf(tree, target).size === layOut(tree).panes.length;

// The part with this id, and what it is in: { node, parent, side }.
function find(tree, id, parent = null, side = "") {
  if (tree.id === id) return { node: tree, parent, side };
  return tree.dir ? find(tree.a, id, tree, "a") || find(tree.b, id, tree, "b") : null;
}

// Each of these gives the tree as it is after it (the top of it may be another part).

export function slide(tree, id, at) {
  find(tree, id).node.at = Math.max(LEAST, Math.min(MOST, Math.round(at)));
  return tree;
}

export function swap(tree, one, other) {
  const [a, b] = [find(tree, one), find(tree, other)];
  a.parent[a.side] = b.node;
  b.parent[b.side] = a.node;
  return tree;
}

/** A pane put beside another, `side` of it: what it leaves goes to its neighbour, and the two share the other's half and half. */
export function place(tree, id, beside, side) {
  const { node, parent, side: was } = find(tree, id);
  const stays = parent[was === "a" ? "b" : "a"];
  const above = find(tree, parent.id);
  if (above.parent) above.parent[above.side] = stays;
  else tree = stays;
  const to = find(tree, beside);
  const first = side === "left" || side === "up";
  // (The division it was in is the one it makes: there is always one fewer than there are panes.)
  const made = { id: parent.id, dir: side === "left" || side === "right" ? "row" : "col", at: STEPS / 2, a: first ? node : to.node, b: first ? to.node : node };
  if (!to.parent) return made;
  to.parent[to.side] = made;
  return tree;
}

/** What a move does: { slide: divider, at } | { swap: [pane, pane] } | { place: pane, beside: pane, side }. */
export const play = (tree, move) => (move.slide ? slide(tree, move.slide, move.at) : move.swap ? swap(tree, ...move.swap) : place(tree, move.place, move.beside, move.side));

/** A stage as it starts: the sample out of order, no pane of it too thin, and `way`, the moves that put it right. */
export function begin(stage, random = Math.random) {
  for (;;) {
    const made = scramble(stage, random);
    if (made && !isDone(made.tree, made.target) && layOut(made.tree).panes.every((one) => Math.min(one.w, one.h) >= THIN)) return made;
  }
}

function scramble(stage, random) {
  const target = copyOf(stage.target);
  let tree = copyOf(target);
  const way = [];
  const pick = (list) => list.splice(Math.floor(random() * list.length), 1)[0];
  const divisions = (node) => (node.dir ? [node, ...divisions(node.a), ...divisions(node.b)] : []);
  const free = new Set(divisions(tree).map((one) => one.id));
  for (let i = 0; i < stage.place; i++) {
    // One of two that lie side by side alone: put beside the other again, it is where it was.
    const pairs = divisions(tree).filter((one) => free.has(one.id) && !one.a.dir && !one.b.dir);
    if (!pairs.length) return null;
    const pair = pick(pairs);
    free.delete(pair.id);
    const [goes, stays] = random() < 0.5 ? [pair.a, pair.b] : [pair.b, pair.a];
    if (pair.at !== STEPS / 2) way.unshift({ slide: pair.id, at: pair.at });
    way.unshift({ place: goes.id, beside: stays.id, side: pair.dir === "row" ? (goes === pair.a ? "left" : "right") : goes === pair.a ? "up" : "down" });
    const others = layOut(tree).panes.filter((one) => one.id !== goes.id && one.id !== stays.id);
    tree = place(tree, goes.id, pick(others).id, pick(["left", "right", "up", "down"]));
  }
  const left = divisions(tree).filter((one) => free.has(one.id));
  for (let i = 0; i < stage.slide && left.length; i++) {
    const one = pick(left);
    way.unshift({ slide: one.id, at: one.at });
    // Far enough off to be seen.
    one.at = pick([3, 4, 5, 6, 7, 8, 9].filter((at) => Math.abs(at - one.at) > 1));
  }
  // Panes changed round in a ring: one of n + 1 takes n changes.
  if (stage.swap) {
    const panes = layOut(tree).panes.filter((one) => one.color !== OPEN);
    const first = pick(panes).id;
    for (let i = 0; i < stage.swap; i++) {
      const other = pick(panes).id;
      way.unshift({ swap: [first, other] });
      tree = swap(tree, first, other);
    }
  }
  return { tree, target, way };
}
