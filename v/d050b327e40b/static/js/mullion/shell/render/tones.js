/* Notes played by the page (the permission sound:play): a plugin says them as data and gets back where the sound is.
 * A sandboxed plugin has no sound of its own -- there is no Web Audio in a Worker -- so what is played is said, not made.
 *
 *   play({ notes, from?, seconds?, muted? }, { owner, alive }) -> { id, position }, once it sounds (null where the browser gives no sound)
 *       notes    [{ at, length, frequency, wave?, level?, track?, hold? }]: seconds from the start, hertz; `wave` one of
 *                sine, triangle, square, sawtooth; `level` 0..1; `hold` 0..1, what is left of the level once the attack is over
 *                (0: the note dies away, as a plucked one does)
 *       from     where it starts, in seconds (a note begun before it is not heard); `seconds` where it ends (else the last note's end)
 *       muted    the tracks not heard, changed as it plays by mute(id, track, on)
 *   position  where it is now, in seconds: it goes on by itself from there and ends by itself, so whoever plays it knows
 *             where it is without asking again
 *   stop(id)
 *
 * The notes are given to the browser a little ahead of when they sound (LOOKAHEAD_S), so that they keep time however busy the
 * page is. `alive()`: asked as it plays; it stops when what plays it is gone.
 */

import { window } from "./deps.js";

const WAVES = new Set(["sine", "triangle", "square", "sawtooth"]);
const MASTER = 0.3;
const LOOKAHEAD_S = 0.4;
const PUMP_MS = 50;
// How far ahead the first note is set, so that it is not cut.
const LEAD_S = 0.08;
const TAIL_S = 0.3;
const MOST_NOTES = 50000;
// As many as one item may have at once: the oldest gives way.
const MOST_AT_ONCE = 8;

const inRange = (value, low, high, otherwise) => (typeof value === "number" && Number.isFinite(value) ? Math.max(low, Math.min(high, value)) : otherwise);

/** What was said to be played, held to what can be: { notes (in time order), from, end, muted }. Throws where it is no list of notes. */
export function readTones(given) {
  const said = given && typeof given === "object" ? given : {};
  if (!Array.isArray(said.notes)) throw new Error("what is played is { notes: [{ at, length, frequency }] }");
  if (said.notes.length > MOST_NOTES) throw new Error(`more than ${MOST_NOTES} notes`);
  const notes = said.notes.map((one, index) => {
    const at = one && inRange(one.at, 0, 86400, null);
    const length = one && inRange(one.length, 0, 3600, null);
    const frequency = one && inRange(one.frequency, 8, 20000, null);
    if (at === null || length === null || frequency === null || !one) throw new Error(`note ${index + 1}: at, length and frequency are numbers`);
    return {
      at, length: Math.max(0.04, length), frequency,
      wave: WAVES.has(one.wave) ? one.wave : "sine",
      level: inRange(one.level, 0, 1, 0.5),
      hold: inRange(one.hold, 0, 1, 0.6),
      track: Math.round(inRange(one.track, 0, 63, 0)),
    };
  });
  notes.sort((a, b) => a.at - b.at);
  const last = notes.reduce((end, one) => Math.max(end, one.at + one.length), 0);
  return { notes, from: inRange(said.from, 0, 86400, 0), end: inRange(said.seconds, 0, 86400, last), muted: new Set(Array.isArray(said.muted) ? said.muted.map(Number) : []) };
}

export function createTonePlayer(makeContext) {
  let context = null;
  let nextId = 1;
  const playing = new Map(); // id -> { owner, ... }

  const sound = (one, note, at) => {
    const oscillator = context.createOscillator();
    oscillator.type = note.wave;
    oscillator.frequency.value = note.frequency;
    const envelope = context.createGain();
    envelope.gain.setValueAtTime(0, at);
    envelope.gain.linearRampToValueAtTime(note.level, at + 0.01);
    envelope.gain.setTargetAtTime(note.level * note.hold, at + 0.01, 0.12);
    envelope.gain.setTargetAtTime(0, at + Math.max(0.02, note.length - 0.03), 0.03);
    oscillator.connect(envelope).connect(trackOf(one, note.track));
    oscillator.start(at);
    oscillator.stop(at + note.length + 0.2);
    one.sources.add(oscillator);
    oscillator.onended = () => one.sources.delete(oscillator);
  };
  const trackOf = (one, track) => {
    let gain = one.tracks.get(track);
    if (!gain) {
      gain = context.createGain();
      gain.gain.value = one.muted.has(track) ? 0 : 1;
      gain.connect(one.master);
      one.tracks.set(track, gain);
    }
    return gain;
  };

  const finish = (id) => {
    const one = playing.get(id);
    if (!one) return false;
    playing.delete(id);
    clearInterval(one.timer);
    for (const source of one.sources) {
      try {
        source.stop();
      } catch {
        // over already
      }
    }
    one.master.disconnect();
    if (!playing.size) context.suspend().catch(() => {});
    return true;
  };

  const pump = (id) => {
    const one = playing.get(id);
    if (!one) return;
    if (!one.alive()) return void finish(id);
    const now = context.currentTime;
    while (one.next < one.notes.length) {
      const note = one.notes[one.next];
      const at = one.t0 + note.at;
      if (at > now + LOOKAHEAD_S) break;
      one.next += 1;
      if (at >= now - 0.02) sound(one, note, at);
    }
    if (now > one.t0 + one.end + TAIL_S) finish(id);
  };

  return Object.freeze({
    async play(given, { owner = null, alive = () => true } = {}) {
      const said = readTones(given);
      context = context || makeContext();
      if (!context) return null;
      // (A browser lets a page sound once the person has pressed something: before that it would only begin with a later press.)
      await Promise.race([context.resume(), new Promise((done) => setTimeout(done, 1000))]);
      if (context.state !== "running") return null;
      const mine = [...playing].filter(([, one]) => one.owner === owner).map(([id]) => id);
      while (mine.length >= MOST_AT_ONCE) finish(mine.shift());
      const id = nextId++;
      const master = context.createGain();
      master.gain.value = MASTER;
      master.connect(context.destination);
      const first = said.notes.findIndex((note) => note.at >= said.from - 1e-6);
      const one = {
        ...said, owner, alive, master, tracks: new Map(), sources: new Set(),
        t0: context.currentTime + LEAD_S - said.from,
        next: first < 0 ? said.notes.length : first,
        timer: setInterval(() => pump(id), PUMP_MS),
      };
      playing.set(id, one);
      pump(id);
      return { id, position: context.currentTime - one.t0 };
    },
    mute(id, track, on, { owner = null } = {}) {
      const one = playing.get(id);
      if (!one || one.owner !== owner) return false;
      if (on) one.muted.add(Number(track));
      else one.muted.delete(Number(track));
      const gain = one.tracks.get(Number(track));
      if (gain) gain.gain.value = on ? 0 : 1;
      return true;
    },
    stop: (id, { owner = null } = {}) => (playing.get(id)?.owner === owner ? finish(id) : false),
    playing: () => playing.size,
  });
}

/** The page's: one context for all that is played. */
export const tonePlayer = createTonePlayer(() => {
  const Context = window.AudioContext || window.webkitAudioContext;
  return Context ? new Context() : null;
});
