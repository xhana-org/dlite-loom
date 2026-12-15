import { Show } from "solid-js";
import { useTerminal } from "./session/terminalContext";
import * as css from "./ReportsBanner.css";

export function ReportsBanner() {
  const session = useTerminal();
  const reports = session.reports;

  return <Show when={reports()?.count || reports()?.sending || reports()?.interrupted}>
    <div class={css.activity}>
      <span role="status">
        {reports()?.sending ? "보고 전송·입력 복원 중" : session.chat() ? "워커 보고" : "사용자 직접 제어 · 워커 보고"} {reports()?.count}건 대기
      </span>
      <button disabled={!session.live() || reports()?.sending || !!reports()?.backup || !reports()?.count}
        onClick={() => void session.sendReports()}>완료보고 전송</button>
    </div>
    <Show when={reports()?.interrupted}>
      <div class={css.activity}>
        <span>전송 또는 복원을 확인하지 못했습니다. 터미널을 확인하세요.</span>
        <Show when={reports()?.backup}>
          <input aria-label="입력 백업" readonly value={reports()?.backup ?? ""} onClick={e => e.currentTarget.select()} />
        </Show>
        <button onClick={() => void session.write("DismissBackup")}>확인 후 백업 닫기</button>
      </div>
    </Show>
  </Show>;
}
