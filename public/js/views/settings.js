import { h, icon, toast, copyText, confirmDialog, fmt, pageHead } from "../ui.js";
import { state, api, loadState } from "../store.js";

const ACCENTS = [
  ["ink", "Ink", "#18181b"],
  ["violet", "Violet", "#5b3fde"],
  ["slate", "Slate", "#475569"],
  ["navy", "Navy", "#1f4fd1"],
  ["teal", "Teal", "#0f766e"],
  ["rose", "Rose", "#be185d"],
];

export function mount({ el, head }) {
  pageHead(head, { icon: "settings", title: "Settings", sub: `DevHub ${state.version} · remote access, server and appearance`, crumbs: [{ label: "Settings" }] });

  const render = () => {
    const s = state.settings;
    const local = state.local;
    const remoteUrls = (s.lan || []).map((ip) => `http://${ip}:${s.port}/?token=${s.token || "<token>"}`);
    const rootsBox = h("textarea", { class: "input", rows: 2, disabled: !local, style: { width: "100%", marginTop: "8px" }, "aria-label": "Workspace folders", spellcheck: false }, (s.workspaceRoots || []).join("\n"));
    const tokenBox = h("input", { class: "input mono", type: "password", readonly: true, value: s.token || "Only visible on the DevHub machine", style: { flex: 1 }, "aria-label": "Access token" });

    el.replaceChildren(
      h(
        "div",
        { class: "stack" },
        !local ? h("div", { class: "notice warn" }, icon("wifi"), h("div", null, h("b", null, "You're connected remotely"), h("p", null, "You can start, stop and monitor projects. Adding, editing and removing projects, and changing settings, is only possible on the DevHub machine itself."))) : null,
        // DevHub phone app (src-tauri/src/mobile.rs): switch to another PC
        window.devhubMobile
          ? h("section", { class: "panel" }, h("div", { class: "setting" }, h("div", { class: "grow" }, h("b", null, "This phone"), h("span", { class: "d" }, `Connected to ${location.host}.`)), h("button", { class: "btn sm", onclick: () => window.devhubMobile.changePc() }, icon("wifi"), "Change PC")))
          : null,

        h(
          "section",
          { class: "panel" },
          h("div", { class: "panel-head" }, h("h2", null, icon("wifi"), "Remote access")),
          h(
            "div",
            { class: "setting" },
            h("div", { class: "grow" }, h("b", null, "Allow other devices on the network"), h("span", { class: "d" }, "Listen on all network interfaces so your phone or another PC can open the dashboard and start / stop projects. Other devices need the access token; this machine never does.")),
            h(
              "label",
              { class: "switch" },
              h("input", {
                type: "checkbox",
                role: "switch",
                checked: s.remote,
                disabled: !local,
                "aria-label": "Allow remote access",
                onchange: async (e) => {
                  const on = e.target.checked;
                  if (on && !(await confirmDialog({ title: "Turn on remote access?", message: "Anyone on your network who has the access token can start and stop your dev servers and read their logs and API traffic. Monitoring proxies also become reachable from the network.", confirm: "Turn on" }))) {
                    e.target.checked = false;
                    return;
                  }
                  await save({ remote: on });
                },
              }),
            ),
          ),
          s.remote
            ? h(
                "div",
                { class: "setting", style: { alignItems: "flex-start" } },
                h(
                  "div",
                  { class: "grow stack", style: { gap: "8px" } },
                  h("b", null, "Open from another device"),
                  remoteUrls.length ? remoteUrls.map((u) => h("div", { class: "codebox" }, u, h("button", { type: "button", class: "btn sm ghost icon", "aria-label": "Copy link", onclick: () => copyText(u, "Link copied") }, icon("copy")))) : h("span", { class: "d" }, "No network interface found."),
                  h("span", { class: "d" }, "The link signs the device in once (cookie for 30 days). If the page doesn't load, allow Node.js through Windows Firewall for private networks."),
                ),
              )
            : null,
          h(
            "div",
            { class: "setting" },
            h("div", { class: "grow" }, h("b", null, "Access token"), h("span", { class: "d" }, "Required for every device except this one. Regenerate it to sign out all remote devices."), h("div", { class: "row", style: { marginTop: "8px" } }, tokenBox, local ? h("button", { class: "btn sm", onclick: () => (tokenBox.type = tokenBox.type === "password" ? "text" : "password") }, "Show") : null, local ? h("button", { class: "btn sm", onclick: () => copyText(s.token, "Token copied") }, icon("copy"), "Copy") : null, local ? h("button", { class: "btn sm danger", onclick: regen }, icon("key"), "Regenerate") : null)),
          ),
        ),

        h(
          "section",
          { class: "panel" },
          h("div", { class: "panel-head" }, h("h2", null, icon("folder"), "Workspace folders")),
          h(
            "div",
            { class: "setting", style: { alignItems: "flex-start" } },
            h("div", { class: "grow" }, h("b", null, "Folders to scan"), h("span", { class: "d" }, "The Workspace page lists every frontend and backend project in these folders (up to 5 levels deep). One folder per line."), rootsBox),
            h("button", { class: "btn sm", disabled: !local, onclick: () => save({ workspaceRoots: rootsBox.value.split(/\r?\n/).map((x) => x.trim()).filter(Boolean) }) }, "Save"),
          ),
        ),

        h(
          "section",
          { class: "panel" },
          h("div", { class: "panel-head" }, h("h2", null, icon("settings"), "Server")),
          numberSetting("Dashboard port", "Where this dashboard runs. Changing it moves the dashboard; you'll be redirected.", "port", s.port, 1024, 65535, local),
          numberSetting("First proxy port", "New projects get the next free monitoring-proxy port from here.", "proxyBasePort", s.proxyBasePort, 1024, 65000, local),
          numberSetting("Stats interval (seconds)", "How often CPU and memory are sampled. Takes effect after a DevHub restart.", "statsIntervalSec", s.statsIntervalSec, 2, 60, local),
          s.dataDir ? h("div", { class: "setting" }, h("div", { class: "grow" }, h("b", null, "Data folder"), h("span", { class: "d mono" }, s.dataDir), h("div", { class: "d" }, `Keeps the newest ${fmt.num(s.retainApiCalls)} API calls and ${fmt.num(s.retainLogLines)} console lines per project.`))) : null,
        ),

        h("section", { class: "panel" }, h("div", { class: "panel-head" }, h("h2", null, icon("sun"), "Appearance")), h("div", { class: "setting" }, h("div", { class: "grow" }, h("b", null, "Theme"), h("span", { class: "d" }, "Saved in this browser only.")), themeSeg()), h("div", { class: "setting" }, h("div", { class: "grow" }, h("b", null, "Accent color"), h("span", { class: "d" }, "Buttons, highlights and the sidebar. Saved in this browser only.")), accentPicker())),

        h(
          "section",
          { class: "panel" },
          h("div", { class: "panel-head" }, h("h2", null, icon("code"), "Monitoring without the proxy")),
          h(
            "div",
            { class: "panel-body stack", style: { gap: "10px" } },
            h("p", { class: "muted", style: { margin: 0 } }, "The proxy needs no code changes. If you'd rather open the dev server directly, add this tag to the app's index.html (development only — remove it before a production build). Replace PROJECT_ID with the id from the project's URL in DevHub (#/p/PROJECT_ID)."),
            h("div", { class: "codebox" }, `<script src="http://localhost:${s.port}/agent.js?p=PROJECT_ID"></script>`, h("button", { type: "button", class: "btn sm ghost icon", "aria-label": "Copy snippet", onclick: () => copyText(`<script src="http://localhost:${s.port}/agent.js?p=PROJECT_ID"></script>`) }, icon("copy"))),
          ),
        ),

        h(
          "section",
          { class: "panel" },
          h("div", { class: "panel-head" }, h("h2", null, icon("terminal"), "Keyboard shortcuts")),
          h("div", { class: "panel-body" }, h("dl", { class: "kv" }, h("dt", null, h("code", null, "g o")), h("dd", null, "Overview"), h("dt", null, h("code", null, "g s")), h("dd", null, "Settings"), h("dt", null, h("code", null, "1 – 9")), h("dd", null, "Jump to project 1–9"))),
        ),
      ),
    );
  };

  function numberSetting(title, desc, key, value, min, max, enabled) {
    const input = h("input", { class: "input num", type: "number", min, max, value, disabled: !enabled, style: { width: "110px" }, "aria-label": title });
    const btn = h("button", { class: "btn sm", disabled: true, onclick: () => save({ [key]: Number(input.value) }) }, "Save");
    input.addEventListener("input", () => (btn.disabled = !enabled || Number(input.value) === value || !input.checkValidity()));
    return h("div", { class: "setting" }, h("div", { class: "grow" }, h("b", null, title), h("span", { class: "d" }, desc)), input, btn);
  }

  function themeSeg() {
    const meta = document.querySelector('meta[name="color-scheme"]');
    const cur = meta.content === "light" || meta.content === "dark" ? meta.content : "system";
    const sysDark = matchMedia("(prefers-color-scheme: dark)").matches;
    const seg = h(
      "div",
      { class: "seg", role: "group", "aria-label": "Theme" },
      [
        ["system", `System (${sysDark ? "dark" : "light"})`],
        ["light", "Light"],
        ["dark", "Dark"],
      ].map(([v, l]) => h("button", { type: "button", "aria-pressed": String(cur === v), dataset: { v } }, l)),
    );
    seg.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      const v = b.dataset.v;
      try {
        if (v === "system") localStorage.removeItem("color-scheme");
        else localStorage.setItem("color-scheme", v);
      } catch {
        /* apply anyway */
      }
      meta.content = v === "system" ? "light dark" : v;
      seg.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    });
    return seg;
  }

  function accentPicker() {
    const cur = document.documentElement.dataset.accent || "ink";
    const box = h(
      "div",
      { class: "accent-picker", role: "radiogroup", "aria-label": "Accent color" },
      ACCENTS.map(([v, label, color]) =>
        h("button", { type: "button", role: "radio", "aria-checked": String(cur === v), title: label, dataset: { v } }, h("span", { class: "sw", style: { background: color } }), label),
      ),
    );
    box.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      const v = b.dataset.v;
      try {
        if (v === "ink") localStorage.removeItem("accent");
        else localStorage.setItem("accent", v);
      } catch {
        /* apply anyway */
      }
      if (v === "ink") delete document.documentElement.dataset.accent;
      else document.documentElement.dataset.accent = v;
      box.querySelectorAll("button").forEach((x) => x.setAttribute("aria-checked", String(x === b)));
    });
    return box;
  }

  async function save(patch) {
    try {
      const res = await api("PUT", "/api/settings", patch);
      if (res.rebind) {
        toast("Restarting the dashboard server…", "info");
        const port = patch.port || state.settings.port;
        setTimeout(() => {
          if (patch.port && Number(patch.port) !== Number(location.port)) location.href = `${location.protocol}//${location.hostname}:${port}/#/settings`;
          else location.reload();
        }, 1200);
        return;
      }
      toast("Settings saved");
      await loadState();
      render();
    } catch (err) {
      toast(err.message, "bad");
      render();
    }
  }

  async function regen() {
    if (!(await confirmDialog({ title: "Regenerate access token?", message: "Every remote device will have to sign in again with the new token.", confirm: "Regenerate", danger: true }))) return;
    await api("POST", "/api/settings/token");
    toast("New token generated");
    await loadState();
    render();
  }

  render();
  window.addEventListener("themechange", render);
  return { onState: render, destroy: () => window.removeEventListener("themechange", render) };
}
