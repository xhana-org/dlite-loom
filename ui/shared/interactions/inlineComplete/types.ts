export interface InlineSuggestion {
  /** Input text preceding the ghost (mirrored invisibly so the ghost aligns to the pixel). */
  typed: string;
  /** Completable suffix shown in ghost style (clickable/acceptable). */
  completion: string;
  /** Full replacement text when accepted (`""` for hint-only display). */
  accepted: string;
  /** Optional non-insertable guidance shown after completion. */
  hint?: string;
}

/** Handles Tab and end-of-input ArrowRight to accept an active inline suggestion. Returns true when handled. */
export function handleInlineCompleteKey(
  e: KeyboardEvent,
  el: HTMLTextAreaElement | HTMLInputElement,
  suggestion: InlineSuggestion | null,
  accept: () => void,
): boolean {
  if (!suggestion?.accepted) return false;
  if (e.shiftKey || e.altKey || e.ctrlKey || e.metaKey) return false;
  const atEnd = el.selectionStart === el.value.length && el.selectionEnd === el.value.length;
  if (e.key === "Tab" || (e.key === "ArrowRight" && atEnd)) {
    e.preventDefault();
    accept();
    return true;
  }
  return false;
}
