import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { matchAgainstRoster, normalizeDotaHeroName } from "./heroRoster.ts";
import { classifyMinimapZone } from "./minimapAnalyzer.ts";
import {
  createEmptyRosterState,
  detectTopBarDeadSlots,
  evaluateGankWarnings,
  syncRosterTrackedHeroes,
  updateTrackedHeroes,
} from "./enemyTracker.ts";
import { encodeRgbaToPng } from "./pngDebug.ts";
import { createCalloutTracker, evaluateCoachCallout } from "./autoCalloutEngine.ts";
import { buildSampleGsiPayload, createSimulatedState, parseValveGsiPayload } from "./gsiParser.ts";

describe("heroRoster normalization & strict matching", () => {
  it("normalizes Valve internal names, aliases, and casing", () => {
    assert.equal(normalizeDotaHeroName("npc_dota_hero_zuus"), "Zeus");
    assert.equal(normalizeDotaHeroName("qop"), "Queen of Pain");
    assert.equal(normalizeDotaHeroName("  anti-mage "), "Anti-Mage");
    assert.equal(normalizeDotaHeroName("NotARealHero"), null);
  });

  it("restricts minimap hero matching strictly to the 5 roster heroes and falls back to 'enemy'", () => {
    const roster = ["Lion", "Pudge", "Sniper", "Axe", "Zeus"];
    assert.equal(matchAgainstRoster("lion", roster, 0.85), "Lion");
    assert.equal(matchAgainstRoster("Lion", roster, 0.50), "enemy"); // below 0.72 threshold
    assert.equal(matchAgainstRoster("Invoker", roster, 0.99), "enemy"); // not in roster
    assert.equal(matchAgainstRoster("enemy", roster, 0.99), "enemy");
  });
});

describe("classifyMinimapZone (8 exact zones)", () => {
  it("maps coordinates to all 8 expected zone names", () => {
    assert.equal(classifyMinimapZone(0.10, 0.90, "Radiant"), "base");
    assert.equal(classifyMinimapZone(0.90, 0.10, "Radiant"), "base");
    assert.equal(classifyMinimapZone(0.08, 0.30, "Radiant"), "top");
    assert.equal(classifyMinimapZone(0.92, 0.70, "Radiant"), "bottom");
    assert.equal(classifyMinimapZone(0.50, 0.50, "Radiant"), "mid");
    assert.equal(classifyMinimapZone(0.32, 0.66, "Radiant"), "river top");
    assert.equal(classifyMinimapZone(0.68, 0.34, "Radiant"), "river bottom");
    assert.equal(classifyMinimapZone(0.62, 0.72, "Radiant"), "Radiant jungle");
    assert.equal(classifyMinimapZone(0.36, 0.24, "Radiant"), "Dire jungle");
  });
});

describe("enemyTracker missing timer, dead detection & gank warnings", () => {
  it("marks living hero missing after 8s and excludes dead heroes", () => {
    let roster = syncRosterTrackedHeroes({
      ...createEmptyRosterState("Radiant", "match-1"),
      heroes: ["Lion", "Pudge", "Sniper", "Axe", "Zeus"],
      source: "gemini",
    });

    const t0 = 100_000;
    roster = updateTrackedHeroes(
      roster,
      [{ name: "Lion", x: 0.5, y: 0.5, zone: "mid", confidence: 0.9 }],
      [
        { dead: false, deadConfidence: "alive" },
        { dead: true, deadConfidence: "likely_dead" },
        { dead: false, deadConfidence: "alive" },
        { dead: false, deadConfidence: "alive" },
        { dead: false, deadConfidence: "alive" },
      ],
      t0
    );

    assert.equal(roster.tracked[0].visible, true);
    assert.equal(roster.tracked[0].lastSeenZone, "mid");
    assert.equal(roster.tracked[1].dead, true);
    assert.equal(roster.tracked[1].missing, false);

    // 7s later -> still not missing
    const after7 = updateTrackedHeroes(roster, [], null, t0 + 7000);
    assert.equal(after7.tracked[0].missing, false);

    // 10s later -> Lion is missing 10s from mid
    const after10 = updateTrackedHeroes(roster, [], null, t0 + 10_000);
    assert.equal(after10.tracked[0].missing, true);
    assert.equal(after10.tracked[0].missingSec, 10);

    // Player in top lane at (0.12, 0.28)
    const warnings = evaluateGankWarnings(after10, { x: 0.12, y: 0.28 }, "top", "Radiant");
    assert.ok(warnings.length >= 1);
    assert.match(warnings[0].message, /LION MISSING FROM MID 10 SECONDS\. POSSIBLE GANK TOP\. BACK OFF\./);

    // Player sitting in base -> no gank alerts
    assert.equal(evaluateGankWarnings(after10, { x: 0.08, y: 0.92 }, "base", "Radiant").length, 0);
  });

  it("distinguishes dark desaturated dead portraits from colorful alive portraits", () => {
    const width = 200;
    const height = 40;
    const buf = Buffer.alloc(width * height * 4);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const slot = Math.floor(x / (width / 5));
        const idx = (y * width + x) * 4;
        if (slot === 2) {
          // Dead portrait: dark grayscale
          buf[idx] = 55;
          buf[idx + 1] = 55;
          buf[idx + 2] = 55;
          buf[idx + 3] = 255;
        } else {
          // Alive portrait: colorful & bright
          buf[idx] = 40;
          buf[idx + 1] = 110;
          buf[idx + 2] = 190;
          buf[idx + 3] = 255;
        }
      }
    }
    const res = detectTopBarDeadSlots(buf, width, height, "bgra");
    assert.equal(res.supported, true);
    assert.equal(res.slots[2].dead, true);
    assert.equal(res.slots[0].dead, false);
  });
});

describe("callout roster announcement & PNG debug encoder", () => {
  it("announces the 5 enemies once and spaces gank warnings cleanly", () => {
    let roster = syncRosterTrackedHeroes({
      ...createEmptyRosterState("Radiant", "match-99"),
      heroes: ["Lion", "Pudge", "Sniper", "Axe", "Zeus"],
      source: "gemini",
    });
    const t0 = 200_000;
    roster = updateTrackedHeroes(
      roster,
      [{ name: "Lion", x: 0.5, y: 0.5, zone: "mid", confidence: 0.95 }],
      null,
      t0
    );
    const live = parseValveGsiPayload(buildSampleGsiPayload("npc_dota_hero_ember_spirit", 600), createSimulatedState());
    const tracker = createCalloutTracker();

    const announce = evaluateCoachCallout(live, null, "en-US", tracker, t0 + 1000, roster, []);
    assert.ok(announce !== null);
    assert.equal(announce.headline, "ENEMIES: LION, PUDGE, SNIPER, AXE, ZEUS");

    // Must not repeat roster banner
    assert.equal(evaluateCoachCallout(live, null, "en-US", tracker, t0 + 5000, roster, []), null);

    // Gank warning after 8s global spacing
    const missing = updateTrackedHeroes(roster, [], null, t0 + 10_000);
    const ganks = evaluateGankWarnings(missing, { x: 0.12, y: 0.28 }, "top", "Radiant");
    const warn = evaluateCoachCallout(live, null, "en-US", tracker, t0 + 10_000, missing, ganks);
    assert.ok(warn !== null);
    assert.match(warn.headline, /POSSIBLE GANK TOP/);

    // Cooldown prevents immediate repeat
    assert.equal(evaluateCoachCallout(live, null, "en-US", tracker, t0 + 15_000, missing, ganks), null);
  });

  it("encodes valid PNG magic header without native dependencies", () => {
    const rgba = Buffer.alloc(4 * 4 * 4, 255);
    const png = encodeRgbaToPng(rgba, 4, 4);
    assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  });
});
