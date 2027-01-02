// All the public site holds. It keeps the link to the desktop, and the page on the UI built with that
// desktop: whenever the desktop is of another version than the UI running, its own is got and takes that
// one's place. This page stays for as long as the UI does, so no UI has to replace itself. What is kept from
// an earlier visit opens at once, without the network. A UI without the official signature opens only
// when the user says so twice, in every page anew. Registering and everything after is the UI's own.
//
// `PAGES` says what comes up first.
//
// Opening and connecting are apart. This page is up, over a kept UI too, until the desktop is reached, and
// again once connecting to it failed. The other desktops paired here are there to go to all the while: that
// needs neither a link nor a UI.
import { adoptLink, dropTicket, passOver, selectTarget, selectedTarget, targets, type Target } from "../services/host/easyTarget";
import { nameOf } from "../services/host/hostName";
import { ELSEWHERE, keepLink, type LinkUser } from "../services/host/keepLink";
import { createPresence } from "../services/host/presence";
import { heardVersion, isVersion, pageVersion, runsOn } from "../services/host/version";
import { currentVersion, drop, forget, keep, kept, keptAny, prune, serveMissing, takeBundle, type Kept } from "../services/webgate/uiBundle";
import { tapUi, type TappedLink } from "../services/webgate/uiTap";
import { linkWords } from "../shared/linkWords";
import { inPhoneBrowser } from "../shared/platform/installed";
import { handedOver, handOver } from "./handOver";
import { ask, askLink, button, devices, guide, lower, mount, say, scan } from "./page";

// The browser offers the installation once, maybe before the UI is there to hear it (beforeInstallPrompt.ts).
window.addEventListener("beforeinstallprompt", event => { event.preventDefault(); globalThis.loomInstallPrompt = event; });

const LINK = "PC 앱 좌하단의 모바일 연결 버튼을 눌러 QR을 생성하세요.";
const NOT_GOT = "데스크톱에서 화면을 받지 못했어요.";
const SAID: Record<string|number, string> = {
  ...linkWords,
  NO_UI: NOT_GOT,
  LIST: NOT_GOT,
  FILE: NOT_GOT,
  UNSIGNED: "공식 서명이 없는 화면이라 열지 않았어요.",
  BROWSER: "이 브라우저에서는 열 수 없어요. 시크릿 창이 아닌 일반 창에서 열어 주세요.",
  UNOPENED: "화면을 열지 못했어요.",
  [ELSEWHERE]: "다른 창에서 사용 중이에요.",
};
/** Whether to open a UI without the official signature. */
async function askUnsigned() {
  const use = "그냥 사용", sure = "사용", cancel = "취소";
  return await ask("공식 서명이 없는 화면이에요", "변조됐을 수 있으니 공식 배포판을 권장해요.",
      [{ label:"최신 버전 다운로드", href:"https://dliteloom.com/" }, use, cancel]) === use
    && await ask("그래도 사용할까요?", "이 화면은 이 기기에 등록된 다른 데스크톱도 조작할 수 있어요. 직접 빌드했거나 만든 사람을 믿을 때만 사용하세요.",
      [sure, cancel]) === sure;
}
/** Asking the same desktop for the same UI again would not help. */
const FINAL = new Set<unknown>(["NO_UI", "UNSIGNED", "BROWSER", "UNOPENED"]);
/** The desktop did not give its UI. */
const NOT_GIVEN = new Set<unknown>(["NO_UI", "LIST", "FILE"]);
const AGAIN_MS = 5000;
/** A link that brings nothing for this long after the page came back is dead. */
const ALIVE_MS = 5000;

/** The service worker serves the UI's files, so it must run this page first. */
async function served() {
  if (!("serviceWorker" in navigator) || !window.caches) throw "BROWSER";
  const taken = new Promise<void>(resolve => navigator.serviceWorker.addEventListener("controllerchange", () => resolve(), { once:true }));
  await navigator.serviceWorker.register("sw.js").catch(() => { throw "BROWSER"; });
  if (navigator.serviceWorker.controller) return;
  await Promise.race([taken, new Promise((_, reject) => setTimeout(() => reject("BROWSER"), 10_000))]);
}

/** Leaves this page; a UI in it has what is being written saved first. */
async function renew(go = () => location.reload()) {
  const leave = globalThis.loomWebgate?.leave;
  if (leave) await leave(go); else go();
}
/** What cannot be saved now, with the desktop away, does not hold the user here. */
const goAnyway = (go?:() => void) => void renew(go).catch(go ?? (() => location.reload()));

function open(target:Target) {
  /** The link the desktop said its version on, last. */
  let live: TappedLink|null = null;
  /** The last try to connect came through. */
  let reached = false;
  let job: { link:TappedLink; version:unknown }|null = null;
  /** The version asked about, and the answer: links come and go while the question is up. */
  let asked: { version:string; use:Promise<boolean> }|null = null;

  const presence = createPresence();
  const link = keepLink(async failed => {
    const wire = await (await import("../services/host/easy")).openEasy(target, failed);
    reached = true;
    lower();
    const tapped = tapUi(wire, version => {
      live = tapped;
      presence.learn(target.host, "on", heardVersion(version));
      void follow(tapped, version);
    });
    return tapped.wire;
  }, () => {
    // Getting a UI finds a dead link by itself.
    const now = live;
    if (now && !job) void currentVersion(now.read, ALIVE_MS).then(version => follow(now, version)).catch(() => { /* closed */ });
  }, why => { presence.failed(target.host, why); if (pageVersion()) tell(why); },
  async up => (await import("../services/host/easy")).listenEasy(target, up));
  globalThis.loomWebgate = { host:target.host, link, presence, leave:null } as NonNullable<typeof globalThis.loomWebgate>;

  /** Until a UI is open, the link is this page's. */
  const own: LinkUser = {
    trying() { /* what is said stays, so what can be pressed does not move */ },
    opened() { /* `follow` hears which version the desktop is */ },
    ended: tell,
  };
  function tell(why:unknown) {
    reached = live?.open ?? false;
    say(SAID[why as string] ?? "연결하지 못했어요. 다시 시도하고 있어요.");
    if (why === "DENIED") { dropTicket(target); askLink(paste); }
    else {
      button(why === ELSEWHERE ? "여기서 사용" : "다시 시도", reached || FINAL.has(why) ? () => goAnyway() : () => { connecting(); link.retry(); });
      if (why !== ELSEWHERE) button("QR 촬영", () => scan(paste));
    }
  }
  function connecting() { say(""); presence.asked(target.host); }
  /** Puts up the desktops paired here, this one first, each as it was last heard of. */
  function show() {
    const others = targets().map(({ host }) => host).filter(host => host !== target.host);
    const draw = devices(others.map(host => () => goAnyway(() => { selectTarget(host); location.reload(); })), () => presence.ask(others));
    // A name may have come since, with the last sign-in.
    presence.watch(seen => draw([target.host, ...others].map(host => ({ name:nameOf(host), state:seen[host]?.light ?? "none" }))));
  }

  /** Works on until the page runs the UI of `version` and has all its files, or the desktop says another or is gone. */
  async function follow(link:TappedLink, version:unknown) {
    if (job?.link === link && job.version === version) return;
    const mine = job = { link, version };
    const getting = keptAny() ? "버전 불일치로 앱 버전 동기화중." : "화면을 받고 있어요";
    while (job === mine && link.open) {
      try {
        if (!isVersion(version)) throw "NO_UI";
        if (!pageVersion()) await served();
        const folder = await takeBundle({
          version, host:target.host, read:link.read, key:__LOOM_UPDATE_KEY__,
          unsigned: () => allowed(version),
          progress: done => { if (!pageVersion()) say(`${getting} ${Math.floor(done * 100)}%`); },
          ready: async (bundle, official) => {
            if (job !== mine) return;
            if (official) keep(target.host, bundle);
            await take(bundle);
          },
        });
        if (runsOn(version)) { await prune(version, folder); break; }
      } catch (why) {
        // A UI of another version can only wait for this one, so it is covered too.
        if (link.open && (!pageVersion() || NOT_GIVEN.has(why) && !runsOn(version))) tell(why);
        if (FINAL.has(why)) break;
      }
      await new Promise(resolve => setTimeout(resolve, AGAIN_MS));
    }
    if (job === mine) job = null;
  }

  /** Puts a UI in the page; one that is there leaves first, with what is being written saved. */
  async function take(bundle:Kept) {
    if (!pageVersion()) return start(bundle);
    if (!runsOn(bundle.version)) await renew();
  }

  /**
   * Throws unless the user lets the UI of `version` open without the official signature. A page that runs
   * another leaves the question to the next.
   */
  async function allowed(version:string) {
    if (asked?.version !== version) {
      if (pageVersion()) { forget(target.host); await renew(); throw "UNSIGNED"; }
      asked = { version, use:askUnsigned() };
    }
    if (await asked.use) return;
    link.stop();
    if (passOver(target)) location.reload(); else tell("UNSIGNED");
    throw "UNSIGNED";
  }

  async function start(bundle:Kept) {
    const page = document.documentElement.dataset;
    page.version = bundle.version;
    try { await mount(bundle); }
    catch {
      delete page.version;
      await drop(target.host, bundle.version);
      throw "UNOPENED";
    }
    if (reached) lower();
  }

  serveMissing(target.host, pageVersion, path => live ? live.read(path) : Promise.reject("OFFLINE"));
  show();
  connecting();
  link.start(own);
  const last = kept(target.host);
  // Its files are only there through the service worker.
  if (last && navigator.serviceWorker?.controller) {
    void served().catch(() => { /* the one running goes on */ });
    // The browser may have dropped its files: a page without it gets them again.
    void start(last).catch(() => location.reload());
  }
}

const paste = (link:string) => { const taken = adoptLink(link); if (taken) goAnyway(); return taken; };
/** The link this page was opened with, "" when none. */
const opened = () => location.hash.startsWith("#h=") ? location.hash : "";
// One opened while the app is up may change only what follows `#`, which loads nothing by itself.
window.addEventListener("hashchange", () => { if (opened()) goAnyway(); });

/** Takes the link in hand, and says whether there was one: the desktop it is of is the one chosen then. */
function tookLink() {
  // The page's own is newer. One handed over is used up all the same.
  const handed = handedOver(), took = adoptLink(opened() || handed);
  if (opened()) history.replaceState(history.state, "", location.pathname + location.search);
  return took;
}
const chosen = () => selectedTarget(false);
const openChosen = () => open(chosen()!);

/** What comes up, by what is so now: the first that holds. None knows the next, it changes what is so and the page starts over. */
const PAGES: [when:() => boolean, show:() => void][] = [
  [inPhoneBrowser, () => { if (opened()) handOver(opened()); guide(); }],
  // The desktop's UI registers this device, as it does not know it yet.
  [tookLink, openChosen],
  [() => !!chosen(), openChosen],
  [() => true, () => { say(LINK); askLink(paste); }],
];
PAGES.find(([when]) => when())![1]();
