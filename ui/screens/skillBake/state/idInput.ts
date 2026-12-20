import { idOf, toNodeId } from "./graph.ts";
import { work as w } from "./workspaceStore";

/** The rule an id field shows as its tip. */
export const ID_RULE = "영문 소문자·숫자·-";

/** Marks an id field the moment its text breaks the rule or is taken, so the field can say why. */
export function checkId(input: HTMLInputElement, path: string) {
  input.setCustomValidity(w.idProblem(path, input.value) ?? "");
}

/** Renames node `path` to the field's text, written as an id; a name it refuses is said on the field and put back. */
export function commitId(input: HTMLInputElement, path: string) {
  const id = idOf(path);
  const problem = w.idProblem(path, input.value);
  if (problem) {
    input.setCustomValidity(problem);
    input.reportValidity();
    input.value = id;
  } else {
    const next = toNodeId(input.value);
    w.renameId(path, next);
    input.value = next;
  }
  input.setCustomValidity("");
}
