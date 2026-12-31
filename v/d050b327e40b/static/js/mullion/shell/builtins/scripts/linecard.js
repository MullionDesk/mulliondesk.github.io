// A text of one line as one element of a list: a side-headed card, as a number's is (numbercard), with the text's box as its body.
// `choices`: the texts it can be, where there are only so many: a dropdown of them in place of the box.
export const nodes = {
  linecard: (fw) => (desc) => {
    const core = fw?.core || {};
    const { NODES } = core;
    if (!NODES || !desc.property) return [];
    const p = desc.params || {};
    const value = core.describeProperty(desc.property, { key: `${desc.key}:value`, label: "", params: p.choices ? { control: "loadedselect", choices: p.choices, none: "mu.value.unset" } : { control: "textbox" } });
    return [NODES.card("line", "", [NODES.control("value", { desc: value, readonly: desc.readonly })], [], { side: true, port: p.port || null, onDiscard: p.onDiscard || null })];
  },
};
