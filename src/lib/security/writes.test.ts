import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Requests never go straight into the database (Collins, 30 Nov 2026). Every
// insert, update and upsert names its columns in an object literal, so a
// request carrying extra fields (is_admin, someone else's user_id, a score)
// has nowhere to land. Spreading an object into a write, or passing one
// through whole, needs a reviewed entry below saying where its keys come from.

/** "file:what" → why it's safe. Keys must be built in our code, never taken from a request. */
const REVIEWED: Record<string, string> = {
  "src/lib/push/actions.ts:row": "built field by field from the zod-parsed subscription",
  "src/app/maker/posts/actions.ts:...change": "built inside the file from status or words only; admins only",
  // Scheduled jobs: rows built from Highlightly and Wikidata answers, column by column, never from a player's request.
  "src/lib/matchdata/sync.ts:unique": "job rows built column by column",
  "src/lib/matchdata/sync.ts:rows": "job rows built column by column",
  "src/lib/drafts/importer.ts:batch": "job rows built column by column",
  "src/lib/fixtures/sync.ts:weeks": "job rows built column by column",
};

const ROOT = path.resolve(__dirname, "../../..");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return files(full);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [full] : [];
  });
}

/** The text of the first argument of the call whose "(" is at `open`. */
function firstArg(src: string, open: number): string {
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    const c = src[i];
    if ("([{".includes(c)) depth++;
    else if (")]}".includes(c)) depth--;
    if ((depth === 1 && c === ",") || depth === 0) return src.slice(open + 1, i).trim();
  }
  return src.slice(open + 1).trim();
}

/** What makes a write unsafe: "" if it's a literal of named columns, else the identifier or spread found. */
export function unsafePart(arg: string): string {
  const spread = arg.match(/\.\.\.\s*([\w.]*)/);
  if (spread) return `...${spread[1]}`;
  if (arg.startsWith("{")) return "";
  // rows.map((r) => ({ ... })) builds a literal per row.
  if (/^[\w.]+\.map\(\s*\([^)]*\)\s*=>\s*\(\{/.test(arg)) return "";
  return arg.match(/^[\w.]+/)?.[0] ?? arg.slice(0, 30);
}

function writes() {
  const found: { where: string; part: string }[] = [];
  for (const file of files(path.join(ROOT, "src"))) {
    const src = readFileSync(file, "utf8");
    const rel = path.relative(ROOT, file);
    for (const m of src.matchAll(/\.from\([^)]*\)[\s\S]{0,80}?\.(insert|update|upsert)\(/g)) {
      const open = m.index + m[0].length - 1;
      const line = src.slice(0, open).split("\n").length;
      found.push({ where: `${rel}:${line}`, part: unsafePart(firstArg(src, open)) });
    }
  }
  return found;
}

describe("database writes", () => {
  it("reads a write's argument", () => {
    expect(unsafePart("{ username: parsed.data }")).toBe("");
    expect(unsafePart("placed.map((id, i) => ({ answer_id: id }))")).toBe("");
    expect(unsafePart("{ ...body, user_id: me }")).toBe("...body");
    expect(unsafePart("body")).toBe("body");
    expect(unsafePart("Object.fromEntries(formData)")).toBe("Object.fromEntries");
  });

  it("finds the app's writes", () => {
    expect(writes().length).toBeGreaterThan(20);
  });

  it("names every column, or has a reviewed reason not to", () => {
    const unreviewed = writes()
      .filter((w) => w.part && !REVIEWED[`${w.where.replace(/:\d+$/, "")}:${w.part}`])
      .map((w) => `${w.where} writes ${w.part}`);
    expect(unreviewed).toEqual([]);
  });

  it("keeps no reviewed entry that no longer matches a write", () => {
    const seen = new Set(writes().map((w) => `${w.where.replace(/:\d+$/, "")}:${w.part}`));
    expect(Object.keys(REVIEWED).filter((k) => !seen.has(k))).toEqual([]);
  });
});
