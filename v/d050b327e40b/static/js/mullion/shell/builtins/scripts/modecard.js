// A record whose type has modes (`modes`: one of its fields says which of the others it holds), as a card of its own.
export const nodes = {
  modecard: ({ core, describe }) => (desc) => {
    const { NODES, t } = core;
    const { property } = desc;
    const { def } = property;
    const { by } = def.modes || {};
    const port = core.valuePort(desc);
    const locked = Boolean(desc.readonly || core.portLink(port));
    const label = (field) => (field.params.label ? t(field.params.label) : field.step);
    const shown = property.fields().filter((name) => name !== by).map((name) => {
      const field = property.field(name);
      const at = core.portAt(port, name);
      return { name, own: Array.isArray(field.params.modes), desc: { ...core.describeProperty(field, { key: `${desc.key}-${name}`, label: label(field), params: { ...(at ? { port: at } : {}), readonly: locked } }), readonly: locked } };
    });
    // What its mode holds stands by itself (a list card, a text card); what every mode has is a row under it.
    const rows = shown.filter((one) => !one.own).map((one) => one.desc);
    const body = [
      ...shown.filter((one) => one.own).map((one) => NODES.control(one.name, { desc: one.desc })),
      ...(rows.length ? [NODES.props("fields", rows)] : []),
    ];
    // In a card someone else makes (the Preview's), which names the value and is its port: only what stands them apart.
    if (desc.params?.inCard) return [NODES.card(`${desc.key || "value"}-body`, "", body)];
    // The presets of what each mode holds: one taken makes the value that mode, the fields of every mode as they are.
    const presets = (anchor) => core.openMenu(anchor, Object.entries(def.fields).filter(([, spec]) => Array.isArray(spec.modes)).map(([name, spec]) => {
      const field = property.field(name);
      return {
        icon: spec.icon || "", label: label(field),
        run: () => core.openValuePicker(describe({ ...spec, control: "preset", inner: "none", read: () => field.get(), write: (_api, value) => property.set({ ...property.get(), [by]: spec.modes[0], [name]: value }) },
          { api: desc.api, key: `preset-${name}-${desc.key}`, label: label(field) }), anchor),
      };
    }));
    return [NODES.card(desc.key || "value", def.label ? t(def.label) : "", body, [], {
      port, readonly: Boolean(desc.readonly), presets: locked ? null : presets, onDiscard: desc.readonly ? null : desc.params?.onDiscard || null,
    })];
  },
};
