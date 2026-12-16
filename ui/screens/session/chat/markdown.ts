import MarkdownIt from "markdown-it";

// Agent replies are Markdown. Raw HTML in them is shown as text, never run; links open outside
// the app (the feed hands `data-link` to the host, which opens only what the conversation holds).
const md = new MarkdownIt({ html: false, linkify: true });

const defaultLink = md.renderer.rules.link_open
  ?? ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));
md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
  const token = tokens[idx]!;
  token.attrSet("data-link", token.attrGet("href") ?? "");
  token.attrSet("rel", "noopener noreferrer");
  return defaultLink(tokens, idx, options, env, self);
};

export const renderMarkdown = (text: string) => md.render(text);
