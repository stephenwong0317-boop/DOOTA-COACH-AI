import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { analyzeMinimapBitmap } from "./minimapAnalyzer.ts";
import {
  computeDeathRiskPct,
  createCalloutTracker,
  evaluateCoachCallout,
} from "./autoCalloutEngine.ts";
import {
  buildDemoHeroGsiPayload,
  buildSampleGsiPayload,
  createSimulatedState,
  parseValveGsiPayload,
} from "./gsiParser.ts";

function drawDiscBgra(
  buf: Buffer,
  width: number,
  height: number,
  cx: number,
  cy: number,
  radius: number,
  r: number,
  g: number,
  b: number
) {
  for (let y = Math.max(0, cy - radius); y <= Math.min(height - 1, cy + radius); y++) {
    for (let x = Math.max(0, cx - radius); x <= Math.min(width - 1, cx + radius); x++) {
      if (Math.hypot(x - cx, y - cy) <= radius) {
        const idx = (y * width + x) * 4;
        buf[idx] = b;
        buf[idx + 1] = g;
        buf[idx + 2] = r;
        buf[idx + 3] = 255;
      }
    }
  }
}

function makeBaseMinimapBgra(width = 160, height = 160): Buffer {
  const buf = Buffer.alloc(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const idx = i * 4;
    // Muted dark terrain so frame is clearly non-blank
    buf[idx] = 36;
    buf[idx + 1] = 44;
    buf[idx + 2] = 32;
    buf[idx + 3] = 255;
  }
  return buf;
}

describe("analyzeMinimapBitmap", () => {
  it("flags completely black frames as an error instead of returning fake zeroes", () => {
    const black = Buffer.alloc(160 * 160 * 4);
    const result = analyzeMinimapBitmap({
      width: 160,
      height: 160,
      format: "bgra",
      dataBase64: black.toString("base64"),
      playerSide: "Radiant",
    });

    assert.equal(result.status, "error");
    assert.match(result.error || "", /blank|black/i);
  });

  it("detects enemy/ally dots, player marker, nearby enemies, and map zone from BGRA bitmap", () => {
    const buf = makeBaseMinimapBgra(160, 160);
    // Player white dot in Dire Jungle (x=0.60 -> 96, y=0.25 -> 40)
    drawDiscBgra(buf, 160, 160, 96, 40, 4, 245, 245, 245);
    // 2 enemy red dots close to player inside Dire Jungle
    drawDiscBgra(buf, 160, 160, 108, 36, 4, 225, 40, 35);
    drawDiscBgra(buf, 160, 160, 86, 48, 4, 230, 38, 38);
    // 1 enemy red dot far away in bot lane
    drawDiscBgra(buf, 160, 160, 146, 128, 4, 220, 42, 42);
    // 1 ally green dot
    drawDiscBgra(buf, 160, 160, 60, 110, 4, 40, 210, 75);

    const result = analyzeMinimapBitmap({
      width: 160,
      height: 160,
      format: "bgra",
      dataBase64: buf.toString("base64"),
      playerSide: "Radiant",
      isDemoMode: false,
    });

    assert.equal(result.status, "reading");
    assert.equal(result.error, null);
    assert.equal(result.playerPositionDetected, true);
    assert.equal(result.enemiesVisible, 3);
    assert.equal(result.enemiesNearMe, 2);
    assert.equal(result.enemiesMissing, 2);
    assert.equal(result.alliesVisible, 1);
    assert.equal(result.primaryThreatZone, "Dire jungle");
  });

  it("rejects tiny creep dots, yellow/cyan wards, and hollow ping rings", () => {
    const buf = makeBaseMinimapBgra(160, 160);
    // Tiny 2x2 red creep dot (area=4 < minHeroArea=10)
    drawDiscBgra(buf, 160, 160, 40, 40, 1, 230, 35, 35);
    // Bright yellow observer ward
    drawDiscBgra(buf, 160, 160, 70, 70, 4, 240, 220, 40);
    // Bright cyan sentry ward
    drawDiscBgra(buf, 160, 160, 90, 90, 4, 50, 215, 240);
    // Hollow expanding red ping ring (fillRatio < 0.30)
    const cx = 120;
    const cy = 60;
    for (let a = 0; a < 360; a += 4) {
      const px = Math.round(cx + Math.cos((a * Math.PI) / 180) * 12);
      const py = Math.round(cy + Math.sin((a * Math.PI) / 180) * 12);
      const idx = (py * 160 + px) * 4;
      buf[idx] = 35;
      buf[idx + 1] = 35;
      buf[idx + 2] = 235;
      buf[idx + 3] = 255;
    }

    const result = analyzeMinimapBitmap({
      width: 160,
      height: 160,
      format: "bgra",
      dataBase64: buf.toString("base64"),
      playerSide: "Radiant",
    });

    assert.equal(result.enemiesVisible, 0);
  });

  it("suppresses enemy detections in Demo Hero mode", () => {
    const buf = makeBaseMinimapBgra(160, 160);
    drawDiscBgra(buf, 160, 160, 96, 40, 4, 245, 245, 245);
    drawDiscBgra(buf, 160, 160, 108, 36, 4, 225, 40, 35);

    const result = analyzeMinimapBitmap({
      width: 160,
      height: 160,
      format: "bgra",
      dataBase64: buf.toString("base64"),
      playerSide: "Radiant",
      isDemoMode: true,
    });

    assert.equal(result.enemiesVisible, 0);
    assert.equal(result.enemiesNearMe, 0);
    assert.equal(result.enemiesMissing, 0);
  });
});

describe("evaluateCoachCallout (event-driven, zero spam)", () => {
  it("never emits 'Enemy information unavailable' and stays silent when nothing changes", () => {
    const tracker = createCalloutTracker();
    const live = parseValveGsiPayload(buildSampleGsiPayload("npc_dota_hero_puck", 120), createSimulatedState());
    for (let i = 0; i < 5; i++) {
      const msg = evaluateCoachCallout(live, null, "en-US", tracker, 10000 + i * 2000);
      assert.equal(msg, null);
    }
  });

  it("stays silent in Demo Hero mode", () => {
    const tracker = createCalloutTracker();
    const demo = parseValveGsiPayload(buildDemoHeroGsiPayload(), createSimulatedState());
    assert.equal(evaluateCoachCallout(demo, null, "en-US", tracker, 1000), null);
  });

  it("emits real minimap-based death risk once when two enemies appear nearby", () => {
    const buf = makeBaseMinimapBgra(160, 160);
    drawDiscBgra(buf, 160, 160, 96, 40, 4, 245, 245, 245);
    drawDiscBgra(buf, 160, 160, 108, 36, 4, 225, 40, 35);
    drawDiscBgra(buf, 160, 160, 86, 48, 4, 230, 38, 38);
    const minimap = analyzeMinimapBitmap({
      width: 160,
      height: 160,
      format: "bgra",
      dataBase64: buf.toString("base64"),
      playerSide: "Radiant",
    });

    const live = parseValveGsiPayload(buildSampleGsiPayload("npc_dota_hero_juggernaut", 1200), createSimulatedState());
    const risk = computeDeathRiskPct(live, minimap);
    assert.ok(risk !== null && risk >= 35);

    const tracker = createCalloutTracker();
    const first = evaluateCoachCallout(live, minimap, "en-US", tracker, 50000);
    assert.ok(first !== null);
    assert.match(first.headline, /DEATH RISK/);
    assert.match(first.headline, /TWO OF THEM AHEAD/);
    assert.match(first.headline, /DIRE JUNGLE/);

    // Identical follow-up scan must NOT repeat the callout
    const second = evaluateCoachCallout(live, minimap, "en-US", tracker, 54000);
    assert.equal(second, null);
  });

  it("emits fight swing callout from real GSI score changes", () => {
    const tracker = createCalloutTracker();
    const basePayload = buildSampleGsiPayload("npc_dota_hero_juggernaut", 1200);
    const t0 = parseValveGsiPayload(
      { ...basePayload, map: { ...basePayload.map, radiant_score: 10, dire_score: 10, clock_time: 1200 } },
      createSimulatedState()
    );
    assert.equal(evaluateCoachCallout(t0, null, "en-US", tracker, 1000), null);

    const t1 = parseValveGsiPayload(
      { ...basePayload, map: { ...basePayload.map, radiant_score: 14, dire_score: 11, clock_time: 1220 } },
      t0
    );
    const fightMsg = evaluateCoachCallout(t1, null, "en-US", tracker, 21000);
    assert.ok(fightMsg !== null);
    assert.equal(fightMsg.headline, "WE ARE WINNING THE FIGHT, 4 TO 1.");

    // Repeated packet with same score stays silent
    assert.equal(evaluateCoachCallout(t1, null, "en-US", tracker, 25000), null);
  });
});
