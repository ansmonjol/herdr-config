# My Herdr setup (local notes)

Personal setup for Lago work (getlago/lago-front and lago-api). Shipped mods and
layouts are overwritten on start, so my changes live in clones.

## Rule: keep the GitHub repo in sync

After changing anything in this folder, commit and push to github.com/ansmonjol/herdr-config
(public: never commit secrets, tokens or state files; the .gitignore is an allow-list, add
new personal files to it explicitly).

Never commit: shared.json, view.json, window.json, seen.json, installed.json, data/,
telemetry/, layouts/.state/.

## What is tracked

- `layouts/my-main.json`: clone of shipped `main` (0.1.21). Differences: the spaces block
  uses mod `my-side` (part `spaces`), and the `tabs-row` is `my-tabs` (part `tabs`),
  `lago-bar`, then `tabs-panels` (`my-tabs` part `panels`), so Files/Changes are rightmost.
- `keys.json`: changed keys: `cmd-n` lago-bar.new_worktree, `cmd-shift-n` lago-bar.new_space
  (in `layout:my-main` only; other layouts keep space.new),
  `cmd-o` lago-bar.open_worktree, `cmd-r` lago-bar.review, `cmd-w` pane.close,
  `cmd-shift-w` tab.close.
- `settings.json`: layout `my-main` options (pane gaps off), dark appearance.
- `themes/gruvbox-dark-hard.json`: the active theme.
- `mods/my-side/`: clone of `sheet-side` (place none, used by the layout). Spaces list as
  two-line cards (title: branch, or "name - branch" once renamed; diff vs origin/main, agent status, ahead/behind, dirty files),
  worktrees grouped under their checkout. Hover to settle (archive), click an archived
  space to restore. The Archived section is pinned at the bottom of the spaces block (just
  above Agents), outside the scrolling list; open, it scrolls on its own past ~6 rows. A worktree space closed another way is auto-archived. Clean removes
  archived worktree folders without `--force`: worktrees with uncommitted or untracked
  changes, or on a detached HEAD, are kept (and stay listed); it never force-deletes.
  Settle skips t3:down when another live space uses the folder. Files: spaces.js, archive.js,
  agents.js, menus.js, sidebar.js, lago.js (pure helpers).
- `mods/my-tabs/`: clone of `sheet-tabs` with a `part` prop. `tabs`: tabs, +, sidebar
  restore and traffic-light padding, no panel buttons (tabs get that room). `panels`: only
  the Files/Changes buttons (always labelled; window captions too on Windows/Linux), and it
  alone remembers the shown panel per space (localStorage "panels", keyed by mod+props) and
  restores it on space switch; it resizes block `tabs-panels` to fit. No part: shipped row.
- `mods/my-changes/`: clone of `changes` (layout block `changes` uses it). Only change: diff rows
  use bright ANSI green/red (ansi10/ansi9) at ~22% tint, a 3px solid marker on the left and
  tinted line numbers, because the shipped 9% olive/red tint is invisible on gruvbox.
- `mods/lago-bar/`: bar in the tab row (place none). Key commands: new_worktree (random
  name, new git worktree plus space), new_space (new space on the active repo's main checkout,
  also from a worktree; plain space.new outside git or on another machine), open_worktree (dialog:
  checkout, branch or PR URL; branches show once you type, local ones first, then origin's via an
  async `git ls-remote`, last-known refs if offline; picking one makes a worktree on it), review
  (cmd-r, same as the "Start a review" button: paste a PR URL, opens a space and asks claude
  to review). Also three t3 buttons (t3:up, t3:open, t3:down), a PR links menu, VS Code
  button and a pending pill. Files: bar.js (default part), open.js, review.js, prs.js,
  flows.js (needs live Herdr, git, gh), lib.js (pure helpers).
- `docs/2026-12-08-lago-herdr-design.md` (design) and `docs/plans/2026-12-08-lago-herdr.md` (plan).
- `tests/*.test.mjs`: run `node --test` from this folder (pure helpers only).

## Shared state keys (shared() / setShared())

- `lago.pending`: running worktree flow `{ at, label, ghost? }`; the bar shows a pill, cleared
  when done. `ghost: { key, branch, repoMain, parent, path?, status? }` (cmd-n, and PR opens from
  cmd-o / review): my-side draws a placeholder card under that repo until the real space's
  card is listed (or 3 s after a failed flow). A PR's ghost starts as "PR #n" with no path,
  then gets branch and path after `gh pr view`.
- `lago.request`: `{ op: "review" | "open-pr", url, at }` or `{ op: "open-path", path, at }` or
  `{ op: "open-branch", folder, branch, at }`, handed from the popups to the bar.
- `lago.prLinks`: `{ [worktreePath]: [prUrl, ...] }`, feeds the PR links menu; Clean prunes removed folders.
- `lago.parents`: `{ [worktreePath]: spaceId }`, the space a worktree was made from (cmd-n, PR opens);
  my-side nests its card there when several spaces share a main checkout, else under the first.
  Clean prunes removed folders.
- `lago.archived`: archived spaces list, written by my-side, readable by other mods.
- `my-side.settle`: `{ id, at }` space waiting for the confirm dialog to run `my-side.settle`.

## Gotchas

- Mods cannot import across mod folders. lib.js (lago-bar) and lago.js (my-side) duplicate
  some constants (e.g. FRONT_MAIN); keep them in sync by hand.
- Long flows must run in the Bar copy of lago-bar. Overlays cancel their tasks when
  they close, so the open and review dialogs only validate, then hand the work to the bar
  via `lago.request` (ops: review, open-pr, open-path, open-branch) and close. The prs menu opens a URL
  directly, which is instant. new_worktree runs in a spawned task so the command loop
  keeps reading.
- Saving a mod hot-reloads it and kills in-flight flows. Do not edit lago-bar while a
  worktree or review flow is running.
- cmd-n must not wait on the network: the worktree branches from the last-known
  origin/main, then `git pull --ff-only origin main` runs after the space opens (front: in the
  install tab, before pnpm install; other repos: in the background).
- `exec` rejects on timeout: wrap in try/catch and treat it as a failure.
- Shipped mods and layouts are overwritten on start. Never edit them; clone first
  (`cloned_from`), and keep untouched shipped mods untracked.
- gpui-kit.d.ts and jsconfig.json inside each mod are generated and ignored.

## Paths

Front main checkout: /Users/alexandremonjol/Developer/work/lago/front. API checkout:
/Users/alexandremonjol/Developer/work/lago/api. Herdr worktrees: ~/.herdr/worktrees.
