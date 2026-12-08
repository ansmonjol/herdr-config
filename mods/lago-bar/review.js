// The "review" part: a small popup to paste a PR URL; opens a space on the PR and asks claude to review it.
import { div } from "gpui-kit";
import { v_flex, InputState, Input } from "gpui-base";
import { props, closeOverlay, theme, notify } from "herdr";
import { prRef } from "./lib.js";
import { openPr } from "./flows.js";

export default class ReviewPopup {
  init(_props, cx) {
    this.error = "";
    this.text = "";
    this.started = false;
    this.input = InputState.new({ value: "", placeholder: "paste the URL to review" });
    this.input.on("change", (_e, cx) => {
      this.text = this.input.value();
      this.error = "";
      const ref = prRef(this.text);
      if (ref) this.start(ref.url, cx);
      else cx.notify();
    });
    this.input.on("submit", (_e, cx) => {
      if (this.text.trim() && !prRef(this.text)) { this.error = "Paste a GitHub pull request URL"; cx.notify(); }
    });
    this.inputFocused = true;
    this.input.on("focus", (_e, cx) => { this.inputFocused = true; cx.notify(); });
    this.input.on("blur", (_e, cx) => { this.inputFocused = false; cx.notify(); });
    this.handle = cx.focus_handle();
    this.handle.focus();
    cx.timer.after(100, () => this.input.focus());
  }

  dismiss() { closeOverlay(props().overlay); }

  start(url, cx) {
    if (this.started) return;
    this.started = true;
    this.dismiss();
    // The popup is gone: errors go to a notification.
    cx.spawn(async () => {
      try { await openPr(url, { argv: ["claude"], task: `/review ${url}` }); }
      catch (e) { try { notify({ title: "Review failed", body: e?.message ?? String(e), level: "error" }); } catch {} }
    });
  }

  key(e, cx) {
    if (e.key !== "escape") return;
    this.dismiss();
    cx.stop_propagation();
  }

  render(_cx) {
    const t = theme();
    return v_flex()
      .id("lago-review")
      .track_focus(this.handle)
      .on_key_down((e, cx) => this.key(e, cx))
      .size_full()
      .px(12)
      .gap(4)
      .justify_center()
      .bg(t.popover)
      .text_size(13)
      .child(Input.new(this.input).h(32).px(10).items_center().rounded(6).border(1).border_color(this.inputFocused ? t.accent : t.input).bg(t.background).text_color(t.foreground))
      .when(Boolean(this.error), (el) => el.child(div().text_size(11).text_color(t.blocked).child(this.error)));
  }
}
