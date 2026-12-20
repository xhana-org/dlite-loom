import { toNodeId } from "./graph.ts";
import { work as w } from "./workspaceStore";

/** The rule an id field shows as its tip. */
export const ID_RULE = "영문 소문자·숫자·- · 끝의 _숫자는 복제본 번호";

/** Marks an id field the moment its text breaks the rule or is taken, so the field can say why. */
export function checkId(input: HTMLInputElement, id: string) {
  input.setCustomValidity(w.idProblem(id, input.value) ?? "");
}

/** Renames `id` to the field's text, written as an id; a name it refuses is said on the field and put back. */
export function commitId(input: HTMLInputElement, id: string) {
  const problem = w.idProblem(id, input.value);
  if (problem) {
    input.setCustomValidity(problem);
    input.reportValidity();
    input.value = id;
  } else {
    const next = toNodeId(input.value);
    w.renameId(id, next);
    input.value = next;
  }
  input.setCustomValidity("");
}
