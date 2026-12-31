/* Mullion -- the built-in controls.
 *
 * A control is the UI half of a property: it draws something and writes
 * back through the property's methods. It declares the methods it needs
 * (`needs`) and any parameters it cannot work without (`requiresParams`),
 * and validateRegistry() refuses a pairing that does not fit.
 *
 * These live in the shell rather than in plugins on purpose. A plugin that
 * reuses them gets the house style for free; one that writes its own DOM is
 * the only way a layout starts looking like two different applications.
 *
 * Each control gets a descriptor: {key, label, params, value, property}
 * where `property` is the bound accessor from the registry.
 */

import { CONTROLS, ICONS, ITEM_TYPES, registerControl, document, window, getComputedStyle, MutationObserver, ResizeObserver, requestAnimationFrame, languages, followActions, badgeActions, presentTooLarge, fetchPicture, unlinkIfLinked, pictureMime, describeProperty, presentPort, VALUE_TYPES, registerReceiver, offersFor, carriedFile, showPage } from "./deps.js";
import { catchUp } from "./longtext.js";
import { askUnder, diffChildren, setValue, showsHeld, stepperButton, withVerb } from "./parts.js";

import { TEXTCARD_DEFAULTS, TEXTCARD_FEATURES, ZOOM_MAX, ZOOM_MIN, buildFeatures, paintText, showTextAs, updateFeatures } from "./textfeatures.js";
import { buildMarks, replaceRange } from "./textmarks.js";
import { language, t } from "./deps.js";
import { iconButton, animateCardResize, cardIsShrunk, cardToolBar, closeHint, fitCardHead, buildCardHead, foldIcon, hasCardSize, iconMarkup, noteScrolled, noteScrolls, openPopup, paintCardTools, setCardShrunk, setCardSizeClass, syncPortBadge, syncPresets, viewHooks, releaseTool } from "./view.js";
import { openValuePicker } from "./pickers.js";
import { picture } from "./pageaccess.js";
import { attachPort, attachSink, readAddress } from "./portdrag.js";
import { armClick, clickArmed, clickEnabled, disarmClick, endClick } from "./clickmode.js";
import { BADGE_CARD } from "./badgecard.js";
import { look } from "./look.js";
import { drawDiagrams } from "./diagrams.js";
import { cleanMarkup, documentBox, documentFrame, dressFrame, pageAddress } from "./documentbox.js";
import { mediaPlayer } from "./mediaplayer.js";
import { eyedropper } from "./eyedropper.js";

// The address of one picture of an image list: an entry the list keeps ({ id, value: { src } }), a picture or an
// address.
const pictureSrc = (one) => {
  const held = one && typeof one === "object" && typeof one.id === "string" && "value" in one && Object.keys(one).length === 2 ? one.value : one;
  return held && typeof held === "object" ? String(held.src || "") : String(held || "");
};

// Shown large or small: what the card was told (a property's), else the
// saved card choice, else the instance's or control's default.
function fullOf(p, key, controlDefault) {
  if (typeof p.full === "boolean") return p.full;
  if (hasCardSize(key)) return !cardIsShrunk(key);
  if (typeof p.defaultFull === "boolean") return p.defaultFull;
  return controlDefault !== false;
}

// Where a card's grip takes it from: the port the host handed it, else its
// own property. Only an address counts as handed -- a property spec's
// `port: "text"` is the kind it carries, not where it is, and was taken for
// one.
export function cardPortOf(desc) {
  const given = desc.params.port;
  if (given && typeof given === "object") return given;
  const item = desc.property && desc.property.item;
  return item ? { item: item.id, key: desc.property.key } : null;
}

// A card's action bar is always installed immediately after its shared header
// (or first for a card whose bar is its header). Callers only fill it.
export function cardBar(card) {
  if (!card || !(card.classList.contains("mu-card") || card.classList.contains("mu-cardpart"))) throw new Error("an action bar needs a card, or a part of one");
  // Kept: a part drawn as the body of a card someone else makes (`inCard`, see cardPart) offers its bar to that card, which
  // stands it among its own, so it is no longer under this one (see offeredBars).
  if (card.__bar) return card.__bar;
  const existing = card.querySelector(":scope > .mu-action-bar");
  if (existing) return (card.__bar = existing);
  const bar = document.createElement("div");
  bar.className = "mu-action-bar";
  const header = card.querySelector(":scope > .mu-card-bar");
  if (header) header.after(bar);
  else card.prepend(bar);
  card.__bar = bar;
  return bar;
}

// A control drawn as the body of a card someone else makes (`inCard`: the Preview's, an output card) is a part of that
// card, and never a card of its own: the card is the frame, has the header, and stands the part's bars among its own. So
// the part has the body and the bars and tools it offers (`__cardBars`, `__cardTools`), and nothing to hide -- no
// header, frame or toolbar is made for a stylesheet to take away again. The shell refuses a control that, drawn inCard,
// is a card all the same (nodekinds, control.build).
// `flush`: the part needs no room round it where it is all the card holds (a picture: the card is its frame). The part
// says so; the card does not guess it from what is inside (nodekinds, paintCardFacts).
export function cardPart(host, className = "", { flush = false } = {}) {
  host.classList.add("mu-cardpart", ...className.split(" ").filter(Boolean));
  host.classList.toggle("is-flush", flush);
  host.__body = true;
  Object.defineProperty(host, "__cardBars", { get: () => (host.__bar ? [host.__bar] : null), configurable: true });
  return host;
}

// The bar's rows, one above the other, as the item's own bar has them: `key`
// names a row (made when first asked for, in the order asked), `thirds` lays
// it out as start / middle / end (`mu-action-bar-start`, `-middle`, `-end`,
// which the caller fills). The first row stacks the bar.
// A layer over a textarea that lies its characters where the textarea does (see slots().mirror).
function textMirror(area, layer, inner) {
  layer.classList.add("mu-textmirror");
  // It moves with the text as the text scrolls.
  area.addEventListener("scroll", () => {
    inner.style.transform = `translate(${-area.scrollLeft}px, ${-area.scrollTop}px)`;
  });
  return () => {
    const own = getComputedStyle(area);
    Object.assign(layer.style, {
      left: `${area.offsetLeft}px`,
      top: `${area.offsetTop}px`,
      width: `${area.offsetWidth}px`,
      height: `${area.offsetHeight}px`,
      display: area.hidden ? "none" : "",
    });
    Object.assign(inner.style, {
      width: `${area.clientWidth}px`,
      font: own.font,
      letterSpacing: own.letterSpacing,
      lineHeight: own.lineHeight,
      tabSize: own.tabSize,
      padding: own.padding,
      whiteSpace: area.wrap === "off" ? "pre" : "pre-wrap",
      transform: `translate(${-area.scrollLeft}px, ${-area.scrollTop}px)`,
    });
    return `${area.value}\u0000${own.font}\u0000${area.clientWidth}\u0000${own.padding}\u0000${area.wrap}`;
  };
}

// The least a search box in a bar keeps (px) before the buttons beside it fold into the menu.
const SEARCH_LEAST = 200;
// The least the first field of a bar row keeps (px) before what is beside it folds into the menu: a name to type
// needs about this. The first part of a row is the one that gives way (mullion.css, `.mu-nodecard > .mu-action-bar`),
// so without a least it is squeezed to nothing while the parts after it keep their size.
const FIELD_LEAST = 96;
// What is typed or chosen in, as against what is pressed.
const FIELD_SELECTOR = "input:not([type=checkbox]):not([type=radio]):not([type=hidden]):not([type=range]):not([type=color]), select, textarea";

// `fold`: the row keeps to one line, and its buttons fold into a menu button where they do not fit (foldBarRow).
export function cardBarRow(card, key, { thirds = false, fold = false } = {}) {
  const bar = cardBar(card);
  bar.classList.add("is-stack");
  const found = [...bar.children].find((one) => one.dataset.row === key);
  if (found) return found;
  const row = document.createElement("div");
  row.className = `mu-action-bar-row${thirds ? " is-thirds" : ""}${fold ? " is-fold" : ""}`;
  row.dataset.row = key;
  bar.append(row);
  if (fold) foldBarRow(row);
  return row;
}

// A row of a card's bar that is too narrow for its buttons folds them, from the end, into a menu button at its
// end (as a card's header does): each entry of the menu presses the real button. Fitted again when the row's
// width or what is in it changes. Buttons in a card the row holds (a side card's grip) stay. A toggle (segments)
// folds whole: its choices are entries of the menu, the chosen one marked. A button that says `menu` (paintCardTools)
// is always in the menu, at its end: the menu button then stays, however wide the row is, and is the row's further settings.
// The row's first part (its search box, name, side card) never folds: it is what the row is for, and it keeps
// FIELD_LEAST. When the buttons are folded and it is still short, the fields after it fold too, from the end:
// the menu button then opens them as they are, under it (they stay the row's own parts, as a bar in thirds'
// sides do), the folded buttons with them.
export function foldBarRow(row) {
  if (typeof ResizeObserver !== "function" || row.__foldWired) return;
  row.__foldWired = true;
  // One line: what does not fit folds, nothing wraps.
  row.classList.add("is-fold");
  const more = iconButton("mu-bar-more", "menu", { title: t("mu.action.moreButtons") });
  more.hidden = true;
  // The folded parts, as the row's own, standing under the menu button (when a field is folded: it cannot be an
  // entry of a menu).
  const directOf = (one) => {
    let at = one;
    while (at && at.parentElement !== row) at = at.parentElement;
    return at;
  };
  const heldParts = () => [...new Set((row.__folded || []).map(directOf).filter(Boolean))];
  const placeHeld = () => {
    const at = more.getBoundingClientRect();
    let top = at.bottom + 4;
    const right = Math.max(4, window.innerWidth - at.right);
    const parts = heldParts();
    for (const part of parts) part.style.minWidth = "";
    const wide = Math.max(0, ...parts.map((part) => part.getBoundingClientRect().width));
    for (const part of parts) {
      Object.assign(part.style, { top: `${Math.round(top)}px`, right: `${Math.round(right)}px`, minWidth: `${Math.ceil(wide)}px` });
      top += part.getBoundingClientRect().height + 2;
    }
  };
  const hold = () => {
    for (const one of row.__folded || []) one.classList.remove("is-bar-folded");
    for (const part of heldParts()) {
      part.classList.remove("is-bar-folded");
      part.classList.add("is-bar-held");
    }
    row.classList.add("is-bar-open");
    placeHeld();
  };
  const release = () => {
    row.classList.remove("is-bar-open");
    for (const part of row.querySelectorAll(":scope > .is-bar-held")) {
      part.classList.remove("is-bar-held");
      part.style.top = part.style.right = part.style.minWidth = "";
    }
    document.removeEventListener("pointerdown", outside, true);
    document.removeEventListener("keydown", escape, true);
  };
  const outside = (event) => {
    if (more.contains(event.target) || [...row.querySelectorAll(":scope > .is-bar-held")].some((part) => part.contains(event.target))) return;
    close();
  };
  const escape = (event) => {
    if (event.key === "Escape") close();
  };
  // Closing puts the parts back in the fold, as fit() found them.
  const close = () => {
    if (!row.classList.contains("is-bar-open")) return;
    release();
    for (const one of row.__folded || []) {
      one.classList.add("is-bar-folded");
      holderOf(one)?.classList.add("is-bar-folded");
    }
  };
  more.addEventListener("click", (event) => {
    event.stopPropagation();
    if (row.__foldedFields) {
      if (row.classList.contains("is-bar-open")) return close();
      closeHint();
      hold();
      document.addEventListener("pointerdown", outside, true);
      document.addEventListener("keydown", escape, true);
      return;
    }
    const list = document.createElement("div");
    // A toggle is one line of the menu: its choices side by side, as in the bar, the chosen one lit.
    for (const unit of (row.__folded || []).filter((one) => one.matches(".mu-segments"))) {
      const line = document.createElement("div");
      line.className = "mu-segments mu-bar-menu-toggle";
      for (const real of unit.querySelectorAll(".mu-segment")) {
        const choice = document.createElement("button");
        choice.type = "button";
        choice.className = `mu-segment has-icon${real.classList.contains("is-active") ? " is-active" : ""}`;
        choice.title = real.title;
        const icon = real.querySelector(".bi");
        choice.append(
          Object.assign(document.createElement("i"), { className: icon && !icon.hidden ? icon.className : "bi", hidden: !icon || icon.hidden }),
          Object.assign(document.createElement("span"), { className: "mu-segment-label", textContent: real.title || real.textContent })
        );
        choice.addEventListener("click", (inner) => {
          inner.stopPropagation();
          real.click();
          // The choice made shows at once, the menu staying open for the other toggles.
          for (const one of line.children) one.classList.toggle("is-active", one === choice);
        });
        line.append(choice);
      }
      list.append(line);
    }
    const reals = (row.__folded || []).filter((one) => one.matches("button"));
    for (const real of reals) {
      const entry = document.createElement("button");
      entry.type = "button";
      entry.className = `mu-title-menu-item${real.classList.contains("is-active") || real.getAttribute("aria-pressed") === "true" ? " is-active" : ""}`;
      entry.disabled = real.disabled;
      const icon = real.querySelector(".bi");
      entry.append(
        Object.assign(document.createElement("i"), { className: icon ? icon.className : "bi" }),
        Object.assign(document.createElement("span"), { textContent: real.title || real.textContent })
      );
      entry.addEventListener("click", (inner) => {
        inner.stopPropagation();
        closeHint();
        real.click();
      });
      list.append(entry);
    }
    openPopup(list, { target: { under: more, align: "end" }, className: "mu-title-menu" });
  });
  // The control a folded button stands in, when that is a wrapper of its own in the row: it goes too, or it keeps its gap.
  const holderOf = (one) => {
    const holder = one.parentElement && one.parentElement !== row ? one.closest(".mu-control") : null;
    return holder && holder.parentElement === row ? holder : null;
  };
  // One step at a time (fitRows): each step either only writes or only reads, turn about, a write first.
  const fit = function* () {
    const open = row.classList.contains("is-bar-open");
    if (open) release();
    if (more !== row.lastElementChild) row.append(more);
    for (const one of row.__folded || []) {
      one.classList.remove("is-bar-folded");
      holderOf(one)?.classList.remove("is-bar-folded");
      directOf(one)?.classList.remove("is-bar-folded");
    }
    // From here on folded as the others are, not hidden: a held fold shows it with them.
    const always = [...row.querySelectorAll("button")].filter((one) => one.__inMenu);
    for (const one of always) {
      one.classList.add("is-bar-folded");
      one.hidden = false;
    }
    more.hidden = !always.length;
    more.title = t(always.length ? "mu.action.barDetails" : "mu.action.moreButtons");
    // First the words go (toggles to their icons), then what still does not fit folds.
    row.classList.remove("is-tight");
    yield;
    const searchBox = row.querySelector(".mu-searchbox");
    const tight = row.scrollWidth > row.clientWidth + 1 || (searchBox && searchBox.getBoundingClientRect().width < SEARCH_LEAST);
    yield;
    if (tight) row.classList.add("is-tight");
    // What folds, from the end of the row: each button (a toggle as one), and each part that holds a field.
    // The first part of the row stays whatever it holds.
    const first = row.firstElementChild === more ? null : row.firstElementChild;
    const units = [
      ...new Set([
        ...[...row.querySelectorAll("button")]
          .filter((one) => {
            const inCard = one.closest(".mu-card");
            return one !== more && !one.hidden && !one.__inMenu && !(inCard && row.contains(inCard));
          })
          .map((one) => one.closest(".mu-segments") || one),
        ...[...row.children].filter((part) => part !== more && part !== first && !part.hidden && part.querySelector(FIELD_SELECTOR)),
      ]),
    ].sort((a, b) => (a.compareDocumentPosition(b) & 4 /* b follows a */ ? -1 : 1));
    const fieldUnits = new Set([...units].filter((one) => one.parentElement === row && one.querySelector(FIELD_SELECTOR)));
    // A search box that shares the row keeps room to type in: the buttons fold before it is squeezed below that
    // (the row fits when nothing overflows and the box is at least SEARCH_LEAST wide). So does the first field.
    const search = row.querySelector(".mu-searchbox");
    const squeezed = () => {
      if (search && !search.hidden && search.getBoundingClientRect().width < SEARCH_LEAST) return true;
      return Boolean(first && !first.hidden && first.querySelector(FIELD_SELECTOR) && first.getBoundingClientRect().width < FIELD_LEAST);
    };
    // A part of buttons the row's flex has squeezed under its own size (the first part gives way, mullion.css):
    // the row's own scrollWidth does not grow for it, so the buttons would sit on top of the ones beside them.
    const crushed = () =>
      [...row.children].some(
        (part) => part !== more && !part.hidden && !part.querySelector(`${FIELD_SELECTOR}, .mu-card`) && part.querySelector("button") && part.scrollWidth > part.clientWidth + 1
      );
    const over = () => row.scrollWidth > row.clientWidth + 1 || squeezed() || crushed();
    const folded = [];
    yield;
    let short = over();
    yield;
    if (short) {
      more.hidden = false;
      for (let at = units.length - 1; at >= 0; at -= 1) {
        yield;
        short = over();
        yield;
        if (!short) break;
        units[at].classList.add("is-bar-folded");
        holderOf(units[at])?.classList.add("is-bar-folded");
        folded.unshift(units[at]);
      }
      // One toggle in the menu takes the others with it: the ways of showing are found in one place.
      if (folded.some((one) => one.matches(".mu-segments"))) {
        for (const one of units) {
          if (one.matches(".mu-segments") && !folded.includes(one)) {
            one.classList.add("is-bar-folded");
            holderOf(one)?.classList.add("is-bar-folded");
            folded.push(one);
          }
        }
        folded.sort((a, b) => units.indexOf(a) - units.indexOf(b));
      }
    }
    folded.push(...always);
    row.__folded = folded;
    row.__foldedFields = folded.some((one) => fieldUnits.has(one));
    more.hidden = !folded.length;
    if (open && folded.length && row.__foldedFields) {
      hold();
      document.addEventListener("pointerdown", outside, true);
      document.addEventListener("keydown", escape, true);
    }
  };
  const later = () => fitRowLater(row, fit);
  const watcher = new ResizeObserver(later);
  watcher.observe(row);
  const card = row.closest(".mu-card");
  if (card) watcher.observe(card);
  new MutationObserver((records) => {
    // The menu button put at the end by the fit itself is nothing new to fit.
    const own = more === row.lastElementChild && records.every((one) => [...one.addedNodes, ...one.removedNodes].every((node) => node === more));
    if (!own) later();
  }).observe(row, { childList: true, subtree: true });
}

// The rows waiting to be fitted, each with its fit. Fitted on the next frame, once for whatever asked: fitting
// inside the watcher's own call changes what it watches, which the browser would leave unanswered.
const waitingRows = new Map();
function fitRowLater(row, fit) {
  if (!waitingRows.size) {
    requestAnimationFrame(() => {
      const fits = [...waitingRows].filter(([one]) => one.isConnected).map(([, one]) => one);
      waitingRows.clear();
      fitRows(fits);
    });
  }
  waitingRows.set(row, fit);
}

// Rows fitted together, a step of all of them at a time: every write, then every read, then every write. A read
// after a write has the browser work out the styles of the whole page again, so a row fitted on its own costs that
// once per part it folds: a page with a few hundred rows (the catalogs) stood still for a minute. Together they cost
// it as often as the row that folds the most.
function fitRows(fits) {
  let running = fits.map((fit) => fit());
  while (running.length) running = running.filter((one) => !one.next().done);
}

// A bar in thirds (start, middle, end) too narrow for all three: the middle stays, centred, and the start and the
// end go together behind one menu button at the end. The button opens them, as they are, one above the other
// under the bar (they stay the bar's own parts: a select in them is the same select). How wide the bar must be
// then is the middle and, on each side of it, the button (frames' barLeast reads `is-sides`).
export function foldBarSides(bar) {
  if (typeof ResizeObserver !== "function" || bar.__sidesWired) return;
  bar.__sidesWired = true;
  bar.classList.add("is-sides");
  const more = iconButton("mu-bar-more mu-bar-sides-more", "menu", { title: t("mu.action.moreButtons") });
  more.hidden = true;
  const sides = () => [bar.querySelector(":scope > .mu-action-bar-start"), bar.querySelector(":scope > .mu-action-bar-end")].filter(Boolean);
  const place = () => {
    const at = more.getBoundingClientRect();
    let top = at.bottom + 4;
    const right = Math.max(4, window.innerWidth - at.right);
    const shown = sides().filter((side) => side.childElementCount);
    // One menu to look at: the two as wide as the wider.
    for (const side of shown) side.style.minWidth = "";
    const wide = Math.max(0, ...shown.map((side) => side.getBoundingClientRect().width));
    for (const side of shown) {
      Object.assign(side.style, { top: `${Math.round(top)}px`, right: `${Math.round(right)}px`, minWidth: `${Math.ceil(wide)}px` });
      top += side.getBoundingClientRect().height + 2;
    }
  };
  const close = () => {
    if (!bar.classList.contains("is-sides-open")) return;
    bar.classList.remove("is-sides-open");
    for (const side of sides()) side.style.top = side.style.right = side.style.minWidth = "";
    document.removeEventListener("pointerdown", outside, true);
    document.removeEventListener("keydown", escape, true);
  };
  const outside = (event) => {
    if (event.target === more || more.contains(event.target) || sides().some((one) => one.contains(event.target))) return;
    close();
  };
  const escape = (event) => {
    if (event.key === "Escape") close();
  };
  more.addEventListener("click", (event) => {
    event.stopPropagation();
    if (bar.classList.contains("is-sides-open")) return close();
    closeHint();
    bar.classList.add("is-sides-open");
    place();
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", escape, true);
  });
  let fitting = false;
  const fit = () => {
    if (fitting || !bar.isConnected) return;
    fitting = true;
    try {
      if (more.parentElement !== bar || more !== bar.lastElementChild) bar.append(more);
      const open = bar.classList.contains("is-sides-open");
      // Measured whole: each side as wide as it would be, the middle between them.
      bar.classList.remove("is-sides-folded", "is-sides-open");
      const [start, end] = [bar.querySelector(":scope > .mu-action-bar-start"), bar.querySelector(":scope > .mu-action-bar-end")];
      const middle = bar.querySelector(":scope > .mu-action-bar-middle");
      const filled = Boolean(start?.childElementCount || end?.childElementCount);
      const side = Math.max(start?.scrollWidth || 0, end?.scrollWidth || 0);
      const gap = parseFloat(getComputedStyle(bar).columnGap) || 0;
      const need = (middle?.scrollWidth || 0) + 2 * (side + gap);
      const folded = bar.classList.contains("is-thirds") && filled && need > bar.clientWidth + 1;
      bar.classList.toggle("is-sides-folded", folded);
      more.hidden = !folded;
      if (folded && open) {
        bar.classList.add("is-sides-open");
        place();
      } else if (open) close();
    } finally {
      fitting = false;
    }
  };
  let queued = false;
  const later = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      fit();
    });
  };
  const watcher = new ResizeObserver(later);
  watcher.observe(bar);
  new MutationObserver(later).observe(bar, { childList: true, subtree: true });
  later();
}

function paintTextCardSlots(el, desc, full) {
  if (!desc.renderNodes) return;
  const { body = [], bars = [], lead = [], tools = [] } = desc.params.slotNodes || {};
  if (!el.__declaredSlots && !body.length && !bars.some((row) => row.length) && !lead.length && !tools.length) return;
  const hosts = el.__declaredSlots ||= new Map();
  const slots = BUILT_IN.texteditor.slots(el);
  // Buttons of the card's own have no other place: its header stays where a card's header goes (full view).
  el.classList.toggle("has-offered-tools", lead.length + tools.length > 0);
  const groups = new Map([["lead", lead], ["tools", tools]]);
  for (const [name, buttons] of groups) {
    let holder = hosts.get(name);
    if (!buttons.length) {
      holder?.remove();
      hosts.delete(name);
      continue;
    }
    if (!holder) {
      const primary = name === "lead";
      holder = Object.assign(document.createElement("span"), { className: primary ? "mu-nodecard-lead" : "mu-nodecard-tools" });
      if (primary) slots.lead(holder);
      else slots.tools(holder);
      hosts.set(name, holder);
    }
    paintCardTools(holder, buttons, name === "lead");
  }
  slots.fit();
  const layouts = new Map([["body", body], ...bars.map((nodes, index) => [`bar-${index}`, nodes])]);
  for (const [name, host] of hosts) {
    if (groups.has(name) || layouts.get(name)?.length) continue;
    desc.renderNodes(host, [], name);
    const parent = host.parentElement;
    host.remove();
    if (name !== "body" && parent && !parent.childNodes.length) parent.remove();
    hosts.delete(name);
  }
  for (const [name, nodes] of layouts) {
    if (!nodes.length) continue;
    let host = hosts.get(name);
    if (!host) {
      if (name === "body") {
        host = document.createElement("div");
        host.className = "mu-textcard-slot-body";
        slots.body(host);
      } else {
        host = cardBarRow(el, `declared:${name}`);
      }
      host.classList.add("mu-textcard-declared-slot");
      hosts.set(name, host);
    }
    desc.renderNodes(host, nodes, name);
    host.hidden = !full;
  }
}

// Editing a card with marks, or reading what it comes to: two icons at the end of its bar.
// Where the caret was last in the text card of a property ("item|key"), counted in the text as it is stored: where a text
// is put into it from outside (permissions `items.insertText`).
const CARETS = new Map();
export const textCarets = {
  get: (itemId, key) => CARETS.get(`${itemId}|${key}`),
  set: (itemId, key, at) => CARETS.set(`${itemId}|${key}`, at),
  clear: () => CARETS.clear(),
};
// What puts texts round the range selected in the text card of a property ("item|key"), from outside (permissions
// `items.wrapText`): { at: its text area, wrap(before, after, words) -> whether it did, made(held, before, after, words) }. A card
// that is not on the page now (its window shows another screen, the one the texts come from) says what the text comes to, round
// what was selected in it last: `made`, null where the property holds another text by now.
const WRAPS = new Map();
export const textWraps = {
  set: (itemId, key, one) => WRAPS.set(`${itemId}|${key}`, one),
  // Whether it is done (true), the text to write (a string), or neither (null).
  wrap(itemId, key, held, before, after, words) {
    const one = WRAPS.get(`${itemId}|${key}`);
    if (!one || one.at.readOnly) return null;
    if (!one.at.isConnected) return one.made(held, before, after, words);
    return !one.at.hidden && one.wrap(before, after, words) ? true : null;
  },
  clear: () => WRAPS.clear(),
};
// Typed into the text area, so the browser's own undo takes it back. A card with marks (textmarks.js) puts it as its text has it.
function noteWraps(el, desc, area, marks) {
  const property = desc.property;
  if (!property || !property.item || property.owner) return;
  const editOf = (before, after, words) =>
    marks ? marks.wrap?.(el.__markDesc, { before, after, words }) || null : (text, from, to) => ({ from, to, text: before + (text.slice(from, to) || words || "") + after });
  const stored = (text) => (marks ? marks.store(text, el.__markDesc) : text);
  textWraps.set(property.item.id, property.key, {
    at: area,
    wrap(before, after, words) {
      catchUp(area);
      const edit = editOf(before, after, words);
      if (!edit) return false;
      if (marks) return el.__marks.wrap(edit);
      const put = edit(area.value, area.selectionStart, area.selectionEnd);
      replaceRange(area, put.from, put.to, put.text);
      return true;
    },
    made(held, before, after, words) {
      catchUp(area);
      const edit = stored(area.value) === held ? editOf(before, after, words) : null;
      if (!edit) return null;
      const put = edit(area.value, area.selectionStart, area.selectionEnd);
      area.value = area.value.slice(0, put.from) + put.text + area.value.slice(put.to);
      area.setSelectionRange(put.from + put.text.length, put.from + put.text.length);
      return stored(area.value);
    },
  });
}
function noteCaret(desc, area, marks) {
  const property = desc.property;
  if (!property || !property.item || property.owner || area.readOnly) return;
  textCarets.set(property.item.id, property.key, marks && marks.stored ? marks.stored(area.value, area.selectionStart) : area.selectionStart);
}

function paintMarkModes(el, desc, key, previewing, full) {
  let ui = el.__markModes;
  if (!key) {
    if (ui) ui.row.hidden = true;
    return;
  }
  const selector = {
    params: { labels: "none", align: "end" },
    value: previewing ? "preview" : "edit",
    property: {
      options: () => [
        { value: "edit", label: t("mu.view.edit"), icon: "pencil" },
        { value: "preview", label: t("mu.view.preview"), icon: "eye" },
      ],
    },
  };
  if (!ui) {
    const row = cardBarRow(el, "marks:mode");
    const segments = CONTROLS.segments.render(selector, (value) => {
      if (setCardShrunk(ui.key, value === "preview")) BUILT_IN.texteditor.update(el, el.__markDesc);
    });
    segments.setAttribute("role", "group");
    row.append(segments);
    ui = el.__markModes = { row, segments };
  } else CONTROLS.segments.update(ui.segments, selector);
  ui.key = key;
  ui.segments.setAttribute("aria-label", t("mu.control.textcardViews"));
  ui.row.hidden = !full;
}

function paintTextCardViews(el, desc, selected, full) {
  const views = desc.params.viewNodes || [];
  let ui = el.__declaredViews;
  if (!views.length || !desc.renderNodes) {
    if (!ui || !desc.renderNodes) return;
    desc.renderNodes(ui.body, [], ["view", ui.key]);
    ui.body.remove();
    const bar = ui.row.parentElement;
    ui.row.remove();
    if (bar && !bar.childNodes.length) bar.remove();
    delete el.__declaredViews;
    return;
  }
  const selector = {
    // Icons alone when every view has one (a toggle in the bar); the word stays only where one has none.
    params: views.every((view) => view.icon) ? { labels: "none", align: "end" } : { labels: "all" },
    value: selected.key,
    property: { options: () => views.map(({ key, label, icon }) => ({ value: key, label, icon })) },
  };
  if (!ui) {
    const row = cardBarRow(el, "declared:views");
    const segments = CONTROLS.segments.render(selector, (key) => {
      if (ui.desc.params.viewNodes.some((view) => view.key === key)) ui.desc.set("view", key);
    });
    segments.setAttribute("role", "group");
    const body = Object.assign(document.createElement("div"), { className: "mu-textcard-view-body" });
    BUILT_IN.texteditor.slots(el).body(body);
    row.append(segments);
    ui = el.__declaredViews = { row, segments, body };
  } else CONTROLS.segments.update(ui.segments, selector);
  ui.desc = desc;
  ui.segments.setAttribute("aria-label", t("mu.control.textcardViews"));
  ui.row.hidden = !full || views.length < 2;
  if (ui.key !== selected.key && ui.key !== undefined) desc.renderNodes(ui.body, [], ["view", ui.key]);
  ui.key = selected.key;
  desc.renderNodes(ui.body, selected.layout || [], ["view", selected.key]);
  ui.body.hidden = !full || !selected.layout;
}


// A card with its header down its left side -- the grip at the top of a
// narrow strip, the card's own things beside it, centred -- for a plugin's
// DOM: the same look as a `NODES.card` with `side`, which only the shell's
// node renderer can make. Returns {card, head, grip, body}; the caller fills
// `body` and says what the grip carries with `attachPort(card, grip, port)`
// (none: the grip is there and says so when held). `prefix` names the card's
// own classes.
// The frame of a card a control draws itself (the card's box: its border, ground and corners), with its own
// classes in `prefix`. What goes in it -- a header (buildCardHead), a bar (cardBar), a body -- is the control's.
// With `part` (a control drawn inCard) it is a part of the card around it instead (see cardPart): no frame, no header.
export function cardFrame(prefix = "", { part = false } = {}) {
  if (part) return cardPart(document.createElement("div"), prefix);
  return Object.assign(document.createElement("div"), { className: `mu-card${prefix ? ` ${prefix}` : ""}` });
}

// A grip on its own -- over a picture, at the edge of a tile -- for what is not a card with a header: say
// what it carries with attachPort(holder, grip, port).
export function partGrip(className = "") {
  return iconButton(`mu-port-grip${className ? ` ${className}` : ""}`, "grip-vertical", { title: t("mu.port.grip") });
}

// A button of the shell's: its icon (and its words, for a primary one), a small second icon as a badge,
// `className` for the control's own hooks. `run(button)` on a press, which goes no further.
// `add: true` is the shell's add button (a list's "add ..."), with its words.
export function partButton(given = {}) {
  const { icon = "", label = "", title = "", primary = false, add = false, badge = "", className = "", disabled = false, run = null } = withVerb(given);
  const own = `${primary ? "is-primary" : ""} ${className}`.trim();
  const button = add
    ? Object.assign(document.createElement("button"), { type: "button", className: `mu-add${className ? ` ${className}` : ""}`, title, disabled })
    : iconButton(own, null, { title, disabled });
  if (icon) button.append(Object.assign(document.createElement("i"), { className: `bi bi-${ICONS[icon] || icon}` }));
  if (badge) button.append(Object.assign(document.createElement("i"), { className: `bi bi-${ICONS[badge] || badge} mu-icon-badge` }));
  // Words on it only where it is the primary or an add button (a verb's name is otherwise its tooltip).
  if (primary || add || (label && !given.verb)) button.append(Object.assign(document.createElement("span"), { className: "mu-button-label", textContent: label }));
  if (title) button.setAttribute("aria-label", title);
  if (run) {
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      run(button);
    });
  }
  return button;
}

// A pager -- first, previous, "n/N", next, last -- painted into `row` (a bar row laid out in thirds, from
// cardBarRow or partPager): `page` of `pages` (1-based), `go(index)` turns to a page (0-based).
export function paintPager(row, page, pages, go) {
  const said = `${page}/${pages}`;
  if (row.__said === said) return;
  row.__said = said;
  // The pager is the `pager` control, as it is in a list's bar: not a second one made to look like it.
  const middle = Object.assign(document.createElement("div"), { className: "mu-action-bar-middle" });
  middle.append(CONTROLS.pager.render({ params: { page, pages, go: (to) => go(to - 1) } }));
  row.replaceChildren(Object.assign(document.createElement("div"), { className: "mu-action-bar-start" }), middle, Object.assign(document.createElement("div"), { className: "mu-action-bar-end" }));
}

// A bar of its own for a pager, where there is no card to give one a row (paintPager fills it).
export function partPager() {
  return Object.assign(document.createElement("div"), { className: "mu-action-bar mu-action-bar-row is-thirds" });
}

// The line a card shows when it has nothing to show: `text`.
export function partEmpty(text = "") {
  return Object.assign(document.createElement("div"), { className: "mu-empty", textContent: text });
}

export function buildSideCard(prefix = "mu-sidecard") {
  const make = (tag, className) => Object.assign(document.createElement(tag), { className });
  const card = make("div", `mu-card mu-sidecard ${prefix}`);
  const head = make("div", "mu-sidecard-head mu-card-bar");
  const grip = partGrip();
  head.append(grip);
  const body = make("div", "mu-sidecard-body");
  card.append(head, body);
  attachPort(card, grip, null);
  return { card, head, grip, body };
}

// A picture's or a recording's presets where its port is no whole property of an item (an entry, a field, a
// value a screen holds): the chooser over the value it is drawn from. Undefined leaves them to the port.
function ownPresets(desc, port, input) {
  if (Object.prototype.hasOwnProperty.call(desc.params, "onPresets") && desc.params.onPresets === null) return null;
  if (port && !(port.path && port.path.length)) return undefined;
  return input ? (anchor) => openValuePicker(desc, anchor) : null;
}

// What the header says now: the grip's port, its name, what the card
// follows, whether it can be removed here, and shrink -- `size` is
// {full, title, toggle}. Resolves to what it follows (or null).
// `presets` opens the card's presets: (anchor) => ..., null for none; left out, those of the
// property the port is (`presetsReadonly`: only to be kept as one, for a card that takes nothing in).
export function syncCardHead(host, parts, { port = null, name = "", onDiscard = null, size, sizeKey = "", place = "", type = "", presets, presetsReadonly = false } = {}) {
  const { grip, label, link, discard, size: sizeButton } = parts;
  discard.hidden = !onDiscard;
  // The close button means the card itself goes, and only an element of a list has one. A card that
  // holds a property's value (not an entry) lets it go with the primary "Remove" button instead (releaseTool).
  const releasing = Boolean(onDiscard) && Boolean(port && port.item) && !presentPort(port).entry;
  discard.classList.toggle("is-primary", releasing);
  let word = discard.querySelector(":scope > .mu-button-label");
  if (releasing) {
    if (!word) discard.append((word = Object.assign(document.createElement("span"), { className: "mu-button-label" })));
    const release = withVerb({ verb: "release" });
    word.textContent = release.label;
    discard.firstElementChild.className = `bi bi-${release.icon}`;
  } else {
    if (word) word.remove();
    discard.firstElementChild.className = `bi bi-${ICONS.close || "close"}`;
  }
  discard.title = releasing ? t("mu.verb.release") : t("mu.action.discard");
  if (grip) {
    attachPort(host, grip, port);
    grip.title = t("mu.port.grip");
  }
  // The title of a card is the name of the type of the value in it (a property's label stands outside the
  // card, as a row's does). An entry of a list has a name of its own (`desc.head`, given by the shell), and a
  // list is named by what it holds; `type` is the value's type where no port says it.
  const title = (port && port.item ? presentPort(port).typeName : !name && type && VALUE_TYPES[type]?.label ? t(VALUE_TYPES[type].label) : "") || name || "";
  if (label.textContent !== title) label.textContent = title;
  label.hidden = !title;
  // The type is not a name of its own: it does not tell this card from another (see checkCardsNamed).
  label.classList.toggle("is-type", Boolean(title) && title !== name);
  const follow = followActions(port);
  const badge = badgeActions(port);
  syncPortBadge(link, badge?.following || null, badge?.stop || null);
  // (A descriptor in place of a function: the shell's chooser over that value, which is what a sandboxed plugin can say.)
  const said = presets && typeof presets !== "function" && presets.property ? (anchor) => viewHooks.valuePicker(presets, anchor) : presets;
  const opens = said !== undefined ? said : host.__presets || (port ? viewHooks.portPresets(port, { readonly: presetsReadonly }) : null);
  // The item's own presets, on the card of a control that is the whole item (nodekinds paintRootPresets).
  const presetPort = presets === undefined && host.__presets && host.__presetsPort ? host.__presetsPort : port;
  if (parts.presets) syncPresets(parts.presets, opens, presetPort);
  host.classList.toggle("is-linked", Boolean(follow));
  // Every card can be shrunk: the shell's own size (below) unless the control says how (`size`), or says
  // it cannot (`size: null`).
  if (size === undefined) size = autoSize(host, parts, port, sizeKey || (place ? `card:${place}` : ""));
  else host.classList.remove("has-auto-size");
  sizeButton.hidden = !size;
  if (size) {
    const icon = foldIcon(!size.full);
    if (sizeButton.firstElementChild.className !== icon) sizeButton.firstElementChild.className = icon;
    sizeButton.title = size.title;
    // `toggle` is pressed while the card is `full`: shrinking is what it
    // does then (setCardShrunk(key, full)), growing when it is shrunk.
    sizeButton.onclick = (event) => {
      event.stopPropagation();
      size.toggle();
    };
  }
  // A header is the shell's card header whoever built it (row, grip first, folding buttons).
  if (parts.head) fitCardHead(parts.head);
  return follow?.following || null;
}

// The shell's own shrinking of a card whose control does not say how: the card wears `is-shrunk` and
// `has-auto-size`, which hides all but its header (and what the control marks `is-kept-shrunk`). Kept
// where the card's place is known -- the key the control gives, or where it stands (`place`, its desc's), else its
// port -- else while it is drawn.
function autoSize(host, parts, port, sizeKey) {
  host.classList.add("has-auto-size");
  const key = sizeKey || (port && port.item ? `card:${port.item}:${port.key}:${(port.path || []).join(".")}` : "");
  const read = () => (key ? cardIsShrunk(key) : Boolean(host.__shrunk));
  const shrunk = read();
  setCardSizeClass(host, shrunk);
  return {
    full: !shrunk,
    title: t(shrunk ? "mu.action.growCard" : "mu.action.shrinkCard"),
    toggle: () => {
      const next = !read();
      if (key) setCardShrunk(key, next);
      else host.__shrunk = next;
      setCardSizeClass(host, next);
      const button = parts.size;
      button.firstElementChild.className = foldIcon(next);
      button.title = t(next ? "mu.action.growCard" : "mu.action.shrinkCard");
    },
  };
}

// What a media card is told about its kind: what it takes in, how big, the
// player it shows, the words it says and the port kind it carries.
const MEDIA = {
  audio: {
    kind: "audio",
    label: "mu.control.audiocard",
    writes: true,
    accept: "audio/*,.wav,.mp3,.m4a,.flac,.ogg",
    maxBytes: 60 * 1024 * 1024,
    types: { wav: "audio/wav", mp3: "audio/mpeg", ogg: "audio/ogg", flac: "audio/flac", m4a: "audio/mp4", aac: "audio/mp4", webm: "audio/webm" },
    player: () => mediaPlayer("audio"),
    saveAs: { name: "voice", ext: /\.(mp3|ogg|flac|m4a|weba|wav)(\?|$)/i, fallback: ".wav" },
    words: {
      notIt: "mu.value.notAudio",
      drop: "mu.value.dropAudioHere",
      reading: "mu.value.readingAudio",
      pick: "mu.action.pickAudio",
      clear: "mu.action.clearAudio",
      save: "mu.action.saveAudio",
      type: "mu.vtype.audio",
    },
  },
  video: {
    kind: "video",
    label: "mu.control.videocard",
    writes: true,
    accept: "video/*,.mkv,.mov",
    maxBytes: 400 * 1024 * 1024,
    types: { mp4: "video/mp4", m4v: "video/mp4", webm: "video/webm", mov: "video/quicktime", mkv: "video/x-matroska" },
    // Muted and looping: it is shown to be recognised, not watched.
    player: () => mediaPlayer("video", { muted: true, loop: true }),
    saveAs: { name: "video", ext: /\.(mp4|m4v|webm|mov|mkv)(\?|$)/i, fallback: ".mp4" },
    words: {
      notIt: "mu.value.notVideo",
      drop: "mu.value.dropVideoHere",
      reading: "mu.value.readingVideo",
      pick: "mu.action.pickVideo",
      clear: "mu.action.clearVideo",
      save: "mu.action.saveVideo",
      type: "mu.vtype.video",
    },
  },
};

// The media type of a file the browser may not name (a .mkv, a .m4a), by
// kind and extension; "" when it is not of that kind.
function mediaTypeOf(media, file) {
  if (file.type && file.type.startsWith(`${media.kind}/`)) return file.type;
  return media.types[String(file.name || "").split(".").pop().toLowerCase()] || "";
}

// The audio and the video card, as the image card: one drawing, shown (`audiocard`, `videocard`) or as an input
// (`audioinput`, `videoinput`), fixed where it is registered.
function mediaCard(name, media, input) {
  const self = () => BUILT_IN[name];
  return {
    label: input ? `mu.control.${media.kind}input` : media.label,
    writes: input,
    standalone: true,
    params: {
      src: { type: "string", bind: "read" },
      port: { type: "data" },
      empty: { type: "label" },
      busy: { type: "boolean", bind: "read" },
      emptyAction: { type: "action" },
      onClear: { type: "action" },
      name: { type: "string", bind: "readwrite", state: true },
      onName: { type: "action" },
      onPresets: { type: "action" },
      filename: { type: "string", bind: "read" },
      full: { type: "boolean", bind: "readwrite", state: true },
      onFull: { type: "action" },
      onDiscard: { type: "action" },
      defaultFull: { type: "boolean" },
      // Drawn as the body of a card someone else makes (an output card, the Preview's): no header or frame of
      // its own; its upload or remove and its save are offered on that card's header (`__cardTools`).
      inCard: { type: "boolean" },
    },
    defaultFull: true,
    sampleParams: { src: "" },

    mount(host, desc, onChange) {
      // As the body of a card someone else makes (`inCard`) it is a part of that card (see cardPart): the sound or the
      // video, and the buttons it offers that card.
      const body = Boolean(desc.params.inCard);
      if (body) cardPart(host, `mu-imagecard mu-mediacard mu-${media.kind}card`);
      else host.classList.add("mu-card", "mu-imagecard", "mu-mediacard", `mu-${media.kind}card`);
      host.__onChange = onChange || null;
      const button = iconButton;
      const act = body ? null : button("is-primary mu-imagecard-act", "play-fill");
      if (act) act.append(Object.assign(document.createElement("span"), { className: "mu-button-label" }));
      const save = body ? null : button("mu-mediacard-save", "download");
      const parts = body
        ? null
        : buildCardHead("mu-imagecard", {
            lead: [act],
            onDiscard: () => {
              const run = host.__desc && host.__desc.params.onDiscard;
              if (run) run();
            },
          });
      const head = parts && parts.head;

      const stage = Object.assign(document.createElement("div"), { className: "mu-mediacard-stage" });
      const player = media.player();
      const note = Object.assign(document.createElement("span"), { className: "mu-mediacard-note" });
      stage.append(player.el, note);
      const facts = Object.assign(document.createElement("div"), { className: "mu-imagecard-facts" });
      const file = input ? Object.assign(document.createElement("input"), { type: "file", accept: media.accept, hidden: true }) : null;
      host.append(...(head ? [head] : []), stage, facts, ...(file ? [file] : []));
      if (head) cardToolBar(head, [save]);
      host.__card = { ...(parts || {}), act, save, stage, player, note, facts };

      // Only an input takes a file in: chosen, dropped.
      if (input) {
        // A file taken in: read here, kept as a file where the item may keep
        // one (its address is what it holds), refused with a note when it is
        // too big or not of this kind.
        const take = async (chosen) => {
          if (!chosen || !host.__input) return;
          const d = host.__desc;
          const type = mediaTypeOf(media, chosen);
          if (!type) {
            note.hidden = false;
            note.textContent = t(media.words.notIt, { name: chosen.name });
            return;
          }
          if (chosen.size > media.maxBytes) {
            note.hidden = false;
            note.textContent = presentTooLarge(chosen.size, media.maxBytes);
            return;
          }
          host.__reading = true;
          note.hidden = false;
          note.textContent = t(media.words.reading);
          try {
            const dataUrl = await new Promise((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(String(reader.result));
              reader.onerror = () => reject(reader.error || unreadable());
              reader.readAsDataURL(type === chosen.type ? chosen : new Blob([chosen], { type }));
            });
            const keep = d.api && d.api.store && d.api.store.keepFile;
            const address = keep ? await d.api.store.keepFile(dataUrl).catch(() => dataUrl) : dataUrl;
            if (d.params.onName) d.params.onName(chosen.name || "");
            else if (d.set) d.set("name", chosen.name || "");
            host.__nameFor = address;
            host.__reading = false;
            self().write(host, address);
          } catch (error) {
            host.__reading = false;
            note.hidden = false;
            note.textContent = unreadableWhy(error);
          }
        };
        file.addEventListener("change", () => {
          const chosen = file.files && file.files[0];
          file.value = "";
          take(chosen);
        });
        takesFiles(host, take);
        note.addEventListener("click", () => {
          if (host.__input && !host.__reading && !self().srcOf(host.__desc)) file.click();
        });
        host.__pick = () => file.click();
      }
      if (act) {
        act.addEventListener("click", (event) => {
          event.stopPropagation();
          if (host.__act) host.__act();
        });
      }
      // Saving the file: the header's button, or the card's own where this is its body.
      host.__save = () => {
        const src = self().srcOf(host.__desc);
        if (!src) return;
        const one = Object.assign(document.createElement("a"), {
          href: src,
          download: String(host.__desc.params.filename || media.saveAs.name) + (media.saveAs.ext.test(src) ? "" : media.saveAs.fallback),
        });
        one.click();
      };
      if (save) {
        save.addEventListener("click", (event) => {
          event.stopPropagation();
          host.__save();
        });
      }
      self().update(host, desc);
    },

    // The address held: given (an output), or the property's (an input).
    srcOf(desc) {
      if (typeof desc.params.src === "string") return desc.params.src;
      const src = desc.property && desc.property.src ? desc.property.src() : desc.value;
      return typeof src === "string" ? src : "";
    },

    // Whether it takes a file in: an input, bound to a property that can set one -- and follows no link (what follows
    // one is not written where it is shown).
    isInput(desc) {
      if (!input || !desc.property || !desc.property.setSrc || desc.readonly) return false;
      const port = cardPortOf(desc);
      return !(port && port.item && presentPort(port).linked);
    },

    write(host, value) {
      if (host.__onChange) host.__onChange(value);
      else host.__desc.property.set(value);
    },

    update(host, desc) {
      const card = host.__card;
      if (!card) return;
      host.__desc = desc;
      const p = desc.params;
      const src = self().srcOf(desc);
      const input = self().isInput(desc);
      host.__input = input;
      host.classList.toggle("is-input", input);
      host.classList.toggle("is-busy", Boolean(p.busy));
      const { act, save } = card;
      const body = Boolean(host.__body);
      const port = cardPortOf(desc);

      // The one primary action: an input's upload, or remove once there is a
      // file; an output's run (cancel while running), or remove.
      let action = null;
      if (input) {
        // No release while it follows a link or a share: the badge is the way to stop that.
        action = src
          ? followActions(port) ? null : releaseTool(() => {
              // What is linked would be written back at the next redraw, so
              // taking it away stops the following first.
              unlinkIfLinked(port);
              if (p.onName) p.onName("");
              else if (desc.set) desc.set("name", "");
              self().write(host, "");
            }, { title: t(media.words.clear) })
          : { verb: "upload", title: t(media.words.pick), run: () => host.__pick() };
      } else {
        const empty = p.emptyAction ? withVerb(p.emptyAction) : null;
        const make = empty && { verb: empty.verb || (p.busy ? "cancel" : "run"), title: empty.title || empty.label, run: empty.run, disabled: empty.disabled };
        // With a result there: remove it (then run), or -- the setting `rerunDirect` -- run again over it.
        action = src
          ? (viewHooks.rerunDirect() && make) || (p.onClear && releaseTool(p.onClear, { title: t("mu.action.clearOutput") }))
          : make;
      }
      // Every one of them a verb of the shell's: drawn by its name and icon.
      if (action) action = withVerb(action);
      if (act) {
        act.hidden = !action;
        if (action) {
          act.firstElementChild.className = `bi bi-${action.icon}`;
          act.lastElementChild.textContent = action.label;
          act.title = action.title;
          act.disabled = Boolean(action.disabled);
        }
      }
      host.__act = action ? action.run : null;

      const saveTitle = t(media.words.save);
      if (save) {
        save.hidden = !src;
        save.title = saveTitle;
      }
      host.__cardTools = body
        ? [
            ...(action ? [{ key: action.key || "upload", ...action, primary: true }] : []),
            ...(src ? [{ key: "save", verb: "save", title: saveTitle, run: () => host.__save() }] : []),
          ]
        : null;

      // The player, set only when the address changed: a redraw must not
      // restart what is playing.
      const { player, note, facts } = card;
      player.setSrc(src);
      player.el.hidden = !src;
      if (src) note.textContent = "";
      else if (!host.__reading) note.textContent = p.empty ? t(p.empty) : input ? t(media.words.drop) : "";
      note.hidden = !note.textContent;

      // The file's name only while it is that file: a recording pasted or
      // linked over it is not the one the name was given for.
      const said = input && src && (host.__nameFor === undefined || host.__nameFor === src) ? p.name || "" : "";
      if (facts.__said !== said) {
        facts.__said = said;
        facts.textContent = said;
      }
      facts.hidden = !said;

      // By the kind, so the input and the card that shows it are folded as one where they take each other's place.
      host.__sizeKey = `${media.kind}card:${desc.place || desc.key}`;
      // The part of another card is always open: that card is the one that is shrunk.
      if (body) return;
      const full = fullOf(p, host.__sizeKey, self().defaultFull);
      const hadSize = typeof host.__full === "boolean";
      host.__full = full;
      syncCardHead(host, card, {
        port,
        name: desc.head,
        type: media.kind,
        onDiscard: p.onDiscard,
        presets: !input && !src ? null : p.onPresets || ownPresets(desc, port, input),
        presetsReadonly: !input,
        size: {
          full,
          title: t(full ? "mu.action.shrinkCard" : "mu.action.growCard"),
          toggle: () => {
            if (p.onFull) return p.onFull(!full);
            setCardShrunk(host.__sizeKey, full);
            self().update(host, host.__desc);
          },
        },
      });
      const resize = () => host.classList.toggle("is-shrunk", !full);
      if (hadSize && host.classList.contains("is-shrunk") !== !full) animateCardResize(host, resize);
      else resize();
      fitCardHead(card.head);
    },

    rests: () => true,
    unmount(host) {
      delete host.__card;
    },
  };
}

// The writing half of a media card (plugins/docsviewer/docs/archive/media-cards-split-proposal.md): it takes a file into a property that can set
// one, and is handed nothing to show or to run. Where it cannot write (linked, read-only) it offers no writing.
function inputCard(card, outputOnly) {
  const params = Object.fromEntries(Object.entries(card.params).filter(([key]) => !outputOnly.includes(key)));
  return { ...card, needs: ["setSrc"], params, sampleParams: {} };
}
// The largest picture an image card takes in where the property keeps it as a file (`keep`).
const KEEP_BYTES = 64 * 1024 * 1024;
const MEDIA_OUTPUT_ONLY = ["src", "busy", "emptyAction", "onClear"];
const IMAGE_OUTPUT_ONLY = ["images", "overlay", "width", "height", "showSize", "busy", "emptyAction", "onClear", "paged", "page", "onPage"];

// The item a canvas is drawn in, and the window: what a drawing that runs elsewhere is given an api of.
const itemOfCanvas = (desc) => (desc.item ? { id: desc.item.id, type: desc.item.type, windowId: desc.windowId ?? null } : null);

// The image card, as the picture it shows (`imagecard`: what is given in `images`, or the property's, with what
// the item hands it to run, cancel or clear) or as the input that takes one into its property (`imageinput`:
// upload, drop, paste, remove, the file's name and shape, a keyframe's frame). One drawing, the use fixed where it is
// registered, never read off how it is placed. Either way: the grip on the left, shrink on the right, and a scratch
// board's remove when it is on one.
function imageCard(name, input) {
  const self = () => BUILT_IN[name];
  return {
    label: input ? "mu.control.imageinput" : "mu.control.imagecard",
    writes: input,
    standalone: true,
    params: {
      images: { type: "list", each: { type: "picture" }, bind: "read" },
      overlay: { type: "image", bind: "read" },
      width: { type: "number", bind: "read" },
      height: { type: "number", bind: "read" },
      showSize: { type: "boolean" },
      empty: { type: "label" },
      busy: { type: "boolean", bind: "read" },
      fill: { type: "boolean" },
      emptyAction: { type: "action" },
      onClear: { type: "action" },
      port: { type: "data" },
      full: { type: "boolean", bind: "readwrite", state: true },
      onFull: { type: "action" },
      onDiscard: { type: "action" },
      name: { type: "string", bind: "readwrite", state: true },
      onName: { type: "action" },
      onPresets: { type: "action" },
      defaultFull: { type: "boolean" },
      // Drawn as the body of a card someone else makes (the Preview's), which names the picture and is its
      // port: no header or frame of its own; its upload is offered on that card's header (`__cardTools`).
      inCard: { type: "boolean" },
      // Several pictures (an image list) one at a time, turned by a pager in its card bar, instead of a grid.
      paged: { type: "boolean" },
      // The picture a paged card is turned to (0-based) and what is told when it is turned: kept by whoever holds the card.
      page: { type: "number" },
      onPage: { type: "action" },
      // A card of one row: the header alone (grip, upload or remove, the name, the badge), no picture and no facts.
      line: { type: "boolean" },
    },
    // Shown small until opened: an input or an output is one thing among
    // several in a window. Where the picture is the window's point (the
    // Preview app), the instance says `defaultFull: true`.
    defaultFull: false,
    sampleParams: { images: [], width: 1024, height: 1024 },

    mount(host, desc, onChange) {
      // As the body of a card someone else makes (`inCard`) it is a part of that card (see cardPart): the picture, and the
      // buttons and bars it offers that card.
      const body = Boolean(desc.params.inCard);
      if (body) cardPart(host, "mu-imagecard", { flush: true });
      else host.classList.add("mu-card", "mu-imagecard");
      host.__onChange = onChange || null;
      const button = iconButton;
      const act = body ? null : button("is-primary mu-imagecard-act", "play-fill");
      if (act) act.append(Object.assign(document.createElement("span"), { className: "mu-button-label" }));
      const parts = body
        ? null
        : buildCardHead("mu-imagecard", {
            lead: [act],
            onDiscard: () => {
              const run = host.__desc && host.__desc.params.onDiscard;
              if (run) run();
            },
          });
      const head = parts && parts.head;
      const stage = document.createElement("div");
      const facts = Object.assign(document.createElement("div"), { className: "mu-imagecard-facts" });
      const file = input ? Object.assign(document.createElement("input"), { type: "file", accept: "image/*", hidden: true }) : null;
      host.append(...(head ? [head] : []), stage, facts, ...(file ? [file] : []));
      host.__card = { ...(parts || {}), act, stage, facts };

      // What the stage shows on its own: the picture opened from the
      // grid, or the only one there is. Read off the stage when pressed.
      const shownSrc = () => {
        const state = stage.__stage;
        const images = (state && state.images) || [];
        if (!images.length) return "";
        return state.zoom !== null && images[state.zoom] ? images[state.zoom] : images[0];
      };
      // Only an input takes pictures in: chosen, dropped, carried to it.
      if (input) {
        // A picture taken in: read here, in the browser, into the value --
        // refused with a note when it is too big or not a picture.
        // A picture refused is said where the facts are, whatever the card shows then (the facts line is hidden
        // while there is no picture, and a card of one row has none): until the next picture is taken in.
        const refuse = (text) => {
          host.__problem = text;
          facts.textContent = text;
          facts.classList.add("is-problem");
          facts.hidden = false;
          facts.__said = undefined;
        };
        const take = async (chosen) => {
          if (!chosen || !host.__input) return;
          const d = host.__desc;
          // A property that keeps the picture as a file (`keep`) takes a photograph; one that holds it whole, little.
          const keeps = Boolean(d.property.keeps && d.property.keeps() && d.api && d.api.store && d.api.store.keepFile);
          const limit = keeps ? KEEP_BYTES : d.property.maxBytes ? d.property.maxBytes() : 0;
          if (limit && chosen.size > limit) return refuse(presentTooLarge(chosen.size, limit));
          if (chosen.type && !chosen.type.startsWith("image/")) return refuse(t("mu.value.notAnImage", { name: chosen.name }));
          try {
            const read = await readPicture(chosen);
            const value = keeps ? await d.api.store.keepFile(read) : read;
            host.__problem = "";
            facts.classList.remove("is-problem");
            if (d.params.onName) d.params.onName(chosen.name);
            else if (d.set) d.set("name", chosen.name);
            self().write(host, value);
          } catch (error) {
            refuse(unreadableWhy(error));
          }
        };
        file.addEventListener("change", () => {
          const chosen = file.files && file.files[0];
          file.value = "";
          take(chosen);
        });
        takesFiles(host, take);
        host.__pick = () => file.click();
        // An input with no picture yet: pressing where it would be chooses one.
        stage.addEventListener("click", () => {
          if (host.__input && !self().imagesOf(host.__desc).length) file.click();
        });
        // A picture carried here by a grip (an output preview's, a scratch
        // board's): taken as the picture itself. One that comes as an
        // address on a server is fetched first -- an image property holds the
        // picture, and the address would be refused.
        host.__sinkSpec = {
          accepts: ["image"],
          icon: "clipboard-plus",
          label: t("mu.port.paste"),
          put: async (value) => {
            const src = String(value || "");
            if (!src) return;
            try {
              if (/^data:image\//.test(src) || /^\/api\/blob\?/.test(src)) {
                self().write(host, src);
                return;
              }
              const { blob, name, type } = await fetchPicture(src);
              await take(new File([blob], name, { type }));
            } catch (error) {
              refuse(unreadableWhy(error));
            }
          },
        };
      }

      if (act) {
        act.addEventListener("click", (event) => {
          event.stopPropagation();
          if (host.__act) host.__act();
        });
      }
      // Its presets, for whoever placed it and opens them its own way: told the picture that is shown.
      // (Or the descriptor of the value they are of: the shell's chooser over it.)
      host.__openPresets = (anchor) => {
        const said = host.__desc.params.onPresets;
        return typeof said === "function" ? said(anchor, shownSrc()) : viewHooks.valuePicker(said, anchor);
      };
      CONTROLS.imagestage.mount(stage, self().stageDesc(desc));
      self().update(host, desc);
    },

    // Bound to a property, the picture is its value.
    imagesOf(desc) {
      const p = desc.params;
      if (Array.isArray(p.images)) {
        return p.images.map(pictureSrc).filter(Boolean);
      }
      if (desc.property && typeof desc.property.items === "function") {
        return desc.property.items().map(pictureSrc).filter(Boolean);
      }
      const src = desc.property && desc.property.src ? desc.property.src() : desc.value;
      if (Array.isArray(src)) {
        return src.map(pictureSrc).filter(Boolean);
      }
      return typeof src === "string" && src ? [src] : [];
    },

    // Whether it takes pictures in: bound to a property that can set one -- and follows no link (what follows one is
    // not written where it is shown).
    isInput(desc) {
      if (!input) return false;
      if (!desc.property || !desc.property.setSrc || desc.readonly) return false;
      const port = cardPortOf(desc);
      return !(port && port.item && presentPort(port).linked);
    },

    // One way to write, as an input: through the handler it was mounted
    // with when there is one, so the screen follows the value.
    write(host, value) {
      if (host.__onChange) host.__onChange(value);
      else host.__desc.property.set(value);
    },

    stageDesc(desc) {
      const input = self().isInput(desc);
      return {
        ...desc,
        params: {
          ...desc.params,
          images: self().imagesOf(desc),
          emptyAction: null,
          onClear: null,
          bare: true,
          ...(input ? { showSize: false, empty: desc.params.empty || t("mu.value.dropImageHere") } : {}),
        },
      };
    },

    update(host, desc) {
      const card = host.__card;
      if (!card) return;
      host.__desc = desc;
      const p = desc.params;
      const input = self().isInput(desc);
      host.__input = input;
      host.classList.toggle("is-input", input);
      const inCard = Boolean(host.__body);
      // Only an input takes a picture carried to it: by the port's guides where the card is a port (paste,
      // link, share; in a card, that card's), else by its own paste guide.
      if (input && !inCard && !cardPortOf(desc)) attachSink(host, host.__sinkSpec);
      else {
        host.classList.remove("mu-port-sink");
        host.__sink = null;
      }
      const { act } = card;
      const port = cardPortOf(desc);

      const images = self().imagesOf(desc);
      let action = null;
      if (input) {
        // Upload while empty; delete once there is a picture.
        // Neither while it follows a link or a share: the badge is the way to stop that (the badge and the
        // button are never there together).
        action = followActions(port)
          ? null
          : images.length
            ? releaseTool(() => {
                host.__problem = "";
                if (p.onName) p.onName("");
                else if (desc.set) desc.set("name", "");
                self().write(host, "");
              }, { title: t("mu.action.clearImage") })
            : { verb: "upload", title: t("mu.action.pickImage"), run: () => host.__pick() };
      } else {
        const empty = p.emptyAction ? withVerb(p.emptyAction) : null;
        const make = empty && { verb: empty.verb || (p.busy ? "cancel" : "run"), title: empty.title || empty.label, run: empty.run, disabled: empty.disabled };
        // Something there: the action is taking it away -- or, with the setting `rerunDirect`, making it again.
        // Nothing: whatever makes something -- run, or cancel while running.
        action = images.length
          ? (viewHooks.rerunDirect() && make) || (p.onClear && releaseTool(p.onClear, { title: p.clearTitle || t("mu.action.clearOutput") }))
          : make;
      }
      // Every one of them a verb of the shell's: drawn by its name and icon.
      if (action) action = withVerb(action);
      if (act) {
        act.hidden = !action;
        if (action) {
          act.firstElementChild.className = `bi bi-${action.icon}`;
          act.lastElementChild.textContent = action.label;
          act.title = action.title;
          act.disabled = Boolean(action.disabled);
        }
      }
      host.__act = action ? action.run : null;
      host.__cardTools = inCard && action ? [{ key: action.key || "upload", ...action, primary: true }] : null;

      // Where the picture came from and what it is, under an input's.
      const shape = input && images.length && desc.property.factsLine ? desc.property.factsLine() : "";
      const said = host.__problem || [p.name || "", shape].filter(Boolean).join(" · ");
      if (card.facts.__said !== said) {
        card.facts.__said = said;
        card.facts.textContent = said;
      }
      card.facts.classList.toggle("is-problem", Boolean(host.__problem));
      card.facts.hidden = !host.__problem && (!input || !images.length || Boolean(p.line));
      host.classList.toggle("is-line", Boolean(p.line));

      host.__sizeKey = `imagecard:${desc.place || desc.key}`;
      // The part of another card is always open: that card is the one that is shrunk.
      const full = inCard || fullOf(p, host.__sizeKey, self().defaultFull);
      const hadSize = typeof host.__full === "boolean";
      host.__full = full;
      if (!inCard) {
        syncCardHead(host, card, {
          port,
          name: desc.head,
          type: "image",
          onDiscard: p.onDiscard,
          presets: !input && !images.length ? null : p.onPresets ? host.__openPresets : ownPresets(desc, port, input),
          presetsReadonly: !input,
          // A card of one row has nothing to grow into.
          size: p.line
            ? null
            : {
                full,
                title: t(full ? "mu.action.shrinkCard" : "mu.action.growCard"),
                toggle: () => {
                  if (p.onFull) return p.onFull(!full);
                  setCardShrunk(host.__sizeKey, full);
                  self().update(host, host.__desc);
                },
              },
        });
      }
      const resize = () => {
        host.classList.toggle("is-shrunk", !full);
        host.classList.toggle("is-filling", Boolean(p.fill) && full);
      };
      const sizeChanged =
        host.classList.contains("is-shrunk") !== !full ||
        host.classList.contains("is-filling") !== (Boolean(p.fill) && full);
      if (hadSize && sizeChanged && !inCard) animateCardResize(host, resize);
      else resize();
      if (!inCard) fitCardHead(card.head);
      CONTROLS.imagestage.update(card.stage, self().stageDesc(desc));
      self().paintPager(host);
      self().paintFrame(host);
    },

    // A picture that goes at a frame of a video (a keyframe: its property has `frame` / `setFrame`): the frame, in a
    // row of its card bar -- written as it is typed, read-only where the picture is.
    paintFrame(host) {
      const desc = host.__desc;
      const property = desc && desc.property;
      const had = host.querySelector(":scope > .mu-action-bar > [data-row='frame']");
      if (!property || typeof property.frame !== "function") {
        if (had) had.hidden = true;
        return;
      }
      const row = had || cardBarRow(host, "frame");
      if (!row.__field) {
        const label = Object.assign(document.createElement("span"), { className: "mu-readout mu-imagecard-frame-label" });
        const field = Object.assign(document.createElement("input"), { type: "number", className: "input mu-prop-input mu-imagecard-frame", min: 0, step: 1 });
        field.addEventListener("pointerdown", (event) => event.stopPropagation());
        field.addEventListener("input", () => {
          const d = host.__desc;
          if (field.value.trim() === "" || !d || !d.property.setFrame) return;
          d.property.setFrame(Number(field.value));
        });
        showsHeld(field, () => host.__desc?.property?.frame?.());
        const start = Object.assign(document.createElement("div"), { className: "mu-action-bar-start" });
        start.append(label, field);
        row.replaceChildren(start);
        row.__field = field;
        row.__label = label;
      }
      row.__label.textContent = t("mu.field.frame");
      row.__field.title = t("mu.field.frame");
      row.__field.disabled = !host.__input;
      setValue(row.__field, String(property.frame()));
      row.hidden = false;
      row.parentElement.hidden = false;
    },

    // A paged card's pager, in a row of its card bar: there while it holds two pictures or more.
    paintPager(host) {
      const state = host.__card && host.__card.stage.__stage;
      if (!state) return;
      state.onTurn = () => self().paintPager(host);
      const had = host.querySelector(":scope > .mu-action-bar > [data-row='pages']");
      if (!host.__desc.params.paged && !had) return;
      const row = had || cardBarRow(host, "pages", { thirds: true });
      row.hidden = !state.pager(row);
      // The picture it is turned to is the one carried or followed from the card that holds it (the port): told to the
      // shell, so a grip, a link and a conversion to one picture all take it.
      const holder = host.classList.contains("mu-port") ? host : host.closest(".mu-port");
      if (holder && holder.dataset.portItem) showPage(readAddress(holder), row.hidden ? null : state.zoom ?? 0);
      const bar = row.parentElement;
      bar.hidden = [...bar.children].every((one) => one.hidden);
      // A card that drops its bars while it fills the window keeps this one: turning the pages is the point of it.
      bar.classList.toggle("is-paging", !row.hidden);
    },

    rests: () => true,
    unmount(host) {
      const card = host.__card;
      if (card) CONTROLS.imagestage.unmount(card.stage);
      delete host.__card;
    },
  };
}

// ---- multilingual text ---------------------------------------------------------------
// The language a card shows is the reader's choice, kept by where the card is (its port, else its key)
// so it survives a redraw; until one is made it is the reader's own language, else the first there is.
const LANGUAGE_CHOSEN = new Map();
const languageKey = (desc) => {
  const port = cardPortOf(desc);
  return `multitext:${port ? presentPort(port).key : desc.key}`;
};
// A file that was not read, as an error and as what is shown of one.
const unreadable = () => Object.assign(new Error("read failed"), { said: { key: "mu.value.fileUnreadable" } });
const unreadableWhy = (error) => (error?.said ? t(error.said.key, error.said.args) : t("mu.value.fileFailed", { error: error?.message || String(error) }));
// A picture file read into a data URL; refused when nothing says it is a picture.
function readPicture(file) {
  const mime = pictureMime({ type: file.type, name: file.name });
  if (!mime) return Promise.reject(Object.assign(new Error(t("mu.value.notAnImageFile")), { said: { key: "mu.value.notAnImageFile" } }));
  const typed = file.type === mime ? file : new Blob([file], { type: mime });
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(typed);
  });
}
function chosenLanguage(desc) {
  const have = desc.property.languages();
  const kept = LANGUAGE_CHOSEN.get(languageKey(desc));
  if (kept && (have.includes(kept) || !desc.readonly)) return kept;
  const own = language();
  const all = desc.property.textLanguages();
  return have.includes(own) ? own : have[0] || (all.includes(own) ? own : all[0]);
}
// The descriptor the text card is given: the same, with the text of the chosen language as its text.
function shownIn(desc) {
  const lang = chosenLanguage(desc);
  const property = Object.create(desc.property);
  property.text = () => desc.property.text(lang);
  property.setText = (text) => desc.property.setText(text, lang);
  return { ...desc, property, value: desc.property.text(lang) };
}
// The choice of language, in the card's bar: one segment for each language.
function paintLanguages(card, desc) {
  const bar = cardBar(card);
  let segments = bar.querySelector(":scope > .mu-multitext-languages");
  if (!segments) {
    segments = Object.assign(document.createElement("div"), { className: "mu-segments mu-multitext-languages" });
    bar.append(segments);
  }
  const have = desc.property.languages();
  const chosen = chosenLanguage(desc);
  const labels = Object.fromEntries(languages().map((one) => [one.value, one.label]));
  diffChildren(segments, desc.property.textLanguages().map((value) => ({ value })), (one) => one.value, {
    create: () => {
      const button = Object.assign(document.createElement("button"), { type: "button", className: "mu-segment" });
      button.append(Object.assign(document.createElement("span"), { className: "mu-segment-label" }));
      button.addEventListener("click", (event) => {
        event.stopPropagation();
        LANGUAGE_CHOSEN.set(languageKey(card.__multi), button.dataset.nodeKey);
        BUILT_IN.multitext.update(card, card.__multi);
      });
      return button;
    },
    update: (button, one) => {
      const on = one.value === chosen;
      button.firstElementChild.textContent = labels[one.value] || one.value;
      button.classList.toggle("is-active", on);
      button.disabled = !on && !have.includes(one.value) && Boolean(desc.readonly);
      button.title = labels[one.value] || one.value;
    },
  });
}


// A picture on its way: its box says so until it has arrived (or failed
// to), with the words in the box's data-loading for the stylesheet.
function loadingWhile(box, media, loading, event = "load") {
  if (!box) return;
  box.dataset.loading = t("mu.value.loading");
  box.classList.toggle("mu-is-loading", loading);
  if (!loading) return;
  const done = () => box.classList.remove("mu-is-loading");
  media.addEventListener(event, done, { once: true });
  media.addEventListener("error", done, { once: true });
}


// The marks a document's view asks for: the current element (data-key) and the picked one (data-pick).
function paintMarks(state) {
  const view = state.view || {};
  const root = state.frame ? state.frame.contentDocument : state.inline;
  if (!root || !root.querySelectorAll) return;
  const current = new Set((Array.isArray(view.current) ? view.current : view.current != null && view.current !== "" ? [view.current] : []).map(String));
  for (const el of root.querySelectorAll("[data-key]")) el.classList.toggle("is-current", current.has(el.getAttribute("data-key")));
  for (const el of root.querySelectorAll("[data-pick]")) el.classList.toggle("is-picked", view.picked != null && view.picked !== "" && el.getAttribute("data-pick") === String(view.picked));
  // In a frame the page's own styles are not there: the outline is said in it.
  if (state.frame && root.head) {
    let style = root.getElementById("mu-document-marks");
    if (!style) {
      style = root.createElement("style");
      style.id = "mu-document-marks";
      root.head.append(style);
    }
    const css = ".is-picked{outline:2px solid #6366f1;outline-offset:2px;}";
    if (style.textContent !== css) style.textContent = css;
  }
}

const BUILT_IN = {


  // A number shown as a percentage, with the figure centred between its own
  // -/+ buttons. It has no label (the property's name is its tooltip): where it
  // stands says what it is. Pressing the figure opens it for typing, and then
  // the "%" is gone and so are the buttons; they are there all the other
  // times, not only under the pointer. `scale` is what the property's number
  // is multiplied by to be the percentage -- 1 when it already is one (a zoom
  // of 100), 100 for the shell's `percent` type, a proportion.
  percent: {
    label: "mu.control.percent",
    writes: true,
    needs: ["setNumber"],
    params: ["step", "scale"],
    deferRefresh: 250,
    render(desc, onChange) {
      const wrap = document.createElement("div");
      wrap.className = "mu-percent";
      const input = document.createElement("input");
      input.type = "text";
      input.inputMode = "decimal";
      input.className = "mu-percent-input";
      const scale = () => Number(wrap.dataset.scale) || 1;
      const clean = (n) => Number(Number(n).toPrecision(12));
      // The property's own answer, in percent: a clamp shows.
      const shown = () => clean(Number(desc.property.get()) * scale());
      const write = (percent) => onChange(clean(percent / scale()));
      const bump = (direction) => {
        const step = Number(wrap.dataset.step) || 1;
        const from = wrap.classList.contains("is-editing") ? Number(input.value) || 0 : shown();
        write(Math.round((from + direction * step) / step) * step);
        input.value = wrap.classList.contains("is-editing") ? String(shown()) : `${shown()}%`;
      };
      input.addEventListener("focus", () => {
        wrap.classList.add("is-editing");
        input.value = String(shown());
        input.select();
      });
      input.addEventListener("input", () => {
        const n = Number(input.value);
        if (input.value.trim() !== "" && Number.isFinite(n)) write(n);
      });
      input.addEventListener("blur", () => {
        wrap.classList.remove("is-editing");
        input.value = `${shown()}%`;
      });
      input.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === "Escape") {
          event.stopPropagation();
          input.blur();
        }
      });
      wrap.append(
        stepperButton("\u2212", "mu.action.stepDown", () => bump(-1)),
        input,
        stepperButton("+", "mu.action.stepUp", () => bump(1))
      );
      BUILT_IN.percent.update(wrap, desc);
      return wrap;
    },
    update(el, desc) {
      el.dataset.step = String(desc.params.step ?? 1);
      el.dataset.scale = String(desc.params.scale ?? (desc.type === "percent" ? 100 : 1));
      el.classList.toggle("is-readonly", Boolean(desc.readonly));
      const input = el.querySelector(".mu-percent-input");
      input.readOnly = Boolean(desc.readonly);
      el.title = desc.label || "";
      if (el.classList.contains("is-editing")) return;
      const n = Number((Number(desc.value ?? 0) * Number(el.dataset.scale)).toPrecision(12));
      const text = `${n}%`;
      if (input.value !== text) input.value = text;
    },
  },


  // A list as cards in two columns, one element each, with no header: a
  // grip to carry it, the element's own control, and a cross to drop it.
  // For a list of short things -- tags -- where a row each spends a screen
  // on what fits in half of one, and order still matters.
  //
  // Moved by the grip, the same gesture as the prompt's slot cards: while a
  // card is in flight every other one offers its two drops -- before it and
  // after it, left and right as the grid reads -- and the one under the
  // pointer fills in. Cards are keyed by position, as `rows` are, so what is
  // being typed into survives a value change and a move only moves values.
  cardgrid: {
    label: "mu.control.cardgrid",
    writes: true,
    needs: ["items", "set", "blank"],
    requiresParams: ["each"],
    render(desc, onChange) {
      const wrap = document.createElement("div");
      wrap.className = "mu-cardgrid";
      wrap.__onChange = onChange;

      const grid = document.createElement("div");
      grid.className = "mu-cardgrid-list";
      const add = document.createElement("div");
      add.className = "mu-item-actions";
      const button = document.createElement("button");
      button.type = "button";
      button.className = "mu-item-button";
      button.textContent = t("mu.action.addRow");
      button.title = t("mu.action.addRowTitle");
      button.addEventListener("click", () => {
        const property = wrap.__desc.property;
        onChange([...property.items(), property.blank()]);
      });
      add.append(button);
      wrap.append(grid, add);

      BUILT_IN.cardgrid.update(wrap, desc);
      return wrap;
    },
    update(el, desc) {
      // Kept for what is pressed or dropped later, which needs the list as
      // it is then rather than as it was when the card was built.
      el.__desc = desc;
      const items = desc.property.items();
      const write = (next) => el.__onChange(next);

      diffChildren(
        el.firstElementChild,
        items.map((value, index) => ({ index, value })),
        (entry) => entry.index,
        {
          create: () => cardgridCard(el),
          update: (card, entry) => {
            card.classList.toggle("is-dragging", el.__dragging === entry.index);
            // Through its position, so the element's control never learns it
            // is in a list.
            const inner = describeProperty(el.__desc.property.element(entry.index, write), {
              key: `${desc.key}.${entry.index}`,
              label: String(entry.index + 1),
            });
            const slot = card.querySelector(".mu-cardgrid-slot");
            const control = inner.control;
            if (!control) return;
            if (slot.dataset.control !== control.name) {
              slot.dataset.control = control.name;
              // Through the element's own set(), where it coerces.
              slot.replaceChildren(control.render(inner, (value) => inner.property.set(value)));
            } else {
              control.update(slot.firstElementChild, inner);
            }
          },
        }
      );
    },
  },


  // A piece of text as a card of its own: a grip on the left to carry it
  // somewhere (see ports in core.js), the one-line/full toggle on
  // the right, the text underneath. Small on purpose -- it is where a
  // result is put and read, not where it is worked on: that is done in an
  // app made for it, and what lands here is linked to or pasted from there.
  //
  // Linked, it says what it follows and stops taking typing; what it shows
  // is that other text, kept up to date by the shell. A read-only value --
  // an output -- has the grip and nothing to put into it.
  texteditor: {
    // Draws as a card, named in its header only as an entry of a list (see unnamedCardsIn).
    cardName: (desc) => desc.head || "",
    label: "mu.control.texteditor",
    writes: true,
    nestedNodes: true,
    declarationSlotNames: ["lead", "tools", "body", "bars"],
    declarationSupportsViews: true,
    // A card whose name goes in its header when it is an entry of a list, and
    // outside it, as a row's label, when it is a field of a dict or a
    // property (see paintPropRow).
    cardCaption: true,
    needs: ["setText"],
    deferRefresh: 250,
    // `lines`: how tall the text starts, for a field that holds a few
    // words rather than a paragraph.
    // `inCard`: drawn as the body of a card someone else makes (an output card, the Preview's, a view of a text card),
    // which names the value and is its port: a part of that card (see cardPart), the text only -- with the bars and
    // tools it offers that card.
    // `features`: what of an editor the card has around it -- some of
    // TEXTCARD_FEATURES (see textfeatures.js), fixed when the card is made --
    // with `options` (how it is shown; bound with `binds`, written back with desc.set; of a card with no features too,
    // as `{ "mono": true, "wrap": false }`),
    // `scrollKey` (where its scroll is remembered across redraws) and `fill`
    // (take the height it is given rather than growing with the text).
    // Typed (see the declarative design): `options` is the one written back
    // (desc.set("options", ...)), kept wherever the placer binds it.
    params: {
      placeholder: { type: "label" },
      full: { type: "boolean" },
      onFull: { type: "action" },
      port: { type: "data" },
      onDiscard: { type: "action" },
      lines: { type: "number" },
      inCard: { type: "boolean" },
      features: { type: "data" },
      options: { type: "data", bind: "readwrite", state: true },
      view: { type: "string", bind: "readwrite", state: true },
      // A card with marks that can be read as what it comes to: start on that rather than on editing it.
      preview: { type: "boolean" },
      scrollKey: { type: "string" },
      fill: { type: "boolean" },
      // Takes the room the rest of an item that fills its window (`fillsWindow`) leaves: a notepad's text.
      grow: { type: "boolean" },
    },
    // What a placer of the features needs to know: the options and their
    // defaults, and the range of the size.
    textcard: { features: TEXTCARD_FEATURES, defaults: TEXTCARD_DEFAULTS, zoomMin: ZOOM_MIN, zoomMax: ZOOM_MAX },
    render(desc, onChange) {
      const el = document.createElement("div");
      // As the body of a card someone else makes (`inCard`) it is a part of that card: its bar is that card's, which
      // stands it among its own bars, across the card, where the body's padding does not reach.
      const body = Boolean(desc.params.inCard);
      if (body) cardPart(el, "mu-textcard");
      else el.className = "mu-card mu-textcard";
      // Remove is only where the card can be thrown away from (a scratch
      // board).
      const parts = body ? null : buildCardHead("mu-textcard", { onDiscard: () => el.__discard && el.__discard() });
      const head = parts && parts.head;
      el.__parts = { ...(parts || {}) };

      const area = document.createElement("textarea");
      area.className = "input mu-textcard-input";
      area.spellcheck = false;
      // A card with marks (textmarks.js) shows a text its value comes to, and is told the value back.
      const marks = desc.control && desc.control.textmarks;
      const caret = () => noteCaret(el.__markDesc || desc, area, marks);
      for (const name of ["input", "keyup", "mouseup", "blur"]) area.addEventListener(name, caret);
      area.addEventListener("input", () => {
        if (area.readOnly) return;
        onChange(marks ? marks.store(area.value, el.__markDesc || desc) : area.value);
      });
      // One line is drawn as a line, not as a textarea one row high: a
      // textarea cannot end in an ellipsis, so a long prompt just looked
      // cut off. Pressing it opens the whole text again.
      const line = Object.assign(document.createElement("div"), { className: "mu-textcard-line" });
      line.addEventListener("click", (event) => {
        event.stopPropagation();
        el.querySelector(".mu-textcard-size").click();
      });
      el.append(...(head ? [head] : []), area, line);
      // What a declaration adds: the card's own buttons, under its header (a part has no header: its buttons are in its bar).
      el.__parts.toolbar = head ? cardToolBar(head, []) : null;
      // Kept, not found by position: a card made of this one may put a bar of
      // its own between the head and the text (see cardBar).
      Object.assign(el.__parts, { area, line });
      const features = desc.params.features ?? desc.control?.textcard?.defaultFeatures;
      if (Array.isArray(features) && features.length) {
        buildFeatures(el, features, desc, { slots: BUILT_IN.texteditor.slots(el), bar: cardBar, barRow: cardBarRow });
      }
      if (marks) el.__marks = buildMarks(el, marks, { slots: BUILT_IN.texteditor.slots(el), barRow: cardBarRow, cardButton: partButton });
      BUILT_IN.texteditor.update(el, desc);
      return el;
    },
    // Where a card made from this one (`extends: "texteditor"`) puts what it
    // adds, by name rather than by reaching into the card's DOM: `area`, the
    // text itself; `lead(node)`, a primary button first in the header, before
    // the name; `body(...nodes)`, what goes under the text (panels, a status
    // line, another view of it); `fit()`, the header measured again once what
    // it holds has changed; `mirror(layer, inner)`, a layer laid over the text
    // that shows the same characters in the same places (badges, decorations):
    // it returns `place()`, which sets the layer in the text's box and face as
    // it is now and returns a key that changes when the text would lie anew.
    // The shell copies the face, so a card made from this one never reads the
    // text's style itself. The card bar is the shell's for every card
    // (fw.card.bar / barRow).
    slots(el) {
      const { head, label, area, toolbar } = el.__parts;
      // A part has no header: what would stand in it is the first and the last of its bar's row.
      const row = () => cardBarRow(el, "tools");
      return {
        area,
        lead: (node) => (head ? head.insertBefore(node, label) : row().prepend(node)),
        tools: (node) => (el.__parts.toolbarEnd || toolbar || row()).append(node),
        body: (...nodes) => el.append(...nodes),
        fit: () => head && fitCardHead(head),
        mirror: (layer, inner) => textMirror(area, layer, inner),
      };
    },
    update(el, desc) {
      const p = desc.params;
      const { head, area, line } = el.__parts;
      el.__discard = p.onDiscard || null;
      const port = cardPortOf(desc);

      // A value that is not text itself but reads as text (an ABC score kept as
      // a header and its sections) is shown as what it reads as.
      const marks = desc.control && desc.control.textmarks;
      el.__markDesc = desc;
      // A card with marks that can be read as what it comes to (`preview`): a toggle in its bar between editing
      // it (the marks) and that, remembered by where the card stands.
      const reading = marks && marks.preview ? marks.preview(desc) ?? null : null;
      const modeKey = reading !== null ? `textpreview:${desc.place || (port ? presentPort(port).key : desc.key)}` : "";
      const previewing = Boolean(modeKey) && cardIsShrunk(modeKey, Boolean(p.preview));
      const text = previewing
        ? String(reading)
        : marks
        ? String(marks.display(desc) ?? "")
        : typeof desc.value !== "string" && desc.property && typeof desc.property.text === "function"
          ? String(desc.property.text() ?? "")
          : String(desc.value ?? "");
      el.__text = marks && marks.copy ? String(marks.copy(desc) ?? "") : text;

      // One line, or all of it. The params' when the host keeps it; the
      // saved layout's otherwise, by where it stands (placeKey), so it survives a restart.
      const where = `textcard:${desc.place || (port ? presentPort(port).key : desc.key)}`;
      const body = Boolean(el.__body);
      const full = body ? true : typeof p.full === "boolean" ? p.full : !cardIsShrunk(where);
      const hadSize = typeof el.__textCardFull === "boolean";
      const following = body
        ? followActions(port)?.following || null
        : syncCardHead(el, el.__parts, {
            port,
            name: desc.head,
            type: desc.type,
            onDiscard: p.onDiscard,
            size: {
              full,
              title: t(full ? "mu.action.oneLine" : "mu.action.showAll"),
              toggle: () => {
                if (p.onFull) return p.onFull(!full);
                setCardShrunk(where, full);
                BUILT_IN.texteditor.update(el, desc);
              },
            },
          });
      // Nothing to type into: an output, or text that follows another.
      // A link is a copy that is made again at every change, so what is typed in it would be lost; a
      // share is the very property it shares, so it is typed in unless that one cannot be.
      const frozen = Boolean(following) && (!following.share || !(port && (presentPort(port).info || {}).writable));
      const fixed = Boolean(desc.readonly || (p.read && !p.write) || frozen);
      area.readOnly = fixed || previewing;
      el.classList.toggle("is-fixed", fixed);
      area.placeholder = p.placeholder ? t(p.placeholder) : "";
      const tall = Number(p.lines) > 0 ? `${Number(p.lines)}lh` : "";
      if (area.style.minHeight !== tall) area.style.minHeight = tall;
      // (A card with marks lays them over the text: both are drawn at once.)
      if (!marks) setValue(area, text, () => el.__tx && paintText(el));
      else if (document.activeElement !== area && area.value !== text) area.value = text;

      if (hadSize) setCardSizeClass(el, !full, "is-oneline");
      else el.classList.toggle("is-oneline", !full);
      el.__textCardFull = full;
      if (head) fitCardHead(head);
      const selected = p.viewNodes?.find((view) => view.key === p.view) ?? p.viewNodes?.[0];
      const alternate = Boolean(selected?.layout) && Boolean(desc.renderNodes);
      el.classList.toggle("is-alternate-view", alternate);
      area.hidden = !full || alternate;
      line.hidden = full;
      // The whole text on one line: line breaks read as spaces here.
      const one = full ? "" : text.replace(/\s*\n\s*/g, " ");
      line.textContent = one || (p.placeholder && !full ? t(p.placeholder) : "");
      line.classList.toggle("is-empty", !one);
      line.title = t("mu.action.showAll");
      if (el.__tx) updateFeatures(el, desc);
      else if (p.options && typeof p.options === "object") showTextAs(el, area, { ...TEXTCARD_DEFAULTS, ...p.options });
      if (el.__marks) el.__marks.update(desc, { plain: previewing });
      noteWraps(el, desc, area, marks);
      paintMarkModes(el, desc, modeKey, previewing, full);
      paintTextCardViews(el, desc, selected, full);
      paintTextCardSlots(el, desc, full);
    },
  },


  // A picture from a URL, and nothing to edit. Standalone, because what it
  // shows is worked out by whoever places it -- an image property's url(),
  // a path's file -- and a URL is not a value anybody authored.
  //
  // `fill` takes the height the section was given, the way a textarea told
  // to fill does; `fit` is "contain" (the whole picture, scaled down) or
  // "actual" (its own pixels, scrolled). Both are presentation, so they are
  // the placer's to say.
  imageview: {
    label: "mu.control.imageview",
    writes: false,
    standalone: true,
    params: ["src", "alt", "fill", "fit"],
    sampleParams: { src: "", alt: "" },
    render(desc) {
      const el = document.createElement("div");
      el.className = "mu-imageview";
      const img = picture({ className: "mu-imageview-img" });
      const note = document.createElement("div");
      note.className = "mu-imageview-note";
      img.addEventListener("load", () => {
        note.textContent = `${img.naturalWidth} × ${img.naturalHeight}`;
        el.classList.remove("is-broken");
      });
      img.addEventListener("error", () => {
        if (!img.getAttribute("src")) return;
        note.textContent = t("mu.value.imageFailed");
        el.classList.add("is-broken");
      });
      el.append(img, note);
      BUILT_IN.imageview.update(el, desc);
      return el;
    },
    update(el, desc) {
      const [img, note] = el.children;
      const src = desc.params.src || "";
      // Compared as written, not as resolved: img.src is absolute, and
      // setting it again would fetch the picture again on every redraw.
      if (img.getAttribute("src") !== src) {
        note.textContent = src ? t("mu.value.loading") : t("mu.value.noImage");
        el.classList.remove("is-broken");
        if (src) img.setAttribute("src", src);
        else img.removeAttribute("src");
      }
      img.hidden = !src;
      img.alt = desc.params.alt || "";
      el.classList.toggle("is-filling", Boolean(desc.params.fill));
      el.dataset.fit = desc.params.fit === "actual" ? "actual" : "contain";
    },
  },


  // The image stage in a card with a header, like every other card that
  // holds an output: on the left the grip (what the card shows, carried as
  // a port) and the one action there is -- run while there is nothing,
  // cancel while it runs, delete once there is something; on the right
  // open in a new tab, keep as a preset, and shrink. Full width normally;
  // shrunk, the card is its header and nothing else.
  //
  // The stage is the imagestage control underneath, told to draw none of
  // its own round buttons except the way back to the grid: the header has
  // the rest.
  // A surface a plugin draws on, and nothing else of the page. The shell makes the box and the <canvas>,
  // keeps its pixels the size of its room, takes the pointer and the wheel, and draws what the drawing asks
  // to have over it. A plugin's control extends it (`"extends": "canvas"`, `"script": true`) and exports
  // `canvases: { id: { attach, draw, pointer, detach } }`; each hook gets the `surface`:
  //   surface.canvas          the <canvas> -- its context is the plugin's, the element is not
  //   surface.size            { width, height } in CSS pixels, and `ratio` (devicePixelRatio)
  //   surface.room            { width, height } of the box the canvas is in (for a drawing that sizes its canvas
  //                           itself inside it, as a library's renderer does)
  //   surface.params / value  what the placement says / the value, as of the last draw
  //   surface.api             the API of the item it is placed in (its values, its actions)
  //   surface.set(value)      write the value
  //   surface.requestDraw()   draw again at the next frame
  //   surface.nextFrame(fn)   fn(time) at the next frame (an animation of its own); cancelFrame(id) stops it
  //   surface.theme()         { fg, muted, accent, border, bg, mono, sans, fontSize } from the shell's look
  // What is over the canvas, drawn by the shell:
  //   setTools(list, { onPicture })   buttons in the corner: [{ key, icon, title, hidden, active, run }];
  //                                   onPicture: a column of dark chips, for a canvas showing a picture
  //   setNote(text, { loading, onClick })  a line in the middle (loading breathes; onClick makes it a button)
  //   setStatus(text, { error })      a line at the top left
  //   setTip(text, x, y)              a line beside the pointer ("" takes it away)
  //   setLegend(rows, note)           swatches and words at the bottom left: [{ color, text }] (null: none)
  //   setCursor(name)                 the pointer over the canvas ("grab", "grabbing", "" ...)
  //   setMenu(on)                     whether the browser's own menu opens over the canvas (it does until told not)
  //   setCanvasSize(width, height)    the canvas inside its box, in CSS pixels, centred when the control is framed
  //                                   (0, 0: it fills the box)
  // A control with a `framed` parameter set stands in a viewer's box: a dark ground, bordered, no taller than the window.
  // One with `fill` is a picture that takes all the room given it (a window it fills: `fillsWindow` and `grow`), dark
  // around it, no shorter than 12rem.
  //   setAspect(width / height)       the box keeps this shape (0: it takes its room)
  //   setHeight(pixels)               the box is this tall (0: it takes its room)
  //   setHidden(on)                   nothing to show: the box goes
  //   toggleFullscreen()              the box fills the screen, or stops
  //   renewCanvas()                   a fresh <canvas> in place of this one (a lost WebGL context); returns it
  //   loadImage(src)                  a Promise of an ImageBitmap of the picture
  //   loadVideo(src, { onReady, onError })  a playing, muted, looping video to draw from (not on the page)
  //   loadFrames(src)          a Promise of every picture of a moving one (GIF, WebP, PNG): { frames: [{ picture:
  //                                         ImageBitmap, time: ms }], plays (0: for ever) }; a still one is one frame
  //   loadSound(src, { loop, volume })      a sound: { play(), pause(), close(), loop, volume } (0 to 1); one the browser
  //                                         will not start yet starts with the next press on the drawing
  // A control with a `resizable` parameter set stands in a box as high as a page in a frame, which can be drawn taller.
  // draw(surface) is called when the size, the params or the value change and when asked; pointer(surface,
  // { kind: "down"|"move"|"up"|"cancel"|"leave"|"wheel"|"dblclick", x, y, button, buttons, deltaX, deltaY, shiftKey,
  // ctrlKey, pointerId, pointerType }); key(surface, { key, shiftKey, ctrlKey, altKey, metaKey }) for a key pressed while the canvas has
  // the focus (a press on it gives it the focus), answering true when it took the key; lost(surface)
  // when the canvas's WebGL context is lost (renewCanvas() gives a fresh one to start again on).
  // Hooks with `offscreen: true` (a plugin's, shell/sandbox canvasHooks) draw somewhere
  // else and hand finished pictures to surface.showFrame(bitmap), shown on the canvas as they are.
  // A body made of the shell's own nodes: a plugin's control extends it (`"extends": "nodes"`, `"script": true`)
  // and exports `nodes: { id: (api) => (desc) => [NODES...] }`. The shell makes the box and draws what the
  // hook answers into it at every update, so the plugin says what is there and never makes an element.
  nodes: {
    label: "mu.control.nodes",
    writes: false,
    why: "a body of the shell's nodes for a plugin: it answers what is drawn, the shell draws it",
    params: {},
    nestedNodes: true,
    render() {
      const host = document.createElement("div");
      host.className = "mu-nodes";
      return host;
    },
    update(host, desc) {
      const answer = desc.control && desc.control.nodes;
      const nodes = typeof answer === "function" && desc.renderNodes ? (answer(desc) || []).filter(Boolean) : null;
      // Several parts, one under another, are spaced and set in as a body's are, whether or not the control says
      // it stands in one: only the rows and the property cards know their own inset, so a layer beside them stood wider.
      const bars = desc.params.inCard ? (nodes || []).filter((one) => one.kind === "bar") : [];
      const rest = bars.length ? nodes.filter((one) => one.kind !== "bar") : nodes;
      host.classList.toggle("is-body", Boolean(desc.control && desc.control.inBody) || (rest || []).length > 1);
      // Drawn as the body of a card someone else makes, the bars it answers (NODES.bar) are that card's, a row each (cardPart):
      // what else it answers then stands in a box of its own, beside the bars.
      if (bars.length && !host.__inner) {
        desc.renderNodes(host, []);
        cardPart(host, "has-bars");
        host.append((host.__inner = Object.assign(document.createElement("div"), { className: "mu-nodes" })));
      }
      if (bars.length) cardBar(host).classList.add("stays-full");
      for (const bar of bars) desc.renderNodes(cardBarRow(host, `nodes-${bar.key}`, { fold: true }), bar.children || [], `bar-${bar.key}`);
      if (nodes) desc.renderNodes(host.__inner || host, rest);
    },
  },

  // A document a plugin writes as markup and the shell shows: a plugin's control extends it
  // (`"extends": "document"`, `"script": true`) and exports `documents: { id: (api) => hooks }`:
  //   view(desc)  -> { html, frame, key, current, picked, pick }   what is shown now:
  //                  html     the markup (a string; the plugin makes it with core.markup, never on the page)
  //                  frame    true: in a frame of its own (a whole page with its own styles), no scripts run. (apart: the
  //                           markup is what is in its <body>, shown with the stylesheets `apart.page` holds)
  //                  key      when it changes the document is a new one and is read from the top; else the
  //                           place it was read at is kept
  //                  current  the elements whose data-key is this (or one of these, a list) are marked current
  //                  picked   the element whose data-pick is this is outlined
  //                  pick     whether a click on a [data-pick] element picks it
  //                  flush    flush to the card's edges, with no border of its own
  //                  framed   (apart) as high as a page in a frame, the document filling it
  //                  vars     (apart) { "--name": number }: custom properties its CSS reads
  //                  diagrams true (not in a frame): a code block of the markup that says ```mermaid
  //                           (`<pre data-lang="mermaid">`) is drawn as that diagram (render/diagrams.js)
  //                  anchor   the id of an element to read from (a link to a section of another document): gone
  //                           to once for each key and anchor, after the markup is shown
  //                  run      true (with frame): a page with scripts of its own (a game). It runs apart, with
  //                           no origin: it reaches nothing of this page, and hears from it only by messages
  //                  send     what a running page is told, posted to it once loaded and whenever it changes
  //                  apart    { styles, opens, shows, page } (never the plugin's to say: build/screen-sandbox.js, for one that runs
  //                           in the sandbox): the markup is cleaned and shown in a box of its own with those styles
  //                           (render/documentbox.js); its peek answers later
  //                  files    the addresses the running page shows. It has no origin to ask the server from, so
  //                           each is fetched here and posted once, as { file: address, blob } (blob null: could
  //                           not be had)
  //   message(data, desc)         what a running page posted to its parent (check what it says)
  //   open(href, { ctrlKey, metaKey, shiftKey }, desc)  a link followed: answer true when taken; else an
  //                  address out of the page opens in a new tab. "#id" links go to that element here.
  //                  An element with data-href follows it on a click anywhere on it. A fourth argument, asks(href),
  //                  is the question whether to open that page, at the link pressed: its address, or null for no (or for
  //                  what is no page's address) (build/screen-sandbox.js).
  //   peek(value, desc) -> html   what shows over an element with data-peek while the pointer is on it
  //                  (a peek may have peeks of its own)
  //   pick(id, desc)              a [data-pick] element clicked while view.pick
  //   watch(desc, redraw) -> stop  for a document that changes by itself (a score being played): redraw()
  //                  shows its view again, without the rest of the window; stop() when it goes
  //   resize({ width, height }, desc)  the room the document has (px), told when it changes and again after each
  //                  redraw (a page laid out to fit it); what it writes back goes through desc.set
  document: {
    label: "mu.control.document",
    writes: false,
    why: "a document for a plugin: it writes markup, the shell shows it and follows its links",
    params: {},
    mount(host, desc) {
      host.classList.add("mu-document");
      const state = { desc, shown: undefined, key: undefined, frame: null, inline: null, pops: [], closeTimer: 0, peeking: null };
      host.__doc = state;
      const hooks = () => (state.desc.control && state.desc.control.document) || {};
      const box = () => state.frame?.contentDocument || state.inline;
      const closePops = (level = 0) => {
        while (state.pops.length > level) state.pops.pop().remove();
      };
      state.closePops = closePops;
      // The view's anchor, gone to once for each key and anchor (a new one, or the same document read from
      // another of its sections).
      state.goToAnchor = () => {
        const anchor = state.view && state.view.anchor ? String(state.view.anchor) : "";
        const place = anchor ? `${state.key}#${anchor}` : "";
        if (place === state.placed) return;
        state.placed = place;
        if (anchor) jump(anchor, false);
      };
      // Once more, where the view says to read from (what is drawn above it has changed its height).
      state.reread = () => {
        const anchor = state.view && state.view.anchor ? String(state.view.anchor) : "";
        if (anchor) jump(anchor, false);
      };
      const jump = (id, smooth = true) => {
        const root = box();
        const target = root && (root.getElementById ? root.getElementById(id) : [...root.querySelectorAll("[id]")].find((el) => el.id === id));
        if (!target) return;
        closePops();
        target.scrollIntoView({ behavior: smooth && !look.lessMotion() ? "smooth" : "auto", block: "start" });
        noteScrolled(target);
        target.classList.add("is-flash");
        setTimeout(() => target.classList.remove("is-flash"), 1200);
      };
      // Whether to open a page out of here that no permission names: where it really goes, whatever the link says.
      const asksAt = (link) => async (href) => {
        const address = pageAddress(href);
        if (!address) return null;
        closePops();
        const yes = await askUnder(link, "confirm", { title: t("mu.ask.openPage", { host: new URL(address).host }), message: address, okText: t("mu.verb.open") });
        return yes ? address : null;
      };
      const follow = (link, event) => {
        const href = hrefOf(link);
        if (!href) return;
        if (href.startsWith("#")) return jump(href.slice(1));
        const mods = { ctrlKey: Boolean(event.ctrlKey), metaKey: Boolean(event.metaKey), shiftKey: Boolean(event.shiftKey) };
        if (hooks().open && hooks().open(href, mods, state.desc, asksAt(link)) === true) return;
        if (/^https?:\/\//i.test(href)) window.open(href, "_blank", "noopener,noreferrer");
      };
      const onClick = (event) => {
        if (event.button !== 0) return;
        const target = event.target;
        if (!target || !target.closest) return;
        const view = state.view || {};
        const pickEl = view.pick ? target.closest("[data-pick]") : null;
        if (view.pick) {
          event.preventDefault();
          if (pickEl && hooks().pick) hooks().pick(pickEl.getAttribute("data-pick"), state.desc);
          return;
        }
        followFrom(target, event);
      };
      const followFrom = (target, event) => {
        const link = target.closest && (target.closest("a[href]") || target.closest("[data-href]"));
        if (!link) return;
        event.preventDefault();
        follow(link, event);
      };
      // A link of a cleaned document that has no address of its own (render/documentbox.js) is the shell's to follow with the
      // middle button and with Enter too, as the browser does the others.
      const linkApart = (event) => (state.view?.apart && event.target.closest && event.target.closest("a[data-href]")) || null;
      const onMiddle = (event) => {
        const link = event.button === 1 ? linkApart(event) : null;
        if (!link) return;
        event.preventDefault();
        if (event.type === "auxclick") follow(link, { ctrlKey: true });
      };
      const onEnter = (event) => {
        const link = event.key === "Enter" ? linkApart(event) : null;
        if (!link || link.hasAttribute("href")) return;
        event.preventDefault();
        follow(link, event);
      };
      const wireLinks = (root) => {
        root.addEventListener("mousedown", onMiddle);
        root.addEventListener("auxclick", onMiddle);
        root.addEventListener("keydown", onEnter);
      };
      // (Of a cleaned document a link the plugin is told of has its address beside it: render/documentbox.js.)
      const hrefOf = (link) => (state.view?.apart && link.getAttribute("data-href")) || link.getAttribute("href") || link.getAttribute("data-href");
      const scheduleClose = () => {
        clearTimeout(state.closeTimer);
        state.closeTimer = setTimeout(() => {
          if (!state.pops.some((pop) => pop.matches(":hover")) && !(state.inline || host).querySelector("[data-peek]:hover")) closePops();
        }, 220);
      };
      const peek = (anchor) => {
        if (!hooks().peek) return;
        clearTimeout(state.closeTimer);
        const asked = (state.peeking = {});
        const answer = hooks().peek(anchor.getAttribute("data-peek"), state.desc);
        // One answered later is shown if the pointer is still there.
        if (typeof answer?.then === "function") answer.then((html) => state.peeking === asked && anchor.isConnected && showPeek(anchor, html));
        else showPeek(anchor, answer);
      };
      const showPeek = (anchor, html) => {
        // (A pop of a cleaned document holds a box of its own: the anchor in it is under that box's root.)
        const parent = (anchor.getRootNode().host || anchor).closest(".mu-docpeek");
        const level = parent ? Number(parent.dataset.level) + 1 : 0;
        closePops(level);
        const apart = state.view?.apart;
        const pop = Object.assign(document.createElement("div"), { className: "mu-docpeek" });
        pop.dataset.level = String(level);
        const inner = apart ? documentBox(pop, apart.styles).body : pop;
        if (apart) inner.append(cleanMarkup(html, apart));
        else inner.innerHTML = html || "";
        const rect = anchor.getBoundingClientRect();
        const offset = state.frame ? state.frame.getBoundingClientRect() : { left: 0, top: 0 };
        const left = rect.left + offset.left;
        const top = rect.top + offset.top;
        look.set(pop, { left: `${Math.max(4, Math.min(left, window.innerWidth - 640))}px`, top: `${top + rect.height + 2}px`, visibility: "hidden" });
        document.body.append(pop);
        if (top + rect.height + pop.offsetHeight > window.innerHeight) look.set(pop, { top: `${Math.max(4, top - pop.offsetHeight - 2)}px` });
        look.set(pop, { visibility: "" });
        pop.addEventListener("mouseleave", scheduleClose);
        inner.addEventListener("mouseover", (event) => {
          const a = event.target.closest && event.target.closest("[data-peek]");
          if (a) peek(a);
        });
        inner.addEventListener("mouseout", (event) => {
          if (event.target.closest && event.target.closest("[data-peek]")) leavePeek();
        });
        inner.addEventListener("click", (event) => {
          followFrom(event.target, event);
        });
        wireLinks(inner);
        state.pops.push(pop);
      };
      const leavePeek = () => {
        state.peeking = null;
        scheduleClose();
      };
      const onOver = (event) => {
        const a = event.target.closest && event.target.closest("[data-peek]");
        if (a) peek(a);
        if (state.frame) {
          const body = state.frame.contentDocument && state.frame.contentDocument.body;
          if (body) look.set(body, { cursor: state.view && state.view.pick && event.target.closest && event.target.closest("[data-pick]") ? "pointer" : "" });
        }
      };
      const onOut = (event) => {
        if (event.target.closest && event.target.closest("[data-peek]")) leavePeek();
      };
      // A page that runs apart: what it is told (again only when that has changed), and what it posts.
      state.tell = (again = false) => {
        if (!state.running || !state.frame || !state.frame.contentWindow) return;
        if (again || !state.given) state.given = new Set();
        const frame = state.frame;
        const given = state.given;
        for (const file of Array.isArray(state.view.files) ? state.view.files : []) {
          if (!file || given.has(file)) continue;
          given.add(file);
          const give = (blob) => given === state.given && frame.contentWindow && frame.contentWindow.postMessage({ file, blob }, "*");
          fetchPicture(file).then((one) => give(one.blob), () => give(null));
        }
        const words = JSON.stringify(state.view.send ?? null);
        if (!again && words === state.told) return;
        state.told = words;
        state.frame.contentWindow.postMessage(JSON.parse(words), "*");
      };
      state.onMessage = (event) => {
        if (!state.running || !state.frame || event.source !== state.frame.contentWindow) return;
        if (hooks().message) hooks().message(event.data, state.desc);
      };
      window.addEventListener("message", state.onMessage);
      state.wire = (root) => {
        root.addEventListener("click", onClick);
        root.addEventListener("mouseover", onOver);
        root.addEventListener("mouseout", onOut);
        wireLinks(root);
      };
      // The room it has, for a document that lays itself out to fit (told a moment after it settles).
      state.tellSize = () => {
        clearTimeout(state.sizeTimer);
        if (!state.size || typeof hooks().resize !== "function") return;
        state.sizeTimer = setTimeout(() => host.__doc && hooks().resize?.({ ...state.size }, state.desc), 120);
      };
      if (typeof hooks().resize === "function" && typeof ResizeObserver === "function") {
        state.resizer = new ResizeObserver(() => {
          const width = Math.round(host.clientWidth);
          const height = Math.round(host.clientHeight);
          if (!width || !height || (state.size && state.size.width === width && state.size.height === height)) return;
          state.size = { width, height };
          state.tellSize();
        });
        state.resizer.observe(host);
      }
      if (typeof hooks().watch === "function") {
        const redraw = () => host.__doc && BUILT_IN.document.update(host, state.desc);
        const stop = hooks().watch(desc, redraw);
        state.unwatch = typeof stop === "function" ? stop : null;
      }
      this.update(host, desc);
    },
    update(host, desc) {
      const state = host.__doc;
      if (!state) return;
      state.desc = desc;
      const hooks = (desc.control && desc.control.document) || {};
      const view = (typeof hooks.view === "function" && hooks.view(desc)) || {};
      state.view = view;
      const html = String(view.html || "");
      const framed = Boolean(view.frame);
      const fresh = view.key !== undefined && view.key !== state.key;
      state.key = view.key;
      const running = framed && Boolean(view.run);
      // A page of its own, its markup cleaned: a frame once made, its body changed as the markup does.
      const paged = framed && Boolean(view.apart);
      if (state.frame && running !== state.running) {
        state.frame = null;
        state.shown = undefined;
      }
      state.running = running;
      // In a frame (a whole page of its own) or in the card.
      if (paged && !state.frame) {
        host.replaceChildren();
        state.inline = state.page = null;
        const frame = documentFrame(host, (doc) => {
          if (state.frame !== frame) return;
          state.page = doc;
          state.wire(doc);
          state.showPage();
        });
        state.frame = frame;
      } else if (framed && !state.frame) {
        host.replaceChildren();
        state.inline = null;
        const frame = Object.assign(document.createElement("iframe"), { className: "mu-document-frame", title: "document" });
        // Same origin so that the shell hears its clicks, and no scripts run in it; or scripts run, with no origin.
        frame.setAttribute("sandbox", running ? "allow-scripts" : "allow-same-origin");
        if (running) frame.setAttribute("allow", "autoplay");
        frame.addEventListener("load", () => {
          if (running) return state.frame === frame && state.tell(true);
          const doc = frame.contentDocument;
          if (!doc) return;
          if (doc.scrollingElement) doc.scrollingElement.scrollTop = state.fresh ? 0 : state.scroll || 0;
          state.wire(doc);
          paintMarks(state);
          state.goToAnchor();
        });
        host.append(frame);
        state.frame = frame;
      } else if (!framed && !state.inline) {
        host.replaceChildren();
        state.frame = null;
        const inline = view.apart ? documentBox(host, view.apart.styles).body : Object.assign(document.createElement("div"), { className: "mu-document-body" });
        if (!view.apart) host.append(inline);
        else noteScrolls(inline.getRootNode());
        state.inline = inline;
        state.wire(inline);
      }
      // As high as a page in a frame (a frame, or a document of the sandbox that lays itself out to fit: `framed`).
      host.classList.toggle("is-framed", framed || Boolean(view.apart && view.framed));
      if (view.apart && view.vars) look.set(state.inline, view.vars);
      // Flush to the card's edges, no frame of its own (the card drops its padding for it).
      host.classList.toggle("is-flush", Boolean(view.flush));
      // (Nothing is shown before the frame and its stylesheets are there.)
      state.showPage = () => {
        const { apart } = state.view;
        if (!state.page || !apart?.page) return;
        dressFrame(state.page, apart.page);
        const markup = String(state.view.html || "");
        if (state.shown !== markup) {
          state.shown = markup;
          state.closePops();
          state.page.body.replaceChildren(cleanMarkup(markup, apart));
          if (state.fresh && state.page.scrollingElement) state.page.scrollingElement.scrollTop = 0;
        }
        paintMarks(state);
        state.goToAnchor();
      };
      if (paged) {
        state.fresh = fresh;
        state.showPage();
        if (state.size) state.tellSize();
        return;
      }
      if (html !== state.shown) {
        state.shown = html;
        state.closePops();
        if (state.frame) {
          const doc = state.frame.contentDocument;
          state.scroll = doc && doc.scrollingElement ? doc.scrollingElement.scrollTop : 0;
          state.fresh = fresh;
          state.frame.srcdoc = html;
          return;
        }
        const scroller = look.scroller(host);
        const top = scroller ? scroller.scrollTop : 0;
        if (view.apart) state.inline.replaceChildren(cleanMarkup(html, view.apart));
        else state.inline.innerHTML = html;
        if (scroller) scroller.scrollTop = fresh ? 0 : top;
        // Drawn after the markup is shown. They change the height of what is above a section being read from, so
        // a document opened at a section goes there again once they are in -- unless it has been scrolled since.
        if (view.diagrams) {
          const inline = state.inline;
          const at = scroller ? scroller.scrollTop : 0;
          drawDiagrams(inline, () => {
            if (state.inline !== inline || !state.view || !state.view.anchor) return;
            if (scroller && scroller.scrollTop === at) state.reread();
          });
        }
      }
      if (state.size) state.tellSize();
      if (state.running) return state.tell();
      paintMarks(state);
      // (A frame given new markup went above, once it has loaded it.)
      state.goToAnchor();
    },
    // A page of the shell's own keeps what it shows; a frame loses its page as it leaves the document.
    rests: (host) => !host.__doc?.frame,
    unmount(host) {
      const state = host.__doc;
      if (state) {
        window.removeEventListener("message", state.onMessage);
        clearTimeout(state.closeTimer);
        state.closePops();
        state.peeking = null;
        if (state.unwatch) state.unwatch();
        clearTimeout(state.sizeTimer);
        if (state.resizer) state.resizer.disconnect();
      }
      delete host.__doc;
    },
  },

  canvas: {
    label: "mu.control.canvas",
    writes: false,
    why: "a drawing surface for a plugin: the only page a plugin draws on is a canvas the shell hands it",
    params: {},
    mount(host, desc, onChange) {
      host.classList.add("mu-canvas");
      const make = (tag, className) => Object.assign(document.createElement(tag), { className });
      let canvas = make("canvas", "mu-canvas-surface");
      const tools = make("div", "mu-canvas-tools");
      const note = make("div", "mu-canvas-note");
      const status = make("div", "mu-canvas-status");
      const legend = make("div", "mu-canvas-legend");
      const tip = make("div", "mu-canvas-tip");
      for (const one of [note, status, legend, tip]) one.hidden = true;
      host.append(canvas, tools, note, status, legend, tip);
      const hooks = () => (host.__desc.control && host.__desc.control.canvas) || {};
      let frame = 0;
      // Put aside with its sash (`rests`): what waits for its picture to be seen is told once it is back.
      let unseen = [];
      const seenAgain = () => { for (const fn of unseen.splice(0)) window.requestAnimationFrame(fn); };
      const surface = {
        canvas,
        // `fn` once the picture just put on the canvas has had a frame of the page's to be seen in. An animation goes on from
        // there, so one that is put aside stands still.
        onSeen: (fn) => {
          const away = host.closest(".mu-bay-ghost");
          if (host.isConnected && !away) window.requestAnimationFrame(fn);
          else {
            unseen.push(fn);
            // One that stays in the page with its sash is told when the sash is back; its size says nothing then.
            away?.addEventListener("mu-back", seenAgain, { once: true });
          }
        },
        size: { width: 0, height: 0, ratio: 1 },
        room: { width: 0, height: 0 },
        params: desc.params || {},
        value: desc.value,
        api: desc.api || null,
        item: itemOfCanvas(desc),
        set: (value) => host.__onChange && host.__onChange(value),
        requestDraw: () => {
          if (frame) return;
          frame = window.requestAnimationFrame(() => {
            frame = 0;
            if (host.__surface && hooks().draw) hooks().draw(surface);
          });
        },
        nextFrame: (fn) => window.requestAnimationFrame(fn),
        cancelFrame: (id) => window.cancelAnimationFrame(id),
        setTools: (list, { onPicture = false } = {}) => {
          paintCardTools(tools, (list || []).filter((one) => one && !one.hidden), false);
          tools.classList.toggle("is-on-picture", onPicture);
          tools.hidden = !tools.children.length;
        },
        setNote: (text, { loading = false, onClick = null } = {}) => {
          note.textContent = text || "";
          note.hidden = !text;
          note.classList.toggle("is-loading", Boolean(loading));
          note.classList.toggle("is-button", Boolean(onClick));
          note.onclick = onClick ? (event) => { event.stopPropagation(); onClick(); } : null;
        },
        // `thrown`: the text is an error its drawing threw, said after what could not be done.
        setStatus: (text, { error = false, thrown = false } = {}) => {
          status.textContent = text && thrown ? t("mu.control.drawError", { message: text }) : text || "";
          status.hidden = !text;
          status.classList.toggle("is-error", Boolean(error));
        },
        setTip: (text, x = 0, y = 0) => {
          tip.textContent = text || "";
          tip.hidden = !text;
          if (!text) return;
          const room = host.getBoundingClientRect();
          look.set(tip, { left: `${Math.max(4, Math.min(x + 14, room.width - tip.offsetWidth - 4))}px`, top: `${Math.max(4, Math.min(y + 16, room.height - tip.offsetHeight - 4))}px` });
        },
        setLegend: (rows, words = "") => {
          legend.replaceChildren();
          legend.hidden = !rows;
          if (!rows) return;
          for (const one of rows) {
            const row = make("div", "mu-canvas-legend-row");
            const swatch = make("span", "mu-canvas-swatch");
            look.set(swatch, { background: one.color });
            row.append(swatch, document.createTextNode(one.text || ""));
            legend.append(row);
          }
          if (words) legend.append(Object.assign(make("div", "mu-canvas-legend-note"), { textContent: words }));
        },
        setCursor: (name) => look.set(canvas, { cursor: name || "" }),
        setAspect: (ratio) => look.set(host, { aspectRatio: ratio > 0 ? String(ratio) : "" }),
        setHeight: (pixels) => look.set(host, { height: pixels > 0 ? `${Math.round(pixels)}px` : "" }),
        setHidden: (on) => host.classList.toggle("is-hidden", Boolean(on)),
        toggleFullscreen: () => {
          if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
          else if (host.requestFullscreen) host.requestFullscreen().catch(() => {});
        },
        // A finished picture from a drawing that runs elsewhere (offscreen hooks): shown as it is.
        showFrame: (bitmap) => {
          if (!host.__surface) return bitmap.close();
          if (!canvas.__frames) canvas.__frames = canvas.getContext("bitmaprenderer");
          if (canvas.__frames) canvas.__frames.transferFromImageBitmap(bitmap);
          else bitmap.close();
        },
        setMenu: (on) => { host.__noMenu = !on; },
        // A drawing that says its own colours (a picture it draws scaled, or over a checkerboard): the eyedropper asks
        // `colourAt({x, y})`, a point on the canvas, which may answer later; null leaves it to what the page shows.
        colorSource: (colourAt) => eyedropper.source(canvas, colourAt ? (x, y, box) => {
          if (!box.width || !box.height) return null;
          return colourAt({ x: ((x - box.left) * surface.size.width) / box.width, y: ((y - box.top) * surface.size.height) / box.height });
        } : null),
        // The eyedropper, started from the drawing: the next press anywhere picks a colour (`put(hex)`), its popup
        // beginning at `at`, a point on the canvas.
        eyedrop: (put, at = null) => {
          const box = canvas.getBoundingClientRect();
          eyedropper.start(put, at ? { x: box.left + (at.x * box.width) / (surface.size.width || 1), y: box.top + (at.y * box.height) / (surface.size.height || 1) } : {});
        },
        setCanvasSize: (width, height) => look.set(canvas, width > 0 && height > 0 ? { width: `${Math.round(width)}px`, height: `${Math.round(height)}px`, flex: "none" } : { width: "", height: "", flex: "" }),
        renewCanvas: () => {
          const fresh = make("canvas", "mu-canvas-surface");
          canvas.replaceWith(fresh);
          host.__resize?.unobserve(canvas);
          canvas = fresh;
          surface.canvas = fresh;
          wire(fresh);
          surface.size = { width: 0, height: 0, ratio: 1 };
          fit();
          return fresh;
        },
        loadImage: async (src) => {
          const response = await window.fetch(src);
          if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
          const blob = await response.blob();
          try {
            return await window.createImageBitmap(blob);
          } catch (error) {
            // An SVG is read by an <img> only.
            if (!blob.type.includes("svg")) throw error;
            const address = URL.createObjectURL(blob);
            try {
              const picture = new Image();
              picture.src = address;
              await picture.decode();
              return await window.createImageBitmap(picture, { resizeWidth: picture.naturalWidth || 300, resizeHeight: picture.naturalHeight || 150 });
            } finally {
              URL.revokeObjectURL(address);
            }
          }
        },
        loadFrames: async (src) => {
          const response = await window.fetch(src);
          if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
          const blob = await response.blob();
          const still = async () => ({ frames: [{ picture: await surface.loadImage(src), time: 0 }], plays: 0 });
          if (typeof window.ImageDecoder !== "function" || !/^image\/(gif|webp|png|apng)$/.test(blob.type)) return still();
          const decoder = new window.ImageDecoder({ data: await blob.arrayBuffer(), type: blob.type });
          try {
            await decoder.tracks.ready;
            await decoder.completed;
            const track = decoder.tracks.selectedTrack;
            if (track.frameCount < 2) return await still();
            const frames = [];
            // (As many as fit: a few hundred, and no more pixels than a long clip of a large picture.)
            let room = 64e6;
            for (let index = 0; index < Math.min(track.frameCount, 240) && room > 0; index += 1) {
              const { image } = await decoder.decode({ frameIndex: index });
              room -= image.displayWidth * image.displayHeight;
              // (A frame of next to no time is shown for a tenth of a second, as a page does.)
              const time = image.duration / 1000;
              frames.push({ picture: await window.createImageBitmap(image), time: time > 10 ? time : 100 });
              image.close();
            }
            return { frames, plays: Number.isFinite(track.repetitionCount) ? track.repetitionCount + 1 : 0 };
          } finally {
            decoder.close();
          }
        },
        loadSound: (src, { loop = false, volume = 1 } = {}) => {
          // In the drawing's box: taken off the page, it stops.
          const audio = Object.assign(document.createElement("audio"), { src, loop, volume: Math.max(0, Math.min(1, volume)), preload: "auto" });
          host.append(audio);
          let refused = null;
          const forget = () => {
            if (refused) host.removeEventListener("pointerdown", refused, true);
            refused = null;
          };
          const sound = {
            get loop() { return audio.loop; },
            set loop(on) { audio.loop = Boolean(on); },
            get volume() { return audio.volume; },
            set volume(value) { audio.volume = Math.max(0, Math.min(1, Number(value) || 0)); },
            play() {
              forget();
              return audio.play().catch((error) => {
                if (error.name !== "NotAllowedError") return;
                refused = () => {
                  forget();
                  audio.play().catch(() => {});
                };
                host.addEventListener("pointerdown", refused, true);
              });
            },
            pause() {
              forget();
              audio.pause();
            },
            close() {
              sound.pause();
              audio.removeAttribute("src");
              audio.remove();
              host.__sounds.delete(sound);
            },
          };
          host.__sounds.add(sound);
          return sound;
        },
        loadVideo: (src, { onReady = null, onError = null } = {}) => {
          const video = Object.assign(document.createElement("video"), { src, muted: true, loop: true, playsInline: true, crossOrigin: "anonymous" });
          video.addEventListener("loadeddata", () => onReady && onReady(video));
          video.addEventListener("error", () => onError && onError(video));
          video.play().catch(() => {});
          return video;
        },
        // Whether a grip is worked by a click as well as by a drag (the app setting): the grips a drawing makes do the same.
        get gripClick() {
          return clickEnabled();
        },
        theme: () => {
          const style = getComputedStyle(host);
          const read = (name, fallback) => style.getPropertyValue(name).trim() || fallback;
          return {
            fg: read("--fg", "#1a1a1a"), muted: read("--fg-muted", "#6b6b6b"), accent: read("--accent", "#2563eb"),
            border: read("--border", "#d0d0d0"), bg: read("--bg-elevated", "#ffffff"),
            mono: read("--font-mono", "monospace"), sans: style.fontFamily || "sans-serif", fontSize: parseFloat(style.fontSize) || 13,
          };
        },
      };
      host.classList.toggle("is-framed", Boolean(desc.params && desc.params.framed));
      host.classList.toggle("is-fill", Boolean(desc.params && desc.params.fill));
      host.classList.toggle("is-resizable", Boolean(desc.params && desc.params.resizable));
      host.__sounds = new Set();
      host.__surface = surface;
      host.__onChange = onChange || null;
      host.__desc = desc;
      const fit = () => {
        // (Out of the page it has no size: it keeps the one it had, and its picture.)
        if (!host.isConnected) return;
        const ratio = window.devicePixelRatio || 1;
        const width = Math.max(1, Math.round(canvas.clientWidth));
        const height = Math.max(1, Math.round(canvas.clientHeight));
        if (surface.size.width === width && surface.size.height === height && surface.size.ratio === ratio) return;
        surface.size = { width, height, ratio };
        canvas.width = Math.round(width * ratio);
        canvas.height = Math.round(height * ratio);
        surface.requestDraw();
      };
      host.__resize = new window.ResizeObserver((entries) => {
        if (!host.isConnected) return;
        if (!host.closest(".mu-bay-ghost")) seenAgain();
        for (const entry of entries) {
          if (entry.target !== host) continue;
          const width = Math.round(host.clientWidth);
          const height = Math.round(host.clientHeight);
          if (surface.room.width !== width || surface.room.height !== height) {
            surface.room = { width, height };
            surface.requestDraw();
          }
        }
        fit();
      });
      host.__resize.observe(host);
      const point = (kind) => (event) => {
        const hook = hooks().pointer;
        if (!hook) return;
        const box = canvas.getBoundingClientRect();
        if (kind === "down") {
          canvas.setPointerCapture?.(event.pointerId);
          if (hooks().key) canvas.focus({ preventScroll: true });
        }
        if (kind === "wheel") event.preventDefault();
        hook(surface, {
          kind, x: event.clientX - box.left, y: event.clientY - box.top, button: event.button ?? 0, buttons: event.buttons || 0,
          deltaX: event.deltaX || 0, deltaY: event.deltaY || 0, shiftKey: Boolean(event.shiftKey), ctrlKey: Boolean(event.ctrlKey || event.metaKey),
          pointerId: event.pointerId || 0, pointerType: event.pointerType || "",
        });
      };
      const press = (event) => {
        const hook = hooks().key;
        if (!hook || /^(INPUT|SELECT|TEXTAREA)$/.test(event.target.tagName)) return;
        const taken = hook(surface, { key: event.key, shiftKey: event.shiftKey, ctrlKey: event.ctrlKey, altKey: event.altKey, metaKey: event.metaKey });
        if (taken) {
          event.preventDefault();
          event.stopPropagation();
        }
      };
      const wire = (one) => {
        host.__resize.observe(one);
        one.addEventListener("pointerdown", point("down"));
        one.addEventListener("pointermove", point("move"));
        one.addEventListener("pointerup", point("up"));
        one.addEventListener("pointercancel", point("cancel"));
        one.addEventListener("pointerleave", point("leave"));
        one.addEventListener("dblclick", point("dblclick"));
        one.addEventListener("wheel", point("wheel"), { passive: false });
        one.addEventListener("keydown", press);
        one.addEventListener("contextmenu", (event) => { if (host.__noMenu) event.preventDefault(); });
        if (hooks().key) one.tabIndex = 0;
        one.addEventListener("webglcontextlost", (event) => {
          event.preventDefault();
          // (A drawing that was put away loses its context too -- its own disposing does that -- and has nothing to redo.)
          if (host.__surface === surface && hooks().lost) hooks().lost(surface);
        });
      };
      wire(canvas);
      surface.setTools([]);
      if (hooks().attach) hooks().attach(surface);
      hooks().shown?.(surface);
      if (hooks().colorAt) surface.colorSource((point) => hooks().colorAt(surface, point));
      fit();
      surface.requestDraw();
    },
    update(host, desc) {
      host.__desc = desc;
      const surface = host.__surface;
      if (!surface) return;
      host.classList.toggle("is-fill", Boolean(desc.params && desc.params.fill));
      surface.params = desc.params || {};
      surface.value = desc.value;
      surface.api = desc.api || null;
      surface.item = itemOfCanvas(desc);
      host.classList.toggle("is-framed", Boolean(desc.params && desc.params.framed));
      desc.control?.canvas?.shown?.(surface);
      surface.requestDraw();
    },
    // Put aside with its sash, a drawing keeps its canvas as it is, and is there at once when it is back: made anew, it read its
    // pictures again before it could show anything. Not one that plays something, which goes on where nobody sees it.
    rests(host) {
      const surface = host.__surface;
      return Boolean(surface) && !host.__sounds.size && Boolean(host.__desc.control?.canvas?.rests?.(surface));
    },
    unmount(host) {
      const surface = host.__surface;
      if (!surface) return;
      host.__resize?.disconnect();
      const hooks = (host.__desc.control && host.__desc.control.canvas) || {};
      if (hooks.detach) hooks.detach(surface);
      for (const sound of [...host.__sounds]) sound.close();
      surface.colorSource(null);
      delete host.__surface;
    },
  },

  imagecard: imageCard("imagecard", false),
  imageinput: inputCard(imageCard("imageinput", true), IMAGE_OUTPUT_ONLY),

  // The audio card and the video card: the image card's own chrome -- grip,
  // the one primary action, a label, the link badge, presets, shrink, remove
  // -- over a player instead of a picture, so a voice or a clip reads as the
  // same kind of thing as a picture or a prompt. One implementation (see
  // mediaCard), told which kind it is. They wear the image card's classes
  // (the frame is the same frame) and add the player's.
  //
  // Two uses, as there: an output (`src` given): run, cancel or remove in
  // the primary place, and the file's save on the right; an input (bound to
  // an `audio` / `video` property that may be written): choose or drop a
  // file, which is kept as a file and held by its address, and remove once
  // there is one. A file dragged over it is taken; an address carried here
  // by a grip of the same kind is pasted.
  audiocard: mediaCard("audiocard", MEDIA.audio, false),
  videocard: mediaCard("videocard", MEDIA.video, false),
  audioinput: inputCard(mediaCard("audioinput", MEDIA.audio, true), MEDIA_OUTPUT_ONLY),
  videoinput: inputCard(mediaCard("videoinput", MEDIA.video, true), MEDIA_OUTPUT_ONLY),


  // A text in more than one language, as the shell's text card: the text in the language chosen
  // in the card's bar (the reader's own to begin with, else English, else what there is). A
  // language it has nothing in is there but cannot be chosen -- unless the text can be written,
  // when choosing it is how it is begun.
  multitext: {
    // The text card, over the language shown: its declaration is the text card's.
    extends: "texteditor",
    label: "mu.control.multitext",
    writes: true,
    needs: ["text", "languages"],
    render(desc, onChange) {
      const el = BUILT_IN.texteditor.render(shownIn(desc), (text) => {
        const now = el.__multi;
        onChange({ ...(now.property.get() || {}), [chosenLanguage(now)]: text });
      });
      BUILT_IN.multitext.update(el, desc);
      return el;
    },
    update(el, desc) {
      el.__multi = desc;
      BUILT_IN.texteditor.update(el, shownIn(desc));
      paintLanguages(el, desc);
    },
  },


};


// Keyed child diffing, the same rule the body renderer uses one level up:
// match by key, update in place, move only when the order really changed.
// One card of a cardgrid. Everything it does reads its position off the
// element when it happens, so the same card serves whatever element ends up
// at its place.
function cardgridCard(wrap) {
  const card = document.createElement("div");
  card.className = "mu-cardgrid-card";
  const at = () => Number(card.dataset.nodeKey);

  const handle = document.createElement("span");
  handle.className = "mu-cardgrid-handle";
  handle.draggable = true;
  handle.title = t("mu.action.dragCard");
  handle.addEventListener("pointerenter", () => {
    handle.title = t(clickEnabled() ? "mu.action.dragCardClick" : "mu.action.dragCard");
  });
  handle.innerHTML = '<i class="bi bi-grip-vertical" aria-hidden="true"></i>';
  const pickUp = () => {
    wrap.__dragging = at();
    card.classList.add("is-dragging");
    wrap.classList.add("is-dragging");
  };
  handle.addEventListener("dragstart", (event) => {
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", String(at()));
    pickUp();
  });
  // Fires on the source however the drag ended, outside the grid included.
  handle.addEventListener("dragend", () => endCardDrag(wrap));
  // Clicked instead of dragged (the setting `gripClick`): the card is picked up, and a click on a guide puts it down.
  handle.addEventListener("click", (event) => {
    if (!clickEnabled()) return;
    event.stopPropagation();
    const again = clickArmed(handle);
    endClick();
    if (again) return;
    pickUp();
    wrap.__clicking = true;
    // (The cards may be drawn again meanwhile -- a field left writes its card back -- while the grid goes on.)
    armClick({ handle, keep: ".mu-cardgrid-guide", alive: () => wrap.isConnected && wrap.__clicking, cancel: () => endCardDrag(wrap) });
  });

  const slot = document.createElement("div");
  slot.className = "mu-cardgrid-slot";

  const drop = document.createElement("button");
  drop.type = "button";
  drop.className = "mu-cardgrid-remove";
  drop.tabIndex = -1;
  drop.textContent = "\u00d7";
  drop.title = t("mu.action.rowRemove");
  drop.addEventListener("click", (event) => {
    event.stopPropagation();
    const next = [...wrap.__desc.property.items()];
    next.splice(at(), 1);
    wrap.__onChange(next);
  });

  // Where a carried card would land: before this one or after it.
  const guides = document.createElement("div");
  guides.className = "mu-cardgrid-guides";
  const guide = (where, glyph, titleKey) => {
    const one = document.createElement("button");
    one.type = "button";
    one.className = `mu-cardgrid-guide guide-${where}`;
    one.textContent = glyph;
    one.title = t(titleKey);
    one.addEventListener("dragover", (event) => {
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
      one.classList.add("is-over");
    });
    one.addEventListener("dragleave", () => one.classList.remove("is-over"));
    // The card at `from` put before or after this one.
    const putDown = (from) => {
      const target = at();
      // Moving forward, the gap left behind pulls the target back by one.
      const to =
        where === "after" ? (from < target ? target : target + 1) : from < target ? target - 1 : target;
      const next = [...wrap.__desc.property.items()];
      if (from === to || next[from] === undefined || to < 0 || to >= next.length) return;
      const [taken] = next.splice(from, 1);
      next.splice(to, 0, taken);
      wrap.__onChange(next);
    };
    one.addEventListener("drop", (event) => {
      event.preventDefault();
      one.classList.remove("is-over");
      endCardDrag(wrap);
      putDown(Number(event.dataTransfer.getData("text/plain")));
    });
    // The drop of a card picked up by a click.
    one.addEventListener("click", (event) => {
      if (!wrap.__clicking) return;
      event.stopPropagation();
      const from = wrap.__dragging;
      disarmClick();
      endCardDrag(wrap);
      putDown(from);
    });
    return one;
  };
  guides.append(guide("before", "\u2190", "mu.action.dropBefore"), guide("after", "\u2192", "mu.action.dropAfter"));

  card.append(handle, slot, drop, guides);
  return card;
}

function endCardDrag(wrap) {
  wrap.__dragging = null;
  wrap.__clicking = false;
  wrap.classList.remove("is-dragging");
  wrap.querySelectorAll(".is-dragging").forEach((one) => one.classList.remove("is-dragging"));
}


// A child as a row says it: by its own `name` when it has one, which is what
// a person calls a layer, and by its type otherwise.
function childLabel(item) {
  const own = item.props && typeof item.props.name === "string" ? item.props.name.trim() : "";
  if (own) return own;
  const def = ITEM_TYPES[item.type];
  return def ? t(def.label) : item.type;
}

// Where the add button puts a new node: just below the selection, beside
// it in its own container -- or at the end of the top level.
function insertionPoint(property) {
  const selected = property.selected();
  const node = selected ? property.locate(selected) : null;
  if (!node) return { container: property, parentId: property.item.id, index: null };
  return { container: node.container, parentId: node.container.item.id, index: node.index + 1 };
}

function getItemOf(container, id) {
  return container.children().find((child) => child.id === id) || null;
}

// The ids with one moved a step, clamped to the ends.
function moved(ids, id, by) {
  const next = [...ids];
  const from = next.indexOf(id);
  const to = Math.max(0, Math.min(next.length - 1, from + by));
  if (from < 0 || to === from) return next;
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}


// A file from outside let go on an input's own body, while the control is an input: its `take` reads it.
// (A card with a port also takes a picture by the port's guides, over this: render/portdrag.js.)
function takesFiles(host, take) {
  const place = () => (host.__input ? { place: "input", take } : null);
  const offered = (event) =>
    event.dataTransfer && [...event.dataTransfer.types].includes("Files") ? offersFor(carriedFile(), place())[0] : null;
  host.addEventListener("dragover", (event) => {
    const offer = offered(event);
    if (!offer) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = offer.effect;
    host.classList.add("is-dragover");
  });
  host.addEventListener("dragleave", () => host.classList.remove("is-dragover"));
  host.addEventListener("drop", (event) => {
    const offer = offered(event);
    if (!offer) return;
    event.preventDefault();
    host.classList.remove("is-dragover");
    offer.run(carriedFile("", { files: event.dataTransfer.files }));
  });
}

// What this file registers, once the modules it uses are handed in (index.js).
export function install() {
  registerReceiver("input.file", {
    carries: "file",
    at: "input",
    order: 20,
    offer: (to) => [{ guide: "take", effect: "copy", run: (held) => to.take(held.files[0]) }],
  });
  for (const [name, def] of Object.entries({ ...BUILT_IN, ...BADGE_CARD })) registerControl(name, def);
}
