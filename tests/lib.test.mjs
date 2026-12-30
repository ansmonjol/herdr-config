import { test } from "node:test";
import assert from "node:assert/strict";
import { FRONT_MAIN, autoName, slug, worktreePath, prRef, parseWorktrees, findCheckout, LINKED_REPOS, mergePrs, prLabel, parseRemoteHeads, openRows } from "../mods/lago-bar/lib.js";

test("FRONT_MAIN", () => {
  assert.equal(FRONT_MAIN, "/Users/alexandremonjol/Developer/work/lago/front");
});

test("autoName shape", () => {
  assert.match(autoName(() => 0), /^wt\/[a-z]+-[a-z]+-\d{2}$/);
  assert.match(autoName(() => 0.999999), /^wt\/[a-z]+-[a-z]+-\d{2}$/);
  assert.match(autoName(), /^wt\/[a-z]+-[a-z]+-\d{2}$/);
});

test("slug", () => {
  assert.equal(slug("feat/BIL-1 x"), "feat-BIL-1-x");
  assert.match(slug("///"), /^branch-[0-9a-f]{8}$/);
});

test("worktreePath", () => {
  assert.equal(worktreePath("/h", "front", "feat/a b"), "/h/.herdr/worktrees/front/feat-a-b");
});

test("prRef", () => {
  assert.deepEqual(prRef("https://github.com/getlago/lago-front/pull/4571/files \n"), {
    owner: "getlago", repo: "lago-front", number: 4571,
    url: "https://github.com/getlago/lago-front/pull/4571",
  });
  assert.equal(prRef("https://github.com/a/b/pull/1#discussion_r123").number, 1);
  assert.equal(prRef("https://github.com/a/b/pull/2/commits?x=y").url, "https://github.com/a/b/pull/2");
  assert.equal(prRef("https://example.com/x"), null);
  assert.equal(prRef("https://github.com/a/b/issues/3"), null);
});

const PORCELAIN = `worktree /r/main
HEAD aaa
branch refs/heads/main

worktree /r/gone
HEAD bbb
branch refs/heads/gone
prunable gitdir file points to non-existent location

worktree /r/wt/x
HEAD ccc
branch refs/heads/feat/x

worktree /r/det
HEAD ddd
detached

worktree /r/bare
bare
`;

test("parseWorktrees", () => {
  const l = parseWorktrees(PORCELAIN);
  assert.deepEqual(l, [
    { path: "/r/main", branch: "main", main: true },
    { path: "/r/wt/x", branch: "feat/x", main: false },
    { path: "/r/det", branch: null, main: false },
  ]);
});

test("findCheckout", () => {
  const l = parseWorktrees(PORCELAIN);
  assert.equal(findCheckout(l, "feat/x").path, "/r/wt/x");
  assert.equal(findCheckout(l, "nope"), undefined);
});

test("mergePrs dedupes, sorts OPEN first, keeps link-only", () => {
  const a = { url: "https://github.com/getlago/lago-front/pull/10", number: 10, title: "A", state: "MERGED", isDraft: false, repo: "getlago/lago-front" };
  const b = { url: "https://github.com/getlago/lago-front/pull/9", number: 9, title: "B", state: "OPEN", isDraft: false, repo: "getlago/lago-front" };
  const out = mergePrs([[a, b], []], [a.url, "https://github.com/getlago/lago-api/pull/12"]);
  assert.deepEqual(out.map((p) => p.number), [9, 12, 10]);
  assert.equal(out.length, 3);
  assert.equal(out[0].url, b.url);
  const link = out.find((p) => p.number === 12);
  assert.deepEqual(link, { url: "https://github.com/getlago/lago-api/pull/12", number: 12, repo: "getlago/lago-api", title: "", state: "UNKNOWN" });
  assert.equal(out.filter((p) => p.url === a.url).length, 1);
});

test("prLabel formats", () => {
  assert.equal(prLabel({ repo: "getlago/lago-front", number: 4571, title: "Title", state: "OPEN" }), "front #4571 Title (open)");
  assert.equal(prLabel({ repo: "getlago/lago-api", number: 12, title: "Title", state: "MERGED" }), "api #12 Title (merged)");
  assert.deepEqual(LINKED_REPOS, ["getlago/lago-front", "getlago/lago-api"]);
});

test("parseRemoteHeads keeps full branch names", () => {
  assert.deepEqual(parseRemoteHeads("abc\trefs/heads/feat/a\ndef\trefs/heads/main\n"), ["feat/a", "main"]);
  assert.deepEqual(parseRemoteHeads(""), []);
});

test("openRows: worktrees only until something is typed", () => {
  const wts = [{ path: "/r", branch: "main", main: true }];
  assert.deepEqual(openRows(wts, ["x"], ["y"], " ").rows.map((r) => r.branch), ["main"]);
});

test("openRows: each branch once, tagged by the closest place it exists", () => {
  const wts = [{ path: "/w/feat-a", branch: "feat/a", main: false }];
  const { rows } = openRows(wts, ["feat/a", "feat/b"], ["feat/a", "feat/b", "feat/c"], "FEAT/");
  assert.deepEqual(rows.map((r) => [r.branch, r.kind]), [["feat/a", "worktree"], ["feat/b", "local"], ["feat/c", "remote"]]);
});

test("openRows: exact name first, detached worktrees and paths still match", () => {
  const wts = [{ path: "/w/fix-2", branch: null, main: false }];
  const { rows } = openRows(wts, ["fix-1"], ["fix"], "fix");
  assert.deepEqual(rows.map((r) => r.branch), ["fix", null, "fix-1"]);
});

test("openRows: caps branches and says how many are hidden", () => {
  const { rows, hidden } = openRows([], [], Array.from({ length: 60 }, (_, i) => `b${i}`), "b", 50);
  assert.equal(rows.length, 50);
  assert.equal(hidden, 10);
});
