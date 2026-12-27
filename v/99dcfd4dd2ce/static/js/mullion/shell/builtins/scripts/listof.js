// A list card whose entries are drawn with their value type's own control.
function listof({ core, card, describe }) {
  const update = (host, desc) => {
    host.__desc = desc;
    if (!desc.renderNodes) return;
    const p = desc.params;
    const list = desc.property.items();
    const item = desc.property.item;
    const port = p.port || (item ? { item: item.id, key: desc.property.key } : null);
    const fixed = Boolean(desc.readonly || (port && core.portLink(port)));
    const write = next => host.__onChange(next);
    const append = value => write([...desc.property.items(), value]);
    const nodes = list.map((one, index) => {
      const property = desc.property.element(index);
      const id = one?.id || String(index);
      const address = core.portAt(port, id);
      const entryPort = p.rowPorts === false ? null : address;
      // An element that follows a link of its own is not written either (a link never writes back). It can still
      // be let go: that is the list's doing, and the link goes with it.
      const locked = fixed || Boolean(address && core.portLink(address));
      // An element is drawn as its type draws one of a list (`elementControl`: a number's side-headed card), unless
      // the list names its elements' control.
      const each = desc.property.params.each || {};
      const own = core.VALUE_TYPES?.[each.type]?.elementControl;
      const entry = core.describeProperty(property, { key: `${desc.key}:${id}`, label: "", ...(own && !each.control ? { params: { control: own } } : {}) });
      const discard = fixed ? null : () => write(desc.property.items().filter((_, at) => at !== index));
      // A control that draws a card of its own (it takes onDiscard) is the entry's card; any other (a description's
      // name and text, say) goes in one of the shell's, which carries the entry and lets it go.
      const control = core.CONTROLS?.[entry.control?.name || entry.control];
      const params = control ? (Array.isArray(control.params) ? control.params : Object.keys(control.params || {})) : [];
      if (control && !params.includes("onDiscard")) {
        return core.NODES.card(`entry-${id}`, "", [core.NODES.control(`entry-${id}-value`, { desc: entry, readonly: locked })], [], { port: entryPort, onDiscard: discard });
      }
      return core.NODES.control(`entry-${id}`, { desc: entry, port: entryPort, readonly: locked, onDiscard: discard });
    });
    // The card's presets button is the shell's; this is only how it loads them.
    const presets = p.onLoad || p.load ? anchor => {
      if (p.onLoad) return p.onLoad(anchor);
      const target = describe({ type: "list", each: desc.property.params.each, control: "preset", inner: "none", read: () => desc.property.items(), write: (_api, value) => write(value) }, { api: desc.api, key: `preset-${p.itemId || desc.key || ""}`, label: desc.label });
      core.openValuePicker(target, anchor);
    } : null;
    // What may be added: the kinds the element type offers. One (or none) is added as it is; two or more open the
    // picker's list to choose from.
    const each = desc.property.params.each;
    const offered = (each && core.presetTypeDef(each.type)?.offers?.()) || [];
    const addOne = offered.length < 2
      ? () => append(offered.length ? offered[0].value : desc.property.blank())
      : anchor => core.openValuePicker(
          describe({ ...each, control: "preset", inner: "none", read: () => desc.property.blank(), write: (_api, value) => append(value) }, { api: desc.api, key: `add-${p.itemId || desc.key || ""}`, label: desc.label }),
          anchor,
          { once: true }
        );
    // `max`: the most the list may hold; at it, nothing more is added.
    const full = Number.isFinite(p.max) && list.length >= p.max;
    const room = (values) => (Number.isFinite(p.max) ? values.slice(0, Math.max(0, p.max - desc.property.items().length)) : values);
    // The shell's own guide stands over the add button -- what is carried, made an element by its type -- and gives the
    // element to `put` made.
    const add = fixed || full ? null : {
      title: core.t(desc.property.addLabel?.() || "mu.action.addRow"),
      run: addOne,
      put: (element) => { const [entry] = room([element]); if (entry !== undefined) append(entry); },
    };
    // A list of pictures takes several files at once: each kept as a file and added as a picture of its own.
    const picture = core.VALUE_TYPES?.[each?.type];
    const upload = fixed || full || picture?.port !== "image" || !picture?.methods?.setSrc ? null : {
      accept: "image/*",
      multiple: true,
      put: async (dataUrls) => {
        const keep = desc.api?.store?.keepFile;
        const srcs = await Promise.all(room(dataUrls).map((url) => (keep ? keep(url).catch(() => url) : url)));
        const blank = desc.property.blank();
        write([...desc.property.items(), ...srcs.map((src) => ({ ...(blank && typeof blank === "object" ? blank : {}), src }))]);
      },
    };
    // In a card someone else makes (`inCard`: an output card, the Preview's), which names the list, is its port
    // and offers its presets and fold: the entries only, and the add and upload that card then offers for them
    // (`__cardList`).
    host.__cardList = p.inCard ? { add, upload } : null;
    // The pictures its entries draw are the group a picture pressed in one opens large with (core.picture).
    host.__pictures = (img) => {
      const images = list.map((_, index) => {
        const src = desc.property.element(index)?.src;
        return typeof src === "function" ? src() : "";
      });
      const at = images.indexOf(img.getAttribute("src"));
      return { images: images.filter(Boolean), index: at < 0 ? 0 : images.slice(0, at).filter(Boolean).length };
    };
    host.className = p.inCard ? "mu-listof is-in-card" : "mu-listof";
    if (p.inCard) {
      desc.renderNodes(host, nodes.map((node) => (node.kind === "card" ? { ...node, inList: true } : node)));
      return;
    }
    desc.renderNodes(host, [core.NODES.listCard("list", nodes, { port, ...(presets ? { presets } : {}), empty: p.empty || "", onDiscard: p.onDiscard || null, ...(p.title ? { title: p.title } : {}), add, ...(upload ? { upload } : {}) })]);
  };
  return { render(desc, onChange) { const host = document.createElement("div"); host.className = "mu-listof"; host.__onChange = onChange; return host; }, update };
}
export const controls = { listof };
