// Worktree and review flows for lago-bar. Needs a live Herdr (herdr-app do, hc, git, gh).
import { exec, hc, run, home, spaces, panes, shared, setShared, notify } from "herdr";
import { autoName, worktreePath, prRef, parseWorktrees, findCheckout, FRONT_MAIN, LINKED_REPOS, mergePrs, parseRemoteHeads } from "./lib.js";

export const LOCAL_REPOS = {
  "getlago/lago-front": FRONT_MAIN,
  "getlago/lago-api": "/Users/alexandremonjol/Developer/work/lago/api",
};

const base = (path) => path.replace(/\/+$/, "").split("/").pop();
// A repo's name from its git folder: the folder holding .git, or a bare repo's own name.
const repoName = (common) => {
  if (common.endsWith("/.git")) return base(common.slice(0, -5));
  const own = base(common);
  return own === ".bare" ? base(common.slice(0, -own.length - 1)) : own.replace(/\.git$/, "");
};

async function git(cwd, args, timeout) {
  const r = await exec("git", args, { cwd, ...(timeout === undefined ? {} : { timeout }) });
  return { ok: r.code === 0, out: (r.stdout ?? "").trim(), err: (r.stderr || r.stdout || "").trim() };
}

async function gitOrThrow(cwd, args, timeout) {
  const r = await git(cwd, args, timeout);
  if (!r.ok) throw new Error(r.err || `git ${args[0]} failed`);
  return r.out;
}

// Runs a herdr-app command; its stdout is JSON ({error} and exit 1 on failure).
async function doCmd(name, args) {
  const r = await exec("herdr-app", ["do", name, ...args]);
  let parsed = null;
  try { parsed = JSON.parse(r.stdout); } catch {}
  if (r.code !== 0 || parsed?.error) throw new Error(parsed?.error || r.stderr?.trim() || `${name} failed`);
  return parsed ?? {};
}

const workArgs = (work) => [
  ...(work?.argv ? ["--argv", JSON.stringify(work.argv)] : []),
  ...(work?.task ? ["--task", work.task] : []),
];

// The main checkout, never a git dir. A submodule's common dir is <super>/.git/modules/<name>:
// asking git for the top level from there follows its core.worktree to the real checkout.
// Running worktree commands (or taking `git worktree list`'s first path) from the git dir is
// what checked lago-api out *inside* .git/modules/api on 2026-12-09.
export async function repoOf(folder) {
  const r = await git(folder, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
  if (!r.ok || !r.out) return null;
  const common = r.out;
  const top = await git(common, ["rev-parse", "--path-format=absolute", "--show-toplevel"]);
  const main = top.ok && top.out ? top.out : common.endsWith("/.git") ? common.slice(0, -5) : common;
  return { main, name: repoName(common), common };
}

// `git worktree list`, with the main entry at the real checkout (a submodule lists its git dir).
export async function worktreesOf(repo) {
  return parseWorktrees(await gitOrThrow(repo.main, ["worktree", "list", "--porcelain"]))
    .map((w) => (w.main ? { ...w, path: repo.main } : w));
}

// Local branches, most recently committed first.
export async function localBranches(repo) {
  const out = await gitOrThrow(repo.main, ["for-each-ref", "--sort=-committerdate", "--format=%(refname:lstrip=2)", "refs/heads"]);
  return out.split("\n").filter(Boolean);
}

// Every branch on origin right now, fetched or not. Unreachable: the last-known ones, `stale`.
export async function remoteBranches(repo) {
  const live = await git(repo.main, ["ls-remote", "--heads", "origin"], 15000).catch(() => null);
  if (live?.ok) return { names: parseRemoteHeads(live.out), stale: false };
  const known = await gitOrThrow(repo.main, ["for-each-ref", "--format=%(refname:lstrip=3)", "refs/remotes/origin"]);
  return { names: known.split("\n").filter((b) => b && b !== "HEAD"), stale: true };
}

// A new worktree must resolve to itself. If git says its top level is elsewhere (a shared
// relative core.worktree, see repoOf), any checkout or pull there writes into that place.
async function assertOwnTop(path) {
  const top = await git(path, ["rev-parse", "--path-format=absolute", "--show-toplevel"]);
  if (top.ok && top.out === path) return;
  throw new Error(`Worktree ${path} resolves to ${top.out || "nothing"}: core.worktree is shared. Not pulling or installing there. Fix: move core.worktree into the main checkout's config.worktree.`);
}

// Not cached here: module scope is shared across copies and reloads. Callers cache.
export async function isFront(folder) {
  const r = await git(folder, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
  return r.ok && r.out === `${FRONT_MAIN}/.git`;
}

// Shared "pending" pill state. Set synchronously (before any await) so every mod shows it at once.
// Cleared only if it is still ours (compare `at`), so overlapping flows do not wipe each other.
export function startPending(label) {
  let mine = { label, at: Date.now() };
  setShared("lago.pending", mine);
  return {
    update(next, extra = {}) {
      if (shared("lago.pending")?.at !== mine.at) return;
      mine = { ...extra, label: next, at: mine.at };
      setShared("lago.pending", mine);
    },
    done() {
      if (shared("lago.pending")?.at === mine.at) setShared("lago.pending", null);
    },
  };
}

export async function createWorktree(repo, branch, { track = false } = {}) {
  const path = worktreePath(home(), repo.name, branch);
  if (track) {
    const fetched = await git(repo.main, ["fetch", "--no-tags", "origin", branch], 10000).catch((e) => ({ ok: false, out: "", err: String(e?.message ?? e) }));
    const local = await git(repo.main, ["rev-parse", "--verify", "--quiet", `refs/heads/${branch}`]);
    if (local.ok) await gitOrThrow(repo.main, ["worktree", "add", path, branch], 180000);
    else {
      if (!fetched.ok) {
        const known = await git(repo.main, ["rev-parse", "--verify", "--quiet", `refs/remotes/origin/${branch}`]);
        if (!known.ok) throw new Error(fetched.err || `Could not fetch origin/${branch}`);
      }
      await gitOrThrow(repo.main, ["worktree", "add", "--track", "-b", branch, path, `origin/${branch}`], 180000);
    }
  } else {
    // No fetch here: it costs seconds of network before the space can appear. Branch from the
    // last-known origin/main; the caller catches up once the space is open (see CATCH_UP).
    const remote = await git(repo.main, ["rev-parse", "--verify", "--quiet", "origin/main"]);
    await gitOrThrow(repo.main, ["worktree", "add", "-b", branch, path, remote.ok ? "origin/main" : "main"], 180000);
  }
  await assertOwnTop(path);
  return path;
}

// Brings a fresh worktree (branched from a possibly stale origin/main) up to date.
// ff-only: never merges, and does nothing once the branch has its own commits.
const CATCH_UP = ["pull", "--ff-only", "--no-tags", "-q", "origin", "main"];

// A space's place: its first terminal's live folder, else where it was made.
function place(s, all) {
  const tabs = new Set((s.tabs ?? []).map((c) => c.id));
  return all.find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s.folder || null;
}

export async function openSpace(path, { fresh = false, work = {}, catchUp = false } = {}) {
  const paneList = panes();
  const existing = spaces().find((s) => {
    const at = place(s, paneList)?.replace(/\/+$/, "");
    return at && (at === path || at.startsWith(`${path}/`));
  });
  if (existing) {
    await doCmd("space.select", ["--id", existing.id]);
    if (work?.argv) await doCmd("tab.new", ["--space", existing.id, "--folder", path, ...workArgs(work)]);
    return;
  }
  if (fresh && (await isFront(path))) {
    const made = await doCmd("space.new", ["--folder", path]);
    await doCmd("tab.rename", ["--id", made.tab, "--name", "install"]);
    // hc send pastes the text, then presses Enter itself.
    // With catchUp, pull first so pnpm installs against the final lockfile; a failed pull
    // (offline) still installs.
    const pull = catchUp ? `git ${CATCH_UP.join(" ")}; ` : "";
    const sent = await hc(["send", made.terminal, `${pull}pnpm install && exit`]);
    if (sent.code !== 0) throw new Error(sent.stderr?.trim() || "could not start pnpm install");
    await doCmd("tab.new", ["--space", made.space, "--folder", path, ...workArgs(work)]);
    return;
  }
  await doCmd("space.new", ["--folder", path, ...workArgs(work)]);
}

// The space a new worktree's card goes under in my-side: the active one, or the one the
// active worktree was itself made from. Read it before any await: the focus may move.
function originSpace() {
  const s = spaces().find((x) => x.active);
  return s ? (shared("lago.parents")?.[s.folder] ?? s.id) : null;
}
// By folder, so it is known before the space exists and survives settle and restore.
function rememberOrigin(path, id) {
  if (id) setShared("lago.parents", { ...(shared("lago.parents") ?? {}), [path]: id });
}

export async function newWorktree(folder) {
  const parent = originSpace();
  const name = autoName();
  const p = startPending(`Creating ${name}`);
  try {
    const repo = folder ? await repoOf(folder) : null;
    if (!repo) {
      run("space.new");
      return;
    }
    // my-side draws a placeholder card for `ghost` under the repo until the space is listed.
    const dest = worktreePath(home(), repo.name, name);
    p.update(`Creating ${name}`, { ghost: { key: dest, branch: name, repoMain: repo.main, parent, path: dest } });
    rememberOrigin(dest, parent);
    notify({ title: `Creating ${name}...`, level: "info", timeout: 4000 });
    const path = await createWorktree(repo, name);
    const front = await isFront(path);
    await openSpace(path, { fresh: true, work: {}, catchUp: true });
    p.done();
    // Front pulls in its install tab; other repos catch up here, after the space is shown.
    if (!front) await git(path, CATCH_UP, 30000).catch(() => null);
  } finally {
    p.done();
  }
}

// A new space on the repo's main checkout, whichever of its worktrees is active. Plain space.new
// starts in the focused terminal's folder, so from a worktree it made another space there.
// Always a new space (openSpace would select an existing one).
export async function newMainSpace(folder) {
  const repo = folder ? await repoOf(folder) : null;
  if (repo) run("space.new", { folder: repo.main, machine: "" });
  else run("space.new");
}

export async function openPr(url, work = {}) {
  const ref = prRef(url);
  if (!ref) throw new Error("Not a GitHub pull request URL");
  const parent = originSpace();
  const p = startPending(`Opening PR #${ref.number}`);
  try {
    const local = LOCAL_REPOS[`${ref.owner}/${ref.repo}`];
    if (!local) throw new Error(`No local checkout for ${ref.owner}/${ref.repo}`);
    // my-side's placeholder card (see newWorktree): "PR #n" until gh tells the branch and folder.
    const ghost = { key: ref.url, branch: `PR #${ref.number}`, repoMain: local, parent, status: "Opening PR…" };
    p.update(`Opening PR #${ref.number}`, { ghost });
    const gh = await exec("gh", ["pr", "view", ref.url, "--json", "headRefName,isCrossRepository,number,title"], { cwd: local });
    if (gh.code !== 0) throw new Error(gh.stderr?.trim() || "gh pr view failed");
    let info;
    try { info = JSON.parse(gh.stdout); } catch { throw new Error("Could not read pull request info"); }
    if (info.isCrossRepository) throw new Error("PR from a fork: not supported");
    const repo = await repoOf(local);
    if (!repo) throw new Error(`Not a git repository: ${local}`);
    const list = await worktreesOf(repo);
    const found = findCheckout(list, info.headRefName);
    const label = found ? `Opening PR #${ref.number}` : `Checking out ${info.headRefName}`;
    p.update(label, { ghost: { ...ghost, branch: info.headRefName, repoMain: repo.main,
      path: found ? found.path : worktreePath(home(), repo.name, info.headRefName),
      status: found ? "Opening…" : "Checking out…" } });
    if (!found) rememberOrigin(worktreePath(home(), repo.name, info.headRefName), parent);
    const path = found ? found.path : await createWorktree(repo, info.headRefName, { track: true });
    await openSpace(path, { fresh: !found, work });
    const prev = shared("lago.prLinks") ?? {};
    setShared("lago.prLinks", { ...prev, [path]: [...new Set([...(prev[path] ?? []), ref.url])] });
  } finally {
    p.done();
  }
}

// A worktree and space on a branch that already exists, locally or on origin.
export async function openBranch(folder, branch) {
  const parent = originSpace();
  const p = startPending(`Checking out ${branch}`);
  try {
    const repo = await repoOf(folder);
    if (!repo) throw new Error(`Not a git repository: ${folder}`);
    const found = findCheckout(await worktreesOf(repo), branch);
    if (found) return await openSpace(found.path);
    const dest = worktreePath(home(), repo.name, branch);
    p.update(`Checking out ${branch}`, { ghost: { key: dest, branch, repoMain: repo.main, parent, path: dest, status: "Checking out…" } });
    rememberOrigin(dest, parent);
    await openSpace(await createWorktree(repo, branch, { track: true }), { fresh: true });
  } finally {
    p.done();
  }
}

// PRs for the folder's branch (per linked repo) plus recorded links. One repo failing is ignored.
export async function prsFor(folder, branch) {
  const lists = branch && branch !== "main" && branch !== "master"
    ? await Promise.all(LINKED_REPOS.map(async (repo) => {
      try {
        const r = await exec("gh", ["pr", "list", "--repo", repo, "--head", branch, "--state", "all", "--limit", "5", "--json", "number,title,url,state,isDraft"], { cwd: folder, timeout: 30000 });
        if (r.code !== 0) return [];
        return JSON.parse(r.stdout).map((p) => ({ ...p, repo }));
      } catch { return []; }
    }))
    : [];
  const links = Object.entries(shared("lago.prLinks") ?? {})
    .filter(([key]) => key === folder || folder.startsWith(`${key}/`))
    .flatMap(([, urls]) => urls);
  return mergePrs(lists, links);
}

export const openUrl = (url) => exec("open", [url]);

export async function openVsCode(folder) {
  try {
    const r = await exec("code", [folder]);
    if (r.code === 0) return;
  } catch {}
  const r = await exec("open", ["-a", "Visual Studio Code", folder]);
  if (r.code !== 0) throw new Error(r.stderr?.trim() || "could not open VS Code");
}
