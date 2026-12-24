import { app, BrowserWindow, dialog, ipcMain, Menu, MenuItem, net, protocol, session, shell } from "electron";
import { join, resolve, relative, isAbsolute } from "node:path";
import { pathToFileURL } from "node:url";
import { translator } from "@wonboard/locales";
import { openDesktopStore } from "./store";

app.setName("Wonboard");
protocol.registerSchemesAsPrivileged([{ scheme: "wonboard", privileges: {
  standard: true, secure: true, supportFetchAPI: true, corsEnabled: true,
} }]);
const ownsLock = app.requestSingleInstanceLock();
if (!ownsLock) app.quit();
let window: BrowserWindow | null = null;
// 화면 언어. preload가 <html lang>을 알려 주면 바뀐다. 종료 경고창이 이 언어 하나로 나온다.
let locale: "ko" | "en" = "ko";
app.on("second-instance", () => { window?.show(); window?.focus(); });

if (ownsLock) void app.whenReady().then(() => {
  const store = openDesktopStore(join(app.getPath("userData"), "library"));
  app.once("will-quit", () => store.close());
  const renderer = join(__dirname, "renderer");
  protocol.handle("wonboard", async request => {
    const url = new URL(request.url);
    if (url.host !== "app" || request.method !== "GET") return new Response(null, { status: 403 });
    let pathname: string;
    try { pathname = decodeURIComponent(url.pathname); } catch { return new Response(null, { status: 400 }); }
    const file = resolve(renderer, "." + (pathname === "/" ? "/index.html" : pathname));
    const child = relative(renderer, file);
    if (child.startsWith("..") || isAbsolute(child)) return new Response(null, { status: 403 });
    try {
      const response = await net.fetch(pathToFileURL(file).href);
      const headers = new Headers(response.headers);
      headers.set("Content-Security-Policy", "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data: https: http:; font-src 'self' data:; connect-src 'self' blob:; worker-src 'self' blob:; frame-src https://www.youtube.com https://www.youtube-nocookie.com https://player.vimeo.com; object-src 'none'; base-uri 'none'");
      return new Response(response.body, { status: response.status, headers });
    }
    catch { return new Response(null, { status: 404 }); }
  });
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
  const authorize = (event: Electron.IpcMainInvokeEvent) => {
    if (!window || event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame ||
        !event.senderFrame.url.startsWith("wonboard://app/")) throw new Error("unauthorized");
  };
  ipcMain.handle("edit:paste", event => { authorize(event); event.sender.paste(); });
  ipcMain.handle("edit:nativeHistory", (event, action) => {
    authorize(event);
    if (action === "undo") event.sender.undo();
    else if (action === "redo") event.sender.redo();
  });
  ipcMain.handle("document:pdf", async event => {
    authorize(event);
    // 인쇄 창을 띄우지 않고 같은 인쇄 CSS와 OS 글꼴로 만든다. 내용은 이 PC 안에 머문다.
    return new Uint8Array(await event.sender.printToPDF({ printBackground: true, preferCSSPageSize: true,
      pageSize: "A4", displayHeaderFooter: false }));
  });
  ipcMain.handle("ui:locale", (event, value) => { authorize(event); if (value === "ko" || value === "en") locale = value; });
  for (const operation of ["list", "load", "save", "remove", "filesList", "filesUnreadable", "filesLoad", "filesUpload", "filesChange", "filesRemove"] as const) {
    ipcMain.handle(`drafts:${operation}`, (event, ...args) => {
      authorize(event);
      if (operation === "list") return store.list();
      if (operation === "filesList") return store.filesList();
      if (operation === "filesUnreadable") return store.filesUnreadable();
      if (operation === "filesLoad") return store.filesLoad(args[0]);
      if (operation === "filesUpload") return store.filesUpload(args[0], args[1]);
      if (operation === "filesChange") return store.filesChange(args[0], args[1], args[2]);
      if (operation === "filesRemove") return store.filesRemove(args[0], args[1]);
      if (operation === "load") return store.load(args[0]);
      if (operation === "remove") return store.remove(args[0], args[1]);
      return store.save(args[0], args[1]);
    });
  }
  const createWindow = () => {
    window = new BrowserWindow({ width: 1440, height: 960, minWidth: 800, minHeight: 600, title: "Wonboard",
      webPreferences: { preload: join(__dirname, "preload.cjs"), contextIsolation: true, nodeIntegration: false, sandbox: true } });
    const openLink = (url: string) => {
      try {
        const target = new URL(url);
        if (target.protocol === "https:" && !target.username && !target.password)
          void shell.openExternal(target.href).catch(() => {});
      } catch { /* Invalid and non-web targets remain blocked. */ }
    };
    window.webContents.setWindowOpenHandler(({ url }) => { openLink(url); return { action: "deny" }; });
    window.webContents.on("will-navigate", (event, url) => { event.preventDefault(); openLink(url); });
    window.webContents.on("will-prevent-unload", event => {
      const t = translator(locale);
      const choice = dialog.showMessageBoxSync(window!, { type: "warning", message: t("quitUnsaved"),
        detail: t("quitUnsavedDetail"), buttons: [t("quitStay"), t("quitDiscard")], defaultId: 0, cancelId: 0 });
      if (choice === 1) event.preventDefault();
    });
    // Electron 은 앱이 만들지 않으면 우클릭 메뉴가 없다. 편집기가 자기 메뉴를 띄우지 않은
    // 경우(Shift+우클릭, 제목 칸 등)에 잘라내기·복사·붙여넣기와 맞춤법 추천을 준다.
    window.webContents.on("context-menu", (_event, params) => {
      const suggestions = params.dictionarySuggestions.slice(0, 5).map(word => ({
        label: word, click: () => window?.webContents.replaceMisspelling(word),
      }));
      Menu.buildFromTemplate([
        ...suggestions,
        ...(params.misspelledWord ? [{ type: "separator" as const }] : []),
        { role: "cut", enabled: params.editFlags.canCut },
        { role: "copy", enabled: params.editFlags.canCopy },
        { role: "paste", enabled: params.editFlags.canPaste },
        { type: "separator" },
        { role: "selectAll", enabled: params.editFlags.canSelectAll },
      ]).popup({ window: window! });
    });
    window.on("closed", () => { window = null; });
    void window.loadURL("wonboard://app/");
  };
  const menu = Menu.buildFromTemplate([
    ...(process.platform === "darwin" ? [{ role: "appMenu" as const }] : []),
    { role: "fileMenu" }, { role: "editMenu" }, { role: "viewMenu" }, { role: "windowMenu" },
  ]);
  // OS 기본 메뉴 이름을 유지하고 본문의 실행 취소는 편집기로 보낸다.
  const applicationMenu = new Menu();
  for (const top of menu.items) {
    if (!top.submenu?.items.some(item => item.role === "undo" || item.role === "redo")) {
      applicationMenu.append(top);
      continue;
    }
    const submenu = new Menu();
    for (const item of top.submenu.items) {
      const action = item.role;
      submenu.append(action === "undo" || action === "redo" ? new MenuItem({
        label: item.label,
        accelerator: action === "undo" ? "CommandOrControl+Z" : "CommandOrControl+Shift+Z",
        click: () => window?.webContents.send("edit:history", action),
      }) : item);
    }
    applicationMenu.append(new MenuItem({ label: top.label, submenu }));
  }
  Menu.setApplicationMenu(applicationMenu);
  createWindow();
  app.on("activate", () => { if (!window) createWindow(); });
});
app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
