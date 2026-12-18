// Folder path autocomplete for a text input: suggests subfolders as you type (POST /api/dirs).
import { h, icon } from "./ui.js";
import { api } from "./store.js";

/** Runs `fn` once input has been quiet for `ms`. `.now()` runs it at once, `.cancel()` drops a pending run. */
export function debounce(fn, ms) {
  let t = null;
  const d = (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
  d.cancel = () => clearTimeout(t);
  d.now = (...args) => {
    clearTimeout(t);
    fn(...args);
  };
  return d;
}

/** Starts `fn` at most once per `ms`; a call inside the window is held and runs at its end with the latest arguments. */
export function throttle(fn, ms) {
  let last = 0;
  let t = null;
  let pending = null;
  const fire = () => {
    t = null;
    last = Date.now();
    const args = pending;
    pending = null;
    fn(...args);
  };
  const th = (...args) => {
    pending = args;
    const wait = last + ms - Date.now();
    if (wait <= 0 && !t) fire();
    else if (!t) t = setTimeout(fire, Math.max(wait, 0));
  };
  th.cancel = () => {
    clearTimeout(t);
    t = null;
    pending = null;
  };
  return th;
}

let seq = 0;

/**
 * Wraps `input` in a combobox. Returns { el, close, lookupNow }.
 * - onFolder(path): called (debounced) when the typed path is an existing folder, or when a suggestion is picked.
 * - onEnter(path): Enter with no suggestion highlighted.
 */
export function folderAutocomplete(input, { onFolder, onEnter, delay = 300 } = {}) {
  const listId = `ac-${++seq}`;
  const list = h("div", { class: "ac-list", id: listId, role: "listbox", hidden: true });
  const spinner = h("span", { class: "ac-spin", hidden: true, "aria-hidden": "true" }, icon("loader"));
  const el = h("div", { class: "ac-wrap" }, input, spinner, list);
  Object.assign(input, { autocomplete: "off", spellcheck: false });
  input.setAttribute("role", "combobox");
  input.setAttribute("aria-autocomplete", "list");
  input.setAttribute("aria-controls", listId);
  input.setAttribute("aria-expanded", "false");

  let items = [];
  let active = -1;
  let ctrl = null; // aborts the in-flight lookup
  let lookupSeq = 0;

  const sepOf = (p) => (p.includes("/") && !p.includes("\\") ? "/" : "\\");
  const isOpen = () => !list.hidden;

  const setActive = (i) => {
    active = i;
    [...list.children].forEach((c, n) => c.setAttribute("aria-selected", String(n === i)));
    if (i >= 0) {
      input.setAttribute("aria-activedescendant", `${listId}-${i}`);
      list.children[i]?.scrollIntoView({ block: "nearest" });
    } else input.removeAttribute("aria-activedescendant");
  };

  const close = () => {
    list.hidden = true;
    input.setAttribute("aria-expanded", "false");
    setActive(-1);
  };

  const render = () => {
    list.replaceChildren(
      ...items.map((it, i) =>
        h(
          "div",
          {
            class: "ac-item",
            id: `${listId}-${i}`,
            role: "option",
            "aria-selected": "false",
            title: it.path,
            onmousemove: () => active !== i && setActive(i),
            onclick: () => pick(i),
          },
          icon("folder"),
          h("span", { class: "ellipsis grow" }, it.name),
          it.project ? h("span", { class: "chip" }, "package.json") : null,
        ),
      ),
    );
    const typed = input.value.trim().replace(/[\\/]+$/, "").toLowerCase();
    const onlyItself = items.length === 1 && items[0].path.toLowerCase() === typed;
    if (items.length && !onlyItself && document.activeElement === input) {
      list.hidden = false;
      input.setAttribute("aria-expanded", "true");
      setActive(-1);
    } else close();
  };

  const lookup = async ({ open = true } = {}) => {
    const value = input.value;
    ctrl?.abort();
    ctrl = new AbortController();
    const mine = ++lookupSeq;
    let res;
    try {
      res = await api("POST", "/api/dirs", { path: value }, { signal: ctrl.signal });
    } catch {
      if (mine === lookupSeq) {
        items = [];
        close();
      }
      return; // aborted or failed: no suggestions
    }
    if (mine !== lookupSeq || value !== input.value) return; // a newer lookup owns the list
    items = res?.entries || [];
    if (open) render();
    if (res?.exists && value.trim()) onFolder?.(value.trim());
  };
  const debounced = debounce(lookup, delay);

  function pick(i) {
    const it = items[i];
    if (!it) return;
    const sep = sepOf(input.value || it.path); // keep the slash style the user typed
    const p = sep === "/" ? it.path.replace(/\\/g, "/") : it.path;
    input.value = p.endsWith(sep) ? p : p + sep;
    input.focus();
    debounced.now(); // list the picked folder's children and scan it
  }

  input.addEventListener("input", () => debounced());
  input.addEventListener("blur", () => setTimeout(close, 0));
  list.addEventListener("mousedown", (e) => e.preventDefault()); // keep focus in the input while clicking

  input.addEventListener("keydown", (e) => {
    const n = items.length;
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        if (!isOpen()) return debounced.now();
        setActive(n ? (active + 1) % n : -1);
        break;
      case "ArrowUp":
        if (!isOpen()) return;
        e.preventDefault();
        setActive(n ? (active <= 0 ? n - 1 : active - 1) : -1);
        break;
      case "Enter":
        e.preventDefault(); // never submit the dialog from here
        if (isOpen() && active >= 0) pick(active);
        else {
          close();
          debounced.cancel();
          onEnter?.(input.value.trim());
        }
        break;
      case "Tab":
        if (isOpen() && n && !e.shiftKey) {
          e.preventDefault();
          pick(active >= 0 ? active : 0);
        }
        break;
      case "Escape":
        if (isOpen()) {
          e.preventDefault(); // close the list, not the dialog
          e.stopPropagation();
          close();
        }
        break;
    }
  });

  return {
    el,
    close,
    lookupNow: () => debounced.now(),
    setBusy: (busy) => (spinner.hidden = !busy),
  };
}
