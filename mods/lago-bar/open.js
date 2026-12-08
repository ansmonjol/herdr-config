// The "open" part: a dialog to open a checkout of the current repo, or a PR by URL.
import { div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, Scrollbar } from "gpui-base";
import { props, closeOverlay, theme, exec, home } from "herdr";
import { prRef, parseWorktrees } from "./lib.js";
import { repoOf, openSpace, openPr } from "./flows.js";

const tilde = (path) => {
  const h = home().replace(/\/+$/, "");
  return path === h || path.startsWith(`${h}/`) ? `~${path.slice(h.length)}` : path;
};

// A part: a plain class the main View delegates to (init, render).
export default class OpenDialog {
  init(_props, cx) {
    this.text = "";
    this.list = undefined; // checkouts, once read
    this.repo = undefined; // undefined: looking, null: not in git
    this.at = 0;
    this.busy = false;
    this.error = "";
    this.input = InputState.new({ value: "", placeholder: "filter worktrees or paste a PR URL" });
    this.input.on("change", (_e, cx) => { this.text = this.input.value(); this.error = ""; this.at = 0; cx.notify(); });
    this.input.on("submit", (_e, cx) => this.go(cx));
    this.inputFocused = true;
    this.input.on("focus", (_e, cx) => { this.inputFocused = true; cx.notify(); });
    this.input.on("blur", (_e, cx) => { this.inputFocused = false; cx.notify(); });
    this.handle = cx.focus_handle();
    this.handle.focus();
    cx.spawn(async (cx) => {
      try {
        const folder = props()?.folder;
        const repo = folder ? await repoOf(folder) : null;
        if (repo) {
          const r = await exec("git", ["worktree", "list", "--porcelain"], { cwd: repo.main });
          if (r.code !== 0) throw new Error((r.stderr || r.stdout || "git worktree list failed").trim());
          const all = parseWorktrees(r.stdout);
          this.list = all.filter((c) => c.main).concat(all.filter((c) => !c.main));
        }
        this.repo = repo;
      } catch (e) { this.repo = null; this.error = e?.message ?? String(e); }
      cx.notify();
      this.handle.focus();
      cx.timer.after(100, () => this.input.focus());
    });
  }

  dismiss() { closeOverlay(props().overlay); }

  shown() {
    const t = this.text.trim().toLowerCase();
    if (!t || prRef(t)) return this.list ?? [];
    return (this.list ?? []).filter((c) => `${c.branch ?? ""} ${c.path}`.toLowerCase().includes(t));
  }

  go(cx) {
    if (this.busy || !this.repo) return;
    const ref = prRef(this.text);
    if (ref) return this.run(cx, () => openPr(ref.url, {}));
    const c = this.shown()[this.at];
    if (c) this.run(cx, () => openSpace(c.path, { fresh: false, work: {} }));
  }

  run(cx, job) {
    if (this.busy) return;
    this.busy = true;
    this.error = "";
    cx.notify();
    cx.spawn(async (cx) => {
      try { await job(); this.busy = false; this.dismiss(); return; }
      catch (e) { this.busy = false; this.error = e?.message ?? String(e); }
      cx.notify();
    });
  }

  key(e, cx) {
    if (e.key === "escape") return this.dismiss();
    const n = this.shown().length;
    if (e.key === "enter") this.go(cx);
    else if ((e.key === "down" || e.key === "up") && n) this.at = (this.at + (e.key === "down" ? 1 : n - 1)) % n;
    else return;
    cx.stop_propagation();
    cx.notify();
  }

  render(_cx) {
    const t = theme();
    const rows = this.shown();
    const row = (c, i) => {
      const on = i === this.at;
      return v_flex()
        .id(`lw-${i}`)
        .flex_none()
        .h(44)
        .px(10)
        .justify_center()
        .rounded(7)
        .cursor_pointer()
        .when(on, (el) => el.bg(t.selected))
        .when(!on, (el) => el.hover((s) => s.bg(t.hover)))
        .on_click((_e, cx) => this.run(cx, () => openSpace(c.path, { fresh: false, work: {} })))
        .child(div().truncate().font_semibold().text_color(t.foreground).child(c.branch ?? "detached"))
        .child(div().truncate().text_size(11.5).text_color(t.dim).child(tilde(c.path)));
    };
    return v_flex()
      .id("lago-open")
      .track_focus(this.handle)
      .on_key_down((e, cx) => this.key(e, cx))
      .size_full()
      .p(16)
      .gap(10)
      .bg(t.popover)
      .text_size(13)
      .child(div().font_semibold().text_color(t.foreground).child(`Open worktree${this.repo ? ` of ${this.repo.name}` : ""}`))
      .when(this.repo === undefined, (el) => el.child(div().text_color(t.muted).child("…")))
      .when(this.repo === null && !this.error, (el) => el.child(div().text_color(t.muted).child("Not a git repository")))
      .when(Boolean(this.error), (el) => el.child(div().text_color(t.blocked).child(this.error)))
      .when(Boolean(this.repo), (el) =>
        el
          .child(Input.new(this.input).h(32).px(10).items_center().rounded(6).border(1).border_color(this.inputFocused ? t.accent : t.input).bg(t.background).text_color(t.foreground))
          .child(
            div()
              .relative()
              .flex_1()
              .min_h(0)
              .child(
                v_flex()
                  .id("lw-list")
                  .size_full()
                  .overflow_y_scroll()
                  .children(rows.map(row))
                  .when(rows.length === 0, (el) => el.child(div().p(10).text_color(t.dim).child("No matching worktrees."))),
              )
              .child(Scrollbar.vertical("lw-list").absolute().inset_0()),
          ),
      )
      .child(
        h_flex()
          .justify_end()
          .text_size(11)
          .text_color(t.dim)
          .child(this.busy ? "working…" : "↑↓ choose · ↵ open · esc close"),
      );
  }
}
