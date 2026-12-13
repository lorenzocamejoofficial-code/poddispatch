/**
 * Resolves the signed-in caller's user id from a "Bearer <jwt>" header.
 *
 * Uses auth.getUser(token), which exists on every supabase-js v2 release.
 * auth.getClaims() only exists on newer releases and threw
 * "getClaims is not a function" on the versions these functions pin.
 * Returns null (never throws) when the header or token is not valid.
 */
export async function getCallerUserId(
  client: { auth: { getUser: (jwt?: string) => Promise<{ data: any; error: any }> } },
  authHeader: string | null,
): Promise<string | null> {
  if (!authHeader || !/^Bearer\s+\S/i.test(authHeader)) return null;
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();
  try {
    const { data, error } = await client.auth.getUser(token);
    const id = data?.user?.id;
    if (error || typeof id !== "string" || !id) return null;
    return id;
  } catch {
    return null;
  }
}
