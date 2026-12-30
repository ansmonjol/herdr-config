// Pure helpers for the Lago space cards, settle and the archived list. No imports:
// tested with `node --test` from ~/.config/herdr-app.

export const FRONT_MAIN = "/Users/alexandremonjol/Developer/work/lago/front";

// `git diff --shortstat` output: " 3 files changed, 142 insertions(+), 38 deletions(-)".
export function parseShortstat(out) {
  const text = String(out ?? "");
  const num = (re) => Number(re.exec(text)?.[1] ?? 0);
  return { files: num(/(\d+) files? changed/), ins: num(/(\d+) insertions?\(\+\)/), del: num(/(\d+) deletions?\(-\)/) };
}

// Non-empty lines (`git status --porcelain`: one per changed file).
export const countLines = (out) => String(out ?? "").split("\n").filter((l) => l.trim()).length;

// `path` strictly inside `dir`.
export function isUnder(path, dir) {
  if (!path || !dir) return false;
  const d = dir.replace(/\/+$/, "");
  return path.startsWith(`${d}/`) && path.length > d.length + 1;
}

const LABELS = { working: "working", blocked: "needs you", done: "done", idle: "idle" };
// Card status text, and the theme key that colors it.
export function statusLabel(status) {
  return LABELS[status] ? { text: LABELS[status], tone: status } : { text: "no agent", tone: "dim" };
}

// A space still works in `folder`: one of `liveFolders` is it or inside it.
export const inUse = (folder, liveFolders) => Boolean(folder) && (liveFolders ?? []).some((f) => f === folder || isUnder(f, folder));

// Where `git worktree` runs from: the folder holding .git, or a bare repo itself.
export const repoMainOf = (common) => (common.endsWith("/.git") ? common.slice(0, -5) : common);

// What Clean does: linked worktrees under Herdr's worktree folder are deleted;
// everything else (T3 Code's, Conductor's, main checkouts) is only dropped from the list.
export function cleanSummary(archived, herdrWorktreesDir) {
  const deletable = [], listOnly = [];
  for (const e of archived ?? []) (e.linked && isUnder(e.folder, herdrWorktreesDir) ? deletable : listOnly).push(e);
  return { deletable, listOnly };
}

// "now", "5m", "2h", "3d".
export function ago(ms, now) {
  const s = Math.max(0, (now - ms) / 1000);
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

// An archive record.
export const entryOf = (id, k, at) => ({ id, name: k.name, folder: k.folder, branch: k.branch, repoMain: k.repoMain, linked: k.linked, dirty: k.dirty ?? 0, color: k.color, at });

// Remembered linked worktree spaces (id -> last known card info) that are gone now,
// except those a settle is closing. Main checkouts never auto-archive.
export function vanished(prevMap, currentIds, settling, now = Date.now()) {
  const ids = currentIds instanceof Set ? currentIds : new Set(currentIds);
  const out = [];
  for (const [id, k] of prevMap) {
    if (ids.has(id) || settling?.has(id) || !k.linked || !k.folder) continue;
    out.push(entryOf(id, k, now));
  }
  return out;
}

// The archived list with `entry` last, replacing an older entry of the same folder.
export const addEntry = (list, entry) => [...(list ?? []).filter((e) => e.folder !== entry.folder), entry];

// The git info a space's card nests by: its place's finished look when there is one,
// else what the space last showed (its place just changed, is looked at again, or it
// has no live folder right now). `done`: a finished look there said "not a repo".
export function spaceGit(current, done, last) {
  if (current) return current;
  return done ? null : (last ?? null);
}

// What a space keeps of its git across reloads: enough to nest its card.
export const gitMark = (g) => (g && typeof g.repo === "string"
  ? { repo: g.repo, linked: g.linked === true, name: String(g.name ?? ""), branch: String(g.branch ?? "") } : null);

// Stored marks (space id -> mark), the malformed ones left out.
export function readMarks(text) {
  let o;
  try { o = JSON.parse(text ?? "{}"); } catch { return {}; }
  const out = {};
  if (!o || typeof o !== "object" || Array.isArray(o)) return out;
  for (const [id, g] of Object.entries(o)) {
    const m = g && typeof g.linked === "boolean" ? gitMark(g) : null;
    if (m) out[id] = m;
  }
  return out;
}

// Space cards in order, each linked worktree under a main checkout's card of its repo: the
// space it was made from (`parents`: worktree folder -> space id, written by lago-bar), else
// the repo's first. Rows are { w, g }; nested ones get `tree: true` and `parent`.
export function nestRows(list, parents) {
  const mains = new Map(); // repo -> its main checkout's space ids, in order
  for (const r of list) if (r.g && !r.g.linked) mains.set(r.g.repo, [...(mains.get(r.g.repo) ?? []), r.w.id]);
  const under = new Map(), top = [];
  for (const r of list) {
    const ids = r.g?.linked ? mains.get(r.g.repo) : null;
    if (!ids) { top.push({ ...r, tree: false }); continue; }
    const made = parents?.[r.w.folder];
    const parent = ids.includes(made) ? made : ids[0];
    under.set(parent, [...(under.get(parent) ?? []), { ...r, tree: true, parent }]);
  }
  return top.flatMap((r) => [r, ...(under.get(r.w.id) ?? [])]);
}

// Where a worktree being made in `repoMain` goes among nestRows' rows: after the last card
// under `parent` (else under the repo's first main). -1: no main checkout listed.
export function ghostIndex(rows, repoMain, parent) {
  const mains = rows.filter((r) => r.g && !r.g.linked && r.g.repoMain === repoMain && !r.w.machine);
  const main = mains.find((r) => r.w.id === parent) ?? mains[0];
  return main ? rows.findLastIndex((r) => r === main || r.parent === main.w.id) + 1 : -1;
}
