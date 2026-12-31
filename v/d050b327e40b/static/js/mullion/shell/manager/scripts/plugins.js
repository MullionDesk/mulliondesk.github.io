/* The plugins, for the launcher's screen: what the repositories offer and what is in place (backend/plugin_install.py
 * `describe`) as one list, and what its buttons do. Nobody outside this PC is asked but at a press. */

let permissionWords = null;
let language = null;
export function initialize({ core }) {
  language = core.language;
  permissionWords = core.permissionWords;
}

const KB = 1024;
const sizeText = (bytes) => (bytes >= KB * KB ? `${(bytes / KB / KB).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / KB))} KB`);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const strings = (value) => (Array.isArray(value) ? value.map(String) : []);

// What the server said last, and why a repository could not be read when it was last asked, by its address.
let said = null;
let asking = null;
let unread = {};
// Every window that shows it, to be drawn again when it is another.
const drawers = new Set();
const take = (answer) => {
  said = answer;
  for (const draw of drawers) draw();
  return answer;
};
const reload = (api) => (asking ||= api.plugins.offered().then(take).finally(() => (asking = null)));
function ensure(api, refresh) {
  if (refresh) drawers.add(refresh);
  if (!said) reload(api).catch((error) => console.error("[mullion] the plugins could not be listed:", error.message || error));
  return said;
}

// One plugin with its name and description in the language of the page, where it has them. `original`: its name without.
const inWords = (one) => ({ ...one, original: one.name, ...one.translations?.[language()] });

/** One entry for each plugin a repository offers, and for each that is in place and offered by none of them. `key`: which. */
function entries() {
  if (!said) return [];
  const placed = new Map(said.installed.map((one) => [one.id, one]));
  const found = said.repositories.flatMap((repository) => repository.plugins.map((row) => {
    const here = placed.get(row.id);
    const mine = Boolean(here) && here.repository === repository.url;
    if (mine) placed.set(row.id, { ...here, listed: true });
    return { ...row, key: `${repository.url} ${row.id}`, repository, here: mine ? here : null };
  }));
  const alone = [...placed.values()].filter((one) => !one.listed).map((one) => ({
    ...one, key: ` ${one.id}`, here: one, can: "", update: false, size: 0, repository: said.repositories.find((each) => each.url === one.repository) || (one.repository ? { url: one.repository } : null),
  }));
  return [...found, ...alone].map(inWords).sort((a, b) => a.name.localeCompare(b.name));
}
const entryOf = (key) => entries().find((one) => one.key === key) || null;
const stateOf = (one) => (one.update && !one.can ? "update" : one.here ? (one.here.changed ? "changed" : "in") : one.can ? "blocked" : "none");
const nameOfRepository = (repository, t) => (repository.official ? t("manager.official") : repository.url.replace(/^https?:\/\/(github\.com\/)?/, ""));
const originOf = (one, t) => {
  if (!one.repository) return t("manager.plugin.fromZip");
  const name = nameOfRepository(one.repository, t);
  return one.here?.withdrawn ? t("manager.plugin.withdrawn", { name }) : name;
};
const namesById = () => new Map(entries().map((one) => [one.id, one.name]));
const names = (ids) => { const by = namesById(); return ids.map((id) => by.get(id) || id).join(", "); };

// A permission in words. A module's are the server's to say (its words are not in this page); one another plugin gives is
// called by that plugin.
function wordsOf(name, t) {
  const by = namesById();
  const words = said.words || {};
  const found = permissionWords(name, (key, vars) => words[key] ?? t(key, vars), { names: by });
  const giver = by.get(name.slice(0, name.indexOf(":")));
  return found.label === name && giver ? { ...found, label: t("manager.plugin.uses", { name: giver }) } : found;
}
const badge = (name, t) => {
  const { label, about } = wordsOf(name, t);
  const warning = said.escapes.includes(name) ? t("mu.permission.escape") : said.dangerous.includes(name) ? t("mu.permission.danger") : "";
  return { label, about, detail: name, fixed: true, ...(warning ? { warning } : {}) };
};

const titleOf = (state) => ({ update: "manager.plugin.updateTitle", changed: "manager.plugin.againTitle" }[state] || "manager.plugin.getTitle");

function shown(one, t) {
  const state = stateOf(one);
  // (One whose files were changed is got again, where it is still offered.)
  const canGet = state === "update" || state === "none" || (state === "changed" && Boolean(one.sha256) && !one.can);
  return {
    id: one.id, key: one.key, name: one.name,
    state: one.here ? t({ update: "manager.plugin.updateTo", changed: "manager.plugin.changedVersion" }[state] || "manager.plugin.inVersion", { version: one.here.version, next: one.version }) : `${t(`manager.plugin.state.${state}`)} (${one.version})`,
    reason: one.can, hasReason: Boolean(one.can),
    about: one.description || "", hasAbout: Boolean(one.description),
    badges: one.permissions.map((name) => badge(name, t)), hasBadges: one.permissions.length > 0,
    needs: names(one.requires), hasNeeds: one.requires.length > 0,
    origin: originOf(one, t), size: one.size ? sizeText(one.size) : "", hasSize: one.size > 0,
    license: one.license || "", hasLicense: Boolean(one.license),
    // (Of one that is in place: its notice comes with its files.)
    notice: `${one.id}/${one.here?.notice || ""}`, hasNotice: Boolean(one.here?.notice),
    verb: state === "update" ? "refresh" : "download", verbTitle: t(titleOf(state)),
    canGet, isIn: Boolean(one.here),
    // (A card with no button before its name has no header here: the name is a row then.)
    noVerb: !canGet,
  };
}

const wanted = (all) => all.filter((one) => one.recommended && stateOf(one) === "none");
const older = (all) => all.filter((one) => stateOf(one) === "update");
// Whether the official repository has something to begin with: it offers some that are not here, or, with no plugin here yet, was
// never asked.
const someRecommended = () => {
  const official = said?.repositories.find((one) => one.official);
  return Boolean(official) && (official.read ? wanted(entries()).length > 0 : said.noPlugins);
};

export const derived = {
  "manager.plugins.results": (api, _item, { t, view, refresh }) => {
    ensure(api, refresh);
    const all = entries();
    const query = String(view.query ?? "").trim().toLowerCase();
    const off = { state: strings(view.off?.state), origin: strings(view.off?.origin) };
    const origins = new Map(all.map((one) => [one.repository?.url || "", one.repository ? nameOfRepository(one.repository, t) : t("manager.plugin.fromZip")]));
    const found = all.filter((one) => !off.state.includes(stateOf(one)) && !off.origin.includes(one.repository?.url || "")
      && (!query || [one.name, one.original, one.id, one.description].some((text) => String(text || "").toLowerCase().includes(query))));
    const pages = Math.max(1, Math.ceil(found.length / view.size));
    const page = Math.min(Math.max(1, Number(view.page) || 1), pages);
    return {
      total: found.length,
      rows: found.slice((page - 1) * view.size, page * view.size).map((one) => ({ id: one.key, value: {
        id: one.key, primary: one.name,
        secondary: [stateOf(one) === "none" ? "" : t(`manager.plugin.state.${stateOf(one)}`), one.here?.version || one.version].filter(Boolean).join(" · "),
      } })),
      choices: {
        state: ["none", "in", "update", "changed", "blocked"].map((value) => ({ value, label: t(`manager.plugin.state.${value}`) })),
        origin: [...origins].map(([value, label]) => ({ value, label })),
      },
    };
  },
  // A row pressed: what there is to say of that plugin and to do with it, on a screen over the list.
  "manager.plugins.opened": {
    read: () => "",
    async write(api, key) {
      if (key) api.window.openScreen("manager.plugin", { key: String(key) });
    },
  },
  "manager.plugins.chosen": (api, item, { t, refresh }) => {
    ensure(api, refresh);
    const one = entryOf(String(item?.props?.key ?? ""));
    return one ? [{ id: one.key, value: shown(one, t) }] : [];
  },
  "manager.plugins.repositories": (api, _item, { t, refresh }) => (ensure(api, refresh)?.repositories || []).map((one) => ({ id: one.url, value: {
    id: one.url, name: nameOfRepository(one, t), url: one.url, count: String(one.plugins.length),
    read: one.read ? new Date(one.read * 1000).toLocaleString() : t("manager.repository.never"),
    problem: unread[one.url] || "", hasProblem: Boolean(unread[one.url]), canRemove: !one.official,
  } })),
  // In the lesson that begins with them (shell/tutorial), the recommended ones have a row of their own.
  "manager.plugins.offers": (_api, item) => Boolean(item?.props?.lesson && !item.props.gotAll),
  "manager.plugins.someRecommended": (api, item, { refresh }) => (ensure(api, refresh), !item?.props?.lesson && someRecommended()),
  "manager.plugins.someUpdates": (api, _item, { refresh }) => (ensure(api, refresh), older(entries()).length > 0),
};

// Gets them, one after another, saying how far it is; stopped, what came before stays. Answers whether all came. `plans`: what was said of each (agreed).
async function getAll(list, plans, { api, signal, progress, status }) {
  await api.plugins.install(list.map((one) => ({ repository: one.repository.url, id: one.id, sha256: one.sha256, agreed: plans.get(one.id)?.added || [] })));
  const stop = () => api.plugins.cancel().catch(() => {});
  signal.addEventListener("abort", stop);
  if (signal.aborted) stop();
  let job;
  for (;;) {
    ({ job } = await api.plugins.job());
    if (!job || !job.running) break;
    if (job.name) progress("manager.plugins.progress", { at: job.at, total: job.total, name: job.name, percent: job.size ? Math.floor((job.bytes / job.size) * 100) : 0 });
    await wait(300);
  }
  await reload(api);
  const n = job?.done.length || 0;
  // (Of one that was stopped nothing is said: its button is as it was, and the list says what is in place.)
  if (job?.cancelled) return false;
  if (job?.failed.length) status("manager.plugins.someFailed", { n, failed: job.failed.map((one) => `${names([one.id])}: ${one.error}`).join(" / ") });
  else sayDone(job?.done || [], status);
  return !job?.failed.length;
}

// What was got; and where its permissions are allowed, of one that has none yet.
function sayDone(ids, status) {
  const asks = ids.some((id) => said.installed.some((one) => one.id === id && one.permissions.length && !one.allowed));
  if (ids.length > 2) status(asks ? "manager.plugins.doneManyAsking" : "manager.plugins.doneMany", { n: ids.length });
  else status(asks ? "manager.plugins.doneAsking" : "manager.plugins.done", { names: names(ids) });
}

// What is said before `list` is got: how much it is, what comes with it, what of it reaches further, what one that is there
// asks for besides, and whose it is. Answers what was said of each, by id, or null for a no.
async function agreed(list, title, { api, confirm, t }) {
  const plans = new Map();
  for (const one of list) for (const row of (await api.plugins.plan(one.repository.url, one.id)).plan) plans.set(row.id, inWords(row));
  const rows = [...plans.values()];
  const others = rows.filter((row) => !list.some((one) => one.id === row.id));
  const reach = [...new Set(rows.filter((row) => !row.added).flatMap((row) => row.permissions))].filter((name) => said.dangerous.includes(name));
  const more = rows.filter((row) => row.added?.length);
  const elsewhere = [...new Set(rows.map((row) => row.repository))].filter((url) => !said.repositories.find((one) => one.url === url)?.official);
  // One official plugin alone, that reaches nothing outside it: the press said all there is to say.
  if (rows.length === 1 && !reach.length && !more.length && !elsewhere.length) return plans;
  const official = rows.filter((row) => !elsewhere.includes(row.repository));
  const lines = [
    t("manager.plugins.getBody", { names: list.map((one) => one.name).join(", "), n: rows.length, size: sizeText(rows.reduce((sum, row) => sum + row.size, 0)) }),
    others.length ? t("manager.plugins.togetherLine", { others: others.map((row) => row.name).join(", ") }) : "",
    reach.length ? t("manager.plugins.permissionsLine", { permissions: reach.map((name) => wordsOf(name, t).label).join(", ") }) : "",
    ...more.map((row) => t("manager.plugins.moreLine", { name: row.name, permissions: row.added.map((name) => wordsOf(name, t).label).join(", ") })),
    official.some((row) => (row.added || row.permissions).length) ? t("manager.plugins.allowedLine") : "",
    elsewhere.length ? t("manager.plugins.elsewhereLine", { url: elsewhere.join(", ") }) : "",
    elsewhere.length ? t("manager.plugins.nothingAllowed") : "",
  ];
  const yes = await confirm(lines.filter(Boolean).join("\n"), {}, { title, okText: t("manager.plugins.getOk"), danger: elsewhere.length > 0 });
  return yes ? plans : null;
}

// Asks every repository what it offers now: [address, why] of the first that could not be read, or undefined.
async function askAll(api) {
  const answer = await api.plugins.check();
  unread = answer.unread;
  take(answer);
  return Object.entries(unread)[0];
}

const got = (pick, title, { before = async () => {}, none = null } = {}) => ({
  async run(inputs, tools) {
    await reload(tools.api);
    await before(tools);
    const list = pick(inputs);
    if (!list.length && none) {
      tools.status(none);
      return { all: true };
    }
    if (!list.length) throw new Error(tools.t("manager.plugins.gone"));
    const plans = await agreed(list, typeof title === "function" ? title(list) : title, tools);
    const all = plans ? await getAll(list, plans, tools) : false;
    return none ? { all } : {};
  },
});

export const actions = {
  "manager.get": got(({ key }) => [entryOf(key)].filter(Boolean), ([one]) => titleOf(stateOf(one))),
  // The first press asks what there is, too.
  "manager.recommended": got(() => wanted(entries()), "manager.plugins.recommendedTitle", {
    none: "manager.plugins.noRecommended",
    before: async ({ api }) => {
      const official = said.repositories.find((one) => one.official);
      if (!official || official.read) return;
      await askAll(api);
      if (unread[official.url]) throw new Error(unread[official.url]);
    },
  }),
  "manager.updates": got(() => older(entries()), "manager.plugins.updatesTitle"),
  "manager.check": {
    async run(_inputs, { api, status, t }) {
      const first = await askAll(api);
      if (first) status("manager.plugins.unread", { name: nameOfRepository(said.repositories.find((one) => one.url === first[0]) || { url: first[0] }, t), error: first[1] });
      else status("manager.plugins.checked", { n: older(entries()).length });
      return {};
    },
  },
  "manager.uninstall": {
    async run({ key }, { api, confirm, status, t }) {
      await reload(api);
      const one = entryOf(key);
      if (!one?.here) throw new Error(t("manager.plugins.gone"));
      // All that cannot do without it, down the line.
      const going = [one.id];
      for (const id of going) for (const other of said.installed) if (other.requires.includes(id) && !going.includes(other.id)) going.push(other.id);
      const others = names(going.slice(1));
      const body = others ? "manager.plugin.removeTogether" : "manager.plugin.removeBody";
      const yes = await confirm(body, { name: one.name, others }, { title: "manager.plugin.removeTitle", okText: t("mu.verb.delete"), danger: true });
      if (!yes) return {};
      const gone = names(going);
      take(await api.plugins.uninstall(one.id, going.length > 1));
      status("manager.plugin.removed", { names: gone });
      // One no repository offers is on no list now: neither is its screen of use.
      if (!entryOf(key)) api.window.back();
      return {};
    },
  },
  "manager.fromzip": {
    async run({ path }, { api, status }) {
      const answer = take(await api.plugins.installZip(String(path || "").trim()));
      sayDone(answer.done, status);
      api.window.back();
      return { path: "" };
    },
  },
  "manager.addrepository": {
    async run({ url }, { api, confirm, t }) {
      const address = String(url || "").trim();
      if (!(await confirm("manager.addrepository.body", { url: address }, { title: "manager.addrepository.title", okText: t("mu.verb.add"), danger: true }))) return { url };
      take(await api.plugins.addRepository(address));
      api.window.back();
      return { url: "" };
    },
  },
  "manager.droprepository": {
    async run({ id }, { api, confirm, t }) {
      const one = said?.repositories.find((each) => each.url === id);
      if (one && (await confirm("manager.repository.dropBody", { name: nameOfRepository(one, t) }, { title: "manager.repository.dropTitle", okText: t("mu.verb.release"), danger: true }))) take(await api.plugins.removeRepository(id));
      return {};
    },
  },
};
