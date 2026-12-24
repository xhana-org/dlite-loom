import { Errored, Loading } from "solid-js";
import type { JSX } from "@solidjs/web";
import { panel } from "./Firewall.css";

export function Firewall(props: { label: string; loading?: JSX.Element; children: JSX.Element }) {
  return (
    <Errored
      fallback={(error, reset) => {
        // What broke stays visible to whoever debugs it: in the console, and as the notice's tip.
        console.error(`${props.label} 영역 오류`, error());
        return (
        <div role="alert" class={panel} data-tip={String(error())}>
          {props.label} 영역을 표시할 수 없습니다.{" "}
          <button onClick={() => reset()}>다시 시도</button>
        </div>
        );
      }}
    >
      <Loading fallback={props.loading ?? <div>{props.label} 준비 중…</div>}>
        {props.children}
      </Loading>
    </Errored>
  );
}
