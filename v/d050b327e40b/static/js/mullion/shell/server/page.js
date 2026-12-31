/* The page's lock: a profile is open on one page (backend/open_page.py). The page asks for it as it starts, and the
 * answer stays open while the page is there: over it the server says that it ends or starts again. The browser ends it
 * with the page, whatever became of that, which is how the server knows that the lock is free. */
import { backend, callPage, leaveServer, reach, writesSent } from "./server.js";

const AGAIN_MS = 1000;
// How long a server that starts again is asked often; then now and then.
const SOON_MS = 60000;
const LATER_MS = 5000;
// How often the page says that it is there (open_page.py SILENT_AFTER). By what the server says, not by a timer, which a
// browser slows down in a tab that is not on show.
const HERE_MS = 15000;

// Where a page that goes leaves its name, for the one that comes after it in the same tab (`after`): read again, it has its
// lock at once and need not wait until the browser has ended the line from before. Left only in going, and taken away as
// the next one starts, so a second tab made out of an open one finds nothing there.
const LEFT_KEY = "mullion.page.left";
// A page may say that it goes and stay all the same (a link that was a download): how long it is believed.
const GOING_MS = 5000;

const inTab = (run) => {
  try {
    return run(globalThis.sessionStorage) || "";
  } catch {
    return ""; // Not allowed to keep anything: the lock is waited for.
  }
};

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Asked over the network itself: the rest of the page is cut off from a server that has said it goes.
async function bootNow() {
  try {
    const res = await reach("/api/control/status", { cache: "no-store" });
    return res.ok ? (await res.json()).boot || null : null;
  } catch {
    return null;
  }
}

/** Takes the lock. Answers false when another page has it; true otherwise (also where nobody keeps one: no server, or
 * one that failed, which the start says by itself).
 * `taken(take)`: another page has it, now or when this one came back after its line had broken. `take()`: the person wants
 * it here; it is over once the other page has saved and let go, or has not answered. This page is read again then.
 * `given()`: this page has let go of it for another one that asked so, everything saved (`leaving(false)`).
 * `leaving(restart)`: the server ends, or starts again; what it returns is waited for (saving), and nothing reaches the
 * server afterwards. `gone(restart)`: that is done.
 * `back(boot)`: the server that started again answers.
 * `found()`: the line had broken without a word, and there is one again. */
export async function takePage({ taken, given, leaving, gone, back, found }) {
  if (backend() !== "server") return true;
  const page = globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`;
  callPage(page);
  const line = new globalThis.AbortController();
  const after = inTab((kept) => {
    const name = kept.getItem(LEFT_KEY);
    kept.removeItem(LEFT_KEY);
    return name;
  });

  // A page that goes asks for nothing more. Its line ends first (the browser lets go of it), and one that asked for its
  // lock again then would have it for as long as that browser takes to let go once more, in the way of the page after it.
  let left = false;
  let until = 0;
  const going = () => left || Date.now() < until;
  globalThis.addEventListener?.("beforeunload", () => { until = Date.now() + GOING_MS; });
  globalThis.addEventListener?.("pagehide", () => {
    left = true;
    inTab((kept) => kept.setItem(LEFT_KEY, page));
    // Closed, no page comes after it that could name it, and a browser may take seconds to let go of its line (Firefox):
    // until then whoever opened the profile again was told that it is open. (Sent on though the page is gone.)
    post("/api/page/left", { keepalive: true, signal: undefined }).catch(() => {});
  });
  // Shown again as it was: it had not gone after all.
  globalThis.addEventListener?.("pageshow", () => {
    left = false;
    until = 0;
    inTab((kept) => kept.removeItem(LEFT_KEY));
  });

  const post = (route, how) => reach(route, { method: "POST", body: JSON.stringify({ page, after }), headers: { "Content-Type": "application/json" }, signal: line.signal, ...how });
  const ask = async () => {
    const res = await post("/api/page/open");
    if (res.status === 409) {
      const said = await res.json().catch(() => null);
      if (said?.openAlready) return { taken: true };
    }
    return { body: res.ok ? res.body : null };
  };

  const take = () => post("/api/page/take").catch(() => {});

  const letGo = async (restart) => {
    try {
      await leaving(restart);
      await writesSent();
    } catch (error) {
      console.error("[mullion] the page could not save as it let go of the server:", error);
    }
    leaveServer();
  };

  const give = async () => {
    await letGo(false);
    // Said, and not left to the line's end, which a browser may be slow with.
    await post("/api/page/left").catch(() => {});
    given();
  };

  const end = async (boot, restart) => {
    await letGo(restart);
    line.abort();
    gone(restart);
    if (!restart) return;
    const since = Date.now();
    for (;;) {
      await pause(Date.now() - since < SOON_MS ? AGAIN_MS / 2 : LATER_MS);
      const now = await bootNow();
      if (now && now !== boot) return void back();
    }
  };

  // Until the line breaks: true when this page lets go of it: the server goes, or another page is given the lock.
  const listen = async (body) => {
    const reader = body.getReader();
    const text = new globalThis.TextDecoder();
    let boot = "";
    let rest = "";
    let spoke = Date.now();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return false;
        if (Date.now() - spoke >= HERE_MS) {
          spoke = Date.now();
          post("/api/page/here").catch(() => {});
        }
        const lines = (rest + text.decode(value, { stream: true })).split("\n");
        rest = lines.pop();
        for (const one of lines) {
          const said = JSON.parse(one);
          if (said.boot) boot = said.boot;
          if (said.giving) {
            void give();
            return true;
          }
          if (said.leaving) {
            void end(boot, said.leaving === "restart");
            return true;
          }
        }
      }
    } catch {
      return false;
    }
  };

  // The line broke without a word (the network, a server that was killed): it is asked for until there is one.
  const keep = async (body) => {
    let now = body;
    while (!(await listen(now))) {
      now = null;
      // At once the first time: a page that wakes up may have lost its lock to another, and must not write meanwhile.
      for (let first = true; !now; first = false) {
        if (!first) await pause(AGAIN_MS);
        while (going()) await pause(AGAIN_MS / 4);
        try {
          const answer = await ask();
          if (answer.taken) {
            leaveServer();
            return void taken(take);
          }
          now = answer.body;
        } catch {
          // Still away.
        }
      }
      found();
    }
  };

  let first;
  try {
    first = await ask();
  } catch {
    return true;
  }
  if (first.taken) {
    leaveServer();
    taken(take);
    return false;
  }
  if (first.body) void keep(first.body);
  return true;
}
