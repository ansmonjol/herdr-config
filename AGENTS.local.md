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
  uses mod `my-side` (part `spaces`), and the `tabs-row` holds the `lago-bar` mod.
- `keys.json`: changed keys: `cmd-n` lago-bar.new_worktree, `cmd-shift-n` space.new,
  `cmd-o` lago-bar.open_worktree, `cmd-r` lago-bar.review, `cmd-w` pane.close,
  `cmd-shift-w` tab.close.
- `settings.json`: layout `my-main` options (pane gaps off), dark appearance.
- `themes/gruvbox-dark-hard.json`: the active theme.
- `mods/my-side/`: clone of `sheet-side` (place none, used by the layout). Spaces list as
  two-line cards (branch and diff vs origin/main, agent status, ahead/behind, dirty files),
  worktrees grouped under their checkout. Hover to settle (archive), click an archived
  space to restore, Clean deletes archived worktree folders. Files: spaces.js, archive.js,
  agents.js, menus.js, sidebar.js, lago.js (pure helpers).
- `mods/lago-bar/`: bar in the tab row (place none). Key commands: new_worktree (random
  name, new git worktree plus space), open_worktree (dialog: checkout or PR URL), review
  (paste a PR URL, opens a space and asks claude to review). Also a PR links menu, VS Code
  button and a pending pill. Files: bar.js (default part), open.js, review.js, prs.js,
  flows.js (needs live Herdr, git, gh), lib.js (pure helpers).
- `docs/2026-12-08-lago-herdr-design.md` (design) and `docs/plans/2026-12-08-lago-herdr.md` (plan).
- `tests/*.test.mjs`: run `node --test tests/` from this folder (pure helpers only).

## Shared state keys (shared() / setShared())

- `lago.pending`: running worktree flow `{ at, ... }`; the bar shows a pill, cleared when done.
- `lago.request`: `{ op: "review", url, at }` handed from the review popup to the bar.
- `lago.prLinks`: `{ [worktreePath]: [prUrl, ...] }`, feeds the PR links menu.
- `lago.archived`: archived spaces list, written by my-side, readable by other mods.
- `my-side.settle`: `{ id, at }` space waiting for the confirm dialog to run `my-side.settle`.

## Gotchas

- Mods cannot import across mod folders. lib.js (lago-bar) and lago.js (my-side) duplicate
  some constants (e.g. FRONT_MAIN); keep them in sync by hand.
- Long flows must run in the Bar copy of lago-bar. Overlays (open, review, prs) cancel
  their tasks when they close, so overlays only set shared state (`lago.request`) and the
  bar does the work.
- Saving a mod hot-reloads it and kills in-flight flows. Do not edit lago-bar while a
  worktree or review flow is running.
- `exec` rejects on timeout: wrap in try/catch and treat it as a failure.
- Shipped mods and layouts are overwritten on start. Never edit them; clone first
  (`cloned_from`), and keep untouched shipped mods untracked.
- gpui-kit.d.ts and jsconfig.json inside each mod are generated and ignored.

## Paths

Front main checkout: /Users/alexandremonjol/Developer/work/lago/front. API checkout:
/Users/alexandremonjol/Developer/work/lago/api. Herdr worktrees: ~/.herdr/worktrees.
