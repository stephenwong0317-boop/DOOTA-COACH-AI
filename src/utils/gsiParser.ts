import { HERO_CATALOG } from "../data/dotaKnowledge";
import type { DangerWarning, EnemyHeroLive, LiveMatchState, RolePosition, Side } from "../types/dota";
import { estimateBuybackCost } from "./timers";

function formatHeroNameFromInternal(raw: string): string {
  return raw
    .replace(/^npc_dota_hero_/, "")
    .split("_")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function buildRecommendedItems(heroName: string, enemyNames: string[]) {
  const entry = HERO_CATALOG.find((h) => h.name.toLowerCase() === heroName.toLowerCase()) || HERO_CATALOG[0];
  const core = entry.coreItems.slice(0, 3).map((ci) => ({
    item: ci.item,
    timing: ci.timing,
    reason: ci.reason,
    priority: "Core" as const,
  }));

  const lowerEnemies = enemyNames.map((n) => n.toLowerCase());
  const needsMkb = lowerEnemies.some((e) => e.includes("phantom") || e.includes("windranger"));
  const needsBkb = lowerEnemies.some((e) => e.includes("lion") || e.includes("puck") || e.includes("axe"));

  const situational = needsMkb
    ? {
        item: "Monkey King Bar",
        timing: "27:00",
        reason: "True Strike counters enemy evasion threats",
        priority: "Situational" as const,
      }
    : needsBkb
    ? {
        item: "Black King Bar",
        timing: "24:00",
        reason: "Required vs heavy enemy stun/silence lineup",
        priority: "Situational" as const,
      }
    : {
        item: entry.situationalItems[0]?.item || "Nullifier",
        timing: "28:00",
        reason: entry.situationalItems[0]?.reason || "Dispel defensive support items",
        priority: "Situational" as const,
      };

  return [...core, situational];
}

export function computeWarnings(state: LiveMatchState): DangerWarning[] {
  const warnings: DangerWarning[] = [];
  const missingEnemies = state.enemies.filter((e) => e.alive && e.missing);
  const missingLong = missingEnemies.filter((e) => e.missingSec >= 10);

  if (missingEnemies.length >= 3) {
    warnings.push({
      id: "warn-3-missing",
      severity: "high",
      title: `${missingEnemies.length} enemies missing`,
      detail: `Off map: ${missingEnemies.map((e) => e.name).join(", ")}. Pull back to safe highground or tower.`,
      voiceCue: "threeMissing",
    });
  } else if (missingLong.length >= 2) {
    warnings.push({
      id: "warn-2-missing",
      severity: "medium",
      title: `${missingLong.length} enemies hidden > 10s`,
      detail: `Possible smoke rotation through river. Stay near sentry vision.`,
      voiceCue: "smokeCare",
    });
  }

  const hpPct = state.maxHp > 0 ? state.hp / state.maxHp : 1;
  if (hpPct < 0.42 && missingEnemies.length >= 1) {
    warnings.push({
      id: "warn-low-hp",
      severity: "high",
      title: `Low HP (${Math.round(hpPct * 100)}%) in ${state.playerZone}`,
      detail: "Reset with salve/tango or TP to shrine before enemy initiators show.",
    });
  }

  if (state.roshanDeathTimeSec !== null) {
    const elapsed = state.gameTimeSec - state.roshanDeathTimeSec;
    if (elapsed >= 450 && elapsed <= 485) {
      warnings.push({
        id: "warn-rosh-30",
        severity: "medium",
        title: "Roshan window opens in ~30s",
        detail: "Prepare observer/sentry around Roshan pit and group with offlaner.",
        voiceCue: "roshanSoon",
      });
    }
  }

  if (state.gameTimeSec > 0 && state.gameTimeSec % 120 >= 105 && state.gameTimeSec >= 345) {
    warnings.push({
      id: "warn-power-rune",
      severity: "medium",
      title: "Power Rune in < 15s",
      detail: "Shove mid wave early and contest top or bottom river rune.",
      voiceCue: "runeSoon",
    });
  }

  return warnings;
}

export function createSimulatedState(role: RolePosition = "Pos 1 Carry"): LiveMatchState {
  const defaultHero =
    role === "Pos 2 Mid"
      ? HERO_CATALOG.find((h) => h.id === "puck")!
      : role === "Pos 3 Offlane"
      ? HERO_CATALOG.find((h) => h.id === "axe")!
      : role === "Pos 4 Soft Support"
      ? HERO_CATALOG.find((h) => h.id === "earthshaker")!
      : role === "Pos 5 Hard Support"
      ? HERO_CATALOG.find((h) => h.id === "crystal_maiden")!
      : HERO_CATALOG.find((h) => h.id === "juggernaut")!;

  const enemies: EnemyHeroLive[] = [
    {
      id: "phantom_assassin",
      name: "Phantom Assassin",
      role: "Pos 1 Carry",
      alive: true,
      respawnSec: 0,
      missing: false,
      missingSec: 0,
      buybackReady: true,
      buybackCooldownSec: 0,
      buybackCost: 1380,
      hasSmokeThreat: false,
      lastSeenZone: "Dire Safelane",
    },
    {
      id: "puck",
      name: "Puck",
      role: "Pos 2 Mid",
      alive: true,
      respawnSec: 0,
      missing: true,
      missingSec: 14,
      buybackReady: true,
      buybackCooldownSec: 0,
      buybackCost: 1120,
      hasSmokeThreat: true,
      lastSeenZone: "Top River",
    },
    {
      id: "axe",
      name: "Axe",
      role: "Pos 3 Offlane",
      alive: true,
      respawnSec: 0,
      missing: true,
      missingSec: 18,
      buybackReady: false,
      buybackCooldownSec: 185,
      buybackCost: 980,
      hasSmokeThreat: true,
      lastSeenZone: "Dire Triangle",
    },
    {
      id: "spirit_breaker",
      name: "Spirit Breaker",
      role: "Pos 4 Soft Support",
      alive: true,
      respawnSec: 0,
      missing: true,
      missingSec: 22,
      buybackReady: true,
      buybackCooldownSec: 0,
      buybackCost: 760,
      hasSmokeThreat: true,
      lastSeenZone: "Unknown",
    },
    {
      id: "lion",
      name: "Lion",
      role: "Pos 5 Hard Support",
      alive: false,
      respawnSec: 28,
      missing: false,
      missingSec: 0,
      buybackReady: false,
      buybackCooldownSec: 240,
      buybackCost: 690,
      hasSmokeThreat: false,
      lastSeenZone: "Mid Tier 1",
    },
  ];

  const base: LiveMatchState = {
    source: "simulation",
    gameTimeSec: 1412, // 23:32
    mapState: "DOTA_GAMERULES_STATE_GAME_IN_PROGRESS",
    heroName: defaultHero.name,
    heroLevel: 16,
    side: "Radiant",
    hp: 1620,
    maxHp: 2140,
    mana: 520,
    maxMana: 760,
    gold: 2180,
    netWorth: 14250,
    kills: 6,
    deaths: 2,
    assists: 7,
    lastHits: 194,
    denies: 14,
    gpm: 605,
    xpm: 695,
    wardScore: 240,
    roshanStatus: "dead",
    roshanDeathTimeSec: 1200, // Slain at 20:00 -> Aegis up until 25:00, respawn 28:00-31:00
    aegisExpireTimeSec: 1500,
    tormentorDeathTimeSec: 1245,
    glyphCooldownSec: 112,
    scanCharges: 1,
    scanCooldownSec: 84,
    enemyGlyphReady: true,
    enemyGlyphCooldownSec: 0,
    buybackReady: true,
    buybackCooldownSec: 0,
    buybackCost: estimateBuybackCost(14250),
    playerZone: "Radiant Triangle",
    activeWardIds: ["w_river_bot", "w_rad_tri"],
    enemies,
    currentItems: ["Phase Boots", "Maelstrom", "Manta Style", "Magic Wand", "Town Portal Scroll"],
    skillBuildStep: defaultHero.skillOrder,
    nextTalent: defaultHero.talents.lvl15,
    recommendedItems: buildRecommendedItems(
      defaultHero.name,
      enemies.map((e) => e.name)
    ),
    warnings: [],
    voiceLog: [
      { id: "v-init", timeSec: 1412, text: "Three missing, care. Aegis active for 1m 28s." },
    ],
    events: [
      { timeSec: 1200, type: "objective", text: "Roshan slain by Radiant (Aegis active)" },
      { timeSec: 1245, type: "objective", text: "Tormentor claimed" },
      { timeSec: 1380, type: "kill", text: "Eliminated Lion near Mid Tier 1" },
    ],
  };

  base.warnings = computeWarnings(base);
  return base;
}

export function tickSimulation(prev: LiveMatchState): LiveMatchState {
  const nextTime = prev.gameTimeSec + 1;
  const isFarmTick = nextTime % 6 === 0;
  const addedGold = isFarmTick ? 58 : 2;
  const nextNetWorth = prev.netWorth + addedGold;
  const minutes = Math.max(1, nextTime / 60);

  const enemies = prev.enemies.map((enemy) => {
    if (!enemy.alive) {
      const nextRespawn = Math.max(0, enemy.respawnSec - 1);
      return {
        ...enemy,
        respawnSec: nextRespawn,
        alive: nextRespawn === 0,
        buybackCooldownSec: Math.max(0, enemy.buybackCooldownSec - 1),
        buybackReady: enemy.buybackCooldownSec <= 1,
      };
    }
    return {
      ...enemy,
      missingSec: enemy.missing ? enemy.missingSec + 1 : 0,
      buybackCooldownSec: Math.max(0, enemy.buybackCooldownSec - 1),
      buybackReady: enemy.buybackCooldownSec <= 1,
    };
  });

  const roshElapsed = prev.roshanDeathTimeSec !== null ? nextTime - prev.roshanDeathTimeSec : 0;
  const roshanStatus =
    prev.roshanDeathTimeSec !== null && roshElapsed < 480 ? "dead" : "alive";

  const next: LiveMatchState = {
    ...prev,
    gameTimeSec: nextTime,
    gold: prev.gold + addedGold,
    netWorth: nextNetWorth,
    lastHits: prev.lastHits + (nextTime % 7 === 0 ? 1 : 0),
    gpm: Math.round(nextNetWorth / minutes),
    roshanStatus,
    aegisExpireTimeSec:
      prev.aegisExpireTimeSec !== null && nextTime < prev.aegisExpireTimeSec
        ? prev.aegisExpireTimeSec
        : null,
    glyphCooldownSec: Math.max(0, prev.glyphCooldownSec - 1),
    enemyGlyphCooldownSec: Math.max(0, prev.enemyGlyphCooldownSec - 1),
    enemyGlyphReady: prev.enemyGlyphCooldownSec <= 1,
    scanCooldownSec: Math.max(0, prev.scanCooldownSec - 1),
    buybackCooldownSec: Math.max(0, prev.buybackCooldownSec - 1),
    buybackCost: estimateBuybackCost(nextNetWorth),
    enemies,
  };

  next.warnings = computeWarnings(next);
  return next;
}

export function parseValveGsiPayload(
  payload: Record<string, unknown>,
  previous: LiveMatchState
): LiveMatchState {
  const map = (payload.map as Record<string, unknown> | undefined) || {};
  const player = (payload.player as Record<string, unknown> | undefined) || {};
  const hero = (payload.hero as Record<string, unknown> | undefined) || {};
  const items = (payload.items as Record<string, unknown> | undefined) || {};

  const clockTime =
    typeof map.clock_time === "number" ? map.clock_time : previous.gameTimeSec;
  const heroNameRaw = typeof hero.name === "string" ? hero.name : "";
  const heroName = heroNameRaw ? formatHeroNameFromInternal(heroNameRaw) : previous.heroName;

  const teamName =
    typeof player.team_name === "string" && player.team_name.toLowerCase() === "dire"
      ? ("Dire" as Side)
      : ("Radiant" as Side);

  const parsedItems: string[] = [];
  for (let i = 0; i < 6; i++) {
    const slot = items[`slot${i}`] as Record<string, unknown> | undefined;
    if (slot && typeof slot.name === "string" && slot.name !== "empty") {
      parsedItems.push(
        slot.name
          .replace(/^item_/, "")
          .split("_")
          .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
          .join(" ")
      );
    }
  }

  const netWorth =
    typeof player.net_worth === "number"
      ? player.net_worth
      : typeof player.gold === "number"
      ? player.gold
      : previous.netWorth;

  const roshState = typeof map.roshan_state === "string" ? map.roshan_state : "";
  let roshanDeathTimeSec = previous.roshanDeathTimeSec;
  let aegisExpireTimeSec = previous.aegisExpireTimeSec;
  if (roshState === "alive") {
    roshanDeathTimeSec = null;
  } else if (roshState === "respawn_base" && previous.roshanStatus === "alive") {
    roshanDeathTimeSec = clockTime;
    aegisExpireTimeSec = clockTime + 300;
  }

  const next: LiveMatchState = {
    ...previous,
    source: "gsi",
    gameTimeSec: clockTime,
    mapState: typeof map.game_state === "string" ? map.game_state : previous.mapState,
    heroName,
    heroLevel: typeof hero.level === "number" ? hero.level : previous.heroLevel,
    side: teamName,
    hp: typeof hero.health === "number" ? hero.health : previous.hp,
    maxHp: typeof hero.max_health === "number" ? hero.max_health : previous.maxHp,
    mana: typeof hero.mana === "number" ? hero.mana : previous.mana,
    maxMana: typeof hero.max_mana === "number" ? hero.max_mana : previous.maxMana,
    gold: typeof player.gold === "number" ? player.gold : previous.gold,
    netWorth,
    kills: typeof player.kills === "number" ? player.kills : previous.kills,
    deaths: typeof player.deaths === "number" ? player.deaths : previous.deaths,
    assists: typeof player.assists === "number" ? player.assists : previous.assists,
    lastHits: typeof player.last_hits === "number" ? player.last_hits : previous.lastHits,
    denies: typeof player.denies === "number" ? player.denies : previous.denies,
    gpm: typeof player.gpm === "number" ? player.gpm : previous.gpm,
    xpm: typeof player.xpm === "number" ? player.xpm : previous.xpm,
    wardScore:
      typeof player.wards_purchased === "number"
        ? player.wards_purchased * 85
        : previous.wardScore,
    buybackCost:
      typeof hero.buyback_cost === "number" ? hero.buyback_cost : estimateBuybackCost(netWorth),
    buybackCooldownSec:
      typeof hero.buyback_cooldown === "number"
        ? hero.buyback_cooldown
        : previous.buybackCooldownSec,
    buybackReady:
      typeof hero.buyback_cooldown === "number"
        ? hero.buyback_cooldown === 0
        : previous.buybackReady,
    roshanStatus: roshState === "respawn_base" ? "dead" : "alive",
    roshanDeathTimeSec,
    aegisExpireTimeSec,
    currentItems: parsedItems.length > 0 ? parsedItems : previous.currentItems,
  };

  next.warnings = computeWarnings(next);
  return next;
}

export function buildSampleGsiPayload(hero = "npc_dota_hero_juggernaut", clockTime = 1480) {
  return {
    provider: { name: "Dota 2", appid: 570, version: 47, timestamp: Math.floor(Date.now() / 1000) },
    map: {
      name: "start",
      matchid: "8123456789",
      game_time: clockTime + 80,
      clock_time: clockTime,
      daytime: true,
      game_state: "DOTA_GAMERULES_STATE_GAME_IN_PROGRESS",
      roshan_state: "alive",
    },
    player: {
      team_name: "radiant",
      kills: 8,
      deaths: 2,
      assists: 9,
      last_hits: 218,
      denies: 16,
      gold: 2640,
      net_worth: 15890,
      gpm: 644,
      xpm: 725,
      wards_purchased: 3,
    },
    hero: {
      name: hero,
      level: 17,
      health: 1850,
      max_health: 2210,
      mana: 610,
      max_mana: 780,
      buyback_cost: 1422,
      buyback_cooldown: 0,
    },
    items: {
      slot0: { name: "item_phase_boots" },
      slot1: { name: "item_maelstrom" },
      slot2: { name: "item_manta" },
      slot3: { name: "item_blink" },
      slot4: { name: "item_magic_wand" },
      slot5: { name: "item_tpscroll" },
    },
    auth: { token: "personal_dota_coach_local" },
  };
}
