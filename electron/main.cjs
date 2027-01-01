const {
  app,
  BrowserWindow,
  Menu,
  Tray,
  globalShortcut,
  ipcMain,
  nativeImage,
  screen,
  shell,
} = require("electron");
const http = require("http");
const path = require("path");
const fs = require("fs");
const { spawn } = require("child_process");
const { installGsiConfig, detectDotaGsiPaths } = require("./install-gsi-config.cjs");
const { MinimapReader } = require("./minimap-reader.cjs");
const { version: APP_VERSION } = require("../package.json");

let overlayWindow = null;
let dashboardWindow = null;
let tray = null;
let serverProcess = null;
let gsiPollTimer = null;
let minimapReader = null;
let isQuitting = false;

let isOverlayVisible = true;
let userHidOverlay = false;
let lastGameState = "";
let lastMatchId = "";
let gsiConnected = false;
let gsiPacketCount = 0;
let gsiHeroLabel = "";

const coachPrefs = {
  voiceEnabled: true,
  voiceLanguage: "en-US",
  minimapCorner: "bottom-left",
};

const PORT = Number(process.env.PORT) || 3000;
const DEV_URL = process.env.COACH_URL || `http://127.0.0.1:${PORT}`;
const PROJECT_ROOT = path.resolve(__dirname, "..");

function createTrayIconImage() {
  // Crisp 32x32 RGBA obsidian + gold emblem (works reliably across Windows/macOS/Linux without external icon files)
  const size = 32;
  const buf = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const inOuter = x >= 2 && x <= 29 && y >= 2 && y <= 29;
      const isBorder = inOuter && (x <= 4 || x >= 27 || y <= 4 || y >= 27);
      const isDiag = inOuter && Math.abs((x - 15.5) + (y - 15.5)) <= 3.1 && x >= 7 && x <= 24;
      const isDot = Math.hypot(x - 10, y - 10) <= 2.6 || Math.hypot(x - 21, y - 21) <= 2.6;

      if (isBorder || isDiag) {
        // Gold (#D4A446) in BGRA on Windows/Electron createFromBitmap
        buf[idx] = 0x46;     // B
        buf[idx + 1] = 0xa4; // G
        buf[idx + 2] = 0xd4; // R
        buf[idx + 3] = 0xff; // A
      } else if (isDot) {
        // Ember (#D9412C)
        buf[idx] = 0x2c;
        buf[idx + 1] = 0x41;
        buf[idx + 2] = 0xd9;
        buf[idx + 3] = 0xff;
      } else if (inOuter) {
        // Obsidian (#0E1218)
        buf[idx] = 0x18;
        buf[idx + 1] = 0x12;
        buf[idx + 2] = 0x0e;
        buf[idx + 3] = 0xff;
      } else {
        buf[idx + 3] = 0x00;
      }
    }
  }
  return nativeImage.createFromBitmap(buf, { width: size, height: size });
}

function getJson(urlStr) {
  return new Promise((resolve) => {
    const req = http.get(urlStr, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => {
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
        } catch {
          resolve(null);
        }
      });
    });
    req.on("error", () => resolve(null));
    req.setTimeout(1500, () => {
      req.destroy();
      resolve(null);
    });
  });
}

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

function broadcastPrefs() {
  const payload = { ...coachPrefs };
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.webContents.send("coach:prefs-updated", payload);
  }
  if (dashboardWindow && !dashboardWindow.isDestroyed()) {
    dashboardWindow.webContents.send("coach:prefs-updated", payload);
  }
}

function broadcastMinimapStatus() {
  if (!minimapReader) return;
  const state = minimapReader.getState();
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.webContents.send("minimap:status-updated", state);
  }
  if (dashboardWindow && !dashboardWindow.isDestroyed()) {
    dashboardWindow.webContents.send("minimap:status-updated", state);
  }
}

function formatMinimapMenuLabel() {
  if (!minimapReader) return "Minimap: Off";
  const state = minimapReader.getState();
  if (state.status === "error") {
    const shortErr = (state.error || "Unknown capture error").slice(0, 72);
    return `Minimap: Error — ${shortErr}`;
  }
  if (state.status === "reading" && state.enabled) {
    const vis = state.lastResult?.enemiesVisible;
    return typeof vis === "number"
      ? `Minimap: Reading (${vis} enemy detected)`
      : "Minimap: Reading";
  }
  return "Minimap: Off";
}

function updateTrayMenu() {
  if (!tray) return;

  const gsiLabel = gsiConnected
    ? `GSI: Connected${gsiHeroLabel ? ` · ${gsiHeroLabel}` : ""} (${gsiPacketCount})`
    : "GSI: Waiting for Dota 2";

  const minimapLabel = formatMinimapMenuLabel();
  const isReading = Boolean(minimapReader && minimapReader.enabled);
  const readerState = minimapReader ? minimapReader.getState() : null;
  const rosterHeroes = Array.isArray(readerState?.rosterHeroes) ? readerState.rosterHeroes : [];
  const rosterLabel =
    rosterHeroes.length === 5
      ? `Enemies: ${rosterHeroes.join(", ")}`
      : rosterHeroes.length > 0
      ? `Enemies: ${rosterHeroes.length}/5 (${rosterHeroes.join(", ")})`
      : readerState?.rosterError
      ? `Enemies: ${String(readerState.rosterError).slice(0, 48)}`
      : "Enemies: Waiting for match";

  const menu = Menu.buildFromTemplate([
    { label: `Personal Dota Coach v${APP_VERSION}`, enabled: false },
    { label: gsiLabel, enabled: false },
    { label: minimapLabel, enabled: false },
    { label: rosterLabel, enabled: false },
    { type: "separator" },
    {
      label: isOverlayVisible ? "Hide Overlay (F9)" : "Show Overlay (F9)",
      click: () => toggleOverlayVisibility(),
    },
    {
      label: "Test callout (Ctrl+Shift+T)",
      click: () => sendTestCallout(),
    },
    {
      label: isReading ? "Stop Minimap Reading (Ctrl+Shift+M)" : "Start Minimap Reading (Ctrl+Shift+M)",
      click: () => toggleMinimapReading(),
    },
    {
      label: "Voice Callouts",
      type: "checkbox",
      checked: coachPrefs.voiceEnabled,
      click: (item) => {
        coachPrefs.voiceEnabled = item.checked;
        broadcastPrefs();
        updateTrayMenu();
      },
    },
    {
      label: "Minimap Corner",
      submenu: [
        {
          label: "Bottom-Left (Default)",
          type: "radio",
          checked: coachPrefs.minimapCorner === "bottom-left",
          click: () => {
            coachPrefs.minimapCorner = "bottom-left";
            if (minimapReader) minimapReader.setCorner("bottom-left");
            updateTrayMenu();
          },
        },
        {
          label: "Bottom-Right",
          type: "radio",
          checked: coachPrefs.minimapCorner === "bottom-right",
          click: () => {
            coachPrefs.minimapCorner = "bottom-right";
            if (minimapReader) minimapReader.setCorner("bottom-right");
            updateTrayMenu();
          },
        },
      ],
    },
    {
      label: "Coach Language",
      submenu: [
        { id: "en-US", label: "English (US)" },
        { id: "fil-PH", label: "Tagalog / Filipino" },
        { id: "es-ES", label: "Español" },
        { id: "ru-RU", label: "Русский" },
        { id: "zh-CN", label: "中文" },
      ].map((lang) => ({
        label: lang.label,
        type: "radio",
        checked: coachPrefs.voiceLanguage === lang.id,
        click: () => {
          coachPrefs.voiceLanguage = lang.id;
          broadcastPrefs();
          updateTrayMenu();
        },
      })),
    },
    { type: "separator" },
    {
      label: "Re-install Dota 2 GSI Config",
      click: () => {
        try {
          installGsiConfig(`http://127.0.0.1:${PORT}/api/gsi`);
        } catch (err) {
          console.warn("Re-install GSI failed:", err.message);
        }
        updateTrayMenu();
      },
    },
    {
      label: "Enemy Roster (Manual Fallback)...",
      click: () => openDashboardWindow("roster"),
    },
    {
      label: "Open Debug Screenshots Folder",
      click: () => {
        const debugDir = path.join(PROJECT_ROOT, "debug");
        try {
          fs.mkdirSync(debugDir, { recursive: true });
          void shell.openPath(debugDir);
        } catch (err) {
          console.warn("Could not open debug folder:", err.message);
        }
      },
    },
    {
      label: "Open Settings...",
      click: () => openDashboardWindow("settings"),
    },
    {
      label: "Open Dashboard & History",
      click: () => openDashboardWindow(false),
    },
    { type: "separator" },
    {
      label: "Quit Personal Dota Coach",
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);

  tray.setToolTip(`Personal Dota Coach v${APP_VERSION} — ${minimapLabel}`);
  tray.setContextMenu(menu);
}

function enforceOverlayOnTop(forceShow = false) {
  if (!overlayWindow || overlayWindow.isDestroyed()) {
    createOverlayWindow();
  }
  if (!overlayWindow || overlayWindow.isDestroyed()) return;

  overlayWindow.setAlwaysOnTop(true, "screen-saver");
  overlayWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  overlayWindow.setIgnoreMouseEvents(true, { forward: true });

  if (forceShow) {
    userHidOverlay = false;
    isOverlayVisible = true;
  }

  if (isOverlayVisible && !userHidOverlay) {
    overlayWindow.showInactive();
    if (typeof overlayWindow.moveTop === "function") {
      overlayWindow.moveTop();
    }
  }
  updateTrayMenu();
}

function sendTestCallout() {
  enforceOverlayOnTop(true);
  const payload = {
    headline: "TEST CALLOUT. OVERLAY IS WORKING ABOVE DOTA 2.",
    tone: "warning",
    durationMs: 5000,
    speak: coachPrefs.voiceEnabled,
  };
  const deliver = () => {
    if (overlayWindow && !overlayWindow.isDestroyed()) {
      overlayWindow.webContents.send("coach:test-callout", payload);
    }
  };
  if (overlayWindow && overlayWindow.webContents.isLoading()) {
    overlayWindow.webContents.once("did-finish-load", deliver);
  } else {
    deliver();
  }
}

function toggleOverlayVisibility() {
  isOverlayVisible = !isOverlayVisible;
  userHidOverlay = !isOverlayVisible;
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    if (isOverlayVisible) {
      overlayWindow.setAlwaysOnTop(true, "screen-saver");
      overlayWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
      overlayWindow.setIgnoreMouseEvents(true, { forward: true });
      overlayWindow.showInactive();
      if (typeof overlayWindow.moveTop === "function") {
        overlayWindow.moveTop();
      }
    } else {
      overlayWindow.hide();
    }
  }
  // F9 strictly toggles ONLY the overlay banner — never touches dashboard/settings windows
  updateTrayMenu();
  return isOverlayVisible;
}

function toggleMinimapReading() {
  if (!minimapReader) return false;
  const enabled = minimapReader.toggle();
  updateTrayMenu();
  return enabled;
}

function createOverlayWindow() {
  const { bounds } = screen.getPrimaryDisplay();
  const overlayWidth = Math.min(760, bounds.width);
  const overlayHeight = 150;
  const x = Math.round(bounds.x + (bounds.width - overlayWidth) / 2);
  const y = Math.round(bounds.y + 28);

  overlayWindow = new BrowserWindow({
    width: overlayWidth,
    height: overlayHeight,
    x,
    y,
    show: true,
    transparent: true,
    backgroundColor: "#00000000",
    frame: false,
    alwaysOnTop: true,
    resizable: false,
    movable: false,
    skipTaskbar: true,
    focusable: false,
    hasShadow: false,
    fullscreenable: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  // Float above Borderless Windowed Dota 2, strictly top-center banner, fully click-through
  overlayWindow.setAlwaysOnTop(true, "screen-saver");
  overlayWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  overlayWindow.setIgnoreMouseEvents(true, { forward: true });
  overlayWindow.loadURL(`${DEV_URL}?mode=overlay`);

  overlayWindow.webContents.once("did-finish-load", () => {
    if (isOverlayVisible && !userHidOverlay) {
      enforceOverlayOnTop(false);
    }
    // Show concise startup banner once without stealing focus
    overlayWindow.webContents.send("coach:test-callout", {
      headline: `PERSONAL DOTA COACH V${APP_VERSION} READY. F9 HIDE, CTRL+SHIFT+T TEST.`,
      tone: "warning",
      durationMs: 4500,
      speak: false,
    });
  });

  overlayWindow.on("closed", () => {
    overlayWindow = null;
  });
}

function openDashboardWindow(openMode = false) {
  const query = openMode === "roster" ? "?open=roster" : openMode === true || openMode === "settings" ? "?open=settings" : "";
  const targetUrl = `${DEV_URL}${query}`;
  if (dashboardWindow && !dashboardWindow.isDestroyed()) {
    if (query) {
      dashboardWindow.loadURL(targetUrl);
    }
    dashboardWindow.show();
    dashboardWindow.focus();
    return;
  }

  dashboardWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 640,
    title: `Personal Dota Coach v${APP_VERSION} — Settings & History`,
    backgroundColor: "#0B0D11",
    frame: true,
    focusable: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  dashboardWindow.setIgnoreMouseEvents(false);
  dashboardWindow.loadURL(targetUrl);
  dashboardWindow.on("closed", () => {
    dashboardWindow = null;
  });
}

function createTray() {
  tray = new Tray(createTrayIconImage());
  tray.on("click", () => {
    tray.popUpContextMenu();
  });
  updateTrayMenu();
}

function startGsiStatusPolling() {
  const ACTIVE_MATCH_STATES = new Set([
    "DOTA_GAMERULES_STATE_HERO_SELECTION",
    "DOTA_GAMERULES_STATE_STRATEGY_TIME",
    "DOTA_GAMERULES_STATE_TEAM_SHOWCASE",
    "DOTA_GAMERULES_STATE_PRE_GAME",
    "DOTA_GAMERULES_STATE_GAME_IN_PROGRESS",
  ]);

  const poll = async () => {
    const wasConnected = gsiConnected;
    const status = await getJson(`${DEV_URL}/api/gsi/status`);
    if (status) {
      gsiConnected = Boolean(status.connected);
      gsiPacketCount = Number(status.packetCount) || 0;
    }
    if (gsiConnected) {
      const dbg = await getJson(`${DEV_URL}/api/gsi/debug`);
      const payload = dbg?.lastPayload;
      if (payload && typeof payload === "object") {
        const heroRaw = payload.hero?.name;
        if (typeof heroRaw === "string") {
          gsiHeroLabel = heroRaw
            .replace(/^npc_dota_hero_/, "")
            .split("_")
            .filter(Boolean)
            .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
            .join(" ");
        }
        const mapName = String(payload.map?.name || "").toLowerCase();
        const customName = String(payload.map?.customgamename || "").toLowerCase();
        const gameState = String(payload.map?.game_state || "");
        const matchId = String(payload.map?.matchid || "");
        const isDemo = mapName.includes("hero_demo") || customName.includes("hero_demo");
        const team = String(payload.player?.team_name || "").toLowerCase();

        // Re-apply always-on-top automatically when Dota connects or a match starts/transitions in
        const matchJustStarted =
          (!wasConnected && gsiConnected) ||
          (matchId && matchId !== lastMatchId) ||
          (gameState !== lastGameState && ACTIVE_MATCH_STATES.has(gameState));

        lastGameState = gameState;
        if (matchId) lastMatchId = matchId;

        if (matchJustStarted) {
          enforceOverlayOnTop(true);
        }

        if (minimapReader) {
          minimapReader.setMatchContext({
            matchKey: matchId || (mapName ? `${mapName}:${team}` : ""),
            gameState,
            playerSide: team === "dire" ? "Dire" : team === "radiant" ? "Radiant" : undefined,
            isDemoMode: isDemo,
          });
        }
      }
    } else {
      gsiHeroLabel = "";
      lastGameState = "";
    }
    updateTrayMenu();
  };

  void poll();
  gsiPollTimer = setInterval(poll, 3000);
}

app.whenReady().then(async () => {
  // 1. Automatically install official Valve Dota 2 GSI config file
  try {
    const result = installGsiConfig(`http://127.0.0.1:${PORT}/api/gsi`);
    console.log("GSI config auto-install:", result);
  } catch (err) {
    console.warn("GSI config auto-install skipped:", err.message);
  }

  // 2. Start embedded local server if not already running
  const alreadyRunning = await checkServerReady(DEV_URL);
  if (!alreadyRunning) {
    startEmbeddedServer();
    await waitForServer(DEV_URL);
  }

  // 3. Initialize main-process minimap reader (desktopCapturer, no Allow popup)
  minimapReader = new MinimapReader({
    scanUrl: `${DEV_URL}/api/minimap/scan`,
    intervalMs: 2000,
    corner: coachPrefs.minimapCorner,
    onStatusChange: () => {
      updateTrayMenu();
      broadcastMinimapStatus();
    },
  });

  // 4. Launch ONLY the transparent click-through overlay + tray icon (NO browser/dashboard window on launch)
  createOverlayWindow();
  createTray();
  startGsiStatusPolling();

  // Start minimap reading automatically so enemy positions work immediately without clicking
  minimapReader.start();

  // Global hotkeys
  globalShortcut.register("F9", () => {
    toggleOverlayVisibility();
  });

  globalShortcut.register("CommandOrControl+Shift+M", () => {
    toggleMinimapReading();
  });

  globalShortcut.register("CommandOrControl+Shift+T", () => {
    sendTestCallout();
  });

  ipcMain.handle("overlay:set-click-through", (_event, ignore) => {
    if (overlayWindow && !overlayWindow.isDestroyed()) {
      overlayWindow.setIgnoreMouseEvents(Boolean(ignore), { forward: true });
    }
    return Boolean(ignore);
  });

  ipcMain.handle("overlay:toggle-visible", () => toggleOverlayVisibility());
  ipcMain.handle("minimap:toggle", () => toggleMinimapReading());
  ipcMain.handle("minimap:get-status", () => (minimapReader ? minimapReader.getState() : { enabled: false, status: "off", error: null }));
  ipcMain.handle("coach:get-prefs", () => ({ ...coachPrefs }));
  ipcMain.handle("gsi:install-config", (_event, endpointUrl) => {
    return installGsiConfig(endpointUrl || `http://127.0.0.1:${PORT}/api/gsi`);
  });
  ipcMain.handle("gsi:get-paths", () => detectDotaGsiPaths());
  ipcMain.handle("dashboard:open", () => {
    openDashboardWindow(false);
    return true;
  });
  ipcMain.handle("coach:test-callout", () => {
    sendTestCallout();
    return true;
  });

  // Re-center and re-pin overlay if monitor resolution/scaling changes
  screen.on("display-metrics-changed", () => {
    if (overlayWindow && !overlayWindow.isDestroyed()) {
      const { bounds } = screen.getPrimaryDisplay();
      const overlayWidth = Math.min(760, bounds.width);
      const x = Math.round(bounds.x + (bounds.width - overlayWidth) / 2);
      const y = Math.round(bounds.y + 28);
      overlayWindow.setBounds({ x, y, width: overlayWidth, height: 150 });
      if (isOverlayVisible && !userHidOverlay) {
        enforceOverlayOnTop(false);
      }
    }
  });
});

app.on("before-quit", () => {
  isQuitting = true;
  if (gsiPollTimer) clearInterval(gsiPollTimer);
  if (minimapReader) minimapReader.stop();
  stopEmbeddedServer();
});

app.on("will-quit", () => {
  globalShortcut.unregisterAll();
  stopEmbeddedServer();
});

// Keep running in tray even if the optional Settings/History window is closed
app.on("window-all-closed", () => {
  if (isQuitting) {
    stopEmbeddedServer();
    app.quit();
  }
});
