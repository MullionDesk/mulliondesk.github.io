// A record's declared fields, drawn through the shell's property rows.
function recordform({ core }) {
  const update = (host, desc) => {
    if (!desc.renderNodes) return;
    // Where the record is, when it is an item's own property: a field's card then carries the place of that field (the
    // property and a step), which its binding's key ("object.source") does not say.
    const item = desc.property.item;
    const base = item && !desc.property.steps().length ? { item: item.id, key: desc.property.key } : null;
    const fields = desc.property.fields().map(name => {
      const property = desc.property.field(name);
      // A field given an empty label is unnamed (a list's number entry: the value alone).
      const label = property.params.label === "" ? "" : property.params.label ? core.t(property.params.label) : name;
      const port = base && property.params.port !== false ? core.portAt(base, name) : null;
      return core.describeProperty(property, { key: `${desc.key}-${name}`, label, ...(port ? { params: { port } } : {}) });
    });
    desc.renderNodes(host, [core.NODES.props("fields", fields)]);
  };
  return { render() { return document.createElement("div"); }, update };
}
export const controls = { recordform };
