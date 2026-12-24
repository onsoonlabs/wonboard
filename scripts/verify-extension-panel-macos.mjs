// 설치된 일반 Chrome의 실제 사이드 패널에서 글이 저장되고, 패널을 닫았다 열어도 남는지 확인한다(#107).
// Playwright 확장 시험은 같은 화면을 일반 탭으로 열어 패널이 닫히고 다시 만들어지는 과정을 보지 못한다.
// 한글 조합은 CDP로 흉내 낸다. macOS 두벌식 입력기 자체는 판정하지 않으므로 이 검사만으로 #107을 닫지 않는다.
// 실행: pnpm build:extension && node scripts/verify-extension-panel-macos.mjs
// Chrome 141부터 있는 sidePanel.close를 쓴다. 시험하는 동안 Chrome 창이 하나 뜬다.
// 새 시험용 프로필만 쓰고 끝나면 지운다. 실패하면 0이 아닌 코드로 끝나고 시험 자료를 남긴다.
import { strict as assert } from "node:assert";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";

const chromePath = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const extension = resolve("dist-extension/chrome");
if (process.platform !== "darwin" || !existsSync(chromePath)) throw new Error("macOS와 설치된 Google Chrome이 필요합니다.");
if (!existsSync(join(extension, "manifest.json"))) throw new Error("먼저 pnpm build:extension을 실행하세요.");

/** 대상 하나에 붙는 가장 작은 CDP 연결. Playwright는 사이드 패널을 페이지로 다루지 않는다. */
async function connect(url) {
  const socket = new WebSocket(url), pending = new Map();
  let last = 0;
  await new Promise((done, fail) => { socket.onopen = done; socket.onerror = () => fail(new Error(`연결하지 못했습니다: ${url}`)); });
  socket.onmessage = ({ data }) => {
    const { id, result, error } = JSON.parse(data), call = pending.get(id);
    pending.delete(id);
    clearTimeout(call?.timer);
    if (error) call?.fail(new Error(error.message)); else call?.done(result);
  };
  // 패널이 먼저 사라지거나 답이 없으면 기다리지 않고 실패로 끝낸다.
  let open = true;
  socket.onclose = () => {
    open = false;
    for (const { fail, timer } of pending.values()) { clearTimeout(timer); fail(new Error(`연결이 끊겼습니다: ${url}`)); }
    pending.clear();
  };
  const send = (method, params = {}) => new Promise((done, fail) => {
    if (!open) return fail(new Error(`연결이 끊겼습니다: ${url}`));
    const id = ++last, timer = setTimeout(() => { pending.delete(id); fail(new Error(`답이 없습니다: ${method}`)); }, 30000);
    pending.set(id, { done, fail, timer });
    socket.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (expression, userGesture = false) => {
    const { result, exceptionDetails } = await send("Runtime.evaluate", { expression, userGesture, awaitPromise: true, returnByValue: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };
  return { send, evaluate, close: () => socket.close() };
}
async function until(what, check, timeout = 20000) {
  for (const end = Date.now() + timeout; Date.now() < end; await wait(50)) {
    const value = await check();
    if (value) return value;
  }
  throw new Error(`시간 안에 되지 않았습니다: ${what}`);
}

const work = mkdtempSync(join(tmpdir(), "wonboard-panel-"));
let chrome, passed = false;
try {
  chrome = spawn(chromePath, [`--user-data-dir=${join(work, "profile")}`, "--remote-debugging-port=0",
    "--enable-unsafe-extension-debugging", "--no-first-run", "--no-default-browser-check", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
  const endpoint = await new Promise((done, fail) => {
    let output = "";
    chrome.stderr.on("data", data => { output += data; const found = /ws:\/\/\S+/.exec(output); if (found) done(found[0]); });
    chrome.once("exit", () => fail(new Error("Chrome이 바로 종료됐습니다.")));
    setTimeout(() => fail(new Error("Chrome에 연결하지 못했습니다.")), 30000).unref();
  });
  const browser = await connect(endpoint), host = new URL(endpoint).host;
  const attach = targetId => connect(`ws://${host}/devtools/page/${targetId}`);
  const { id } = await browser.send("Extensions.loadUnpacked", { path: extension });
  const panelUrl = `chrome-extension://${id}/index.html?view=panel`;
  // 편집기를 하나 더 띄우지 않고 확장의 권한만 빌리는 탭이다.
  const opener = await attach((await browser.send("Target.createTarget", { url: `chrome-extension://${id}/manifest.json` })).targetId);
  await until("확장 페이지", () => opener.evaluate("Boolean(globalThis.chrome?.sidePanel?.open)"));

  /** 이 창의 사이드 패널. 같은 주소를 일반 탭으로 연 것이면 창의 탭 목록에 나오므로 실패로 본다. */
  const findPanel = async () => (await browser.send("Target.getTargets", { filter: [{}] })).targetInfos.find(target => target.url === panelUrl);
  async function openPanel() {
    assert.equal(await findPanel(), undefined, "열기 전에 이미 패널이 있습니다.");
    await opener.evaluate("chrome.tabs.getCurrent().then(tab => chrome.sidePanel.open({ windowId: tab.windowId }))", true);
    const target = await until("사이드 패널 열기", findPanel);
    assert.equal(await opener.evaluate("chrome.runtime.getContexts({ contextTypes: ['SIDE_PANEL'] }).then(items => items.length)"), 1, "사이드 패널이 아닙니다.");
    const panel = await attach(target.targetId);
    await panel.send("Emulation.setFocusEmulationEnabled", { enabled: true });
    await until("편집기", () => panel.evaluate("document.querySelector('.tiptap')?.isContentEditable"));
    return { ...panel, text: () => panel.evaluate("document.querySelector('.tiptap').textContent") };
  }
  async function closePanel(panel) {
    await opener.evaluate("chrome.tabs.getCurrent().then(tab => chrome.sidePanel.close({ windowId: tab.windowId }))");
    await until("사이드 패널 닫기", async () => !await findPanel());
    panel.close();
  }
  const focus = panel => panel.evaluate("(() => { const body = document.querySelector('.tiptap'); body.focus(); getSelection().selectAllChildren(body.lastElementChild); getSelection().collapseToEnd(); })()");
  const compose = (panel, text) => panel.send("Input.imeSetComposition", { text, selectionStart: text.length, selectionEnd: text.length });

  // 1. 12초 동안 쉬지 않고 치다가 저장을 기다리지 않고 닫는다. 마감 저장 3초에 여유 1초를 뺀 나머지는 남아야 한다.
  let panel = await openPanel(), typed = "";
  const width = await panel.evaluate("innerWidth"), times = [];
  await focus(panel);
  while (!times.length || times.at(-1) - times[0] < 12000) {
    const syllable = String.fromCharCode(0xac00 + typed.length);
    await compose(panel, syllable);
    await panel.send("Input.insertText", { text: syllable });
    typed += syllable;
    times.push(performance.now());
    await wait(100);
  }
  const closedAt = performance.now();
  await closePanel(panel);
  panel = await openPanel();
  const kept = await panel.text();
  assert.equal(kept, typed.slice(0, kept.length), "다시 연 글이 친 글과 다릅니다.");
  const required = times.filter(time => closedAt - time > 4000).length;
  assert.ok(kept.length >= required, `${typed.length}자 중 ${kept.length}자만 남았습니다(적어도 ${required}자).`);

  // 2. 조합 중인 첫 글자에서 멈춘다. 저장되면서 조합이 끊기지 않고, 닫았다 열어도 남아야 한다.
  await focus(panel);
  await panel.evaluate("globalThis.ended = 0; document.querySelector('.tiptap').addEventListener('compositionend', () => { ended++; })");
  await panel.send("Input.insertText", { text: " " });
  for (const text of ["ㄴ", "나", "난"]) await compose(panel, text);
  await wait(6000);
  assert.equal(await panel.text(), `${kept} 난`);
  assert.equal(await panel.evaluate("ended"), 0, "저장하면서 조합이 끊겼습니다.");
  await closePanel(panel);
  panel = await openPanel();
  assert.equal(await panel.text(), `${kept} 난`, "조합 중이던 글자가 남지 않았습니다.");
  await closePanel(panel);

  const { product } = await browser.send("Browser.getVersion");
  passed = true;
  console.log(JSON.stringify({ 결과: "통과", macOS: execFileSync("sw_vers", ["-productVersion"], { encoding: "utf8" }).trim(), Chrome: product, 패널폭: width,
    "쉬지 않고 친 글": `${typed.length}자 중 ${kept.length}자 남음`, "조합 중 멈춤": "남음", "실제 두벌식 입력": "판정하지 않음" }, null, 2));
} finally {
  if (chrome && chrome.exitCode === null) { chrome.kill(); await new Promise(done => chrome.once("exit", done)); }
  if (passed) rmSync(work, { recursive: true, force: true, maxRetries: 5 });
  else console.error(`실패했습니다. 시험 자료: ${work}`);
}
process.exit(0);
