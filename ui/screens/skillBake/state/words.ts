import type { Block, DocumentNode, Project, WireBlock, WireNode, WireProject, Words } from "../../../services/bake";

/** The text the editor shows for a field: the user's language is the truth, English only when it is theirs. */
export const shown = (lang: string, w: Words | undefined) => (lang === "en" ? w?.en : w?.user_lang) ?? "";

/**
 * The field as the file holds it. Text unchanged since `before` keeps its words, translation included;
 * changed text drops the translation, so publishing waits until English is written again.
 */
function written(lang: string, text: string, before: Words | undefined): Words {
  if (before && text === shown(lang, before)) return structuredClone(before);
  if (!text) return {};
  return lang === "en" ? { en: text } : { user_lang: text };
}

function flatBlock(lang: string, b: WireBlock): Block {
  return b.kind === "text" ? { ...b, body: shown(lang, b.body) } : { ...b, description: shown(lang, b.description) };
}

/** A file's project in the editor's shape: each translatable field as the text shown, missing lists as empty. */
export function flatten(lang: string, p: WireProject): Project {
  return {
    ...p,
    edges: p.edges ?? [],
    scripts: p.scripts ?? [],
    nodes: p.nodes.map(({ name, description, blocks, ...n }): DocumentNode => ({
      ...n,
      path: n.path ?? "",
      model: n.model ?? "",
      stack: n.stack ?? [],
      name: shown(lang, name),
      ...(description !== undefined ? { description: shown(lang, description) } : {}),
      ...(blocks ? { blocks: blocks.map((b) => flatBlock(lang, b)) } : {}),
    })),
  };
}

/** The editor's project back in the file's shape, compared field by field with what was loaded or last stored. */
export function unflatten(lang: string, p: Project, before: WireProject | undefined): WireProject {
  return {
    ...p,
    nodes: p.nodes.map(({ name, description, blocks, ...n }): WireNode => {
      const old = before?.nodes.find((o) => o.id === n.id);
      const block = (id: string) => old?.blocks?.find((b) => b.id === id);
      return {
        ...n,
        name: written(lang, name, old?.name),
        ...(description !== undefined ? { description: written(lang, description, old?.description) } : {}),
        ...(blocks
          ? {
              blocks: blocks.map((b): WireBlock => {
                const o = block(b.id);
                return b.kind === "text"
                  ? { ...b, body: written(lang, b.body, o?.kind === "text" ? o.body : undefined) }
                  : { ...b, description: written(lang, b.description, o?.kind === "auto" ? o.description : undefined) };
              }),
            }
          : {}),
      };
    }),
  };
}
