import { createEffect, createMemo } from "solid-js";
import { previewPath } from "../../../services/files";
import { Prose } from "../chat/Prose";
import { renderMarkdown } from "../chat/markdown";
import { beside, linkPart, linkPath, slug, withFrontMatter } from "./markdownFile";
import * as css from "./MarkdownView.css";

/** A picture of the file's own waits for the host to read it: its path is none of the app's addresses. */
const heldPictures = (html: string) => html.replace(/<img src="(?!https?:|data:)/g, '<img data-src="');

/** A Markdown file as it reads. `onOpen` takes a link: a web address, or a path as the file has it. */
export function MarkdownView(props: { path: string; text: string; onOpen: (target: string) => void }) {
  let page!: HTMLDivElement;
  const html = createMemo(() => heldPictures(renderMarkdown(withFrontMatter(props.text))), { name: "MarkdownView.html" });
  createEffect(() => [props.path, html()] as const, ([path]) => {
    let gone = false;
    for (const img of page.querySelectorAll<HTMLImageElement>("img[data-src]")) {
      void previewPath(beside(path, linkPath(img.dataset.src!)), null).then(found => {
        if (!gone && found?.kind === "image") img.src = `data:${found.mime ?? "image/png"};base64,${found.text}`;
      }, () => {});
    }
    return () => { gone = true; };
  });

  function follow(e: MouseEvent | KeyboardEvent) {
    const link = e.target instanceof Element ? e.target.closest<HTMLElement>("[data-link]") : null;
    if (!link || e instanceof KeyboardEvent && e.key !== "Enter") return;
    // The app's own window never goes to a page's link.
    e.preventDefault();
    if (e instanceof MouseEvent && window.getSelection()?.toString()) return;
    const target = link.dataset.link!;
    if (/^https?:/i.test(target)) return props.onOpen(target);
    const path = linkPath(target);
    if (path) { if (!/^[a-z][a-z0-9+.-]+:/i.test(path)) props.onOpen(path); return; }
    const part = linkPart(target);
    [...page.querySelectorAll("h1, h2, h3, h4, h5, h6")].find(h => slug(h.textContent ?? "") === part)?.scrollIntoView({ block: "start" });
  }

  return <div class={css.view} data-text-region="" tabindex={0} onClick={follow} onKeyDown={follow}>
    <div ref={page} class={css.page}><Prose html={html()} /></div>
  </div>;
}
