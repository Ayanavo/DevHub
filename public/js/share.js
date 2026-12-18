// Public links: puts a project on an https URL that opens from any network (ngrok or Cloudflare tunnel on this PC).
import { h, icon, toast, copyText, confirmDialog } from "./ui.js";
import { state, api } from "./store.js";

export const shareOf = (p) => p.runtime?.share || null;
export const isShared = (p) => ["online", "starting"].includes(shareOf(p)?.status);

export async function startShare(p) {
  if (!state.local) return toast("Public links can only be started on the DevHub machine.", "bad");
  let prov;
  try {
    prov = await api("GET", "/api/share/providers");
  } catch (err) {
    return toast(err.message, "bad", 5000);
  }
  if (!prov.available) return toast(prov.problem, "bad", 8000);
  const others = state.projects.filter((x) => x.id !== p.id && isShared(x));
  const replaces = !prov.provider.multi && others.length ? ` ${others.map((x) => x.name).join(", ")} will stop being shared, because ${prov.provider.name} on this account shares one project at a time.` : "";
  const ok = await confirmDialog({
    title: `Share ${p.name} on a public link?`,
    message: `DevHub opens an https link through ${prov.provider.name} that works from any network: a phone on mobile data, a colleague elsewhere. Anyone who has the link can open the app while it's shared.${replaces}`,
    confirm: "Create public link",
  });
  if (!ok) return;
  toast(`Opening a public link for ${p.name}…`, "info");
  try {
    const s = await api("POST", `/api/projects/${p.id}/share`);
    if (s?.url) {
      copyText(s.url);
      toast(`${p.name} is public at ${s.url} (link copied)`, "ok", 6000);
    }
  } catch (err) {
    toast(err.message, "bad", 8000);
  }
}

export async function stopShare(p) {
  try {
    await api("POST", `/api/projects/${p.id}/unshare`);
    toast(`${p.name} is no longer shared`);
  } catch (err) {
    toast(err.message, "bad", 5000);
  }
}

/** Menu entries for a project's "more" menu. */
export function shareMenuItems(p) {
  if (!state.local) return [];
  const s = shareOf(p);
  if (s?.status === "online" && s.url)
    return [
      { label: "Copy public link", icon: "copy", run: () => copyText(s.url) },
      { label: "Open public link", icon: "globe", run: () => window.open(s.url, "_blank", "noopener") },
      { label: "Stop sharing", icon: "ban", run: () => stopShare(p) },
    ];
  if (s?.status === "starting") return [{ label: "Stop sharing", icon: "ban", run: () => stopShare(p) }];
  return [{ label: "Share public link…", icon: "globe", run: () => startShare(p) }];
}

/** Small marker next to a project's port in lists. */
export function shareBadge(p) {
  const s = shareOf(p);
  if (!s || !["online", "starting"].includes(s.status)) return null;
  return h(
    "a",
    { class: `share-badge ${s.status}`, href: s.url || "#", target: "_blank", rel: "noopener", title: s.url ? `Public link: ${s.url}` : "Opening public link…", onclick: (e) => (e.stopPropagation(), s.url || e.preventDefault()) },
    icon("globe"),
    s.status === "starting" ? "Sharing…" : "Public",
  );
}

/** Banner on the project page while a public link exists (or failed). */
export function shareBanner(p) {
  const s = shareOf(p);
  if (!s) return null;
  if (s.status === "stopped") return s.note ? h("div", { class: "notice share-banner" }, icon("info"), h("div", null, h("b", null, "Not shared anymore"), h("p", null, s.note))) : null;
  if (s.status === "error")
    return h(
      "div",
      { class: "notice warn share-banner" },
      icon("alert"),
      h("div", { class: "grow" }, h("b", null, "The public link isn't working"), h("p", null, s.error || "The tunnel stopped.")),
      state.local ? h("div", { class: "share-actions" }, h("button", { class: "btn sm", onclick: () => startShare(p) }, icon("restart"), "Try again"), h("button", { class: "btn sm ghost", onclick: () => stopShare(p) }, "Dismiss")) : null,
    );
  if (s.status === "starting") return h("div", { class: "notice share-banner" }, icon("loader"), h("div", null, h("b", null, "Opening a public link…"), h("p", null, `Through ${s.provider}, to ${s.target}.`)));
  const notes = [`Anyone with this link can open ${p.name}. Shared through ${s.provider} to the ${s.target}${s.target.startsWith("monitoring") ? ", so visitors' API calls, routes and errors show up here too" : ""}.`];
  if (p.kind !== "backend") notes.push("If the app calls an API on localhost, those calls will fail on other devices. Point the app at an address they can reach.");
  return h(
    "div",
    { class: "notice ok share-banner" },
    icon("globe"),
    h(
      "div",
      { class: "grow" },
      h("b", null, "Public link"),
      h("div", { class: "share-url" }, h("a", { class: "mono", href: s.url, target: "_blank", rel: "noopener" }, s.url)),
      ...notes.map((n) => h("p", null, n)),
    ),
    h(
      "div",
      { class: "share-actions" },
      h("button", { class: "btn sm", onclick: () => copyText(s.url) }, icon("copy"), "Copy"),
      h("a", { class: "btn sm", href: s.url, target: "_blank", rel: "noopener" }, icon("external"), "Open"),
      state.local ? h("button", { class: "btn sm danger", onclick: () => stopShare(p) }, icon("ban"), "Stop sharing") : null,
    ),
  );
}
