import type { CatalogModel, Effort, ModelChoice, Provider } from "../../../services/bake";

// Tab-indented catalog text: provider → model → effort, plus "? note" for when
// to use the item above it. Parsed while typing, so it stays proportional to
// the user's own lines (SUI:core 4.3 interaction-loop exception).
export const defaultCatalog: Provider[] = [
  { name: "antigravity", models: [
    { name: "gemini-4-neon", efforts: [{ name: "high",
      when: "넓은 시야의 광범위 탐색, 에이전트 드리프트 조사와 경로가 짧은 경우의 교정, 불필요한 복잡성 찾기" }] },
    { name: "gemini-4-hydrogen", efforts: [{ name: "high",
      when: "단순 조사, 파급 없는 구현의 국소 수정, 문서 정리·압축, 측정 결과와 남은 작업 정리" }] },
    { name: "gemini-4-carbon", efforts: [{ name: "high",
      when: "컨텍스트 창 전반의 연속 지식이 필요 없는 국소 직접 구현과 디버깅" }] },
  ] },
  { name: "claude", models: [
    { name: "claude-opus-5-5", efforts: [
      { name: "high", when: "메인 코더: 수학적 모델 설계, 범용 구현, 전체 아키텍처와 구조 정제, 리팩터링 같은 대규모 코드 변경" },
      { name: "medium", when: "넓은 시야의 광범위 탐색, 에이전트 드리프트 조사와 정제 작업 수행, 불필요한 복잡성 찾아 제거" },
    ] },
  ] },
  { name: "codex", models: [
    { name: "gpt-6.2-sol", efforts: [
      { name: "high", when: "날카로운 핀포인트 탐색·아이디어·리뷰, 간결하고 일반적인 수학적 방법 연구, 잠재 결함과 반례 찾기, 수학적 고도화" },
      { name: "medium", when: "넓은 시야의 광범위 탐색, 에이전트 간 수학적 모순 찾기, 불필요한 복잡성 찾기" },
    ] },
  ] },
];

function depth(line: string) {
  const lead = /^[\t ]*/.exec(line)?.[0] ?? "";
  let level = 0, spaces = 0;
  for (const ch of lead) {
    if (ch === "\t") { level++; spaces = 0; }
    else if (++spaces === 2) { level++; spaces = 0; }
  }
  return level;
}

export function parseCatalog(text: string): Provider[] {
  const catalog: Provider[] = [];
  let provider: Provider | undefined;
  let model: CatalogModel | undefined;
  let effort: Effort | undefined;
  for (const line of text.split(/\r?\n/)) {
    const value = line.trim();
    if (!value) continue;
    const level = depth(line);
    if (value.startsWith("?")) {
      // A note belongs to the latest effort under the current model, else to the model.
      const target = effort ?? model;
      const note = value.slice(1).trim();
      if (target && note) target.when = [target.when, note].filter(Boolean).join("\n");
    } else if (level === 0) {
      // A repeated provider, model or effort continues the earlier entry instead of duplicating it.
      provider = catalog.find((p) => p.name === value);
      if (!provider) catalog.push(provider = { name: value, models: [] });
      model = effort = undefined;
    } else if (level === 1 && provider) {
      model = provider.models.find((m) => m.name === value);
      if (!model) provider.models.push(model = { name: value, efforts: [] });
      effort = undefined;
    } else if (level >= 2 && model) {
      effort = model.efforts.find((e) => e.name === value);
      if (!effort) model.efforts.push(effort = { name: value });
    }
  }
  return catalog;
}

export function formatCatalog(catalog: Provider[]) {
  const lines: string[] = [];
  for (const p of catalog) {
    lines.push(p.name);
    for (const m of p.models) {
      lines.push("\t" + m.name);
      for (const note of m.when?.split("\n") ?? []) lines.push("\t\t? " + note);
      for (const e of m.efforts) {
        lines.push("\t\t" + e.name);
        for (const note of e.when?.split("\n") ?? []) lines.push("\t\t\t? " + note);
      }
    }
  }
  return lines.join("\n");
}

export const choiceKey = (c: Pick<ModelChoice, "provider" | "model" | "effort">) =>
  [c.provider, c.model, c.effort].filter(Boolean).join("/");

/** Every selectable leaf: one per effort, or the bare model when it has none. */
export function catalogChoices(catalog: Provider[]) {
  return catalog.flatMap((p) => p.models.flatMap((m) =>
    (m.efforts.length ? m.efforts : [undefined]).map((e) =>
      ({ provider: p.name, model: m.name, effort: e?.name, note: e?.when ?? m.when }))));
}

/** Most recent first, without duplicates, bounded per model. */
export function remember(history: Record<string, string[]>, key: string, when: string) {
  const text = when.trim();
  if (!text) return history;
  return { ...history, [key]: [text, ...(history[key] ?? []).filter((t) => t !== text)].slice(0, 20) };
}
