// 계정 이름의 한 곳. 키(`claude:1`)는 백엔드 것이고, 사람이 읽는 이름은 에이전트 이름에 번호를 붙인다.

/** 에이전트 자기 계정(0)은 이름 그대로, 다른 계정은 번호를 붙여(`Claude:1`). */
export const accountName = (name: string, n: number) => (n ? `${name}:${n}` : name);
