import type { Side } from "../types/dota";

export type MapZone =
  | "top"
  | "mid"
  | "bottom"
  | "river top"
  | "river bottom"
  | "Radiant jungle"
  | "Dire jungle"
  | "base";

export interface TrackedEnemyHero {
  name: string;
  visible: boolean;
  dead: boolean;
  deadConfidence: "likely_dead" | "alive" | "unknown";
  lastSeenZone: MapZone | null;
  lastSeenPos: { x: number; y: number } | null;
  lastSeenAtMs: number | null;
  missing: boolean;
  missingSec: number;
}

export interface GankWarningEvent {
  id: string;
  heroName: string; // identified enemy hero or "enemy"
  fromZone: MapZone;
  targetLane: MapZone;
  missingSec: number;
  message: string;
  severity: "high" | "medium";
}

export interface EnemyRosterState {
  matchKey: string;
  enemySide: Side;
  playerSide: Side;
  heroes: string[]; // up to 5 canonical enemy hero names
  confirmedCount: number;
  complete: boolean;
  source: "gemini" | "manual" | "none";
  retryCount: number;
  lastAttemptAtMs: number | null;
  lastError: string | null;
  announced: boolean;
  deadDetectionSupported: boolean;
  deadDetectionNote: string;
  tracked: TrackedEnemyHero[];
}

export function createEmptyRosterState(playerSide: Side = "Radiant", matchKey = ""): EnemyRosterState {
  return {
    matchKey,
    playerSide,
    enemySide: playerSide === "Radiant" ? "Dire" : "Radiant",
    heroes: [],
    confirmedCount: 0,
    complete: false,
    source: "none",
    retryCount: 0,
    lastAttemptAtMs: null,
    lastError: null,
    announced: false,
    deadDetectionSupported: false,
    deadDetectionNote: "Top bar not scanned yet.",
    tracked: [],
  };
}

export function syncRosterTrackedHeroes(roster: EnemyRosterState): EnemyRosterState {
  const prevByName = new Map(roster.tracked.map((t) => [t.name.toLowerCase(), t]));
  const tracked: TrackedEnemyHero[] = roster.heroes.map((name) => {
    const existing = prevByName.get(name.toLowerCase());
    if (existing) return existing;
    return {
      name,
      visible: false,
      dead: false,
      deadConfidence: "unknown",
      lastSeenZone: null,
      lastSeenPos: null,
      lastSeenAtMs: null,
      missing: false,
      missingSec: 0,
    };
  });
  return {
    ...roster,
    confirmedCount: roster.heroes.length,
    complete: roster.heroes.length === 5,
    tracked,
  };
}

const ZONE_CENTERS: Record<MapZone, { x: number; y: number }> = {
  top: { x: 0.14, y: 0.22 },
  mid: { x: 0.5, y: 0.5 },
  bottom: { x: 0.84, y: 0.78 },
  "river top": { x: 0.34, y: 0.35 },
  "river bottom": { x: 0.66, y: 0.65 },
  "Radiant jungle": { x: 0.64, y: 0.74 },
  "Dire jungle": { x: 0.34, y: 0.24 },
  base: { x: 0.12, y: 0.88 },
};

export function getZoneCenter(zone: MapZone, playerSide: Side): { x: number; y: number } {
  if (zone === "base") {
    return playerSide === "Radiant" ? { x: 0.12, y: 0.88 } : { x: 0.88, y: 0.12 };
  }
  return ZONE_CENTERS[zone];
}

export interface MinimapHeroObservation {
  name: string; // canonical name from roster, OR "enemy"
  x: number;
  y: number;
  zone: MapZone;
  confidence: number;
}

/**
 * Updates last-seen location/time for each of the 5 tracked enemy heroes.
 * A living hero not seen for >= 8 seconds is marked MISSING.
 */
export function updateTrackedHeroes(
  roster: EnemyRosterState,
  observations: MinimapHeroObservation[],
  deadSlots: Array<{ dead: boolean; deadConfidence: "likely_dead" | "alive" | "unknown" }> | null,
  nowMs: number
): EnemyRosterState {
  const seenNames = new Map<string, MinimapHeroObservation>();
  for (const obs of observations) {
    if (obs.name && obs.name !== "enemy") {
      const key = obs.name.toLowerCase();
      const prev = seenNames.get(key);
      if (!prev || obs.confidence > prev.confidence) {
        seenNames.set(key, obs);
      }
    }
  }

  const tracked: TrackedEnemyHero[] = roster.tracked.map((hero, idx) => {
    const slotDead = deadSlots && deadSlots[idx] ? deadSlots[idx] : null;
    const isDead = slotDead ? slotDead.dead : hero.dead;
    const deadConfidence = slotDead ? slotDead.deadConfidence : hero.deadConfidence;
    const seen = seenNames.get(hero.name.toLowerCase());

    if (seen) {
      return {
        ...hero,
        visible: true,
        dead: false,
        deadConfidence: slotDead?.deadConfidence === "likely_dead" ? "alive" : deadConfidence,
        lastSeenZone: seen.zone,
        lastSeenPos: { x: seen.x, y: seen.y },
        lastSeenAtMs: nowMs,
        missing: false,
        missingSec: 0,
      };
    }

    if (isDead) {
      return {
        ...hero,
        visible: false,
        dead: true,
        deadConfidence,
        missing: false,
        missingSec: 0,
      };
    }

    if (hero.lastSeenAtMs === null) {
      return {
        ...hero,
        visible: false,
        dead: false,
        deadConfidence,
        missing: false,
        missingSec: 0,
      };
    }

    const missingSec = Math.max(0, Math.floor((nowMs - hero.lastSeenAtMs) / 1000));
    return {
      ...hero,
      visible: false,
      dead: false,
      deadConfidence,
      missing: missingSec >= 8,
      missingSec,
    };
  });

  return {
    ...roster,
    tracked,
  };
}

function zoneToCalloutLabel(zone: MapZone): string {
  return zone.toUpperCase();
}

function isLaneZone(zone: MapZone): boolean {
  return zone === "top" || zone === "mid" || zone === "bottom";
}

/**
 * Evaluates possible gank warnings based on:
 * - Enemy's last seen location & time missing (>= 8s)
 * - Distance from last seen location to player's lane/position
 * - Never claims certainty ("POSSIBLE GANK")
 */
export function evaluateGankWarnings(
  roster: EnemyRosterState,
  playerPos: { x: number; y: number } | null,
  playerZone: MapZone | null,
  playerSide: Side
): GankWarningEvent[] {
  if (!playerPos || !playerZone) return [];
  // Don't emit gank alerts when player is sitting in base fountain
  if (playerZone === "base") return [];

  const warnings: GankWarningEvent[] = [];
  const laneName = isLaneZone(playerZone) ? zoneToCalloutLabel(playerZone) : zoneToCalloutLabel(playerZone);

  for (const hero of roster.tracked) {
    if (hero.dead || hero.visible || !hero.missing || !hero.lastSeenZone || !hero.lastSeenPos) {
      continue;
    }
    if (hero.missingSec < 8 || hero.missingSec > 45) continue;

    const dist = Math.hypot(hero.lastSeenPos.x - playerPos.x, hero.lastSeenPos.y - playerPos.y);
    // Estimate max normalized distance an enemy could reasonably travel while missing
    // (~0.028 map units/sec roughly corresponds to ~360-400 MS walking + Fog wrap)
    const reachableDist = hero.missingSec * 0.032 + 0.12;
    if (dist <= reachableDist && dist <= 0.72) {
      const fromLabel = zoneToCalloutLabel(hero.lastSeenZone);
      const who = hero.name.toUpperCase();
      warnings.push({
        id: `gank-${hero.name.toLowerCase().replace(/\s+/g, "-")}-${playerZone}`,
        heroName: hero.name,
        fromZone: hero.lastSeenZone,
        targetLane: playerZone,
        missingSec: hero.missingSec,
        severity: dist <= 0.36 ? "high" : "medium",
        message: `${who} MISSING FROM ${fromLabel} ${hero.missingSec} SECONDS. POSSIBLE GANK ${laneName}. BACK OFF.`,
      });
    }
  }

  return warnings.sort((a, b) => (a.severity === b.severity ? b.missingSec - a.missingSec : a.severity === "high" ? -1 : 1));
}

/**
 * Local zero-API dead-portrait detector for the 5 enemy slots in the top hero bar.
 * In Dota 2, dead hero portraits are desaturated (grayscale) and darkened.
 */
export function detectTopBarDeadSlots(
  bgraOrRgba: Buffer,
  width: number,
  height: number,
  format: "bgra" | "rgba"
): {
  supported: boolean;
  note: string;
  slots: Array<{ dead: boolean; deadConfidence: "likely_dead" | "alive" | "unknown"; avgSat: number; avgLum: number }>;
} {
  const isBgra = format === "bgra";
  const slotCount = 5;
  const slotW = width / slotCount;
  const slots: Array<{ dead: boolean; deadConfidence: "likely_dead" | "alive" | "unknown"; avgSat: number; avgLum: number }> = [];

  if (width < 100 || height < 20 || bgraOrRgba.length < width * height * 4) {
    return {
      supported: false,
      note: "Top bar frame too small to detect dead heroes reliably.",
      slots: Array.from({ length: 5 }, () => ({
        dead: false,
        deadConfidence: "unknown" as const,
        avgSat: 0,
        avgLum: 0,
      })),
    };
  }

  let validSlots = 0;
  for (let s = 0; s < slotCount; s++) {
    const x0 = Math.floor(s * slotW + slotW * 0.16);
    const x1 = Math.floor((s + 1) * slotW - slotW * 0.16);
    const y0 = Math.floor(height * 0.14);
    const y1 = Math.floor(height * 0.68); // exclude bottom HP/respawn bar

    let satSum = 0;
    let lumSum = 0;
    let count = 0;

    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const idx = (y * width + x) * 4;
        const r = isBgra ? bgraOrRgba[idx + 2] : bgraOrRgba[idx];
        const g = bgraOrRgba[idx + 1];
        const b = isBgra ? bgraOrRgba[idx] : bgraOrRgba[idx + 2];
        const max = Math.max(r, g, b);
        const min = Math.min(r, g, b);
        const sat = max > 0 ? (max - min) / max : 0;
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        satSum += sat;
        lumSum += lum;
        count += 1;
      }
    }

    const avgSat = count > 0 ? satSum / count : 0;
    const avgLum = count > 0 ? lumSum / count : 0;
    if (avgLum > 8) validSlots += 1;

    // Dead Dota 2 portraits are strongly desaturated grayscale and darkened
    if (avgLum < 8) {
      slots.push({ dead: false, deadConfidence: "unknown", avgSat, avgLum });
    } else if (avgSat < 0.11 && avgLum < 95) {
      slots.push({ dead: true, deadConfidence: "likely_dead", avgSat, avgLum });
    } else {
      slots.push({ dead: false, deadConfidence: "alive", avgSat, avgLum });
    }
  }

  const supported = validSlots >= 4;
  return {
    supported,
    note: supported
      ? "Dead status estimated from top-bar portrait desaturation."
      : "Top bar contrast too low to detect dead heroes reliably.",
    slots,
  };
}
