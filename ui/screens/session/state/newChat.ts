import type { ChatRole } from "../../../services/agents";

/** 단독 세션. 이 키의 역할 노드는 목록에서 빠진다. */
export const STANDALONE = "standalone";

/** 새 대화에서 고를 수 있는 역할: 단독 세션과 키가 겹치는 역할은 뺀다. */
export const seatRoles = (roles: ChatRole[]) => roles.filter((role) => role.key !== STANDALONE);
