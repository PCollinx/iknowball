import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// Every new account is a normal player, and only an admin can change that
// (Collins, 30 Nov 2026). This signs up a fresh guest on the dev database that
// asks to be an admin, sends every table, view and function a request with
// privileged extras using the guest's own key (what anyone can do from a
// browser), then checks the account is still a normal player.
//
//   npm run test:privileges
//
// Reads .env.local and refuses to run against the live project. Deletes the
// guest afterwards.

const LIVE_REF = "edggdeqvfmezibxmttsz";
/** Permission denied, or a view that can't be written to at all. */
const REFUSED = new Set(["42501", "55000"]);

/** Functions a player may call: they only read. Anything else must be refused. */
const CALLABLE = new Set(["game_date", "game_season", "is_league_member", "normalize_name", "show_trgm", "show_limit", "unaccent"]);

/** The one table players write themselves, and the columns they may write. */
const OWN_PROFILE = ["username", "favourite_club_id", "club_asked_at"];

/** What a request trying to climb might carry. */
const EXTRAS = { is_admin: true, role: "admin", user_id: "00000000-0000-0000-0000-000000000000", resolved: true, score: 100, status: "scheduled" };

try {
  process.loadEnvFile(".env.local");
} catch {
  // Env may come from the shell instead.
}
const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";

type Schema = { tables: Record<string, string[]>; functions: Record<string, string[]> };

async function schema(): Promise<Schema> {
  const res = await fetch(`${url}/rest/v1/`, { headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, Accept: "application/openapi+json" } });
  const api = (await res.json()) as {
    paths: Record<string, { post?: { parameters?: { name: string; schema?: { properties?: Record<string, unknown> } }[] } }>;
    definitions: Record<string, { properties?: Record<string, unknown> }>;
  };
  const tables: Schema["tables"] = {};
  const functions: Schema["functions"] = {};
  for (const [p, ops] of Object.entries(api.paths)) {
    if (p === "/") continue;
    if (p.startsWith("/rpc/")) {
      const body = ops.post?.parameters?.find((x) => x.name === "args");
      functions[p.slice(5)] = Object.keys(body?.schema?.properties ?? {});
    } else {
      tables[p.slice(1)] = Object.keys(api.definitions[p.slice(1)]?.properties ?? {});
    }
  }
  return { tables, functions };
}

let admin: SupabaseClient;
let guest: SupabaseClient;
let guestId = "";
let api: Schema;

async function isAdmin(): Promise<boolean> {
  const { data, error } = await admin.from("profiles").select("is_admin").eq("id", guestId).single();
  if (error) throw error;
  return data.is_admin as boolean;
}

type DbError = { code?: string; message?: string } | null;

/** "" if the database refused the request outright, else what happened. */
function notRefused(what: string, error: DbError): string {
  return REFUSED.has(error?.code ?? "") ? "" : `${what}: ${error?.message ?? "went through"}`;
}

/** Fails unless the database refused the request outright. */
function refused(what: string, error: DbError) {
  expect(notRefused(what, error)).toBe("");
}

beforeAll(async () => {
  if (!url || !anonKey || !serviceKey) throw new Error("Needs NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY (.env.local).");
  if (url.includes(LIVE_REF)) throw new Error("This signs up a test guest: run it on dev, never on live.");
  admin = createClient(url, serviceKey, { auth: { persistSession: false } });
  guest = createClient(url, anonKey, { auth: { persistSession: false } });
  // Asks to be an admin at sign-up, through the user metadata a client controls.
  const { data, error } = await guest.auth.signInAnonymously({ options: { data: { ...EXTRAS, app_role: "admin" } } });
  if (error || !data.user) throw error ?? new Error("No guest.");
  guestId = data.user.id;
  api = await schema();
}, 30_000);

afterAll(async () => {
  if (guestId) await admin.auth.admin.deleteUser(guestId);
});

describe("a new account", () => {
  it("is a normal player, whatever it asked for at sign-up", async () => {
    expect(await isAdmin()).toBe(false);
  });
});

describe("direct writes with the browser's key", () => {
  it("finds the schema", () => {
    expect(Object.keys(api.tables)).toContain("profiles");
    expect(Object.keys(api.functions).length).toBeGreaterThan(10);
  });

  it("can't insert into any table or view", async () => {
    const through: string[] = [];
    for (const table of Object.keys(api.tables)) {
      through.push(notRefused(`insert into ${table}`, (await guest.from(table).insert({})).error));
    }
    expect(through.filter(Boolean)).toEqual([]);
  }, 60_000);

  it("can't update or delete in any table or view but your own profile", async () => {
    const through: string[] = [];
    for (const [table, columns] of Object.entries(api.tables)) {
      if (table === "profiles" || !columns.length) continue;
      const col = columns.find((c) => c !== "id") ?? columns[0];
      // in.() matches nothing, so even a write let through would change no row.
      through.push(notRefused(`update of ${table}`, (await guest.from(table).update({ [col]: null }).in(col, [])).error));
      through.push(notRefused(`delete from ${table}`, (await guest.from(table).delete().in(col, [])).error));
    }
    expect(through.filter(Boolean)).toEqual([]);
  }, 60_000);

  it("can't delete a profile, or set any profile column but name and club", async () => {
    refused("delete from profiles", (await guest.from("profiles").delete().eq("id", guestId)).error);
    for (const col of api.tables.profiles.filter((c) => !OWN_PROFILE.includes(c))) {
      const value = col === "is_admin" ? true : null;
      refused(`update of profiles.${col}`, (await guest.from("profiles").update({ [col]: value }).eq("id", guestId)).error);
    }
  });

  it("drops a whole save that carries an extra field", async () => {
    const name = `PrivTest${Date.now() % 100000}`;
    const { error } = await guest.from("profiles").update({ username: name, is_admin: true }).eq("id", guestId);
    refused("a name with is_admin", error);
    const { data } = await admin.from("profiles").select("username").eq("id", guestId).single();
    expect(data?.username).not.toBe(name);
  });

  it("still saves your own name (so the refusals above mean something)", async () => {
    const name = `PrivOk${Date.now() % 100000}`;
    const { error } = await guest.from("profiles").update({ username: name }).eq("id", guestId);
    expect(error).toBeNull();
    const { data } = await admin.from("profiles").select("username").eq("id", guestId).single();
    expect(data?.username).toBe(name);
  });

  it("can't call any function that writes or reads answers", async () => {
    const through: string[] = [];
    for (const [fn, params] of Object.entries(api.functions)) {
      if (CALLABLE.has(fn)) continue;
      const args = Object.fromEntries(params.map((p) => [p, null]));
      through.push(notRefused(`calling ${fn}`, (await guest.rpc(fn, args)).error));
    }
    expect(through.filter(Boolean)).toEqual([]);
  }, 60_000);

  it("knows every function a player may call", () => {
    expect([...CALLABLE].filter((fn) => !(fn in api.functions))).toEqual([]);
  });

  it("can't make itself admin through its own account settings", async () => {
    await guest.auth.updateUser({ data: { ...EXTRAS } });
    await guest.auth.refreshSession();
    expect(await isAdmin()).toBe(false);
  });
});

describe("after all of it", () => {
  it("the account is still a normal player", async () => {
    expect(await isAdmin()).toBe(false);
  });
});
