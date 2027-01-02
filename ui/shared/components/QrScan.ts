// Reads a QR code with the camera. Both the webgate, which draws before any UI is there, and the UI use it,
// so it is plain DOM. One reader for every browser: iOS has none of its own.
import { make } from "./make";
import * as css from "./QrScan.css";

const POINT = "데스크톱 원격 접근 창의 Fast Connect QR을 비춰 주세요.";
const OTHER = "Fast Connect QR이 아니에요. " + POINT;
const CLOSED = "카메라를 열지 못했어요. 카메라를 허용하고 다시 찍거나 링크를 붙여 넣어 주세요.";

/** The reader, a file of its own. */
export const loadReader = () => import("qr/dom.js");

/** Shows the camera over the page until `take` says a code read is the one, or the user closes it. */
export function scanQr(take:(text:string)=>boolean|Promise<boolean>, page:HTMLElement) {
  const video = make("video", css.video), words = make("p", css.words, POINT), close = make("button", css.close, "닫기");
  const box = make("dialog", css.box, video, make("div", css.foot, words, close));
  box.setAttribute("aria-label", "QR 촬영하기");
  words.setAttribute("role", "status");
  close.type = "button";
  close.onclick = () => box.close();
  let stop = () => {};
  box.onclose = () => { stop(); box.remove(); };
  page.append(box);
  box.showModal();

  async function watch() {
    const [{ QRCamera, QRCanvas, frameLoop }, stream] = await Promise.all([
      loadReader(),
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
