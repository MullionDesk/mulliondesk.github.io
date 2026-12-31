/* Dragging a card's grip (its port) to paste, link, share or move it, and the
 * places that take one (sinks). Split out of mount.js (2026-11-11); part of
 * the mount module. */
import { holdForPaint, refreshAll } from "./items.js";
import { ICONS, VALUE_TYPES, getItem, kindLabel, t, HTMLVideoElement, document, getComputedStyle, window, presentPort, carriedPort, offersFor, carriedValue, portOffers, whileOffering, fileOffers } from "./deps.js";
import { GUIDE_ICONS, dropGuides, fitGuides, guidesWhenSeen, ofSashAway, portGuide, syncLinkBadge, unseenRows } from "./view.js";
import { stageEl } from "./frames.js";
import { armClick, clickArmed, clickEnabled, disarmClick, endClick } from "./clickmode.js";
import { openMenu } from "./pageaccess.js";

let portDrag = null; // the port whose grip is held
let clicked = null; // { grip, transfer } while a move begun by a click on the grip waits for its guide to be clicked
/** The port whose grip is held now, or null (for mount.js: what may be dropped where). */
export const portDragged = () => portDrag;











// ---- walking a path ---------------------------------------------------------
// Every place a path can lead -- the property, a field, an element, a piece
// that is not a field -- is a node that can say what it is carried as, what
// it takes, what it carries, and how a value is put into it. The rest of
// this section asks nodes and never looks at what they are made of.











export function showNoDrag(card) {
  if (!card || card.querySelector(":scope > .mu-port-guides.is-nodrag")) return;
  const guides = document.createElement("div");
  guides.className = "mu-port-guides is-refused is-nodrag";
  guides.append(Object.assign(document.createElement("span"), { textContent: t("mu.port.noDrag") }));
  // The guide is laid over the card, so the card has to hold it.
  const placed = getComputedStyle(card).position === "static";
  if (placed) card.style.position = "relative";
  card.append(guides);
  const done = () => {
    guides.remove();
    if (placed) card.style.position = "";
    window.removeEventListener("pointerup", done, true);
  };
  window.addEventListener("pointerup", done, true);
  setTimeout(done, 1400);
}

// Said once, on a grip, for the card `cardOf` finds when it is held.
// mount: a card's own grip does not start a window drag.

export function wireNoDrag(grip, cardOf) {
  if (grip.__noDrag) return;
  grip.__noDrag = true;
  grip.addEventListener("pointerdown", () => {
    if (grip.classList.contains("is-inert")) showNoDrag(cardOf());
  });
}

// An address a screen gives that leads nowhere is the screen's mistake: a port
// is only what a binding can name (plugins/docsviewer/docs/archive/drag-and-ports-proposal.md 4.2). Said
// once per address, so it is seen without flooding every redraw.
const unreachable = new Set();
function checkAddress(port) {
  if (!port || !port.item || !getItem(port.item)) return;
  const facts = presentPort(port);
  if (facts.held) return;
  const key = facts.key;
  if (unreachable.has(key)) return;
  unreachable.add(key);
  console.warn("Mullion: a port address leads nowhere", port);
}

// The address a card stands for, read back from what attachPort wrote on it (the drag reads it
// when it starts, so a control that is pointed somewhere else only has to attach again).
export function readAddress(card) {
  const port = { item: card.dataset.portItem, key: card.dataset.portKey };
  if (card.dataset.portPath) {
    try {
      const steps = JSON.parse(card.dataset.portPath);
      port.path = Array.isArray(steps) ? steps.filter((one) => typeof one === "string" && one) : [];
    } catch {
      port.path = [];
    }
  }
  return port;
}

export function attachPort(card, grip, port) {
  checkAddress(port);
  card.classList.add("mu-port");
  syncLinkBadge(grip.parentElement, port);
  card.dataset.portItem = port ? port.item : "";
  card.dataset.portKey = port ? port.key : "";
  const steps = port ? presentPort(port).steps : [];
  card.dataset.portPath = steps.length ? JSON.stringify(steps) : "";
  // Always there (every card has one); with nothing to carry it is greyed
  // and, held, says it cannot be dragged (see showNoDrag).
  grip.hidden = false;
  grip.disabled = false;
  grip.classList.toggle("is-inert", !port);
  wireNoDrag(grip, () => card);
  if (grip.__portWired) return;
  grip.__portWired = true;
  grip.draggable = true;
  // The drag is the browser's, and a mousedown that is cancelled never
  // starts one. A control that keeps the focus where it is by cancelling
  // mousedown on its buttons would otherwise leave a grip that looks
  // draggable and silently is not -- the capture phase runs first on the
  // grip itself, so the cancel is made a no-op for this event.
  grip.addEventListener(
    "mousedown",
    (event) => {
      event.preventDefault = () => {};
    },
    true
  );
  grip.addEventListener("dragstart", (event) => carryFrom(event, card));
  grip.addEventListener("dragend", () => {
    // Let go on the way inside a card: the drag is over, the move is not (carryOn).
    if (resting) resting = false;
    else endPortMove();
  });
  // The grip's words say whether it is also clicked (the setting can change while the page is open).
  grip.addEventListener("pointerenter", () => {
    if (!grip.classList.contains("is-inert")) grip.title = t(clickEnabled() ? "mu.port.gripClick" : "mu.port.grip");
  });
  grip.addEventListener("click", (event) => clickGrip(event, card, grip));
}

// A click on a grip is the drag in two steps: the move begins as a drag's does (the very `dragstart`, so whatever else
// listens to it -- a layer's node, which also asks where within the layer it may go -- begins too), and a click on one of
// its guides is the drop. A click on the same grip again, a click anywhere else, or Escape puts it back, with the
// `dragend` a drag would end with. (The setting `gripClick` says whether a click does this; a drag always does.)
function clickGrip(event, card, grip) {
  // (A move waiting after a drag is put back by its grip as well, whatever the setting.)
  if ((!clickEnabled() && !clicked) || grip.classList.contains("is-inert")) return;
  event.stopPropagation();
  const again = clickArmed(grip);
  endClick();
  endPortMove();
  if (again || !clickEnabled()) return;
  const transfer = new DataTransfer();
  const start = new DragEvent("dragstart", { bubbles: true, cancelable: true, dataTransfer: transfer });
  grip.dispatchEvent(start);
  // Refused (carryFrom said so on the card): nothing begins.
  if (start.defaultPrevented) return;
  waitForClick(grip, transfer);
}

// The next click answers: on a guide what it says, on the way inside or outside more guides, anywhere else nothing.
function waitForClick(grip, transfer, more = {}) {
  clicked = { grip, transfer };
  armClick({ handle: grip, keep: ".mu-port-guide, .mu-port-guides.is-pick", stay: ".guide-inside, .guide-outside", after: true, cancel: endPortMove, ...more });
}

// A drag let go on the way inside a card (or out of it): its end is still to come (`resting`), and the move waits for a click.
// (Whatever is drawn at that end: the grip may be another element after it.)
let resting = false;
function carryOn(grip) {
  resting = true;
  waitForClick(grip, new DataTransfer(), { alive: () => Boolean(portDrag) });
}

// A drag begun on a grip, carrying the card's port: what `attachPort` wires, and the grip a window's title bar
// wears for the card that fills it (its own header is hidden then).
export function carryFrom(event, card) {
    event.stopPropagation();
    const from = readAddress(card);
    const carried = carriedValue(from);
    if (!carried) {
      // Refused, and said so on the card: not a grip that does nothing.
      event.preventDefault();
      showNoDrag(card);
      return;
    }
    const { kind, value } = carried;
    event.dataTransfer.effectAllowed = "copyLinkMove";
    // The text as well, so a grip dropped outside Mullion -- into a text
    // box anywhere -- still puts down what it was carrying. Only for what is
    // text: a picture's or a voice's address is no sentence, and a text field
    // taking it as one was never what was meant.
    const media = MEDIA_KINDS.has(kind);
    const plain = media ? "" : carried.text;
    event.dataTransfer.setData(PORT_MIME, kind || "");
    if (!media) event.dataTransfer.setData("text/plain", String(plain ?? ""));
    // What is being held, shown with the pointer: its kind and what it is.
    const chip = dragChip(kind, card, value, plain);
    event.dataTransfer.setDragImage(chip, 14, 14);
    setTimeout(() => chip.remove(), 0);
    startPortMove(from, card, event.currentTarget || event.target);
}

// Kinds whose value is an address of a file, not words.
export const MEDIA_KINDS = new Set(["image", "list:picture", "video", "audio"]);

export const PORT_MIME = "application/x-mullion-port";

// The icon of a kind's type (a list: a collection).
function kindIcon(kind) {
  if (typeof kind === "string" && kind.startsWith("list:")) return "collection";
  const def = Object.values(VALUE_TYPES).find((one) => one.port === kind || one.stash === kind) || VALUE_TYPES[kind] || {};
  return ICONS[def.icon] || def.icon || "box";
}

// What a grip is holding, drawn small to go with the pointer: the kind's
// icon and name, then a glimpse -- a picture's thumbnail, the first words of
// a text. An element is needed in the page for the browser to take a
// snapshot of; it is gone again at once.
export function dragChip(kind, card, value, plain) {
  const def = Object.values(VALUE_TYPES).find((one) => one.port === kind) || {};
  const chip = document.createElement("div");
  chip.className = "mu-drag-chip";
  const head = document.createElement("div");
  head.className = "mu-drag-chip-head";
  head.append(
    Object.assign(document.createElement("i"), { className: `bi bi-${ICONS[def.icon] || def.icon || (kind === "text" ? "fonts" : "box-arrow-up-right")}` }),
    Object.assign(document.createElement("span"), {
      textContent: kind === "text" ? t("mu.vtype.string") : def.label ? t(def.label) : String(kind || ""),
    })
  );
  chip.append(head);
  const media = card.querySelector("img, video");
  if (media && (kind === "image" || kind === "video" || kind === "list:picture")) {
    const thumb = media.cloneNode(false);
    thumb.className = "mu-drag-chip-thumb";
    if (thumb instanceof HTMLVideoElement) thumb.muted = true;
    chip.append(thumb);
  } else if (typeof plain === "string" && plain.trim()) {
    chip.append(Object.assign(document.createElement("div"), { className: "mu-drag-chip-text", textContent: plain.trim().replace(/\s+/g, " ").slice(0, 80) }));
  } else if (Array.isArray(value)) {
    chip.append(Object.assign(document.createElement("div"), { className: "mu-drag-chip-text", textContent: String(value.length) }));
  }
  document.body.append(chip);
  return chip;
}

// The header of what a card or a window is: where the way back out of it stands.
const headOf = (el) => el.__portHead || el.querySelector(":scope > .mu-card-head, :scope > .mu-sidecard-head, :scope > .mu-titlebar");

// ...as it is now: a card that fills its window has its header put away, and the window's title bar is its own then, as it is a
// whole item's. (None: at its corner.)
function wayOutOn(el) {
  const head = headOf(el);
  if (head ? head.getClientRects().length : !el.classList.contains("mu-item")) return head;
  const bar = el.closest(".mu-window")?.querySelector(":scope > .mu-titlebar");
  return bar && !bar.querySelector(":scope > .mu-port-guides") ? bar : null;
}

// `grip`: what the move was begun on.
export function startPortMove(from, sourceCard, grip) {
  portDrag = from;
  resting = false;

  // Which ports are offered something, first: a port with ports inside it
  // (a list and its rows) puts its guides on its header only while its rows
  // have guides of their own, and over the whole of itself otherwise. What each
  // place offers is asked of carry: the guides and what each does are their
  // owners' (ports' paste and link, shares' share, a list's move).
  // The list the carried entry is in, or an entry inside the carried list:
  // nothing to offer either way.
  const cards = [...stageEl().querySelectorAll(".mu-port")].filter((card) => !ofSashAway(card) && !card.contains(sourceCard) && !sourceCard.contains(card));
  // Places that take a value without being one: a list's add button, which
  // makes a new entry out of what is dropped on it (what each offers is its
  // receiver's in carry).
  stageEl().querySelectorAll(".mu-dropzone").forEach(sinkWindowOf);
  // Not the place it is being carried from; from inside it, the receiver says (a board's own card is not put down
  // on its own board again, a read-only one shown there is).
  const sinks = [...stageEl().querySelectorAll(".mu-port-sink")].filter((sink) => sink.__sink && !ofSashAway(sink) && !sourceCard.contains(sink));
  const { answers, selfOffers, sinkOffers } = whileOffering(() => {
    const carried = carriedPort(from);
    return {
      answers: portOffers(from, cards.map((card) => readAddress(card))),
      // The card carried, on itself (ports' and shares' guides at "self").
      selfOffers: offersFor(carried, { place: "self", address: from }),
      sinkOffers: sinks.map((sink) => offersFor(carried, { place: "sink", sink: sink.__sink, inside: sink.contains(sourceCard) })),
    };
  });
  // Where something may go, each said once: its guides over the whole of it (`cover`), those that add to it (`add`, which
  // stand over its add button, `zone`), or that it takes nothing (`refused`).
  const places = new Map();
  const placeOf = (el) => {
    if (!places.has(el)) places.set(el, { el, cover: [], add: [], zone: null, refused: false, up: null, inside: [], inner: false, quiet: false, open: false, shown: "", made: [] });
    return places.get(el);
  };
  // Where the guides that add to a list stand, measured for all before the first guide is put in: a guide put in between
  // two readings has the whole page laid out again for each.
  // A control that draws the list's add button itself (a tag list's, after its badges) marks its box
  // `data-add-zone`: the card's own is hidden then.
  // An add button folded away (a narrow bar's, into its menu) has no room for a guide: its card's header takes it.
  // (In a row out of sight only what is said of it: asked anything more, the browser styles and lays out that row for it.)
  const away = unseenRows();
  const shown = (one) => Boolean(one) && (away(one) ? !one.closest("[hidden], .mu-card-head.is-folded .mu-nodecard-tools") : one.getBoundingClientRect().width > 0);
  const zoneOf = (card) => {
    const own = card.__addZone && !card.__addZone.hidden && card.__addZone.isConnected ? card.__addZone : null;
    const found = own || [...card.querySelectorAll("[data-add-zone]")].find((one) => one.closest(".mu-port") === card) || null;
    const head = headOf(card);
    return shown(found) ? found : found && shown(head) ? head : null;
  };
  cards.forEach((card, i) => {
    const answer = answers[i];
    if (!answer) return;
    const place = placeOf(card);
    const given = answer.guides || [];
    // (One that takes elements but has no add button -- `__addOver`: a layer nothing is added to by hand -- has "add" among its own.)
    const plain = card.__addOver ? given : given.filter((one) => one.place !== "add");
    // A card shown read-only (what it shares is read-only: a variable the shell provides) takes nothing pasted
    // or linked into it; what it offers is to be shared.
    place.cover = card.dataset.portReadonly === "1" ? plain.filter((one) => one.guide === "share" || one.guide === "shareThrough") : plain;
    place.refused = Boolean(answer.refused) || (!place.cover.length && (plain.length > 0 || !given.length));
    if (given.length > plain.length) {
      const zone = zoneOf(card);
      // (An add button that takes what is dropped its own way -- a sink a control set -- offers its own guides.)
      if (zone && !zone.__sink) Object.assign(place, { zone, add: given.filter((one) => one.place === "add") });
    }
  });
  sinks.forEach((sink, i) => {
    if (!sinkOffers[i].length) return;
    const choices = sinkOffers[i].map((offer) => ({ ...offer, sink: true }));
    const card = sink.closest(".mu-port");
    const list = card && card !== sink && places.get(card);
    if (list && !list.refused && (card.__addZone === sink || sink.matches("[data-add-zone]"))) Object.assign(list, { zone: sink, add: choices });
    else placeOf(sink).cover.push(...choices);
  });
  // One inside another: the outer's guides alone, with one more that goes inside (as a group's among windows): the guides of
  // what is in it then stand in place of its own, and the way back out on its header. Only what takes something itself is a
  // step on the way in; what the carried card is in is open from the first (putting it beside its own takes no more than before).
  const takes = (place) => place.cover.some((one) => !one.disabled);
  for (const place of places.values()) {
    const offered = place.cover.length || place.add.length;
    for (let up = place.el.parentElement; up; up = up.parentElement) {
      const outer = places.get(up);
      if (!outer) continue;
      if (takes(outer)) {
        place.up = outer;
        if (offered) outer.inside.push(place.el);
        break;
      }
      // What takes nothing itself says so only where nothing in it does.
      if (offered) outer.quiet = true;
    }
  }
  // Whether there is anything to go in for: folded away, it is not. (Asked as its guides are put in, and only then. Of what is
  // in a row out of sight only what is said of it, as `shown` above: asked anything more, the browser lays out the row for it.)
  const goesIn = (place, unseenNow = unseenRows()) => place.inside.some((el) => (unseenNow(el) ? !el.closest("[hidden]") : el.checkVisibility?.() !== false));
  // (The carried card's own guides, copy and the like, are inside it as well.)
  for (const place of places.values()) {
    if (!takes(place) || !place.el.contains(sourceCard)) continue;
    place.open = selfOffers.length > 0 || goesIn(place);
  }
  sourceCard.classList.add("is-port-source");
  document.body.classList.add("is-port-moving");

  // What a guide does, once the move has ended: the guides are gone from the screen first, and what it changed is drawn the
  // frame after -- once, whoever asked for it (the ports, the values, this). Drawn at once, they would stay in sight for as long
  // as that takes, which on a page of some hundred cards is half a second and more.
  const putDown = (act, held, box) => {
    holdForPaint();
    act(held, box);
  };
  const overGuide = (button, effect) => {
    button.addEventListener("dragover", (event) => {
      if (!portDrag || button.disabled) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = effect;
      button.classList.add("is-over");
    });
    button.addEventListener("dragleave", () => button.classList.remove("is-over"));
  };
  const wire = (button, effect, act) => {
    overGuide(button, effect);
    button.addEventListener("drop", (event) => {
      event.preventDefault();
      const carried = portDrag;
      // Where the guide stood, for what it asks under it (the guides are gone once the move ends).
      const box = button.getBoundingClientRect();
      endPortMove();
      if (carried) putDown(act, carried, box);
    });
    // The drop of a move started by a click on the grip.
    button.addEventListener("click", (event) => {
      if (!clicked || !portDrag || button.disabled) return;
      event.preventDefault();
      event.stopPropagation();
      const carried = portDrag;
      const box = button.getBoundingClientRect();
      endPortMove();
      putDown(act, carried, box);
    });
  };

  // One guide of a place, and what it does.
  const guideOf = (place, offer) => {
    if (offer.sink) {
      // A place that keeps a value as the kind it is says which: "テキストを追加".
      const button = portGuide(offer.guide, offer.icon, offer.label || (offer.kind ? t("mu.port.addType", { name: kindLabel(offer.kind) }) : ""));
      wire(button, offer.effect, (held, box) => {
        // Other kinds it could be put down as: asked under where the guide was, the one chosen is what is put.
        if (offer.choices) {
          openMenu({ at: { x: box.left, y: box.bottom + 4 } }, offer.choices.map((one) => ({
            icon: kindIcon(one.kind),
            label: kindLabel(one.kind),
            run: () => {
              offer.run(carriedPort(held), one);
              refreshAll();
            },
          })));
          return;
        }
        offer.run(carriedPort(held));
        refreshAll();
      });
      return button;
    }
    const card = place.el;
    if (offer.place === "add") {
      const label = offer.as ? t("mu.port.addAs", { name: t(offer.as) }) : "";
      const button = portGuide(offer.guide, offer.icon, label);
      if (label) button.title = label;
      wire(button, offer.effect, (held) => {
        // The list's own way of taking an element (its add's `put`), else the element added as it is.
        const put = card.__add && card.__add.put;
        const added = put && offer.make ? offer.make(held) : offer.run(held);
        const taken = (elements) => {
          if (put && offer.make) for (const element of elements) put(element);
          refreshAll();
        };
        // (What a conversion answers later is put when it is here.)
        if (added && typeof added.then === "function") added.then(taken);
        else taken(added);
      });
      return button;
    }
    // On a node of a layer, what it goes into is named: "cfg に貼り付け", "cfg にリンク".
    const into = card.dataset.portName && (offer.guide === "paste" || offer.guide === "link") ? t(`mu.port.${offer.guide}Into`, { name: card.dataset.portName }) : offer.as ? t("mu.port.addAs", { name: t(offer.as) }) : "";
    const button = portGuide(offer.guide, offer.icon, into);
    if (into) button.title = into;
    if (offer.disabled) {
      button.disabled = true;
      if (offer.title) button.title = t(offer.title);
    }
        wire(button, offer.effect, (held) => {
      offer.run(held);
      refreshAll(offer.says ? { fromControl: true } : undefined);
    });
    return button;
  };
  // Inside a place, or back out of it: the move goes on with other guides. Let go on it, a drag ends there and the move waits for
  // a click, as a window's does.
  const stepOf = (place, name) => {
    const button = portGuide(name, GUIDE_ICONS[name]);
    button.title = t(`mu.port.${name}Hint`);
    const step = (event) => {
      event.preventDefault();
      event.stopPropagation();
      place.open = name === "inside";
      paint();
    };
    overGuide(button, "move");
    button.addEventListener("drop", (event) => {
      if (!portDrag) return;
      carryOn(grip);
      step(event);
    });
    button.addEventListener("click", (event) => {
      if (clicked && portDrag) step(event);
    });
    return button;
  };
  const overlay = (on, guides, className = "") => {
    const over = document.createElement("div");
    over.className = `mu-port-guides${className}`;
    over.append(...guides);
    on.append(over);
    return over;
  };
  // The guides of one place put in as `how` it is shown; answers them.
  const put = (place, how) => {
    const adding = () => place.add.map((offer) => guideOf(place, offer));
    const over = [];
    if (how === "open") {
      const head = wayOutOn(place.el);
      over.push(overlay(head || place.el, [stepOf(place, "outside")], head ? " is-way-out" : " is-way-out is-corner"));
    } else if (place.refused && !place.quiet) {
      over.push(overlay(place.el, [Object.assign(document.createElement("span"), { textContent: t("mu.port.refused") })], " is-refused"));
    } else if (place.cover.length && !place.quiet) {
      // With what adds to it, which stands over its add button only where the button is not under this.
      return [overlay(place.el, [...place.cover.map((offer) => guideOf(place, offer)), ...adding(), ...(place.inner ? [stepOf(place, "inside")] : [])])];
    }
    if (place.zone && place.add.length) over.push(overlay(place.zone, adding()));
    return over;
  };
  // Those in the rows of a long list that are out of sight are put in as they come into it. (Not among the nodes of a layer one
  // is carried from: there it is moved within the layer, by guides of the layer's own, which take the place of these at once.)
  const within = sourceCard.matches(".mu-layer-node");
  const reached = (place) => !place.up || (place.up.open && reached(place.up));
  // What each place shows, as the ones open now say: only where that is another thing than before.
  const paint = (more = []) => {
    const unseenNow = unseenRows();
    const now = [];
    for (const place of places.values()) {
      const how = !reached(place) ? "" : place.open ? "open" : "closed";
      if (how !== place.shown) now.push([place, how]);
    }
    // (Asked of all before the first is taken away or put in.)
    const later = now.map(([place, how]) => how && unseenNow(place.el) && !(within && place.el.matches(".mu-layer-node")));
    now.forEach(([place, how], i) => {
      if (how === "closed" && !later[i]) place.inner = goesIn(place, unseenNow);
    });
    for (const [place, how] of now) {
      place.shown = how;
      for (const one of place.made.splice(0)) one.remove();
    }
    const fresh = [...more];
    const fill = (place, how) => {
      place.made = put(place, how);
      return place.made;
    };
    now.forEach(([place, how], i) => {
      if (!how) return;
      if (later[i]) guidesWhenSeen(place.el, () => {
        if (place.shown !== how || place.made.length) return [];
        place.inner = goesIn(place);
        return fill(place, how);
      });
      else fresh.push(...fill(place, how));
    });
    // Where the words do not fit (a small card), the guides are their icons alone.
    fitGuides(fresh, { insight: true });
  };

  // The card carried, on itself: copy it, cut it, and paste, link or share what is copied into it (ports' and
  // shares' guides at "self"). Not on a card the carried one is inside of or holds -- those offer nothing.
  const mine = [];
  if (selfOffers.length) {
    const guides = document.createElement("div");
    guides.className = "mu-port-guides is-self";
    sourceCard.append(guides);
    mine.push(guides);
    sourceCard.classList.add("has-self-guides");
    for (const offer of selfOffers) {
      const button = portGuide(offer.guide, offer.icon);
      if (offer.disabled) {
        button.disabled = true;
        if (offer.title) button.title = t(offer.title);
      }
      guides.append(button);
      wire(button, offer.effect, () => {
        offer.run();
        refreshAll();
      });
    }
  }

  paint(mine);
  window.addEventListener("resize", fitAgain);
}

// The page made wider or narrower while guides are out.
const fitAgain = () => fitGuides([...stageEl().querySelectorAll(".mu-port-guides:not(.is-pick)")]);

// For a control: make `el` take dropped values -- `accepts` the kinds it
// takes (exactly; no conversion), `put(value, kind, sourceType)` what it does
// with one. `sourceType` is the property's exact type when available. What a
// place so marked offers is carry's to say (interaction's "sinks" receiver).
// A drop strip that makes its whole window take what is carried (parts dropzone, `window`): that window, as it is now.
export function sinkWindowOf(zone) {
  const win = zone.__windowSink ? zone.closest(".mu-window") : null;
  if (!win || win.__sink === zone.__windowSink) return;
  win.classList.add("mu-drop-window");
  attachSink(win, zone.__windowSink);
}

export function attachSink(el, sink) {
  el.classList.add("mu-port-sink");
  el.__sink = sink;
}

// The card being carried takes nothing. Its own text field would otherwise
// take the text the drag carries for the world outside -- a caret showed in
// it, and letting go there pasted the text into itself.
// And no text field takes it by the browser's own rules: a field already has
// guides (paste, link) for what is carried, and the native drop wrote the
// carried text -- or an address -- into it behind them.

export function endPortMove() {
  portDrag = null;
  window.removeEventListener("resize", fitAgain);
  disarmClick();
  // A move begun by a click ends as a drag's does, for whoever else waits on the end of it.
  if (clicked) {
    const { grip, transfer } = clicked;
    clicked = null;
    grip.dispatchEvent(new DragEvent("dragend", { bubbles: true, cancelable: true, dataTransfer: transfer }));
  }
  document.body.classList.remove("is-port-moving");
  dropGuides();
  stageEl().querySelectorAll(".is-port-source").forEach((one) => one.classList.remove("is-port-source", "has-self-guides"));
}





// apps: app frames saved by older versions, brought up to date.

// ---- a file from outside ----------------------------------------------------
// A picture file dragged in from the desktop: every card whose port takes a picture shows a paste guide
// over itself while the file is over the page, and the file let go on one is kept (as a picture chosen
// in an image card is) and pasted into that port -- a card with no drop of its own (an item's input
// shown read-through, a field inside a value) takes it the same as one that has. Only the innermost
// of cards one inside the other (a picture of a list, not the list).
const FILE_KINDS = [["image/", "image"]];
let fileDrag = null; // { kind, prefix } while a file from outside is over the page

function fileKindOf(event) {
  const dt = event.dataTransfer;
  if (!dt || ![...(dt.types || [])].includes("Files")) return null;
  for (const item of dt.items || []) {
    if (item.kind !== "file") continue;
    const found = FILE_KINDS.find(([prefix]) => String(item.type || "").startsWith(prefix));
    if (found) return { prefix: found[0], kind: found[1] };
  }
  return null;
}

const readAsDataUrl = (file) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error || new Error(t("mu.value.fileUnreadable")));
    reader.readAsDataURL(file);
  });

// A drag entering the page (install.js): a file of a kind a port takes starts the guides, once.
export function fileEntered(event) {
  if (portDrag || fileDrag) return;
  const found = fileKindOf(event);
  if (found) startFileMove(found);
}

function startFileMove(found) {
  fileDrag = found;
  const cards = [...stageEl().querySelectorAll(".mu-port")].filter((card) => !ofSashAway(card) && card.dataset.portReadonly !== "1");
  const answers = whileOffering(() => fileOffers(found.kind, cards.map((card) => readAddress(card))));
  // (Also one that stands inside another's card without being a part of its value: the Preview's.)
  const taking = cards.filter((card, i) => answers[i] && card.checkVisibility?.() !== false);
  const holding = new Set();
  for (const one of taking) for (let up = one.parentElement?.closest(".mu-port"); up; up = up.parentElement?.closest(".mu-port")) holding.add(up);
  cards.forEach((card, i) => {
    if (!answers[i] || holding.has(card)) return;
    const [offer] = answers[i].guides;
    const guides = document.createElement("div");
    guides.className = "mu-port-guides is-file";
    const button = portGuide(offer.guide, offer.icon);
    guides.append(button);
    card.append(guides);
    // The whole cover takes it, not only the button: the card's own drop (an image card's) is not reached.
    guides.addEventListener("dragover", (event) => {
      event.preventDefault();
      event.stopPropagation();
      event.dataTransfer.dropEffect = offer.effect;
      button.classList.add("is-over");
    });
    guides.addEventListener("dragleave", (event) => {
      if (!guides.contains(event.relatedTarget)) button.classList.remove("is-over");
    });
    guides.addEventListener("drop", async (event) => {
      event.preventDefault();
      event.stopPropagation();
      const file = [...(event.dataTransfer.files || [])].find((one) => String(one.type || "").startsWith(found.prefix));
      // Asked again where the card points now: it may have been drawn again since the guides went up.
      const [now] = fileOffers(found.kind, [readAddress(card)]);
      endFileMove();
      if (!file || !now) return;
      try {
        if (await now.guides[0].run({ dataUrl: await readAsDataUrl(file) })) refreshAll();
      } catch (error) {
        console.warn("Mullion: a dropped file could not be read", error);
      }
    });
  });
  fitGuides(stageEl().querySelectorAll(".mu-port-guides.is-file"));
}

export function endFileMove() {
  if (!fileDrag) return;
  fileDrag = null;
  dropGuides(".is-file");
}
