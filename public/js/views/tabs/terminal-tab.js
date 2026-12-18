import { project } from "../../store.js";
import { mountTerminal } from "../../terminal.js";

export function mount(el, id) {
  const p = project(id);
  const term = mountTerminal(el, { path: p.path, name: p.name });
  requestAnimationFrame(() => term.focus());
  return term;
}
