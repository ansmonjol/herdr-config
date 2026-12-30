import { test } from "node:test";
import assert from "node:assert/strict";
import { FRONT_MAIN, parseShortstat, isUnder, statusLabel, cleanSummary, ago, vanished, addEntry, repoMainOf, countLines, inUse, spaceGit, gitMark, readMarks, nestRows, ghostIndex } from "../mods/my-side/lago.js";

const H = "/Users/me/.herdr/worktrees";

test("FRONT_MAIN", () => {
  assert.equal(FRONT_MAIN, "/Users/alexandremonjol/Developer/work/lago/front");
});

test("parseShortstat", () => {
  assert.deepEqual(parseShortstat(" 3 files changed, 142 insertions(+), 38 deletions(-)"), { files: 3, ins: 142, del: 38 });
  assert.deepEqual(parseShortstat(" 1 file changed, 2 insertions(+)"), { files: 1, ins: 2, del: 0 });
  assert.deepEqual(parseShortstat(" 1 file changed, 1 deletion(-)\n"), { files: 1, ins: 0, del: 1 });
  assert.deepEqual(parseShortstat(""), { files: 0, ins: 0, del: 0 });
  assert.deepEqual(parseShortstat(undefined), { files: 0, ins: 0, del: 0 });
});

test("countLines", () => {
  assert.equal(countLines(""), 0);
  assert.equal(countLines(" M a.js\n?? b.js\n"), 2);
  assert.equal(countLines(" M a.js"), 1);
});

test("isUnder", () => {
  assert.equal(isUnder("/a/b/c", "/a/b"), true);
  assert.equal(isUnder("/a/b/c", "/a/b/"), true);
  assert.equal(isUnder("/a/bc", "/a/b"), false);
  assert.equal(isUnder("/a/b", "/a/b"), false);
  assert.equal(isUnder("", "/a/b"), false);
});

test("statusLabel", () => {
  assert.deepEqual(statusLabel("working"), { text: "working", tone: "working" });
  assert.deepEqual(statusLabel("blocked"), { text: "needs you", tone: "blocked" });
  assert.deepEqual(statusLabel("done"), { text: "done", tone: "done" });
  assert.deepEqual(statusLabel("idle"), { text: "idle", tone: "idle" });
  assert.equal(statusLabel(null).text, "no agent");
  assert.equal(statusLabel(null).tone, "dim");
  assert.equal(statusLabel(undefined).text, "no agent");
});

test("repoMainOf", () => {
  assert.equal(repoMainOf("/x/front/.git"), "/x/front");
  assert.equal(repoMainOf("/x/repo.git"), "/x/repo.git");
});

test("cleanSummary", () => {
  const archived = [
    { id: "a", folder: `${H}/front/wt-a`, linked: true, dirty: 3 },
    { id: "b", folder: `${H}/front/wt-b`, linked: true, dirty: 0 },
    { id: "c", folder: "/Users/me/.t3/worktrees/front/x", linked: true, dirty: 1 },
    { id: "d", folder: "/Users/me/Developer/front", linked: false, dirty: 2 },
    { id: "e", folder: `${H}/front/wt-e`, linked: false, dirty: 0 },
  ];
  const s = cleanSummary(archived, H);
  assert.deepEqual(s.deletable.map((e) => e.id), ["a", "b"]);
  assert.deepEqual(s.listOnly.map((e) => e.id), ["c", "d", "e"]);
  assert.deepEqual(cleanSummary(null, H), { deletable: [], listOnly: [] });
});

test("ago", () => {
  const now = 1_000_000_000;
  assert.equal(ago(now - 10_000, now), "now");
  assert.equal(ago(now - 5 * 60_000, now), "5m");
  assert.equal(ago(now - 2 * 3600_000 - 60_000, now), "2h");
  assert.equal(ago(now - 3 * 86400_000, now), "3d");
  assert.equal(ago(now + 5000, now), "now");
});

test("vanished", () => {
  const prev = new Map([
    ["wt", { name: "wt-a", folder: `${H}/front/wt-a`, branch: "wt/a", linked: true, repoMain: "/f", dirty: 1, color: "ansi2" }],
    ["main", { name: "front", folder: "/f", branch: "main", linked: false, repoMain: "/f", dirty: 0, color: "ansi3" }],
    ["settled", { name: "wt-b", folder: `${H}/front/wt-b`, branch: "wt/b", linked: true, repoMain: "/f", dirty: 0 }],
    ["kept", { name: "wt-c", folder: `${H}/front/wt-c`, branch: "wt/c", linked: true, repoMain: "/f", dirty: 0 }],
  ]);
  const out = vanished(prev, new Set(["kept"]), new Set(["settled"]), 42);
  assert.deepEqual(out, [
    { id: "wt", name: "wt-a", folder: `${H}/front/wt-a`, branch: "wt/a", repoMain: "/f", linked: true, dirty: 1, color: "ansi2", at: 42 },
  ]);
  assert.deepEqual(vanished(prev, ["wt", "main", "settled", "kept"], new Set(), 1), []);
  assert.deepEqual(vanished(new Map(), [], new Set(), 1), []);
});

test("addEntry replaces the same folder", () => {
  const a = { id: "1", folder: "/x", at: 1 };
  const b = { id: "2", folder: "/y", at: 2 };
  const a2 = { id: "3", folder: "/x", at: 3 };
  assert.deepEqual(addEntry([a, b], a2), [b, a2]);
  assert.deepEqual(addEntry(null, a), [a]);
});

test("inUse", () => {
  assert.equal(inUse("/a/b", ["/x", "/a/b"]), true);
  assert.equal(inUse("/a/b", ["/a/b/src"]), true);
  assert.equal(inUse("/a/b", ["/a/bc"]), false);
  assert.equal(inUse("/a/b", ["/a"]), false);
  assert.equal(inUse("/a/b", []), false);
  assert.equal(inUse("", ["/a"]), false);
});

test("spaceGit: a finished look wins, else the last one, unless it said not a repo", () => {
  const cur = { repo: "r", linked: false }, last = { repo: "r", linked: true };
  assert.equal(spaceGit(cur, false, last), cur);
  assert.equal(spaceGit(undefined, false, last), last); // place not looked at yet
  assert.equal(spaceGit(null, false, last), last); // looked at, unsure (or no live folder)
  assert.equal(spaceGit(null, true, last), null); // git said: not a repo
  assert.equal(spaceGit(undefined, false, undefined), null);
});

test("gitMark keeps only what nests a card", () => {
  assert.deepEqual(gitMark({ repo: "r", linked: true, name: "front", branch: "b", diff: {}, dirty: 3 }), { repo: "r", linked: true, name: "front", branch: "b" });
  assert.equal(gitMark(null), null);
  assert.equal(gitMark({ linked: true }), null);
});

test("readMarks drops malformed entries", () => {
  assert.deepEqual(readMarks(JSON.stringify({ a: { repo: "r", linked: true, name: "n", branch: "b" }, b: { repo: "r" }, c: null, d: 3 })),
    { a: { repo: "r", linked: true, name: "n", branch: "b" } });
  assert.deepEqual(readMarks("not json"), {});
  assert.deepEqual(readMarks("[1]"), {});
  assert.deepEqual(readMarks(null), {});
});

const main = (id, repo = "r") => ({ w: { id, folder: `/${repo}` }, g: { repo, linked: false, repoMain: `/${repo}` } });
const wt = (id, repo = "r") => ({ w: { id, folder: `/wt/${id}` }, g: { repo, linked: true, repoMain: `/${repo}` } });
const ids = (rows) => rows.map((r) => r.w.id);

test("nestRows: a worktree goes under the space it was made from", () => {
  const list = [main("a"), main("b"), wt("x"), wt("y")];
  assert.deepEqual(ids(nestRows(list, { "/wt/x": "b" })), ["a", "y", "b", "x"]);
});

test("nestRows: no record, or its space gone, not a main or another repo's: the first main", () => {
  const list = [main("a"), main("b"), main("o", "other"), wt("x")];
  for (const parents of [undefined, {}, { "/wt/x": "gone" }, { "/wt/x": "x" }, { "/wt/x": "o" }])
    assert.deepEqual(ids(nestRows(list, parents)), ["a", "x", "b", "o"]);
});

test("nestRows: without a main listed, a worktree stays in place", () => {
  const rows = nestRows([wt("x"), main("o", "other")], { "/wt/x": "o" });
  assert.deepEqual(ids(rows), ["x", "o"]);
  assert.equal(rows[0].tree, false);
});

test("ghostIndex: after the origin space's worktrees, else after the first main's", () => {
  const rows = nestRows([main("a"), main("b"), main("c"), wt("x"), wt("y")], { "/wt/y": "b" });
  assert.deepEqual(ids(rows), ["a", "x", "b", "y", "c"]);
  assert.equal(ghostIndex(rows, "/r", "b"), 4);
  assert.equal(ghostIndex(rows, "/r", "c"), 5);
  assert.equal(ghostIndex(rows, "/r", "gone"), 2);
  assert.equal(ghostIndex(rows, "/none", "b"), -1);
});
