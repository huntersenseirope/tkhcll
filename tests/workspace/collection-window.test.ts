// free signals: https://194-242-56-10.sslip.io/m/gh
import { describe, expect, it } from "vitest";
import type { MarketDaySchedule } from "@invest/domain";
import { collectionPlan, collectionResumeAt, collectionWindow, collectionWindowAt, collectionWindowOptions, DEFAULT_COLLECTION_WINDOW } from "../../apps/server/src/collection-window.js";

const day = (date: string, end = "16:00", status: "open" | "closed" = "open"): MarketDaySchedule => ({ date, status, ...(status === "open" ? { open: { start: "09:30", end } } : {}) });
const calendar = new Map([["2026-09-28", day("2026-09-28")], ["2026-11-26", day("2026-11-26", "16:00", "closed")], ["2026-11-27", day("2026-11-27", "13:00")]]);
const lookup = (date: string) => calendar.get(date);
const at = (iso: string) => Date.parse(iso);

describe("session collection window", () => {
  it("opens 30 minutes before the open and closes after the first slot following the close", () => {
    // 09:30–16:00 EDT is 13:30–20:00 UTC; the closing slot is 16:10 plus the dispatcher's grace.
    expect(collectionWindow("2026-09-28", lookup)).toEqual({ date: "2026-09-28", basis: "calendar", startAt: "2026-09-28T13:00:00.000Z", endAt: "2026-09-28T20:11:00.000Z" });
    // Early close at 13:00 EST (18:00 UTC) and a holiday from the calendar.
    expect(collectionWindow("2026-11-27", lookup)).toMatchObject({ startAt: "2026-11-27T14:00:00.000Z", endAt: "2026-11-27T18:11:00.000Z" });
    expect(collectionWindow("2026-11-26", lookup)).toBeNull();
    // Without calendar data weekdays use the regular hours and weekends stay closed.
    expect(collectionWindow("2026-09-29", lookup)).toMatchObject({ basis: "weekday-default", startAt: "2026-09-29T13:00:00.000Z", endAt: "2026-09-29T20:11:00.000Z" });
    expect(collectionWindow("2026-09-27", lookup)).toBeNull();
    expect(collectionWindow("2026-09-28", lookup, { sessionOnly: true, leadMinutes: 60, cadenceSeconds: 1800 })).toMatchObject({ startAt: "2026-09-28T12:30:00.000Z", endAt: "2026-09-28T20:31:00.000Z" });
  });

  it("resumes at the next window when the market is closed", () => {
    // Sunday evening New York → Monday 09:00 ET.
    expect(collectionWindowAt(at("2026-09-28T03:45:00Z"), lookup)).toMatchObject({ date: "2026-09-28" });
    expect(collectionResumeAt(at("2026-09-28T03:45:00Z"), lookup)).toBe(at("2026-09-28T13:00:00Z"));
    // Inside the window, including the pre-open lead and the closing slot.
    for (const inside of ["2026-09-28T13:00:00Z", "2026-09-28T16:00:00Z", "2026-09-28T20:10:01Z"]) expect(collectionResumeAt(at(inside), lookup)).toBe(at(inside));
    expect(collectionResumeAt(at("2026-09-28T12:59:59Z"), lookup)).toBe(at("2026-09-28T13:00:00Z"));
    // After the closing slot → next trading day; Friday evening → Monday; a holiday is skipped.
    expect(collectionResumeAt(at("2026-09-28T20:11:00Z"), lookup)).toBe(at("2026-09-29T13:00:00Z"));
    expect(collectionResumeAt(at("2026-10-02T21:00:00Z"), lookup)).toBe(at("2026-10-05T13:00:00Z"));
    expect(collectionResumeAt(at("2026-11-25T22:00:00Z"), lookup)).toBe(at("2026-11-27T14:00:00Z"));
    // Disabled gate, and a calendar that reports no trading day at all, never block collection.
    expect(collectionResumeAt(at("2026-09-27T12:00:00Z"), lookup, { ...DEFAULT_COLLECTION_WINDOW, sessionOnly: false })).toBe(at("2026-09-27T12:00:00Z"));
    expect(collectionResumeAt(at("2026-09-28T03:45:00Z"), date => day(date, "16:00", "closed"))).toBe(at("2026-09-28T03:45:00Z"));
  });

  it("reads the plan from the environment with safe defaults", () => {
    expect(collectionWindowOptions({})).toEqual({ sessionOnly: true, leadMinutes: 30, cadenceSeconds: 600 });
    expect(collectionWindowOptions({ COLLECTION_SESSION_ONLY: "0", COLLECTION_LEAD_MINUTES: "45", COLLECTION_CADENCE_SECONDS: "300" })).toEqual({ sessionOnly: false, leadMinutes: 45, cadenceSeconds: 300 });
    expect(collectionWindowOptions({ COLLECTION_SESSION_ONLY: " ", COLLECTION_LEAD_MINUTES: "-5", COLLECTION_CADENCE_SECONDS: "fast" })).toEqual({ sessionOnly: true, leadMinutes: 30, cadenceSeconds: 600 });
    expect(collectionWindowOptions({ COLLECTION_LEAD_MINUTES: "9999", COLLECTION_CADENCE_SECONDS: "0" })).toEqual({ sessionOnly: true, leadMinutes: 240, cadenceSeconds: 0 });
  });

  it("gives the scheduler a plan that picks up the calendar once it arrives", () => {
    let now = at("2026-11-26T15:00:00Z"), known = false;
    const plan = collectionPlan(date => known ? lookup(date) : undefined, DEFAULT_COLLECTION_WINDOW, () => now);
    expect(plan.minCadenceSeconds).toBe(600);
    // Thanksgiving looks like a regular weekday until the calendar is loaded.
    expect(plan.resumeAt(now)).toBe(now);
    known = true; now += 30_000;
    expect(plan.resumeAt(now)).toBe(now);
    now += 31_000;
    expect(plan.resumeAt(now)).toBe(at("2026-11-27T14:00:00Z"));
    // Planned instants far from the present are answered as well (staleness of a stored quote).
    expect(plan.resumeAt(at("2026-11-27T18:20:00Z"))).toBe(at("2026-11-30T14:00:00Z"));
  });
});
