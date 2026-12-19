// 세로 목록의 자리 셈 — 화면을 만지지 않는 순수 함수라 테스트가 바로 부른다.

/** 끌린 항목(from)의 중심이 center일 때 놓일 자리: 중심이 지나간 다른 항목의 수. */
export function listIndex(mids: readonly number[], from: number, center: number): number {
  let at = 0;
  for (let i = 0; i < mids.length; i++) if (i !== from && center > mids[i]!) at++;
  return at;
}

/** from이 to로 갈 때 다른 항목이 비켜설 거리. 끌린 항목 자신은 0(손가락을 따라간다). */
export function listShifts(count: number, from: number, to: number, step: number): number[] {
  return Array.from({ length: count }, (_, i) =>
    i === from ? 0
      : from < to && i > from && i <= to ? -step
      : to < from && i >= to && i < from ? step
      : 0);
}

/** 다른 목록 위에서 놓일 자리: 중간점이 y 위에 있는 항목의 수. */
export function insertionIndex(mids: readonly number[], y: number): number {
  return mids.filter(mid => mid < y).length;
}
