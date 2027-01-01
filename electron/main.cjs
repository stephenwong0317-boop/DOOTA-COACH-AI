const { app, BrowserWindow, globalShortcut, ipcMain, screen } = require("electron");
const http = require("http");
const path = require("path");
const fs = require("fs");
const { spawn } = require("child_process");
const { installGsiConfig, detectDotaGsiPaths } = require("./install-gsi-config.cjs");

let overlayWindow = null;
let deckWindow = null;
let serverProcess = null;
let isOverlayVisible = true;
let isClickThrough = true;

const PORT = Number(process.env.PORT) || 3000;
const DEV_URL = process.env.COACH_URL || `http://127.0.0.1:${PORT}`;
const PROJECT_ROOT = path.resolve(__dirname, "..");

function checkServerReady(url) {
  return new Promise((resolve) => {
    const req = http.get(`${url}/api/gsi/status`, (res) => {
      res.resume();
      resolve(res.statusCode >= 200 && res.statusCode < 500);
    });
    req.on("error", () => resolve(false));
    req.setTimeout(1000, () => {
      req.destroy();
      resolve(false);
    });
  });
}

async function waitForServer(url, maxAttempts = 40) {
  for (let i = 0; i < maxAttempts; i++) {
    const ready = await checkServerReady(url);
    if (ready) return true;
    await new Promise((r) => setTimeout(r, 400));
  }
  return false;
}

function startEmbeddedServer() {
  const tsxCli = path.join(PROJECT_ROOT, "node_modules", "tsx", "dist", "cli.mjs");
  const serverEntry = path.join(PROJECT_ROOT, "server.ts");
  const distIndex = path.join(PROJECT_ROOT, "dist", "index.html");

  if (!fs.existsSync(serverEntry)) {
    console.warn("server.ts not found at", serverEntry);
    return;
  }

  const env = {
    ...process.env,
    PORT: String(PORT),
    NODE_ENV: fs.existsSync(distIndex) ? "production" : "development",
  };

  if (fs.existsSync(tsxCli)) {
    serverProcess = spawn(process.execPath, [tsxCli, serverEntry], {
      cwd: PROJECT_ROOT,
      env: { ...env, ELECTRON_RUN_AS_NODE: "1" },
      stdio: "inherit",
      windowsHide: true,
    });
  } else {
    // Fallback to Node 22 native TypeScript execution
    serverProcess = spawn("node", [serverEntry], {
      cwd: PROJECT_ROOT,
      env,
      stdio: "inherit",
      windowsHide: true,
    });
  }

  serverProcess.on("exit", (code) => {
    console.log("Embedded GSI server exited with code:", code);
    serverProcess = null;
  });
}

function stopEmbeddedServer() {
  if (serverProcess && !serverProcess.killed) {
    try {
      serverProcess.kill();
    } catch {
      // Ignore cleanup errors
    }
    serverProcess = null;
  }
}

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

  // Float above Borderless Windowed Dota 2 without stealing focus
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
    if (overlayWindow) {
      overlayWindow.close();
    }
  });
}

app.whenReady().then(async () => {
  // 1. Automatically install the official Valve Dota 2 GSI config file
  try {
    const result = installGsiConfig(`http://127.0.0.1:${PORT}/api/gsi`);
    console.log("GSI config auto-install:", result);
  } catch (err) {
    console.warn("GSI config auto-install skipped:", err.message);
  }

  // 2. Automatically start the embedded GSI + AI Coach server if not already running
  const alreadyRunning = await checkServerReady(DEV_URL);
  if (!alreadyRunning) {
    startEmbeddedServer();
    await waitForServer(DEV_URL);
  }

  // 3. Launch Command Deck + transparent click-through Overlay
  createDeckWindow();
  createOverlayWindow();

  // Global hotkey (F9) to hide/show overlay without stealing Dota 2 focus
  globalShortcut.register("F9", () => {
    isOverlayVisible = !isOverlayVisible;
    if (overlayWindow) {
      if (isOverlayVisible) overlayWindow.showInactive();
      else overlayWindow.hide();
    }
  });

  // Global hotkey (F10) to toggle click-through mode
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
    return installGsiConfig(endpointUrl || `http://127.0.0.1:${PORT}/api/gsi`);
  });

  ipcMain.handle("gsi:get-paths", () => {
    return detectDotaGsiPaths();
  });
});

app.on("before-quit", () => {
  stopEmbeddedServer();
});

app.on("will-quit", () => {
  globalShortcut.unregisterAll();
  stopEmbeddedServer();
});

app.on("window-all-closed", () => {
  stopEmbeddedServer();
  app.quit();
});
