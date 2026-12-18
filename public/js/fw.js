// Framework marks for project tiles: simple glyphs in each framework's colour, so a project's stack reads at a glance.
import { h } from "./ui.js";

const NS = "http://www.w3.org/2000/svg";
const svg = (body) => {
  const el = document.createElementNS(NS, "svg");
  el.setAttribute("viewBox", "0 0 24 24");
  el.setAttribute("aria-hidden", "true");
  el.classList.add("fw-svg");
  el.innerHTML = body;
  return el;
};
const text = (t, size = 10, weight = 800) => `<text x="12" y="12" dy=".36em" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="${size}" font-weight="${weight}" fill="currentColor">${t}</text>`;

// [match, label, colour (light-dark ok), glyph]
const MARKS = [
  [/ionic/i, "Ionic", "#3880ff", `<circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="2.4"/><circle cx="12" cy="12" r="3.6" fill="currentColor"/><circle cx="18" cy="6" r="1.8" fill="currentColor"/>`],
  [/angular/i, "Angular", "#dd0031", `<path d="M12 2 3 5.3l1.4 11.9L12 22l7.6-4.8L21 5.3Z" fill="currentColor"/><path d="M12 5.2 7.1 16.4h1.8l1-2.5h4.2l1 2.5h1.8Zm-1.4 7.2L12 9l1.4 3.4Z" fill="#fff"/>`],
  [/next/i, "Next.js", "light-dark(#111, #f4f4f5)", `<circle cx="12" cy="12" r="10" fill="currentColor"/><path d="M8.6 7.6v8.8M8.6 7.6l7.6 10M15.4 7.6v5.6" style="stroke: var(--surface)" stroke-width="1.7" fill="none" stroke-linecap="round"/>`],
  [/nuxt/i, "Nuxt", "#00dc82", `<path d="M13.4 18.5h6.9c.8 0 1.2-.8.8-1.5l-4.6-8c-.4-.7-1.3-.7-1.7 0l-1.2 2-2.4-4.1c-.4-.7-1.3-.7-1.7 0L2.6 17c-.4.7 0 1.5.8 1.5h4.4" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>`],
  [/svelte/i, "Svelte", "#ff3e00", `<path d="M17.6 4.3c-1.9-2.7-5.6-3.4-8.3-1.7L4.7 5.5a5.3 5.3 0 0 0-2.4 3.6 5.6 5.6 0 0 0 .6 3.6 5.3 5.3 0 0 0-.8 2 5.7 5.7 0 0 0 1 4.3c1.9 2.7 5.6 3.4 8.3 1.7l4.6-2.9a5.3 5.3 0 0 0 2.4-3.6 5.6 5.6 0 0 0-.6-3.6 5.3 5.3 0 0 0 .8-2 5.7 5.7 0 0 0-1-4.3Z" fill="currentColor"/><path d="M10.3 19a3.4 3.4 0 0 1-3.7-1.4 3.2 3.2 0 0 1-.5-2.4l.1-.4.1-.3.3.2a7.6 7.6 0 0 0 2.2 1.1l.2.1v.2a1 1 0 0 0 .2.6 1 1 0 0 0 1.1.4.9.9 0 0 0 .3-.1l4.6-2.9a.9.9 0 0 0 .4-.6 1 1 0 0 0-.2-.7 1 1 0 0 0-1.1-.4l-.3.1-1.8 1.1a3.4 3.4 0 0 1-4.6-1 3.2 3.2 0 0 1-.6-2.4 3 3 0 0 1 1.4-2L13 5.3a3.4 3.4 0 0 1 4.7 1 3.2 3.2 0 0 1 .5 2.4l-.1.4-.1.3-.3-.2a7.6 7.6 0 0 0-2.2-1.1l-.2-.1v-.2a1 1 0 0 0-.2-.6 1 1 0 0 0-1.1-.4l-.3.1-4.6 2.9a.9.9 0 0 0-.4.6 1 1 0 0 0 .2.7 1 1 0 0 0 1.1.4l.3-.1 1.8-1.1a3.4 3.4 0 0 1 4.6 1 3.2 3.2 0 0 1 .6 2.4 3 3 0 0 1-1.4 2L11 18.7l-.7.3Z" fill="#fff"/>`],
  [/remix/i, "Remix", "light-dark(#121212, #e4e4e7)", text("R", 13)],
  [/astro/i, "Astro", "#ff5d01", `<path d="M8.6 17.2c-.9-.8-1.1-2.4-.8-3.6.6.7 1.4 1 2.3 1.1 1.4.2 2.8.1 4.1-.6.1.4.2.7.1 1.1 0 1-.6 1.9-1.4 2.4l-.6.4c-.9.6-1.1 1.2-.8 2.2v.1c-.3-.1-.5-.4-.7-.7-.3-.4-.4-.9-.4-1.4 0-.3 0-.5-.1-.7-.1-.6-.6-.9-1.1-.9-.2 0-.4.2-.6.6Z" fill="currentColor"/><path d="M4.3 15.4s2.4-1.2 4.8-1.2l1.8-5.6c.1-.3.3-.4.5-.4h1.2c.2 0 .4.1.5.4l1.8 5.6c2.9 0 4.8 1.2 4.8 1.2L15.8 4.3c-.1-.4-.3-.6-.7-.6H8.9c-.3 0-.6.2-.7.6Z" fill="currentColor"/>`],
  [/expo/i, "Expo", "light-dark(#111, #f4f4f5)", `<path d="M11.4 5.8c.3-.4.9-.4 1.2 0l7.2 11.4c.3.5-.2 1-.7.8-.8-.4-3.6-5.3-6.5-8.9-.4-.5-.8-.5-1.2 0-2.9 3.6-5.7 8.5-6.5 8.9-.5.2-1-.3-.7-.8Z" fill="currentColor"/>`],
  [/react|cra/i, "React", "#149eca", `<circle cx="12" cy="12" r="2" fill="currentColor"/><g fill="none" stroke="currentColor" stroke-width="1.3"><ellipse cx="12" cy="12" rx="10" ry="3.9"/><ellipse cx="12" cy="12" rx="10" ry="3.9" transform="rotate(60 12 12)"/><ellipse cx="12" cy="12" rx="10" ry="3.9" transform="rotate(120 12 12)"/></g>`],
  [/vue/i, "Vue", "#42b883", `<path d="M2 3.5h4l6 10.3 6-10.3h4L12 20.5Z" fill="currentColor"/><path d="M6.2 3.5h3.5L12 7.6l2.3-4.1h3.5L12 13.6Z" fill="#35495e"/>`],
  [/vite/i, "Vite", "#646cff", `<path d="M21.5 4.2 12.6 20.3c-.2.4-.7.4-.9 0L2.5 4.2c-.2-.4.1-.8.5-.8l8.9 1.6h.2l8.9-1.6c.4-.1.7.4.5.8Z" fill="currentColor"/><path d="M15.9 3.1 9.3 4.4c-.1 0-.2.1-.2.2l-.4 6.9c0 .2.1.3.3.3l1.8-.4c.2 0 .3.1.3.3l-.5 2.6c0 .2.1.3.3.3l1.1-.3c.2 0 .3.1.3.3l-.9 4.2c0 .3.3.4.4.2l.1-.2 4.4-8.8c.1-.2 0-.3-.2-.3l-1.9.4c-.2 0-.3-.1-.3-.3l1.2-4.3c.1-.2-.1-.3-.3-.3Z" fill="#ffbd2e"/>`],
  [/webpack/i, "Webpack", "#8dd6f9", `<path d="m12 2 9 5v10l-9 5-9-5V7Z" fill="currentColor"/><path d="m12 7 4.5 2.5v5L12 17l-4.5-2.5v-5Z" fill="#1c78c0"/>`],
  [/jquery/i, "jQuery", "#0769ad", text("jQ", 10)],
  [/nest/i, "NestJS", "#e0234e", `<path d="m12 2 8.7 5v10L12 22l-8.7-5V7Z" fill="currentColor"/>${text("N", 9).replace('fill="currentColor"', 'fill="#fff"')}`],
  [/express|koa|fastify|hapi|^node/i, "Node.js", "#5fa04e", `<path d="m12 2 8.7 5v10L12 22l-8.7-5V7Z" fill="currentColor"/>${text("JS", 7.5).replace('fill="currentColor"', 'fill="#fff"')}`],
  [/asp\.net|\.net|dotnet|c#/i, ".NET", "#512bd4", `<rect x="2" y="2" width="20" height="20" rx="5" fill="currentColor"/>${text(".NET", 6.6).replace('fill="currentColor"', 'fill="#fff"')}`],
  [/django/i, "Django", "#0c4b33", `<rect x="2" y="2" width="20" height="20" rx="5" fill="currentColor"/>${text("dj", 10).replace('fill="currentColor"', 'fill="#fff"')}`],
  [/fastapi/i, "FastAPI", "#009688", `<circle cx="12" cy="12" r="10" fill="currentColor"/><path d="M13.4 4.8 7.6 13.2h4l-1 6 5.8-8.4h-4Z" fill="#fff"/>`],
  [/flask/i, "Flask", "light-dark(#3b3b3b, #d4d4d8)", `<path d="M9 3h6M10 3v6l-5 9.5c-.5 1 .2 2.5 1.4 2.5h11.2c1.2 0 1.9-1.5 1.4-2.5L14 9V3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M7.6 15h8.8l1.6 3.5H6Z" fill="currentColor"/>`],
  [/spring/i, "Spring Boot", "#6db33f", `<path d="M20 3.5C11 3 4.5 8 4.8 15.2 5 19 8 21 11 21c6.5 0 9.5-7 9-17.5ZM7.5 18.5c2-5 5.5-8.5 10-10.5-3.5 3-6.5 6.5-10 10.5Z" fill="currentColor"/>`],
  [/python/i, "Python", "#3776ab", text("Py", 10)],
];

/** { label, color, el } for a framework name, or null if unknown. */
export function fwMark(framework) {
  const f = String(framework || "");
  const m = f && MARKS.find(([re]) => re.test(f));
  return m ? { label: m[1], color: m[2], glyph: m[3] } : null;
}

/** Project tile: the framework's mark, or the first letter of the name in the project colour. */
export function fwTile(p, { size = "", title } = {}) {
  const fw = p.framework || "";
  const m = fwMark(fw);
  if (m) return h("span", { class: `row-tile fw ${size}`, title: title ?? fw, style: { color: m.color } }, svg(m.glyph));
  const letter = (String(p.name || "").match(/[A-Za-z0-9]/)?.[0] || "?").toUpperCase();
  const color = p.color || "var(--accent)";
  return h("span", { class: `row-tile ${size}`, title: title ?? (fw || (p.kind === "backend" ? "Backend" : "Frontend")), style: { background: `color-mix(in srgb, ${color} 14%, transparent)`, color } }, letter);
}

/** Bare glyph (sidebar, small places). */
export function fwGlyph(p) {
  const m = fwMark(p.framework);
  if (!m) return null;
  const el = svg(m.glyph);
  el.style.color = m.color;
  return el;
}
