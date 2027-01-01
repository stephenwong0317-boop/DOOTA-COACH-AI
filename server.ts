import express from "express";
import type { Request, Response } from "express";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import dotenv from "dotenv";
import { GoogleGenAI } from "@google/genai";
import {
  analyzeMinimapBitmap,
  createEmptyMinimapState,
  type MinimapScanResult,
} from "./src/utils/minimapAnalyzer.ts";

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
    const knownDeadEnemies =
      typeof body.knownDeadEnemies === "number" && Number.isFinite(body.knownDeadEnemies)
        ? body.knownDeadEnemies
        : 0;

    const result = analyzeMinimapBitmap({
      width,
      height,
      format,
      dataBase64,
      playerSide,
      isDemoMode,
      knownDeadEnemies,
    });

    minimapState = result;
    broadcastSse("minimap", minimapState);
    res.status(result.status === "error" ? 422 : 200).json(minimapState);
  }
);

app.get("/api/minimap/status", (_req: Request, res: Response) => {
  res.json(minimapState);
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
