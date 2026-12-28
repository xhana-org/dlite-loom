// Reads a QR code with the camera. Both the webgate, which draws before any UI is there, and the UI use it,
// so it is plain DOM. One reader for every browser: iOS has none of its own.
import { desktop } from "../../services/native";
import { make } from "./make";
import * as css from "./QrScan.css";

/** Not in the desktop's own window: the code to read is on another desktop's screen. */
export async function hasCamera(): Promise<boolean> {
  if (desktop) return false;
  try { return (await navigator.mediaDevices.enumerateDevices()).some(({ kind }) => kind === "videoinput"); }
  catch { return false; }
}

const POINT = "데스크톱 원격 접근 창의 QR을 비춰 주세요.";
const OTHER = "DliteLoom의 QR이 아니에요. " + POINT;
const CLOSED = "카메라를 열지 못했어요. 카메라를 허용하고 다시 찍거나 링크를 붙여 넣어 주세요.";

/** Shows the camera over the page until `take` says a code read is the one, or the user closes it. */
export function scanQr(take:(text:string)=>boolean|Promise<boolean>, page:HTMLElement) {
  const video = make("video", css.video), words = make("p", css.words, POINT), close = make("button", css.close, "닫기");
  const box = make("dialog", css.box, video, make("div", css.foot, words, close));
  box.setAttribute("aria-label", "QR 찍기");
  words.setAttribute("role", "status");
  close.type = "button";
  close.onclick = () => box.close();
  let stop = () => {};
  box.onclose = () => { stop(); box.remove(); };
  page.append(box);
  box.showModal();

  async function watch() {
    const [{ QRCamera, QRCanvas, frameLoop }, stream] = await Promise.all([
      import("qr/dom.js"),
      navigator.mediaDevices.getUserMedia({ video:{ facingMode:"environment", width:{ ideal:1280 }, height:{ ideal:1280 } } }),
    ]);
    const camera = new QRCamera(video, stream), canvas = new QRCanvas();
    if (!box.open) return camera.stop();
    let last: unknown;
    const cancel = frameLoop(async () => {
      if (!box.isConnected) return stop();
      const read = await camera.readFrame(canvas, true);
      if (typeof read !== "string" || read === last) return;
      last = read;
      if (await take(read)) box.close(); else words.textContent = OTHER;
    });
    stop = () => { cancel(); camera.stop(); };
  }
  watch().catch(() => { words.textContent = CLOSED; });
}
