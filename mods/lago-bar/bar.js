// The default part: the bar. Also runs the key commands (new_worktree, open_worktree).
import { svg, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { checking, nextCommand, spaces, panes, notify, openOverlay, exec, theme } from "herdr";
import { newWorktree, isFront } from "./flows.js";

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

const lastLine = (s) => (s ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean).pop() ?? "";
const tail = (s) => (s ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(-4).join("\n");

export default class Bar {
  init(_props, cx) {
    this.front = { key: null, front: false };
    this.running = new Set();
    if (checking()) return;
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        try {
          const folder = activeFolder();
          if (c === "new_worktree") await newWorktree(folder);
          else if (c === "open_worktree") {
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

  runScript(item, cx) {
    const folder = activeFolder();
    if (!folder || this.running.has(item.script)) return;
    this.running.add(item.script);
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const r = await exec("pnpm", ["run", item.script], { cwd: folder, timeout: item.timeout });
        if (r.code === 0) notify({ title: item.script, body: lastLine(r.stdout) || "Done", level: "success" });
        else notify({ title: `${item.script} failed`, body: tail(r.stderr) || tail(r.stdout) || `exit ${r.code}`, level: "error" });
      } catch (e) {
        try { fail(`${item.script} failed`, e); } catch {}
      }
      this.running.delete(item.script);
      cx.notify();
    });
  }

  iconButton(t, item, cx) {
    const busy = this.running.has(item.script);
    return h_flex().id(`lago-${item.icon}`).size(26).flex_none().items_center().justify_center().rounded(7)
      .text_color(t.dim)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .tooltip(item.tip)
      .when(!busy, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click((_e, cx) => this.runScript(item, cx)))
      .child(busy
        ? svg("mods/workspace-chrome/spinner.svg").size(14).text_color(t.working).spin(900)
        : svg(`mods/lago-bar/${item.icon}.svg`).size(15));
  }

  render(cx) {
    this.refreshFront(cx);
    const t = theme();
    const bar = h_flex().size_full().pt(11).pr(8).gap(3).items_center().justify_end();
    if (!this.front.front) return bar;
    return bar
      .child(
        h_flex().id("lago-review-btn").h(26).px(8).flex_none().items_center().rounded(7).text_size(12.5)
          .text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground)).cursor_pointer()
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click(() => openOverlay({ mod: "lago-bar", kind: "popup", width: 360, height: 56, props: { part: "review" } }))
          .child(div().child("Spin a review")),
      )
      .children(T3.map((item) => this.iconButton(t, item, cx)));
  }
}
