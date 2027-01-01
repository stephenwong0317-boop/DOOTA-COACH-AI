export function formatClock(seconds: number): string {
  const neg = seconds < 0;
  const abs = Math.abs(Math.floor(seconds));
  const mins = Math.floor(abs / 60);
  const secs = abs % 60;
  return `${neg ? "-" : ""}${mins}:${secs.toString().padStart(2, "0")}`;
}

export function formatShortDuration(seconds: number): string {
  const abs = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(abs / 60);
  const secs = abs % 60;
  return mins > 0 ? `${mins}m ${secs.toString().padStart(2, "0")}s` : `${secs}s`;
}

export interface RuneTimerSummary {
  powerInSec: number;
  powerActive: boolean;
  bountyInSec: number;
  waterInSec: number | null; // only spawns at 2:00 and 4:00
  wisdomInSec: number;
  lotusInSec: number;
  neutralStackInSec: number; // time until x:53 ideal stack window
  isStackWindow: boolean;
}

export function computeRuneTimers(gameTimeSec: number): RuneTimerSummary {
  const t = Math.max(0, Math.floor(gameTimeSec));

  // Power rune: starts 6:00 (360s), every 2:00 (120s)
  const powerInSec = t < 360 ? 360 - t : (120 - (t % 120)) % 120;
  const powerActive = t >= 360 && t % 120 <= 12;

  // Bounty rune: 0:00 then every 3:00 (180s)
  const bountyInSec = t === 0 ? 0 : (180 - (t % 180)) % 180;

  // Water rune: 2:00 (120s) and 4:00 (240s) only
  let waterInSec: number | null = null;
  if (t < 120) waterInSec = 120 - t;
  else if (t < 240) waterInSec = 240 - t;
  else waterInSec = null;

  // Wisdom rune: 7:00 (420s), every 7:00
  const wisdomInSec = (420 - (t % 420)) % 420;

  // Lotus Pool: 3:00 (180s), every 3:00
  const lotusInSec = (180 - (t % 180)) % 180;

  // Neutral camp stack cue: x:45..x:55 (target pull at x:53)
  const secInMin = t % 60;
  const isStackWindow = secInMin >= 45 && secInMin <= 55;
  const neutralStackInSec = secInMin <= 53 ? 53 - secInMin : 60 - secInMin + 53;

  return {
    powerInSec,
    powerActive,
    bountyInSec,
    waterInSec,
    wisdomInSec,
    lotusInSec,
    neutralStackInSec,
    isStackWindow,
  };
}

export interface RoshanTimerSummary {
  status: "alive" | "maybe" | "dead";
  label: string;
  minRespawnInSec: number | null; // 8:00 (480s)
  maxRespawnInSec: number | null; // 11:00 (660s)
  aegisInSec: number | null; // 5:00 (300s)
  progressPct: number;
}

export function computeRoshanTimers(
  gameTimeSec: number,
  roshanDeathTimeSec: number | null,
  aegisExpireTimeSec: number | null
): RoshanTimerSummary {
  if (roshanDeathTimeSec === null) {
    return {
      status: "alive",
      label: "Alive in pit",
      minRespawnInSec: 0,
      maxRespawnInSec: 0,
      aegisInSec: null,
      progressPct: 100,
    };
  }

  const elapsed = gameTimeSec - roshanDeathTimeSec;
  const aegisInSec = aegisExpireTimeSec !== null ? Math.max(0, aegisExpireTimeSec - gameTimeSec) : null;

  if (elapsed >= 660) {
    return {
      status: "alive",
      label: "Guaranteed Up",
      minRespawnInSec: 0,
      maxRespawnInSec: 0,
      aegisInSec: null,
      progressPct: 100,
    };
  }

  if (elapsed >= 480) {
    return {
      status: "maybe",
      label: "Respawn Window",
      minRespawnInSec: 0,
      maxRespawnInSec: Math.max(0, 660 - elapsed),
      aegisInSec,
      progressPct: Math.min(100, Math.round((elapsed / 660) * 100)),
    };
  }

  return {
    status: "dead",
    label: "Respawning",
    minRespawnInSec: Math.max(0, 480 - elapsed),
    maxRespawnInSec: Math.max(0, 660 - elapsed),
    aegisInSec,
    progressPct: Math.min(100, Math.round((elapsed / 660) * 100)),
  };
}

export interface TormentorTimerSummary {
  up: boolean;
  respawnInSec: number;
  label: string;
}

export function computeTormentorTimer(
  gameTimeSec: number,
  tormentorDeathTimeSec: number | null
): TormentorTimerSummary {
  if (gameTimeSec < 1200) {
    return {
      up: false,
      respawnInSec: 1200 - gameTimeSec,
      label: "First spawn",
    };
  }
  if (tormentorDeathTimeSec === null) {
    return { up: true, respawnInSec: 0, label: "Available" };
  }
  const left = tormentorDeathTimeSec + 600 - gameTimeSec;
  if (left <= 0) {
    return { up: true, respawnInSec: 0, label: "Respawned" };
  }
  return { up: false, respawnInSec: left, label: "Respawning" };
}

export function estimateBuybackCost(netWorth: number): number {
  return Math.round(200 + netWorth / 13);
}
