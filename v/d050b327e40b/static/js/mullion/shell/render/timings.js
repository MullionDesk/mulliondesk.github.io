/* What the shell's own work on the page takes, by name, while the performance recorder listens (perf.js); called straight
 * through otherwise. Work done inside other work is counted once, under its own name. */
import { window } from "./deps.js";

let listener = null;
const open = [];

/** `fn()`, its time told under `name`. */
export function timed(name, fn) {
  if (!listener) return fn();
  const one = { name, from: window.performance.now(), inner: 0 };
  open.push(one);
  try {
    return fn();
  } finally {
    open.splice(open.indexOf(one));
    const ms = window.performance.now() - one.from;
    if (open.length) open[open.length - 1].inner += ms;
    listener?.(name, Math.max(0, ms - one.inner));
  }
}

export function listenTimings(fn) {
  listener = fn;
}
