# Lago front workflow in Herdr: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Lago-front-aware Herdr setup: t3 + review + VS Code + PR buttons in the top bar, 2-line space cards with settle/archive, cmd-n/cmd-o worktree flows with a background install tab, config versioned on GitHub.

**Architecture:** Personal layout `my-main` (clone of shipped `main`) points its Spaces block at `my-side` (clone of shipped `sheet-side`) and adds a `lago-bar` block right of the shipped tab bar. Herdr forbids imports across mod folders, so each mod owns its code: `mods/lago-bar/lib.js` (pure worktree/PR helpers) + `mods/lago-bar/flows.js` (create/open worktree, install tab, PRs, VS Code); `mods/my-side/lago.js` (pure card/archive helpers) + `mods/my-side/archive.js` (archive/restore/clean). Pure files have no imports and are unit-tested with `node --test`. Mods talk only through `shared()` state (`lago.archived`, `lago.prLinks`).

**Tech Stack:** Herdr app mods (gpui-kit JS, `herdr` module, see `AGENTS.md`, `herdr.d.ts`, `gpui-kit.d.ts` in `~/.config/herdr-app`), git, gh, pnpm, node 25 test runner.

**Spec:** `~/.config/herdr-app/docs/2026-12-08-lago-herdr-design.md` (read it first).

## Global Constraints

- Work only in `~/.config/herdr-app`. Never edit shipped layouts/mods (`main.json`, `sheet-side/`, `sheet-tabs/`, `worktree/`, ...), `AGENTS.md`, or `*.d.ts`.
- Never output the em dash or en dash in any file, comment, commit or message.
- Front repo main checkout: `/Users/alexandremonjol/Developer/work/lago/front`; front membership = `git rev-parse --path-format=absolute --git-common-dir` equals `/Users/alexandremonjol/Developer/work/lago/front/.git`.
- Do not change front's `scripts/lago-worktree.sh` or `package.json`. If a change looks needed, stop and ask the owner.
- New worktrees: `~/.herdr/worktrees/<repo>/<slug(branch)>`, slug rule = shipped worktree mod's `slug()` (copy it).
- Auto branch name: `wt/<adjective>-<noun>-<2 digits>`. Base: `origin/main` after `git fetch origin main` (failure tolerated, fall back to `main`).
- Install tab: only for newly created front checkouts; command `pnpm install && exit`; tab named `install`, not focused.
- Archive never deletes. Clean deletes only folders under `~/.herdr/worktrees`, keeps branches.
- Every mod change: `herdr-app check <mod folder>` passes and `herdr-app status` shows `"errors": []`.
- To get ids of things you create, use `exec("herdr-app", ["do", "<cmd>", "--<arg>", value, ...])` and parse its JSON (`run()` returns null).
- Mods: no `setTimeout`, never keep a `cx`, use `theme()` colors.

## Review Focus

1. PR URL whose head branch lives on a fork (`isCrossRepository: true`): expect a clear error toast, not a broken worktree. Test in Task 2 (`prRef` parse) and handled in Task 3 (`openPr`).
2. Branch already checked out in another worktree (git refuses `worktree add`): expect the existing checkout to be opened instead. Task 3 `openPr` reuses `findCheckout` before adding.
3. Pasting a URL with trailing whitespace/newline or `/files` / `#discussion` suffix: expect it still parses. Test in Task 2.
4. Archived worktree with uncommitted changes: archive proceeds (nothing deleted); Clean uses `--force` per spec, so its confirm text must say how many archived worktrees are dirty (`dirty` captured at archive time in the entry). Test in Task 2 (`cleanSummary` returns `dirtyCount`).
5. Active space is a non-git folder or home: cmd-n falls back to `space.new`, cmd-o shows "not a git repo", bar hidden. Covered in Task 4 manual check.

---

### Task 1: Scaffold: layout clone, mod clone, git repo

**Files:**
- Create: `layouts/my-main.json` (via `herdr-app do layout.clone '{"name":"main","as":"my-main"}'`)
- Create: `mods/my-side/` (via `herdr-app do mod.clone '{"name":"sheet-side","as":"my-side"}'`)
- Create: `mods/lago-bar/{mod.json,main.js}` (`mod.json`: `{"place":"none"}`; `main.js`: View rendering an empty `h_flex().size_full()`)
- Create: `.gitignore` (allow-list: ignore `*`, then un-ignore `!.gitignore !README.md !AGENTS.local.md !keys.json !settings.json !layouts/ !layouts/my-main.json !mods/ !mods/my-side/** !mods/lago-bar/** !themes/ !themes/gruvbox-dark-hard.json !docs/** !tests/**`; also ignore `mods/*/gpui-kit.d.ts` and `mods/*/jsconfig.json`)
- Create: `README.md` (what this repo is, how to restore: clone into `~/.config/herdr-app` over a fresh Herdr home)
- Modify: `layouts/my-main.json`: `spaces` block -> `{"mod":"my-side","props":{"part":"spaces"}}`; replace `tabs` block with row `tabs-row` (px 46, `window_drag`, `resizable: false`) holding the original `tabs` block (weight 1) and `{"id":"lago-bar","type":"block","size":{"px":330},"content":{"mod":"lago-bar"}}`.

- [ ] Step 1: run both clone commands, then `herdr-app do layout.switch --name my-main`.
- [ ] Step 2: edit layout as above. Verify: `ls layouts/*.error` empty, `herdr-app status` errors `[]`, `herdr-app shot` looks identical to before.
- [ ] Step 3: `git init`, write `.gitignore`, `README.md`; `git status` shows only allow-listed files (no `shared.json`, `view.json`, `data/`, `telemetry/`, `*.sock`).
- [ ] Step 4: commit `chore: scaffold personal Herdr layout and mods`.

### Task 2: Pure helpers `mods/lago-bar/lib.js` + tests

**Files:**
- Create: `mods/lago-bar/lib.js` (no imports; ES module)
- Test: `tests/lib.test.mjs` (`node --test`)

**Interfaces (Produces):**
- `FRONT_MAIN: string` = `/Users/alexandremonjol/Developer/work/lago/front`
- `autoName(rand = Math.random): string` -> `wt/<adj>-<noun>-<nn>` (lists of ~40 words each)
- `slug(branch: string): string` (copy from `mods/worktree/main.js`)
- `worktreePath(home: string, repo: string, branch: string): string` -> `${home}/.herdr/worktrees/${repo}/${slug(branch)}`
- `prRef(text: string): {owner, repo, number, url} | null` (github.com `/<o>/<r>/pull/<n>` with any suffix, trimmed)
- `parseWorktrees(porcelain: string): {path, branch, main}[]` (skip `bare`/`prunable`)
- `findCheckout(list, branch): {path,...} | undefined`

- [ ] Step 1: write tests, including: `prRef("https://github.com/getlago/lago-front/pull/4571/files \n")` -> `{owner:"getlago",repo:"lago-front",number:4571,...}`; `prRef("https://example.com/x")` -> null; `autoName(() => 0)` matches `/^wt\/[a-z]+-[a-z]+-\d{2}$/`; `slug("feat/BIL-1 x")` -> `feat-BIL-1-x`; porcelain sample with a prunable block is skipped and first is `main:true`; `findCheckout` finds by branch.
- [ ] Step 2: run `node --test`; expect FAIL (module missing).
- [ ] Step 3: implement `lib.js`.
- [ ] Step 4: `node --test` PASS.
- [ ] Step 5: commit `feat(lago-bar): pure helpers for worktrees and PR URLs`.

### Task 3: Flows `mods/lago-bar/flows.js`

**Files:**
- Create: `mods/lago-bar/flows.js` (imports `herdr` + `./lib.js`)

**Interfaces:**
- Consumes: Task 2 helpers.
- Produces (all async, throw `Error` with a human message on failure):
  - `repoOf(folder): Promise<{main: string, name: string, common: string} | null>` (git common dir; `main` = folder holding `.git`)
  - `isFront(folder): Promise<boolean>` (cached per folder in a module-level-free Map passed in, or recomputed; keep cheap)
  - `createWorktree(repo, branch, {track?: boolean}): Promise<string /* path */>`; new branch from `origin/main` (fetch first, fallback `main`); `track` = existing remote branch: `git fetch origin <branch>` then `git worktree add <path> <branch>` (creates local tracking branch)
  - `openSpace(path, {fresh, work: {argv?, task?}}): Promise<void>`: if a space already shows `path` -> `space.select` (and if `work.argv`, `tab.new` there focused). Else via `herdr-app do space.new --folder <path>`: when `fresh && isFront(path)`: rename its tab `install`, `hc send <terminal> "pnpm install && exit\n"`, then `herdr-app do tab.new --space <id> --folder <path> [--argv ... --task ...]` focused. Otherwise just focus the new space, and if `work.argv`, run the agent in its first tab (`tab.new` + close the plain one is not needed: pass `--argv/--task` to `space.new`).
  - `newWorktree(folder)`: cmd-n. `repoOf` null -> `run("space.new")`. Else `createWorktree(repo, autoName())` then `openSpace(path, {fresh:true, work:{}})`.
  - `openPr(url, work)`: `prRef` null -> throw "Not a GitHub pull request URL". `gh pr view <url> --json headRefName,isCrossRepository,number,title` (cwd FRONT repo main); cross-repo -> throw "PR from a fork: not supported". Existing checkout (`findCheckout`) -> `openSpace(path,{fresh:false, work})`; else `createWorktree(repo, head, {track:true})` -> `openSpace(path,{fresh:true, work})`.

- [ ] Step 1: implement. No automated tests (flows need a live Herdr); they are exercised by the manual checks in Tasks 4 to 6.
- [ ] Step 2: `herdr-app check mods/lago-bar` passes and `node --test` still passes.
- [ ] Step 3: commit `feat(lago-bar): worktree and review flows`.

### Task 4: Keys + commands (cmd-n, cmd-shift-n, cmd-o, front detection)

**Files:**
- Modify: `keys.json` global: `"cmd-n": "lago-bar.new_worktree"`, `"cmd-shift-n": "space.new"`, `"cmd-o": "lago-bar.open_worktree"`.
- Modify: `mods/lago-bar/main.js`: in the bar part only (default props; the bar block is always shown), `cx.spawn` a `nextCommand()` loop: `new_worktree` -> `newWorktree(activeFolder)`, `open_worktree` -> `openOverlay({mod:"lago-bar", kind:"dialog", width:520, height:420, props:{part:"open", folder}})`. Errors -> `notify({level:"error"})`.
- Note: active folder = first pane cwd of the active space (same rule as `place()` in `mods/my-side/spaces.js`), else `space.folder`.
- Modify: `mods/lago-bar/main.js`: `part: "open"` dialog: `InputState` (placeholder `filter worktrees or paste a PR URL`), list from `parseWorktrees(git worktree list --porcelain)` filtered by text; Enter on a PR URL -> `openPr(url, {})`; Enter/click on a row -> `openPr`-less open: `openSpace(path,{fresh:false, work:{}})`. Errors inline.

- [ ] Step 1: implement; `herdr-app check mods/my-side` and `mods/lago-bar` pass.
- [ ] Step 2: manual: in front space, cmd-n -> new space `wt/...` nested under front, focused tab is a shell you can type in, `install` tab running `pnpm install`, closes itself on success. In `.herdr` space (non-front repo? it is not a repo) cmd-n -> plain new space. cmd-shift-n -> new space. cmd-o -> dialog lists front checkouts incl. `~/.t3/...`; paste an open PR URL -> worktree on its branch, opens. Paste same URL again -> focuses existing space.
- [ ] Step 3: `openPr` records the PR URL in `shared("lago.prLinks")[path]` (check with a PR opened via cmd-o).
- [ ] Step 4: commit `feat: cmd-n auto worktree, cmd-o open worktree or PR`.

### Task 5: Top bar `lago-bar`: review button + t3 icons

**Files:**
- Modify: `mods/lago-bar/main.js` (default part = bar)
- Create: `mods/lago-bar/{play,external,stop}.svg` (simple 16px stroke icons) or reuse `mods/workspace-chrome/*.svg` if suitable.

- [ ] Step 0: bar computes front membership of the active space folder itself (`isFront`, recomputed only when the active space id or its folder changes) and draws review + t3 items only in front; VS Code + PR buttons (Task 5b) always.
- [ ] Step 1: bar: right-aligned `h_flex`: text button `Spin a review`, then three 26px icon buttons (tooltips `Start front container (t3:up)`, `Open front in browser (t3:open)`, `Stop front container (t3:down)`). All stop mouse-down propagation (window_drag). Running state per button: spinner (`svg(...).spin(900)` with `mods/workspace-chrome/spinner.svg`), disabled while running. Each runs `exec("pnpm", ["run", script], {cwd: activeFolder, timeout})` (up: 600000, others 120000) and `notify` with last non-empty stdout line (success) or stderr tail (error).
- [ ] Step 2: review popup: `openOverlay({mod:"lago-bar", kind:"popup", width:360, height:56, at: <below button>, props:{part:"review"}})`; input focused on open, placeholder `paste the URL to review`; on change, if `prRef(text)` -> close and `openPr(url, {argv:["claude"], task:`/review ${url}`})`; invalid non-empty on Enter -> inline error.
- [ ] Step 3: `herdr-app check mods/lago-bar` passes; `herdr-app shot` shows the bar right of the tabs in a front space.
- [ ] Step 4: manual: t3:up from a worktree prints `http://localhost:50xx` toast; t3:open opens browser; t3:down stops. Spin a review with a real PR URL -> new space on PR branch, `install` tab in background, focused tab runs claude with `/review <url>`.
- [ ] Step 5: commit `feat(lago-bar): review popup and t3 container buttons`.

### Task 5b: VS Code + pull request buttons

**Files:**
- Modify: `mods/lago-bar/lib.js` (+ tests in `tests/lib.test.mjs`), `mods/lago-bar/flows.js`, `mods/lago-bar/main.js`

**Interfaces (Produces):**
- lib: `LINKED_REPOS = ["getlago/lago-front", "getlago/lago-api"]`; `mergePrs(lists: Pr[][], links: string[]): Pr[]` where `Pr = {url, number, title, state, isDraft, repo}`; dedupe by url, link-only URLs become `{url, number, repo, title: "", state: "UNKNOWN"}` via `prRef`; sort: `OPEN` first, then by number desc. `prLabel(pr): string` -> `front #4571 Title (open)` / `api #12 Title (merged)` (repo short = name minus `lago-`).
- flows: `prsFor(folder, branch): Promise<Pr[]>` (skip `main`/`master` for branch match; `gh pr list --repo <r> --head <branch> --state all --limit 5 --json number,title,url,state,isDraft` per repo in parallel; failures of one repo ignored), `openUrl(url)` -> `exec("open", [url])`, `openVsCode(folder)` -> `exec("code", [folder])`, fallback `exec("open", ["-a", "Visual Studio Code", folder])` on failure.

- [ ] Step 1: tests: `mergePrs` dedupes same url from link + branch match, puts OPEN before MERGED, includes a link-only PR; `prLabel` formats as above.
- [ ] Step 2: `node --test` FAIL, implement lib, PASS.
- [ ] Step 3: bar: two 26px icon buttons at the far right (after t3 icons): VS Code (tooltip `Open in VS Code`), PR (tooltip `Open pull request` / `N pull requests` / `No pull request for <branch>`, dimmed when none). PR list cached in the view keyed `folder|branch` for 60000 ms, refreshed on change of active space/branch (`spaces().find(s=>s.active).branch`). One PR: click opens it. Several: `openOverlay({mod:"lago-bar", kind:"popup", width:340, props:{part:"prs", prs}})` listing `prLabel` rows, click -> `openUrl` + close.
- [ ] Step 4: `herdr-app check mods/lago-bar` passes. Manual: in a worktree with a front PR, click opens browser on it; in a branch that also has a lago-api PR, popup lists both; in `.herdr` space, PR button dimmed, VS Code opens the folder.
- [ ] Step 5: commit `feat(lago-bar): VS Code and pull request buttons`.

### Task 6: Space cards, settle, archived section

**Files:**
- Create: `mods/my-side/lago.js` (no imports), test `tests/my-side.test.mjs`
- Create: `mods/my-side/archive.js` (imports `herdr`, `./lago.js`)
- Modify: `mods/my-side/spaces.js` (`check()`, `row()`, `rows()`/`grouped()`)

**Interfaces (Produces):**
- lago.js: `FRONT_MAIN = "/Users/alexandremonjol/Developer/work/lago/front"`; `parseShortstat(out): {ins, del, files}` (zeros on empty); `isUnder(path, dir): boolean`; `statusLabel(status): {text, tone}` (`working`->`working`, `blocked`->`needs you`, `done`->`done`, `idle`->`idle`, null->`no agent`; tone = theme key `working`/`blocked`/`done`/`idle`/`dim`); `cleanSummary(archived, herdrWorktreesDir): {deletable, listOnly, dirtyCount}` (Entry = archive record incl. `dirty`, `linked`); `ago(ms, now): string` (`5m`, `2h`, `3d`).
- archive.js: `archive(space, info)` (`info` = card git info incl. `branch`, `dirty`, `linked`, `repoMain`): if front worktree (git common dir of folder == `FRONT_MAIN/.git` and linked): `exec("pnpm", ["run","t3:down"], {cwd: folder, timeout:120000})`, failure -> `notify` warning, continue. Push `{id, name, folder, branch, repoMain, linked, dirty, color: shared("space.colors")?.[id], at: Date.now()}` to `shared("lago.archived")`; `run("space.close", {id, confirmed: true})`. `restore(entry)`: `run("space.new", {folder})`, remove entry. `clean()`: per `cleanSummary`: `git worktree remove --force <path>` (cwd `repoMain`); list-only entries dropped; returns `{removed, failed}`.

- [ ] Step 0: tests for lago.js: `parseShortstat(" 3 files changed, 142 insertions(+), 38 deletions(-)")` -> `{files:3,ins:142,del:38}`; `parseShortstat(" 1 file changed, 2 insertions(+)")` -> `{files:1,ins:2,del:0}`; `parseShortstat("")` zeros; `isUnder("/a/b/c","/a/b")` true, `isUnder("/a/bc","/a/b")` false; `cleanSummary` puts `~/.herdr/worktrees/...` linked entries in `deletable`, `~/.t3/...` and non-linked (main checkout) entries in `listOnly`, counts dirty deletable; `statusLabel(null).text === "no agent"`. Run FAIL, implement, PASS.

- [ ] Step 1: `check()`: also run `git diff --shortstat origin/main...HEAD` and `git status --porcelain` (count lines) in the same pass (use `both()` / extra `Promise.all`), store `diff: parseShortstat(...)`, `dirty: n` on the info object.
- [ ] Step 2: `row()` becomes a 2-line card (h ~46, worktree rows indented as today): line 1 = mark + branch (main checkout: space name) left, `+ins -del` right (`t.ansi2`/`t.ansi1`, hidden when both 0); line 2 = status dot + `statusLabel(w.status).text` + program name of the space's first agent (`agents().find(a => a.space === w.id)?.program.name`) left, `↑a ↓b` and `n dirty` right (hidden when 0). Keep click/drag/right-click behavior.
- [ ] Step 3: hover settle button: absolute right, visible only on hover (`.group()`/`group_hover` from gpui-kit, or track hovered id via `on_hover`), icon `archive`-like, tooltip `Settle (archive)`. Click (stop propagation): if `w.status` is `working` or `blocked`, open `confirm` mod dialog (read `mods/confirm/main.js` for its props) with text `An agent is still running in <name>. Archive it anyway? Its terminals will end.`; on confirm or directly otherwise -> `archive(w, git)`.
- [ ] Step 4: archived section appended after spaces rows: header `Archived N` with chevron (fold state in localStorage `lago.archived.open`, default closed) and `Clean` text button (confirm: `Delete N worktree folders from disk? Branches stay. M have uncommitted changes.`); rows: branch + relative time (`2h`), click -> `restore`. Hidden when list empty.
- [ ] Step 5: `herdr-app check mods/my-side` passes; `herdr-app shot` review; narrow rail still renders (compact unchanged).
- [ ] Step 6: manual: settle an idle worktree -> disappears, appears in Archived, its t3 container gone (`docker ps`); settle a working one -> confirm first. Restore -> space back. Clean -> folder gone from `~/.herdr/worktrees`, branch still in `git branch`.
- [ ] Step 6b (owner decision A): auto-archive vanished worktree spaces. SpaceList remembers, per local space id, its last known `{name, folder, branch, linked, repoMain, dirty, color}` (from the git check). When a remembered local space (machine null) disappears from `spaces()` and it was a linked worktree and was not just archived by settle (keep a `settling` id set), push an archive entry (same shape as `archive()`), and if its folder is a front worktree run `pnpm run t3:down` there (failure -> notify warning). Guards: only when `machines()` local layout is "ready" before and after; ignore the first render after init (no remembered state); never for main checkouts. Put the detection in a pure helper `vanished(prevMap, currentIds, settling): Entry[]` in lago.js with tests (removed linked one -> entry; removed main checkout -> none; settled id -> none).
- [ ] Step 7: commit `feat(my-side): two-line space cards with settle and archived list`.

### Task 7: AGENTS.local.md + publish config

**Files:**
- Create: `AGENTS.local.md`: setup notes (personal layout `my-main`, mods `my-side`/`lago-bar`, theme, keys changed), and the rule: "After changing anything in this folder, commit and push to `github.com/ansmonjol/herdr-config` (public: never commit secrets, tokens or state files)."

- [ ] Step 1: write file; `git status` clean except it; commit `docs: agent notes for this Herdr setup`.
- [ ] Step 2: check no secret-looking strings: `git grep -nIE '(gho_|ghp_|sk-|token|password)'` returns nothing meaningful.
- [ ] Step 3: ask owner for go-ahead, then `gh repo create ansmonjol/herdr-config --public --source . --push`.
- [ ] Step 4: verify `gh repo view ansmonjol/herdr-config --json url,visibility`.

### Task 5c: Instant feedback while a worktree is being created (owner request)

**Files:**
- Modify: `mods/lago-bar/flows.js`, `mods/lago-bar/bar.js`

**Interfaces:**
- flows.js: `createWorktree` fetch becomes `git fetch --no-tags origin <ref>` with `timeout: 10000` (failure or timeout tolerated, use last-known `origin/<ref>`; for track mode, if fetch fails and `origin/<branch>` doesn't exist, throw). Long flows report progress through shared state: `setShared("lago.pending", {label, at})` at start, `setShared("lago.pending", null)` in `finally`. Applies to `newWorktree` (label `Creating <branch>`), `openPr` when it must create a checkout (label `Checking out <branch>`; set before `gh pr view` as `Opening PR #<n>`, then update).
- bar.js: when `shared("lago.pending")` is set, render a pill at the left of the bar items (all spaces): spinner `svg("mods/workspace-chrome/spinner.svg").spin(900)` + label truncated, `theme().accent` tinted text, tooltip with full label. Also `notify({title: label + "...", level: "info", timeout: 4000})` at start from the command handler, so feedback is immediate even when the sidebar/bar is far from the eye.

- [ ] Step 1: implement; the pill must appear in the same frame the key is handled (set shared state synchronously before any await).
- [ ] Step 2: `herdr-app check mods/lago-bar`, `node --test`, `herdr-app status` errors []; screenshot with `lago.pending` set manually is not possible from shell, so verify by reading code + owner test.
- [ ] Step 3: commit `feat(lago-bar): instant feedback while creating worktrees`.

### Task 5d: lago-bar shrinks to its content (owner request)

**Files:** Modify `mods/lago-bar/bar.js`.

- The bar computes the width its visible items need (pending pill if any, front-only review + 3 t3 buttons when front, VS Code + PR always, gaps, right padding) from constants it already uses, and when that width differs from the `lago-bar` block's current px (`layout()` node `lago-bar` `size.px`), runs `run("layout.resize", {id: "lago-bar", px})` once per change (no loops: compare first). Outside front this must leave only VS Code + PR, no blank area.
- If `layout.resize` on a non-resizable row child is refused, report it; fallback: measure via `.on_size_change` of an inner `h_flex` without `flex_1`.
- Verify: `herdr-app check mods/lago-bar`, `herdr-app status` errors [], screenshots in a front and a non-front space (switch back to the originally active space).
- Commit `feat(lago-bar): shrink block to its content`.

### Task 5e: Fix Spin a review hang + cmd-r (owner bug report)

Root cause (controller): `review.js` dismisses its popup, then `cx.spawn`s `openPr` in the popup's own copy. Herdr cancels a copy's tasks when its overlay closes, so the flow dies after its first await, leaving the pending pill and creating nothing.

**Files:** Modify `mods/lago-bar/review.js`, `mods/lago-bar/bar.js`, `keys.json`.

- Long flows run only in the Bar copy (layout block, lives as long as the layout). The popup hands off through shared state: `setShared("lago.request", {op: "review", url, at: Date.now()})` then dismisses. Bar consumes requests in render: if `shared("lago.request")` is set and its `at` is newer than the last one handled (remember on instance), clear it (`setShared("lago.request", null)`) and `cx.spawn` `openPr(url, {argv: ["claude"], task: "/review <url>"})` with errors -> notify. Requests older than 60000 ms are dropped.
- Audit `open.js` (cmd-o dialog) for the same bug: it must not dismiss before the awaited flow finishes; if it does, route it through the same request (`op: "open-pr"` / `op: "open-path"`).
- `keys.json` global: `"cmd-r": "lago-bar.review"`; Bar's nextCommand loop handles `review` by opening the review popup as a centered `kind: "dialog"` (width 360, height 56), only when the active space is front (else notify info `Spin a review works in the front repo`).
- Verify: `herdr-app check mods/lago-bar`, `node --test`, `herdr-app status` errors []; owner retests.
- Commit `fix(lago-bar): run review flow in the bar, add cmd-r`.
