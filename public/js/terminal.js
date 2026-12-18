// Terminal: run commands in a project folder and watch the output live.
import { h, icon, fmt, toast, copyText, openDialog } from "./ui.js";
import { api, on, state } from "./store.js";

const HISTORY_KEY = "devhub-terminal-history";
const loadHistory = () => {
  try {
    return JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
  } catch {
    return [];
  }
};
const saveHistory = (list) => {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(list.slice(-100)));
  } catch {
    /* private mode */
  }
};

/** Mounts a terminal for `path` into `el`. Returns { destroy, focus }. */
export function mountTerminal(el, { path, name = "" }) {
  if (!state.local) {
    el.replaceChildren(
      h("div", { class: "notice warn" }, icon("shield"), h("div", null, h("b", null, "The terminal only works on the DevHub machine"), h("p", null, "Running commands from another device is turned off, because anyone with the access token could run anything on this PC."))),
    );
    return { destroy() {}, focus() {} };
  }

  const offs = [];
  let data = null; // { key, root, cwd, shell, shells, runs, suggestions }
  let history = loadHistory();
  let histPos = history.length;
  let follow = true;
  const blocks = new Map(); // runId -> { root, out, head, run }

  const out = h("div", { class: "term", role: "log", "aria-label": `Terminal output${name ? ` for ${name}` : ""}`, tabindex: 0 });
  const shellSel = h("select", { class: "select", "aria-label": "Shell", title: "Shell used for new commands" });
  const cwdEl = h("span", { class: "term-cwd mono ellipsis" });
  const input = h("input", { class: "input mono", type: "text", placeholder: "Type a command and press Enter…", "aria-label": "Command", autocomplete: "off", spellcheck: false });
  const runBtn = h("button", { class: "btn primary", type: "button" }, icon("play"), "Run");
  const chips = h("div", { class: "term-chips", role: "group", "aria-label": "Suggested commands" });

  el.replaceChildren(
    h(
      "section",
      { class: "panel term-panel" },
      h(
        "div",
        { class: "toolbar" },
        shellSel,
        h("span", { class: "term-cwd-wrap", title: "Commands run in this folder. Use cd to change it." }, icon("folder"), cwdEl),
        h("span", { class: "spacer" }),
        h("button", { class: "btn sm", type: "button", onclick: () => api("POST", "/api/terminal/clear", { path }).then(() => load()).catch((e) => toast(e.message, "bad")) }, icon("ban"), "Clear"),
        h("button", { class: "btn sm", type: "button", title: "Open Windows Terminal (or PowerShell) in this folder for interactive tools", onclick: () => api("POST", "/api/terminal/open-external", { path }).then(() => toast("Opened a terminal window")).catch((e) => toast(e.message, "bad")) }, icon("external"), "Open in Windows Terminal"),
      ),
      out,
      chips,
      h("div", { class: "term-input" }, h("span", { class: "term-prompt", "aria-hidden": "true" }, "❯"), input, runBtn),
    ),
  );

  // ---------------- rendering
  const lineEl = (l) => h("div", { class: `tl ${l.s}` }, l.s === "in" ? `› ${l.m}` : l.m || " ");

  function statusEl(r) {
    if (r.status === "running") return h("span", { class: "term-status running" }, icon("loader", "spin"), `running · ${fmt.duration(Date.now() - r.startedAt) || "0s"}`);
    const took = r.endedAt ? ` · ${fmt.ms(r.endedAt - r.startedAt)}` : "";
    if (r.status === "stopped") return h("span", { class: "term-status stopped" }, icon("stop"), `stopped${took}`);
    return r.exitCode === 0 ? h("span", { class: "term-status ok" }, icon("check"), `done${took}`) : h("span", { class: "term-status bad" }, icon("x"), `exit ${r.exitCode ?? "?"}${took}`);
  }

  function renderHead(b) {
    const r = b.run;
    const running = r.status === "running";
    b.head.replaceChildren(
      ...[
      h("span", { class: "term-cmd" }, h("span", { class: "term-prompt" }, "❯"), r.cmd),
      r.cwd && data && r.cwd.toLowerCase() !== data.root.toLowerCase() ? h("span", { class: "faint mono term-run-cwd", title: r.cwd }, r.cwd) : null,
      h("span", { class: "spacer" }),
      (b.statusWrap = h("span", { class: "term-status-wrap" }, statusEl(r))),
      running
        ? h("button", { class: "btn sm danger", type: "button", onclick: () => stopRun(r.id) }, icon("stop"), "Stop")
        : h("button", { class: "btn ghost icon sm", type: "button", title: "Run again", "aria-label": `Run ${r.cmd} again`, onclick: () => runCommand(r.cmd) }, icon("restart")),
      h("button", { class: "btn ghost icon sm", type: "button", title: "Copy output", "aria-label": "Copy output", onclick: () => copyText([`> ${r.cmd}`, ...b.lines.map((l) => l.m)].join("\n"), "Output copied") }, icon("copy")),
      ].filter(Boolean), // native replaceChildren would print "null"
    );
    b.stdin.hidden = !running;
  }

  function block(r) {
    const head = h("div", { class: "term-head" });
    const body = h("div", { class: "term-out" });
    const stdinInput = h("input", { class: "input mono", type: "text", placeholder: "Input for this command (e.g. y), Enter to send", "aria-label": `Input for ${r.cmd}`, autocomplete: "off", spellcheck: false });
    stdinInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        api("POST", "/api/terminal/input", { path, runId: r.id, text: stdinInput.value }).catch((err) => toast(err.message, "bad"));
        stdinInput.value = "";
      }
    });
    const stdin = h("div", { class: "term-stdin" }, icon("chevron"), stdinInput);
    const root = h("div", { class: "term-run", "data-run": r.id }, head, body, stdin);
    const b = { root, head, body, stdin, run: r, lines: [] };
    blocks.set(r.id, b);
    appendLines(b, r.lines || []);
    renderHead(b);
    return b;
  }

  function appendLines(b, lines) {
    if (!lines.length) return;
    b.lines.push(...lines);
    const frag = document.createDocumentFragment();
    for (const l of lines) frag.append(lineEl(l));
    b.body.append(frag);
    while (b.body.childElementCount > 4000) b.body.firstElementChild.remove();
    scrollDown();
  }

  function renderAll() {
    blocks.clear();
    if (!data.runs.length) {
      out.replaceChildren(h("div", { class: "term-empty" }, h("b", null, "Run commands in ", h("span", { class: "mono" }, data.root)), h("span", null, "npm install, git pull, dotnet build… Output streams here live. Use cd to move into a sub-folder.")));
    } else out.replaceChildren(...data.runs.map((r) => block(r).root));
    cwdEl.textContent = data.cwd;
    cwdEl.title = data.cwd;
    shellSel.replaceChildren(...data.shells.map((s) => h("option", { value: s.id, selected: s.id === data.shell }, s.label)));
    chips.replaceChildren(...data.suggestions.map((c) => h("button", { type: "button", class: "chip-btn mono", title: `Run: ${c}`, onclick: () => runCommand(c) }, c)));
    chips.hidden = !data.suggestions.length;
    follow = true;
    scrollDown();
  }

  function scrollDown() {
    if (follow) out.scrollTop = out.scrollHeight;
  }
  out.addEventListener("scroll", () => (follow = out.scrollHeight - out.scrollTop - out.clientHeight < 40));

  // ---------------- actions
  async function load() {
    try {
      data = await api("GET", `/api/terminal?path=${encodeURIComponent(path)}`);
      renderAll();
    } catch (err) {
      const needsRestart = /not found/i.test(err.message) && !/folder/i.test(err.message);
      out.replaceChildren(
        h(
          "div",
          { class: "term-empty" },
          h("b", null, needsRestart ? "Restart DevHub to turn on the terminal" : "Terminal unavailable"),
          h("span", null, needsRestart ? "The DevHub server was updated. Quit DevHub from its tray icon (or stop npm start) and open it again. Note: that stops the projects DevHub is running." : err.message),
        ),
      );
    }
  }

  async function runCommand(cmd) {
    const command = String(cmd || "").trim();
    if (!command) return;
    if (history.at(-1) !== command) history.push(command);
    saveHistory(history);
    histPos = history.length;
    follow = true;
    try {
      const r = await api("POST", "/api/terminal/run", { path, command, shell: shellSel.value });
      if (/^(cls|clear|clear-host)$/i.test(command)) return load();
      if (/^(cd|chdir|set-location|sl)\b/i.test(command)) setTimeout(load, 150); // refresh the folder shown
      else if (!blocks.has(r.id)) addRun(r);
    } catch (err) {
      toast(err.message, "bad", 5000);
    }
  }

  function addRun(r) {
    if (!data) return;
    if (!data.runs.length) out.replaceChildren();
    data.runs.push(r);
    out.append(block({ ...r, lines: r.lines || [] }).root);
    scrollDown();
  }

  const stopRun = (runId) => api("POST", "/api/terminal/stop", { path, runId }).catch((e) => toast(e.message, "bad"));
  const latestRunning = () => [...blocks.values()].reverse().find((b) => b.run.status === "running");

  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      runCommand(input.value);
      input.value = "";
    } else if (e.key === "ArrowUp" && history.length) {
      e.preventDefault();
      histPos = Math.max(0, histPos - 1);
      input.value = history[histPos] || "";
      requestAnimationFrame(() => input.setSelectionRange(input.value.length, input.value.length));
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      histPos = Math.min(history.length, histPos + 1);
      input.value = history[histPos] || "";
    } else if (e.key === "c" && e.ctrlKey && !input.value && input.selectionStart === input.selectionEnd) {
      const b = latestRunning(); // Ctrl+C on an empty prompt stops the running command
      if (b) {
        e.preventDefault();
        stopRun(b.run.id);
      }
    } else if (e.key === "l" && e.ctrlKey) {
      e.preventDefault();
      api("POST", "/api/terminal/clear", { path }).then(load);
    }
  });
  runBtn.addEventListener("click", () => {
    runCommand(input.value);
    input.value = "";
    input.focus();
  });
  shellSel.addEventListener("change", () => api("POST", "/api/terminal/shell", { path, shell: shellSel.value }).catch((e) => toast(e.message, "bad")));

  // ---------------- live updates
  const mine = (e) => data && e.data?.key === data.key;
  offs.push(
    on("term", (e) => {
      if (!mine(e)) return;
      const b = blocks.get(e.data.runId);
      if (b) appendLines(b, e.data.lines);
    }),
    on("term-status", (e) => {
      if (!mine(e)) return;
      const r = e.data.run;
      const b = blocks.get(r.id);
      if (!b) return addRun({ ...r, lines: [] });
      b.run = { ...b.run, ...r };
      renderHead(b);
    }),
    on("term-cleared", (e) => mine(e) && load()),
  );
  // keep "running · 12s" fresh — only the timer text, so the Stop button isn't rebuilt under the cursor
  const tick = setInterval(() => {
    for (const b of blocks.values()) if (b.run.status === "running") b.statusWrap?.replaceChildren(statusEl(b.run));
  }, 1000);

  load();
  return {
    focus: () => input.focus(),
    destroy() {
      offs.forEach((o) => o());
      clearInterval(tick);
    },
  };
}

/** Terminal in a side drawer — for Workspace projects that may not be registered in DevHub. */
export function openTerminalDrawer(path, name) {
  let term = null;
  const body = h("div", { class: "term-drawer" });
  openDialog({
    title: `Terminal · ${name}`,
    subtitle: path,
    headIcon: "terminal",
    drawer: true,
    wide: true,
    body,
    onOpen() {
      term = mountTerminal(body, { path, name });
      requestAnimationFrame(() => term.focus());
    },
  }).then(() => term?.destroy());
}
