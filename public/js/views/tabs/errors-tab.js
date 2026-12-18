import { h, icon, fmt, throttle, toast, download, copyText } from "../../ui.js";
import { api, on, project } from "../../store.js";

export function mount(el, id) {
  const offs = [];
  let errors = [];
  let kind = "";
  const open = new Set();

  const kindSel = h(
    "select",
    { class: "select", "aria-label": "Error type" },
    [
      ["", "All types"],
      ["error", "Uncaught errors"],
      ["rejection", "Unhandled promise rejections"],
      ["console", "console.error"],
      ["resource", "Failed resources"],
    ].map(([v, l]) => h("option", { value: v }, l)),
  );
  const listBox = h("div");

  el.append(
    h(
      "section",
      { class: "panel" },
      h(
        "div",
        { class: "toolbar" },
        kindSel,
        h("span", { class: "spacer" }),
        h("button", { class: "btn sm", onclick: () => download(`${project(id)?.name || id}-errors.json`, JSON.stringify(errors, null, 2)) }, icon("download"), "Export"),
        h(
          "button",
          {
            class: "btn sm",
            onclick: async () => {
              await api("POST", `/api/projects/${id}/clear`, { kind: "errors" });
              errors = [];
              render();
              toast("Errors cleared");
            },
          },
          icon("ban"),
          "Clear",
        ),
      ),
      listBox,
    ),
  );

  function render() {
    const list = errors.filter((e) => !kind || e.kind === kind);
    if (!list.length) {
      listBox.replaceChildren(h("div", { class: "empty" }, h("div", { class: "icon-wrap" }, icon("check")), h("h3", null, errors.length ? "Nothing of this type" : "No errors captured"), h("p", null, "Uncaught errors, unhandled rejections, console.error calls and failed resources from monitored pages show up here, grouped by message.")));
      return;
    }
    const groups = new Map();
    for (const e of list) {
      const key = `${e.kind}|${e.msg}`;
      let g = groups.get(key);
      if (!g) groups.set(key, (g = { key, kind: e.kind, msg: e.msg, count: 0, last: 0, first: Infinity, routes: new Set(), stack: e.stack, src: e.src }));
      g.count++;
      g.last = Math.max(g.last, e.t);
      g.first = Math.min(g.first, e.t);
      g.routes.add(e.route);
      if (e.stack) g.stack = e.stack;
    }
    listBox.replaceChildren(
      ...[...groups.values()]
        .sort((a, b) => b.last - a.last)
        .map((g) => {
          const det = h(
            "details",
            { class: "err-group", open: open.has(g.key) },
            h(
              "summary",
              null,
              h("span", { class: "count" }, g.count > 999 ? "999+" : g.count),
              h(
                "div",
                { style: { flex: 1, minWidth: 0 } },
                h("div", { class: "msg" }, g.msg),
                h("div", { class: "row faint", style: { fontSize: "12px", marginTop: "4px", gap: "6px" } }, h("span", { class: "chip" }, g.kind), `last ${fmt.ago(g.last)}`, "·", `first ${fmt.ago(g.first)}`, "·", h("span", { class: "mono" }, [...g.routes].slice(0, 3).join(", ") + (g.routes.size > 3 ? ` +${g.routes.size - 3}` : ""))),
              ),
              h("button", { type: "button", class: "btn sm ghost icon", "aria-label": "Copy error", title: "Copy", onclick: (ev) => (ev.preventDefault(), copyText(`${g.msg}\n${g.stack || ""}`)) }, icon("copy")),
            ),
            g.stack || g.src ? h("pre", null, g.stack || g.src) : h("pre", { class: "faint" }, "No stack trace available."),
          );
          det.addEventListener("toggle", () => (det.open ? open.add(g.key) : open.delete(g.key)));
          return det;
        }),
    );
  }

  kindSel.addEventListener("change", () => ((kind = kindSel.value), render()));
  const refresh = throttle(render, 800);
  api("GET", `/api/projects/${id}/errors`)
    .then((d) => {
      errors = d || [];
      render();
    })
    .catch(render);
  offs.push(
    on("error", (e) => {
      if (e.projectId !== id) return;
      errors.push(e.data);
      refresh();
    }),
    on("cleared", (e) => {
      if (e.projectId === id && (e.data.kind === "errors" || e.data.kind === "all")) {
        errors = [];
        render();
      }
    }),
  );
  return { destroy: () => offs.forEach((o) => o()) };
}
