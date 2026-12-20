// 목록의 자리 셈 — 화면을 만지지 않는 순수 함수라 테스트가 바로 부른다.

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

/** 다른 목록 위에서 놓일 자리: 중간점이 포인터보다 앞에 있는 항목의 수. */
export function insertionIndex(mids: readonly number[], position: number): number {
  return mids.filter(mid => mid < position).length;
}

/** Signed scroll speed in px/ms, ramping up through the last 36px on either edge. */
export function edgeSpeed(pointer: number, start: number, end: number) {
  const edge = Math.min(36, (end - start) / 4);
  if (edge <= 0) return 0;
  if (pointer < start + edge) return -0.6 * Math.min(1, (start + edge - pointer) / edge);
  if (pointer > end - edge) return 0.6 * Math.min(1, (pointer - end + edge) / edge);
  return 0;
}
