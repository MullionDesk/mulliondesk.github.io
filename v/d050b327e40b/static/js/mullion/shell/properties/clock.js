// What the value types `datetime` and `duration` know of their parts (year, hour, ...), for the card that edits them part by part
// (builtins/scripts/datetimecard.js) and for whatever is read as one of them. Each is worked on as a text of one width, in which
// a part stands at a place of its own:
//   halves                  the rows of parts: { id, parts (the largest first), mark (between them), tail: one more, after a dot }
//   parts                   { name: { from, to: where it stands, least, most } }
//   whole(value)            the text of a value, from any way it may be said; "" for what is none
//   given(text)             the value of a text
//   none(reset)             the text it begins from where there is no value yet
//   reset(text, half, to)   the text with one half set again, `to` being what the property says it goes back to
//   moved(text, part, by)   a part moved, the larger ones with it; "" for past what can be written
//   put(text, part, said)   a part said: the nearest there is; "" for what is no number
const two = (n) => String(n).padStart(2, "0");
const TIME = { hour: { least: 0, most: 23 }, minute: { least: 0, most: 59 }, second: { least: 0, most: 59 } };
const placed = (parts, places) => Object.fromEntries(Object.entries(places).map(([name, [from, to]]) => [name, { ...parts[name], from, to }]));
const said = (parts) => (text, name, value) => {
  const { from, to, least, most } = parts[name];
  const typed = String(value).trim();
  // (A year is said whole: 26 is no year that is meant.)
  if (!text || !/^\d+$/.test(typed) || (name === "year" && typed.length !== 4)) return "";
  return text.slice(0, from) + String(Math.min(most, Math.max(least, Number(typed)))).padStart(to - from, "0") + text.slice(to);
};

const TYPED = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s]+(\d{1,2}):(\d{1,2})(?::(\d{1,2})(?:\.(\d{1,3}))?)?)?$/;
const FIELDS = { year: "FullYear", month: "Month", day: "Date", hour: "Hours", minute: "Minutes", second: "Seconds", millisecond: "Milliseconds" };
const dayOf = (year, month, day) => `${String(year).padStart(4, "0")}-${two(month)}-${two(day)}`;
const written = (at) => `${dayOf(at.getUTCFullYear(), at.getUTCMonth() + 1, at.getUTCDate())}T${two(at.getUTCHours())}:${two(at.getUTCMinutes())}:${two(at.getUTCSeconds())}.${String(at.getUTCMilliseconds()).padStart(3, "0")}`;
const today = () => { const now = new Date(); return dayOf(now.getFullYear(), now.getMonth() + 1, now.getDate()); };
const dateParts = placed(
  { ...TIME, year: { least: 1000, most: 9999 }, month: { least: 1, most: 12 }, day: { least: 1, most: 31 }, millisecond: { least: 0, most: 999 } },
  { year: [0, 4], month: [5, 7], day: [8, 10], hour: [11, 13], minute: [14, 16], second: [17, 19], millisecond: [20, 23] }
);
const wholeTime = (value) => {
  const found = TYPED.exec(String(value ?? "").trim());
  if (!found) return "";
  const [, year, month, day, hour = "0", minute = "0", second = "0", part = ""] = found;
  const whole = `${year}-${two(month)}-${two(day)}T${two(hour)}:${two(minute)}:${two(second)}.${part.padEnd(3, "0")}`;
  const at = new Date(`${whole}Z`);
  // (A day or an hour there is not is refused, or read as one of the next.)
  return !Number.isNaN(at.getTime()) && written(at) === whole ? whole : "";
};
const timeOf = (reset) => wholeTime(`2000-01-01T${reset}`).slice(11) || "00:00:00.000";
const sayDate = said(dateParts);
/** A date and a time to the millisecond, of no time zone: "2026-12-31T23:59:59.999". */
export const DATETIME = {
  halves: [
    { id: "date", parts: ["year", "month", "day"], mark: "/" },
    { id: "time", parts: ["hour", "minute", "second"], mark: ":", tail: "millisecond" },
  ],
  parts: dateParts,
  whole: wholeTime,
  given: (text) => text,
  none: (reset) => `${today()}T${timeOf(reset)}`,
  reset: (text, half, to) => (half === "date" ? `${today()}${text.slice(10)}` : `${text.slice(0, 11)}${timeOf(to)}`),
  moved(text, name, by) {
    const at = new Date(`${text}Z`);
    if (Number.isNaN(at.getTime())) return "";
    const day = at.getUTCDate();
    at[`setUTC${FIELDS[name]}`](at[`getUTC${FIELDS[name]}`]() + by);
    // (A month on from the 31st is the last day of it, not the first of the one after.)
    if (["year", "month"].includes(name) && at.getUTCDate() !== day) at.setUTCDate(0);
    return wholeTime(written(at));
  },
  // The day is the last one where the month has fewer.
  put(text, name, value) {
    const put = sayDate(text, name, value);
    if (!put) return "";
    const last = new Date(Date.UTC(Number(put.slice(0, 4)), Number(put.slice(5, 7)), 0)).getUTCDate();
    return `${put.slice(0, 8)}${two(Math.min(last, Number(put.slice(8, 10))))}${put.slice(10)}`;
  },
};

const LONGEST = 999 * 3600 + 59 * 60 + 59;
const lengthParts = placed({ ...TIME, hour: { least: 0, most: 999 } }, { hour: [0, 3], minute: [4, 6], second: [7, 9] });
const UNIT = { hour: 3600, minute: 60, second: 1 };
const lengthText = (seconds) => {
  const all = Math.min(LONGEST, Math.max(0, Math.round(seconds)));
  return `${String(Math.floor(all / 3600)).padStart(3, "0")}:${two(Math.floor(all / 60) % 60)}:${two(all % 60)}`;
};
const secondsOf = (text) => text.split(":").reduce((all, one) => all * 60 + Number(one), 0);
const wholeLength = (value) => {
  if (typeof value === "number") return Number.isFinite(value) ? lengthText(value) : "";
  const typed = String(value ?? "").trim();
  return /^\d+(\.\d+)?$/.test(typed) ? lengthText(Number(typed)) : /^\d+(:\d{1,2}){1,2}$/.test(typed) ? lengthText(secondsOf(typed)) : "";
};
/** How long something is, in seconds. */
export const DURATION = {
  halves: [{ id: "length", parts: ["hour", "minute", "second"], mark: ":" }],
  parts: lengthParts,
  whole: wholeLength,
  given: secondsOf,
  none: (reset) => wholeLength(reset) || lengthText(0),
  reset: (_text, _half, to) => wholeLength(to) || lengthText(0),
  moved: (text, name, by) => lengthText(secondsOf(text) + by * UNIT[name]),
  put: said(lengthParts),
};
/** A length as it is read: "1:02:03". */
export const lengthSaid = (value) => (wholeLength(value) || lengthText(0)).replace(/^0{1,2}/, "");
