import { describe, it, expect } from "vitest";
import { serviceDue } from "./fleet-maintenance";

describe("serviceDue", () => {
  const s = { interval_miles: 5000, interval_days: 90, last_done_date: "2026-10-01", last_done_odometer: 10000 };
  it("is ok, due soon, then overdue by miles", () => {
    expect(serviceDue(s, "2026-10-10", 11000).state).toBe("ok");
    expect(serviceDue(s, "2026-10-10", 14600).state).toBe("due_soon");
    expect(serviceDue(s, "2026-10-10", 15001).state).toBe("overdue");
  });
  it("is overdue by days and unknown with nothing to measure", () => {
    expect(serviceDue(s, "2027-01-01", null).state).toBe("overdue");
    expect(serviceDue({ interval_miles: 5000, interval_days: null, last_done_date: null, last_done_odometer: null }, "2026-10-10", 1).state).toBe("unknown");
  });
});
