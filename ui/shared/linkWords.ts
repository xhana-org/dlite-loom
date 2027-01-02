import type { Problem } from "../services/host/keepLink";

/** Why a desktop is not reached, as the webgate and the UI say it. A problem that is not here has nothing the user can do. */
export const linkWords: Partial<Record<Problem, string>> = {
  DENIED: "이 QR로는 연결할 수 없어요. 데스크톱 원격 접근 창에서 새 QR을 받아 주세요.",
  REMOTE_OFF: "데스크톱에서 Fast Connect가 꺼져 있어요.",
  NO_RELAY: "인터넷 연결을 확인해 주세요.",
  NO_ANSWER: "데스크톱이 응답하지 않아요. 앱이 켜져 있는지 확인해 주세요.",
  NO_ROUTE: "이 네트워크에서는 데스크톱에 직접 연결할 수 없어요. 다른 네트워크나 Private Connect를 사용해 주세요.",
  UNREACHED: "데스크톱에 닿지 않아요. 데스크톱 앱과 원격 접근, 이 기기의 Tailscale이 켜져 있는지 확인해 주세요.",
};
