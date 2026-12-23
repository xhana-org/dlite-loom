import { globalStyle } from "@vanilla-extract/css";

/** 누르고 있는 마우스가 틀 위로 가도 그 안의 문서가 가져가지 않는다: 창은 틀 안의 움직임을 듣지 못한다. */
globalStyle("[data-pressing] iframe", { pointerEvents: "none" });
