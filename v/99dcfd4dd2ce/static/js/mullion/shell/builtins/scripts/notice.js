/* What a plugin says of the people whose work it carries (its manifest's `notice`), for the item `pluginnotice`. They are other
 * people's words: read as text, and shown as text. */

// What was read, by "<plugin>/<file>": { text, problem } (nothing of either while it is on its way).
const read = new Map();

function of(api, item, refresh) {
  const address = String(item?.props?.notice || "");
  if (!address || !api) return {};
  if (!read.has(address)) {
    const one = {};
    read.set(address, one);
    api.plugins.notice(address).then((text) => (one.text = text), (error) => {
      one.problem = String((error && error.message) || error);
      // (Asked again when it is opened again.)
      setTimeout(() => read.get(address) === one && read.delete(address), 5000);
    }).finally(() => refresh?.());
  }
  return read.get(address);
}

export const derived = {
  // Whose it is, by the name the plugin has here (the launcher loads none: by its id).
  "core.plugins.noticeOf": (api, item) => {
    const id = String(item?.props?.notice || "").split("/")[0];
    return api?.plugins.list().find((one) => one.id === id)?.name || id;
  },
  "core.plugins.notice": (api, item, { refresh }) => of(api, item, refresh).text || "",
  "core.plugins.hasNotice": (api, item, { refresh }) => Boolean(of(api, item, refresh).text),
  "core.plugins.noticeProblem": (api, item, { refresh }) => of(api, item, refresh).problem || "",
  "core.plugins.hasNoticeProblem": (api, item, { refresh }) => Boolean(of(api, item, refresh).problem),
};
