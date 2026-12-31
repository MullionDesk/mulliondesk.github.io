/* What a control that draws its own body (`dom` in its declaration) may do outside that body,
 * through the shell (plugins/docsviewer/docs/archive/single-dom-module-proposal.md, stage 6): hear an event of the page,
 * follow the pointer for the length of a drag, and open a menu under a button. The shell's own: no plugin
 * runs in the page. */
import { document, window, t } from "./deps.js";
import { openPopup, closeHint } from "./view.js";
import { paintPager, partPager } from "./controls.js";

/** Hears `type` on the page (the document) until the returned function is called. */
export function listenPage(type, fn, { capture = false } = {}) {
  if (!document || typeof document.addEventListener !== "function") return () => {};
  document.addEventListener(type, fn, capture);
  return () => document.removeEventListener(type, fn, capture);
}

/** Whether a text is being typed into on the page now: a field that takes text has the focus. */
export function typingNow() {
  const el = document?.activeElement;
  if (!el) return false;
  if (el.isContentEditable) return true;
  if (el.tagName === "TEXTAREA") return !el.readOnly;
  return el.tagName === "INPUT" && !el.readOnly && !["button", "checkbox", "radio", "range", "color", "file", "submit", "reset"].includes(el.type);
}

/** Leaves the field that is being typed in, which is how what was typed there is taken. */
export function leaveField() {
  document?.activeElement?.blur?.();
}

/** Closes the page. A browser does so only with one that a link or a program opened by itself; else nothing happens. */
export function closePage() {
  window?.close?.();
}

/** Calls `fn` each time the page comes back into sight (its tab chosen again), until the returned function is called. */
export function onPageShown(fn) {
  return listenPage("visibilitychange", () => document.visibilityState === "visible" && fn());
}

/** Calls `fn` when the page is about to go (read again, closed, another address) and when it goes out
 * of sight, where it may be closed without another word. It is called more than once for one leaving. */
export function onPageLeft(fn) {
  const leave = () => void fn();
  // beforeunload is the first said: what is sent then has the longest to get there.
  window?.addEventListener?.("beforeunload", leave);
  window?.addEventListener?.("pagehide", leave);
  listenPage("visibilitychange", () => document.visibilityState === "hidden" && leave());
}

/** The pointer followed wherever it goes until it is let go (`done(event)`, the event's type
 * telling an up from a cancel); `pageClass` is on the page meanwhile (a cursor, say). Answers a
 * function that stops following without calling `done`. */
export function followPointer(move, done, { pageClass = "" } = {}) {
  const stop = () => {
    window.removeEventListener("pointermove", move, true);
    window.removeEventListener("pointerup", end, true);
    window.removeEventListener("pointercancel", end, true);
    if (pageClass) document.body.classList.remove(pageClass);
  };
  const end = (event) => {
    stop();
    done(event);
  };
  if (pageClass) document.body.classList.add(pageClass);
  window.addEventListener("pointermove", move, true);
  window.addEventListener("pointerup", end, true);
  window.addEventListener("pointercancel", end, true);
  return stop;
}

/** A short note under `anchor`, as the shell's hints are: an optional title and lines ({ icon, text,
 * missing }); one at a time, closed by pressing anywhere else, the same anchor again closes it.
 * Answers the popup (null when it was closed instead). With closeInfo, a note shown while the
 * pointer is on something. */
export function openInfo(anchor, { title = "", lines = [] } = {}) {
  const box = document.createElement("div");
  if (title) box.append(Object.assign(document.createElement("div"), { className: "mu-info-title", textContent: title }));
  for (const one of lines) {
    const line = document.createElement("div");
    line.className = `mu-info-line${one.missing ? " is-missing" : ""}`;
    if (one.icon) line.append(Object.assign(document.createElement("i"), { className: `bi bi-${one.icon}` }));
    line.append(Object.assign(document.createElement("span"), { textContent: one.text || "" }));
    box.append(line);
  }
  return openPopup(box, { target: anchor, className: "mu-hint-popup mu-info-popup" });
}

/** The note shown for `anchor` closed (nothing when another is shown). */
export function closeInfo(anchor) {
  const open = document.querySelector(".mu-info-popup");
  if (open && open.__anchor === anchor) closeHint();
}

/** The picture shown large over the page, if one is. */
export function closeImageView() {
  if (document.querySelector(".mu-picture-popup")) closeHint();
}

/** A picture shown large over the page, as a pressed picture in a card is (openImageView): it
 * fits the window whatever its size, over a checkerboard so a transparent one reads as such, on a
 * dimmed page (openPopup, "center" with a backdrop: one at a time, closed by pressing anywhere, by
 * Escape or by its round button). `title` is what the picture is, said to a screen reader.
 * `images` (and the `index` of `src` among them): the pictures it was one of -- those of a list -- turned by the
 * card pager over the top (or by the arrow keys). Answers the function that closes it (null when there is
 * nothing to show). */
export function openImageView(src, { title = "", images = null, index = 0 } = {}) {
  if (!src || typeof src !== "string") return null;
  const all = Array.isArray(images) ? images.filter((one) => typeof one === "string" && one) : [];
  let at = Math.max(0, all.indexOf(src) >= 0 ? all.indexOf(src) : Math.min(index, all.length - 1));
  const box = document.createDocumentFragment();
  const img = Object.assign(document.createElement("img"), { className: "mu-picture-popup-img", src, alt: title, draggable: false });
  const close = document.createElement("button");
  close.type = "button";
  close.className = "mu-round-btn mu-picture-popup-close";
  close.title = t("mu.action.closeImage");
  close.setAttribute("aria-label", t("mu.action.closeImage"));
  close.append(Object.assign(document.createElement("i"), { className: "bi bi-x-lg" }));
  box.append(img, close);
  let key = null;
  if (all.length > 1) {
    // The pager of a card's bar (the one maker of it), over the top of the picture; a press on it is not a press anywhere.
    const row = partPager();
    row.classList.add("mu-picture-popup-pager");
    row.addEventListener("click", (event) => event.stopPropagation());
    const turn = (to) => {
      at = Math.min(all.length - 1, Math.max(0, to));
      img.src = all[at];
      paintPager(row, at + 1, all.length, turn);
    };
    paintPager(row, at + 1, all.length, turn);
    box.append(row);
    key = (event) => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      event.preventDefault();
      turn(at + (event.key === "ArrowRight" ? 1 : -1));
    };
    document.addEventListener("keydown", key, true);
  }
  const popup = openPopup(box, {
    target: "center", backdrop: true, className: "mu-picture-popup", label: title || t("mu.action.enlargeImage"),
    onClose: () => key && document.removeEventListener("keydown", key, true),
  });
  if (!popup) {
    if (key) document.removeEventListener("keydown", key, true);
    return null;
  }
  close.focus({ preventScroll: true });
  return closeImageView;
}

// The pictures `img` is one of, as { images, index }: from `group` (given by the control that draws it), else from the
// nearest element around it with `__pictures` (a control that holds the pictures its entries draw sets it on its host).
// Nothing when it is one alone.
function pictureGroupOf(img, group) {
  const many = (found) => (found && Array.isArray(found.images) && found.images.length > 1 ? found : null);
  let found = many(typeof group === "function" ? group() : null);
  for (let host = img.parentElement; !found && host; host = host.parentElement) {
    if (typeof host.__pictures === "function") found = many(host.__pictures(img));
  }
  return found;
}

/** The picture part: the <img> a card shows a picture with. Pressed, it opens large (openImageView) --
 * the one it has at the press, so `src` may be set and changed afterwards. `enlarge: false` makes one a
 * press does nothing of its own on (a grid's cell, which zooms in place). A box round it that is pressed
 * where the picture is not (its margins, a key on a button cell) passes the press on: img.click().
 * `group()`: the pictures it is one of ({ images, index }), turned to from the popup. A control that holds the pictures its
 * entries draw says them once, on its host (`host.__pictures = (img) => ({ images, index })`).
 * Plugins have it as core.picture. */
export function picture({ src = "", className = "", alt = "", enlarge = true, lazy = false, group = null } = {}) {
  const img = document.createElement("img");
  if (className) img.className = className;
  img.alt = alt;
  img.draggable = false;
  img.decoding = "async";
  if (lazy) img.loading = "lazy";
  if (src) img.setAttribute("src", src);
  if (enlarge) {
    img.classList.add("is-enlargeable");
    img.title = t("mu.action.enlargeImage");
    img.addEventListener("click", (event) => {
      event.stopPropagation();
      // The pictures it is one of, turned to from the popup, are the holder's to say: the control that draws it
      // (`group()`), else the nearest control around it that holds pictures (`__pictures`, a list's). Nothing is guessed
      // from what else is drawn nearby.
      const more = pictureGroupOf(img, group);
      openImageView(img.getAttribute("src"), { title: img.alt, ...(more ? { images: more.images, index: more.index } : {}) });
    });
  }
  return img;
}

/** A menu under `anchor`, one entry a line ({ icon, label, run }), as the title bar's menu is: one
 * at a time, closed by a choice or by pressing anywhere else; the same anchor again closes it.
 * `anchor` may also be a place instead of an element ({ at: { x, y } } or { pointer: event }: openPopup's targets),
 * for a button that is gone by the time it is asked (a guide let go on). */
export function openMenu(anchor, entries) {
  const list = document.createElement("div");
  for (const entry of entries) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "mu-title-menu-item";
    button.append(
      Object.assign(document.createElement("i"), { className: `bi bi-${entry.icon || "dot"}` }),
      Object.assign(document.createElement("span"), { textContent: entry.label || "" })
    );
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      closeHint();
      entry.run();
    });
    list.append(button);
  }
  return openPopup(list, { target: anchor && anchor.nodeType === 1 ? { under: anchor, align: "end" } : anchor, className: "mu-title-menu" });
}
