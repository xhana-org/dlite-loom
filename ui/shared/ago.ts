/** 지난 때를 지금(`now`)에서 센 말로: "방금", "5분 전", "3시간 전", "2일 전". */
export const ago = (ms: number, now: number) => {
  const minutes = Math.max(0, Math.round((now - ms) / 60000));
  if (minutes < 60) return minutes < 1 ? "방금" : `${minutes}분 전`;
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `${hours}시간 전` : `${Math.round(hours / 24)}일 전`;
};
