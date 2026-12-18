import type { CatalogModel, Effort, ModelChoice, Provider } from "../../../services/bake";

// Tab-indented catalog text: provider → model → effort, plus "? note" for when
// to use the item above it. Parsed while typing, so it stays proportional to
// the user's own lines (SUI:core 4.3 interaction-loop exception).
function depth(line: string) {
  const lead = /^[\t ]*/.exec(line)?.[0] ?? "";
  let level = 0, spaces = 0;
  for (const ch of lead) {
    if (ch === "\t") { level++; spaces = 0; }
    else if (++spaces === 2) { level++; spaces = 0; }
  }
  return level;
}

export function parseCatalog(text: string): Provider[] {
  const catalog: Provider[] = [];
  let provider: Provider | undefined;
  let model: CatalogModel | undefined;
  let effort: Effort | undefined;
  for (const line of text.split(/\r?\n/)) {
    const value = line.trim();
    if (!value) continue;
    const level = depth(line);
    if (value.startsWith("?")) {
      // A note belongs to the latest effort under the current model, else to the model.
      const target = effort ?? model;
      const note = value.slice(1).trim();
      if (target && note) target.when = [target.when, note].filter(Boolean).join("\n");
    } else if (level === 0) {
      // A repeated provider, model or effort continues the earlier entry instead of duplicating it.
      provider = catalog.find((p) => p.name === value);
      if (!provider) catalog.push(provider = { name: value, models: [] });
      model = effort = undefined;
    } else if (level === 1 && provider) {
      model = provider.models.find((m) => m.name === value);
      if (!model) provider.models.push(model = { name: value, efforts: [] });
      effort = undefined;
    } else if (level >= 2 && model) {
      effort = model.efforts.find((e) => e.name === value);
      if (!effort) model.efforts.push(effort = { name: value });
    }
  }
  return catalog;
}

export function formatCatalog(catalog: Provider[]) {
  const lines: string[] = [];
  for (const p of catalog) {
    lines.push(p.name);
    for (const m of p.models) {
      lines.push("\t" + m.name);
      for (const note of m.when?.split("\n") ?? []) lines.push("\t\t? " + note);
      for (const e of m.efforts) {
        lines.push("\t\t" + e.name);
        for (const note of e.when?.split("\n") ?? []) lines.push("\t\t\t? " + note);
      }
    }
  }
  return lines.join("\n");
}

export const choiceKey = (c: Pick<ModelChoice, "provider" | "model" | "effort">) =>
  [c.provider, c.model, c.effort].filter(Boolean).join("/");

/** Every selectable leaf: one per effort, or the bare model when it has none. */
export function catalogChoices(catalog: Provider[]) {
  return catalog.flatMap((p) => p.models.flatMap((m) =>
    (m.efforts.length ? m.efforts : [undefined]).map((e) =>
      ({ provider: p.name, model: m.name, effort: e?.name, note: e?.when ?? m.when }))));
}

/** Most recent first, without duplicates, bounded per model. */
export function remember(history: Record<string, string[]>, key: string, when: string) {
  const text = when.trim();
  if (!text) return history;
  return { ...history, [key]: [text, ...(history[key] ?? []).filter((t) => t !== text)].slice(0, 20) };
}
