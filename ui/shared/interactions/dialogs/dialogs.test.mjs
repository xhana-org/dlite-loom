import { test } from "node:test";
import assert from "node:assert/strict";
import { assemble, buildLauncherBackgroundDialog, buildLauncherRenameDialog, buildPluginDialog, buildQuotaDialog, buildRemoteDialog, buildSettingsDialog, buildHostsDialog, buildXhanaRuleDialog, exposeProblem, parseCount } from "./index.ts";
import { moveId, resetTime, sortReports } from "../../quotaFormat.ts";
import { readFileSync } from "node:fs";
import { GROUPS, SPECS } from "../../settingsCatalog.ts";

const button = (id) => () => ({ kind: "button", id, label: id, run() {} });
const none = () => null;
const blueprint = (over) => ({ title: "t", size: "narrow", nav: false, header: [], banner: [], sections: [], footer: [], ...over });

test("assemble drops null items and keeps blueprint order", () => {
  const specs = { items: { a: button("a"), gone: none, c: button("c") }, sections: {} };
  const view = assemble(blueprint({ header: ["c", "gone", "a"], footer: ["gone"] }), specs, {});
  assert.deepEqual(view.header.map((i) => i.id), ["c", "a"]);
  assert.deepEqual(view.footer, []);
});

test("assemble flattens section lists and drops empty sections without empty text", () => {
  const note = { kind: "note", id: "n", text: "x" };
  const specs = { items: {}, sections: {
    many: () => [{ id: "one", title: "1", items: [note] }, { id: "two", title: "2", items: [] }],
    waiting: () => ({ id: "three", title: "3", items: [], empty: "nothing yet" }),
    gone: none,
  } };
  const view = assemble(blueprint({ sections: ["gone", "many", "waiting"] }), specs, {});
  assert.deepEqual(view.sections.map((s) => s.id), ["one", "three"]);
});

test("assemble passes the context and the status", () => {
  const specs = { items: { a: (ctx) => (ctx.show ? button("a")() : null) }, sections: {}, status: (ctx) => ctx.status };
  assert.equal(assemble(blueprint({ header: ["a"] }), specs, { show: false }).header.length, 0);
  const view = assemble(blueprint({ header: ["a"] }), specs, { show: true, status: "failed" });
  assert.equal(view.header.length, 1);
  assert.equal(view.status, "failed");
});

test("parseCount takes whole numbers within limits", () => {
  const rule = { min: 500, max: 100000 };
  assert.equal(parseCount("5000", rule), 5000);
  assert.equal(parseCount(" 12,000 ", rule), 12000);
  assert.equal(parseCount("499", rule), null);
  assert.equal(parseCount("100001", rule), null);
  assert.equal(parseCount("5e3", rule), null);
  assert.equal(parseCount("-1", rule), null);
  assert.equal(parseCount("", rule), null);
});

const settings = (over) => ({
  values: { "chat.historyLines": 5000, "usage.showUsed": false, "usage.autoPoll": true }, rules: [], problem: null,
  failure: "", save() {}, close() {}, agents: [], setMode() {}, allowXhana() {}, accounts: { agents: [], add() {}, login() {}, arming: null, arm() {}, remove() {} }, relay: { agents: [], targets: 0, label: (key) => key, pick() {} }, providers: providers(), notify: notify(), devices: { desktop: false, list: [], setScope() {}, release() {}, connect() {} }, cache: null, app: null, ...over,
});
const providers = (over) => ({ list: [], query: "", find() {}, more: false, setMore() {}, reloading: false, reload() {}, open: null, refreshing: null, asking: null, select() {}, refresh() {}, install() {}, installNeed() {}, connect() {}, disconnect() {}, connectLine() {}, signIn() {}, openPage() {}, remove() {}, addModel() {}, forget() {}, ...over });
const notify = (over) => ({ desktop: false, support: "ok", subscribed: false, busy: false, result: "", waiting: 0, toggle() {}, test() {}, ...over });

test("the cache is cleared with one button, which says what stays", () => {
  let cleared = 0;
  const card = (cache) => buildSettingsDialog(settings({ cache })).sections.find((s) => s.id === "general")?.groups.find((g) => g.id === "cache");
  assert.equal(card(null), undefined);
  const [about, act] = card({ step: "idle", clear: () => cleared++ }).items;
  assert.match(about.text, /로그인.*보존/);
  act.buttons[0].run();
  assert.equal(cleared, 1);
  assert.equal(card({ step: "clearing", clear() {} }).items.at(-1).buttons[0].disabled, true);
  assert.equal(card({ step: "failed", clear() {} }).items[1].tone, "danger");
});

test("the desktop manages paired devices in settings, while remote dialog lists names with a settings shortcut", () => {
  const released = [];
  const changed = [];
  let openedSettings = 0;
  const phone = { id: "d1", name: "SM-S928N", scope: "view", way: "easy", created_ms: new Date(2026, 11, 1).getTime(), last_seen_ms: new Date(2026, 11, 19).getTime() };
  const devices = (desktop, list) => ({ desktop, list, setScope: (id, scope) => changed.push([id, scope]), release: (id) => released.push(id), connect: () => released.push("connect") });
  const view = (desktop, list) => buildSettingsDialog(settings({ devices: devices(desktop, list) })).sections.find((s) => s.id === "devices");
  const desktop = view(true, [phone]);
  assert.equal(desktop.title, "기기");
  const desktopCard = desktop.groups[0];
  assert.equal(desktopCard.title, "SM-S928N");
  assert.equal(desktopCard.hint, "2026-12-01 ~ 2026-12-19");
  assert.deepEqual(desktopCard.badge, { icon: "direct", label: "Fast Connect" });
  assert.equal(view(true, [{ ...phone, way: null }]).groups[0].badge, undefined);
  assert.equal(desktopCard.actions[0].icon, "unlink");
  assert.equal(desktopCard.actions[0].danger, true);
  const scope = desktopCard.items[0];
  assert.equal(scope.kind, "cycle");
  assert.equal(scope.value, "view");
  assert.deepEqual(scope.options.map((o) => o.value), ["view", "manage"]);
  scope.pick("manage");
  assert.deepEqual(changed, [["d1", "manage"]]);
  assert.equal(view(true, []).empty, "아직 등록된 기기가 없어요.");
  // When `current` is supplied (desktop host), it renders first with an editable alias field.
  const aliases = [];
  const withCurrent = buildSettingsDialog(settings({
    devices: { ...devices(true, [phone]), current: { name: "FUTURE-PC", alias: "작업실", setAlias: (v) => aliases.push(v) } },
  })).sections.find((s) => s.id === "devices");
  assert.equal(withCurrent.groups[0].title, "현재 기기");
  assert.equal(withCurrent.groups[0].hint, "FUTURE-PC");
  assert.equal(withCurrent.groups[0].items[0].value, "작업실");
  withCurrent.groups[0].items[0].save("집 PC");
  assert.deepEqual(aliases, ["집 PC"]);
  assert.equal(withCurrent.groups[1].title, "SM-S928N");
  // Remote dialog shows compact device count + settings gear button + name-only lines.
  const remoteDevicesSection = buildRemoteDialog({
    view: { status: { enabled: false, host: null, problem: null, detail: null }, url: null, qr: null, port: 7777, tool: "tailscale", easy: { enabled: false, relays: 2 }, keys: "os" },
    code: null, devices: [phone], busy: false, easyLink: null, copied: false,
    toggleEasy() {}, newEasyLink() {}, openDeviceSettings: () => { openedSettings += 1; }, failure: "", now: 1_000_000,
    toggle() {}, copy() {}, newCode() {}, close() {},
  }).sections.find((s) => s.id === "devices");
  assert.equal(remoteDevicesSection.title, "연결된 기기 1개");
  assert.equal(remoteDevicesSection.actions[0].icon, "settings");
  remoteDevicesSection.actions[0].run();
  assert.equal(openedSettings, 1);
  assert.deepEqual(remoteDevicesSection.items.map((i) => i.text), ["SM-S928N"]);
  // Mobile settings shows only this device's card.
  const self = view(false, [phone]);
  assert.equal(self.title, "기기");
  assert.equal(self.groups[0].title, "SM-S928N");
  assert.equal(self.groups[0].items[0].action.label, "연결 해제");
  self.groups[0].items[0].action.run();
  assert.deepEqual(released, ["d1"]);
  self.actions[0].run();
  assert.deepEqual(released, ["d1", "connect"]);
  assert.equal(view(false, []), undefined);
});

test("a desktop is one row: its state, name and version, picked by the row and brought up to date by its button", () => {
  const done = [];
  const host = (id, over) => ({ id, name: id, version: "0.9.1", led: "on", state: "연결됨", current: false, open: () => done.push("open " + id), sync: null, syncing: false, ...over });
  const view = (over) => buildHostsDialog({ hosts: [host("pc", { current: true, open: null }), host("mac", { version: "0.9.0", sync: () => done.push("sync mac") }), host("new", { version: null, led: "wait" })], syncTo: "latest", chooseSyncTo: (v) => done.push("to " + v), failure: null, close() {}, ...over });
  const rows = view().sections[0].items;
  assert.deepEqual(rows.map((r) => [r.led, r.label, r.text, r.current, r.action.label, r.action.disabled]), [
    ["on", "pc", "0.9.1", true, "동기화", true],
    ["on", "mac", "0.9.0", false, "동기화", false],
    ["wait", "new", "", false, "동기화", true],
  ]);
  assert.equal(rows[0].run, null);
  rows[1].run();
  rows[1].action.run();
  assert.deepEqual(done, ["open mac", "sync mac"]);
  const [syncTo] = view().banner;
  assert.deepEqual([syncTo.kind, syncTo.value, syncTo.options.map((o) => o.value)], ["cycle", "latest", ["latest", "highest"]]);
  syncTo.pick("highest");
  assert.deepEqual(done, ["open mac", "sync mac", "to highest"]);
  assert.equal(view().banner.length, 1);
  assert.equal(view({ failure: "NETWORK" }).banner[1].tone, "danger");
  const busy = view({ hosts: [host("mac", { sync() {}, syncing: true })] }).sections[0].items[0].action;
  assert.deepEqual([busy.label, busy.disabled], ["동기화 중…", true]);
});

test("the command to run by hand names the tool as it is found on this computer", () => {
  const tool = "/Applications/Tailscale.app/Contents/MacOS/Tailscale";
  assert.ok(exposeProblem("FAILED", 7777, tool, "x").endsWith(`${tool} serve --bg --https=443 http://127.0.0.1:7777`));
  assert.ok(exposeProblem("WITHDRAW", 7777, tool).endsWith(`${tool} serve --https=443 off`));
});

test("remote dialog shows QR countdown + copy button, hides healthy relays, and puts key note in footer", () => {
  const copiedUrls = [];
  const now = 1_000_000;
  const view = buildRemoteDialog({
    view: { status: { enabled: false, host: null, problem: null, detail: null }, url: null, qr: null, port: 7777, tool: "tailscale", easy: { enabled: true, relays: 2 }, keys: "os" },
    code: null, devices: [],
    busy: false, easyLink: { url: "https://app.dliteloom.com/#t=1", qr: "<svg/>", expires_ms: now + 118_000 }, copied: false,
    toggleEasy() {}, newEasyLink() {}, openDeviceSettings() {}, failure: "", now,
    toggle() {}, copy: (u) => copiedUrls.push(u), newCode() {}, close() {},
  });
  const easy = view.sections.find((s) => s.id === "easy");
  assert.equal(easy.actions[0].label, "QR 재생성");
  assert.equal(easy.items.find((i) => i.id === "site"), undefined);
  assert.equal(easy.items.find((i) => i.id === "relays"), undefined);
  const expiry = easy.items.find((i) => i.id === "easy-expiry");
  assert.equal(expiry.text, "01:58 남음");
  assert.equal(expiry.action.label, "링크 복사");
  expiry.action.run();
  assert.deepEqual(copiedUrls, ["https://app.dliteloom.com/#t=1"]);
  assert.equal(view.sections.find((s) => s.id === "keys"), undefined);
  assert.equal(view.footer[0].id, "keys");
  assert.equal(view.footer[0].text, "서명 키는 각 디바이스 운영체제 암호화를 거쳐 저장됩니다.");
  // When relays === 0, the warning note is shown.
  const noRelays = buildRemoteDialog({
    view: { status: { enabled: false, host: null, problem: null, detail: null }, url: null, qr: null, port: 7777, tool: "tailscale", easy: { enabled: true, relays: 0 }, keys: "file" },
    code: null, devices: [],
    busy: false, easyLink: null, copied: false, toggleEasy() {}, newEasyLink() {}, openDeviceSettings() {}, failure: "", now,
    toggle() {}, copy() {}, newCode() {}, close() {},
  });
  assert.equal(noRelays.sections.find((s) => s.id === "easy").items.find((i) => i.id === "relays").tone, "warn");
  assert.equal(noRelays.footer[0].tone, "warn");
});

test("the screen's table and the backend's KEYS name the same keys with the same kinds", () => {
  const source = readFileSync(new URL("../../../../core/policy/src/lib.rs", import.meta.url), "utf8");
  const names = Object.fromEntries([...source.matchAll(/pub const (\w+): &str = "([^"]+)";/g)].map((m) => [m[1], m[2]]));
  const backend = Object.fromEntries([...source.matchAll(/Key \{ key: (\w+), kind: Kind::(\w+)/g)]
    .map(([, name, kind]) => [names[name], kind[0].toLowerCase() + kind.slice(1)]));
  const screen = Object.fromEntries(Object.entries(SPECS).map(([key, spec]) => [key, spec.kind]));
  assert.deepEqual(screen, backend);
});

test("every grouped key has a spec, sits in one group, and shows only while its toggle is on", () => {
  const keys = Object.values(GROUPS).flatMap((group) => group.keys);
  assert.equal(new Set(keys).size, keys.length);
  const ungrouped = Object.keys(SPECS).filter((key) => SPECS[key].kind === "perAgent" || SPECS[key].hidden);
  assert.deepEqual([...keys, ...ungrouped].sort(), Object.keys(SPECS).sort(), "every key has its place");
  for (const spec of Object.values(SPECS)) if (spec.when) assert.equal(SPECS[spec.when].kind, "toggle");
  const rules = Object.entries(SPECS).filter(([, s]) => s.kind !== "perAgent").map(([key, s]) => ({ key, kind: s.kind, min: 0, max: 9, default: 0, choices: ["ko", "en"] }));
  const view = buildSettingsDialog(settings({ rules }));
  assert.deepEqual(view.sections.map((s) => s.id), ["general", "chat", "workspace", "agents", "accounts", "notify", "feedback", "licenses"]);
  assert.ok(view.nav);
});

test("the notification section subscribes this device and sends a test", () => {
  const calls = [];
  const section = (over) => buildSettingsDialog(settings({ notify: notify({ toggle: (on) => calls.push(on), test: () => calls.push("test"), ...over }) }))
    .sections.find((s) => s.id === "notify").groups.find((g) => g.id === "notify-device").items;
  const [here, actions] = section({ subscribed: true });
  assert.equal(here.kind, "switch");
  assert.equal(here.checked, true);
  here.toggle(false);
  actions.buttons[0].run();
  assert.deepEqual(calls, [false, "test"]);
  // A browser that cannot subscribe says why; the desktop only sends.
  assert.equal(section({ support: "unsupported" })[0].kind, "note");
  assert.deepEqual(section({ desktop: true, support: "unsupported" }).flatMap((i) => i.kind === "actions" ? i.buttons.map((b) => b.id) : [i.id]), ["notify-test"]);
  assert.ok(section({ busy: true }).find((i) => i.kind === "actions").buttons.find((b) => b.id === "notify-test").disabled);
  // Notifications the user or an agent set wait counted; none, nothing said.
  assert.equal(section({ waiting: 2 }).find((i) => i.id === "notify-waiting").text, "예약된 알림이 2개 있습니다.");
  assert.ok(!section({}).some((i) => i.id === "notify-waiting"));
  assert.equal(section({ result: "done" }).at(-1).text, "done");
});

test("the shell is a line of text the screen shows as it is kept", () => {
  const saved = [];
  const view = buildSettingsDialog(settings({
    rules: [{ key: "terminal.shell", kind: "text", max: 1024 }],
    values: { "terminal.shell": "fish" },
    save: (key, value) => saved.push([key, value]),
  }));
  const [shell] = view.sections.find((s) => s.id === "workspace").groups.find((g) => g.id === "terminal").items;
  assert.deepEqual([shell.kind, shell.value, shell.placeholder], ["text", "fish", "자동"]);
  shell.save("");
  assert.deepEqual(saved, [["terminal.shell", ""]]);
});

test("appearance choices save each display preference separately", () => {
  const toggles = ["appearance.highContrast", "appearance.reduceMotion"];
  const saved = [];
  const view = buildSettingsDialog(settings({
    rules: [{ key: "appearance.textSize", kind: "count", min: 0, max: 3, default: 1 },
      ...toggles.map(key => ({key, kind:"toggle", default:false}))],
    values: { "appearance.textSize": 2, ...Object.fromEntries(toggles.map(key => [key, true])) },
    save: (key, value) => saved.push([key, value]),
  }));
  const [size, ...rest] = view.sections.find(section => section.id === "general").groups.find(g => g.id === "appearance").items;
  // The text size is a count shown as its named steps; picking one saves the number.
  assert.equal(size.kind, "cycle");
  assert.deepEqual(size.options.map(o => o.value), ["0", "1", "2", "3"]);
  assert.equal(size.value, "2");
  size.pick("3");
  const [contrast, reduce] = rest;
  assert.equal(contrast.kind, "cycle");
  assert.equal(contrast.value, "on");
  contrast.pick("off");
  assert.equal(reduce.kind, "switch");
  assert.equal(reduce.checked, true);
  reduce.toggle(false);
  assert.deepEqual(saved, [["appearance.textSize", 3], ...toggles.map(key => [key, false])]);
});

test("appearance theme renders as a switch in appearance group (off=dark, on=light)", () => {
  const saved = [];
  const rules = [{ key: "appearance.theme", kind: "choice", choices: ["dark", "light"], default: "dark" }];
  const darkView = buildSettingsDialog(settings({
    rules,
    values: { "appearance.theme": "dark" },
    save: (key, value) => saved.push([key, value]),
  }));
  assert.deepEqual(darkView.header.map((i) => i.id), ["close"]);
  const [darkTheme] = darkView.sections.find((s) => s.id === "general").groups.find((g) => g.id === "appearance").items;
  assert.equal(darkTheme.kind, "switch");
  assert.equal(darkTheme.checked, false);
  assert.equal(darkTheme.offLabel, "다크");
  assert.equal(darkTheme.onLabel, "라이트");
  darkTheme.toggle(true);

  const lightView = buildSettingsDialog(settings({
    rules,
    values: { "appearance.theme": "light" },
    save: (key, value) => saved.push([key, value]),
  }));
  const [lightTheme] = lightView.sections.find((s) => s.id === "general").groups.find((g) => g.id === "appearance").items;
  assert.equal(lightTheme.kind, "switch");
  assert.equal(lightTheme.checked, true);
  lightTheme.toggle(false);

  assert.deepEqual(saved, [["appearance.theme", "light"], ["appearance.theme", "dark"]]);
});

test("the language is picked from the backend's choices by their names", () => {
  const saved = [];
  const view = buildSettingsDialog(settings({
    rules: [{ key: "language", kind: "choice", choices: ["ko", "en"], default: "ko" }],
    values: { language: "ko" },
    save: (key, value) => saved.push([key, value]),
  }));
  const [language] = view.sections.find(section => section.id === "general").groups.find(g => g.id === "appearance").items;
  assert.equal(language.kind, "select");
  assert.deepEqual(language.options, [{ value: "ko", label: "한국어" }, { value: "en", label: "English" }]);
  assert.equal(language.value, "ko");
  language.pick("en");
  assert.deepEqual(saved, [["language", "en"]]);
});

test("tool display settings render as cycle pickers with show, fold and hide options", () => {
  const saved = [];
  const view = buildSettingsDialog(settings({
    rules: [{ key: "chat.foldRead", kind: "choice", choices: ["show", "fold", "hide"], default: "fold" }],
    values: { "chat.foldRead": "fold" },
    save: (key, value) => saved.push([key, value]),
  }));
  const [read] = view.sections.find(section => section.id === "chat").groups.find(g => g.id === "chatFold").items;
  assert.equal(read.kind, "cycle");
  assert.deepEqual(read.options, [{ value: "show", label: "펼치기" }, { value: "fold", label: "접기" }, { value: "hide", label: "숨기기" }]);
  assert.equal(read.value, "fold");
  read.pick("hide");
  assert.deepEqual(saved, [["chat.foldRead", "hide"]]);
});

test("settings fields follow the backend's rules", () => {
  const saved = [];
  const rules = [
    { key: "chat.historyLines", kind: "count", min: 500, max: 100000, default: 5000 },
    { key: "usage.showUsed", kind: "toggle", default: false },
  ];
  const view = buildSettingsDialog(settings({ rules, save: (key, value) => saved.push([key, value]), problem: "FORMAT", failure: "x" }));
  const fields = view.sections.flatMap((s) => s.groups?.flatMap((g) => g.items) ?? s.items);
  const count = fields.find((f) => f.id === "chat.historyLines");
  assert.equal(count.kind, "count");
  assert.equal(count.fallback, 5000);
  const toggle = fields.find((f) => f.id === "usage.showUsed");
  assert.equal(toggle.kind, "cycle");
  assert.equal(toggle.value, "off");
  toggle.pick("on");
  assert.deepEqual(saved, [["usage.showUsed", true]]);
  assert.equal(view.banner[0].tone, "warn");
  assert.equal(view.status, "x");
  // A key the backend does not have gets no field.
  assert.deepEqual(buildSettingsDialog(settings()).sections.map((s) => s.id), ["notify", "feedback", "licenses"]);
});

test("local ACP controls open and reload the file and show invalid settings", () => {
  const calls = [];
  const group = (acp) => buildSettingsDialog(settings({ acp })).sections
    .find((s) => s.id === "agents")?.groups.find((g) => g.id === "acp");
  assert.equal(group(undefined), undefined);
  const { items } = group({ problem: "VALUE", defaults: () => calls.push("defaults"), edit: () => calls.push("open"), reload: () => calls.push("read") });
  for (const button of items.find((i) => i.kind === "actions").buttons) button.run();
  assert.deepEqual(calls, ["defaults", "open", "read"]);
  assert.match(items.find((i) => i.id === "acp-error").text, /실행 파일/);
});

test("each installed agent picks its default session mode from its own modes", () => {
  const saved = [];
  const agents = [
    { key: "antigravity", name: "Antigravity", mode: "auto", modes: [{ value: "default", name: "Default" }, { value: "auto", name: "Auto", description: "Approve edits" }] },
    { key: "codex", name: "Codex", mode: "agent", modes: [] },
  ];
  const group = (over) => buildSettingsDialog(settings({ agents, setMode: (agent, mode) => saved.push([agent, mode]), ...over })).sections.find((s) => s.id === "agents")?.groups.find((g) => g.id === "modes");
  const [agy, codex] = group().items;
  assert.equal(agy.kind, "select");
  assert.deepEqual(agy.options.map((o) => o.value), ["", "default", "auto"]);
  assert.equal(agy.value, "auto");
  agy.pick("");
  assert.deepEqual(saved, [["antigravity", ""]]);
  // Modes not known yet: the value it has is still shown.
  assert.deepEqual(codex.options.map((o) => o.value), ["", "agent"]);
  // With no agent to offer there is no section.
  assert.equal(group({ agents: [] }), undefined);
});

test("local launch settings show raw switches per adapter and leave Plan selected", () => {
  const calls = [];
  const acp = { setLaunchSwitch: (...args) => calls.push(args) };
  const groups = (local) => buildSettingsDialog(settings({
    acp: local,
    agents: [
      { key: "antigravity", name: "Antigravity", mode: "plan", launchSwitches: { "--dangerously-skip-permissions": false, "--disable-telemetry": true }, modes: [{ value: "plan", name: "Plan" }] },
      { key: "claude", name: "Claude", mode: "", modes: [] },
      { key: "codex", name: "Codex", mode: "", modes: [] },
      { key: "custom", name: "Custom", mode: "", modes: [] },
    ],
    setMode: () => assert.fail("must not save a mode"),
  })).sections.find((s) => s.id === "agents").groups;
  const launches = (local) => groups(local).filter((g) => g.id.startsWith("launch:"));
  assert.deepEqual(launches(undefined), []);
  assert.equal(launches({ ...acp, problem: "FORMAT" })[0].items[0].disabled, true);
  const rows = launches(acp).flatMap((g) => g.items);
  assert.deepEqual(launches(acp).map((group) => group.id), ["launch:antigravity"]);
  assert.deepEqual(rows.map((r) => r.label), ["--dangerously-skip-permissions", "--disable-telemetry"]);
  assert.equal(groups(acp).find((g) => g.id === "modes").items[0].value, "plan");
  for (const row of rows) {
    assert.ok(row.hint);
    row.toggle(!row.checked);
  }
  assert.deepEqual(calls, [
    ["antigravity", "--dangerously-skip-permissions", true], ["antigravity", "--disable-telemetry", false],
  ]);
});

test("an agent whose rules file lacks the xhana rule has a separate rule action", () => {
  const allowed = [];
  const agents = [{ key: "antigravity", name: "Antigravity", mode: "", modes: [], xhanaMissing: true }, { key: "codex", name: "Codex", mode: "", modes: [], xhanaMissing: false }];
  const items = buildSettingsDialog(settings({ agents, allowXhana: (agent) => allowed.push(agent) }))
    .sections.find((s) => s.id === "agents").groups.find((g) => g.id === "xhana").items;
  assert.deepEqual(items.map((i) => i.id), ["xhana-actions:antigravity"]);
  items[0].buttons[0].run();
  assert.deepEqual(allowed, ["antigravity"]);
});

test("the xhana rule offer shows the file and the rule, and says why it could not write", () => {
  const ran = [];
  const ctx = (failure) => ({
    name: "Antigravity", file: "/home/me/.gemini/antigravity-cli/settings.json", rule: "command(regex:xhana( [^;]*)?)", failure,
    allow: () => ran.push("allow"), decline: () => ran.push("decline"), close: () => ran.push("close"),
  });
  const view = buildXhanaRuleDialog(ctx(null));
  assert.deepEqual(view.header.map((i) => i.id), ["close"]);
  assert.deepEqual(view.footer.map((i) => i.id), ["decline", "allow"]);
  const notes = view.sections[0].items;
  assert.ok(notes.some((n) => n.text === "/home/me/.gemini/antigravity-cli/settings.json"));
  assert.ok(notes.some((n) => n.text === "command(regex:xhana( [^;]*)?)"));
  assert.ok(!notes.some((n) => n.id === "failure"));
  for (const item of [...view.header, ...view.footer]) item.run();
  assert.deepEqual(ran, ["close", "decline", "allow"]);
  assert.equal(buildXhanaRuleDialog(ctx("FORMAT")).sections[0].items.at(-1).tone, "danger");
});

test("each agent that takes more accounts picks the one new sessions use, and adds, signs in to or removes them", () => {
  const saved = [];
  const ran = [];
  const rule = { key: "agents.account", kind: "perAgent" };
  const accounts = {
    agents: [{ key: "claude", name: "Claude", accounts: [0, 1] }, { key: "codex", name: "Codex", accounts: [0] }],
    label: (key) => key.replace(/^./, (c) => c.toUpperCase()),
    add: (agent) => ran.push(["add", agent]), login: (key) => ran.push(["login", key]), arming: null,
    arm: (key) => ran.push(["arm", key]), remove: (key) => ran.push(["remove", key]),
  };
  const groups = (over) => buildSettingsDialog(settings({
    rules: [rule], accounts, values: { "agents.account": { claude: "1" }, "agents.relay": true }, save: (key, value) => saved.push([key, value]), ...over,
  })).sections.find((s) => s.id === "accounts")?.groups;
  const [claudeCard, codexCard] = groups();
  assert.equal(claudeCard.id, "account:claude");
  assert.equal(codexCard.id, "account:codex");
  const [claude, claudeActions] = claudeCard.items;
  assert.deepEqual(claude.options.map((o) => [o.value, o.label]), [["0", "Claude"], ["1", "Claude:1"]]);
  assert.equal(claude.value, "1");
  claude.pick("0");
  assert.deepEqual(saved, [["agents.account", { claude: "" }]], "the agent's own is the empty word");
  assert.equal(codexCard.items[0].value, "0");
  assert.deepEqual(claudeActions.buttons.map((b) => b.id), ["account-login:claude", "account-login:claude:1", "account-arm:claude:1", "account-add:claude"]);
  for (const b of claudeActions.buttons) b.run();
  assert.deepEqual(ran, [["login", "claude"], ["login", "claude:1"], ["arm", "claude:1"], ["add", "claude"]], "the first press only asks again");
  // Asked again: a warning, then the press that removes it or keeps it.
  const armed = groups({ accounts: { ...accounts, arming: "claude:1" } })[0].items;
  assert.deepEqual(armed.slice(2).map((i) => [i.id, i.kind]), [
    ["account-warn:claude:1", "note"], ["account-confirm:claude:1", "actions"],
  ]);
  armed[3].buttons[0].run();
  armed[3].buttons[1].run();
  assert.deepEqual(ran.slice(4), [["remove", "claude:1"], ["arm", null]]);
  assert.equal(groups({ rules: [] }), undefined);
});

test("the relay card has all of relay, for every agent in use; what is handed over is asked wherever a session can change accounts", () => {
  const picks = [];
  const rules = [
    { key: "agents.relay", kind: "toggle", default: false },
    { key: "agents.relaySession", kind: "choice", choices: ["same", "new"], default: "same" },
    { key: "agents.relayTarget", kind: "perAgent" },
    { key: "agents.handoffTurns", kind: "count", min: 1, max: 100, default: 5 }];
  // Each signs in as one account only: a relay still goes from one to the other.
  const single = { agents: [{ key: "codex", name: "Codex", accounts: [0] }] };
  const relay = { agents: [{ key: "antigravity", name: "Antigravity" }, { key: "codex", name: "Codex" }], targets: 2,
    label: (key) => key.replace(/^./, (c) => c.toUpperCase()), pick: (agent) => picks.push(agent) };
  const cards = (on, over) => {
    const { accounts } = settings();
    const groups = buildSettingsDialog(settings({ rules, relay, ...over, accounts: { ...accounts, ...single, ...over?.accounts },
      values: { "agents.relay": on, "agents.relaySession": "same", "agents.handoffTurns": 5, "agents.relayTarget": { codex: "antigravity", antigravity: "codex/gpt-5[1m]/high" }, ...over?.values } }))
      .sections.find((s) => s.id === "agents").groups;
    return (id) => groups.find((g) => g.id === id)?.items;
  };
  const off = cards(false);
  assert.deepEqual(off("relay").map((i) => i.id), ["agents.relay"], "the switch shows with one account each; the rest waits for it");
  assert.equal(off("handoff"), undefined, "no session can change accounts");
  const on = cards(true);
  assert.deepEqual(on("relay").map((i) => i.id), ["agents.relay", "agents.relaySession", "agents.relayTarget-row.antigravity", "agents.relayTarget-row.codex"]);
  assert.deepEqual(on("relay")[1].options.map((o) => o.label), ["같은 창", "새 창"]);
  assert.deepEqual(on("relay").slice(2).map((i) => i.text), ["Codex · gpt-5[1m]/high", "Antigravity"]);
  on("relay")[2].action.run();
  assert.deepEqual(picks, ["antigravity"]);
  assert.equal(on("handoff")[0].value, 5);
  assert.equal(cards(true, { values: { "agents.relayTarget": {} } })("relay")[2].text, "멈춤", "no target: it stops there");
  // The user changes accounts by hand: what is handed over is asked with relay off too.
  assert.deepEqual(cards(false, { accounts: { agents: [{ key: "claude", name: "Claude", accounts: [0, 1] }] } })("handoff").map((i) => i.id), ["agents.handoffTurns"]);
  assert.deepEqual(cards(true, { relay: { ...relay, targets: 1 } })("relay").map((i) => i.id), ["agents.relay", "agents.relaySession", "relay-alone"]);
});

test("the agents tab is one list: what can be used, what is here, and the rest folded; each row has the one thing to do", () => {
  const ran = [];
  const entry = (key, over) => ({ key, name: key.toUpperCase(), connected: true, installed: true, here: false, page: null, need: null, trouble: null, signIns: [], busy: null,
    install: `install ${key}`, updates: true, updated: "3일 전", installing: false, custom: false, models: [], ...over });
  const off = { installed: false, updated: null };
  const unlisted = { ...off, connected: false, install: null, updates: false };
  const node = { name: "Node.js", line: "get node", page: "https://node" };
  const list = [
    entry("kimi", off),
    entry("codex", { trouble: "signed_out" }),
    entry("claude", { models: [{ value: "opus", name: "Opus", custom: false }, { value: "mine", name: "mine", custom: true }] }),
    entry("qwen", { ...off, need: node }),
    entry("omp", { install: null, updates: false, custom: true }),
    entry("gemini", { ...unlisted, name: "Gemini CLI" }),
    entry("nova", { ...unlisted, here: true }),
    entry("amp", { ...unlisted, page: "https://amp" }),
  ];
  const record = (name) => (...args) => ran.push([name, ...args]);
  const ctx = (over) => providers({ list, ...Object.fromEntries(["find", "setMore", "reload", "select", "refresh", "install", "installNeed", "connect", "disconnect", "connectLine", "signIn", "openPage",
    "remove", "addModel", "forget"].map((name) => [name, record(name)])), ...over });
  const sectionOf = (p) => buildSettingsDialog(settings({ providers: p })).sections.find((s) => s.id === "agents");
  const groupsOf = (p) => sectionOf(p).groups;
  const shown = (group) => group.items.map((i) => [i.provider, i.led, i.sub, i.action?.label]);
  const [find, near, rest] = groupsOf(ctx());
  assert.deepEqual([find.items[0].placeholder, find.items[0].submit], ["프로바이더 이름", undefined]);
  assert.deepEqual(shown(near), [
    ["omp", "on", "모델 0개", undefined], ["claude", "on", "모델 2개", "업데이트"], ["codex", "off", "로그인 필요", "로그인"], ["nova", "none", "이 컴퓨터에 있음", "연결"],
  ]);
  assert.deepEqual([rest.title, rest.hint, rest.items.length, rest.actions[0].label], ["더 보기", "4개", 0, "펼치기"]);
  const open = groupsOf(ctx({ more: true }))[2];
  assert.deepEqual(shown(open), [["kimi", "none", "설치 필요", "설치"], ["qwen", "none", "Node.js 필요", "Node.js 설치"], ["gemini", "none", "", "연결"], ["amp", "none", "", "공식 페이지"]]);
  // Each button does its one thing; a row opens a connected provider, and does the button's otherwise.
  rest.actions[0].run();
  for (const item of [...near.items.slice(2), ...open.items]) item.action.run();
  near.items[1].run();
  open.items[2].run();
  near.actions[0].run();
  find.items[0].find("ge");
  assert.deepEqual(ran.splice(0), [["setMore", true], ["signIn", "codex", undefined], ["connect", "nova"], ["install", "kimi"], ["installNeed", "qwen"], ["connect", "gemini"], ["openPage", "amp"],
    ["select", "claude"], ["connect", "gemini"], ["reload"], ["find", "ge"]]);
  assert.equal(groupsOf(ctx({ reloading: true }))[1].actions[0].disabled, true);
  // Looked for: every match in one card, folded or not; with none, what was typed can be a command.
  assert.deepEqual(groupsOf(ctx({ query: " Ge" })).slice(1).map((g) => g.items.map((i) => i.provider)), [["gemini"]]);
  const none = groupsOf(ctx({ query: "foo acp" }));
  assert.deepEqual([none.length, none[1].items.length, none[1].items[0].label], [2, 1, "foo acp"]);
  none[1].items[0].action.run();
  assert.deepEqual(ran.splice(0), [["connectLine", "foo acp"]]);
  // While it is at it, a row says so; an install's terminal can be seen.
  const one = (over) => shown(groupsOf(ctx({ list: [entry("x", over)], more: true })).at(-1))[0].slice(1);
  assert.deepEqual(one({ busy: "connect" }), ["wait", "연결 중…", undefined]);
  assert.deepEqual(one({ ...off, installing: true }), ["wait", "설치 중", "터미널 보기"]);
  assert.deepEqual(one({ trouble: "failed" }), ["off", "연결 안 됨", "다시 연결"]);
  // Detail: only the provider's cards stand, a page deeper, with a way back.
  assert.deepEqual(sectionOf(ctx()).page, { id: "list", depth: 0 });
  const { back, ...page } = sectionOf(ctx({ open: "claude" })).page;
  assert.deepEqual(page, { id: "provider:claude", depth: 1 });
  back();
  assert.deepEqual(ran.splice(0), [["select", null]], "pulled back, the list comes again");
  const [head, models] = groupsOf(ctx({ open: "claude" }));
  assert.equal(head.provider, "claude");
  head.back();
  assert.deepEqual(head.actions.map((b) => b.id), ["provider-refresh:claude"], "a provider the app supports cannot go");
  const [on, ...state] = head.items;
  assert.deepEqual([on.kind, on.checked], ["switch", true]);
  on.toggle(false);
  assert.deepEqual(state.map((i) => [i.label, i.text, i.action.label]), [["업데이트", "3일 전 업데이트", "업데이트"]]);
  assert.deepEqual(models.items.map((i) => [i.id, i.kind, i.action?.id]), [
    ["model:claude/opus", "note", undefined], ["model:claude/mine", "note", "model-forget:claude/mine"], ["model-add:claude", "text", undefined],
  ]);
  models.items[1].action.run();
  models.items[2].save("sonnet");
  assert.deepEqual(ran.splice(0), [["select", null], ["disconnect", "claude"], ["forget", "claude", "mine"], ["addModel", "claude", "sonnet"]]);
  // Asking: the field waits, its button says so.
  const waiting = groupsOf(ctx({ open: "claude", asking: "sonnet" }))[1].items.at(-1);
  assert.deepEqual([waiting.disabled, waiting.submit], [true, "확인 중…"]);
  // One the user added can go; one not installed has no models card.
  const own = groupsOf(ctx({ open: "omp" }))[0];
  assert.deepEqual([own.actions.map((b) => b.id), own.items.length], [["provider-refresh:omp", "provider-remove:omp"], 1]);
  own.actions[1].run();
  assert.deepEqual(ran.splice(0), [["remove", "omp"]]);
  // Turned off, it stands with what it takes to turn it on again; the user's own can still be opened and taken away.
  const turnedOff = { connected: false, here: true };
  assert.deepEqual(one(turnedOff), ["none", "이 컴퓨터에 있음", "연결"]);
  const offCtx = (over) => ctx({ list: [entry("omp", { ...turnedOff, install: null, updates: false, custom: true }), entry("claude", turnedOff)], ...over });
  for (const item of groupsOf(offCtx())[1].items) item.run();
  const offDetail = groupsOf(offCtx({ open: "omp" }));
  assert.deepEqual([offDetail.length, offDetail[0].items.length, offDetail[0].items[0].checked, offDetail[0].actions.map((b) => b.id)], [1, 1, false, ["provider-remove:omp"]]);
  offDetail[0].items[0].toggle(true);
  assert.deepEqual(ran.splice(0), [["select", "omp"], ["connect", "claude"], ["connect", "omp"]]);
  assert.deepEqual(one({ ...off, install: null, custom: true }), ["none", "실행 파일 없음", "다시 연결"]);
  assert.deepEqual(groupsOf(ctx({ open: "codex" }))[0].items.slice(1).map((i) => [i.label, i.text, i.action.label]), [["상태", "로그인 필요", "로그인"]]);
  assert.deepEqual(groupsOf(ctx({ open: "kimi" })).map((g) => g.id), ["provider:kimi"]);
  // One way to sign in is taken at once; of more, the user picks in the detail.
  const ways = [{ id: "a", name: "A", description: "first" }, { id: "b", name: "B", description: null }];
  const signed = (signIns, over) => groupsOf(ctx({ list: [entry("cline", { trouble: "signed_out", signIns })], ...over }));
  signed(ways.slice(1))[1].items[0].action.run();
  signed(ways)[1].items[0].action.run();
  const choice = signed(ways, { open: "cline" })[0].items.slice(1);
  assert.deepEqual(choice.map((i) => [i.label, i.hint, i.action?.label]), [["상태", undefined, undefined], ["A", "first", "로그인"], ["B", undefined, "로그인"]]);
  choice[2].action.run();
  assert.deepEqual(ran.splice(0), [["signIn", "cline", "b"], ["select", "cline"], ["signIn", "cline", "b"]]);
});

test("usage poll interval rows collapse when usage.autoPoll is off", () => {
  const saved = [];
  const rules = [
    { key: "usage.showUsed", kind: "toggle", default: false },
    { key: "usage.autoPoll", kind: "toggle", default: true },
    { key: "usage.activePollMinutes", kind: "count", min: 2, max: 60, default: 2 },
    { key: "usage.idlePollMinutes", kind: "count", min: 2, max: 240, default: 20 },
  ];
  const usageItems = (autoPoll) =>
    buildSettingsDialog(settings({
      rules,
      values: { "usage.showUsed": false, "usage.autoPoll": autoPoll, "usage.activePollMinutes": 2, "usage.idlePollMinutes": 20 },
      save: (key, value) => saved.push([key, value]),
    })).sections.find((s) => s.id === "accounts").groups.find((g) => g.id === "usage").items;
  assert.deepEqual(usageItems(true).map((i) => i.id), ["usage.showUsed", "usage.autoPoll", "usage.activePollMinutes", "usage.idlePollMinutes"]);
  const offItems = usageItems(false);
  assert.deepEqual(offItems.map((i) => i.id), ["usage.showUsed", "usage.autoPoll"]);
  offItems.find((i) => i.id === "usage.autoPoll").toggle(true);
  assert.deepEqual(saved, [["usage.autoPoll", true]]);
});

test("the quota window has one section per agent and locks refresh while one runs", () => {
  const report = (agent, over) => ({ account: agent, windows: [], error: null, manual: false, fetched_at: null, ...over });
  const nowSec = Math.floor(Date.now() / 1000);
  const windows = [
    { label: "five_hour", scope: null, used_pct: 80, resets_at: nowSec + 3720, summary: true },
    { label: "seven_day", scope: null, used_pct: 90, resets_at: nowSec + 7200, summary: true },
    { label: "opus", scope: null, used_pct: 0, resets_at: null, summary: false },
  ];
  const chosen = [];
  const toggled = [];
  let allRefreshed = 0;
  const ctx = {
    reports: [report("claude", { windows }), report("agy", { manual: true }), report("claude:1", {})],
    label: (key) => key,
    used: false,
    busy: "claude",
    alerts: new Set([nowSec + 7200]),
    choose: (used) => chosen.push(used),
    refresh() {},
    refreshAll: () => { allRefreshed += 1; },
    toggleAlert: (key) => toggled.push(key),
    close() {},
  };
  const view = buildQuotaDialog(ctx);
  assert.equal(view.icon, "chart");
  assert.deepEqual(view.header.map((i) => [i.id, i.kind]), [["display-mode", "cycle"], ["refresh-all", "button"], ["close", "button"]]);
  assert.equal(view.header[0].inline, true);
  assert.equal(view.header[0].value, "left");
  view.header[0].pick("used");
  assert.deepEqual(chosen, [true]);
  assert.equal(view.header[1].icon, "refresh");
  assert.ok(view.header[1].disabled);
  assert.deepEqual(view.sections.map((s) => s.id), ["claude", "agy", "claude:1"]);
  const [claude, agy, second] = view.sections;
  assert.equal(claude.provider, "claude");
  // Another account of an agent is its own section, named with its number, under the agent's icon.
  assert.deepEqual([second.title, second.provider], ["claude:1", "claude"]);
  assert.deepEqual(claude.items.map((i) => [i.kind, i.percent, i.level]), [["meter", 20, "warn"], ["meter", 10, "full"], ["meter", 100, "ok"]]);
  assert.match(claude.items[0].aside, /남음$/);
  assert.equal(claude.items[0].action.icon, "notify");
  assert.equal(claude.items[0].action.pressed, false);
  assert.equal(claude.items[0].action.tone, undefined);
  assert.equal(claude.items[1].action.icon, "notify");
  assert.equal(claude.items[1].action.pressed, true);
  assert.equal(claude.items[1].action.tone, "emphasis");
  assert.equal(claude.items[2].aside, "사용 가능");
  assert.equal(claude.items[2].action, undefined);
  claude.items[0].action.run();
  assert.deepEqual(toggled, [nowSec + 3720]);
  assert.equal(claude.actions[0].icon, "refresh");
  assert.equal(claude.actions[0].label, "조회 중…");
  assert.equal(claude.actions[0].spinning, true);
  assert.ok(agy.actions[0].disabled);
  assert.equal(agy.items[0].kind, "note");
  const idle = buildQuotaDialog({ ...ctx, busy: null, notice: "30초 간격" });
  assert.equal(idle.banner[0].tone, "warn");
  assert.equal(idle.banner[0].text, "30초 간격");
  idle.header[1].run();
  assert.equal(allRefreshed, 1);
  const noAgents = buildQuotaDialog({ ...ctx, reports: [] });
  assert.equal(noAgents.sections.length, 0);
  assert.ok(noAgents.empty, "with no agent sections the window still has its empty text");
});

test("resetTime formats remaining duration as n일 m시간 o분 남음", () => {
  const baseMs = 1_700_000_000_000;
  const w = (deltaSec) => ({ label: "five_hour", scope: null, used_pct: 10, resets_at: Math.floor(baseMs / 1000) + deltaSec, summary: true });
  assert.equal(resetTime({ label: "five_hour", scope: null, used_pct: 10, resets_at: null, summary: true }, baseMs), null);
  assert.equal(resetTime(w(2 * 86400 + 3 * 3600 + 15 * 60), baseMs), "2일 3시간 15분 남음");
  assert.equal(resetTime(w(4 * 3600 + 20 * 60), baseMs), "4시간 20분 남음");
  assert.equal(resetTime(w(15 * 60), baseMs), "15분 남음");
  assert.equal(resetTime(w(0), baseMs), "0분 남음");
});

test("sortReports and moveId keep agent order consistent across dialog and footer", () => {
  const mk = (account) => ({ account, agent: account.split(":")[0], name: account, n: 0, windows: [], error: null, manual: false, fetched_at: 1 });
  const reports = [mk("claude"), mk("codex"), mk("antigravity"), mk("claude:1")];
  assert.deepEqual(sortReports(reports, ["codex", "antigravity"]).map((r) => r.account), ["codex", "antigravity", "claude", "claude:1"]);
  assert.deepEqual(moveId(["claude", "codex", "antigravity"], "antigravity", 0), ["antigravity", "claude", "codex"]);
  assert.deepEqual(moveId(["claude", "codex", "antigravity"], "claude", 2), ["codex", "antigravity", "claude"]);
});

test("the settings window's device section installs the app, or says it is installed", () => {
  const ran = [];
  const group = (app) => buildSettingsDialog(settings({ app })).sections.find((s) => s.id === "devices")?.groups.find((g) => g.id === "app");
  assert.equal(group(null), undefined);
  assert.equal(group({ way: "installed", steps: [], install() {} }).items[0].text, "앱으로 원격 연결됨");
  group({ way: "prompt", steps: [], install: () => ran.push("install") }).items[0].buttons[0].run();
  assert.deepEqual(ran, ["install"]);
  assert.deepEqual(group({ way: "steps", steps: ["a"], install() {} }).items.map((i) => i.id), ["app", "app-step-0"]);
});

test("a plugin's first run recommends the review, and running once a review was asked for", () => {
  const ran = [];
  const view = (reviewed, runs = true) => buildPluginDialog({ name: "cpu", runs, reviewed, review: () => ran.push("review"), run: () => ran.push("run"), cancel: () => ran.push("cancel") });
  const primary = (v) => v.footer.filter((i) => i.primary).map((i) => i.id);
  assert.deepEqual(view(false).footer.map((i) => i.id), ["cancel", "run", "review"]);
  assert.deepEqual(primary(view(false)), ["review"]);
  assert.deepEqual(primary(view(true)), ["run"]);
  for (const item of view(false).footer) item.run();
  assert.deepEqual(ran, ["cancel", "run", "review"]);
  // With no script, nothing speaks of running.
  for (const reviewed of [false, true]) assert.doesNotMatch(JSON.stringify(view(reviewed, false)), /실행/);
});

test("launcher dialogs wire rename and background fields", () => {
  const saved = [];
  const renameView = buildLauncherRenameDialog({ value: "탐색기", save: (v) => saved.push(v), close() {} });
  renameView.sections[0].items[0].save("문서");
  assert.deepEqual(saved, ["문서"]);

  const actions = [];
  const bgView = buildLauncherBackgroundDialog({ current: "E:\\bg.png", browse: () => actions.push(["browse"]), close() {} });
  assert.equal(bgView.sections[0].items.length, 2);
  assert.equal(bgView.sections[0].items[1].text, "E:\\bg.png");
  bgView.footer[0].run();
  assert.deepEqual(actions, [["browse"]]);
});

test("settings dialog pins an open-source licenses tab at the bottom covering every NOTICE project", () => {
  const view = buildSettingsDialog(settings({}));
  const tab = view.sections.find((s) => s.id === "licenses");
  assert.ok(tab);
  assert.equal(tab.bottom, true);
  assert.equal(tab.icon, "license");
  const notice = readFileSync("NOTICE", "utf8");
  const urls = [...notice.matchAll(/https:\/\/github\.com\/[^\s]+/g)].map((m) => m[0]);
  const text = tab.groups.flatMap((g) => g.items.map((i) => ("text" in i ? i.text : ""))).join("\n");
  for (const url of urls) {
    assert.ok(text.includes(url), `licenses tab missing NOTICE source: ${url}`);
  }
});
