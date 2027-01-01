const { app, BrowserWindow, globalShortcut, ipcMain, screen } = require("electron");
const path = require("path");
const { installGsiConfig, detectDotaGsiPaths } = require("./install-gsi-config.cjs");

let overlayWindow = null;
let deckWindow = null;
let isOverlayVisible = true;
let isClickThrough = true;

const DEV_URL = process.env.COACH_URL || "http://localhost:3000";

function createOverlayWindow() {
  const { width, height } = screen.getPrimaryDisplay().workAreaSize;

  overlayWindow = new BrowserWindow({
    width,
    height,
    x: 0,
    y: 0,
    transparent: true,
    frame: false,
    alwaysOnTop: true,
    resizable: false,
    skipTaskbar: true,
    focusable: false,
    hasShadow: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  // Keep overlay above borderless windowed Dota 2 on Windows & macOS
  overlayWindow.setAlwaysOnTop(true, "screen-saver");
  overlayWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  overlayWindow.setIgnoreMouseEvents(isClickThrough, { forward: true });
  overlayWindow.loadURL(`${DEV_URL}?mode=overlay`);

  overlayWindow.on("closed", () => {
    overlayWindow = null;
  });
}

function createDeckWindow() {
  deckWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1024,
    minHeight: 680,
    title: "Personal Dota Coach",
    backgroundColor: "#0B0D11",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  deckWindow.loadURL(DEV_URL);
  deckWindow.on("closed", () => {
    deckWindow = null;
  });
}

app.whenReady().then(() => {
  // Automatically install the official Valve GSI config file on launch
  try {
    const result = installGsiConfig("http://127.0.0.1:3000/api/gsi");
    console.log("GSI config auto-install:", result);
  } catch (err) {
    console.warn("GSI config auto-install skipped:", err.message);
  }

  createDeckWindow();
  createOverlayWindow();

  // Global hotkey (F9) to hide/show everything without stealing game focus
  globalShortcut.register("F9", () => {
    isOverlayVisible = !isOverlayVisible;
    if (overlayWindow) {
      if (isOverlayVisible) overlayWindow.showInactive();
      else overlayWindow.hide();
    }
  });

  // Global hotkey (F10) to toggle interactive click-through mode
  globalShortcut.register("F10", () => {
    isClickThrough = !isClickThrough;
    if (overlayWindow) {
      overlayWindow.setIgnoreMouseEvents(isClickThrough, { forward: true });
      overlayWindow.setFocusable(!isClickThrough);
    }
  });

  ipcMain.handle("overlay:set-click-through", (_event, ignore) => {
    isClickThrough = Boolean(ignore);
    if (overlayWindow) {
      overlayWindow.setIgnoreMouseEvents(isClickThrough, { forward: true });
      overlayWindow.setFocusable(!isClickThrough);
    }
    return isClickThrough;
  });

  ipcMain.handle("overlay:toggle-visible", () => {
    isOverlayVisible = !isOverlayVisible;
    if (overlayWindow) {
      if (isOverlayVisible) overlayWindow.showInactive();
      else overlayWindow.hide();
    }
    return isOverlayVisible;
  });

  ipcMain.handle("gsi:install-config", (_event, endpointUrl) => {
    return installGsiConfig(endpointUrl || "http://127.0.0.1:3000/api/gsi");
  });

  ipcMain.handle("gsi:get-paths", () => {
    return detectDotaGsiPaths();
  });
});

app.on("will-quit", () => {
  globalShortcut.unregisterAll();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
