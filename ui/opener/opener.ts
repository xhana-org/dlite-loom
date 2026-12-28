// All the public site holds. It keeps the link to the desktop, and the page on the UI built with that
// desktop: whenever the desktop names a UI other than the one running, that one is got and takes its
// place. This page stays for as long as the UI does, so no UI has to replace itself. What is kept from
// an earlier visit opens at once, without the network. Pairing and everything after is the UI's own.
import { adoptLink, dropTicket, selectedTarget, type Target } from "../services/host/easyTarget";
import { ELSEWHERE, keepLink, type LinkUser } from "../services/host/keepLink";
import { currentId, drop, keep, kept, listKey, prune, serveMissing, takeBundle, type Kept } from "../services/opener/uiBundle";
import { tapUi, type TappedLink } from "../services/opener/uiTap";
import { button, linkField, mount, say } from "./page";

// The browser offers the installation once, maybe before the UI is there to hear it (beforeInstallPrompt.ts).
window.addEventListener("beforeinstallprompt", event => { event.preventDefault(); globalThis.loomInstallPrompt = event; });

const LINK = "데스크톱 원격 접근 창의 Easy Connect QR을 휴대폰 카메라로 찍어 열어 주세요.";
const UPDATE = "데스크톱 앱을 업데이트해 주세요.";
const SAID: Record<string|number, string> = {
  DENIED: "이 링크로는 연결할 수 없어요. 데스크톱 원격 접근 창에서 새 QR을 받아 다시 열어 주세요.",
  REMOTE_OFF: "데스크톱에서 Easy Connect가 꺼져 있어요.",
  NO_RELAY: "인터넷 연결을 확인해 주세요.",
  NO_ANSWER: "데스크톱이 응답하지 않아요. 앱이 켜져 있는지 확인해 주세요.",
  NO_ROUTE: "이 네트워크에서는 데스크톱에 직접 연결할 수 없어요. 다른 네트워크나 Private Connect를 사용해 주세요.",
  OUTDATED: UPDATE,
  NO_UI: UPDATE,
  UNSIGNED: "공식 배포판이 아닌 데스크톱 앱이라 이 주소에서는 열 수 없어요.",
  BROWSER: "이 브라우저에서는 열 수 없어요. 시크릿 창이 아닌 일반 창에서 열어 주세요.",
  UNOPENED: "화면을 열지 못했어요.",
  [ELSEWHERE]: "다른 창에서 사용 중이에요.",
};
/** Asking the same desktop for the same UI again would not help. */
const FINAL = new Set<unknown>(["NO_UI", "UNSIGNED", "BROWSER", "UNOPENED"]);
const AGAIN_MS = 5000;
/** A link that does not answer this long after the page came back is dead. */
const ALIVE_MS = 10_000;

/** The service worker serves the UI's files, so it must run this page first. */
async function served() {
  if (!("serviceWorker" in navigator) || !window.caches) throw "BROWSER";
  const taken = new Promise<void>(resolve => navigator.serviceWorker.addEventListener("controllerchange", () => resolve(), { once:true }));
  await navigator.serviceWorker.register("sw.js").catch(() => { throw "BROWSER"; });
  if (navigator.serviceWorker.controller) return;
  await Promise.race([taken, new Promise((_, reject) => setTimeout(() => reject("BROWSER"), 10_000))]);
}

function open(target:Target) {
  /** The link the desktop named its UI on, last. */
  let live: TappedLink|null = null;
  /** The UI in this page. */
  let running: string|null = null;
  let job: { link:TappedLink; id:unknown }|null = null;

  const link = keepLink(async () => {
    const { openEasy } = await import("../services/host/easy");
    const tapped = tapUi(await openEasy(target), id => { live = tapped; void follow(tapped, id); });
    return tapped.wire;
  }, () => {
    // Getting a UI finds a dead link by itself.
    const now = live;
    if (now && !job) void currentId(now.read, ALIVE_MS).then(id => follow(now, id)).catch(() => { /* closed */ });
  });
  const opener = globalThis.loomOpener = { host:target.host, link, leave:null } as NonNullable<typeof globalThis.loomOpener>;

  /** Until a UI is open, the link is this page's. */
  const own: LinkUser = {
    trying: () => say("데스크톱에 연결하고 있어요"),
    opened() { /* `follow` hears which UI the desktop has */ },
    ended: tell,
  };
  function tell(why:unknown) {
    say(SAID[why as string] ?? "연결하지 못했어요. 다시 시도하고 있어요.");
    if (why === "DENIED") { dropTicket(target); linkField(paste); }
    else button(why === ELSEWHERE ? "여기서 사용" : "다시 시도", () => location.reload());
  }

  /** Works on until the page runs the UI `id` and has all its files, or the desktop names another or is gone. */
  async function follow(link:TappedLink, id:unknown) {
    if (job?.link === link && job.id === id) return;
    const mine = job = { link, id };
    while (job === mine && link.open) {
      try {
        if (typeof id !== "string" || !/^[0-9a-f]{32}$/.test(id)) throw "NO_UI";
        if (!running) await served();
        await takeBundle({
          id, read:link.read, key:listKey(),
          progress: done => { if (!running) say(`화면을 받고 있어요 ${Math.floor(done * 100)}%`); },
          ready: async bundle => { if (job === mine) await show(bundle); },
        });
        if (running === id) { await prune(id); break; }
      } catch (why) {
        if (!running && link.open) tell(why);
        if (FINAL.has(why)) break;
      }
      await new Promise(resolve => setTimeout(resolve, AGAIN_MS));
    }
    if (job === mine) job = null;
  }

  /** Puts a UI in the page; one that is there leaves first, with what is being written saved. */
  async function show(bundle:Kept) {
    keep(target.host, bundle);
    if (!running) return start(bundle);
    if (running === bundle.id) return;
    const go = () => location.reload();
    if (opener.leave) await opener.leave(go); else go();
  }

  async function start(bundle:Kept) {
    running = bundle.id;
    try { await mount(bundle); }
    catch {
      running = null;
      await drop(target.host, bundle.id);
      throw "UNOPENED";
    }
  }

  serveMissing(() => running, path => live ? live.read(path) : Promise.reject("OFFLINE"));
  link.start(own);
  const last = kept(target.host);
  // Its files are only there through the service worker.
  if (last && navigator.serviceWorker?.controller) {
    void served().catch(() => { /* the one running goes on */ });
    // The browser may have dropped its files: a page without it gets them again.
    void start(last).catch(() => location.reload());
  }
}

const paste = (link:string) => { const taken = adoptLink(link); if (taken) location.reload(); return taken; };
const target = selectedTarget(false);
if (target) open(target);
else { say(LINK); linkField(paste); }
