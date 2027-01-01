import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildDemoHeroGsiPayload,
  buildSampleGsiPayload,
  computeWarnings,
  createSimulatedState,
  detectDemoHeroMode,
  parseValveGsiPayload,
} from "./gsiParser.ts";
import { computeDeathRiskPct, generateContextualCallout } from "./autoCalloutEngine.ts";

describe("detectDemoHeroMode", () => {
  it("detects Demo Hero via map.name hero_demo_main", () => {
    assert.equal(detectDemoHeroMode({ name: "hero_demo_main" }), true);
  });

  it("detects Demo Hero via map.customgamename hero_demo", () => {
    assert.equal(detectDemoHeroMode({ name: "custom", customgamename: "hero_demo" }), true);
  });

  it("does not flag normal Dota 2 maps as Demo Hero", () => {
    assert.equal(detectDemoHeroMode({ name: "start" }), false);
    assert.equal(detectDemoHeroMode({ name: "dota", customgamename: "" }), false);
    assert.equal(detectDemoHeroMode(undefined), false);
  });
});

describe("parseValveGsiPayload — Demo Hero & mock separation", () => {
  it("completely replaces mock simulation state with real Demo Hero Ember Spirit payload", () => {
    const sim = createSimulatedState("Pos 1 Carry");
    assert.equal(sim.source, "simulation");
    assert.equal(sim.enemyDataAvailable, true);
    assert.ok(sim.enemies.some((e) => e.name === "Puck"));
    assert.ok(sim.enemies.some((e) => e.name === "Axe"));
    assert.ok(sim.enemies.some((e) => e.name === "Spirit Breaker"));

    const demoPayload = {
      map: {
        name: "hero_demo_main",
        customgamename: "hero_demo",
      },
      hero: {
        name: "npc_dota_hero_ember_spirit",
        level: 2,
        health: 553,
        max_health: 660,
      },
      events: [],
      draft: {},
    };

    const parsed = parseValveGsiPayload(demoPayload, sim);

    // Provenance and real telemetry prioritized
    assert.equal(parsed.source, "gsi");
    assert.equal(parsed.isDemoMode, true);
    assert.equal(parsed.mapName, "hero_demo_main");
    assert.equal(parsed.customGameName, "hero_demo");
    assert.equal(parsed.heroName, "Ember Spirit");
    assert.equal(parsed.heroLevel, 2);
    assert.equal(parsed.hp, 553);
    assert.equal(parsed.maxHp, 660);

    // Zero leaked mock enemies, zero fake missing warnings, zero leaked Juggernaut/sim stats
    assert.equal(parsed.enemyDataAvailable, false);
    assert.equal(parsed.enemies.length, 0);
    assert.equal(parsed.enemyInfoMessage, "Enemy information unavailable (Demo Hero mode)");
    assert.equal(parsed.roshanDeathTimeSec, null);
    assert.equal(parsed.aegisExpireTimeSec, null);
    assert.equal(parsed.gpm, 0);
    assert.equal(parsed.netWorth, 0);
    assert.equal(parsed.events.length, 0);
    assert.equal(parsed.recommendedItems.length, 0);
    assert.equal(parsed.warnings.length, 0);
  });

  it("never leaks mock enemies into a regular live Valve GSI payload without enemy visibility data", () => {
    const sim = createSimulatedState("Pos 1 Carry");
    const livePayload = buildSampleGsiPayload("npc_dota_hero_juggernaut", 1480);

    const parsed = parseValveGsiPayload(livePayload, sim);

    assert.equal(parsed.source, "gsi");
    assert.equal(parsed.isDemoMode, false);
    assert.equal(parsed.enemyDataAvailable, false);
    assert.equal(parsed.enemies.length, 0);
    assert.equal(parsed.enemyInfoMessage, "Enemy information unavailable");
    assert.equal(parsed.gpm, 644);
    assert.equal(parsed.netWorth, 15890);

    // Warnings must NOT mention Puck, Axe, Spirit Breaker, or missing enemies
    for (const w of parsed.warnings) {
      assert.doesNotMatch(`${w.title} ${w.detail}`, /puck|axe|spirit breaker|missing|smoke/i);
    }
  });
});

describe("computeWarnings, computeDeathRiskPct, and generateContextualCallout", () => {
  it("disables enemy missing warnings and death-risk % in Demo Hero mode", () => {
    const demoState = parseValveGsiPayload(buildDemoHeroGsiPayload(), createSimulatedState());
    assert.equal(computeWarnings(demoState).length, 0);
    assert.equal(computeDeathRiskPct(demoState), null);

    const enCallout = generateContextualCallout(demoState, "en-US", 0);
    assert.equal(enCallout.riskPct, undefined);
    assert.match(enCallout.headline, /demo hero/i);
    assert.doesNotMatch(enCallout.headline, /puck|axe|spirit breaker/i);

    const tlCallout = generateContextualCallout(demoState, "fil-PH", 0);
    assert.equal(tlCallout.riskPct, undefined);
    assert.match(tlCallout.headline, /demo hero/i);
    assert.doesNotMatch(tlCallout.headline, /puck|axe|spirit breaker/i);
  });

  it("never reports fake death risk or hardcoded enemy names when live GSI lacks enemy info", () => {
    const liveState = parseValveGsiPayload(
      buildSampleGsiPayload("npc_dota_hero_ember_spirit", 120),
      createSimulatedState()
    );
    assert.equal(liveState.enemyDataAvailable, false);
    assert.equal(computeDeathRiskPct(liveState), null);

    for (let i = 0; i < 4; i++) {
      const callout = generateContextualCallout(liveState, "en-US", i);
      assert.equal(callout.riskPct, undefined);
      assert.doesNotMatch(
        callout.headline,
        /puck|axe|spirit breaker|enemy mid and offlane|missing/i
      );
      assert.match(callout.headline, /enemy information unavailable/i);
    }
  });

  it("keeps explicit simulation preview mode functioning with simulated death risk", () => {
    const sim = createSimulatedState("Pos 1 Carry");
    const risk = computeDeathRiskPct(sim);
    assert.equal(typeof risk, "number");
    assert.ok(risk !== null && risk >= 5 && risk <= 88);
    assert.ok(sim.warnings.some((w) => /missing/i.test(w.title)));
  });
});
