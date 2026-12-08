import { View } from "gpui-kit";
import { props } from "herdr";
import Bar from "./bar.js";
import OpenDialog from "./open.js";
import ReviewPopup from "./review.js";
import PrMenu from "./prs.js";

// Parts by props().part; default = the bar. Each part is a plain class with init(props, cx),
// render(cx) and optional close(cx); this View delegates to it.
const PARTS = { open: OpenDialog, review: ReviewPopup, prs: PrMenu };

export default class LagoBar extends View {
  init(p, cx) {
    this.part = new (PARTS[props()?.part] ?? Bar)();
    return this.part.init?.(p, cx);
  }

  render(cx) {
    return this.part.render(cx);
  }

  close(cx) {
    return this.part?.close?.(cx);
  }
}
