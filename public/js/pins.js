import { h, icon } from "./ui.js";
import { isPinned, togglePin } from "./store.js";

/** Pin toggle used in rows, cards and the project header. */
export function pinButton(path, name, { size = "sm", label = false } = {}) {
  const pinned = isPinned(path);
  return h(
    "button",
    {
      type: "button",
      class: `btn ghost icon ${size} pin-btn ${pinned ? "is-pinned" : ""} ${label ? "with-label" : ""}`.trim(),
      "aria-pressed": String(pinned),
      "aria-label": `${pinned ? "Unpin" : "Pin"} ${name}`,
      title: pinned ? "Unpin" : "Pin to the top",
      onclick: (e) => {
        e.stopPropagation();
        togglePin(path, name);
      },
    },
    icon("pin"),
    label ? (pinned ? "Pinned" : "Pin") : null,
  );
}

export const pinMenuItem = (path, name) => ({ label: isPinned(path) ? "Unpin" : "Pin to the top", icon: "pin", run: () => togglePin(path, name) });
