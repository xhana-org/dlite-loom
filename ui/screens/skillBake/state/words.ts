import type { Block, DocumentNode, Project, WireBlock, WireNode, WireProject, Words } from "../../../services/bake";

/** The text the editor shows for a field: its `text`, the truth in the document's language. */
export const shown = (w: Words | undefined) => w?.text ?? "";

/**
 * The field as the file holds it. Text unchanged since `before` keeps its words, English included;
 * changed text drops the English, so publishing waits until it is written again.
 */
function written(text: string, before: Words | undefined): Words | undefined {
  if (before && text === shown(before)) return structuredClone(before);
  return text ? { text } : undefined;
}

function flatBlock(b: WireBlock): Block {
  return b.kind === "text" ? { ...b, body: shown(b.body) } : { ...b, description: shown(b.description) };
}

/** A file's project in the editor's shape: each translatable field as the text shown, missing lists as empty. */
export function flatten(p: WireProject): Project {
  return {
    ...p,
    edges: p.edges ?? [],
    scripts: p.scripts ?? [],
    nodes: p.nodes.map(({ name, description, blocks, ...n }): DocumentNode => ({
      ...n,
      path: n.path ?? "",
      model: n.model ?? "",
      stack: n.stack ?? [],
      name: shown(name),
      ...(description !== undefined ? { description: shown(description) } : {}),
      ...(blocks ? { blocks: blocks.map(flatBlock) } : {}),
    })),
  };
}

/** The editor's project back in the file's shape, compared field by field with what was loaded or last stored. */
export function unflatten(p: Project, before: WireProject | undefined): WireProject {
  return {
    ...p,
    nodes: p.nodes.map(({ name, description, blocks, ...n }): WireNode => {
      const old = before?.nodes.find((o) => o.id === n.id);
      const block = (id: string) => old?.blocks?.find((b) => b.id === id);
      return {
        ...n,
        name: written(name, old?.name),
        ...(description !== undefined ? { description: written(description, old?.description) } : {}),
        ...(blocks
          ? {
              blocks: blocks.map((b): WireBlock => {
                const o = block(b.id);
                return b.kind === "text"
                  ? { ...b, body: written(b.body, o?.kind === "text" ? o.body : undefined) }
                  : { ...b, description: written(b.description, o?.kind === "auto" ? o.description : undefined) };
              }),
            }
          : {}),
      };
    }),
  };
}
