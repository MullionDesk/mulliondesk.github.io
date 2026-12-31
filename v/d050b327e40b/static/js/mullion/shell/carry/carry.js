/* carry: what is carried, where it may be put down, and who is called when it is
 * (plugins/docsviewer/docs/archive/drag-and-ports-proposal.md 3). No DOM: the page reports what is picked up
 * and what it is held over (render), and asks here what each place offers. What
 * happens when it is put down stays with whoever owns that: ports pastes and
 * links, shares makes the same property, a list puts an entry in another place,
 * the layout moves a window.
 *
 * What is carried is described by its kind of thing:
 *   { type: "port", address }           a property, an entry of a list or a field of one, by its grip
 *   { type: "window", id, standsFor? }  a window, by its handle
 *   { type: "badge", key, index }       a badge of a set of tag lists (`key` the list it is from)
 *   { type: "file", kind, ... }         a file from outside; the page says what it holds when it is let go
 *
 * A place is an address (of a port), or an object saying what it is with `place`
 * ({ place: "window", window, side }), so that a receiver is only asked about the
 * places it takes.
 *
 * A receiver is registered once, by the module that owns what it does:
 *   registerReceiver(name, { carries: "port", at: "port", order, offer(to, carried) })
 * `at` is the kind of place (default "port", an address). `offer` answers, for one
 * place and what is carried, the guides it offers there, each
 *   { guide, icon, effect, run(carried), disabled?, title?, kind?, choices? }
 * -- `guide` the name of the guide (paste, link, share, move), `effect` what the
 * pointer says (copy, link, move), `run` what is done when it is put down there,
 * `title` the translation key said on a guide that is shown but cannot be used,
 * `says: true` when `run` says all it changes itself (a write of a value, or its module's change), so that
 * whoever ran it has only that drawn again and not every window,
 * `kind` the kind a place that keeps what it is given as it is will keep it as (its add guide says it),
 * `choices` [{ kind }] when the guide asks first which of several kinds (a menu under it): `run` is
 * then given the one chosen as its second argument.
 * Guides are offered in the receivers' `order`. */

const receivers = [];

export function registerReceiver(name, receiver) {
  if (typeof name !== "string" || !name) throw new Error("a receiver needs a name");
  if (!receiver || typeof receiver.offer !== "function" || typeof receiver.carries !== "string") {
    throw new Error(`receiver ${name} needs what it carries and an offer function`);
  }
  if (receivers.some((one) => one.name === name)) throw new Error(`receiver ${name} registered twice`);
  receivers.push({ name, order: Number(receiver.order) || 0, carries: receiver.carries, at: receiver.at || "port", offer: receiver.offer });
  receivers.sort((a, b) => a.order - b.order);
}

// What is carried when a port's grip is taken hold of, a window's handle, a badge, a file from outside.
export const carriedPort = (address) => ({ type: "port", address });
export const carriedWindow = (id, standsFor) => ({ type: "window", id, ...(standsFor ? { standsFor } : {}) });
export const carriedBadge = (key, index) => ({ type: "badge", key, index });
export const carriedFile = (kind = "", holds = {}) => ({ type: "file", kind, ...holds });

// Every guide the place `to` offers for what is carried, in order. Empty when it
// offers nothing (the page then puts no guides there).
export function offersFor(carried, to) {
  if (!carried || !to) return [];
  const at = to.place || "port";
  const out = [];
  for (const one of receivers) {
    if (one.carries !== carried.type || one.at !== at) continue;
    const offers = one.offer(to, carried) || [];
    for (const offer of offers) {
      if (!offer || typeof offer.run !== "function" || typeof offer.guide !== "string") continue;
      out.push({ receiver: one.name, effect: "copy", ...offer });
    }
  }
  return out;
}

/** The receivers by name, what they carry and where, for a reader of the page (the wiki, a test). */
export const receiverNames = () => receivers.map((one) => ({ name: one.name, carries: one.carries, at: one.at, order: one.order }));
