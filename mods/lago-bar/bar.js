// The default part: the bar. Also runs the key commands (new_worktree, new_space, open_worktree).
import { svg, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { checking, nextCommand, spaces, panes, notify, openOverlay, exec, theme, shared, setShared, layout, run } from "herdr";
import { newWorktree, newMainSpace, openPr, openBranch, openSpace, isFront, prsFor, openUrl, openVsCode } from "./flows.js";

// Active folder: the first terminal's live folder in the active space, else where it was made.
function activeFolder() {
  const s = spaces().find((x) => x.active);
  if (!s) return null;
  const tabs = new Set((s.tabs ?? []).map((c) => c.id));
  return panes().find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s.folder || null;
}

const fail = (title, e) => notify({ title, body: e?.message ?? String(e), level: "error" });

// The t3 buttons: script, icon, tooltip, timeout (ms).
const T3 = [
  { script: "t3:up", icon: "play", tip: "Start front container (t3:up)", timeout: 600000 },
  { script: "t3:open", icon: "external", tip: "Open front in browser (t3:open)", timeout: 120000 },
  { script: "t3:down", icon: "stop", tip: "Stop front container (t3:down)", timeout: 120000 },
];

// Block width: the bar sizes its own `lago-bar` block to what is visible (no blank area).
const BTN = 26, GAP = 3, PAD_R = 8, REVIEW_W = 114, SLACK = 4;
const pillWidth = (label) => 16 + 6 + 14 + 4 + Math.ceil(Math.min(String(label).length, 28) * 7);
function findNode(n, id) {
  if (!n || typeof n !== "object") return null;
  if (n.id === id) return n;
  for (const c of Array.isArray(n.children) ? n.children : []) {
    const f = findNode(c, id);
    if (f) return f;
  }
  return null;
}

const lastLine = (s) => (s ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean).pop() ?? "";
const tail = (s) => (s ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(-4).join("\n");

export default class Bar {
  init(_props, cx) {
    this.front = { key: null, front: false };
    this.running = new Set();
    this.pr = { key: null, at: 0, prs: [], loading: false };
    this.lastRequest = 0;
    if (checking()) return;
    // No flow survives a reload, so a pending value at init is stale.
    try { if (shared("lago.pending")) setShared("lago.pending", null); } catch {}
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        try {
          const folder = activeFolder();
          if (c === "new_worktree") {
            // Off the loop, so the next command is read at once.
            cx.spawn(async () => {
              try { await newWorktree(folder); } catch (e) { try { fail("New worktree failed", e); } catch {} }
            });
          }
          else if (c === "new_space") {
            // Git runs here only: on another machine, keep Herdr's own new space.
            if (spaces().find((x) => x.active)?.machine) run("space.new");
            else await newMainSpace(folder);
          }
          else if (c === "review") {
            if (this.front.front) openOverlay({ mod: "lago-bar", kind: "dialog", width: 360, height: 56, props: { part: "review" } });
            else notify({ title: "Start a review works in the front repo", level: "info" });
          } else if (c === "open_worktree") {
            openOverlay({ mod: "lago-bar", kind: "dialog", width: 520, height: 420, props: { part: "open", folder } });
          }
        } catch (e) {
          try { fail(c === "new_worktree" ? "New worktree failed" : "Command failed", e); } catch {}
        }
      }
    });
  }

  // Front membership, recomputed only when the active space or its folder changes.
  refreshFront(cx) {
    const s = spaces().find((x) => x.active);
    const folder = activeFolder();
    const key = s && folder ? `${s.id}|${folder}` : null;
    if (key === this.front.key) return;
    this.front = { key, front: false };
    if (!key) return;
    cx.spawn(async (cx) => {
      let front = false;
      try { front = await isFront(folder); } catch {}
      if (this.front.key !== key) return;
      this.front = { key, front };
      cx.notify();
    });
  }

  // Pull requests for the active folder and branch, cached per `folder|branch` for 60 s (checked on render).
  refreshPrs(folder, branch, cx) {
    const key = folder ? `${folder}|${branch ?? ""}` : null;
    const changed = key !== this.pr.key;
    if (!changed && (this.pr.loading || Date.now() - this.pr.at < 60000)) return;
    this.pr = { key, at: Date.now(), prs: changed ? [] : this.pr.prs, loading: Boolean(key) };
    if (!key) return;
    cx.spawn(async (cx) => {
      let prs = null;
      try { prs = await prsFor(folder, branch); } catch {}
      if (this.pr.key !== key) return;
      this.pr = { key, at: Date.now(), prs: prs ?? this.pr.prs, loading: false };
      cx.notify();
    });
  }

  clickPr(prs, cx) {
    if (prs.length === 1) { openUrl(prs[0].url).catch((e) => fail("Open failed", e)); return; }
    if (prs.length > 1) {
      openOverlay({ mod: "lago-bar", kind: "popup", width: 340, height: Math.min(40 + 32 * prs.length, 320), at: "pointer", props: { part: "prs", prs } });
    }
  }

  plainButton(t, id, icon, tip, dim, onClick) {
    return h_flex().id(id).size(26).flex_none().items_center().justify_center().rounded(7)
      .text_color(dim ? t.dim : t.muted)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .tooltip(tip)
      .when(!dim, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click(onClick))
      .child(svg(`mods/lago-bar/${icon}.svg`).size(15));
  }

  runScript(item, cx) {
    const folder = activeFolder();
    const id = `${folder}|${item.script}`;
    if (!folder || this.running.has(id)) return;
    this.running.add(id);
    const name = folder.replace(/\/+$/, "").split("/").pop();
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const r = await exec("pnpm", ["run", item.script], { cwd: folder, timeout: item.timeout });
        if (r.code === 0) notify({ title: `${item.script} (${name})`, body: lastLine(r.stdout) || "Done", level: "success" });
        else notify({ title: `${item.script} failed (${name})`, body: tail(r.stderr) || tail(r.stdout) || `exit ${r.code}`, level: "error" });
      } catch (e) {
        try { fail(`${item.script} failed (${name})`, e); } catch {}
      }
      this.running.delete(id);
      cx.notify();
    });
  }

  iconButton(t, item, cx) {
    const busy = this.running.has(`${activeFolder()}|${item.script}`);
    return h_flex().id(`lago-${item.icon}`).size(26).flex_none().items_center().justify_center().rounded(7)
      .text_color(t.dim)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .tooltip(item.tip)
      .when(!busy, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click((_e, cx) => this.runScript(item, cx)))
      .child(busy
        ? svg("mods/workspace-chrome/spinner.svg").size(14).text_color(t.working).spin(900)
        : svg(`mods/lago-bar/${item.icon}.svg`).size(15));
  }

  // Left-most pill while a worktree flow runs (shared "lago.pending"), same in every space.
  pendingPill(t, pending) {
    const label = String(pending.label);
    const short = label.length > 28 ? `${label.slice(0, 27)}...` : label;
    return h_flex().id("lago-pending").h(26).px(8).gap(6).mr(4).flex_none().items_center().rounded(7)
      .text_size(12.5).text_color(t.accent)
      .tooltip(label)
      .child(svg("mods/workspace-chrome/spinner.svg").size(14).text_color(t.accent).spin(900))
      .child(div().child(short));
  }

  // Resize the block to its content, only when it differs from the current px and from the last request.
  fitBlock(px) {
    if (checking()) return;
    let cur = null;
    try { cur = findNode(layout(), "lago-bar")?.size?.px ?? null; } catch {}
    if (cur === px) { this.wantPx = null; return; }
    if (this.wantPx === px) return;
    this.wantPx = px;
    try { run("layout.resize", { id: "lago-bar", px }); } catch { this.wantPx = null; }
  }

  // Requests handed off by popups (they cannot run long flows: their tasks die with the overlay).
  consumeRequest(cx) {
    if (checking()) return;
    let r = null;
    try { r = shared("lago.request"); } catch {}
    if (!r || !(r.at > this.lastRequest)) return;
    this.lastRequest = r.at;
    try { setShared("lago.request", null); } catch {}
    if (Date.now() - r.at > 60000) return;
    let job = null, title = "";
    if (r.op === "review" && r.url) { title = "Review failed"; job = () => openPr(r.url, { argv: ["claude"], task: `/review ${r.url}` }); }
    else if (r.op === "open-pr" && r.url) { title = "Open PR failed"; job = () => openPr(r.url, {}); }
    else if (r.op === "open-path" && r.path) { title = "Open worktree failed"; job = () => openSpace(r.path, { fresh: false, work: {} }); }
    else if (r.op === "open-branch" && r.folder && r.branch) { title = "Open branch failed"; job = () => openBranch(r.folder, r.branch); }
    if (!job) return;
    cx.spawn(async () => {
      try { await job(); }
      catch (e) { try { fail(title, e); } catch {} }
    });
  }

  render(cx) {
    this.consumeRequest(cx);
    this.refreshFront(cx);
    const t = theme();
    let bar = h_flex().size_full().pt(11).pr(8).gap(3).items_center().justify_end();
    const folder = activeFolder();
    const branch = spaces().find((x) => x.active)?.branch ?? null;
    this.refreshPrs(folder, branch, cx);
    const prs = this.pr.prs;
    const prTip = prs.length === 1 ? "Open pull request" : prs.length > 1 ? `${prs.length} pull requests` : `No pull request for ${branch ?? "this folder"}`;
    const tail = [
      this.plainButton(t, "lago-vscode", "vscode", "Open in VS Code", !folder, () => openVsCode(folder).catch((e) => fail("VS Code failed", e))),
      this.plainButton(t, "lago-pr", "pr", prTip, prs.length === 0, (_e, cx) => this.clickPr(prs, cx)),
    ];
    const p = shared("lago.pending");
    const pending = p && Date.now() - (p.at ?? 0) <= 180000 ? p : null;
    const items = this.front.front ? 1 + T3.length + tail.length : tail.length;
    let w = PAD_R + SLACK + items * BTN + (this.front.front ? REVIEW_W - BTN : 0) + (items - 1) * GAP;
    if (pending) { bar = bar.child(this.pendingPill(t, pending)); w += pillWidth(pending.label) + 4 + GAP; }
    this.fitBlock(w);
    if (!this.front.front) return bar.children(tail);
    return bar
      .child(
        h_flex().id("lago-review-btn").h(26).px(8).flex_none().items_center().rounded(7).text_size(12.5)
          .text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground)).cursor_pointer()
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click(() => openOverlay({ mod: "lago-bar", kind: "popup", width: 360, height: 56, at: "pointer", props: { part: "review" } }))
          .child(div().child("Start a review")),
      )
      .children(T3.map((item) => this.iconButton(t, item, cx)))
      .children(tail);
  }
}
