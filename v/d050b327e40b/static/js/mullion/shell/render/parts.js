/* parts: the small pieces of a screen only the core makes (plugins/docsviewer/docs/archive/auto-layout-proposal.md 7.2) --
 * button, iconbutton, icontoggle, select, segments, textbox, numberbox, stepper, slider, checkbox, statusrow, badges, dropzone. Controls and declarations are built from them; a plugin
 * never makes its own. Each is a control in the registry under its own name.
 * The building blocks the bigger controls share with them (setValue,
 * diffChildren, ...) are handed out too; controls depends on parts, not the
 * other way. Split out of controls.js (2026-11-11). */
import { ICONS, verbOf, ResizeObserver, document, window, languages, explainer, t, registerControl, language, presentOptions, registerReceiver, offersFor, carriedBadge } from "./deps.js";
import { closeHint, givenPort, iconButton, listCard, lockLinked, openPopup, paintCardTools, paintPortPlace, paintStatusRow, syncLinkBadge } from "./view.js";
import { putText } from "./longtext.js";
import { attachPort, attachSink, sinkWindowOf } from "./portdrag.js";

// Never fight the person typing into a control. A long text in a textarea waits until the typing elsewhere rests (longtext.js):
// `after` is run once it is in.
export function setValue(el, value, after = null) {
  if (!el || document.activeElement === el) return;
  if (el.tagName === "TEXTAREA") {
    putText(el, String(value), after);
    return;
  }
  if (el.value !== String(value)) el.value = value;
}

// A field that shows what is held (`held()`) once the typing in it is done with -- left, or Enter: what was typed may not be
// what the property took (a number past its range), and with nothing held changed by it no redraw would say so.
export function showsHeld(el, held) {
  el.addEventListener("change", () => {
    const value = String(held() ?? "");
    if (el.value !== value) el.value = value;
  });
}

// ---- badges that explain themselves ----------------------------------------------------------
// What explains the elements of a list (mount's explainer for the type of its elements), given an element,
// answering a text (or multilingual text) or nothing.
export function explainerOf(desc) {
  const each = desc.property.params && desc.property.params.each;
  if (!each) return null;
  // A list keeps its elements as { id, value }: what explains the value explains the element.
  const explain = explainer(each.type);
  if (!explain) return null;
  const isEntry = (one) => Boolean(one) && typeof one === "object" && typeof one.id === "string" && Object.hasOwn(one, "value") && Object.keys(one).length === 2;
  return (one) => explain(isEntry(one) ? one.value : one);
}

// What a badge says, as a popup under it: its name, then the text in the reader's language, with the
// other language one press away when there is one. A badge that is on or off, or may be let go of, says so there too:
// `state` (a word), `warning` (what to mind), `detail` (its name in code) and `button` ({ verb, title, run }),
// what the press leads to. What the warning says is read before the button is reached, so nothing more is asked after it.
export function openExplanation(anchor, title, found, { state = "", warning = "", detail = "", button = null } = {}) {
  const content = document.createElement("div");
  content.className = "mu-explain";
  const value = typeof found === "string" ? { [language() === "ja" ? "ja" : "en"]: found } : found;
  const have = languages().map((one) => one.value).filter((lang) => value && typeof value[lang] === "string" && value[lang]);
  if (!have.length && !button && !detail) return;
  let lang = have.includes(language()) ? language() : have[0];
  const labels = Object.fromEntries(languages().map((one) => [one.value, one.label]));
  const paint = () => {
    const head = Object.assign(document.createElement("div"), { className: "mu-explain-head" });
    head.append(Object.assign(document.createElement("strong"), { textContent: title }));
    if (state) head.append(Object.assign(document.createElement("span"), { className: "mu-explain-state", textContent: state }));
    if (have.length > 1) {
      const segments = Object.assign(document.createElement("div"), { className: "mu-segments" });
      for (const one of have) {
        const button = Object.assign(document.createElement("button"), { type: "button", className: `mu-segment${one === lang ? " is-active" : ""}` });
        button.append(Object.assign(document.createElement("span"), { className: "mu-segment-label", textContent: labels[one] || one }));
        button.addEventListener("click", (event) => {
          event.stopPropagation();
          lang = one;
          paint();
        });
        segments.append(button);
      }
      head.append(segments);
    }
    const lines = [Object.assign(document.createElement("div"), { className: "mu-explain-text", textContent: value?.[lang] || "" })];
    if (warning) {
      const line = Object.assign(document.createElement("div"), { className: "mu-explain-warning" });
      line.append(Object.assign(document.createElement("i"), { className: "bi bi-exclamation-triangle-fill", ariaHidden: "true" }), Object.assign(document.createElement("span"), { textContent: warning }));
      lines.push(line);
    }
    if (detail) lines.push(Object.assign(document.createElement("code"), { className: "mu-explain-detail", textContent: detail }));
    if (button) {
      const actions = Object.assign(document.createElement("div"), { className: "mu-confirm-actions" });
      paintCardTools(actions, [{ ...button, run: () => { closeHint(); button.run(); } }], true);
      lines.push(actions);
    }
    content.replaceChildren(head, ...lines);
  };
  paint();
  const popup = openPopup(content, {
    target: anchor,
    className: "mu-hint-popup mu-explain-popup",
    escape: true,
    // Closed, the badge has the focus again, unless something else took it.
    onClose: () => anchor.isConnected && document.activeElement === document.body && anchor.focus(),
  });
  if (!popup || !button) return;
  // Read out as it opens, and the button is the next stop: not on it, so that a second Enter does not press it.
  popup.setAttribute("role", "dialog");
  popup.setAttribute("aria-label", title);
  popup.tabIndex = -1;
  popup.focus();
}

// Badges kept to one line (a folded card's glance): those that fit whole, from the start, and when any are
// left out, an ellipsis after the last one shown -- as a line of text that stops fitting ends. Fitted again
// whenever the line changes width (a hidden line is not fitted: it has none).
//
// Every list that changes width in one frame is fitted together: all of them are put back whole, then all
// are read, then all are cut, so the browser lays out a few times, not a few times for each list (a window
// opened with a dozen lines of badges asked for some forty layouts one by one).
// Made at the first fit, not when this file is read: the page's ResizeObserver is handed in later (deps.js).
let lineWatch = null;
function watchLine(list) {
  if (list.__lineWatch || typeof ResizeObserver !== "function") return;
  list.__lineWatch = true;
  if (!lineWatch) {
    lineWatch = new ResizeObserver((entries) => {
      const due = [];
      for (const { target } of entries) {
        const width = target.clientWidth;
        if (width === target.__lineWidth) continue;
        target.__lineWidth = width;
        due.push(target);
      }
      fitBadgeLines(due);
    });
  }
  lineWatch.observe(list);
}

export function fitBadgeLine(list) {
  fitBadgeLines([list]);
}

function fitBadgeLines(lists) {
  // Put back whole (writes only).
  for (const list of lists) {
    if (!list.__more) list.__more = Object.assign(document.createElement("span"), { className: "mu-badge-more", textContent: "…", ariaHidden: "true" });
    watchLine(list);
    list.__more.remove();
    for (const badge of list.children) badge.hidden = false;
  }
  // Where each line breaks (reads only).
  const cuts = [];
  for (const list of lists) {
    const badges = [...list.children];
    if (!badges.length || !list.clientWidth) continue;
    const top = badges[0].offsetTop;
    const cut = badges.findIndex((badge) => badge.offsetTop > top + 1);
    if (cut >= 0) cuts.push({ list, badges, top, cut });
  }
  // Cut there, and the ellipsis after the last one shown (writes only).
  for (const one of cuts) {
    for (const badge of one.badges.slice(one.cut)) badge.hidden = true;
    one.list.append(one.list.__more);
  }
  // The ellipsis itself must fit on the line: one more badge goes, for the lines it does not (reads, then writes).
  for (let open = cuts; open.length; ) {
    open = open.filter((one) => one.cut > 1 && one.list.__more.offsetTop > one.top + 1);
    for (const one of open) one.badges[--one.cut].hidden = true;
  }
}

// The badge being dragged from one list of badges to another, as carry knows it: the list it is from
// (`key`) and which it is.
let BADGE_DRAG = null;
// The list of badges as a place to put one down.
const badgePlace = (moving) => moving && { place: "badges", key: moving.key, onMove: moving.onMove };

export function stepperButton(glyph, titleKey, run) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "mu-stepper-btn";
  button.tabIndex = -1; // the field is the tab stop; the buttons are the mouse's
  button.textContent = glyph;
  button.title = t(titleKey);
  button.addEventListener("click", run);
  return button;
}

function textInput(type, className) {
  return {
    render(desc, onChange) {
      const input = document.createElement("input");
      input.type = type === "text" && desc.params.secret ? "password" : type;
      input.className = className;
      if (desc.params.secret) {
        input.autocomplete = "off";
        input.spellcheck = false;
      }
      if (desc.params.placeholder) input.placeholder = t(desc.params.placeholder);
      if (desc.params.min !== undefined) input.min = desc.params.min;
      if (desc.params.max !== undefined) input.max = desc.params.max;
      if (desc.params.step !== undefined) input.step = desc.params.step;
      input.value = desc.value ?? "";
      if (desc.params.commit === "blur") {
        input.spellcheck = false;
        input.addEventListener("input", () => (input.__typing = true));
        input.addEventListener("change", () => {
          input.__typing = false;
          onChange(input.value);
        });
        input.addEventListener("keydown", (event) => {
          if (event.key === "Enter") input.blur();
        });
        // The browser says nothing of a change where what was typed is what stood there as the field was entered. That may have
        // been an older value (what was written last is still on its way): typed, it is written.
        input.addEventListener("blur", () => {
          if (input.__typing) input.dispatchEvent(new Event("change", { bubbles: true }));
        });
      } else input.addEventListener("input", () => onChange(input.value));
      if (type === "number") {
        input.__property = desc.property;
        showsHeld(input, () => input.__property.get());
      }
      return input;
    },
    update(el, desc) {
      if (desc.params.placeholder) {
        const placeholder = t(desc.params.placeholder);
        if (el.placeholder !== placeholder) el.placeholder = placeholder;
      }
      el.__property = desc.property;
      // What was written of it may have been refused: with nothing typed since, the one that is held stands there, though the
      // field has the focus again (askUnder).
      if (el.__typing === false && el.value !== String(desc.value ?? "")) el.value = desc.value ?? "";
      else setValue(el, desc.value ?? "");
    },
  };
}

// A button that names a verb (`verb`, `rtl` for a direction read right to left): its name and icon are the
// verb's (registry VERBS), what it does is its title. A spec with no verb is passed on as it is.
export function withVerb(spec) {
  const verb = spec && verbOf(spec.verb);
  if (!verb) return spec;
  const label = t(verb.label);
  return { ...spec, label, icon: spec.rtl && verb.rtl ? verb.rtl : verb.icon, title: spec.title || label };
}

export function applyButton(el, given) {
  const spec = withVerb(given);
  // With an icon the button is the icon alone, named by its label (as a tooltip and to a screen reader).
  if (spec.icon) {
    const name = `bi bi-${ICONS[spec.icon] || spec.icon}`;
    if (el.firstElementChild?.className !== name || el.childNodes.length !== 1) el.replaceChildren(Object.assign(document.createElement("i"), { className: name }));
    el.classList.add("is-icon");
    el.setAttribute("aria-label", spec.label || "");
  } else if (el.textContent !== spec.label) el.textContent = spec.label;
  el.disabled = Boolean(spec.disabled);
  // Which button it is, for whoever points at it (see pickControl in core).
  el.dataset.toolKey = spec.key || "";
  el.title = spec.title || (spec.icon ? spec.label || "" : "");
  // Replaced rather than added: body() hands over a fresh closure each pass.
  el.onclick = (event) => {
    event.stopPropagation();
    if (spec.confirm) askFirst(el, spec);
    else spec.run(el);
  };
}

// A button that asks before it acts (`confirm: {message, title?, okText?, danger?}`): a popup under the
// button with what is about to happen, and a way out. Only a press on the OK button runs it; a press outside
// the popup, or on Cancel, lets it go. The same for every button that does something that cannot be undone --
// restart, quit, a reset to the defaults -- so they ask the same way.
export function askFirst(anchor, spec) {
  askUnder(anchor, "confirm", spec.confirm).then((yes) => yes && spec.run(anchor));
}

// What a question shows behind a fold: text as it is (a graph about to be run), to read before answering.
export function askDetail(text) {
  const box = document.createElement("details");
  box.className = "mu-ask-detail";
  const summary = Object.assign(document.createElement("summary"), { textContent: t("mu.ask.detail") });
  const body = Object.assign(document.createElement("pre"), { className: "mu-ask-detail-text", textContent: String(text) });
  box.append(summary, body);
  return box;
}

// The question itself, under a button: `confirm` resolves true or false, `prompt` the text or null.
// `signal.giveUp` is set to what lets it go from outside.
export function askUnder(anchor, kind, ask, signal = {}) {
  const nothing = kind === "prompt" ? null : false;
  return new Promise((resolve) => {
    let answer = nothing;
    const content = document.createElement("div");
    content.className = "mu-confirm";
    if (ask.title) content.append(Object.assign(document.createElement("div"), { className: "mu-confirm-title", textContent: ask.title }));
    if (ask.message) content.append(Object.assign(document.createElement("div"), { className: "mu-confirm-message", textContent: ask.message }));
    if (ask.detail) content.append(askDetail(ask.detail));
    let input = null;
    if (kind === "prompt") {
      input = Object.assign(document.createElement("input"), { type: "text", className: "input mu-prop-input", value: ask.value || "" });
      content.append(input);
    }
    const error = Object.assign(document.createElement("div"), { className: "mu-ask-error" });
    const actions = Object.assign(document.createElement("div"), { className: "mu-confirm-actions" });
    const cancel = Object.assign(document.createElement("button"), { type: "button", className: "mu-item-button", textContent: ask.cancelText || t("mu.ask.cancel") });
    const ok = Object.assign(document.createElement("button"), {
      type: "button",
      className: `mu-item-button mu-confirm-ok${ask.danger ? " is-danger" : ""}`,
      textContent: ask.okText || t("mu.ask.ok"),
    });
    const accept = () => {
      const text = input ? input.value.trim() : "";
      const problem = input && ask.validate ? ask.validate(text) : "";
      if (problem) {
        error.textContent = problem;
        return;
      }
      answer = input ? text : true;
      closeHint();
    };
    cancel.addEventListener("click", (event) => {
      event.stopPropagation();
      closeHint();
    });
    ok.addEventListener("click", (event) => {
      event.stopPropagation();
      accept();
    });
    content.addEventListener("keydown", (event) => {
      event.stopPropagation();
      if (event.key === "Escape") closeHint();
      else if (event.key === "Enter" && event.target === input) {
        event.preventDefault();
        accept();
      }
    });
    actions.append(cancel, ok);
    content.append(error, actions);
    // What asks may have been pressed in a popup of this very button (a list of ticks): the question takes its place.
    if (!document.querySelector(".mu-confirm-popup")) closeHint();
    const popup = openPopup(content, { target: anchor, className: "mu-hint-popup mu-confirm-popup" });
    // Asking again on the same button is letting go of the question (openPopup toggles); a new one starts at "no".
    if (!popup) return resolve(nothing);
    popup.__closed = () => {
      // Answered, the one it was asked of has the focus again, unless something else took it.
      if (anchor.isConnected && document.activeElement === document.body) anchor.focus?.();
      resolve(answer);
    };
    signal.giveUp = () => {
      if (popup.isConnected) closeHint();
    };
    if (input) {
      input.focus();
      input.select();
    } else cancel.focus();
  });
}

export function diffChildren(parent, entries, keyOf, handlers) {
  const existing = new Map();
  for (const child of Array.from(parent.children)) existing.set(child.dataset.nodeKey, child);

  const kept = new Set();
  let cursor = parent.firstElementChild;
  entries.forEach((entry, index) => {
    const key = String(keyOf(entry, index));
    let el = existing.get(key);
    if (!el) {
      el = handlers.create(entry);
      el.dataset.nodeKey = key;
    }
    handlers.update(el, entry);
    kept.add(key);
    if (el === cursor) cursor = cursor.nextElementSibling;
    else parent.insertBefore(el, cursor);
  });
  existing.forEach((el, key) => {
    if (!kept.has(key)) el.remove();
  });
}

// Why a library control is offering nothing. Both cases are a mistake in
// the item type rather than anything the reader did, so they name the
// drawer: whoever wrote the property is the one who can fix it.
// A value held that is not among the options (a model ComfyUI no longer lists, a linked one it never did) is
// offered as one more, first, and marked: a drop-down would otherwise show nothing at all. What is held is left
// as it is. With no options at all there is nothing to be among (they may not be known yet), so the value is
// shown unmarked. Says whether the options were made anew, which also drops which one is chosen.
// An option may say the heading it stands under (`group`, the options of one next to each other) and a `mark`
// ({ icon, title, warn }): what it says is the option's hover here, and the icon stands beside the closed drop-down
// in a property row (view.js, paintMark).
function fillOptions(select, desc) {
  // A property that knows its own domain answers for it; anything else --
  // a plain list of options handed in by a control -- goes through presentOptions.
  const listed =
    desc.property && desc.property.options
      ? desc.property.options()
      : presentOptions(desc.params, desc.api);
  const held = String(desc.value ?? "");
  const unlisted = held !== "" && !listed.some((option) => String(option.value) === held);
  const missing = unlisted && listed.length > 0;
  select.classList.toggle("is-missing", missing);
  const options = unlisted ? [{ value: held, label: missing ? t("mu.value.unlisted", { value: held }) : held }, ...listed] : listed;
  const same =
    select.options.length === options.length &&
    options.every(
      (option, i) =>
        select.options[i].value === String(option.value) &&
        select.options[i].textContent === option.label &&
        select.options[i].title === (option.mark?.title || "") &&
        (select.options[i].parentElement === select ? "" : select.options[i].parentElement.label) === (option.group || "")
    );
  if (same) return false;
  select.replaceChildren();
  let group = null;
  options.forEach((option) => {
    if (!option.group) group = null;
    else if (group?.label !== option.group) {
      group = document.createElement("optgroup");
      group.label = option.group;
      select.append(group);
    }
    const el = document.createElement("option");
    el.value = option.value;
    el.textContent = option.label;
    if (option.mark?.title) el.title = option.mark.title;
    (group || select).append(el);
  });
  return true;
}

// How far a slider's track is filled (the stylesheet draws it from --fill).
function sliderFill(input) {
  const min = Number(input.min) || 0;
  const max = Number(input.max);
  const span = Number.isFinite(max) && max > min ? max - min : 1;
  const at = Math.max(0, Math.min(1, (Number(input.value) - min) / span));
  input.style.setProperty("--fill", `${(at * 100).toFixed(2)}%`);
}

// A time typed unit by unit: hours, minutes, seconds and milliseconds, as many of the larger units as `max`
// (seconds) reaches -- a clip of a minute has no hours. Each unit is a small number field; Enter or leaving the
// whole field keeps it (onDone(true)), Escape does not (onDone(false)).
//   partTimeField({ value, max, onDone }) -> { el, focus(), value() }   value() in seconds
export function partTimeField({ value = 0, max = 0, onDone = () => {} } = {}) {
  const el = document.createElement("span");
  el.className = "mu-timefield";
  const total = Math.max(0, Math.round(Number(value) * 1000) || 0);
  const units = [
    ...(max >= 3600 ? [{ key: "h", ms: 3600000, digits: 2, top: null }] : []),
    ...(max >= 60 ? [{ key: "m", ms: 60000, digits: 2, top: max >= 3600 ? 59 : null }] : []),
    { key: "s", ms: 1000, digits: 2, top: max >= 60 ? 59 : null },
    { key: "ms", ms: 1, digits: 3, top: 999 },
  ];
  let rest = total;
  const fields = units.map((unit, index) => {
    const field = document.createElement("input");
    // Text, not a number field: a unit gone to is selected whole, so what is typed replaces it.
    field.type = "text";
    field.inputMode = "numeric";
    field.className = `input mu-timefield-unit is-${unit.key}`;
    field.addEventListener("input", () => {
      field.value = field.value.replace(/\D/g, "");
      if (unit.top !== null && Number(field.value) > unit.top) field.value = String(unit.top);
    });
    field.title = t(`mu.time.${unit.key}`);
    const n = Math.floor(rest / unit.ms);
    rest -= n * unit.ms;
    field.value = String(n).padStart(unit.digits, "0");
    if (index) el.append(Object.assign(document.createElement("span"), { className: "mu-timefield-sep", textContent: unit.key === "ms" ? "." : ":" }));
    el.append(field);
    return { unit, field };
  });
  // A unit typed full (its digits) goes on to the next, as a clock's fields do.
  fields.forEach(({ unit, field }, index) => {
    field.addEventListener("input", () => {
      const next = fields[index + 1];
      if (next && field.value.replace(/^-/, "").length >= unit.digits) {
        next.field.focus();
        next.field.select();
      }
    });
  });
  let done = false;
  const finish = (keep) => {
    if (done) return;
    done = true;
    onDone(keep);
  };
  el.addEventListener("pointerdown", (event) => event.stopPropagation());
  el.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      finish(true);
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      finish(false);
    }
  });
  // Leaving the whole field (not moving from one unit to the next) keeps what is typed.
  el.addEventListener("focusout", (event) => {
    if (!el.contains(event.relatedTarget)) finish(true);
  });
  return {
    el,
    focus: () => {
      fields[0].field.focus();
      fields[0].field.select();
    },
    value: () => fields.reduce((sum, { unit, field }) => sum + Math.max(0, Number(field.value) || 0) * unit.ms, 0) / 1000,
  };
}

// The shell's slider, the one every slider is (the slider control, a colour card's channels): a track and
// its number beside it. Pressing the number turns the row into the shell's number field (the number box's),
// with the track hidden (Enter or leaving it keeps what is typed, clamped to the ends; Escape leaves it as it
// was), and it is the track and the number again once let go.
// (Changed for the Pages site by tools/slim.mjs: a slider may take typed numbers past its track's ends --
// `typed(lo, hi)`, either end left out for none --, and the track then stands at its end.)
//   partSlider({ min, max, step, value, text, className, onInput, time })
//     text(value)     how the number reads (defaults to the value)
//     onInput(value)  every change, dragged or typed
//     time: true      the value is seconds: pressed, the number is a time field instead (partTimeField)
// Answers { el, set(value, text?), range(min, max, step), typed(lo, hi), disable(on) }.
export function partSlider({ min = 0, max = 1, step = 0.01, value = 0, text = null, className = "", onInput = null, time = false } = {}) {
  const wrap = document.createElement("div");
  wrap.className = `mu-prop-inline mu-slider${className ? ` ${className}` : ""}`;
  const input = document.createElement("input");
  input.type = "range";
  input.className = "mu-prop-range";
  const readout = document.createElement("button");
  readout.type = "button";
  readout.className = "mu-prop-readout mu-slider-readout";
  readout.title = t("mu.action.typeNumber");
  const entry = document.createElement("input");
  entry.type = "number";
  entry.className = "input mu-prop-input mu-slider-entry";
  entry.hidden = true;
  wrap.append(input, readout, entry);
  let say = typeof text === "function" ? text : (n) => String(n);
  // What typed numbers are kept within (null: the track's ends), and the value as it is (past the track's
  // ends when typed so; the track then stands at its end).
  let bounds = null;
  let current = Number(value);
  const show = () => {
    readout.textContent = say(bounds ? current : Number(input.value));
    sliderFill(input);
  };
  const tell = (n) => {
    if (typeof onInput === "function") onInput(n);
  };
  input.addEventListener("input", () => {
    current = Number(input.value);
    show();
    tell(current);
  });
  // Typing: the field stands where the number was, until it is let go.
  const close = (keep) => {
    if (entry.hidden) return;
    const typed = Number(entry.value);
    entry.hidden = true;
    readout.hidden = false;
    input.hidden = false;
    if (keep && entry.value.trim() !== "" && Number.isFinite(typed)) {
      if (bounds) {
        const n = Math.max(bounds[0] ?? -Infinity, Math.min(bounds[1] ?? Infinity, typed));
        if (n !== current) {
          current = n;
          input.value = String(n);
          show();
          tell(n);
        }
        return;
      }
      const n = Math.max(Number(input.min), Math.min(Number(input.max), typed));
      if (n !== Number(input.value)) {
        input.value = String(n);
        current = Number(input.value);
        show();
        tell(Number(input.value));
      }
    }
  };
  // A time: its own field, unit by unit, in the readout's place until it is let go.
  let timing = null;
  const closeTime = (keep) => {
    if (!timing) return;
    const field = timing;
    timing = null;
    const typed = field.value();
    field.el.remove();
    readout.hidden = false;
    input.hidden = false;
    if (keep && Number.isFinite(typed)) {
      const n = Math.max(Number(input.min), Math.min(Number(input.max), typed));
      input.value = String(n);
      current = Number(input.value);
      show();
      tell(Number(input.value));
    }
    readout.focus({ preventScroll: true });
  };
  readout.addEventListener("click", (event) => {
    event.stopPropagation();
    if (input.disabled) return;
    if (time) {
      timing = partTimeField({ value: Number(input.value), max: Number(input.max), onDone: closeTime });
      readout.hidden = true;
      input.hidden = true;
      wrap.append(timing.el);
      timing.focus();
      return;
    }
    entry.min = bounds ? bounds[0] ?? "" : input.min;
    entry.max = bounds ? bounds[1] ?? "" : input.max;
    entry.step = input.step;
    entry.value = bounds ? String(current) : input.value;
    readout.hidden = true;
    input.hidden = true;
    entry.hidden = false;
    entry.focus();
    entry.select();
  });
  entry.addEventListener("pointerdown", (event) => event.stopPropagation());
  entry.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      close(true);
      readout.focus({ preventScroll: true });
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close(false);
      readout.focus({ preventScroll: true });
    }
  });
  entry.addEventListener("blur", () => close(true));
  input.addEventListener("pointerdown", (event) => event.stopPropagation());
  const api = {
    el: wrap,
    range(lo, hi, by) {
      input.min = String(lo ?? 0);
      input.max = String(hi ?? 1);
      input.step = String(by ?? "any");
      show();
    },
    typed(lo, hi) {
      bounds = [Number.isFinite(lo) ? lo : undefined, Number.isFinite(hi) ? hi : undefined];
      show();
    },
    set(n, words) {
      if (typeof words === "function") say = words;
      // A number being typed is not overwritten under the caret.
      setValue(input, n);
      current = Number.isFinite(Number(n)) ? Number(n) : Number(input.value);
      show();
    },
    disable(on) {
      input.disabled = Boolean(on);
      readout.disabled = Boolean(on);
    },
  };
  api.range(min, max, step);
  api.set(value);
  wrap.__slider = api;
  return api;
}

// A slider's `range` param, when it is two numbers, low first; and the ends of its track: that range, else
// the property's own.
function sliderRange(desc) {
  const range = desc.params?.range;
  return Array.isArray(range) && range.length === 2 && range.every((n) => Number.isFinite(Number(n))) && Number(range[0]) < Number(range[1])
    ? [Number(range[0]), Number(range[1])]
    : null;
}
function sliderTrack(desc) {
  return sliderRange(desc) || [desc.property.min() ?? 0, desc.property.max() ?? 1];
}

// A slider standing alone (not in a property row) is a place a value can be put, as a row is: pasted once, or
// linked so that it follows -- then its track and its number cannot be moved, and what it follows is said at its
// end. Its address is the `port` it is given (an element's field), else its own property.
function sliderPort(el, desc) {
  if (el.__inRow) return;
  const property = desc.property;
  const address = desc.readonly ? null : givenPort(desc) || (property && property.item && !property.owner ? { item: property.item.id, key: property.key } : null);
  const linkable = paintPortPlace(el, address);
  syncLinkBadge(el, linkable ? address : null, true);
  lockLinked(el, el.classList.contains("is-linked"));
}

const PARTS = {
  // ---- controls with no property behind them ---------------------------
  // A standalone control takes its configuration from the node that placed
  // it rather than from a property spec. `run` is a function, so it lives
  // on the node -- transient, and never part of a saved layout.
  button: {
    label: "mu.control.button",
    writes: false,
    standalone: true,
    params: ["label", "title", "run"],
    // What to show it with when there is nothing real to bind -- the
    // control catalog renders this to demonstrate the control itself.
    sampleParams: { label: "Button", title: "", run: () => {} },
    render(desc) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "mu-item-button";
      applyButton(button, desc.params);
      return button;
    },
    update(el, desc) {
      applyButton(el, desc.params);
    },
  },
  // One button that is only its icon -- at the end of a bar, say, where a
  // word would crowd out what the bar is for. `title` says what it does.
  iconbutton: {
    label: "mu.control.iconbutton",
    writes: false,
    standalone: true,
    params: ["verb", "rtl", "icon", "title", "run", "disabled"],
    sampleParams: { icon: "gear", title: "Settings", run: () => {} },
    render(desc) {
      const button = iconButton("", "");
      PARTS.iconbutton.update(button, desc);
      return button;
    },
    update(button, desc) {
      const p = withVerb(desc.params);
      const icon = `bi bi-${ICONS[p.icon] || p.icon}`;
      if (button.firstElementChild.className !== icon) button.firstElementChild.className = icon;
      button.title = p.title || "";
      button.setAttribute("aria-label", p.title || "");
      button.disabled = Boolean(p.disabled);
      button.onclick = (event) => {
        event.stopPropagation();
        p.run(button);
      };
    },
  },
  // The pager of a paged thing -- a list's pages, a picture list's pictures: first, previous, "n/N", next, last. The one
  // maker of it: a bar says `NODES.control(key, { control: "pager", page, pages, go })`, and a control that paints a bar
  // by hand (paintPager) puts this control in it. `page` is 1-based, `go(page)` turns to one.
  pager: {
    label: "mu.control.pager",
    writes: false,
    standalone: true,
    params: ["page", "pages", "go"],
    sampleParams: { page: 2, pages: 5, go: () => {} },
    render(desc) {
      const el = document.createElement("div");
      el.className = "mu-pager";
      PARTS.pager.update(el, desc);
      return el;
    },
    update(el, desc) {
      const { page, pages, go } = desc.params;
      el.__go = go;
      const said = `${page}/${pages}`;
      if (el.__said === said) return;
      el.__said = said;
      const step = (name, verb, to) =>
        PARTS.iconbutton.render({ params: { verb, title: t(`mu.list.page.${name}`), disabled: to === page, run: () => el.__go(to) } });
      const readout = Object.assign(document.createElement("span"), { className: "mu-readout mu-pager-page", textContent: said, title: t("mu.list.page") });
      el.replaceChildren(
        step("first", "first", 1),
        step("previous", "prev", Math.max(1, page - 1)),
        readout,
        step("next", "next", Math.min(pages, page + 1)),
        step("last", "last", pages)
      );
    },
  },
  // ---- property editors -------------------------------------------------
  textbox: {
    label: "mu.control.textbox",
    writes: true,
    needs: ["setText"],
    // `change`: what is done when it is changed (given { value }), for a value that is read and not written here;
    // `port`: where the value stands when it is an element's field (the shell gives it);
    // `commit: "blur"`: written when the field is left or Enter is pressed, not at every key (a name kept
    // somewhere is never saved half-typed); `secret`: the value is not shown (a session cookie: a window
    // is something people put on screen).
    params: { change: { type: "action", payload: { value: "string" } }, port: { type: "data" }, commit: { type: "string" }, secret: { type: "boolean" } },
    // Typing writes at once; the windows are drawn again after a pause (see
    // onChange in core): a keystroke must not wait for every window.
    deferRefresh: 250,
    // A text that follows another (a text composer's result, say) is put in a
    // one-line field by the grip: its row is a port (see paintRowPort).
    linkable: true,
    ...textInput("text", "input mu-prop-input"),
  },
  numberbox: {
    label: "mu.control.numberbox",
    writes: true,
    needs: ["setNumber"],
    // `change`: what is done when it is changed (given { value }), for a value that is read and not written here;
    // `port`: where the value stands when it is an element's field (the shell gives it).
    params: { step: { type: "number" }, change: { type: "action", payload: { value: "number" } }, port: { type: "data" } },
    // Typing writes at once and the windows are drawn after a pause, as for
    // the text box: a digit must not wait for every window.
    deferRefresh: 250,
    ...textInput("number", "input mu-prop-input"),
  },
  // A number field with its own -/+ buttons either side. The property does
  // the clamping -- `set` coerces, so a step past min or max simply lands on
  // it -- which is why this asks for nothing but setNumber and works with
  // any numeric property, bounded or not.
  stepper: {
    label: "mu.control.stepper",
    writes: true,
    needs: ["setNumber"],
    params: ["step"],
    // A press or a digit writes the property at once; the windows are drawn
    // after a pause (see onChange in core), so a run of presses is not a run
    // of redraws of every window.
    deferRefresh: 250,
    render(desc, onChange) {
      const wrap = document.createElement("div");
      wrap.className = "mu-stepper";

      const input = document.createElement("input");
      input.type = "number";
      input.className = "input mu-stepper-input";
      if (desc.params.min !== undefined) input.min = desc.params.min;
      if (desc.params.max !== undefined) input.max = desc.params.max;

      // The current value is read off the field rather than off the desc
      // captured here: update() keeps the field right, and a click may come
      // many refreshes after the render.
      const bump = (direction) => {
        const step = Number(wrap.dataset.step) || 1;
        const from = Number(input.value) || 0;
        // Steps land on multiples of the step rather than drifting from
        // wherever a typed value happened to be.
        const next = Math.round((from + direction * step) / step) * step;
        // Floating point: 0.1 + 0.2 must read back as 0.3, not 0.30000000004.
        onChange(Number(next.toPrecision(12)));
        // The windows are drawn after a pause, so a press has to write the field
        // itself, or the next press would step from stale text. Read from
        // the property rather than from `next`, so a clamp shows -- the property it is
        // drawn over now: each redraw may bring another, and the first holds what was then.
        input.value = input.__property.get();
      };

      wrap.append(
        stepperButton("\u2212", "mu.action.stepDown", () => bump(-1)),
        input,
        stepperButton("+", "mu.action.stepUp", () => bump(1))
      );
      input.addEventListener("input", () => onChange(input.value));
      showsHeld(input, () => input.__property.get());
      PARTS.stepper.update(wrap, desc);
      return wrap;
    },
    update(el, desc) {
      el.dataset.step = String(desc.params.step ?? 1);
      // What cannot be written has nothing to press: the buttons go quiet with the field (paintReadonly sets
      // only the field).
      for (const button of el.querySelectorAll(":scope > .mu-stepper-btn")) button.disabled = Boolean(desc.readonly);
      const input = el.querySelector(".mu-stepper-input");
      input.step = desc.params.step ?? "any";
      input.__property = desc.property;
      setValue(input, desc.value ?? 0);
    },
  },
  slider: {
    label: "mu.control.slider",
    writes: true,
    // A slider is meaningless without both ends, so it asks for them by
    // method and refuses a property that cannot answer.
    needs: ["setNumber", "min", "max"],
    // `port`: where the value stands when it is an element's field (the shell gives it).
    // `range`: [min, max] the track goes over, where it is less than what the property takes (a number typed
    // may go past it, as far as the property takes; added for the Pages site by tools/slim.mjs).
    params: {
      step: { type: "number" },
      port: { type: "data" },
      range: { type: "data", bind: "read" },
    },
    // Dragged, it writes at every step: whatever shows it is drawn as it moves (`drawsAlong`: a picture follows the
    // handle), and the undo step and the save wait until it stops (see deferRedraw in render/items.js) -- reading the
    // whole workspace at each step of a drag is what made it heavy.
    deferRefresh: 250,
    drawsAlong: true,
    // The shell's slider part (partSlider): the number beside it reads as the property formats it, and
    // pressed, takes a number typed.
    render(desc, onChange) {
      const [min, max] = sliderTrack(desc);
      const slider = partSlider({
        min,
        max,
        step: desc.params.step ?? 0.01,
        value: desc.value,
        text: () => desc.property.format(),
        onInput: (n) => onChange(n),
      });
      if (sliderRange(desc)) slider.typed(desc.property.min(), desc.property.max());
      // In a property row the row is the port (paintRowPort); standing alone, the slider is.
      slider.el.__inRow = Boolean(desc.inRow);
      sliderPort(slider.el, desc);
      return slider.el;
    },
    update(el, desc) {
      const slider = el.__slider;
      const [min, max] = sliderTrack(desc);
      slider.range(min, max, desc.params.step ?? 0.01);
      if (sliderRange(desc)) slider.typed(desc.property.min(), desc.property.max());
      slider.set(desc.value, () => desc.property.format());
      sliderPort(el, desc);
    },
  },
  checkbox: {
    label: "mu.control.checkbox",
    writes: true,
    needs: ["toggle"],
    // `change`: what is done when it is switched (given { value }), for a value that is read and not written here.
    // (`port`: a value that is an element of a list is carried by its address; a checkbox has nothing to carry it by.)
    // `text`: words beside it, where nothing else names it (a switch in a bar).
    // `locked`: it is not switched as things are (one of a set is always on, say): it says how it stands, and is dimmed.
    params: { change: { type: "action", payload: { value: "boolean" } }, port: { type: "data" }, text: { type: "string" }, locked: { type: "boolean", bind: "read" } },
    render(desc, onChange) {
      const input = document.createElement("input");
      input.type = "checkbox";
      input.className = "mu-prop-check";
      input.checked = Boolean(desc.value);
      input.disabled = Boolean(desc.params?.locked);
      input.addEventListener("change", () => {
        if (desc.params && typeof desc.params.change === "function") desc.params.change({ value: input.checked });
        else onChange(input.checked);
      });
      if (!desc.params?.text) return input;
      const label = document.createElement("label");
      label.className = "mu-check-label";
      label.append(input, Object.assign(document.createElement("span"), { textContent: t(desc.params.text) }));
      return label;
    },
    update(el, desc) {
      const input = el.tagName === "INPUT" ? el : el.querySelector("input");
      if (input.checked !== Boolean(desc.value)) input.checked = Boolean(desc.value);
      if (desc.params && "locked" in desc.params && !input.__lockedByLink) input.disabled = Boolean(desc.params.locked);
      if (el !== input) el.lastElementChild.textContent = t(desc.params?.text || "");
    },
  },
  // A boolean as one pressable icon: on it is filled and pressed, off it is
  // the outline. For a switch that belongs beside the thing it acts on
  // rather than in a table of its own -- re-rolling a seed sits next to the
  // seed, and a row saying "new seed every run" underneath the number said
  // the same thing twice as far apart as it could be put.
  icontoggle: {
    label: "mu.control.icontoggle",
    writes: true,
    needs: ["toggle"],
    // `icon` is the look when it is off, `onIcon` when it is on -- the same
    // shape filled, usually. One icon for both is fine: pressed says it.
    params: ["icon", "onIcon", "title", "onTitle"],
    sampleParams: { icon: "dice-5", onIcon: "dice-5-fill" },
    render(desc, onChange) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "mu-item-button mu-icontoggle";
      button.append(Object.assign(document.createElement("i"), { className: "bi" }));
      button.addEventListener("click", (event) => {
        event.stopPropagation();
        onChange(!button.classList.contains("is-active"));
      });
      PARTS.icontoggle.update(button, desc);
      return button;
    },
    update(el, desc) {
      const on = Boolean(desc.value);
      const name = (on && desc.params.onIcon) || desc.params.icon || "toggle-on";
      const icon = `bi bi-${ICONS[name] || name}`;
      if (el.firstElementChild.className !== icon) el.firstElementChild.className = icon;
      const title = t((on && desc.params.onTitle) || desc.params.title || desc.label || "");
      if (el.title !== title) el.title = title;
      el.classList.toggle("is-active", on);
      el.setAttribute("aria-pressed", String(on));
    },
  },
  select: {
    label: "mu.control.select",
    writes: true,
    needs: ["options"],
    // `change`: what is done when it is changed (given { value }), for a value that is read and not written here;
    // `port`: where the value stands when it is an element's field (the shell gives it).
    params: { change: { type: "action", payload: { value: "string" } }, port: { type: "data" } },
    render(desc, onChange) {
      const select = document.createElement("select");
      select.className = "select mu-prop-select";
      fillOptions(select, desc);
      select.value = desc.value;
      select.addEventListener("change", () => onChange(select.value));
      return select;
    },
    update(el, desc) {
      // Options made anew are chosen among anew, the focused drop-down's too.
      if (fillOptions(el, desc)) el.value = desc.value;
      else setValue(el, desc.value);
    },
  },
  // A choice laid out as buttons rather than folded into a dropdown: every
  // option visible, the chosen one filled. Matched by method, so it works
  // with any value type that can list its options and take a write.
  segments: {
    label: "mu.control.segments",
    writes: true,
    needs: ["set", "options"],
    // Which buttons say what they are, in words:
    //   "selected" -- only the chosen one (the rest are their icon alone)
    //   "all"      -- every one of them
    //   "none"     -- none, provided they all have an icon
    // `align: "end"` puts it at the end of its row (a mode switch, at the right of a bar).
    params: { labels: { type: "string" }, align: { type: "string" } },
    render(desc, onChange) {
      const el = document.createElement("div");
      el.className = "mu-segments";
      el.__onChange = onChange;
      PARTS.segments.update(el, desc);
      return el;
    },
    update(el, desc) {
      const labels = desc.params.labels || "selected";
      el.classList.toggle("is-end", desc.params.align === "end");
      diffChildren(el, desc.property.options(), (option) => option.value, {
        create: () => {
          const button = document.createElement("button");
          button.type = "button";
          button.className = "mu-segment";
          button.append(
            Object.assign(document.createElement("i"), { className: "bi" }),
            Object.assign(document.createElement("span"), { className: "mu-segment-label" })
          );
          button.addEventListener("click", (event) => {
            event.stopPropagation();
            el.__onChange(button.dataset.nodeKey);
          });
          return button;
        },
        update: (button, option) => {
          const chosen = String(option.value) === String(desc.value);
          const icon = option.icon ? `bi bi-${ICONS[option.icon] || option.icon}` : "bi";
          if (button.firstElementChild.className !== icon) {
            button.firstElementChild.className = icon;
          }
          button.firstElementChild.hidden = !option.icon;
          button.classList.toggle("has-icon", Boolean(option.icon));

          const label = button.lastElementChild;
          if (label.textContent !== option.label) label.textContent = option.label;
          // Without an icon there is nothing to shrink to, so the word stays
          // whatever `labels` says.
          const worded = !option.icon || labels === "all" || (labels === "selected" && chosen);
          label.hidden = !worded;
          // Words asked for on every one (a mode) stay in a narrow bar too.
          button.classList.toggle("is-worded", labels === "all");

          button.classList.toggle("is-active", chosen);
          button.setAttribute("aria-pressed", String(chosen));
          button.title = option.label;
        },
      });
    },
  },
  // A state as one row (see paintStatusRow in core): what a connected
  // program, an item's links or a chain's run says about itself, with the way
  // into its detail at the right end. Placed with NODES.pinned, it sits in the
  // item's bar.
  statusrow: {
    label: "mu.control.statusrow",
    barOnly: true,
    writes: false,
    standalone: true,
    params: ["name", "text", "lamp", "error", "onMore", "moreTitle"],
    sampleParams: { name: "ComfyUI", text: "Ready", lamp: "ok" },
    render(desc) {
      const host = document.createElement("div");
      paintStatusRow(host, desc.params);
      return host;
    },
    update(host, desc) {
      paintStatusRow(host, desc.params);
    },
  },
  // Any list, read only, as a card of badges: one badge for each element, said the way the
  // element's type says it (its `format`). A list of tags is its words; anything whose
  // format is short reads the same. The card is a list's: the grip carries the whole list
  // (the control's own property, or the `port` it is given), and it folds. Editing is
  // `rows`' and `cardgrid`'s.
  badges: {
    label: "mu.control.badges",
    writes: false,
    needs: ["items"],
    requiresParams: ["each"],
    // `bare`: only the badges, for a card that already is one (an element of a list). `moveKey` + `onMove`: a badge
    // can be dragged to another list of badges that has a `moveKey` too -- `onMove(index, fromKey, toKey)` is told
    // where it was dropped, by the one it was dropped on (the card the badges are in is the place to drop).
    // `line`: kept to one line, cut with an ellipsis (fitBadgeLine).
    params: ["port", "bare", "moveKey", "onMove", "line"],
    render(desc) {
      const list = document.createElement("div");
      list.className = "mu-badges";
      if (desc.params.bare) {
        list.__list = list;
        PARTS.badges.update(list, desc);
        return list;
      }
      const wrap = listCard(list, { key: `badges:${desc.place || desc.key || ""}` });
      wrap.classList.add("mu-badgecard");
      PARTS.badges.update(wrap, desc);
      return wrap;
    },
    update(wrap, desc) {
      const items = desc.property.items();
      const item = desc.property.item;
      const bare = Boolean(desc.params.bare);
      if (!bare) {
        attachPort(wrap, wrap.__grip, desc.params.port || (item ? { item: item.id, key: desc.property.key } : null));
        wrap.__grip.title = t("mu.port.grip");
      }
      const list = wrap.__list;
      const said = items.map((_, index) => desc.property.element(index).format());
      // Redrawn only when what it says changed: a badge is not typed into, so there is nothing
      // to keep alive between draws.
      const sig = JSON.stringify(said);
      if (list.__sig !== sig) {
        list.__sig = sig;
        list.replaceChildren(...said.map((text) => Object.assign(document.createElement("span"), { className: "mu-badge", textContent: text, title: text })));
        if (desc.params.line) fitBadgeLine(list);
      }
      // A badge whose element has an explanation (a helper "explain:<element type>", from whoever knows
      // what the element is) opens it on a press: what it says, in the reader's language.
      list.__desc = desc;
      const explain = explainerOf(desc);
      const elements = items;
      const shown = [...list.children].filter((one) => one !== list.__more);
      shown.forEach((badge, index) => {
        // Only a badge that has something to say can be pressed.
        const has = Boolean(explain && explain(elements[index]));
        badge.classList.toggle("is-explained", has);
        badge.onclick = has
          ? (event) => {
              event.stopPropagation();
              const found = explain(list.__desc.property.items()[index]);
              if (found) openExplanation(badge, said[index], found);
            }
          : null;
      });
      // Dragging a badge to another list: this list takes what is dropped on the card it is in.
      list.__moving = desc.params.moveKey ? { key: desc.params.moveKey, onMove: desc.params.onMove } : null;
      list.classList.toggle("is-movable", Boolean(list.__moving));
      shown.forEach((badge) => {
        badge.draggable = Boolean(list.__moving);
        if (badge.__dragWired) return;
        badge.__dragWired = true;
        badge.addEventListener("dragstart", (event) => {
          if (!list.__moving) return;
          BADGE_DRAG = carriedBadge(list.__moving.key, [...list.children].indexOf(badge));
          badge.classList.add("is-dragging");
          if (event.dataTransfer) {
            event.dataTransfer.effectAllowed = "move";
            event.dataTransfer.setData("text/plain", badge.textContent);
          }
        });
        badge.addEventListener("dragend", () => {
          BADGE_DRAG = null;
          badge.classList.remove("is-dragging");
          document.querySelectorAll(".mu-badge-drop.is-over").forEach((one) => one.classList.remove("is-over"));
        });
      });
      const zone = list.closest(".mu-nodecard") || list;
      zone.__badgeList = list;
      if (!zone.__dropWired) {
        zone.__dropWired = true;
        zone.classList.add("mu-badge-drop");
        zone.addEventListener("dragover", (event) => {
          const [offer] = offersFor(BADGE_DRAG, badgePlace(zone.__badgeList.__moving));
          if (!offer) return;
          event.preventDefault();
          if (event.dataTransfer) event.dataTransfer.dropEffect = offer.effect;
          zone.classList.add("is-over");
        });
        zone.addEventListener("dragleave", (event) => {
          if (!zone.contains(event.relatedTarget)) zone.classList.remove("is-over");
        });
        zone.addEventListener("drop", (event) => {
          const [offer] = offersFor(BADGE_DRAG, badgePlace(zone.__badgeList.__moving));
          if (!offer) return;
          event.preventDefault();
          zone.classList.remove("is-over");
          const carried = BADGE_DRAG;
          BADGE_DRAG = null;
          offer.run(carried);
        });
      }
      // An empty list says nothing (no placeholder): the card is its header alone.
      if (bare) return;
      list.hidden = items.length === 0;
    },
  },
  // ---- where things are put down --------------------------------------
  // A dashed strip, tall while nothing is there yet (`empty`). With `put` (given { value, kind }) it takes
  // whatever a grip carries -- any kind a value type shows or carries -- and with `window` the whole window
  // takes it (a scratch board). Without `put` it is only the strip: the card around it takes the drop.
  dropzone: {
    label: "mu.control.dropzone",
    writes: false,
    standalone: true,
    params: { empty: { type: "boolean", bind: "read" }, put: { type: "action", payload: { value: "data", kind: "string", from: "data" } }, window: { type: "boolean" } },
    sampleParams: { empty: true },
    render(desc) {
      const zone = document.createElement("div");
      zone.className = "mu-dropzone";
      zone.append(Object.assign(document.createElement("i"), { className: "bi bi-box-arrow-in-down" }), document.createElement("span"));
      PARTS.dropzone.update(zone, desc);
      return zone;
    },
    update(zone, desc) {
      const p = desc.params || {};
      zone.classList.toggle("is-empty", Boolean(p.empty));
      zone.lastElementChild.textContent = t(p.empty ? "mu.value.dropEmpty" : "mu.value.dropMore");
      zone.__put = p.put;
      if (!p.put) return;
      const sink = {
        // Whatever a grip carries, of any type (kept as it is, with its kind).
        accepts: ["*"],
        // Kept as the kind it is: the add guide names it, and the kinds it reads as too are asked for.
        byKind: true,
        // `from`: the address it was carried from (a place may tell its own parts apart by it).
        put: (value, kind, _type, _label, _mode, from) => zone.__put && zone.__put({ value, kind, from: from || null }),
      };
      if (!p.window) return attachSink(zone, sink);
      // The whole window takes it: said again by the carry when it starts (the window around may have been made anew
      // since -- moved, grouped -- with the strip kept as it was).
      zone.__windowSink = sink;
      queueMicrotask(() => sinkWindowOf(zone));
    },
  },
};

// How small each can be used and how large it can use, in px: a window is never made smaller than
// its parts' least, and one made only of parts that say their most is not made larger (frames,
// leastSize and mostSize). Left out, a side has no limit of its own.
const SIZES = {
  textbox: { minSize: { width: 80 }, maxSize: { height: 40 } },
  numberbox: { minSize: { width: 64 }, maxSize: { height: 40 } },
  stepper: { minSize: { width: 112 }, maxSize: { height: 40 } },
  slider: { minSize: { width: 96 }, maxSize: { height: 40 } },
  checkbox: { maxSize: { height: 40 } },
  icontoggle: { maxSize: { height: 40 } },
  select: { minSize: { width: 80 }, maxSize: { height: 40 } },
  segments: { maxSize: { height: 40 } },
  statusrow: { maxSize: { height: 40 } },
  dropzone: { minSize: { width: 120, height: 64 } },
};

export function install() {
  // A badge let go on another list of the same set moves there: what that does is the set's (its `onMove`).
  registerReceiver("badges.move", {
    carries: "badge",
    at: "badges",
    order: 10,
    offer: (to, carried) =>
      to.key === carried.key ? [] : [{ guide: "move", effect: "move", run: (held) => to.onMove && to.onMove(held.index, held.key, to.key) }],
  });
  for (const [name, def] of Object.entries(PARTS)) registerControl(name, { ...def, ...(SIZES[name] || {}) });
}
