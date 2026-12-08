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
export async function archive(space, info) {
  const folder = info?.top || space.folder;
  record(entryOf(space.id, {
    name: space.name, folder, branch: info?.branch ?? null, repoMain: info?.repoMain ?? null,
    linked: Boolean(info?.linked), dirty: info?.dirty ?? 0, color: shared("space.colors")?.[space.id],
  }, Date.now()));
  run("space.close", { id: space.id, confirmed: true });
  if (isFrontWorktree(info)) await stopContainer(folder);
}

// A plain shell there again; the entry leaves the list.
export function restore(entry) {
  run("space.new", { folder: entry.folder });
  setShared(KEY, archived().filter((e) => e.folder !== entry.folder));
}

// Deletes archived worktree folders under ~/.herdr/worktrees (branches stay) and drops
// every other entry from the list. Failed removals stay listed, and so do folders a
// live space is in or under (`liveFolders()`: asked again before each removal).
export async function clean(liveFolders = () => []) {
  const { deletable, listOnly } = cleanSummary(archived(), herdrWorktrees());
  const gone = new Set(listOnly.map((e) => e.folder));
  let removed = 0, failed = 0, busy = 0;
  for (const e of deletable) {
    if (inUse(e.folder, liveFolders())) { busy++; continue; }
    let ok = false;
    try {
      const r = await exec("git", ["worktree", "remove", "--force", e.folder], { cwd: e.repoMain || e.folder, timeout: 60000 });
      // Already gone from disk counts as removed.
      ok = r.code === 0 || (await exec("test", ["-d", e.folder])).code !== 0;
    } catch {}
    if (ok) { removed++; gone.add(e.folder); } else failed++;
  }
  // Re-read: a space may have been archived meanwhile.
  setShared(KEY, archived().filter((e) => !gone.has(e.folder)));
  return { removed, failed, busy };
}
