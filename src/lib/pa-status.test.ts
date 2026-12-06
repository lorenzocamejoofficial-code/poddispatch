import { describe, it, expect } from "vitest";
import { allowedNextStatuses, validateTransition, reauthReminder } from "./pa-status";

describe("prior-auth lifecycle", () => {
  it("only moves forward", () => {
    expect(allowedNextStatuses("draft")).toEqual(["submitted", "withdrawn"]);
    expect(allowedNextStatuses("non_affirmed")).toEqual([]);
  });
  it("requires UTN and window to affirm", () => {
    expect(validateTransition("affirmed", { utn: "", windowStart: "2026-01-01", windowEnd: "2026-03-01" })).toMatch(/UTN/);
    expect(validateTransition("affirmed", { utn: "X1", windowStart: "2026-03-01", windowEnd: "2026-01-01" })).toMatch(/before/);
    expect(validateTransition("affirmed", { utn: "X1", windowStart: "2026-01-01", windowEnd: "2026-03-01" })).toBeNull();
  });
  it("reminds near expiry or low remaining trips", () => {
    expect(reauthReminder("2026-12-10", "2026-12-06", 20).level).toBe("urgent");
    expect(reauthReminder("2026-12-01", "2026-12-06", 20).level).toBe("expired");
    expect(reauthReminder("2027-02-01", "2026-12-06", 3).level).toBe("soon");
    expect(reauthReminder("2027-02-01", "2026-12-06", 30).level).toBe("none");
  });
});
