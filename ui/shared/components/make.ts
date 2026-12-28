/** An element with its class and what is in it, for the pages drawn before any UI's code is there. */
export function make<K extends keyof HTMLElementTagNameMap>(tag:K, look:string, ...inside:(Node|string)[]) {
  const made = document.createElement(tag);
  made.className = look;
  made.append(...inside);
  return made;
}
