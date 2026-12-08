import { test } from "node:test";
import assert from "node:assert/strict";
import { FRONT_MAIN, autoName, slug, worktreePath, prRef, parseWorktrees, findCheckout } from "../mods/lago-bar/lib.js";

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
