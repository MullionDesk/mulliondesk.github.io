/* buttonrow: moved from shell/controls (BUILT_IN) as it was; plugins/docsviewer/docs/core-controls-inventory.md.

 */

// What of the shell it draws with, taken from the core it is handed (shell/builtins/module.json: deps).
let applyButton, diffChildren, paintCardTools;

function buttonrow({ core }) {
  ({ applyButton, diffChildren } = core);
  const hooks = {
    render(desc) {
      const el = document.createElement("div");
      el.className = "mu-item-actions";
      hooks.update(el, desc);
      return el;
    },
    update(el, desc) {
      diffChildren(el, desc.params.buttons || [], (spec) => spec.key, {
        create: () => {
          const button = document.createElement("button");
          button.type = "button";
          button.className = "mu-item-button";
          return button;
        },
        update: applyButton,
      });
    },
  };
  return hooks;
}

// Icon buttons as a card's header has its tools (the same drawing, paintCardTools): what a bar
// holds where a row of worded buttons (buttonrow) would be too much.
function toolbuttons({ core }) {
  ({ paintCardTools } = core);
  return {
    render(desc) {
      const el = document.createElement("div");
      el.className = "mu-card-tools";
      paintCardTools(el, desc.params.buttons || []);
      return el;
    },
    update(el, desc) {
      paintCardTools(el, desc.params.buttons || []);
    },
  };
}

// One button on a row of its own: the row's label says what it is about (render/view.js propRow), and the button is
// a card's primary one, given and drawn as that is.
function rowbutton({ core }) {
  ({ paintCardTools } = core);
  const paint = (el, desc) => paintCardTools(el, desc.params.button ? [desc.params.button] : [], true);
  return {
    render(desc) {
      const el = document.createElement("div");
      el.className = "mu-card-tools";
      paint(el, desc);
      return el;
    },
    update: paint,
  };
}

export const controls = { buttonrow, toolbuttons, rowbutton };
