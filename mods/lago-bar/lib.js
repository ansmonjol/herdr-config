// Pure helpers for lago-bar. No imports: node tests import this file directly.
export const FRONT_MAIN = "/Users/alexandremonjol/Developer/work/lago/front";

const ADJECTIVES = [
  "brave", "calm", "swift", "bright", "quiet", "eager", "gentle", "happy", "jolly", "keen",
  "lively", "mellow", "noble", "proud", "rapid", "sunny", "witty", "zesty", "bold", "clever",
  "dapper", "fuzzy", "glad", "humble", "icy", "lucky", "merry", "nimble", "odd", "plucky",
  "royal", "shiny", "tidy", "vivid", "warm", "agile", "breezy", "crisp", "dusty", "fresh",
];
const NOUNS = [
  "otter", "falcon", "maple", "river", "comet", "badger", "cedar", "dolphin", "ember", "fox",
  "glacier", "heron", "island", "juniper", "koala", "lynx", "meadow", "nebula", "orchid", "panda",
  "quartz", "raven", "sparrow", "tiger", "umbra", "valley", "willow", "yak", "zephyr", "acorn",
  "beacon", "canyon", "delta", "echo", "forest", "grove", "harbor", "iris", "jaguar", "lotus",
];

export const autoName = (rand = Math.random) => {
  const pick = (list) => list[Math.min(list.length - 1, Math.floor(rand() * list.length))];
  const nn = String(Math.min(99, Math.floor(rand() * 100))).padStart(2, "0");
  return `wt/${pick(ADJECTIVES)}-${pick(NOUNS)}-${nn}`;
};

// Copied from mods/worktree/main.js so both mods name folders identically.
export const slug = (branch) => {
  const normalized = branch.normalize("NFC");
  const name = normalized.replace(/[^\p{L}\p{M}\p{N}._-]+/gu, "-").replace(/^-+|-+$/g, "");
  if (name) return name;
  // Hash the original name so symbol-only branches do not share a folder.
  let hash = 2166136261;
  for (const char of normalized) hash = Math.imul(hash ^ char.codePointAt(0), 16777619);
  return `branch-${(hash >>> 0).toString(16).padStart(8, "0")}`;
};

export const worktreePath = (home, repo, branch) => `${home}/.herdr/worktrees/${repo}/${slug(branch)}`;

export const prRef = (text) => {
  const m = /https?:\/\/github\.com\/([^/\s]+)\/([^/\s]+)\/pull\/(\d+)(?=$|[/?#\s])/.exec(String(text).trim());
  if (!m) return null;
  const [, owner, repo, n] = m;
  return { owner, repo, number: Number(n), url: `https://github.com/${owner}/${repo}/pull/${n}` };
};

export const parseWorktrees = (porcelain) => {
  const out = [];
  for (const block of String(porcelain).split(/\r?\n\s*\r?\n/)) {
    let path = null;
    let branch = null;
    let skip = false;
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith("worktree ")) path = line.slice(9);
      else if (line.startsWith("branch ")) branch = line.slice(7).replace(/^refs\/heads\//, "");
      else if (line === "bare" || line.startsWith("prunable")) skip = true;
    }
    if (path === null || skip) continue;
    out.push({ path, branch, main: out.length === 0 });
  }
  return out;
};

export const findCheckout = (list, branch) => list.find((w) => w.branch === branch);

export const LINKED_REPOS = ["getlago/lago-front", "getlago/lago-api"];

// Branch-matched PR lists plus recorded link URLs -> one deduped list: OPEN first, then number desc.
export const mergePrs = (lists, links) => {
  const byUrl = new Map();
  for (const pr of lists.flat()) if (pr?.url && !byUrl.has(pr.url)) byUrl.set(pr.url, pr);
  for (const link of links ?? []) {
    const ref = prRef(link);
    if (!ref || byUrl.has(ref.url)) continue;
    byUrl.set(ref.url, { url: ref.url, number: ref.number, repo: `${ref.owner}/${ref.repo}`, title: "", state: "UNKNOWN" });
  }
  return [...byUrl.values()].sort((a, b) => (b.state === "OPEN") - (a.state === "OPEN") || b.number - a.number);
};

export const prLabel = (pr) => {
  const short = String(pr.repo).split("/").pop().replace(/^lago-/, "");
  return `${short} #${pr.number}${pr.title ? ` ${pr.title}` : ""} (${String(pr.state).toLowerCase()})`;
};

// `git ls-remote --heads` output -> branch names.
export const parseRemoteHeads = (out) => String(out).split(/\r?\n/)
  .map((l) => l.split("\t")[1] ?? "")
  .filter((ref) => ref.startsWith("refs/heads/"))
  .map((ref) => ref.slice(11));

// The open dialog's rows: worktrees, then local and remote branches without one. Branches only
// show once something is typed; an exact name comes first. `hidden`: matches past the limit.
export const openRows = (worktrees, local, remote, text, limit = 50) => {
  const wts = worktrees.map((w) => ({ ...w, kind: "worktree", key: w.path }));
  const q = String(text).trim().toLowerCase();
  if (!q) return { rows: wts, hidden: 0 };
  const seen = new Set(worktrees.map((w) => w.branch));
  const branches = [];
  for (const [kind, names] of [["local", local], ["remote", remote]]) {
    for (const branch of names) {
      if (seen.has(branch)) continue;
      seen.add(branch);
      if (branch.toLowerCase().includes(q)) branches.push({ branch, kind, key: `branch:${branch}` });
    }
  }
  const exact = (r) => r.branch?.toLowerCase() === q;
  const exactFirst = (list) => [...list.filter(exact), ...list.filter((r) => !exact(r))];
  const shown = exactFirst(branches).slice(0, limit);
  const matching = wts.filter((w) => `${w.branch ?? ""} ${w.path}`.toLowerCase().includes(q));
  return { rows: exactFirst([...matching, ...shown]), hidden: branches.length - shown.length };
};
