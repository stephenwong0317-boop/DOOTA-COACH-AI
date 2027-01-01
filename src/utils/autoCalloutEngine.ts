import type { CoachCalloutTone, LiveCalloutMessage } from "../components/LiveCoachCaption";
import type { LiveMatchState, VoiceLanguage } from "../types/dota";
import type { MinimapScanResult } from "./minimapAnalyzer";
import type { EnemyRosterState, GankWarningEvent } from "./enemyTracker";
import { computeRoshanTimers, computeRuneTimers, formatClock } from "./timers";

const NUMBER_WORDS = ["ZERO", "ONE", "TWO", "THREE", "FOUR", "FIVE"];

function numberWord(n: number): string {
  return NUMBER_WORDS[Math.max(0, Math.min(5, Math.round(n)))] || String(n);
}

/**
 * Computes honest death risk percentage from either:
 * 1) Real minimap detections (visible enemies near me, missing enemies, HP%) when reading is active, OR
 * 2) Explicit simulation preview mode.
 * Returns null in Demo Hero mode or whenever real enemy data is unavailable.
 */
export function computeDeathRiskPct(
  state: LiveMatchState,
  minimap?: MinimapScanResult | null
): number | null {
  if (state.isDemoMode) return null;

  const hpPct = state.maxHp > 0 ? state.hp / state.maxHp : 1;

  // Live minimap-driven risk calculation (real screenshot detections only)
  if (state.source === "gsi" && minimap && minimap.status === "reading" && !minimap.error) {
    // Only calculate when the minimap frame actually has usable confidence/markers
    if (minimap.enemiesVisible === 0 && !minimap.playerPositionDetected) {
      return null;
    }

    let risk = 5;
    risk += minimap.enemiesNearMe * 18;
    risk += Math.min(5, minimap.enemiesMissing) * 6;
    if (hpPct < 0.7) risk += 8;
    if (hpPct < 0.45) risk += 20;
    if (hpPct < 0.28) risk += 18;
    if (!state.buybackReady) risk += 10;
    if (state.aegisExpireTimeSec !== null && state.gameTimeSec < state.aegisExpireTimeSec) {
      risk -= 14;
    }

    return Math.max(5, Math.min(92, Math.round(risk)));
  }

  // Fallback for explicit preview/simulation mode (never in live GSI mode without minimap)
  if (!state.enemyDataAvailable || state.enemies.length === 0) {
    return null;
  }

  const missingAlive = state.enemies.filter((e) => e.alive && e.missing);
  const missingLong = missingAlive.filter((e) => e.missingSec >= 10);

  let risk = 5;
  risk += missingAlive.length * 8;
  risk += missingLong.length * 5;
  if (hpPct < 0.65) risk += 10;
  if (hpPct < 0.42) risk += 22;
  if (!state.buybackReady) risk += 14;
  if (state.aegisExpireTimeSec !== null && state.gameTimeSec < state.aegisExpireTimeSec) {
    risk -= 12;
  }

  return Math.max(5, Math.min(88, Math.round(risk)));
}

export interface CalloutTracker {
  lastEventKeys: Map<string, number>;
  lastRiskBucket: string | null;
  fightSamples: Array<{ timeSec: number; allyScore: number; enemyScore: number }>;
  lastFightReportedKey: string | null;
  lastEmittedHeadline: string | null;
  announcedRosterKey: string | null;
  lastGlobalCalloutMs: number;
}

export function createCalloutTracker(): CalloutTracker {
  return {
    lastEventKeys: new Map<string, number>(),
    lastRiskBucket: null,
    fightSamples: [],
    lastFightReportedKey: null,
    lastEmittedHeadline: null,
    announcedRosterKey: null,
    lastGlobalCalloutMs: 0,
  };
}

function canEmit(tracker: CalloutTracker, key: string, nowMs: number, cooldownMs: number): boolean {
  const prev = tracker.lastEventKeys.get(key) || 0;
  if (nowMs - prev < cooldownMs) return false;
  tracker.lastEventKeys.set(key, nowMs);
  return true;
}

function makeCallout(
  key: string,
  headline: string,
  tone: CoachCalloutTone,
  riskPct?: number
): LiveCalloutMessage {
  return {
    id: `${key}-${Date.now()}`,
    headline: headline.toUpperCase(),
    tone,
    riskPct,
    createdAt: Date.now(),
    durationMs: 5000,
  };
}

/**
 * Event-driven callout engine for the live in-game overlay.
 * - Speaks only when something important actually changes
 * - Uses only real Valve GSI telemetry and real minimap screenshot detections
 */
export function evaluateCoachCallout(
  state: LiveMatchState,
  minimap: MinimapScanResult | null,
  lang: VoiceLanguage,
  tracker: CalloutTracker,
  nowMs = Date.now(),
  roster?: EnemyRosterState | null,
  gankWarnings?: GankWarningEvent[] | null
): LiveCalloutMessage | null {
  // Demo Hero mode: stay quiet — never invent enemy warnings or death risk.
  if (state.isDemoMode) {
    return null;
  }

  // 0a. Announce the confirmed 5 enemy heroes ONCE per match/roster update
  if (roster && roster.complete && roster.heroes.length === 5) {
    const rosterKey = `${roster.matchKey || "match"}:${roster.heroes.join(",")}`;
    if (tracker.announcedRosterKey !== rosterKey) {
      tracker.announcedRosterKey = rosterKey;
      tracker.lastGlobalCalloutMs = nowMs;
      const list = roster.heroes.map((h) => h.toUpperCase()).join(", ");
      const text = `ENEMIES: ${list}`;
      tracker.lastEmittedHeadline = text;
      return makeCallout("roster-complete", text, "warning");
    }
  }

  // 0b. Possible gank warnings (per-hero cooldown 35s, global spacing 8s, one callout at a time)
  const warnings = gankWarnings ?? minimap?.gankWarnings ?? [];
  if (warnings.length > 0 && nowMs - tracker.lastGlobalCalloutMs >= 8000) {
    for (const w of warnings) {
      const heroKey = `gank-${w.heroName.toLowerCase()}`;
      if (canEmit(tracker, heroKey, nowMs, 35000)) {
        tracker.lastGlobalCalloutMs = nowMs;
        tracker.lastEmittedHeadline = w.message;
        return makeCallout(heroKey, w.message, "danger");
      }
    }
  }

  // 1. Track real team fight score swings (from Valve GSI radiant_score / dire_score)
  if (state.allyScore !== null && state.enemyScore !== null) {
    const lastSample = tracker.fightSamples[tracker.fightSamples.length - 1];
    if (!lastSample || lastSample.allyScore !== state.allyScore || lastSample.enemyScore !== state.enemyScore) {
      tracker.fightSamples.push({
        timeSec: state.gameTimeSec,
        allyScore: state.allyScore,
        enemyScore: state.enemyScore,
      });
    }
    // Keep last 45 seconds of score history
    const cutoff = state.gameTimeSec - 45;
    while (tracker.fightSamples.length > 1 && tracker.fightSamples[0].timeSec < cutoff) {
      tracker.fightSamples.shift();
    }

    if (tracker.fightSamples.length >= 2) {
      const oldest = tracker.fightSamples[0];
      const allyGain = state.allyScore - oldest.allyScore;
      const enemyGain = state.enemyScore - oldest.enemyScore;
      const totalKills = allyGain + enemyGain;
      const fightKey = `${state.allyScore}-${state.enemyScore}`;

      if (totalKills >= 3 && Math.abs(allyGain - enemyGain) >= 2 && tracker.lastFightReportedKey !== fightKey) {
        tracker.lastFightReportedKey = fightKey;
        if (canEmit(tracker, "fight-swing", nowMs, 18000)) {
          const text =
            allyGain > enemyGain
              ? lang === "fil-PH"
                ? `Lamang tayo sa laban, ${allyGain} to ${enemyGain}.`
                : `We are winning the fight, ${allyGain} to ${enemyGain}.`
              : lang === "fil-PH"
              ? `Dehado tayo sa laban, ${allyGain} to ${enemyGain}. Atras.`
              : `We are losing the fight, ${allyGain} to ${enemyGain}. Back off.`;
          tracker.lastEmittedHeadline = text;
          return makeCallout("fight", text, allyGain > enemyGain ? "positive" : "danger");
        }
      }
    }
  }

  // 2. Real minimap-based death risk (fires only when risk band or threat meaningfully changes)
  const minimapLive = Boolean(minimap && minimap.status === "reading" && !minimap.error);
  const riskPct = computeDeathRiskPct(state, minimap);
  const hpPct = state.maxHp > 0 ? state.hp / state.maxHp : 1;

  if (minimapLive && minimap && riskPct !== null) {
    const near = minimap.enemiesNearMe;
    const missing = minimap.enemiesMissing;
    const zone = minimap.primaryThreatZone;
    const bucket = `${Math.floor(riskPct / 15)}-${near}-${zone || "none"}`;

    if (bucket !== tracker.lastRiskBucket) {
      tracker.lastRiskBucket = bucket;

      if (near >= 2 && riskPct >= 35 && canEmit(tracker, "minimap-danger", nowMs, 14000)) {
        const where = zone ? ` in ${zone}` : "";
        const text =
          lang === "fil-PH"
            ? `${riskPct}% death risk. ${numberWord(near)} kalaban malapit${where}. Ingat.`
            : `${riskPct}% death risk. ${numberWord(near)} of them ahead${where}. Careful.`;
        tracker.lastEmittedHeadline = text;
        return makeCallout("risk", text, "danger", riskPct);
      }

      if (missing >= 3 && riskPct >= 30 && canEmit(tracker, "minimap-missing", nowMs, 22000)) {
        const text =
          lang === "fil-PH"
            ? `${riskPct}% death risk. ${numberWord(missing)} nawawala sa mapa. Ingat.`
            : `${riskPct}% death risk. ${numberWord(missing)} missing on map. Careful.`;
        tracker.lastEmittedHeadline = text;
        return makeCallout("missing", text, "warning", riskPct);
      }
    }
  }

  // 3. No buyback + low HP / real danger warning
  if (!state.buybackReady && hpPct < 0.55 && state.gameTimeSec > 600) {
    if (canEmit(tracker, "no-buyback-low", nowMs, 45000)) {
      const text =
        lang === "fil-PH"
          ? "Walang buyback. Huwag lumaban dito."
          : "No buyback. Do not fight here.";
      tracker.lastEmittedHeadline = text;
      return makeCallout("no-bb", text, "danger");
    }
  }

  // 4. Roshan 30s respawn window / Aegis 30s expiry (once per cycle)
  const roshan = computeRoshanTimers(
    state.gameTimeSec,
    state.roshanDeathTimeSec,
    state.aegisExpireTimeSec
  );
  if (roshan.status === "dead" && roshan.minRespawnInSec !== null && roshan.minRespawnInSec <= 30 && roshan.minRespawnInSec > 0) {
    const key = `rosh-${state.roshanDeathTimeSec}`;
    if (canEmit(tracker, key, nowMs, 240000)) {
      const text =
        lang === "fil-PH"
          ? "Roshan window sa 30 segundo. Mag-ready ng sentry."
          : "Roshan is up in 30. Get vision ready.";
      tracker.lastEmittedHeadline = text;
      return makeCallout("rosh", text, "warning");
    }
  }
  if (roshan.aegisInSec !== null && roshan.aegisInSec <= 30 && roshan.aegisInSec > 0) {
    const key = `aegis-${state.aegisExpireTimeSec}`;
    if (canEmit(tracker, key, nowMs, 240000)) {
      const text =
        lang === "fil-PH"
          ? `Mauubos ang Aegis sa ${roshan.aegisInSec} segundo.`
          : `Aegis expiring in ${roshan.aegisInSec} seconds.`;
      tracker.lastEmittedHeadline = text;
      return makeCallout("aegis", text, "warning");
    }
  }

  // 5. Power rune 15s window (once per 2-minute spawn)
  const runes = computeRuneTimers(state.gameTimeSec);
  if (state.gameTimeSec >= 340 && runes.powerInSec <= 15 && runes.powerInSec > 0) {
    const windowIdx = Math.floor((state.gameTimeSec + 20) / 120);
    const key = `power-rune-${windowIdx}`;
    if (canEmit(tracker, key, nowMs, 90000)) {
      const text =
        lang === "fil-PH"
          ? `Power rune sa ${runes.powerInSec} segundo. Kontrolin ang ilog.`
          : `Power rune in ${runes.powerInSec} seconds. Secure river.`;
      tracker.lastEmittedHeadline = text;
      return makeCallout("rune", text, "warning");
    }
  }

  // 6. Real player death reminder (no spam)
  if (state.hp === 0 && state.maxHp > 0 && state.buybackReady && state.gameTimeSec > 900) {
    if (canEmit(tracker, `dead-bb-${state.deaths}`, nowMs, 60000)) {
      const text =
        lang === "fil-PH"
          ? "Handa ang buyback mo. Suriin kung sulit ipagtanggol."
          : "Buyback ready. Check if the fight is worth it.";
      tracker.lastEmittedHeadline = text;
      return makeCallout("dead-bb", text, "warning");
    }
  }

  return null;
}

/**
 * Legacy helper kept for the Command Deck preview view and unit tests.
 * Never returns hardcoded mock enemies in live GSI mode.
 */
export function generateContextualCallout(
  state: LiveMatchState,
  lang: VoiceLanguage,
  rotationIndex: number,
  minimap?: MinimapScanResult | null
): LiveCalloutMessage | null {
  if (state.isDemoMode) {
    return null;
  }

  const riskPct = computeDeathRiskPct(state, minimap);
  const canEvaluateEnemies = state.enemyDataAvailable && state.enemies.length > 0;
  const missingAlive = canEvaluateEnemies
    ? state.enemies.filter((e) => e.alive && e.missing)
    : [];
  const missingNames = missingAlive
    .slice(0, 2)
    .map((e) => e.name)
    .join(" and ");

  const roshan = computeRoshanTimers(
    state.gameTimeSec,
    state.roshanDeathTimeSec,
    state.aegisExpireTimeSec
  );
  const runes = computeRuneTimers(state.gameTimeSec);

  const candidates: Array<{
    headline: string;
    tone: CoachCalloutTone;
    riskPct?: number;
  }> = [];

  if (canEvaluateEnemies && missingAlive.length >= 3 && riskPct !== null) {
    candidates.push({
      headline: `${riskPct}% death risk. ${missingNames} are missing. Careful.`,
      tone: "danger",
      riskPct,
    });
  }
  if (!state.buybackReady) {
    candidates.push({
      headline: "No buyback. Do not fight here.",
      tone: "danger",
    });
  }
  if (roshan.aegisInSec !== null && roshan.aegisInSec <= 45 && roshan.aegisInSec > 0) {
    candidates.push({
      headline: `Aegis expiring in ${formatClock(roshan.aegisInSec)}.`,
      tone: "warning",
    });
  }
  if (roshan.status === "dead" && roshan.minRespawnInSec !== null && roshan.minRespawnInSec <= 45) {
    candidates.push({
      headline: "Roshan is up in 30. Get vision ready.",
      tone: "warning",
    });
  }
  if (state.gameTimeSec >= 345 && runes.powerInSec <= 25 && runes.powerInSec > 0) {
    candidates.push({
      headline: `Power rune spawning in ${runes.powerInSec} seconds.`,
      tone: "warning",
    });
  }

  if (candidates.length === 0) {
    if (canEvaluateEnemies && riskPct !== null) {
      candidates.push({
        headline: `${riskPct}% death risk. ${missingNames || "Enemies"} off map. Careful.`,
        tone: riskPct >= 30 ? "danger" : "warning",
        riskPct,
      });
    } else {
      return null;
    }
  }

  const pick = candidates[rotationIndex % candidates.length];
  return makeCallout(`call-${rotationIndex}`, pick.headline, pick.tone, pick.riskPct);
}
