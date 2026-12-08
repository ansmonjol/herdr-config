// The default part: the bar. Also runs the key commands (new_worktree, open_worktree).
import { h_flex } from "gpui-base";
import { checking, nextCommand, spaces, panes, notify, openOverlay } from "herdr";
import { newWorktree } from "./flows.js";

// Active folder: the first terminal's live folder in the active space, else where it was made.
function activeFolder() {
  const s = spaces().find((x) => x.active);
  if (!s) return null;
  const tabs = new Set((s.tabs ?? []).map((c) => c.id));
  return panes().find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s.folder || null;
}

const fail = (title, e) => notify({ title, body: e?.message ?? String(e), level: "error" });

export default class Bar {
  init(_props, cx) {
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

  render(_cx) {
    return h_flex().size_full();
  }
}
