# Lago front workflow in Herdr: design

Date: 2026-12-08. Owner: ansmonjol. Lives in `~/.config/herdr-app` (the Herdr app home,
versioned as the public repo `ansmonjol/herdr-config`).

## Intent

Make Herdr the daily driver for work on the Lago front repo
(`/Users/alexandremonjol/Developer/work/lago/front`), which is worked on through many
git worktrees, each with a coding agent. Today that needs terminal juggling: spinning
per-worktree docker containers (t3 scripts), starting PR reviews, creating and finding
worktrees, and cleaning finished ones. The goal is one-click / one-key versions of those
and a sidebar that tells at a glance what each worktree is doing.

## Goals

1. **t3 buttons** (top bar, far right): three icon buttons mapping front's `package.json`
   scripts, run in the active space's folder:
   - `t3:up` (spin the front container for this worktree), icon e.g. `play`
   - `t3:open` (open the container URL in the browser), icon e.g. `external-link`
   - `t3:down` (kill the container), icon e.g. `square`/`stop`
   Visible only when the active space is in the front repo (the bar itself is always shown, see 6c) (its git common dir is
   `.../lago/front/.git`: the main checkout or any of its worktrees).
2. **Spin a review** (top bar, left of the t3 icons, same visibility): a text button
   "Spin a review". Click opens and focuses a small popup containing only an input,
   placeholder "paste the URL to review". When a valid URL is pasted/entered, create a new
   worktree space under the front space and start `claude` in it with the first message
   `/review <url>`.
3. **Space cards** (left sidebar Spaces list): two-line cards with four corners:
   ```
   ● feat/contract-drawer                 +142 -38
     ⟳ working · Claude              ↑2 ↓0 · 3 dirty
   ```
   - top-left: mark + branch (repo name for the main checkout, as today)
   - top-right: diff vs `origin/main` (`git diff --shortstat origin/main...HEAD`: +ins -del), hidden when zero
   - bottom-left: agent status of the space (`working`, `blocked` = "needs you", `done`,
     `idle`, or "no agent"), colored with theme status colors, plus the agent's program name
   - bottom-right: ahead/behind upstream and count of uncommitted files, hidden when zero
   On hover the card shows a "settle" action (icon button, right side).
4. **Settle = archive.** Settling a space whose agent status is `working` or `blocked`
   asks for confirmation first (Herdr `confirm` dialog); otherwise it archives at once.
   Archive = remember `{folder, branch, repo, name, color, at}` in the archived list, then
   `space.close {id, confirmed: true}` (terminals end; folder and branch stay on disk).
   For front worktrees, archive also runs `pnpm run t3:down` in the folder first (stops the
   container, frees its port, deletes its volumes; restore needs `t3:up` again). Failure of
   t3:down is shown as a toast and does not block the archive.
5. **Archived section**: collapsed by default, at the bottom of the Spaces list,
   "Archived N". Expanded rows show branch + when archived. Click a row = restore
   (`space.new {folder}`; plain shell, no agent) and drop it from the list. A "Clean"
   action on the header deletes every archived worktree from disk
   (`git worktree remove --force <path>` from the repo's main checkout; the branch
   is kept) and empties the list. Clean only deletes folders under Herdr's worktree
   directory (`~/.herdr/worktrees`); archived checkouts elsewhere (e.g. T3 Code's
   `~/.t3/worktrees`) are only dropped from the list, after one confirm. Main checkouts (non-worktree
   spaces) can be archived but are never deleted by Clean (only dropped from the list).
6. **Keys**
   - `cmd-n`: new worktree in the active space's repo, with an **auto-generated name**
     (e.g. `wt/brisk-otter-42`: adjective-noun-2 digits; branch and folder slug), branched from
     `origin/main` (after a quick `git fetch origin main`, failure tolerated: fall back to local
     `main`). Becomes a new space nested under its repo, focused, plain shell. If the active
     space is not a git repo: falls back to `space.new`.
   - `cmd-shift-n` and the "+" above the Spaces list: `space.new` (new space only).
   - `cmd-o`: "Open worktree" dialog for the active space's repo: filterable list of its
     checkouts (as the shipped worktree mod's open action). Enter/click opens it (focus
     its space if one shows it, else `space.new {folder}`). The input also accepts a
     **GitHub pull request URL**: resolve its head branch with `gh pr view <url> --json
     headRefName,number,title`; if a checkout of that branch exists open it, else
     `git fetch origin <branch>` and `git worktree add <dir> <branch>` (tracking
     `origin/<branch>`), then open it.
6b. **Install tab on new front checkouts.** Whenever Herdr *creates* a new front worktree
   (cmd-n, cmd-o on a PR whose checkout doesn't exist yet, Spin a review), the new space
   gets two tabs:
   - tab "install" (not focused): a shell that runs `pnpm install && exit`. Success: the
     shell exits, its pane and tab close by themselves. Failure: tab stays open showing the
     error (its agent/status dot draws attention via the tab bar).
   - the work tab (focused, created right away, usable immediately): a plain shell for
     cmd-n / cmd-o, `claude` with `/review <url>` for Spin a review.
   Mechanism: `space.new {folder}` (its first tab = install), `tab.rename` it "install",
   `hc send <terminal> "pnpm install && exit\n"`, then `tab.new {space, folder, argv?, task?}`
   focused. Reopening an existing checkout does not install. Other repos: no install tab.

6c. **VS Code + PR buttons** (top bar, far right, every space with a folder, not only
   front): `Open in VS Code` runs `code <active space folder>`; `Open pull request` opens
   the worktree's PR in the default browser (`open <url>`, new tab).
   PR mapping for a space = union, deduped by URL, of:
   - branch match: `gh pr list --repo <r> --head <branch> --state all --limit 5 --json number,title,url,state,isDraft`
     for each repo in `LINKED_REPOS = ["getlago/lago-front", "getlago/lago-api"]` (front and
     api worktrees for one feature share a branch name), skipped for `main`/`master`;
   - explicit links: when a worktree is opened from a PR URL (cmd-o, Spin a review), that
     URL is stored in `shared("lago.prLinks")[<worktree path>]`.
   Order: open PRs first, then most recent. One PR: button opens it. Several: button opens a
   popup menu listing `<repo short> #<n> <title> (<state>)`, click opens. None: button dimmed,
   tooltip `No pull request for <branch>`. Results cached per folder+branch for 60 s and
   refreshed when the active space or its branch changes.

7. **Config on GitHub**: `~/.config/herdr-app` becomes a git repo pushed to the public
   `github.com/ansmonjol/herdr-config`. Only personal files are tracked (allow-list
   `.gitignore`): `layouts/my-main.json`, `mods/my-side/`, `mods/lago-bar/`, `keys.json`,
   `settings.json`, `AGENTS.local.md`, `docs/`, `README.md`. `AGENTS.local.md` tells any
   future agent to commit and push after changing the config.

## Non-goals

- No change to front's `scripts/lago-worktree.sh` or `package.json`. They already work from
  any worktree (container name = folder basename). If a change becomes needed, stop and
  ask the owner first.
- No reimplementation of the shipped tab bar, agents list or pane headers.
- No per-PR checkout logic inside the review flow: `/review <url>` owns that.
- Not a shared/published Herdr layout (no RECIPE.md / herdr.dev listing for now).

## Anti-goals

- Archiving must never delete a folder or branch. Only Clean deletes, only worktrees.
- Showing front-only buttons in other repos.
- Polling that burns battery: git checks reuse the existing event-driven refresh
  (watchFolder + after-command), and the diff stat runs in the same pass.
- Leaking secrets into the public repo (no `shared.json`, `data/`, telemetry, view state).

## Constraints (from Herdr's AGENTS.md)

- Shipped layouts/mods are overwritten on start: work only in clones and new mods.
- Mods: gpui-kit JS, no DOM/setTimeout; `exec` for git/gh/pnpm; `cx` never kept.
- `<mod>.<command>` key actions reach only *shown* mod copies.
- Every mod must pass `herdr-app check <mod folder>`; layout errors land in `layouts/*.error`.
- Worktree folder: Herdr's setting `worktrees.directory`, default `~/.herdr/worktrees`,
  path `<dir>/<repo>/<branch-slug>`; the sidebar nests linked worktrees under the repo's
  main-checkout space automatically (needs a space open on the main checkout).

## Approaches

- **A. Small fork (chosen).** `layout.clone main -> my-main`; `mod.clone sheet-side -> my-side`
  with only the Spaces block pointed at `my-side` (agents/top/foot blocks stay on shipped
  `sheet-side`). New mod `lago-bar` in a block right of the shipped tab bar. Keeps most
  shipped UI receiving Herdr updates.
- B. Full fork incl. `sheet-tabs` to put buttons inline in the tab bar: tighter placement,
  ~1000 more lines owned forever. Rejected.
- C. No layout change (floating block + palette). Rejected: doesn't give cards or top-bar spot.

## Design (approach A)

### Layout `layouts/my-main.json`
Clone of `main`. Changes:
- `spaces` block content: `{ "mod": "my-side", "props": { "part": "spaces" } }`.
- `tabs` block becomes a `row` (id `tabs-row`, px 46, `window_drag`) with
  children: the shipped `sheet-tabs` block (weight 1) and `lago-bar` block
  (id `lago-bar`, px ~ 330, always shown, its buttons stop mouse-down propagation so
  window_drag doesn't steal clicks).
- Switched to with `layout.switch {name: "my-main"}`.

### Mod `lago-bar` (new)
- `main.js` view with parts by props: default = the bar; `{part: "review"}` = review
  popup; `{part: "open"}` = open-worktree dialog.
- Bar: detects front membership of the active space (git common dir via `exec`, cached
  per folder, refreshed when active space/cwd changes). In front it renders "Spin a review"
  + three t3 icon buttons; everywhere it renders the VS Code + PR buttons (6c).
- t3 buttons: `exec("pnpm", ["run", "t3:up"], {cwd, timeout: 600000})` for up (long),
  `t3:open`, `t3:down`; spinner while running; toast (`notify`) with the script's last
  output line on success/failure (t3:up prints the URL). Up/down disabled while running.
- Review popup: `openOverlay({mod: "lago-bar", kind: "popup", props: {part: "review"}})`
  anchored under the button. Input auto-focused. On Enter or a paste that forms a valid
  GitHub PR URL, close, then reuse the cmd-o PR path: resolve the PR head branch with `gh`,
  fetch it, create (or reuse, if it exists) a worktree on that branch, then
  `space.new {folder, argv: ["claude"], task: "/review <url>"}`. Same PR twice reuses the
  checkout. Non-PR URLs: inline error in the popup.
- Open dialog (cmd-o): described in Goals 6.

### Mod `my-side` (clone of `sheet-side`)
- `spaces.js`: card rendering (2 lines, 4 corners), settle hover button, archived
  section, diff stat + dirty count added to the git check
  (`git diff --shortstat origin/main...HEAD`, `git status --porcelain | wc -l`, run in the
  existing check pass; dirty count makes the check scan the worktree, acceptable for
  the handful of spaces in use).
- Commands via `nextCommand()` in the spaces part: `my-side.new_worktree` (cmd-n).
- Archived list stored in `shared("lago.archived")` (array), so other mods can read it.

### Shared helper `mods/lago-bar/worktrees.js`
Imported by both mods via relative path (`../lago-bar/worktrees.js`; verify Herdr resolves
cross-mod imports, otherwise duplicate the file in `my-side`). Functions: `repoOf(folder)`,
`autoName()`, `createWorktree({repoMain, branch, base | track})`, `prBranch(url)`.

### Keys (`keys.json` global)
- `"cmd-n": "my-side.new_worktree"`, `"cmd-shift-n": "space.new"`,
  `"cmd-o": {"command": "mod.open", ...}` or an overlay opened by `lago-bar.open_worktree`.

## Left to the builder

- Exact icons (from `mods/workspace-chrome/*.svg` or new SVGs in `mods/lago-bar/`), sizes, colors.
- Auto-name word lists.
- Whether cmd-n / cmd-o handlers live in `my-side` or `lago-bar` (must reach a shown
  copy: `lago-bar` is hidden outside front, `my-side` spaces part is shown unless the
  sidebar is fully hidden; pick the one that is reliably shown, document the limit).
- Toast wording.

## Calls made by the designer (owner to check)

- Card corner assignment (above).
- Auto branch prefix `wt/`.
- Worktree directory stays Herdr's default `~/.herdr/worktrees`; cmd-o lists every checkout
  of the repo, including T3 Code's `~/.t3/worktrees` ones and Conductor's.
- The `lago-bar` block is always shown (VS Code + PR buttons apply everywhere); it detects
  front membership itself and only draws the review + t3 items there.
- PR mapping = branch match on lago-front + lago-api, plus links recorded from PR URLs.
- New worktrees branch from `origin/main`, not from current HEAD.
- Restore opens a plain shell, does not relaunch the agent.
- Clean keeps git branches, deletes only worktree folders.
