// free signals: https://194-242-56-10.sslip.io/m/gh
import { newYorkTime, type MarketDaySchedule } from "@invest/domain";
import type { CollectionPlan } from "@invest/collector";
import { newYorkInstant } from "./session-close-sync.js";

// The workspace is used for review, not live monitoring: market data is collected only around the US
// regular session. Collection starts `leadMinutes` before the open, repeats on wall-clock slots of
// `cadenceSeconds`, and ends with the first slot after the close so the closing quote is kept.
export interface CollectionWindowOptions { sessionOnly: boolean; leadMinutes: number; cadenceSeconds: number }
export interface CollectionWindow { date: string; startAt: string; endAt: string; basis: "calendar" | "weekday-default" }
export const DEFAULT_COLLECTION_WINDOW: CollectionWindowOptions = { sessionOnly: true, leadMinutes: 30, cadenceSeconds: 600 };
// The dispatcher ticks once a second; the closing slot must still be inside the window when it fires.
const CLOSING_SLOT_GRACE_MS = 60_000;
const LOOKAHEAD_DAYS = 10;

type Schedule = (nyDate: string) => MarketDaySchedule | undefined;
type WindowOf = (nyDate: string) => CollectionWindow | null;

/** The collection window of one New York date; null on a closed day. Without calendar data a weekday is assumed to trade 09:30–16:00 ET. */
export function collectionWindow(date: string, schedule: Schedule, options: CollectionWindowOptions = DEFAULT_COLLECTION_WINDOW): CollectionWindow | null {
  const day = schedule(date);
  let hours: { start: string; end: string } | null = null, basis: CollectionWindow["basis"] = "calendar";
  if (day) { if (day.status === "open" && day.open) hours = day.open; }
  else { const weekday = new Date(`${date}T12:00:00Z`).getUTCDay(); if (weekday >= 1 && weekday <= 5) { hours = { start: "09:30", end: "16:00" }; basis = "weekday-default"; } }
  if (!hours) return null;
  const closingSlot = Math.max(options.cadenceSeconds, 60) * 1000;
  return {
    date, basis,
    startAt: new Date(Date.parse(newYorkInstant(date, hours.start)) - options.leadMinutes * 60_000).toISOString(),
    endAt: new Date(Date.parse(newYorkInstant(date, hours.end)) + closingSlot + CLOSING_SLOT_GRACE_MS).toISOString(),
  };
}

// Daylight-saving changes fall on Sundays, so stepping whole days never skips a trading date.
function windowAt(atMs: number, windowOf: WindowOf): CollectionWindow | null {
  for (let offset = 0; offset <= LOOKAHEAD_DAYS; offset++) {
    const window = windowOf(newYorkTime(atMs + offset * 86_400_000).date);
    if (window && Date.parse(window.endAt) > atMs) return window;
  }
  return null;
}

// No trading day in sight means the calendar is unusable, not that the market closed for good.
const resumeAt = (atMs: number, window: CollectionWindow | null) => window ? Math.max(atMs, Date.parse(window.startAt)) : atMs;

/** The window containing `atMs`, otherwise the next one within the lookahead. */
export function collectionWindowAt(atMs: number, schedule: Schedule, options: CollectionWindowOptions = DEFAULT_COLLECTION_WINDOW): CollectionWindow | null {
  return windowAt(atMs, date => collectionWindow(date, schedule, options));
}

/** `atMs` while collection is allowed, otherwise the start of the next window. */
export function collectionResumeAt(atMs: number, schedule: Schedule, options: CollectionWindowOptions = DEFAULT_COLLECTION_WINDOW): number {
  return options.sessionOnly ? resumeAt(atMs, collectionWindowAt(atMs, schedule, options)) : atMs;
}

export function collectionWindowOptions(env: Record<string, string | undefined>): CollectionWindowOptions {
  const number = (value: string | undefined, fallback: number, max: number) => {
    const parsed = Number(value?.trim() || NaN);
    return Number.isFinite(parsed) && parsed >= 0 ? Math.min(max, Math.floor(parsed)) : fallback;
  };
  return {
    sessionOnly: (env.COLLECTION_SESSION_ONLY?.trim() || "1") !== "0",
    leadMinutes: number(env.COLLECTION_LEAD_MINUTES, DEFAULT_COLLECTION_WINDOW.leadMinutes, 240),
    cadenceSeconds: number(env.COLLECTION_CADENCE_SECONDS, DEFAULT_COLLECTION_WINDOW.cadenceSeconds, 21_600),
  };
}

/** The scheduler's plan. The gate is asked for every job each second and for every quote served, while a
 * day's window only changes when the calendar arrives, so each day is remembered for a minute. */
export function collectionPlan(schedule: Schedule, options: CollectionWindowOptions = DEFAULT_COLLECTION_WINDOW, now: () => number = Date.now): CollectionPlan {
  const days = new Map<string, { window: CollectionWindow | null; until: number }>();
  const windowOf: WindowOf = date => {
    const current = now(), known = days.get(date);
    if (known && known.until > current) return known.window;
    if (days.size >= 32) days.clear();
    const window = collectionWindow(date, schedule, options);
    days.set(date, { window, until: current + 60_000 });
    return window;
  };
  return {
    minCadenceSeconds: options.cadenceSeconds,
    resumeAt: atMs => options.sessionOnly ? resumeAt(atMs, windowAt(atMs, windowOf)) : atMs,
  };
}
