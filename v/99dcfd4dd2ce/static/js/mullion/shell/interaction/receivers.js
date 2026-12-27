// The places interaction answers for in carry (shell/carry): a place that takes a value without being one
// (a list's add button, a history's restore: a "sink"), a port that takes a file from outside, and where a
// window being moved can go or be linked. Finding those places on screen, their guides and the drag are render's.
export function registerReceivers({ registerReceiver, carriedFacts, canPutKind, putValue, convertibleKinds, keepFile, portLabel, linkCarried, chooseLink, windowActions }) {
  // What a control made take dropped values (`attachSink`): { accepts, put, icon?, label?, modes? }.
  registerReceiver("sinks", {
    carries: "port",
    at: "sink",
    order: 40,
    offer: (to, carried) => {
      const spec = to.sink;
      const facts = carriedFacts(carried.address);
      // Only the kinds it names, as they are: a sink is asked for something specific (text or tags for a new
      // prompt), and a whole list read as text is not that. "*": any kind at all (the Scratch Board's strip).
      if (!facts.kind || !((spec.accepts || []).includes("*") || (spec.accepts || []).includes(facts.kind))) return [];
      // Carried from inside it (`inside`): a card of its own, which it holds already, is not put down on it again; one shown
      // there read only (the Scratch Board's copied value) is put as a thing of its own.
      if (to.inside && facts.writable) return [];
      // `modes` (["paste", "link"]): the guides a card has, for a place that can keep following where a value
      // came from -- `put` is then told which, and the address it came from. A function of the kind carried
      // gives them for that kind (none: the one add guide).
      const modes = typeof spec.modes === "function" ? spec.modes(facts.kind) : spec.modes;
      if (Array.isArray(modes) && modes.length) {
        return modes.map((mode) => ({
          guide: mode,
          icon: mode === "link" ? "link-45deg" : "clipboard-plus",
          effect: mode === "link" ? "link" : "copy",
          run: (held) => {
            // The place is told what it is called and where it is from; for a link it may answer with the
            // property that is to follow, and the link is made here (or follow it its own way, by the address).
            const made = spec.put(facts.value, facts.kind, facts.sourceType, portLabel(held.address), mode, held.address);
            if (mode === "link" && made && made.link) linkCarried(made.link, held.address);
          },
        }));
      }
      const add = { guide: "add", icon: spec.icon || "plus-lg", label: spec.label || "", effect: "copy", run: (held) => spec.put(facts.value, facts.kind, facts.sourceType, undefined, "add", held && held.address) };
      // `byKind`: a place that keeps a value as the kind it is (the Scratch Board): its add guide names that kind, and
      // when the value reads as other kinds too (the conversions), a second guide asks which one it is put down as.
      if (!spec.byKind) return [add];
      const others = convertibleKinds(facts.kind, facts.value);
      return [
        { ...add, kind: facts.kind },
        ...(others.length
          ? [{
              guide: "addOther",
              icon: "arrow-left-right",
              effect: "copy",
              // What the guide lists when it is let go on (`choices`): the kinds it can be put down as. `run` gets the one chosen.
              choices: others.map((one) => ({ kind: one.kind })),
              run: (held, choice) => {
                const one = others.find((other) => choice && other.kind === choice.kind);
                if (one) spec.put(one.value, one.kind, facts.sourceType, undefined, "add", held && held.address);
              },
            }]
          : []),
      ];
    },
  });

  // A file from outside let go on a port: kept by the server and pasted as its address.
  registerReceiver("ports.file", {
    carries: "file",
    order: 10,
    offer: (to, carried) =>
      canPutKind(to, carried.kind)
        ? [{
            guide: "paste",
            icon: "clipboard-plus",
            effect: "copy",
            // The file's bytes (a data URL) kept (backend/blobs.py) and the address put into `to`. Whether it was put there.
            run: async (held) => {
              const address = await keepFile(held.dataUrl).catch(() => held.dataUrl);
              return putValue(to, address, held.kind);
            },
          }]
        : [],
  });

  // A window on a side of another's guides: moved beside it, traded with it, or put in a group or a bay with it.
  // ("inside" and "outside" open and close a group's own guides: that is the page's, not a move.)
  registerReceiver("windows.move", {
    carries: "window",
    at: "window",
    order: 10,
    offer: (to, carried) =>
      to.side === "inside" || to.side === "outside" || carried.id === to.window
        ? []
        : [{ guide: to.side, effect: "move", run: (held) => windowActions(held.id).moveTo(to.window, to.side) }],
  });

  // A window on a link guide of another's title bar: that window's item linked to it (the window stays).
  registerReceiver("windows.link", {
    carries: "window",
    at: "windowlink",
    order: 20,
    offer: (to) => [{ guide: "link", effect: "move", run: () => chooseLink(to.item, to.option) }],
  });

  // A window on a list of links' add button: an entry per slot the list says it would take it into.
  registerReceiver("windows.list", {
    carries: "window",
    at: "windowlist",
    order: 30,
    offer: (to, carried) =>
      to.takes(carried.standsFor).map((option) => ({ guide: "add", label: option.label, effect: "move", run: () => option.put() })),
  });
}
