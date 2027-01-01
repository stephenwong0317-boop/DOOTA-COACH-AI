import type { Side } from "../types/dota";
import type { GankWarningEvent, MapZone } from "./enemyTracker";

export type MinimapReaderStatus = "off" | "reading" | "error";

export interface DetectedMapPoint {
  x: number; // normalized 0..1 (left to right)
  y: number; // normalized 0..1 (top to bottom)
  area: number;
  zone: MapZone;
  label?: string; // canonical hero name from enemy roster, or "enemy"
  confidence?: number;
}

export interface MinimapScanResult {
  status: MinimapReaderStatus;
  error: string | null;
  scannedAt: number;
  frameWidth: number;
  frameHeight: number;
  playerSide: Side;
  playerPositionDetected: boolean;
  playerPos: { x: number; y: number } | null;
  playerZone: MapZone | null;
  enemiesVisible: number;
  enemiesNearMe: number;
  enemiesMissing: number;
  alliesVisible: number;
  enemyPoints: DetectedMapPoint[];
  allyPoints: DetectedMapPoint[];
  enemyZones: string[];
  primaryThreatZone: string | null;
  confidence: "none" | "low" | "medium";
  gankWarnings?: GankWarningEvent[];
}

export interface RawBitmapInput {
  width: number;
  height: number;
  format: "bgra" | "rgba";
  dataBase64: string;
  playerSide?: Side;
  isDemoMode?: boolean;
  knownDeadEnemies?: number;
}

export function createEmptyMinimapState(status: MinimapReaderStatus = "off", error: string | null = null): MinimapScanResult {
  return {
    status,
    error,
    scannedAt: Date.now(),
    frameWidth: 0,
    frameHeight: 0,
    playerSide: "Radiant",
    playerPositionDetected: false,
    playerPos: null,
    playerZone: null,
    enemiesVisible: 0,
    enemiesNearMe: 0,
    enemiesMissing: 0,
    alliesVisible: 0,
    enemyPoints: [],
    allyPoints: [],
    enemyZones: [],
    primaryThreatZone: null,
    confidence: "none",
    gankWarnings: [],
  };
}

/**
 * Classifies a normalized minimap coordinate (x, y in 0..1) into one of the
 * 8 exact zones: "top", "mid", "bottom", "river top", "river bottom",
 * "Radiant jungle", "Dire jungle", or "base".
 */
export function classifyMinimapZone(x: number, y: number, _playerSide: Side): MapZone {
  // Base corners (Radiant bottom-left, Dire top-right)
  if ((x < 0.22 && y > 0.78) || (x > 0.78 && y < 0.22)) {
    return "base";
  }

  // Outer lane borders (top/left = top lane, right/bottom = bottom lane)
  if (x < 0.16 && y >= 0.08 && y <= 0.80) return "top";
  if (y < 0.16 && x >= 0.08 && x <= 0.80) return "top";
  if (x > 0.84 && y >= 0.20 && y <= 0.92) return "bottom";
  if (y > 0.84 && x >= 0.20 && x <= 0.92) return "bottom";

  // Mid lane around the center of the map
  if (Math.hypot(x - 0.5, y - 0.5) <= 0.145) {
    return "mid";
  }

  // Main diagonal river (x + y ≈ 1.0), split into river top and river bottom
  const riverDist = Math.abs(x + y - 1.0);
  if (riverDist < 0.08 && x > 0.18 && x < 0.82 && y > 0.18 && y < 0.82) {
    return x < 0.5 ? "river top" : "river bottom";
  }

  // Jungle halves separated by the river diagonal
  return x + y > 1.0 ? "Radiant jungle" : "Dire jungle";
}

interface BlobCandidate {
  sumX: number;
  sumY: number;
  area: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

function findConnectedBlobs(
  mask: Uint8Array,
  width: number,
  height: number,
  minArea: number,
  maxArea: number,
  minFillRatio = 0.30
): BlobCandidate[] {
  const visited = new Uint8Array(width * height);
  const blobs: BlobCandidate[] = [];
  const stack: number[] = [];

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      if (mask[idx] === 0 || visited[idx] === 1) continue;

      let area = 0;
      let sumX = 0;
      let sumY = 0;
      let minX = x;
      let maxX = x;
      let minY = y;
      let maxY = y;

      stack.length = 0;
      stack.push(idx);
      visited[idx] = 1;

      while (stack.length > 0) {
        const cur = stack.pop()!;
        const cy = Math.floor(cur / width);
        const cx = cur - cy * width;

        area += 1;
        sumX += cx;
        sumY += cy;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;

        // 8-connected neighbors
        for (let dy = -1; dy <= 1; dy++) {
          const ny = cy + dy;
          if (ny < 0 || ny >= height) continue;
          const rowOffset = ny * width;
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const nx = cx + dx;
            if (nx < 0 || nx >= width) continue;
            const nIdx = rowOffset + nx;
            if (mask[nIdx] === 1 && visited[nIdx] === 0) {
              visited[nIdx] = 1;
              stack.push(nIdx);
            }
          }
        }
      }

      if (area >= minArea && area <= maxArea) {
        const boxW = maxX - minX + 1;
        const boxH = maxY - minY + 1;
        const aspect = Math.max(boxW, boxH) / Math.max(1, Math.min(boxW, boxH));
        const fillRatio = area / Math.max(1, boxW * boxH);
        // Reject thin lines/arrows (aspect > 2.4) and hollow ping rings (fillRatio < 0.30)
        if (aspect <= 2.4 && fillRatio >= minFillRatio) {
          blobs.push({ sumX, sumY, area, minX, maxX, minY, maxY });
        }
      }
    }
  }

  return blobs.sort((a, b) => b.area - a.area);
}

/**
 * Pure-JS minimap marker detector operating solely on a cropped BGRA/RGBA bitmap.
 * Filters out tiny creep dots, oversized base towers, yellow/cyan wards, and hollow ping rings.
 * Never reads game memory or injects code.
 */
export function analyzeMinimapBitmap(input: RawBitmapInput): MinimapScanResult {
  const width = Math.floor(input.width);
  const height = Math.floor(input.height);
  const playerSide: Side = input.playerSide === "Dire" ? "Dire" : "Radiant";

  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 32 || height < 32 || width > 512 || height > 512) {
    return createEmptyMinimapState("error", "Invalid minimap frame dimensions.");
  }

  const rawBuffer = Buffer.from(input.dataBase64, "base64");
  const expectedBytes = width * height * 4;
  if (rawBuffer.length < expectedBytes) {
    return createEmptyMinimapState("error", `Incomplete minimap frame (${rawBuffer.length}/${expectedBytes} bytes).`);
  }

  const isBgra = input.format === "bgra";
  const totalPixels = width * height;
  const enemyMask = new Uint8Array(totalPixels);
  const allyMask = new Uint8Array(totalPixels);
  const selfMask = new Uint8Array(totalPixels);

  let brightnessSum = 0;

  for (let i = 0; i < totalPixels; i++) {
    const offset = i * 4;
    const r = isBgra ? rawBuffer[offset + 2] : rawBuffer[offset];
    const g = rawBuffer[offset + 1];
    const b = isBgra ? rawBuffer[offset] : rawBuffer[offset + 2];

    brightnessSum += (r + g + b) / 3;

    // Exclude yellow/gold observer wards and bright cyan/blue sentry wards or pings
    const isYellowWard = r >= 180 && g >= 165 && b <= 90;
    const isCyanSentry = b >= 180 && g >= 155 && r <= 110;
    if (isYellowWard || isCyanSentry) {
      continue;
    }

    // Saturated crimson/red markers (enemy hero icons / simple-color X marks)
    if (r >= 170 && g <= 95 && b <= 95 && r - g >= 80 && r - b >= 80) {
      enemyMask[i] = 1;
      continue;
    }

    // Saturated green markers (allied hero icons / arrows)
    if (g >= 155 && r <= 115 && b <= 125 && g - r >= 60 && g - b >= 45) {
      allyMask[i] = 1;
      continue;
    }

    // High-luminance white/silver player highlight marker
    if (r >= 225 && g >= 225 && b >= 225) {
      selfMask[i] = 1;
    }
  }

  const avgBrightness = brightnessSum / totalPixels;
  // Detect completely black / minimized frame
  if (avgBrightness < 2.5) {
    return createEmptyMinimapState("error", "Captured minimap frame is blank (black). Keep Dota 2 in Borderless Window mode.");
  }

  // Scale cluster thresholds proportionally to frame size (calibrated at 160x160)
  // Stricter minHeroArea rejects tiny lane creep dots; tighter maxHeroArea rejects towers/ancient structures
  const scaleFactor = (width * height) / (160 * 160);
  const minHeroArea = Math.max(5, Math.round(10 * scaleFactor));
  const maxHeroArea = Math.max(40, Math.round(280 * scaleFactor));

  const enemyBlobs = findConnectedBlobs(enemyMask, width, height, minHeroArea, maxHeroArea, 0.30).slice(0, 5);
  const allyBlobs = findConnectedBlobs(allyMask, width, height, minHeroArea, maxHeroArea, 0.30).slice(0, 5);
  const selfBlobs = findConnectedBlobs(
    selfMask,
    width,
    height,
    Math.max(4, Math.round(6 * scaleFactor)),
    Math.max(30, Math.round(180 * scaleFactor)),
    0.30
  );

  const enemyPoints: DetectedMapPoint[] = enemyBlobs.map((b) => {
    const x = b.sumX / b.area / width;
    const y = b.sumY / b.area / height;
    return {
      x: Number(x.toFixed(3)),
      y: Number(y.toFixed(3)),
      area: b.area,
      zone: classifyMinimapZone(x, y, playerSide),
      label: "enemy",
    };
  });

  const allyPoints: DetectedMapPoint[] = allyBlobs.map((b) => {
    const x = b.sumX / b.area / width;
    const y = b.sumY / b.area / height;
    return {
      x: Number(x.toFixed(3)),
      y: Number(y.toFixed(3)),
      area: b.area,
      zone: classifyMinimapZone(x, y, playerSide),
    };
  });

  let playerPos: { x: number; y: number } | null = null;
  let playerZone: MapZone | null = null;
  if (selfBlobs.length > 0) {
    const best = selfBlobs[0];
    const px = best.sumX / best.area / width;
    const py = best.sumY / best.area / height;
    playerPos = {
      x: Number(px.toFixed(3)),
      y: Number(py.toFixed(3)),
    };
    playerZone = classifyMinimapZone(px, py, playerSide);
  }

  let enemiesNearMe = 0;
  if (playerPos) {
    const nearRadius = 0.25;
    for (const ep of enemyPoints) {
      const dist = Math.hypot(ep.x - playerPos.x, ep.y - playerPos.y);
      if (dist <= nearRadius) {
        enemiesNearMe += 1;
      }
    }
  }

  const deadCount = Math.max(0, Math.min(5, Math.floor(input.knownDeadEnemies ?? 0)));
  const isDemo = Boolean(input.isDemoMode);
  const enemiesVisible = isDemo ? 0 : enemyPoints.length;
  const enemiesMissing = isDemo ? 0 : Math.max(0, 5 - enemiesVisible - deadCount);

  const zoneCounts = new Map<string, number>();
  for (const ep of enemyPoints) {
    zoneCounts.set(ep.zone, (zoneCounts.get(ep.zone) || 0) + 1);
  }
  const sortedZones = [...zoneCounts.entries()].sort((a, b) => b[1] - a[1]);
  const enemyZones = sortedZones.map(([z]) => z);
  const primaryThreatZone = sortedZones[0]?.[0] || null;

  const confidence: MinimapScanResult["confidence"] =
    enemyPoints.length === 0 && allyPoints.length === 0
      ? "none"
      : playerPos !== null || enemyPoints.length >= 2
      ? "medium"
      : "low";

  return {
    status: "reading",
    error: null,
    scannedAt: Date.now(),
    frameWidth: width,
    frameHeight: height,
    playerSide,
    playerPositionDetected: playerPos !== null,
    playerPos,
    playerZone,
    enemiesVisible,
    enemiesNearMe: isDemo ? 0 : enemiesNearMe,
    enemiesMissing,
    alliesVisible: isDemo ? 0 : allyPoints.length,
    enemyPoints: isDemo ? [] : enemyPoints,
    allyPoints: isDemo ? [] : allyPoints,
    enemyZones: isDemo ? [] : enemyZones,
    primaryThreatZone: isDemo ? null : primaryThreatZone,
    confidence: isDemo ? "none" : confidence,
    gankWarnings: [],
  };
}
