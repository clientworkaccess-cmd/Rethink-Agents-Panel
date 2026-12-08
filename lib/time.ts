// All panel dates and times are shown in New York time (the business's time zone), whatever the viewer's clock says.
export const TZ = "America/New_York";

/** Accepts ISO strings, Postgres text ("2026-12-03 21:30:07.415+00") and plain dates ("2026-12-03"). */
export function toDate(s: string | number | Date): Date {
  if (s instanceof Date || typeof s === "number") return new Date(s);
  // A plain date is a calendar day, not an instant: pin it to noon UTC so it lands on the same day in New York.
  if (/^\d{4}-\d\d-\d\d$/.test(s)) return new Date(`${s}T12:00:00Z`);
  return new Date(s.replace(" ", "T").replace(/([+-]\d\d)$/, "$1:00"));
}

const ok = (d: Date) => !isNaN(d.getTime());

/** "Dec 3" */
export const fmtDay = (s: string | number | Date) => {
  const d = toDate(s);
  return ok(d) ? d.toLocaleDateString(undefined, { timeZone: TZ, month: "short", day: "numeric" }) : String(s).slice(0, 10);
};
/** "12/3/2026" */
export const fmtDate = (s: string | number | Date) => {
  const d = toDate(s);
  return ok(d) ? d.toLocaleDateString(undefined, { timeZone: TZ }) : String(s).slice(0, 10);
};
/** "Dec 3, 4:30 PM" */
export const fmtDateTime = (s: string | number | Date) => {
  const d = toDate(s);
  return ok(d) ? d.toLocaleString(undefined, { timeZone: TZ, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : String(s);
};

/** Hours, minutes and seconds of "now" on a New York wall clock (for the Office clock and sky). */
export function nowInNY() {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "numeric", minute: "numeric", second: "numeric", hourCycle: "h23" }).formatToParts(new Date());
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return { h: get("hour"), m: get("minute"), s: get("second") };
}
