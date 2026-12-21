// Workspace spaces adapted from Herdr's shipped spaces mod. Worktrees sit under their checkout,
// grouped by machine when more than one is known. Each space is a two-line card: branch
// and diff vs origin/main, then agent status, ahead/behind and uncommitted files. Click to
// switch, right-click for its menu, drag to reorder, hover to settle (archive). Archived
// spaces are listed last: click to restore, Clean deletes their worktree folders.

import { div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { spaces, machines, panes, agents, run, openOverlay, exec, hc, shared, setShared, watchFolder, window, checking, layoutOptions, nextCommand, notify } from "herdr";
import { parseShortstat, countLines, statusLabel, cleanSummary, ago, vanished, repoMainOf, inUse, spaceGit, gitMark, readMarks } from "./lago.js";
import { archive, archived, clean, herdrWorktrees, isFrontWorktree, record, restore, stopContainer } from "./archive.js";

// Where a space is now: its first terminal's live folder, else where it was made.
// `ps`: panes(), read once by the caller (each read copies every pane).
export function place(s, ps) {
  const tabs = new Set((s.tabs ?? []).map((c) => c.id));
  return ps.find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s.folder;
}

function spaceLocations(sp, ps) {
  const spaceByTab = new Map();
  const cwdBySpace = new Map();
  for (const s of sp) for (const tab of s.tabs ?? []) spaceByTab.set(tab.id, s.id);
  // Pane order decides the first live folder, even for a space with multiple tabs.
  for (const pane of ps) {
    const id = spaceByTab.get(pane.tab);
    if (id && pane.cwd && !cwdBySpace.has(id)) cwdBySpace.set(id, pane.cwd);
  }
  const locations = sp.map(s => {
    const machine = s.machine ?? null;
    const cwd = cwdBySpace.get(s.id) ?? s.folder;
    // live: a terminal told its folder (else it's where the space was made).
    return { machine, cwd, key: JSON.stringify([machine, cwd]), live: cwdBySpace.has(s.id) };
  });
  return { spaceByTab, locations };
}
const RAIL_CELL = 32;
const railCell = (el) => h_flex().flex_none().justify_center().child(el);
const base = (path) => path.replace(/\/+$/, "").split("/").pop();
// A repo's name from its git folder: the folder holding .git, a bare repo's own
// name, or the folder holding a hidden bare repo (<project>/.bare).
const repoName = (common) => {
  if (common.endsWith("/.git")) return base(common.slice(0, -5));
  const own = base(common);
  return own === ".bare" ? base(common.slice(0, -own.length - 1)) : own.replace(/\.git$/, "");
};
// Changes made outside Herdr (an editor's save, a commit in another app): looked
// for this often, in repos the list shows, while the window is in front.
const FALLBACK = 60000;
// Places looked at together (three git runs, then two, each; four here). All at once, a few hundred spaces
// run out of the app's open files (256 when started from the Dock on macOS) or
// past a machine core's 16 running execs, and those spaces wait for FALLBACK.
const AT_ONCE = 6;
// Lago's two repos: a worktree in one points at the same branch's worktree in the other.
const TWIN = { api: "front", front: "api" };
// Where each space's git mark (see `last`) is kept across reloads.
const MARKS = "lago.space.git";

// All runs, finished: a place isn't done while one of its runs still holds a slot.
async function both(...runs) {
  const done = await Promise.allSettled(runs);
  const failed = done.find((d) => d.status === "rejected");
  if (failed) throw failed.reason;
  return done.map((d) => d.value);
}

export const PALETTE = [
  ["ansi6", "Cyan"], ["ansi3", "Yellow"], ["ansi4", "Blue"],
  ["ansi5", "Magenta"], ["ansi2", "Green"], ["ansi1", "Red"],
];
export const DEFAULT_COLOR = PALETTE[0][0];
// A colored square with the space's first letter, or its leading emoji. Theme colors can be
// too pale under a letter, so color names map to one strong color per hue, light and dark alike.
const STRONG = { ansi6: "#1b8a7e", ansi3: "#c8653a", ansi4: "#3f74d9", ansi5: "#7461e0", ansi2: "#2f8f55", ansi1: "#c24f84" };
const lettersOn = () => layoutOptions().space_marks === "letter";
// The color a space shows: the swatches in its menu use the same one.
export const markFill = (t, color) => lettersOn() && STRONG[color ?? DEFAULT_COLOR] || colorFill(t, color);
const luminance = hex => {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(c => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const letterMark = (name, fill, size, text) => h_flex().size(size).flex_none().rounded(5).bg(fill)
  .items_center().justify_center().text_size(text).font_bold()
  // White on the strong colors; on a custom color, whichever of white or near-black reads better.
  .text_color(/^#[0-9a-f]{6}$/i.test(fill) && !Object.values(STRONG).includes(fill) && luminance(fill) > 0.18 ? "#1b1b1b" : "#ffffff")
  .child(EMOJI.exec(name)?.[0] ?? ([...name][0]?.toUpperCase() ?? "?"));

const colorFill = (t, color) => typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color)
  ? color : t[color ?? DEFAULT_COLOR] ?? t[DEFAULT_COLOR];

// Keep the whole leading emoji in the avatar (same rule in spaces and picker).
// Newer pictographs such as 🖥 may be drawn as emoji without VS16. A trailing
// selector, modifier or joiner can signal that we matched only part of a glyph.
const EMOJI = /^(?:[#*0-9]\uFE0F?\u20E3|\p{Regional_Indicator}{2}|(?:\p{Emoji_Presentation}|(?=[\u{1F000}-\u{1FFFF}])\p{Extended_Pictographic}|\p{Extended_Pictographic}(?=\uFE0F)|\p{Emoji_Modifier_Base}(?=\p{Emoji_Modifier}))\uFE0F?[\p{Emoji_Modifier}\u{E0020}-\u{E007F}]*(?:\u200D\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?)*)(?![\p{Grapheme_Extend}\p{Emoji_Modifier}\u200D])/u;

// A space speaks up only when something in it needs you.
function glyph(status) {
  return status === "blocked" || status === "done" ? "●" : "·";
}

function tone(t, status) {
  return t[status] ?? t.unknown;
}

export async function coreMachines() {
  const result = await hc(["machine", "ls", "--json"]);
  return result.code === 0 ? (JSON.parse(result.stdout).machines ?? []).filter(m => !m.temporary) : null;
}

export class SpaceList {
  constructor(cx, persist) {
    this.persist = persist;
    this.git = {}; // location key -> { name, branch, ahead, behind, repo, linked }, null: not a repo
    this.checked = {}; // location key -> when it was last looked at
    this.unsure = new Set(); // locations git couldn't answer for (a machine away)
    this.health = new Map(); // [on, common dir] -> { at, main, trap } (see repoHealth)
    this.pairs = new Map(); // "repo name\nbranch" -> { w, g }: finds a worktree's api/front twin
    this.pending = new Set(); // locations to look at next
    this.busy = {}; // pane -> an agent working or a program in front of its shell
    this.ready = {}; // machine -> its layout was readable at the last look
    this.at = {}; // space -> its location key at the last look
    // Space -> the git its card last nested by, kept while its place's git is not known
    // yet (a cd, a reload), so a worktree stays under its repo. Seeded from the last run.
    let stored = null;
    try { stored = localStorage.getItem(MARKS); } catch {}
    this.last = readMarks(stored);
    this.marks = JSON.stringify(this.last);
    this.watching = new Map(); // local repos' pending folder watches
    // Spaces made while this runs wait (at most a moment) for their git, so a
    // worktree appears under its repo instead of jumping there.
    this.shown = new Set(spaces().map((s) => s.id));
    this.born = {};
    this.pressed = null;
    this.over = null;
    this.activeAt = -1; // the active space's place among the list's children (headers and rows), -1 when not drawn
    this.machines = [];
    this.machinesLoaded = false;
    try {
      this.reconnecting = JSON.parse(localStorage.getItem("machines.reconnecting") ?? "{}");
      if (!this.reconnecting || typeof this.reconnecting !== "object" || Array.isArray(this.reconnecting)) this.reconnecting = {};
      for (const state of Object.values(this.reconnecting)) state.busy = false;
    } catch { this.reconnecting = {}; }
    try { this.folded = new Set(JSON.parse(localStorage.getItem("machines.folded") ?? "[]")); } catch { this.folded = new Set(); }
    this.hovered = null; // the card under the pointer: it shows the settle button
    this.known = new Map(); // local space -> its last card info, to archive a worktree space that goes
    this.settling = new Set(); // spaces a settle is closing: archived already
    this.localReady = false; // this computer's layout was readable at the last look
    try { this.archOpen = JSON.parse(localStorage.getItem("lago.archived.open") ?? "false") === true; } catch { this.archOpen = false; }
    this.docker = new Map(); // local bind-mount source -> names of running containers using it
    if (checking()) return;
    this.listen(cx);
    this.refreshMachines(cx);
    // Running containers by their bind mounts: one `docker ps` for every card.
    this.refreshDocker(cx);
    cx.timer.every(5000, cx => { if (window()?.visible) this.refreshDocker(cx); });
    cx.timer.every(15000, cx => { if (window()?.visible) this.refreshMachines(cx); });
    // Refresh only when the refs could have changed (see `due`).
    cx.timer.every(250, cx => { if (window()?.visible) this.checkNew(cx); });
  }

  // Docker stopped or missing: no containers. Redraws only when the set changes.
  refreshDocker(cx) {
    if (this.dockerBusy) return;
    this.dockerBusy = true;
    cx.spawn(async (cx) => {
      const next = new Map();
      try {
        const r = await exec("docker", ["ps", "--no-trunc", "--format", "{{.Names}}\t{{.Mounts}}"], { timeout: 5000 });
        if (r.code === 0) for (const line of r.stdout.split("\n")) {
          const [name, mounts] = line.split("\t");
          if (!name || !mounts) continue;
          for (const m of mounts.split(",")) if (m.startsWith("/")) next.set(m, [...(next.get(m) ?? []), name]);
        }
      } catch {}
      this.dockerBusy = false;
      const key = JSON.stringify([...next].sort());
      if (key === this.dockerKey) return;
      this.dockerKey = key;
      this.docker = next;
      cx.notify();
    });
  }

  // Running containers that mount this checkout (or a folder inside it).
  containersAt(top) {
    if (!top) return [];
    const out = new Set();
    for (const [m, names] of this.docker) if (m === top || m.startsWith(top + "/")) for (const n of names) out.add(n);
    return [...out];
  }

  save(key, value) {
    if (this.persist) localStorage.setItem(key, JSON.stringify(value));
  }

  checkNew(cx) {
    const now = Date.now();
    const sp = spaces(), ms = machines();
    for (const s of sp) if (!this.shown.has(s.id)) this.born[s.id] ??= now;
    const due = this.due(now, sp, panes(), ms);
    this.trackGone(sp, ms, cx);
    if (due.size) this.refreshGit(due, cx);
    const ghostChanged = this.trackGhost(now);
    if (ghostChanged || sp.some((s) => !this.shown.has(s.id)) || this.orderingDue(now, ms)) cx.notify();
  }

  // A cmd-n / cmd-o space before it exists: lago-bar puts { key, branch, repoMain, path?, status? }
  // in shared "lago.pending".ghost (cmd-o learns branch and path after `gh pr view`, so they
  // can change under the same key). The card stays until the space's own card is listed
  // (withGhost drops it), or 3 s after the flow ends without one (it failed).
  trackGhost(now) {
    const pending = shared("lago.pending");
    const next = pending?.ghost ?? null;
    const was = this.ghost;
    // Per flow (pending.at), so opening the same PR again later shows a card again.
    const key = next ? `${pending.at}|${next.key ?? next.path}` : null;
    if (key) {
      // Not again once its real card took over (this.ghostDone, set by withGhost).
      const text = JSON.stringify(next);
      if (key !== this.ghostDone && (was?.text !== text || !was.live)) this.ghost = { ...next, key, text, live: true };
    } else if (was?.live) {
      this.ghost = { ...was, live: false, until: now + 3000 };
    } else if (was && now > was.until) {
      this.ghost = null;
    }
    return this.ghost !== was;
  }

  // Puts the ghost card after its repo's cards (local), or last among local ones.
  withGhost(rows) {
    const g = this.ghost;
    if (!g) return rows;
    const here = (p) => Boolean(g.path && p) && p.replace(/\/+$/, "") === g.path;
    if (rows.some((r) => here(r.g?.top) || here(r.w.folder))) {
      this.ghostDone = g.key;
      this.ghost = null;
      return rows;
    }
    const local = (r) => (r.w.machine ?? null) === null;
    // Nested (indented) only when the repo's main checkout is listed, like real worktree cards.
    const tree = rows.some((r) => local(r) && r.g && !r.g.linked && r.g.repoMain === g.repoMain);
    let at = -1;
    rows.forEach((r, i) => {
      if (!local(r)) return;
      if (!tree || r.g?.repoMain === g.repoMain) at = i;
    });
    const ghost = { ghost: g, tree, w: { id: "ghost", active: false, machine: null } };
    return [...rows.slice(0, at + 1), ghost, ...rows.slice(at + 1)];
  }

  ghostRow(g, tree, t, collapsed) {
    if (collapsed) {
      return railCell(h_flex().id("space-ghost").w(RAIL_CELL).h(26).rounded(6).justify_center().items_center()
        .text_color(t.dim).tooltip(`${g.status ?? "Creating worktree…"} ${g.branch}`).child("…"));
    }
    return v_flex().id("space-ghost").px(8).h(46).flex_none().gap(3).justify_center().rounded(7).opacity(0.7)
      .tooltip(g.path ?? g.branch)
      .child(h_flex().gap(9).items_center()
        .when(tree, (el) => el.pl(22))
        .child(svg("mods/workspace-chrome/branch.svg").size(13).flex_none().text_color(t.dim))
        .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(g.branch)))
      .child(h_flex().pl(tree ? 22 + 13 + 9 : 15 + 9).gap(5).items_center().text_size(11.5).text_color(t.dim)
        .child(div().size(6).rounded(3).flex_none().bg(t.dim))
        .child(div().flex_none().child(g.status ?? "Creating worktree…")));
  }

  // The confirm dialog can only run a command: it runs `my-side.settle` (the space
  // waits in shared "my-side.settle") or `my-side.clean`.
  listen(cx) {
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "settle") {
          const req = shared("my-side.settle");
          if (!req) continue;
          setShared("my-side.settle", null);
          if (Date.now() - (req.at ?? 0) < 600000) this.settleNow(req.id, cx);
        } else if (c === "clean") {
          cx.spawn(async () => {
            try {
              const { removed, failed, busy, kept: dirty } = await clean(() => this.liveFolders());
              const kept = [dirty ? `${dirty} kept (uncommitted changes)` : "", failed ? `${failed} failed` : "", busy ? `${busy} open in a space` : ""].filter(Boolean).join(", ");
              notify({ title: kept ? "Clean: some folders stayed" : "Clean done", body: `${removed} worktree folder${removed === 1 ? "" : "s"} deleted${kept ? `; ${kept} (still listed)` : ""}. Branches stay.`, level: kept ? "warning" : "success" });
            } catch (e) {
              notify({ title: "Clean failed", body: String(e?.message ?? e), level: "error" });
            }
          });
        }
        cx.notify();
      }
    });
  }

  // A remembered local worktree space that is gone (cmd-w on its last tab, space close)
  // and was not settled: archived, its front container stopped. Only while this
  // computer's layout reads "ready" both times, so a reload never looks like closes.
  trackGone(sp, ms, cx) {
    const ready = ms.find((m) => (m.name ?? null) === null)?.layout === "ready";
    if (ready && this.localReady) {
      const ids = new Set(sp.map((s) => s.id));
      const live = this.liveFolders(sp);
      for (const e of vanished(this.known, ids, this.settling)) {
        if (inUse(e.folder, live)) continue; // another space still works there
        const front = this.known.get(e.id)?.front;
        record(e);
        if (front) cx.spawn(async () => { await stopContainer(e.folder); });
      }
      for (const id of [...this.known.keys()]) if (!ids.has(id)) this.known.delete(id);
      for (const id of [...this.settling]) if (!ids.has(id)) this.settling.delete(id);
    }
    this.localReady = ready;
    if (!ready) return;
    const colors = shared("space.colors") ?? {};
    for (const s of sp) {
      const g = s.machine ? null : this.git[this.at[s.id]];
      if (!g) continue;
      this.known.set(s.id, { name: s.name, folder: g.top || s.folder, branch: g.branch, linked: g.linked, repoMain: g.repoMain, dirty: g.dirty, color: colors[s.id], front: isFrontWorktree(g) });
    }
  }

  // Where the local spaces are: made and now (first terminal's folder).
  liveFolders(sp = spaces()) {
    const ps = panes();
    return sp.filter((s) => !s.machine).flatMap((s) => [s.folder, place(s, ps)]).filter(Boolean);
  }

  // Settle button: asks first while an agent works or waits on you there.
  settle(w, cx) {
    const live = w.status === "working" || w.status === "blocked"
      || agents().some((a) => a.space === w.id && (a.status === "working" || a.status === "blocked"));
    if (!live) { this.settleNow(w.id, cx); return; }
    setShared("my-side.settle", { id: w.id, at: Date.now() });
    openOverlay({ mod: "confirm", kind: "dialog", width: 420, height: 168, props: {
      title: "Settle space?",
      detail: `An agent is still running in ${w.name}. Archive it anyway? Its terminals will end.`,
      command: { name: "my-side.settle" },
    } });
  }

  settleNow(id, cx) {
    const s = spaces().find((x) => x.id === id);
    if (!s) return;
    const g = s.machine ? null : this.git[this.at[id]] ?? null;
    this.settling.add(id);
    if (this.hovered === id) this.hovered = null;
    cx.spawn(async () => {
      try { await archive(s, g, this.liveFolders(spaces().filter((x) => x.id !== id))); } catch (e) { notify({ title: "Settle failed", body: String(e?.message ?? e), level: "error" }); }
    });
  }

  askClean() {
    const { deletable, listOnly } = cleanSummary(archived(), herdrWorktrees());
    const n = deletable.length;
    const detail = n
      ? `Try to delete ${n} worktree folder${n === 1 ? "" : "s"} from disk? Branches stay. Worktrees with uncommitted changes or a detached HEAD are kept. List-only entries are just removed from the list.`
      : `No worktree folders to delete.${listOnly.length ? " List-only entries are just removed from the list." : ""}`;
    openOverlay({ mod: "confirm", kind: "dialog", width: 420, height: 168, props: {
      title: "Clean archived worktrees?",
      detail,
      command: { name: "my-side.clean" },
    } });
  }

  // Places whose git could have changed: new ones (a new space, a cd), where a
  // command or an agent's turn just ended (a checkout, a commit, edits), those on
  // a machine that is back, and repos in view whose fallback is due.
  due(now, sp, ps, ms) {
    // Moved there: what it knew of that place may be old.
    const { spaceByTab, locations } = spaceLocations(sp, ps);
    const at = Object.fromEntries(sp.map((s, i) => [s.id, locations[i].key]));
    const placeByKey = new Map();
    for (const loc of locations) if (loc.cwd) placeByKey.set(loc.key, loc.machine);
    const keys = new Set(placeByKey.keys());
    for (const k of Object.keys(this.git)) if (!keys.has(k)) {
      delete this.git[k];
      delete this.checked[k];
      this.unsure.delete(k);
    }
    const repos = new Set(Object.values(this.git).filter(Boolean).map((g) => g.repo));
    for (const [repo, pending] of this.watching) if (!repos.has(JSON.stringify([null, repo]))) {
      this.watching.delete(repo);
      pending.cancel();
    }
    const due = new Set([...keys].filter((k) => !(k in this.git)));
    for (const [id, k] of Object.entries(at)) if (this.at[id] && this.at[id] !== k && keys.has(k)) due.add(k);
    this.at = at;
    const busy = {};
    for (const p of ps) {
      const space = spaceByTab.get(p.tab);
      if (!p.terminal || !space) continue;
      busy[p.pane] = p.status === "working" || !(p.program?.shell || p.program?.agent);
      if (this.busy[p.pane] && !busy[p.pane]) this.sameRepo(at[space], keys).forEach((k) => due.add(k));
    }
    this.busy = busy;
    const returned = new Set();
    for (const m of ms) {
      const ready = m.layout === "ready";
      if (ready && this.ready[m.name] === false) returned.add(m.name);
      this.ready[m.name] = ready;
    }
    const active = window()?.active;
    for (const [key, machine] of placeByKey) {
      if (returned.has(machine)) due.add(key);
      if (active && (this.git[key] || this.unsure.has(key)) && !this.folded.has(machine)
        && now - (this.checked[key] ?? 0) > FALLBACK) due.add(key);
    }
    return due;
  }

  // `key` and the other places in its repo (a commit there moves their ahead/behind).
  sameRepo(key, keys) {
    const repo = this.git[key]?.repo;
    return [key, ...(repo ? [...keys].filter((k) => this.git[k]?.repo === repo) : [])];
  }

  refreshMachines(cx) {
    cx.spawn(async cx => {
      try {
        const known = await coreMachines();
        if (known) {
          this.machines = known;
          this.machinesLoaded = true;
          // Another version may have re-paired the machine while this store was inactive.
          let repaired = false;
          for (const machine of known) {
            if (machine.state !== "connected" || !Object.hasOwn(this.reconnecting, machine.name)) continue;
            if (this.reconnecting[machine.name].busy) continue;
            delete this.reconnecting[machine.name];
            repaired = true;
          }
          if (repaired) this.save("machines.reconnecting", this.reconnecting);
        }
      } catch {}
      cx.notify();
    });
  }

  rebuilt(machine) {
    return machine?.state === "unreachable" && /^a different core answers there \("[^"]+"\)$/.test(machine.why ?? "");
  }

  reconnect(machine, cx) {
    const name = machine.name;
    if (this.reconnecting[name]?.busy) return;
    const state = this.reconnecting[name] ??= { machine, removed: false };
    state.busy = true;
    state.error = null;
    this.save("machines.reconnecting", this.reconnecting);
    cx.notify();
    cx.spawn(async cx => {
      try {
        const ask = async args => {
          const r = await hc([...args, "--json"]);
          if (r.code !== 0) {
            let error;
            try { error = JSON.parse(r.stdout || r.stderr).error?.message; } catch {}
            throw new Error(error || r.stderr || r.stdout || "Couldn't connect.");
          }
        };
        if (!state.removed) {
          await ask(["machine", "rm", name]);
          state.removed = true;
          this.save("machines.reconnecting", this.reconnecting);
        }
        const args = ["machine", "add"];
        if (machine.via) args.push("--via", machine.target);
        else args.push(machine.target);
        args.push("--name", name);
        if (machine.session) args.push("--session", machine.session);
        if (machine.temporary) args.push("--temp");
        await ask(args);
        this.folded.delete(name);
        this.save("machines.folded", [...this.folded]);
        delete this.reconnecting[name];
      } catch (e) {
        state.error = String(e.message ?? e);
        state.busy = false;
      }
      this.save("machines.reconnecting", this.reconnecting);
      this.refreshMachines(cx);
      cx.notify();
    });
  }

  // One look at a time, each place once however often it was asked for meanwhile.
  refreshGit(keys, cx) {
    for (const k of keys) this.pending.add(k);
    if (this.refreshing) return;
    this.refreshing = true;
    cx.spawn(async (cx) => {
      while (this.pending.size) {
        const keys = [...this.pending];
        this.pending.clear();
        let next = 0;
        await Promise.all(Array.from({ length: Math.min(AT_ONCE, keys.length) }, async () => {
          while (next < keys.length) await this.check(keys[next++], cx);
        }));
      }
      this.refreshing = false;
      cx.notify();
    });
  }

  // A repo's main checkout and whether its shared config holds core.worktree. A submodule's
  // core.worktree is relative to its git dir; in the shared config every linked worktree
  // inherits it, resolved from <common>/worktrees/<name>, which lands inside the git dir.
  // It belongs in the main checkout's config.worktree. Looked at once a minute per repo.
  async repoHealth(repo, on) {
    const key = JSON.stringify([on, repo]);
    const was = this.health.get(key);
    if (was && Date.now() - was.at < 60000) return was;
    const [top, shared] = await both(
      exec("git", ["rev-parse", "--path-format=absolute", "--show-toplevel"], { cwd: repo, on }),
      exec("git", ["config", "--file", `${repo}/config`, "--get", "core.worktree"], { cwd: repo, on }),
    );
    const h = { at: Date.now(), main: top.code === 0 ? top.stdout.trim() || null : null, trap: shared.code === 0 && shared.stdout.trim() !== "" };
    this.health.set(key, h);
    return h;
  }

  // One place's git: branch, ahead/behind, its repo.
  async check(key, cx) {
    const [on, cwd] = JSON.parse(key);
    this.checked[key] = Date.now();
    try {
      // Ref reads first; separate reads: a folder name may itself contain a newline.
      // Local places then also run `git status`, which scans the worktree (see below).
      const [r, common, dir] = await both(
        exec("git", ["rev-parse", "--path-format=absolute", "--show-toplevel"], { cwd, on }),
        exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd, on }),
        exec("git", ["rev-parse", "--path-format=absolute", "--git-dir"], { cwd, on }),
      );
      if (r.code !== 0 || common.code !== 0 || dir.code !== 0) {
        // Only git's own "no" is remembered as no repo; anything else is asked again.
        if (!/not a git repository/i.test(r.code !== 0 ? r.stderr : common.stderr)) {
          this.unsure.add(key);
          this.git[key] ??= null;
        } else {
          this.git[key] = null;
          this.unsure.delete(key);
        }
        return;
      }
      // The repo's own .git folder names it. A linked worktree's git dir is
      // <common>/worktrees/<name>, so it differs from the common dir. A submodule's
      // top is not where its common dir sits either (<super>/.git/modules/<name>),
      // yet it is a main checkout: comparing git dir to common dir tells them apart.
      const top = r.stdout.replace(/\n$/, ""), repo = common.stdout.replace(/\n$/, "");
      const linked = dir.stdout.replace(/\n$/, "") !== repo;
      // A work tree inside a git dir means checkouts here write into git's own files
      // (what broke lago-api's .git/modules/api on 2026-12-09).
      const inGitDir = top === repo || top.includes("/.git/") || top.endsWith("/.git");
      const health = await this.repoHealth(repo, on).catch(() => null);
      // Refs first, shown at once: what nests the card must not wait for `git status`.
      const [branch, counts] = await both(
        exec("git", ["symbolic-ref", "-q", "HEAD"], { cwd, on }),
        exec("git", ["rev-list", "--left-right", "--count", "HEAD...@{upstream}"], { cwd, on }),
      );
      const name = repoName(repo);
      const [ahead, behind] = counts.code === 0 ? counts.stdout.trim().split(/\s+/).map(Number) : [0, 0];
      // Corners from an earlier look at this place stay until the new ones are in.
      const was = this.git[key];
      this.git[key] = { diff: was?.diff ?? { files: 0, ins: 0, del: 0 }, dirty: was?.dirty ?? 0,
        name, branch: branch.code === 0 ? branch.stdout.trim().replace(/^refs\/heads\//, "") : "(detached)", ahead, behind, repo: JSON.stringify([on, repo]), linked,
        on, top, common: repo, repoMain: health?.main || repoMainOf(repo),
        inGitDir, trap: Boolean(health?.trap) };
      this.unsure.delete(key);
      cx.notify();
      // Card corners: diff vs origin/main (committed work) and uncommitted files, for
      // local places only: a remote core runs at most 16 execs (see AT_ONCE).
      // --no-optional-locks: status must not rewrite the index, which the repo
      // watch would take as a change and check again.
      if (!on) {
        const [diff, status] = await both(
          exec("git", ["diff", "--shortstat", "origin/main...HEAD"], { cwd, on }),
          exec("git", ["--no-optional-locks", "status", "--porcelain"], { cwd, on }),
        );
        // Gone meanwhile (no space there now): leave it gone.
        if (this.git[key]) this.git[key] = { ...this.git[key],
          diff: parseShortstat(diff.code === 0 ? diff.stdout : ""), dirty: status.code === 0 ? countLines(status.stdout) : 0 };
        cx.notify();
      }
      if (!on) this.watch(repo, cx);
    } catch {
      // Couldn't ask (the machine is away): keep what it showed, look again later.
      this.git[key] ??= null;
      this.unsure.add(key);
    }
  }

  watch(repo, cx) {
    if (this.watching.has(repo)) return;
    const pending = watchFolder(repo);
    this.watching.set(repo, pending);
    cx.spawn(async (cx) => {
      let current = pending;
      try {
        for (;;) {
          await current;
          if (this.watching.get(repo) !== current) return;
          const mine = JSON.stringify([null, repo]);
          const keys = Object.keys(this.git).filter((k) => this.git[k]?.repo === mine);
          if (!keys.length) break;
          this.refreshGit(keys, cx);
          current = watchFolder(repo);
          this.watching.set(repo, current);
        }
      } catch {}
      if (this.watching.get(repo) === current) this.watching.delete(repo);
    });
  }

  menu(w) {
    openOverlay({ mod: "my-side", kind: "popup", width: 216, height: 260, props: { menu: "space", space: w.id } });
  }

  orderingDue(now, ms) {
    return this.ordering && now - this.ordering.at >= 1000
      && this.ordering.machines.every(name => ms.some(m => m.name === name && m.layout === "ready"));
  }

  // Spaces in order, each worktree space moved under its main checkout's.
  ordered(sp, ms) {
    const { locations } = spaceLocations(sp, panes());
    const now = Date.now();
    const list = sp.map((w, i) => {
      const { key, live } = locations[i];
      if (!this.shown.has(w.id) && (key in this.git || now - (this.born[w.id] ??= now) > 1500))
        this.shown.add(w.id);
      // Only a finished look saying "not a repo", where a terminal is, drops what it last showed.
      const done = this.git[key] === null && !this.unsure.has(key) && live;
      const g = spaceGit(this.git[key], done, this.last[w.id]);
      if (this.git[key]) this.last[w.id] = this.git[key];
      else if (done) delete this.last[w.id];
      return { w, i, g };
    });
    this.keepMarks(sp, ms);
    // Worktrees by repo name and branch: an api card finds the front card of the same branch.
    this.pairs = new Map(list.filter((r) => r.g?.linked && r.g.branch && !r.w.machine)
      .map((r) => [`${r.g.name}\n${r.g.branch}`, r]));
    const mains = new Set(list.filter((r) => r.g && !r.g.linked).map((r) => r.g.repo));
    const nested = (r) => r.g?.linked && mains.has(r.g.repo);
    const worktrees = new Map();
    for (const r of list) {
      if (!nested(r)) continue;
      if (!worktrees.has(r.g.repo)) worktrees.set(r.g.repo, []);
      worktrees.get(r.g.repo).push({ ...r, tree: true });
    }
    const out = [];
    const placed = new Set(); // repos whose worktrees are listed (under the first of its spaces)
    for (const r of list) {
      if (nested(r)) continue;
      out.push({ ...r, tree: false });
      if (!r.g || r.g.linked || placed.has(r.g.repo)) continue;
      placed.add(r.g.repo);
      for (const k of worktrees.get(r.g.repo) ?? []) out.push(k);
    }
    // Simulate the batch so later indexes include earlier moves. An attempted
    // write can lose a sync conflict: allow the echo to settle before retrying.
    const order = sp.map(w => w.id);
    const target = out.map(r => r.w.id);
    const key = JSON.stringify([order, target, ms]);
    if (order.every((id, i) => id === target[i])) {
      this.ordering = null;
    } else if (this.ordering?.key !== key || this.orderingDue(now, ms)) {
      const moved = new Set();
      this.ordering = { key, at: Date.now(), machines: [] };
      for (let i = 0; i < out.length; i++) {
        const from = order.indexOf(out[i].w.id);
        if (from === i) continue;
        run("space.move", { id: out[i].w.id, index: i + 1 });
        moved.add(out[i].w.machine ?? null);
        order.splice(i, 0, order.splice(from, 1)[0]);
      }
      this.ordering.machines = [...moved];
    }
    return out.filter(r => this.shown.has(r.w.id));
  }

  // Saves each space's git mark when one changed; drops gone spaces' once every machine is in.
  keepMarks(sp, ms) {
    if (this.allHere(sp, ms)) {
      const ids = new Set(sp.map((s) => s.id));
      for (const id of Object.keys(this.last)) if (!ids.has(id)) delete this.last[id];
    }
    const marks = {};
    for (const [id, g] of Object.entries(this.last)) {
      const m = gitMark(g);
      if (m) marks[id] = m;
    }
    const text = JSON.stringify(marks);
    if (text === this.marks) return;
    this.marks = text;
    if (this.persist) localStorage.setItem(MARKS, text);
  }

  // Every machine's layout is in: a space missing now is gone, not still loading.
  allHere(sp, ms) {
    return sp.length && this.machinesLoaded && ms.length && ms.every(m => m.layout === "ready")
      && this.machines.every(m => m.state === "connected" && ms.some(slot => slot.name === m.name));
  }

  // The rows, under a header per machine once one isn't this computer.
  grouped(t, collapsed, sp, ms, colors) {
    const rows = this.withGhost(this.ordered(sp, ms));
    const fromIndex = this.pressed === null ? -1 : sp.findIndex(s => s.id === this.pressed);
    const draw = r => {
      if (r.ghost) return this.ghostRow(r.ghost, r.tree, t, collapsed);
      const fill = markFill(t, colors[r.w.id]);
      return collapsed ? this.compact(r, t, fill) : this.row(r, t, fill, fromIndex, sp);
    };
    // Where the active space's row lands among the children this returns: the list scrolls by its direct
    // children, and machine headers, login notes and loading rows count too.
    this.activeAt = -1;
    let before = 0;
    const remote = [...new Set([...rows.map(r => r.w.machine).filter(Boolean), ...this.machines.map(m => m.name), ...Object.keys(this.reconnecting)])].sort();
    const loading = m => {
      const layout = ms.find(k => k.name === m)?.layout;
      return layout === "loading" || (!layout && this.machines.some(k => k.name === m && k.state === "connected"))
        || sp.some(s => (s.machine ?? null) === m && !this.shown.has(s.id));
    };
    const loadingRow = m => h_flex().id(`machine-loading-${m ?? "local"}`).h(28).flex_none().px(collapsed ? 0 : 8).items_center().when(collapsed, el => el.justify_center()).text_size(12).text_color(t.dim).child(collapsed ? "…" : "Loading…");
    if (!remote.length) {
      if (loading(null) && !rows.length) return [loadingRow(null)];
      this.activeAt = rows.findIndex(r => r.w.active);
      return rows.map(draw);
    }
    const machineNames = [null, ...remote];
    return machineNames.flatMap((m) => {
      const mine = rows.filter((r) => (r.w.machine ?? null) === m);
      const repair = this.reconnecting[m];
      const machine = this.machines.find(k => k.name === m) ?? repair?.machine;
      const connected = !m || machine?.state === "connected";
      const rebuilt = this.rebuilt(machine) || !!repair;
      const login = machine?.state === "needs_login" ? `hc machine login ${m}` : null;
      const folded = this.folded.has(m);
      const icon = svg(`mods/workspace-chrome/${m ? "server" : "monitor"}.svg`).size(13).flex_none();
      const badge = div().absolute().right(-3).bottom(-2).size(6).rounded(3).border_1().border_color(t.chrome).bg(connected ? t.ansi2 : t.dim);
      const head = h_flex().id(`machine-${m ?? "local"}`).h(26).flex_none().px(collapsed ? 0 : 8).gap(7).items_center().text_size(11).text_color(t.dim)
        .when(collapsed, el => el.mt(4).w(RAIL_CELL).justify_center().rounded(6).tooltip(login ? `${m} needs a login: run ${login}. Click for Copy.` : m ? `${m} · ${connected ? "connected" : (machine?.state ?? "asleep").replace(/_/g, " ")}` : "This computer"))
        .cursor_pointer().hover(s => s.bg(t.hover))
        .on_click((_e, cx) => {
          if (collapsed && login) { run("app.settings", { section: "machines" }); return; }
          folded ? this.folded.delete(m) : this.folded.add(m);
          this.save("machines.folded", [...this.folded]);
          cx.notify();
        })
        .when(machine?.keeps_running_after_logout === false, el => el.child(div().id(`machine-logout-${m}`)
          .flex_none().text_color(t.blocked).tooltip("Agents stop when you disconnect. Click for the fix.")
          .on_click((_e, cx) => { cx.stop_propagation(); openOverlay({ mod: "machine-add", kind: "dialog", width: 560 }); }).child("⚠")))
        .when(!collapsed, el => el.child(icon))
        .when(collapsed, el => el.child(div().relative().flex_none().child(icon).when(Boolean(m), el => el.child(badge))))
        .when(!collapsed, el => el.child(div().flex_1().truncate().child(m ?? "This computer"))
          .when(!connected && !rebuilt && !login, el => el.child(div().flex_none().child((machine?.state ?? "asleep").replace(/_/g, " "))))
          .when(rebuilt, el => el.child(h_flex().flex_none().gap(3).items_center()
            .child(div().max_w(140).truncate().child(repair?.error || "rebuilt ·"))
            .child(div().id(`machine-connect-${m}`).text_color(repair?.error ? t.blocked : t.muted)
              .hover(s => s.text_color(t.foreground))
              .tooltip(repair?.error || "This machine was rebuilt or replaced. Click to connect to the new one.")
              .on_click((_e, cx) => { cx.stop_propagation(); this.reconnect(machine, cx); })
              .child(repair?.busy ? "Connecting…" : "Connect"))))
          .when(connected, el => el.child(div().id(`machine-add-${m ?? "local"}`).flex_none().px(4).rounded(4).hover(s => s.bg(t.hover).text_color(t.foreground))
            .on_click((_e, cx) => { cx.stop_propagation(); run("space.new", { machine: m ?? "" }); }).child("+")))
          .child(div().size(6).rounded(3).flex_none().bg(connected ? t.ansi2 : t.dim))
          .child(svg(`mods/workspace-chrome/chevron-${folded ? "right" : "down"}.svg`).size(11).flex_none()));
      const empty = h_flex().id(`machine-new-${m ?? "local"}`).h(28).flex_none().px(collapsed ? 0 : 8).gap(7).items_center().rounded(7)
        .text_size(12).text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground))
        .on_click(() => run("space.new", { machine: m ?? "" }))
        .when(collapsed, el => el.w(RAIL_CELL).rounded(6).justify_center().tooltip(`New space on ${m ?? "this computer"}`)
          .child(h_flex().size(18).rounded(5).border_1().border_color(t.dim).items_center().justify_center()
            .child(svg("mods/workspace-chrome/plus.svg").size(10))))
        .when(!collapsed, el => el.child(svg("mods/workspace-chrome/plus.svg").size(12)).child("New space there"));
      if (!collapsed && rebuilt) { before += 1; return [head]; }
      const cell = collapsed ? railCell : (el) => el;
      const guidance = !collapsed && login ? [v_flex().px(8).pb(6).gap(3).flex_none()
        .child(div().text_size(11).text_color(t.blocked).child("needs a login: run"))
        .child(h_flex().gap(5).items_center()
          .child(div().flex_1().min_w(0).truncate().tooltip(login).text_size(11).text_color(t.muted).child(login))
          .child(div().id(`machine-login-copy-${m}`).flex_none().px(5).py(2).rounded(4)
            .text_size(11).text_color(t.foreground).bg(t.raised).cursor_pointer().hover(s => s.bg(t.hover))
            .on_click((_e, cx) => { cx.stop_propagation(); cx.write_to_clipboard(login); this.copiedLogin = login; cx.notify(); })
            .child(this.copiedLogin === login ? "Copied" : "Copy")))] : [];
      const items = [cell(head), ...guidance, ...(folded ? [] : mine.length ? mine.map(draw) : [loading(m) ? loadingRow(m) : cell(empty)])];
      const first = folded ? -1 : mine.findIndex(r => r.w.active);
      if (first >= 0) this.activeAt = before + 1 + guidance.length + first;
      before += items.length;
      return items;
    });
  }

  // A two-line card, four corners:
  //   mark  branch (a main checkout: its name)          +ins -del
  //         status dot, status, program           up/down, n dirty
  // Corners with nothing to say stay empty. Hover shows the settle button.
  row({ w, i, g, tree }, t, fill, fromIndex, sp) {
    const on = w.active;
    const emoji = EMOJI.exec(w.name)?.[0];
    const letters = lettersOn();
    const name = emoji && !tree ? w.name.slice(emoji.length).trimStart() : w.name;
    // A renamed space shows "name - branch"; otherwise a worktree shows its branch.
    const branch = g?.branch && g.branch !== name ? g.branch : null;
    const title = w.named ? [name, branch].filter(Boolean).join(" - ") : g?.linked && g.branch ? g.branch : name;
    const where = g ? [w.named ? name : null, g.name, g.branch].filter(Boolean).join(" · ") : (w.folder || w.name);
    const label = statusLabel(w.status);
    const tone = t[label.tone] ?? t.dim;
    const program = this.programs?.get(w.id);
    // Diff vs origin/main says something only for a worktree's branch.
    const diff = g?.linked && g.diff ? g.diff : { ins: 0, del: 0 };
    const sync = Boolean(g && (g.ahead > 0 || g.behind > 0));
    const dirty = g?.dirty ?? 0;
    // The second line starts under the first one's text: indent, mark, gap.
    const lead = tree ? 22 + 13 + 9 : (letters ? 18 : 15) + 9;
    const hovered = this.hovered === w.id && this.pressed === null;
    const containers = w.machine ? [] : this.containersAt(g?.top);
    // The same branch's worktree in the other Lago repo (api <-> front), when it has a space.
    const twinRepo = g?.linked && g.branch ? TWIN[g.name] : null;
    const twin = twinRepo ? this.pairs.get(`${twinRepo}\n${g.branch}`) : null;
    const twinTip = twin ? [`${twinRepo}: ${twin.g.branch}`, statusLabel(twin.w.status).text,
      twin.g.ahead ? `↑${twin.g.ahead}` : null, twin.g.behind ? `↓${twin.g.behind}` : null,
      twin.g.dirty ? `${twin.g.dirty} dirty` : null].filter(Boolean).join(" · ") + ". Click to open." : "";
    const twinTone = twin && twin.w.status && twin.w.status !== "idle" ? t[twin.w.status] ?? t.dim : t.dim;
    // Git health: red when this work tree is inside a git dir, yellow when the repo is set up
    // so new worktrees would be (core.worktree in the shared config). Click copies the fix.
    const fix = g?.trap && g.repoMain ? `git -C '${g.repoMain}' config --worktree core.worktree '${g.repoMain}' && git config --file '${g.common}/config' --unset core.worktree` : null;
    const danger = g?.inGitDir ? { color: t.ansi1, text: "gitdir!", tip: `This worktree resolves to ${g.top}, inside a git dir: a pull or checkout here writes into git's own files. Don't run git here.${fix ? " Click to copy the fix." : ""}` }
      : g?.trap ? { color: t.ansi3, text: "⚠ core.worktree", tip: `${g.name}: core.worktree is in the shared config, so new worktrees resolve into the git dir. Click to copy the fix.` }
      : null;
    return v_flex()
      .relative()
      .id(`space-${w.id}`)
      .px(8)
      .h(46)
      .flex_none()
      .gap(3)
      .justify_center()
      .rounded(7)
      .when(on, (el) => el.bg(t.selected))
      .when(!on, (el) => el.hover((s) => s.bg(t.hover)))
      .when(this.pressed === w.id && this.over !== w.id, (el) => el.opacity(0.5))
      .when(this.pressed !== null && this.over === w.id && this.pressed !== w.id, (el) => el.child(
        div().absolute().left(0).right(0).h(2).bg(t.accent)
          .when(fromIndex < i, line => line.bottom(0))
          .when(fromIndex > i, line => line.top(0)),
      ))
      .on_hover((h, cx) => {
        if (h) this.hovered = w.id;
        else if (this.hovered === w.id) this.hovered = null;
        else return;
        cx.notify();
      })
      .on_mouse_down("left", () => {
        this.pressed = w.id;
        this.over = w.id;
      })
      .on_mouse_move((_e, cx) => {
        if (this.pressed === null) return;
        const source = sp.find(s => s.id === this.pressed);
        const over = source && (source.machine ?? null) === (w.machine ?? null) ? w.id : null;
        if (this.over !== over) {
          this.over = over;
          cx.notify();
        }
      })
      .on_mouse_up("left", (_e, cx) => {
        const from = this.pressed;
        const over = this.over;
        this.pressed = null;
        this.over = null;
        if (from !== null && over === w.id && from !== w.id) {
          const index = spaces().findIndex(s => s.id === w.id);
          if (index !== -1) run("space.move", { id: from, index: index + 1 });
        } else if (from === w.id) run("space.select", { id: w.id });
        cx.notify();
      })
      .on_mouse_down("right", () => this.menu(w))
      .child(
        h_flex()
          .gap(9)
          .items_center()
          .when(Boolean(tree), el => el.pl(22).child(svg("mods/workspace-chrome/branch.svg").size(13).flex_none().text_color(t.dim)))
          .when(!tree && letters, el => el.child(letterMark(w.name, fill, 18, 10.5)))
          .when(!tree && !letters, el => el.child(h_flex().w(15).flex_none().items_center().justify_center()
            .child(emoji ? div().text_size(13).child(emoji) : div().size(9).rounded(3).bg(fill))))
          .child(div().id(`space-title-${w.id}`).flex_1().min_w(0).truncate().text_color(on ? t.foreground : t.muted).tooltip(where).child(title))
          .when(diff.ins > 0 || diff.del > 0, el => el.child(h_flex().flex_none().gap(4).text_size(11.5)
            .when(diff.ins > 0, el => el.child(div().text_color(t.ansi2).child(`+${diff.ins}`)))
            .when(diff.del > 0, el => el.child(div().text_color(t.ansi1).child(`-${diff.del}`))))),
      )
      .child(
        h_flex()
          .pl(lead)
          .gap(5)
          .items_center()
          .text_size(11.5)
          .text_color(t.dim)
          .child(div().size(6).rounded(3).flex_none().bg(tone))
          .child(div().flex_none().text_color(tone).child(label.text))
          .child(div().flex_1().min_w(0).truncate().child(program ? `· ${program}` : ""))
          .when(sync, el => el.child(div().flex_none().child([g.ahead > 0 ? `↑${g.ahead}` : null, g.behind > 0 ? `↓${g.behind}` : null].filter(Boolean).join(" "))))
          .when(sync && dirty > 0, el => el.child(div().flex_none().child("·")))
          .when(dirty > 0, el => el.child(div().flex_none().child(`${dirty} dirty`)))
          .when(Boolean(twin), el => el.child(h_flex().id(`space-twin-${w.id}`).flex_none().gap(3).items_center()
            .px(4).rounded(4).text_color(t.muted).cursor_pointer().hover(s => s.bg(t.raised).text_color(t.foreground))
            .tooltip(twinTip)
            .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
            .on_click((_e, cx) => { cx.stop_propagation(); run("space.select", { id: twin.w.id }); })
            .child(div().size(5).rounded(3).flex_none().bg(twinTone))
            .child(`⇄ ${twinRepo}`)))
          .when(Boolean(danger), el => el.child(div().id(`space-health-${w.id}`).flex_none().px(4).rounded(4)
            .text_color(danger.color).font_semibold().cursor_pointer().hover(s => s.bg(t.raised))
            .tooltip(danger.tip)
            .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
            .on_click((_e, cx) => {
              cx.stop_propagation();
              if (!fix) return;
              cx.write_to_clipboard(fix);
              notify({ title: "Fix copied", body: "Run it in a terminal, then check the cards.", level: "info", timeout: 4000 });
            })
            .child(danger.text)))
          .when(containers.length > 0, el => el.child(h_flex().id(`space-docker-${w.id}`).flex_none().items_center()
            .tooltip(`Docker running: ${containers.join(", ")}`)
            .child(svg("mods/my-side/globe.svg").size(12).flex_none().text_color(t.ansi4)))),
      )
      .when(hovered, el => el.child(h_flex().id(`space-settle-${w.id}`).absolute().right(6).bottom(4).size(20)
        .items_center().justify_center().rounded(6).border_1().border_color(t.border).bg(on ? t.selected : t.raised)
        .text_color(t.muted).cursor_pointer().hover(s => s.text_color(t.foreground).bg(t.hover))
        .tooltip("Settle (archive)")
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => { cx.stop_propagation(); this.settle(w, cx); })
        .child(svg("mods/workspace-chrome/archive.svg").size(12).flex_none())));
  }

  compact({ w }, t, fill) {
    const emoji = EMOJI.exec(w.name)?.[0];
    return railCell(h_flex()
      .id(`space-${w.id}`)
      .relative()
      .w(RAIL_CELL)
      .h(26)
      .rounded(6)
      .justify_center()
      .items_center()
      .when(w.active, (el) => el.bg(t.selected))
      .when(!w.active, (el) => el.hover((s) => s.bg(t.hover)))
      .on_click(() => run("space.select", { id: w.id }))
      .on_mouse_down("right", () => this.menu(w))
      .tooltip(w.name)
      // The same mark as the open list (the color dot a size up), so a folded space is still recognised.
      .child(lettersOn() ? letterMark(w.name, fill, 18, 10.5)
        : emoji ? div().text_size(14).child(emoji)
        : div().size(12).rounded(4).bg(fill).opacity(w.active ? 1 : 0.75))
      .child(div().absolute().right(2).text_size(10).text_color(tone(t, w.status)).child(glyph(w.status))));
  }

  rows(t, collapsed, sp) {
    const ms = machines();
    const colors = { ...(shared("space.colors") ?? {}) };
    let changed = false;
    // Absent spaces can be on a machine whose layout has not loaded yet.
    if (this.allHere(sp, ms)) {
      const ids = new Set(sp.map(p => p.id));
      for (const id of Object.keys(colors)) {
        if (ids.has(id)) continue;
        delete colors[id];
        changed = true;
      }
    }
    const counts = new Map(PALETTE.map(([token]) => [token, 0]));
    for (const color of Object.values(colors)) if (counts.has(color)) counts.set(color, counts.get(color) + 1);
    for (const p of sp) {
      if (colors[p.id] || p.name === "~") continue;
      let color = DEFAULT_COLOR;
      for (const [token, count] of counts) if (count < counts.get(color)) color = token;
      colors[p.id] = color;
      counts.set(color, counts.get(color) + 1);
      changed = true;
    }
    if (changed) setShared("space.colors", colors);
    // Each space's first agent, for its card ("Claude Code").
    this.programs = new Map();
    if (!collapsed) for (const a of agents()) if (!this.programs.has(a.space)) this.programs.set(a.space, a.program?.name);
    return this.grouped(t, collapsed, sp, ms, colors);
  }

  // Pinned under the scrolling list (bottom of the block, above Agents): "Archived N" (folded by
  // default), Clean on its right; open, its rows (branch and when, click restores) scroll on their own.
  archivedSection(t) {
    const list = archived();
    if (!list.length) return null;
    const open = this.archOpen;
    const head = h_flex().id("archived-head").h(26).flex_none().px(8).gap(7).items_center().rounded(7)
      .text_size(11).text_color(t.dim).cursor_pointer().hover(s => s.bg(t.hover))
      .on_click((_e, cx) => {
        this.archOpen = !open;
        this.save("lago.archived.open", this.archOpen);
        cx.notify();
      })
      .child(svg(`mods/workspace-chrome/chevron-${open ? "down" : "right"}.svg`).size(11).flex_none())
      .child(div().flex_1().child(`Archived ${list.length}`))
      .child(div().id("archived-clean").flex_none().px(5).rounded(4).text_color(t.muted)
        .hover(s => s.bg(t.raised).text_color(t.foreground)).tooltip("Delete archived worktree folders (branches stay)")
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => { cx.stop_propagation(); this.askClean(); })
        .child("Clean"));
    // A hairline like the ones over Agents and the footer separates it from the spaces.
    const box = v_flex().flex_none().px(8).pt(4).pb(4).border_t(1).border_color(t.border).child(head);
    if (!open) return box;
    const now = Date.now();
    // About 6 rows, then the archived rows scroll; the spaces list above keeps the rest.
    return box.child(v_flex().id("archived-list").flex_none().max_h(160).overflow_y_scrollbar().mode("hover").children([...list].reverse().map((e, n) => h_flex().id(`archived-${n}`).h(26).flex_none().px(8).gap(7).items_center().rounded(7)
      .text_size(12).text_color(t.muted).cursor_pointer().hover(s => s.bg(t.hover).text_color(t.foreground))
      .tooltip(`Restore ${e.folder}`)
      .on_click(() => restore(e))
      .child(svg("mods/workspace-chrome/branch.svg").size(12).flex_none().text_color(t.dim))
      .child(div().flex_1().min_w(0).truncate().child(e.branch || e.name || e.folder))
      .child(div().flex_none().text_size(11).text_color(t.dim).child(ago(e.at, now))))));
  }
}
