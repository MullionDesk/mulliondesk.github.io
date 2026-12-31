// A date and a time, or a length of time, as a card that reads the same in every browser and language (a browser's own field writes
// it in the order and with the parts it chooses). Under its header its halves (the date, the time), side by side or, in a narrow
// card, one under the other: first what sets that half again -- the date to today, the rest to `reset` ("23:59:59.999", or the
// seconds of a length; nothing where it is not given) -- then a field for each part, between the arrows that move it on (above)
// and back (below). `main`: its primary button ({ verb, run }), if it is given one. What its parts are is the value type's to say (`clock`: properties/clock.js).

// A write is answered later, and a press may come before that: for so long, what is on its way is not shown as if it were new.
const SOON = 2000;

function datetimecard({ core, card }) {
  const { t } = core;
  const el = (tag, className, props = {}) => Object.assign(document.createElement(tag), { className, ...props });

  const paint = (host) => {
    const { parts } = host.__clock;
    for (const [name, field] of Object.entries(host.__parts.fields)) {
      if (document.activeElement === field && field.dataset.typed) continue;
      // (The hours of a length are said with as many figures as they have.)
      field.value = host.__now.slice(parts[name].from, parts[name].to).replace(name === "hour" ? /^0(?=\d\d)/ : /$^/, "");
    }
  };
  const hooks = {
    render(desc, onChange) {
      const host = card.frame("mu-datetimecard");
      host.dataset.minWidth = "200";
      host.__desc = desc;
      host.__now = "";
      host.__sent = [];
      const clock = (host.__clock = desc.property.clock());
      const goesTo = () => host.__desc.params.reset;
      // Where there is none, it is moved from what it begins as.
      const from = () => host.__now || clock.none(goesTo());
      const put = (text) => {
        if (host.__locked || !text || text === host.__now) return paint(host);
        host.__now = text;
        host.__sent.push(text);
        host.__sentAt = Date.now();
        paint(host);
        onChange(clock.given(text));
      };

      const lead = el("span", "mu-nodecard-lead");
      const parts = card.buildHead("mu-imagecard", { lead: [lead] });
      const fields = {};
      const field = (name) => {
        const { from: start, to } = clock.parts[name];
        const input = el("input", "mu-datetimecard-field", { type: "text", inputMode: "numeric", autocomplete: "off", spellcheck: false, title: t(`mu.datetime.${name}`), maxLength: to - start });
        input.setAttribute("aria-label", input.title);
        input.dataset.part = name;
        core.look.set(input, { "--datetimecard-figures": String(to - start) });
        const settle = () => {
          const typed = input.dataset.typed;
          delete input.dataset.typed;
          if (typed) put(clock.put(from(), name, input.value));
        };
        input.addEventListener("focus", () => input.select());
        input.addEventListener("input", () => { input.dataset.typed = "1"; });
        input.addEventListener("blur", settle);
        input.addEventListener("keydown", (event) => {
          if (event.isComposing || input.readOnly) return;
          if (event.key === "Enter") settle();
          else if (event.key === "Escape") { delete input.dataset.typed; paint(host); }
          else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
            settle();
            put(clock.moved(from(), name, event.key === "ArrowUp" ? 1 : -1));
          } else return;
          event.preventDefault();
          input.select();
        });
        // All of it put in any of them is all of them. (A number alone is that part's.)
        input.addEventListener("paste", (event) => {
          const text = event.clipboardData?.getData("text") || "";
          const whole = /\D/.test(text.trim()) && clock.whole(text);
          if (!whole || input.readOnly) return;
          event.preventDefault();
          delete input.dataset.typed;
          put(whole);
        });
        return (fields[name] = input);
      };
      const buttons = [];
      const button = (name, spec) => {
        const made = card.button(spec);
        made.dataset.move = name;
        buttons.push(made);
        return made;
      };
      const arrow = (name, by) => {
        const made = button(`${name}${by < 0 ? "-" : "+"}`, { className: "mu-datetimecard-arrow", title: t(`mu.datetime.${by < 0 ? "back" : "on"}.${name}`), run: () => put(clock.moved(from(), name, by)) });
        made.append(el("i", `bi bi-chevron-${by < 0 ? "down" : "up"}`));
        return made;
      };
      const column = (name) => {
        const made = el("div", "mu-datetimecard-part");
        made.append(arrow(name, 1), field(name), arrow(name, -1));
        return made;
      };
      const body = el("div", "mu-datetimecard-body is-kept-shrunk");
      for (const { id, parts: names, mark, tail } of clock.halves) {
        const half = el("div", "mu-datetimecard-half");
        half.append(button(id, { verb: "reset", title: t(`mu.datetime.reset.${id}`), className: "mu-datetimecard-reset", run: () => put(clock.reset(from(), id, goesTo())) }));
        names.forEach((name, i) => half.append(...(i ? [el("span", "", { textContent: mark })] : []), column(name)));
        if (tail) half.append(el("span", "", { textContent: "." }), column(tail));
        body.append(half);
      }
      host.append(parts.head, body);
      host.__parts = { ...parts, lead, fields, buttons };
      hooks.update(host, desc);
      return host;
    },
    update(host, desc) {
      host.__desc = desc;
      const { lead, fields, buttons, head } = host.__parts;
      const { main } = desc.params;
      lead.hidden = !main;
      if (host.__verb !== main?.verb) {
        host.__verb = main?.verb;
        lead.replaceChildren(...(main ? [card.button({ verb: main.verb, primary: true, run: () => host.__desc.params.main?.run() })] : []));
      }
      const port = card.portOf(desc);
      // What follows another is changed there.
      const locked = (host.__locked = Boolean(desc.readonly || (port && core.portLink(port))));
      card.syncHead(host, host.__parts, {
        port, name: desc.label || "", type: desc.type, sizeKey: `datetime:${desc.place || desc.key}`,
        presets: locked ? null : (anchor) => core.openValuePicker(host.__desc, anchor),
      });
      for (const one of buttons) one.disabled = locked;
      for (const one of Object.values(fields)) one.readOnly = locked;
      core.fitCardHead(head);
      const value = host.__clock.whole(desc.value);
      // (Drawn again with what was held before the last change, it keeps to that change.)
      if (value === host.__held) return;
      host.__held = value;
      const at = Date.now() - host.__sentAt < SOON ? host.__sent.indexOf(value) : -1;
      host.__sent = at < 0 ? [] : host.__sent.slice(at + 1);
      if (host.__sent.length) return;
      host.__now = value;
      paint(host);
    },
  };
  return hooks;
}

export const controls = { datetimecard };
