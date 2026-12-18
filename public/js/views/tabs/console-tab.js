import { h, icon, fmt, debounce, download, toast } from "../../ui.js";
import { api, on, project } from "../../store.js";

const MAX_LINES = 4000;
const ERR = /\b(error|failed|exception|cannot|unhandled|ERR!)\b|✖|✘/i;
const WARN = /\b(warn(ing)?|deprecated)\b|▲/i;
const OK = /\b(compiled successfully|ready|listening|local:)\b|✔|✓/i;

export function mount(el, id) {
  const offs = [];
  let lines = [];
  let filter = "";
  let stream = "all";
  let follow = true;

  const out = h("div", { class: "console", role: "log", "aria-live": "off", tabindex: 0 });
  const search = h("input", { class: "input", type: "search", placeholder: "Filter output…", "aria-label": "Filter output" });
  const counter = h("span", { class: "faint num", style: { fontSize: "12px" } });
  const followBtn = h("button", { class: "btn sm on", "aria-pressed": "true", title: "Keep scrolled to the newest line" }, icon("scrollDown"), "Follow");
  const seg = h(
    "div",
    { class: "seg", role: "group", "aria-label": "Stream" },
    ["all", "out", "err", "sys"].map((s) => h("button", { type: "button", "aria-pressed": String(s === stream), dataset: { s } }, { all: "All", out: "stdout", err: "stderr", sys: "DevHub" }[s])),
  );

  el.append(
    h(
      "section",
      { class: "panel" },
      h(
        "div",
        { class: "toolbar" },
        h("div", { class: "search" }, icon("search"), search),
        seg,
        h("span", { class: "spacer" }),
        counter,
        followBtn,
        h("button", { class: "btn sm", onclick: () => download(`${project(id)?.name || id}-console.log`, lines.map((l) => `${new Date(l.t).toISOString()} [${l.s}] ${l.m}`).join("\n"), "text/plain") }, icon("download"), "Save"),
        h(
          "button",
          {
            class: "btn sm",
            onclick: async () => {
              await api("POST", `/api/projects/${id}/clear`, { kind: "logs" });
              lines = [];
              renderAll();
              toast("Console cleared");
            },
          },
          icon("ban"),
          "Clear",
        ),
      ),
      out,
    ),
  );

  const lineEl = (l) => {
    const cls = l.s === "sys" ? "sys" : l.s === "err" && ERR.test(l.m) ? "err" : ERR.test(l.m) ? "err" : WARN.test(l.m) ? "warn" : OK.test(l.m) ? "ok" : "";
    const msg = h("span", { class: cls });
    if (filter) {
      const i = l.m.toLowerCase().indexOf(filter);
      msg.append(l.m.slice(0, i), h("mark", null, l.m.slice(i, i + filter.length)), l.m.slice(i + filter.length));
    } else msg.textContent = l.m;
    return h("div", { class: "ln" }, h("span", { class: "ts" }, fmt.time(l.t)), msg);
  };
  const visible = (l) => (stream === "all" || l.s === stream) && (!filter || l.m.toLowerCase().includes(filter));

  function renderAll() {
    const shown = lines.filter(visible);
    out.replaceChildren(...(shown.length ? shown.slice(-MAX_LINES).map(lineEl) : [h("div", { class: "ln" }, h("span"), h("span", { class: "ts" }, lines.length ? "No lines match the filter." : "No output yet. Start the project to see its console here."))]));
    out.dataset.empty = shown.length ? "" : "1";
    counter.textContent = `${shown.length.toLocaleString()} lines`;
    if (follow) out.scrollTop = out.scrollHeight;
  }

  function appendLines(newLines) {
    lines.push(...newLines);
    if (lines.length > MAX_LINES) lines = lines.slice(-MAX_LINES);
    const shown = newLines.filter(visible);
    if (!shown.length) return;
    if (out.dataset.empty === "1") {
      out.replaceChildren();
      out.dataset.empty = "";
    }
    const frag = document.createDocumentFragment();
    shown.forEach((l) => frag.append(lineEl(l)));
    out.append(frag);
    while (out.childElementCount > MAX_LINES) out.firstElementChild.remove();
    counter.textContent = `${lines.filter(visible).length.toLocaleString()} lines`;
    if (follow) out.scrollTop = out.scrollHeight;
  }

  const setFollow = (v) => {
    follow = v;
    followBtn.classList.toggle("on", v);
    followBtn.setAttribute("aria-pressed", String(v));
    if (v) out.scrollTop = out.scrollHeight;
  };
  followBtn.addEventListener("click", () => setFollow(!follow));
  out.addEventListener("scroll", () => {
    const atBottom = out.scrollHeight - out.scrollTop - out.clientHeight < 30;
    if (follow !== atBottom) setFollow(atBottom);
  });
  search.addEventListener(
    "input",
    debounce(() => {
      filter = search.value.trim().toLowerCase();
      renderAll();
    }, 150),
  );
  seg.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    stream = b.dataset.s;
    seg.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    renderAll();
  });

  api("GET", `/api/projects/${id}/logs?limit=${MAX_LINES}`)
    .then((data) => {
      lines = data || [];
      renderAll();
    })
    .catch(() => renderAll());

  offs.push(
    on("logs", (e) => e.projectId === id && appendLines(e.data)),
    on("cleared", (e) => {
      if (e.projectId === id && (e.data.kind === "logs" || e.data.kind === "all")) {
        lines = [];
        renderAll();
      }
    }),
  );

  return { destroy: () => offs.forEach((o) => o()) };
}
