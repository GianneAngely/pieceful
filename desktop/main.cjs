// Pieceful desktop shell: shows the web build (dist/) from app://pieceful, fully offline. Saves live in this origin,
// in the app's own data folder: never change the scheme, the host or the product name, or players lose their puzzles.
const { app, BrowserWindow, Menu, net, protocol, screen, session, shell } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const ROOT = path.join(__dirname, "..", "dist"), HOME = "app://pieceful/index.html";
const quiet = process.env.PIECEFUL_QUIET === "1";   // checks: muted, no Dock icon, never takes the focus
if (quiet) app.commandLine.appendSwitch("mute-audio");
protocol.registerSchemesAsPrivileged([{ scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

let win;
const boundsFile = () => path.join(app.getPath("userData"), "window.json");
function savedBounds() {
  try {
    const b = JSON.parse(fs.readFileSync(boundsFile(), "utf8")), a = screen.getDisplayMatching(b).workArea;
    // only if the title bar is still on a connected screen
    if (b.width > 0 && b.height > 0 && b.x < a.x + a.width - 80 && b.x + b.width > a.x + 80 && b.y >= a.y - 10 && b.y < a.y + a.height - 40) return b;
  } catch {}
  return { width: 1280, height: 800 };
}

const external = (url) => { if (/^https?:/.test(url)) void shell.openExternal(url); };

function createWindow() {
  const { maximized, ...bounds } = savedBounds();
  win = new BrowserWindow({
    ...bounds, minWidth: 800, minHeight: 560, show: false, title: "Pieceful", backgroundColor: "#e6dcf0",
    icon: process.platform === "linux" ? path.join(__dirname, "icons", "icon.png") : undefined,   // Windows and macOS use the icon of the app itself
    webPreferences: { preload: path.join(__dirname, "preload.cjs"), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false, devTools: !app.isPackaged },
  });
  win.once("ready-to-show", () => { if (maximized) win.maximize(); quiet ? win.showInactive() : win.show(); });
  win.on("close", () => {
    try { fs.writeFileSync(boundsFile(), JSON.stringify({ ...win.getNormalBounds(), maximized: win.isMaximized() })); } catch {}
  });
  win.webContents.on("before-input-event", (e, i) => {
    if (i.type !== "keyDown") return;
    if (i.key === "F11") { win.setFullScreen(!win.isFullScreen()); e.preventDefault(); }
    if (process.platform !== "darwin" && i.control && !i.alt && i.key.toLowerCase() === "q") { e.preventDefault(); app.quit(); }   // no menu bar there
  });
  // credits and other links open in the real browser; the window itself never leaves the game
  win.webContents.setWindowOpenHandler(({ url }) => { external(url); return { action: "deny" }; });
  win.webContents.on("will-navigate", (e) => { if (!e.url.startsWith("app://pieceful/")) { e.preventDefault(); external(e.url); } });
  void win.loadURL(HOME);
}

function menu() {
  if (process.platform !== "darwin") return Menu.setApplicationMenu(null);
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { role: "appMenu" }, { role: "editMenu" }, { label: "View", submenu: [{ role: "togglefullscreen" }] }, { role: "windowMenu" },
  ]));
}

// a second copy would fight over the same save files: bring the first one forward instead
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(() => {
    if (quiet) app.dock?.hide();
    protocol.handle("app", (req) => {
      const url = new URL(req.url), file = path.join(ROOT, decodeURIComponent(url.pathname));
      if (url.host !== "pieceful" || !file.startsWith(ROOT + path.sep)) return new Response("not found", { status: 404 });
      return net.fetch(pathToFileURL(file).toString());
    });
    const allow = new Set(["fullscreen", "clipboard-sanitized-write"]);
    session.defaultSession.setPermissionRequestHandler((_w, perm, ok) => ok(allow.has(perm)));
    session.defaultSession.setPermissionCheckHandler((_w, perm) => allow.has(perm));
    menu();
    createWindow();
  });
  app.on("window-all-closed", () => app.quit());
  app.on("will-quit", () => session.defaultSession.flushStorageData());
}
