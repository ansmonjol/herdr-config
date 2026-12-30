// Settle (archive), restore and clean for the Spaces list. The archived list lives in
// shared("lago.archived") so other mods can read it. Folders are only deleted by clean().

import { exec, run, shared, setShared, notify, home } from "herdr";
import { FRONT_MAIN, cleanSummary, entryOf, addEntry, inUse } from "./lago.js";

const KEY = "lago.archived";
export const archived = () => {
  const list = shared(KEY);
  return Array.isArray(list) ? list : [];
};
export const herdrWorktrees = () => `${home()}/.herdr/worktrees`;

// A front worktree (not the main checkout): its container is stopped when it goes.
export const isFrontWorktree = (info) => Boolean(info?.linked && info.common === `${FRONT_MAIN}/.git`);

// `pnpm run t3:down` there; a failure only warns.
export async function stopContainer(folder) {
  try {
    const r = await exec("pnpm", ["run", "t3:down"], { cwd: folder, timeout: 120000 });
    if (r.code === 0) return;
    throw new Error((r.stderr || r.stdout || `exit ${r.code}`).trim().split("\n").slice(-3).join("\n"));
  } catch (e) {
    try { notify({ title: "t3:down failed", body: `${folder}\n${String(e?.message ?? e)}`.slice(0, 400), level: "warning" }); } catch {}
  }
}

// Remember it in the archived list (one entry per folder).
export function record(entry) {
  setShared(KEY, addEntry(archived(), entry));
}

// Settle: record, close the space (its terminals end), then stop a front worktree's
// container. The space goes at once; t3:down (up to 2 min) runs after, as it does when a
// worktree space is closed another way, so both paths behave the same.
export async function archive(space, info, otherFolders = []) {
  const folder = info?.top || space.folder;
  record(entryOf(space.id, {
    name: space.name, folder, branch: info?.branch ?? null, repoMain: info?.repoMain ?? null,
    linked: Boolean(info?.linked), dirty: info?.dirty ?? 0, color: shared("space.colors")?.[space.id],
  }, Date.now()));
  run("space.close", { id: space.id, confirmed: true });
  // Another live local space on the same folder still needs its container.
  if (isFrontWorktree(info) && !inUse(folder, otherFolders)) await stopContainer(folder);
}

// A plain shell there again; the entry leaves the list.
export function restore(entry) {
  run("space.new", { folder: entry.folder });
  setShared(KEY, archived().filter((e) => e.folder !== entry.folder));
}

// Deletes archived worktree folders under ~/.herdr/worktrees (branches stay) and drops
// every other entry from the list. Never forces: git refuses a tree with modified or
// untracked files (those stay listed, counted as `kept`), and a detached HEAD is kept
// too (its commits would become unreachable). Folders a live space is in or under stay
// listed (`liveFolders()`: asked again before each removal).
export async function clean(liveFolders = () => []) {
  const { deletable, listOnly } = cleanSummary(archived(), herdrWorktrees());
  const gone = new Set(listOnly.map((e) => e.folder));
  let removed = 0, failed = 0, busy = 0, kept = 0;
  for (const e of deletable) {
    if (inUse(e.folder, liveFolders())) { busy++; continue; }
    let ok = false, refused = false;
    try {
      // Already gone from disk counts as removed.
      if ((await exec("test", ["-d", e.folder])).code !== 0) ok = true;
      else if ((await exec("git", ["-C", e.folder, "symbolic-ref", "-q", "HEAD"], { timeout: 30000 })).code !== 0) refused = true;
      else {
        const r = await exec("git", ["worktree", "remove", e.folder], { cwd: e.repoMain || e.folder, timeout: 60000 });
        ok = r.code === 0 || (await exec("test", ["-d", e.folder])).code !== 0;
        // No --force: git refuses modified or untracked files and says so.
        if (!ok && /modified|untracked|changes/i.test(`${r.stderr}${r.stdout}`)) refused = true;
      }
    } catch {}
    if (ok) { removed++; gone.add(e.folder); } else if (refused) kept++; else failed++;
  }
  // Re-read: a space may have been archived meanwhile.
  setShared(KEY, archived().filter((e) => !gone.has(e.folder)));
  // Forget the PR links of folders that are gone.
  try {
    const links = shared("lago.prLinks");
    if (links && typeof links === "object") {
      const next = Object.fromEntries(Object.entries(links).filter(([k]) => !gone.has(k)));
      if (Object.keys(next).length !== Object.keys(links).length) setShared("lago.prLinks", next);
    }
    // And which space they were made from.
    const parents = shared("lago.parents");
    if (parents && [...gone].some((f) => f in parents))
      setShared("lago.parents", Object.fromEntries(Object.entries(parents).filter(([k]) => !gone.has(k))));
  } catch {}
  return { removed, failed, busy, kept };
}
