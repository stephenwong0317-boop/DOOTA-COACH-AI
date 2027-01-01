const { desktopCapturer, screen } = require("electron");
const http = require("http");

const SCAN_SIZE = 160;
const TOPBAR_RAW_W = 320;
const TOPBAR_RAW_H = 56;
const DEFAULT_INTERVAL_MS = 2000;
const ROSTER_RETRY_MS = 6000;
const MINIMAP_VISION_INTERVAL_MS = 6000;

const ROSTER_CAPTURE_STATES = new Set([
  "DOTA_GAMERULES_STATE_STRATEGY_TIME",
  "DOTA_GAMERULES_STATE_TEAM_SHOWCASE",
  "DOTA_GAMERULES_STATE_PRE_GAME",
  "DOTA_GAMERULES_STATE_GAME_IN_PROGRESS",
]);

function computeMinimapCropRect(frameWidth, frameHeight, corner = "bottom-left") {
  // Standard Dota 2 16:9 minimap square sits at ~0.228 of viewport height (246px on 1080p)
  const size = Math.max(96, Math.round(Math.min(frameHeight * 0.228, frameWidth * 0.22)));
  const x = corner === "bottom-right" ? Math.max(0, frameWidth - size) : 0;
  const y = Math.max(0, frameHeight - size);
  return { x, y, width: size, height: size };
}

/**
 * Crops the enemy team's 5 hero portraits from the Dota 2 top bar (16:9 layout).
 * Radiant sits left of the center clock; Dire sits right of the center clock.
 */
function computeTopBarCropRect(frameWidth, frameHeight, enemySide = "Dire") {
  const barX = Math.round(frameWidth * 0.25);
  const barW = Math.round(frameWidth * 0.5);
  const barH = Math.max(24, Math.round(frameHeight * 0.068));

  const isDireEnemy = enemySide === "Dire";
  const x = Math.max(0, Math.round(barX + barW * (isDireEnemy ? 0.56 : 0.0)));
  const width = Math.max(100, Math.round(barW * 0.44));
  const clampedW = Math.min(width, Math.max(1, frameWidth - x));

  return { x, y: 0, width: clampedW, height: Math.min(barH, frameHeight) };
}

function postJson(urlStr, payload, timeoutMs = 12000) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(urlStr);
    const body = JSON.stringify(payload);

    const req = http.request(
      {
        hostname: parsed.hostname,
        port: parsed.port || 80,
        path: parsed.pathname + parsed.search,
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(body),
        },
        timeout: timeoutMs,
      },
      (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          if (res.statusCode >= 200 && res.statusCode < 300) {
            try {
              resolve(JSON.parse(text));
            } catch {
              resolve({ ok: true });
            }
          } else {
            reject(new Error(`API HTTP ${res.statusCode}: ${text.slice(0, 140)}`));
          }
        });
      }
    );

    req.on("timeout", () => {
      req.destroy(new Error("Capture API request timed out"));
    });
    req.on("error", reject);
    req.write(body);
    req.end();
  });
}

class MinimapReader {
  constructor(options = {}) {
    this.scanUrl = options.scanUrl || "http://127.0.0.1:3000/api/minimap/scan";
    this.baseUrl = options.baseUrl || this._deriveBaseUrl(this.scanUrl);
    this.intervalMs = options.intervalMs || DEFAULT_INTERVAL_MS;
    this.corner = options.corner || "bottom-left";
    this.playerSide = options.playerSide || "Radiant";
    this.isDemoMode = false;
    this.gameState = "";
    this.matchKey = "";
    this.onStatusChange = typeof options.onStatusChange === "function" ? options.onStatusChange : () => {};

    this.enabled = false;
    this.timer = null;
    this.inFlight = false;
    this.status = "off"; // "off" | "reading" | "error"
    this.lastError = null;
    this.lastScanAt = null;
    this.lastResult = null;

    this.rosterHeroes = [];
    this.rosterComplete = false;
    this.rosterError = null;
    this.lastRosterAttemptAt = 0;
    this.lastMinimapVisionAt = 0;
  }

  _deriveBaseUrl(scanUrl) {
    try {
      const parsed = new URL(scanUrl);
      return `${parsed.protocol}//${parsed.host}`;
    } catch {
      return "http://127.0.0.1:3000";
    }
  }

  getState() {
    return {
      enabled: this.enabled,
      status: this.status,
      error: this.lastError,
      corner: this.corner,
      lastScanAt: this.lastScanAt,
      lastResult: this.lastResult,
      rosterHeroes: this.rosterHeroes,
      rosterComplete: this.rosterComplete,
      rosterError: this.rosterError,
    };
  }

  setCorner(corner) {
    this.corner = corner === "bottom-right" ? "bottom-right" : "bottom-left";
    this._emitStatus();
  }

  setPlayerSide(side) {
    this.playerSide = side === "Dire" ? "Dire" : "Radiant";
  }

  setDemoMode(isDemo) {
    this.isDemoMode = Boolean(isDemo);
  }

  setMatchContext({ matchKey, gameState, playerSide, isDemoMode }) {
    if (playerSide === "Dire" || playerSide === "Radiant") {
      this.playerSide = playerSide;
    }
    if (typeof isDemoMode === "boolean") {
      this.isDemoMode = isDemoMode;
    }
    if (typeof gameState === "string") {
      this.gameState = gameState;
    }
    const nextKey = typeof matchKey === "string" ? matchKey : "";
    if (nextKey && nextKey !== this.matchKey) {
      this.matchKey = nextKey;
      this.rosterHeroes = [];
      this.rosterComplete = false;
      this.rosterError = null;
      this.lastRosterAttemptAt = 0;
      this.lastMinimapVisionAt = 0;
      void postJson(`${this.baseUrl}/api/roster/reset`, {
        matchKey: nextKey,
        playerSide: this.playerSide,
      }, 4000).catch(() => {});
      this._emitStatus();
    }
  }

  _emitStatus() {
    this.onStatusChange(this.getState());
  }

  async _reportStatusToServer(status, error = null) {
    try {
      await postJson(this.scanUrl, { status, error }, 4000);
    } catch {
      // Ignore if local server is shutting down
    }
  }

  start() {
    if (this.enabled) return;
    this.enabled = true;
    this.status = "reading";
    this.lastError = null;
    this._emitStatus();

    // Run immediately, then repeat on interval
    void this.scanOnce();
    this.timer = setInterval(() => {
      void this.scanOnce();
    }, this.intervalMs);
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.enabled = false;
    this.status = "off";
    this.lastError = null;
    this._emitStatus();
    void this._reportStatusToServer("off", null);
  }

  toggle() {
    if (this.enabled) {
      this.stop();
    } else {
      this.start();
    }
    return this.enabled;
  }

  async _maybeIdentifyRoster(fullImage, size, enemySide) {
    if (this.isDemoMode || this.rosterComplete) return;
    if (!ROSTER_CAPTURE_STATES.has(this.gameState)) return;

    const now = Date.now();
    if (now - this.lastRosterAttemptAt < ROSTER_RETRY_MS) return;
    this.lastRosterAttemptAt = now;

    const topCrop = computeTopBarCropRect(size.width, size.height, enemySide);
    const topImg = fullImage.crop(topCrop);
    const topRawImg = topImg.resize({ width: TOPBAR_RAW_W, height: TOPBAR_RAW_H });
    const topRawBitmap = topRawImg.toBitmap();
    const topPngBuf = topImg.resize({ width: 520, height: 84 }).toPNG();

    try {
      const roster = await postJson(
        `${this.baseUrl}/api/vision/identify-roster`,
        {
          matchKey: this.matchKey,
          playerSide: this.playerSide,
          isDemoMode: this.isDemoMode,
          pngBase64: topPngBuf.toString("base64"),
          rawWidth: TOPBAR_RAW_W,
          rawHeight: TOPBAR_RAW_H,
          rawFormat: "bgra",
          rawBase64: topRawBitmap.toString("base64"),
        },
        15000
      );

      if (roster && Array.isArray(roster.heroes)) {
        this.rosterHeroes = roster.heroes;
        this.rosterComplete = Boolean(roster.complete);
        this.rosterError = roster.lastError || null;
      }
    } catch (err) {
      this.rosterError = err && err.message ? err.message : String(err);
    }
  }

  async scanOnce() {
    if (!this.enabled || this.inFlight) return null;
    this.inFlight = true;

    try {
      const display = screen.getPrimaryDisplay();
      const targetWidth = Math.max(640, Math.min(2560, Math.round(display.size.width || 1920)));
      const targetHeight = Math.max(480, Math.min(1440, Math.round(display.size.height || 1080)));

      // Main-process desktopCapturer requires no browser Allow popup
      const sources = await desktopCapturer.getSources({
        types: ["window", "screen"],
        thumbnailSize: { width: targetWidth, height: targetHeight },
      });

      const dotaSource = sources.find((s) => /dota\s*2/i.test(s.name));
      const screenSource =
        sources.find((s) => s.id.startsWith("screen:") && /entire|screen\s*1|display/i.test(s.name)) ||
        sources.find((s) => s.id.startsWith("screen:"));
      const selected = dotaSource || screenSource;

      if (!selected) {
        throw new Error("No Dota 2 window or screen source available for capture.");
      }

      const fullImage = selected.thumbnail;
      const size = fullImage.getSize();
      if (!size || size.width < 160 || size.height < 160) {
        throw new Error(`Captured empty frame from "${selected.name}".`);
      }

      const enemySide = this.playerSide === "Radiant" ? "Dire" : "Radiant";

      // 1. Auto-identify enemy top bar until all 5 portraits are confirmed
      await this._maybeIdentifyRoster(fullImage, size, enemySide);

      // 2. Capture minimap square + enemy top-bar raw bitmap (for zero-API dead check)
      const cropRect = computeMinimapCropRect(size.width, size.height, this.corner);
      const minimapCropped = fullImage.crop(cropRect);
      const minimapResized = minimapCropped.resize({ width: SCAN_SIZE, height: SCAN_SIZE });
      const bitmap = minimapResized.toBitmap();

      if (!bitmap || bitmap.length < SCAN_SIZE * SCAN_SIZE * 4) {
        throw new Error("Minimap crop returned empty pixel data.");
      }

      const topCrop = computeTopBarCropRect(size.width, size.height, enemySide);
      const topRaw = fullImage.crop(topCrop).resize({ width: TOPBAR_RAW_W, height: TOPBAR_RAW_H }).toBitmap();

      const now = Date.now();
      const shouldRunVision =
        !this.isDemoMode &&
        this.rosterHeroes.length > 0 &&
        now - this.lastMinimapVisionAt >= MINIMAP_VISION_INTERVAL_MS;

      if (shouldRunVision) {
        this.lastMinimapVisionAt = now;
      }

      const payload = {
        width: SCAN_SIZE,
        height: SCAN_SIZE,
        format: "bgra",
        dataBase64: bitmap.toString("base64"),
        playerSide: this.playerSide,
        isDemoMode: this.isDemoMode,
        runVision: shouldRunVision,
        topBarRawWidth: TOPBAR_RAW_W,
        topBarRawHeight: TOPBAR_RAW_H,
        topBarRawFormat: "bgra",
        topBarRawBase64: topRaw.toString("base64"),
      };

      if (shouldRunVision) {
        payload.pngBase64 = minimapCropped.resize({ width: 320, height: 320 }).toPNG().toString("base64");
      }

      const response = await postJson(`${this.baseUrl}/api/vision/identify-minimap`, payload, shouldRunVision ? 15000 : 5000);
      const result = response && response.minimap ? response.minimap : response;
      const roster = response && response.roster ? response.roster : null;

      if (roster && Array.isArray(roster.heroes)) {
        this.rosterHeroes = roster.heroes;
        this.rosterComplete = Boolean(roster.complete);
        this.rosterError = roster.lastError || null;
      }

      this.lastScanAt = Date.now();
      this.lastResult = result;

      if (result && result.status === "error") {
        this.status = "error";
        this.lastError = result.error || "Minimap scan reported an error.";
      } else {
        this.status = "reading";
        this.lastError = null;
      }
      this._emitStatus();
      return result;
    } catch (err) {
      const message = err && err.message ? err.message : String(err);
      this.status = "error";
      this.lastError = message;
      this._emitStatus();
      void this._reportStatusToServer("error", message);
      return null;
    } finally {
      this.inFlight = false;
    }
  }
}

module.exports = { MinimapReader, computeMinimapCropRect, computeTopBarCropRect };
