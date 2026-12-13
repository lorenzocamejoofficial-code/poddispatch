import { assertEquals } from "jsr:@std/assert@1";
import { getCallerUserId } from "./auth-user.ts";

const client = (result: { data: any; error: any } | Error) => ({
  auth: {
    getUser: (_jwt?: string) => result instanceof Error ? Promise.reject(result) : Promise.resolve(result),
  },
});

Deno.test("returns the user id for a valid token", async () => {
  assertEquals(await getCallerUserId(client({ data: { user: { id: "u-1" } }, error: null }), "Bearer abc"), "u-1");
});

Deno.test("passes the bare token to getUser", async () => {
  let seen = "";
  const c = { auth: { getUser: (jwt?: string) => { seen = jwt ?? ""; return Promise.resolve({ data: { user: { id: "u-1" } }, error: null }); } } };
  await getCallerUserId(c, "Bearer abc.def");
  assertEquals(seen, "abc.def");
});

Deno.test("returns null for a missing header, a rejected token or a thrown error", async () => {
  assertEquals(await getCallerUserId(client({ data: { user: { id: "u-1" } }, error: null }), null), null);
  assertEquals(await getCallerUserId(client({ data: { user: null }, error: { message: "bad jwt" } }), "Bearer abc"), null);
  assertEquals(await getCallerUserId(client(new Error("network")), "Bearer abc"), null);
});
