// Notes the user wrote on checked models, offered again as suggestions.

/** Most recent first, without duplicates, bounded per model. */
export function remember(history: Record<string, string[]>, key: string, when: string) {
  const text = when.trim();
  if (!text) return history;
  return { ...history, [key]: [text, ...(history[key] ?? []).filter((t) => t !== text)].slice(0, 20) };
}
