/* Answers worked out elsewhere, read as if they were here.
 *
 * What a sandboxed plugin says is asked of its worker, and the page draws at once: so an answer is kept by what was asked, and
 * a read has it, or nothing yet -- and what asked is told (`told`) when it has come, to draw again. What is asked while its
 * answer is on its way is not asked twice. A question that fails is said (`failed`) and kept as no answer.
 *
 * askedAnswers({ ask, told, failed, ready, of, limit, chars, together }): `ask(value)` the promise of an answer; with `together`
 * (a number), what is read in one go is asked in one go, at most so many: `ask([value, ...])`, a promise of as many answers.
 * `ready()`: whether it may be asked now (a sandbox is not started by the start-up check); until then nothing is remembered.
 * `of()`: what every answer is of besides its question (the language it is said in): one of another is asked again, as after
 * renew().
 * At most `limit` answers are kept, to questions of at most `chars` characters in all (the oldest go first).
 *
 * read(value) -> { has, answer, pending }: `pending` the promise of the answer where there is none yet. With `quiet`, who asks
 * shows nothing of it: the first answer is not told, unless another who shows it asks too before it comes.
 * renew(): what is kept is asked again the next time it is read; it is still the answer until the new one is here.
 */
export function askedAnswers({ ask, told = () => {}, failed = () => {}, ready = () => true, of = () => undefined, limit = 200, chars: most = 2000000, together = 0 }) {
  const answers = new Map(); // JSON of the question -> { answer, old, of }, the oldest first
  const asking = new Map(); // JSON of the question -> the promise of its answer
  const shown = new Set(); // of those, the ones somebody shows (not asked quietly alone)
  let chars = 0;
  let queue = []; // with `together`: those to ask in one go
  const keep = (key, one) => {
    if (answers.has(key)) {
      chars -= key.length;
      answers.delete(key);
    }
    answers.set(key, one);
    chars += key.length;
    for (const [old] of answers) {
      if (answers.size <= limit && chars <= most) break;
      answers.delete(old);
      chars -= old.length;
    }
  };
  const flush = () => {
    const all = queue;
    queue = [];
    for (let at = 0; at < all.length; at += together) {
      const part = all.slice(at, at + together);
      let answered;
      try {
        answered = Promise.resolve(ask(part.map((one) => JSON.parse(one.key))));
      } catch (error) {
        answered = Promise.reject(error);
      }
      answered.then((list) => part.forEach((one, index) => one.yes(Array.isArray(list) ? list[index] : undefined)), (error) => {
        failed(error);
        for (const one of part) one.yes(undefined);
      });
    }
  };
  const put = (key) => {
    if (!together) return Promise.resolve(ask(JSON.parse(key)));
    return new Promise((yes) => {
      queue.push({ key, yes });
      if (queue.length === 1) queueMicrotask(flush);
    });
  };
  const start = (key) => {
    const asked = of();
    let first;
    try {
      first = put(key);
    } catch (error) {
      first = Promise.reject(error);
    }
    const pending = first
      .then((answer) => (answer === null || answer === undefined ? undefined : answer), (error) => {
        failed(error);
        return undefined;
      })
      .then((answer) => {
        asking.delete(key);
        const isShown = shown.delete(key);
        const was = answers.get(key);
        keep(key, { answer, old: false, of: asked });
        // (`of` another by now: what reads it asks again.)
        if (!was ? isShown : asked !== of() || JSON.stringify(was.answer) !== JSON.stringify(answer)) told();
        return answer;
      });
    asking.set(key, pending);
    return pending;
  };
  return {
    read(value, { quiet = false } = {}) {
      let key;
      try {
        key = JSON.stringify(value === undefined ? null : value);
      } catch {
        key = undefined;
      }
      // What cannot be sent has no answer.
      if (typeof key !== "string") return { has: true, answer: undefined, pending: null };
      const kept = answers.get(key);
      if (kept) keep(key, kept);
      if (kept && !kept.old && kept.of === of()) return { has: true, answer: kept.answer, pending: null };
      const pending = asking.get(key) || (ready() ? start(key) : null);
      if (pending && !quiet) shown.add(key);
      return kept ? { has: true, answer: kept.answer, pending } : { has: false, answer: undefined, pending };
    },
    renew() {
      for (const one of answers.values()) one.old = true;
    },
  };
}
