import { Errored, Loading } from "solid-js";
import type { JSX } from "@solidjs/web";
import { panel } from "./Firewall.css";

export function Firewall(props: { label: string; children: JSX.Element }) {
  return (
    <Errored
      fallback={(_, reset) => (
        <div role="alert" class={panel}>
          {props.label} 영역을 표시할 수 없습니다.{" "}
          <button onClick={() => reset()}>다시 시도</button>
        </div>
      )}
    >
      <Loading fallback={<div>{props.label} 준비 중…</div>}>
        {props.children}
      </Loading>
    </Errored>
  );
}
