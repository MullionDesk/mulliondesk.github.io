/* A grip used by clicking instead of dragging (the app setting `gripClick`): the click begins the same move a drag
 * would (guides on the places it can go), and the next click on one of those places is the drop. This is only the
 * waiting -- one at a time, put back by a click anywhere else, by Escape, or by the same grip again. What a grip
 * carries, where it may go and what it does there stay with whoever owns the drag (portdrag, frames, controls). */
import { Element, window } from "./deps.js";
import { viewHooks } from "./view.js";

// Whether a click on a grip does anything (the setting); a drag always does.
export const clickEnabled = () => viewHooks.gripClick() !== false;

// Another grip pressed while waiting is not "elsewhere": it starts (or puts back) its own move.
const HANDLES = ".mu-port-grip, .mu-drag-handle, .mu-cardgrid-handle";

let active = null; // { handle, cancel, off, session }

export const clickArmed = (handle) => Boolean(active && active.handle === handle);

// Wait for the click that answers. `keep`: a selector for what a click may land on without putting the move
// back (its guides); `stay`: which of those only change what is asked, and the waiting goes on; `after`: a click on it ends the waiting by itself, once whoever it is for has had it
// (a guide that does not end the move itself); `alive`: whether there is still something to answer (by default,
// the handle is still on the page); `cancel`: what puts the move back (called when it is ended from
// here, not when the owner ends it -- see disarmClick).
export function armClick({ handle, keep, cancel, stay = "", after = false, alive = () => handle.isConnected }) {
  endClick();
  const session = {};
  const keeps = `${keep}, ${HANDLES}`;
  const away = (event) => {
    if (active !== session.state) return;
    // Drawn again since (the grip is another element now): nothing is waiting for an answer any more.
    if (!alive()) return endClick();
    const target = event.target;
    if (target instanceof Element && target.closest(keeps)) {
      if (after && !target.closest(HANDLES) && !(stay && target.closest(stay))) setTimeout(() => active === session.state && endClick());
      return;
    }
    // A click that puts it back does nothing else.
    event.preventDefault();
    event.stopPropagation();
    endClick();
  };
  const escape = (event) => {
    if (event.key !== "Escape" || active !== session.state) return;
    event.stopPropagation();
    event.preventDefault();
    endClick();
  };
  window.addEventListener("click", away, true);
  window.addEventListener("keydown", escape, true);
  handle.classList.add("is-armed");
  session.state = active = {
    handle,
    cancel,
    off() {
      window.removeEventListener("click", away, true);
      window.removeEventListener("keydown", escape, true);
      handle.classList.remove("is-armed");
    },
  };
}

// The owner ended the move itself (a guide took it): nothing to put back.
export function disarmClick() {
  if (!active) return;
  const done = active;
  active = null;
  done.off();
}

// Put back: whoever armed it is told, and ends its own move.
export function endClick() {
  if (!active) return;
  const done = active;
  active = null;
  done.off();
  if (done.cancel) done.cancel();
}
