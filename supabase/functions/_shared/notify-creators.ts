// Platform-level notices (Office Ally connection, shared inbox) go to system
// creators only — never to a tenant's owner. Messages must not contain
// patient data.
// deno-lint-ignore no-explicit-any
export async function notifyCreators(admin: any, message: string): Promise<void> {
  try {
    const { data: creators, error } = await admin.from("system_creators").select("user_id");
    if (error) throw error;
    const rows = (creators ?? []).map((c: { user_id: string }) => ({
      user_id: c.user_id,
      message: message.slice(0, 600),
      notification_type: "clearinghouse_error",
    }));
    if (rows.length === 0) return;
    const { error: insErr } = await admin.from("notifications").insert(rows);
    if (insErr) throw insErr;
  } catch (err) {
    console.error("notifyCreators failed:", (err as Error).message);
  }
}
