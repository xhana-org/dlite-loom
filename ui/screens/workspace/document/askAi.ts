import type { DocumentNode } from "../../../services/bake";
import { defaultBlocksFor } from "../state/blockTemplates";

export function buildAskAiPrompt(node: DocumentNode): string {
  const blocks = node.blocks?.length ? node.blocks : defaultBlocksFor(node.kind, !!node.yaml);
  const payload = {
    name: node.name,
    description: node.description ?? "",
    blocks,
  };
  return [
    "아래 JSON은 DliteLoom 스킬 파이프라인의 단일 노드 문서입니다.",
    "요청한 요구사항을 반영해 이 노드의 내용을 작성하거나 수정한 뒤, **동일한 JSON 스키마 그대로** 출력해 주세요.",
    "",
    "규칙:",
    "1. `name`과 `description`은 상위 문서에 주입되는 제목과 한 줄 설명입니다.",
    "2. `kind: \"text\"` 블록의 `body`에 본문을 작성하세요. `custom: true`가 없는 블록의 `heading`은 시스템 키(`rules`, `role` 등)이므로 바꾸지 마세요. `#`, `##` 같은 마크다운 제목 기호는 `heading`에 넣지 마세요. 새 블록을 추가할 때는 `custom: true`를 붙이고 `heading`에 제목 문구를, `note`에 편집기에만 보이는 한 줄 메모를 적을 수 있습니다(문서에는 들어가지 않음).",
    "3. `kind: \"auto\"` 블록(`roles`, `references`, `communication`, `models`, `instructions`)의 항목 목록은 시스템이 자동 주입하므로 `text` 블록에 중복 작성하지 마세요.",
    "4. `kind: \"auto\"` 블록은 `slot`과 `heading`(시스템 키)을 유지한 채 `description`(앞단 안내 문구)만 필요 시 수정할 수 있습니다. `description`을 빈 문자열로 두면 시스템 기본 안내 문구가 들어갑니다.",
    "5. 설명 없이 유효한 JSON 객체 하나만 응답하세요.",
    "",
    "```json",
    JSON.stringify(payload, null, 2),
    "```",
  ].join("\n");
}
