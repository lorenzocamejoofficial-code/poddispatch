import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

// Tables whose creator-only columns are hidden from tenants by column grants.
// A tenant-side `select("*")` on them fails at runtime, and a tenant read of a
// hidden column would be an exposure if the grant were ever widened.
const HIDDEN: Record<string, string[]> = {
  support_tickets: ["creator_notes"],
  subscription_records: ["comped_by", "comped_reason"],
  subscription_status_history: ["changed_by"],
  system_announcements: ["created_by"],
  remittance_quarantine: ["importing_company_id", "reviewed_by", "resolution_notes"],
  companies: ["approved_by", "suspended_by", "deleted_by", "verified_by", "oig_exclusion_details"],
  clearinghouse_settings: ["sftp_host", "sftp_username", "outbound_folder", "inbound_folder", "last_error"],
  email_send_log: ["resend_email_id", "error_message"],
};
// Not rendered anywhere; kept for reference only.
const IGNORED = ["src/components/settings/ClearinghouseSettings.tsx", "src/integrations/"];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return files(p);
    return /\.tsx?$/.test(n) && !/\.test\.tsx?$/.test(n) ? [p] : [];
  });
}

describe("creator-only fields stay out of direct table reads", () => {
  const sources = files("src").filter((f) => !IGNORED.some((i) => f.replace(/\\/g, "/").includes(i)));

  it("no direct read of a narrowed table selects * or a hidden column", () => {
    const offenders: string[] = [];
    for (const f of sources) {
      const src = readFileSync(f, "utf8");
      for (const [table, hidden] of Object.entries(HIDDEN)) {
        const re = new RegExp(`\\.from\\("${table}"(?: as any)?\\)\\s*\\.select\\(([^)]*)\\)`, "g");
        for (const m of src.matchAll(re)) {
          const cols = m[1];
          if (/^\s*$/.test(cols) || /["'`]\s*\*\s*["'`]/.test(cols) || hidden.some((h) => new RegExp(`\\b${h}\\b`).test(cols))) {
            offenders.push(`${f}: ${table} -> ${cols.slice(0, 80)}`);
          }
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it("the tenant audit trail is never read straight from the table", () => {
    const offenders = sources.filter((f) => /\.from\("audit_logs"(?: as any)?\)\s*\.select\(/.test(readFileSync(f, "utf8")));
    expect(offenders).toEqual([]);
  });
});
