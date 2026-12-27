import type { GitChange, GitProblem, LayerKey } from "../services/git";

export const layerId = (key:LayerKey) => key.kind === "commit" ? "commit:" + key.oid : key.kind;

export const CHANGE: Record<GitChange,[string,string]> = {
  added:["A","추가"], modified:["M","수정"], deleted:["D","삭제"], renamed:["R","이름 변경"],
  copied:["C","복사"], type:["T","종류 변경"], unmerged:["U","충돌"], untracked:["?","추적 안 됨"],
};

export function problemText(p:GitProblem|null|undefined): string {
  if(!p)return "";
  switch(p.code){
    case "GIT_MISSING": return "git을 찾지 못했어요. git을 설치하고 PATH에 있는지 확인하세요.";
    case "GIT_REFUSED": return p.detail ?? "git이 요청을 거절했어요.";
    case "GIT_FAILED": return "git을 실행하지 못했어요. 폴더가 그대로 있는지 확인하세요.";
    case "GIT_TIMEOUT": return "원격 저장소가 제때 답하지 않았어요.";
    case "GIT_NAME": return "이름이 비었거나 '-'로 시작해요.";
    case "GIT_MESSAGE": return "커밋 메시지를 적어 주세요.";
    default: return "Git 설정 파일을 읽거나 쓰지 못했어요 (" + p.code + ").";
  }
}

export const asProblem = (error:unknown): GitProblem =>
  error && typeof error === "object" && "code" in error ? error as GitProblem : { code:"GIT_FAILED", detail:null };

const commitDate = new Intl.DateTimeFormat(undefined, { month: "numeric", day: "numeric" });
const commitTime = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" });

export function when(time:number): string {
  const ms = time * 1000;
  if (!Number.isFinite(ms) || Math.abs(ms) > 8.64e15) return "—";
  return commitDate.format(ms) + " " + commitTime.format(ms);
}
