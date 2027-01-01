import express from "express";
import type { Request, Response } from "express";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import dotenv from "dotenv";
import { GoogleGenAI } from "@google/genai";
import {
  analyzeMinimapBitmap,
  classifyMinimapZone,
  createEmptyMinimapState,
  type DetectedMapPoint,
  type MinimapScanResult,
} from "./src/utils/minimapAnalyzer.ts";
import {
  ALL_DOTA_HEROES,
  matchAgainstRoster,
  normalizeDotaHeroName,
} from "./src/utils/heroRoster.ts";
import {
  bgraToRgba,
  saveAnnotatedMinimapPng,
  saveAnnotatedTopBarPng,
  type MinimapAnnotationMarker,
} from "./src/utils/pngDebug.ts";
import {
  createEmptyRosterState,
  detectTopBarDeadSlots,
  evaluateGankWarnings,
  syncRosterTrackedHeroes,
  updateTrackedHeroes,
  type EnemyRosterState,
  type GankWarningEvent,
  type MinimapHeroObservation,
} from "./src/utils/enemyTracker.ts";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === "production";

const app = express();
app.use(express.json({ limit: "1mb" }));

interface GsiStateSnapshot {
  connected: boolean;
  lastPacketAt: number | null;
  packetCount: number;
  lastPayload: Record<string, unknown> | null;
  lastAuthTokenValid: boolean;
  lastRejectedReason: string | null;
}

const gsiState: GsiStateSnapshot = {
  connected: false,
  lastPacketAt: null,
  packetCount: 0,
  lastPayload: null,
  lastAuthTokenValid: true,
  lastRejectedReason: null,
};

let minimapState: MinimapScanResult = createEmptyMinimapState("off", null);
let rosterState: EnemyRosterState = createEmptyRosterState("Radiant", "");
let latestGankWarnings: GankWarningEvent[] = [];
const DEBUG_DIR = path.resolve(__dirname, "debug");

function getRosterPayload() {
  return {
    ...rosterState,
    gankWarnings: latestGankWarnings,
    debugImages: {
      topbar: fs.existsSync(path.join(DEBUG_DIR, "latest_topbar_annotated.png")),
      minimap: fs.existsSync(path.join(DEBUG_DIR, "latest_minimap_annotated.png")),
    },
  };
}

const sseClients = new Set<Response>();

function broadcastSse(event: string, data: unknown): void {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const client of sseClients) {
    try {
      client.write(payload);
    } catch {
      sseClients.delete(client);
    }
  }
}

function buildGsiConfigText(endpointUrl: string): string {
  return `"Personal Dota Coach Integration"
{
  "uri"           "${endpointUrl}"
  "timeout"       "5.0"
  "buffer"        "0.1"
  "throttle"      "0.5"
  "heartbeat"     "15.0"
  "data"
  {
    "buildings"     "1"
    "provider"      "1"
    "map"           "1"
    "player"        "1"
    "hero"          "1"
    "abilities"     "1"
    "items"         "1"
    "events"        "1"
    "draft"         "1"
    "wearables"     "0"
  }
  "auth"
  {
    "token"         "personal_dota_coach_local"
  }
}
`;
}

// Create shared Gemini client on the server (API key read strictly from process.env)
function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } },
  });
}

function safeString(value: unknown, maxLen = 200): string {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maxLen);
}

function safeNumber(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

// Official Valve Dota 2 Game State Integration receiver
app.post(
  "/api/gsi",
  express.json({ limit: "1mb", type: ["application/json", "text/plain", "*/*"] }),
  (req: Request, res: Response) => {
    const body = req.body;
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      gsiState.lastRejectedReason = "Invalid JSON body received on /api/gsi";
      res.status(400).json({ error: "Invalid GSI JSON payload" });
      return;
    }

    const record = body as Record<string, unknown>;
    const auth = record.auth as Record<string, unknown> | undefined;
    const hasToken = !auth || auth.token === "personal_dota_coach_local" || auth.token === undefined;

    if (!hasToken) {
      gsiState.lastAuthTokenValid = false;
      gsiState.lastRejectedReason = "Auth token mismatch in gamestate_integration_personal_coach.cfg";
      res.status(401).json({ error: "GSI auth token mismatch" });
      return;
    }

    gsiState.connected = true;
    gsiState.lastAuthTokenValid = true;
    gsiState.lastRejectedReason = null;
    gsiState.lastPacketAt = Date.now();
    gsiState.packetCount += 1;
    gsiState.lastPayload = record;

    broadcastSse("gsi", {
      timestamp: gsiState.lastPacketAt,
      packetCount: gsiState.packetCount,
      payload: record,
    });

    res.status(200).json({ ok: true, packetCount: gsiState.packetCount });
  }
);

app.get("/api/gsi/status", (_req: Request, res: Response) => {
  const stale = gsiState.lastPacketAt !== null && Date.now() - gsiState.lastPacketAt > 25000;
  res.json({
    connected: gsiState.connected && !stale,
    lastPacketAt: gsiState.lastPacketAt,
    packetCount: gsiState.packetCount,
    lastAuthTokenValid: gsiState.lastAuthTokenValid,
    hasPayload: gsiState.lastPayload !== null,
    lastRejectedReason: gsiState.lastRejectedReason,
  });
});

app.get("/api/gsi/debug", (_req: Request, res: Response) => {
  res.json({
    connected: gsiState.connected,
    packetCount: gsiState.packetCount,
    lastPacketAt: gsiState.lastPacketAt,
    lastAuthTokenValid: gsiState.lastAuthTokenValid,
    lastRejectedReason: gsiState.lastRejectedReason,
    lastPayload: gsiState.lastPayload,
  });
});

app.get("/api/gsi/stream", (req: Request, res: Response) => {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders?.();

  sseClients.add(res);

  // Send immediate connection snapshot
  res.write(
    `event: status\ndata: ${JSON.stringify({
      connected: gsiState.connected,
      lastPacketAt: gsiState.lastPacketAt,
      packetCount: gsiState.packetCount,
      payload: gsiState.lastPayload,
      minimap: minimapState,
      roster: getRosterPayload(),
    })}\n\n`
  );

  const keepAlive = setInterval(() => {
    try {
      res.write(": ping\n\n");
    } catch {
      clearInterval(keepAlive);
      sseClients.delete(res);
    }
  }, 15000);

  req.on("close", () => {
    clearInterval(keepAlive);
    sseClients.delete(res);
  });
});

app.get("/api/gsi/config", (req: Request, res: Response) => {
  const host = req.get("x-forwarded-host") || req.get("host") || `127.0.0.1:${PORT}`;
  const isLocal = req.query.local !== "0";
  const endpointUrl = isLocal
    ? "http://127.0.0.1:3000/api/gsi"
    : `${req.protocol}://${host}/api/gsi`;
  const configText = buildGsiConfigText(endpointUrl);

  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.setHeader(
    "Content-Disposition",
    'attachment; filename="gamestate_integration_personal_coach.cfg"'
  );
  res.send(configText);
});

// Minimap screenshot analysis endpoint (receives cropped BGRA/RGBA bitmap from Electron desktopCapturer)
app.post(
  "/api/minimap/scan",
  express.json({ limit: "2mb" }),
  (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown> | null;
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      res.status(400).json({ error: "Invalid minimap scan payload" });
      return;
    }

    // Status-only update from main-process minimap reader (off / error / reading heartbeat)
    if (typeof body.status === "string" && typeof body.dataBase64 !== "string") {
      const nextStatus =
        body.status === "reading" ? "reading" : body.status === "error" ? "error" : "off";
      const errText =
        typeof body.error === "string" && body.error.trim().length > 0
          ? body.error.trim().slice(0, 300)
          : null;
      minimapState = createEmptyMinimapState(nextStatus, errText);
      broadcastSse("minimap", minimapState);
      res.status(200).json(minimapState);
      return;
    }

    const width = Number(body.width);
    const height = Number(body.height);
    const format = body.format === "rgba" ? "rgba" : "bgra";
    const dataBase64 = typeof body.dataBase64 === "string" ? body.dataBase64 : "";

    if (!dataBase64 || !Number.isFinite(width) || !Number.isFinite(height)) {
      res.status(400).json({ error: "Missing width, height, or dataBase64 bitmap" });
      return;
    }

    const playerSide = body.playerSide === "Dire" ? "Dire" : "Radiant";
    const isDemoMode = Boolean(body.isDemoMode);
    const knownDeadFromRoster = rosterState.tracked.filter((t) => t.dead).length;
    const knownDeadEnemies =
      typeof body.knownDeadEnemies === "number" && Number.isFinite(body.knownDeadEnemies)
        ? body.knownDeadEnemies
        : knownDeadFromRoster;

    const result = analyzeMinimapBitmap({
      width,
      height,
      format,
      dataBase64,
      playerSide,
      isDemoMode,
      knownDeadEnemies,
    });

    if (!isDemoMode && result.status === "reading" && rosterState.heroes.length > 0) {
      rosterState = updateTrackedHeroes(rosterState, [], null, Date.now());
      latestGankWarnings = evaluateGankWarnings(rosterState, result.playerPos, result.playerZone, playerSide);
      result.gankWarnings = latestGankWarnings;
      broadcastSse("roster", getRosterPayload());
    }

    minimapState = result;
    broadcastSse("minimap", minimapState);
    res.status(result.status === "error" ? 422 : 200).json(minimapState);
  }
);

app.get("/api/minimap/status", (_req: Request, res: Response) => {
  res.json(minimapState);
});

// ---- Enemy Roster, Vision Identification, Dead Detection & Debug Screenshots ----

app.get("/api/roster/status", (_req: Request, res: Response) => {
  res.json(getRosterPayload());
});

app.post("/api/roster/reset", (req: Request, res: Response) => {
  const body = (req.body || {}) as Record<string, unknown>;
  const playerSide = body.playerSide === "Dire" ? "Dire" : rosterState.playerSide;
  const matchKey = safeString(body.matchKey, 120);
  rosterState = createEmptyRosterState(playerSide, matchKey);
  latestGankWarnings = [];
  broadcastSse("roster", getRosterPayload());
  res.json(getRosterPayload());
});

app.post("/api/roster/manual", (req: Request, res: Response) => {
  const body = (req.body || {}) as Record<string, unknown>;
  const rawHeroes = Array.isArray(body.heroes) ? body.heroes : [];
  const normalized: string[] = [];
  const invalid: string[] = [];

  for (const item of rawHeroes.slice(0, 5)) {
    const rawName = safeString(item, 60);
    if (!rawName) continue;
    const canon = normalizeDotaHeroName(rawName);
    if (!canon) {
      invalid.push(rawName);
    } else if (!normalized.includes(canon)) {
      normalized.push(canon);
    }
  }

  if (invalid.length > 0) {
    res.status(400).json({ error: `Unrecognized hero name(s): ${invalid.join(", ")}` });
    return;
  }

  const playerSide = body.playerSide === "Dire" ? "Dire" : body.playerSide === "Radiant" ? "Radiant" : rosterState.playerSide;
  rosterState = syncRosterTrackedHeroes({
    ...rosterState,
    playerSide,
    enemySide: playerSide === "Radiant" ? "Dire" : "Radiant",
    heroes: normalized.slice(0, 5),
    source: "manual",
    lastError: null,
    announced: false, // announce updated roster once
  });
  latestGankWarnings = [];
  broadcastSse("roster", getRosterPayload());
  res.json(getRosterPayload());
});

// Serves the latest annotated debug screenshots strictly from an allowlist
app.get("/api/debug/image/:kind", (req: Request, res: Response) => {
  const kind = req.params.kind;
  const fileName =
    kind === "topbar"
      ? "latest_topbar_annotated.png"
      : kind === "minimap"
      ? "latest_minimap_annotated.png"
      : null;

  if (!fileName) {
    res.status(400).json({ error: "Invalid debug image kind" });
    return;
  }

  const fullPath = path.join(DEBUG_DIR, fileName);
  if (!fs.existsSync(fullPath)) {
    res.status(404).json({ error: "No screenshot saved yet." });
    return;
  }

  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "image/png");
  res.sendFile(fullPath);
});

// Identifies the 5 enemy hero portraits from the top bar using Gemini Vision + local dead-slot check
app.post(
  "/api/vision/identify-roster",
  express.json({ limit: "6mb" }),
  async (req: Request, res: Response) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const playerSide = body.playerSide === "Dire" ? "Dire" : "Radiant";
    const enemySide = playerSide === "Radiant" ? "Dire" : "Radiant";
    const matchKey = safeString(body.matchKey, 120);
    const isDemoMode = Boolean(body.isDemoMode);
    const shouldReset = Boolean(body.reset);

    if (shouldReset || (matchKey && matchKey !== rosterState.matchKey)) {
      rosterState = createEmptyRosterState(playerSide, matchKey);
      latestGankWarnings = [];
    } else {
      rosterState.playerSide = playerSide;
      rosterState.enemySide = enemySide;
    }

    const rawWidth = Math.floor(safeNumber(body.rawWidth, 0));
    const rawHeight = Math.floor(safeNumber(body.rawHeight, 0));
    const rawFormat = body.rawFormat === "rgba" ? "rgba" : "bgra";
    const rawBase64 = typeof body.rawBase64 === "string" ? body.rawBase64 : "";
    const pngBase64 = typeof body.pngBase64 === "string" ? body.pngBase64 : "";

    let deadSlotsResult: ReturnType<typeof detectTopBarDeadSlots> | null = null;
    let rgbaBuf: Buffer | null = null;

    if (rawBase64 && rawWidth >= 100 && rawHeight >= 20 && rawWidth <= 1024 && rawHeight <= 256) {
      const rawBuf = Buffer.from(rawBase64, "base64");
      if (rawBuf.length >= rawWidth * rawHeight * 4) {
        deadSlotsResult = detectTopBarDeadSlots(rawBuf, rawWidth, rawHeight, rawFormat);
        rosterState.deadDetectionSupported = deadSlotsResult.supported;
        rosterState.deadDetectionNote = deadSlotsResult.note;
        rgbaBuf = rawFormat === "bgra" ? bgraToRgba(rawBuf.subarray(0, rawWidth * rawHeight * 4)) : rawBuf.subarray(0, rawWidth * rawHeight * 4);
      }
    }

    const slotNames: string[] = Array.from({ length: 5 }, (_, i) => rosterState.heroes[i] || "?");

    if (!rosterState.complete && !isDemoMode) {
      rosterState.retryCount += 1;
      rosterState.lastAttemptAtMs = Date.now();

      const ai = getGeminiClient();
      if (!ai) {
        rosterState.lastError = "GEMINI_API_KEY not set in .env — using manual roster fallback.";
      } else if (!pngBase64) {
        rosterState.lastError = "Missing top hero bar PNG image.";
      } else {
        try {
          const prompt = [
            `This image shows the 5 ${enemySide} team hero portraits from the top bar of a Dota 2 match, ordered left to right (slot 0 to slot 4).`,
            `Identify each of the 5 Dota 2 hero portraits using official Dota 2 hero names.`,
            `If a portrait is obscured, blank, or you are unsure, return "unknown" with confidence 0.`,
            `Do NOT invent heroes. Only use exact canonical Dota 2 hero names.`,
          ].join("\n");

          const interaction = await ai.interactions.create({
            model: "gemini-helium",
            store: false,
            generation_config: { thinking_level: "low" },
            input: [
              {
                type: "image",
                mime_type: "image/png",
                data: pngBase64,
              },
              {
                type: "text",
                text: prompt,
              },
            ],
            response_format: {
              type: "text",
              mime_type: "application/json",
              schema: {
                type: "object",
                properties: {
                  slots: {
                    type: "array",
                    items: {
                      type: "object",
                      properties: {
                        slot: { type: "number" },
                        hero: { type: "string" },
                        confidence: { type: "number" },
                      },
                      required: ["slot", "hero", "confidence"],
                    },
                  },
                },
                required: ["slots"],
              },
            },
          });

          const rawText = interaction.output_text?.trim() || "";
          if (!rawText) {
            throw new Error("Empty response from Gemini vision API.");
          }

          const parsed = JSON.parse(rawText) as {
            slots?: Array<{ slot: number; hero: string; confidence: number }>;
          };
          const confirmed = [...rosterState.heroes];
          const entries = Array.isArray(parsed.slots) ? parsed.slots : [];

          for (const entry of entries) {
            const slotIdx = Math.floor(safeNumber(entry.slot, -1));
            const conf = safeNumber(entry.confidence, 0);
            const rawName = safeString(entry.hero, 60);
            if (!rawName || rawName.toLowerCase() === "unknown" || conf < 0.65) {
              continue;
            }
            const canon = normalizeDotaHeroName(rawName);
            if (!canon) continue;
            if (slotIdx >= 0 && slotIdx < 5) {
              slotNames[slotIdx] = canon;
            }
            if (!confirmed.includes(canon) && confirmed.length < 5) {
              confirmed.push(canon);
            }
          }

          rosterState = syncRosterTrackedHeroes({
            ...rosterState,
            heroes: confirmed.slice(0, 5),
            source: confirmed.length > 0 ? "gemini" : rosterState.source,
            lastError: confirmed.length === 5 ? null : `Identified ${confirmed.length}/5 enemies — retrying...`,
          });
        } catch (err) {
          const message = err instanceof Error ? err.message : "Failed to identify enemy roster.";
          rosterState.lastError = message.slice(0, 200);
          console.error("Vision roster error:", message);
        }
      }
    }

    // Save annotated top-bar screenshot for user inspection
    if (rgbaBuf) {
      try {
        saveAnnotatedTopBarPng(
          rgbaBuf,
          rawWidth,
          rawHeight,
          Array.from({ length: 5 }, (_, i) => ({
            name: rosterState.heroes[i] || slotNames[i] || "?",
            dead: deadSlotsResult?.slots[i]?.dead ?? false,
            xFrac: i / 5,
            wFrac: 1 / 5,
          })),
          path.join(DEBUG_DIR, "latest_topbar_annotated.png")
        );
      } catch (err) {
        console.warn("Could not save annotated top bar PNG:", err);
      }
    }

    // Update dead flags if we have tracked heroes
    if (deadSlotsResult && rosterState.tracked.length > 0) {
      rosterState = updateTrackedHeroes(rosterState, [], deadSlotsResult.slots, Date.now());
    }

    broadcastSse("roster", getRosterPayload());
    res.json(getRosterPayload());
  }
);

// Analyzes the cropped minimap (fast local bitmap + optional throttled Gemini hero matching restricted to the 5 roster heroes)
app.post(
  "/api/vision/identify-minimap",
  express.json({ limit: "6mb" }),
  async (req: Request, res: Response) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const playerSide = body.playerSide === "Dire" ? "Dire" : "Radiant";
    const isDemoMode = Boolean(body.isDemoMode);
    const runVision = Boolean(body.runVision);

    const width = Math.floor(safeNumber(body.width, 0));
    const height = Math.floor(safeNumber(body.height, 0));
    const format = body.format === "rgba" ? "rgba" : "bgra";
    const dataBase64 = typeof body.dataBase64 === "string" ? body.dataBase64 : "";
    const pngBase64 = typeof body.pngBase64 === "string" ? body.pngBase64 : "";

    if (!dataBase64 || width < 32 || height < 32 || width > 512 || height > 512) {
      res.status(400).json({ error: "Invalid minimap image payload" });
      return;
    }

    // Optional zero-API dead-hero slot update from enemy top-bar raw bitmap
    let deadSlots: Array<{ dead: boolean; deadConfidence: "likely_dead" | "alive" | "unknown" }> | null = null;
    const tbBase64 = typeof body.topBarRawBase64 === "string" ? body.topBarRawBase64 : "";
    const tbW = Math.floor(safeNumber(body.topBarRawWidth, 0));
    const tbH = Math.floor(safeNumber(body.topBarRawHeight, 0));
    const tbFmt = body.topBarRawFormat === "rgba" ? "rgba" : "bgra";
    if (tbBase64 && tbW >= 100 && tbH >= 20 && tbW <= 1024 && tbH <= 256) {
      const tbBuf = Buffer.from(tbBase64, "base64");
      if (tbBuf.length >= tbW * tbH * 4) {
        const deadRes = detectTopBarDeadSlots(tbBuf, tbW, tbH, tbFmt);
        rosterState.deadDetectionSupported = deadRes.supported;
        rosterState.deadDetectionNote = deadRes.note;
        deadSlots = deadRes.slots;
      }
    }

    const knownDeadCount = deadSlots
      ? deadSlots.filter((s) => s.dead).length
      : rosterState.tracked.filter((t) => t.dead).length;

    const result = analyzeMinimapBitmap({
      width,
      height,
      format,
      dataBase64,
      playerSide,
      isDemoMode,
      knownDeadEnemies: knownDeadCount,
    });

    const observations: MinimapHeroObservation[] = [];

    if (!isDemoMode && result.status === "reading" && runVision && rosterState.heroes.length > 0 && pngBase64) {
      const ai = getGeminiClient();
      if (ai) {
        try {
          const allowedList = rosterState.heroes.join(", ");
          const prompt = [
            `This is a cropped Dota 2 minimap (${playerSide} player perspective).`,
            `The ONLY possible enemy heroes in this match are: ${allowedList}.`,
            `List each visible ENEMY hero icon on the minimap with normalized coordinates x,y (0..1 from top-left).`,
            `Ignore lane creeps, neutrals, towers, barracks, wards, pings, and allied green icons.`,
            `Only assign a hero name from [${allowedList}] if you are clearly confident (>= 0.72). Otherwise return hero="enemy". Never guess a name.`,
          ].join("\n");

          const interaction = await ai.interactions.create({
            model: "gemini-helium",
            store: false,
            generation_config: { thinking_level: "low" },
            input: [
              { type: "image", mime_type: "image/png", data: pngBase64 },
              { type: "text", text: prompt },
            ],
            response_format: {
              type: "text",
              mime_type: "application/json",
              schema: {
                type: "object",
                properties: {
                  enemies: {
                    type: "array",
                    items: {
                      type: "object",
                      properties: {
                        hero: { type: "string" },
                        x: { type: "number" },
                        y: { type: "number" },
                        confidence: { type: "number" },
                      },
                      required: ["hero", "x", "y", "confidence"],
                    },
                  },
                },
                required: ["enemies"],
              },
            },
          });

          const rawText = interaction.output_text?.trim() || "";
          if (rawText) {
            const parsed = JSON.parse(rawText) as {
              enemies?: Array<{ hero: string; x: number; y: number; confidence: number }>;
            };
            const list = Array.isArray(parsed.enemies) ? parsed.enemies.slice(0, 5) : [];
            const visionPoints: DetectedMapPoint[] = [];

            for (const item of list) {
              const x = Math.max(0, Math.min(1, safeNumber(item.x, -1)));
              const y = Math.max(0, Math.min(1, safeNumber(item.y, -1)));
              const conf = safeNumber(item.confidence, 0);
              if (x < 0 || y < 0) continue;

              // Strictly match ONLY against the 5 known enemy heroes; else "enemy"
              const label = matchAgainstRoster(safeString(item.hero, 60), rosterState.heroes, conf, 0.72);
              const zone = classifyMinimapZone(x, y, playerSide);
              observations.push({ name: label, x, y, zone, confidence: conf });
              visionPoints.push({
                x: Number(x.toFixed(3)),
                y: Number(y.toFixed(3)),
                area: 25,
                zone,
                label,
                confidence: conf,
              });
            }

            if (visionPoints.length > 0) {
              // Merge vision labels onto closest local points or use vision points directly
              const used = new Set<number>();
              for (const lp of result.enemyPoints) {
                let bestIdx = -1;
                let bestDist = 0.09;
                for (let vi = 0; vi < visionPoints.length; vi++) {
                  if (used.has(vi)) continue;
                  const d = Math.hypot(visionPoints[vi].x - lp.x, visionPoints[vi].y - lp.y);
                  if (d < bestDist) {
                    bestDist = d;
                    bestIdx = vi;
                  }
                }
                if (bestIdx >= 0) {
                  used.add(bestIdx);
                  lp.label = visionPoints[bestIdx].label;
                  lp.confidence = visionPoints[bestIdx].confidence;
                }
              }
              for (let vi = 0; vi < visionPoints.length; vi++) {
                if (!used.has(vi) && result.enemyPoints.length < 5) {
                  result.enemyPoints.push(visionPoints[vi]);
                }
              }
              result.enemiesVisible = result.enemyPoints.length;
              result.enemiesMissing = Math.max(0, 5 - result.enemiesVisible - knownDeadCount);
            }
          }
        } catch (err) {
          const message = err instanceof Error ? err.message : "Minimap hero match failed";
          console.error("Vision minimap error:", message);
        }
      }
    }

    if (!isDemoMode && result.status === "reading") {
      rosterState = updateTrackedHeroes(rosterState, observations, deadSlots, Date.now());
      latestGankWarnings = evaluateGankWarnings(rosterState, result.playerPos, result.playerZone, playerSide);
      result.gankWarnings = latestGankWarnings;
    } else if (isDemoMode) {
      latestGankWarnings = [];
      result.gankWarnings = [];
    }

    // Save annotated minimap PNG with detected names & ME marker for user verification
    try {
      const rawBuf = Buffer.from(dataBase64, "base64");
      if (rawBuf.length >= width * height * 4) {
        const rgbaBuf = format === "bgra" ? bgraToRgba(rawBuf.subarray(0, width * height * 4)) : rawBuf.subarray(0, width * height * 4);
        const markers: MinimapAnnotationMarker[] = result.enemyPoints.map((p) => ({
          x: p.x,
          y: p.y,
          label: (p.label || "enemy").slice(0, 10).toUpperCase(),
          color: [235, 65, 50, 255],
        }));
        if (result.playerPos) {
          markers.push({
            x: result.playerPos.x,
            y: result.playerPos.y,
            label: "ME",
            color: [255, 255, 255, 255],
          });
        }
        saveAnnotatedMinimapPng(
          rgbaBuf,
          width,
          height,
          markers,
          path.join(DEBUG_DIR, "latest_minimap_annotated.png")
        );
      }
    } catch (err) {
      console.warn("Could not save annotated minimap PNG:", err);
    }

    minimapState = result;
    broadcastSse("minimap", minimapState);
    broadcastSse("roster", getRosterPayload());
    res.status(result.status === "error" ? 422 : 200).json({
      minimap: minimapState,
      roster: getRosterPayload(),
    });
  }
);

app.get("/api/heroes/list", (_req: Request, res: Response) => {
  res.json({ heroes: ALL_DOTA_HEROES });
});

// Post-game AI coaching review via Gemini Interactions API
app.post("/api/coach/review", async (req: Request, res: Response) => {
  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      error: "Gemini API key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets to enable AI post-game reviews.",
    });
    return;
  }

  const input = req.body as Record<string, unknown> | null;
  if (!input || typeof input !== "object") {
    res.status(400).json({ error: "Missing match data" });
    return;
  }

  const hero = safeString(input.hero, 60) || "Unknown Hero";
  const role = safeString(input.role, 30) || "Core";
  const rank = safeString(input.rank, 30) || "Archon";
  const result = input.result === "Win" ? "Win" : "Loss";
  const durationMin = Math.max(1, Math.min(180, safeNumber(input.durationMin, 38)));
  const kills = Math.max(0, safeNumber(input.kills, 0));
  const deaths = Math.max(0, safeNumber(input.deaths, 0));
  const assists = Math.max(0, safeNumber(input.assists, 0));
  const gpm = Math.max(0, safeNumber(input.gpm, 0));
  const xpm = Math.max(0, safeNumber(input.xpm, 0));
  const lastHits = Math.max(0, safeNumber(input.lastHits, 0));
  const wardScore = Math.max(0, safeNumber(input.wardScore, 0));
  const heroDamage = Math.max(0, safeNumber(input.heroDamage, 0));
  const towerDamage = Math.max(0, safeNumber(input.towerDamage, 0));
  const deathNotes = Array.isArray(input.deathsDetail)
    ? input.deathsDetail
        .slice(0, 8)
        .map((d) => {
          const rec = d as Record<string, unknown>;
          return `${safeString(rec.time, 12)} (${safeString(rec.location, 40)}): ${safeString(rec.cause, 100)}`;
        })
        .join("; ")
    : "No detailed deaths logged";

  const prompt = [
    `Analyze this Dota 2 match for a ${rank} ${role} playing ${hero}.`,
    `Result: ${result} in ${durationMin} minutes.`,
    `K/D/A: ${kills}/${deaths}/${assists}. GPM: ${gpm}. XPM: ${xpm}. Last Hits: ${lastHits}.`,
    `Hero Damage: ${heroDamage}. Tower Damage: ${towerDamage}. Ward/Vision Score: ${wardScore}.`,
    `Key deaths: ${deathNotes}.`,
    `Give a crisp, honest, actionable coaching summary (2-3 sentences) and exactly 3 concrete improvements with a short drill or in-game rule for each. Avoid generic fluff and keep tone supportive and direct.`,
  ].join("\n");

  try {
    const interaction = await ai.interactions.create({
      model: "gemini-helium",
      input: prompt,
      system_instruction:
        "You are an experienced Dota 2 Immortal coach. Produce concise, practical post-game coaching grounded strictly in the provided match stats.",
      store: false,
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: {
          type: "object",
          properties: {
            summary: {
              type: "string",
              description: "2-3 sentence plain-language summary of the match performance.",
            },
            keyStrength: {
              type: "string",
              description: "One short sentence highlighting the strongest aspect of the game.",
            },
            improvements: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  title: { type: "string" },
                  action: { type: "string" },
                },
                required: ["title", "action"],
              },
            },
          },
          required: ["summary", "keyStrength", "improvements"],
        },
      },
    });

    const raw = interaction.output_text?.trim() || "";
    if (!raw) {
      res.status(502).json({ error: "Empty response from Gemini API" });
      return;
    }

    const parsed = JSON.parse(raw) as {
      summary: string;
      keyStrength: string;
      improvements: Array<{ title: string; action: string }>;
    };

    res.json({
      summary: parsed.summary,
      keyStrength: parsed.keyStrength,
      improvements: Array.isArray(parsed.improvements) ? parsed.improvements.slice(0, 3) : [],
      model: "gemini-helium",
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to generate coaching review";
    console.error("Gemini review error:", message);
    res.status(502).json({ error: message });
  }
});

// Draft tip endpoint via Gemini Interactions API
app.post("/api/coach/draft-tip", async (req: Request, res: Response) => {
  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      error: "Gemini API key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets for live AI draft advice.",
    });
    return;
  }

  const input = req.body as Record<string, unknown> | null;
  if (!input || typeof input !== "object") {
    res.status(400).json({ error: "Missing draft payload" });
    return;
  }

  const role = safeString(input.role, 30) || "Pos 1 Carry";
  const side = input.side === "Dire" ? "Dire" : "Radiant";
  const allies = Array.isArray(input.allies)
    ? input.allies.slice(0, 5).map((h) => safeString(h, 40)).filter(Boolean)
    : [];
  const enemies = Array.isArray(input.enemies)
    ? input.enemies.slice(0, 5).map((h) => safeString(h, 40)).filter(Boolean)
    : [];
  const suggested = Array.isArray(input.suggested)
    ? input.suggested.slice(0, 4).map((h) => safeString(h, 40)).filter(Boolean)
    : [];

  const prompt = [
    `Dota 2 draft advice for ${side}, playing ${role}.`,
    `Allied picks so far: ${allies.length ? allies.join(", ") : "None"}.`,
    `Enemy picks so far: ${enemies.length ? enemies.join(", ") : "None"}.`,
    `Top candidate heroes: ${suggested.join(", ")}.`,
    `In 2-3 crisp sentences, tell the player which candidate to prioritize, why it solves the enemy threats, and what lane item or objective plan to play around in the first 15 minutes.`,
  ].join("\n");

  try {
    const interaction = await ai.interactions.create({
      model: "gemini-helium",
      input: prompt,
      system_instruction:
        "You are a concise Dota 2 drafting coach. Respond with practical, high-signal drafting guidance in 2-3 short sentences without markdown headers.",
      generation_config: { thinking_level: "low" },
      store: false,
    });

    const tip = interaction.output_text?.trim();
    if (!tip) {
      res.status(502).json({ error: "Empty response from Gemini API" });
      return;
    }

    res.json({ tip });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to generate draft advice";
    console.error("Gemini draft error:", message);
    res.status(502).json({ error: message });
  }
});

async function startServer() {
  if (!isProd) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, "dist");
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get("*", (_req: Request, res: Response) => {
        res.sendFile(path.join(distPath, "index.html"));
      });
    }
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Personal Dota Coach server running at http://localhost:${PORT}`);
    console.log(`Valve Dota 2 GSI endpoint listening on POST http://127.0.0.1:${PORT}/api/gsi`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
