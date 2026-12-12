import * as local from "./Document.css";

export type Prompt = { before:string; text:string; after:string; yaml:boolean };

export function mountPrompt(
  host:HTMLElement, prompt:Prompt, original:string,
  save:(source:string, reset:boolean)=>void,
) {
  const panel = document.createElement("span");
  panel.className = local.prompt;
  const input = document.createElement("textarea");
  input.className = local.promptText;
  input.setAttribute("aria-label",(host.title || "블록")+" 프롬프트");
  input.rows = 1;
  const display = document.createElement("span");
  display.className = local.promptDisplay;
  display.tabIndex = 0;
  display.setAttribute("role","button");
  display.setAttribute("aria-label",input.getAttribute("aria-label") ?? "프롬프트");
  display.textContent = prompt.text || "프롬프트 입력";
  input.hidden = true;
  function edit() {
    if (!window.getSelection()?.isCollapsed) return;
    display.hidden = true;
    input.hidden = false;
    input.focus();
    input.select();
  }
  display.onclick = edit;
  display.onkeydown = e => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      edit();
    }
  };
  input.value = prompt.text;
  input.placeholder = "프롬프트 입력";
  input.spellcheck = false;
  const reset = document.createElement("button");
  reset.type = "button";
  reset.textContent = "리셋";
  reset.disabled = input.value === original;
  let last = prompt.text;
  const apply = () => {
    const text = input.value;
    const invalid = text.includes("{{") || text.includes("}}") ||
      (prompt.yaml && (!/^[^\r\n:]+:$/.test(text) || !text.slice(0,-1).trim()));
    input.setCustomValidity(invalid ? (prompt.yaml ? "한 줄의 YAML 키와 콜론을 입력하세요." : "템플릿 기호는 사용할 수 없습니다.") : "");
    input.setAttribute("aria-invalid", String(invalid));
    reset.disabled = text === original;
    if (invalid) return;
    last = text;
    display.textContent = text || "프롬프트 입력";
    save(prompt.before+text+prompt.after,text === original);
  };
  input.oninput = apply;
  input.onblur = () => {
    if (!input.validity.valid) {
      input.value = last;
      apply();
    }
    input.hidden = true;
    display.hidden = false;
  };
  reset.onclick = () => {
    input.value = original;
    apply();
  };
  panel.ondblclick = e => e.stopPropagation();
  panel.onpointerdown = e => e.stopPropagation();
  panel.append(display,input,reset);
  host.append(panel);
}
