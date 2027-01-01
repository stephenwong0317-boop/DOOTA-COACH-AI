const { desktopCapturer, screen } = require("electron");
const http = require("http");

const SCAN_SIZE = 160;
const DEFAULT_INTERVAL_MS = 2000;

function computeMinimapCropRect(frameWidth, frameHeight, corner = "bottom-left") {
  // Standard Dota 2 16:9 minimap square sits at ~0.228 of viewport height (246px on 1080p)
  const size = Math.max(96, Math.round(Math.min(frameHeight * 0.228, frameWidth * 0.22)));
  const x = corner === "bottom-right" ? Math.max(0, frameWidth - size) : 0;
  const y = Math.max(0, frameHeight - size);
  return { x, y, width: size, height: size };
}

function postJson(urlStr, payload) {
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
        timeout: 4000,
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
            reject(new Error(`Scan API HTTP ${res.statusCode}: ${text.slice(0, 140)}`));
          }
        });
      }
    );

    req.on("timeout", () => {
      req.destroy(new Error("Minimap scan request timed out"));
    });
    req.on("error", reject);
    req.write(body);
    req.end();
  });
}

class MinimapReader {
  constructor(options = {}) {
    this.scanUrl = options.scanUrl || "http://127.0.0.1:3000/api/minimap/scan";
    this.intervalMs = options.intervalMs || DEFAULT_INTERVAL_MS;
    this.corner = options.corner || "bottom-left";
    this.playerSide = options.playerSide || "Radiant";
    this.isDemoMode = false;
    this.onStatusChange = typeof options.onStatusChange === "function" ? options.onStatusChange : () => {};

    this.enabled = false;
    this.timer = null;
    this.inFlight = false;
    this.status = "off"; // "off" | "reading" | "error"
    this.lastError = null;
    this.lastScanAt = null;
    this.lastResult = null;
  }

  getState() {
    return {
      enabled: this.enabled,
      status: this.status,
      error: this.lastError,
      corner: this.corner,
      lastScanAt: this.lastScanAt,
      lastResult: this.lastResult,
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

  _emitStatus() {
    this.onStatusChange(this.getState());
  }

  async _reportStatusToServer(status, error = null) {
    try {
      await postJson(this.scanUrl, { status, error });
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

      const cropRect = computeMinimapCropRect(size.width, size.height, this.corner);
      const cropped = fullImage.crop(cropRect).resize({ width: SCAN_SIZE, height: SCAN_SIZE });
      const bitmap = cropped.toBitmap();

      if (!bitmap || bitmap.length < SCAN_SIZE * SCAN_SIZE * 4) {
        throw new Error("Minimap crop returned empty pixel data.");
      }

      const result = await postJson(this.scanUrl, {
        width: SCAN_SIZE,
        height: SCAN_SIZE,
        format: "bgra",
        dataBase64: bitmap.toString("base64"),
        playerSide: this.playerSide,
        isDemoMode: this.isDemoMode,
      });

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

module.exports = { MinimapReader, computeMinimapCropRect };
