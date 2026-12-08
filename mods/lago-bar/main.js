import { h_flex } from "gpui-base";
import { props, checking, nextCommand, spaces, panes, notify, openOverlay } from "herdr";
import { newWorktree } from "./flows.js";
import OpenDialog from "./open.js";

// Active folder: the first terminal's live folder in the active space, else where it was made.
function activeFolder() {
  const s = spaces().find((x) => x.active);
  if (!s) return null;
  const tabs = new Set((s.tabs ?? []).map((c) => c.id));
  return panes().find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s.folder || null;
}

const fail = (title, e) => notify({ title, body: e?.message ?? String(e), level: "error" });

// Parts by props().part: default = the bar, "open" = the open dialog (open.js).
export default class LagoBar extends OpenDialog {
  init(p, cx) {
    if (props()?.part === "open") return super.init(p, cx);
    if (props()?.part || checking()) return;
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        const folder = activeFolder();
        if (c === "new_worktree") {
          try { await newWorktree(folder); } catch (e) { fail("New worktree failed", e); }
        } else if (c === "open_worktree") {
          openOverlay({ mod: "lago-bar", kind: "dialog", width: 520, height: 420, props: { part: "open", folder } });
        }
      }
    });
  }

  render(cx) {
    if (props()?.part === "open") return super.render(cx);
    return h_flex().size_full();
  }
}
