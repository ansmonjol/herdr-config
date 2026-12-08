// The "prs" part: a popup listing pull requests; a click opens one in the browser.
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { props, closeOverlay, theme, notify } from "herdr";
import { prLabel } from "./lib.js";
import { openUrl } from "./flows.js";

export default class PrMenu {
  init(p, _cx) {
    this.prs = p?.prs ?? props()?.prs ?? [];
  }

  pick(pr) {
    closeOverlay(props().overlay);
    openUrl(pr.url).catch((e) => { try { notify({ title: "Open failed", body: e?.message ?? String(e), level: "error" }); } catch {} });
  }

  render(_cx) {
    const t = theme();
    return v_flex().id("lago-prs").size_full().p(4).bg(t.popover).text_size(13)
      .children(this.prs.map((pr, i) =>
        h_flex().id(`lago-pr-${i}`).h(32).px(8).flex_none().items_center().rounded(6).text_color(t.foreground)
          .cursor_pointer().hover((s) => s.bg(t.hover))
          .on_click(() => this.pick(pr))
          .child(div().truncate().child(prLabel(pr)))));
  }
}
