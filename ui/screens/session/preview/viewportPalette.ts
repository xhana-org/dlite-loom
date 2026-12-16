// 3D 뷰포트의 고정 색 정본 — CSS 토큰 밖에서 쓰이는 색(WebGL 유니폼·썸네일 합성)이라
// 헥스 문자열로 한 곳에 모은다. #RRGGBB 또는 #RRGGBBAA.

// 배경 그라디언트 — 위가 어둡고 아래가 밝은 웜 차콜. 흰 모델이 밝은 패널에 묻히지 않게 하고,
// 목록 썸네일도 같은 배경 위에 합성해 미리보기와 일치시킨다.
export const MODEL_BACKDROP_TOP = '#2C2B29';
export const MODEL_BACKDROP_BOTTOM = '#706E6C';

/** 와이어프레임 모드의 삼각선. */
export const MODEL_WIREFRAME_LINE = '#ECD177D1';

/** 와이어프레임 실루엣. 화면 가장자리에서도 대비가 유지되도록 불투명하게 그린다. */
export const MODEL_WIREFRAME_OUTLINE = '#FFE3A0';

/** 클릭으로 선택한 오브젝트의 윤곽. */
export const MODEL_OBJECT_OUTLINE = '#FFA830';

/** 디버그 클릭으로 선택한 삼각형의 채움. */
export const MODEL_SELECTED_TRIANGLE = '#FFB109';
