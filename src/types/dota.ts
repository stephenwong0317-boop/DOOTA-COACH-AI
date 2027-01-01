export type AppTab = "overlay" | "draft" | "review" | "history" | "gsi";

export type Side = "Radiant" | "Dire";

export type RolePosition =
  | "Pos 1 Carry"
  | "Pos 2 Mid"
  | "Pos 3 Offlane"
  | "Pos 4 Soft Support"
  | "Pos 5 Hard Support";

export type RankTier =
  | "Herald"
  | "Guardian"
  | "Crusader"
  | "Archon"
  | "Legend"
  | "Ancient"
  | "Divine"
  | "Immortal";

export type VoiceLanguage = "en-US" | "es-ES" | "ru-RU" | "zh-CN" | "fil-PH";

export type Talkativeness = "quiet" | "balanced" | "active";

export interface CoachAlertsConfig {
  roshan: boolean;
  runes: boolean;
  neutralStack: boolean;
  tormentor: boolean;
  missingHeroes: boolean;
  dangerWarnings: boolean;
  wardSuggestions: boolean;
  itemTips: boolean;
}

export interface CoachSettings {
  overlayOpacity: number; // 0.35 to 1.0
  compactOverlay: boolean;
  hideHotkey: string; // e.g. "F9"
  role: RolePosition;
  rank: RankTier;
  voiceEnabled: boolean;
  voiceLanguage: VoiceLanguage;
  voiceName: string;
  voiceVolume: number; // 0 to 1
  talkativeness: Talkativeness;
  autoCallouts: boolean;
  screenCaptureEnabled: boolean;
  alerts: CoachAlertsConfig;
}

export interface EnemyHeroLive {
  id: string;
  name: string;
  role: RolePosition;
  alive: boolean;
  respawnSec: number;
  missing: boolean;
  missingSec: number;
  buybackReady: boolean;
  buybackCooldownSec: number;
  buybackCost: number;
  hasSmokeThreat: boolean;
  lastSeenZone: string;
}

export interface DangerWarning {
  id: string;
  severity: "high" | "medium";
  title: string;
  detail: string;
  voiceCue?: string;
}

export interface WardSpot {
  id: string;
  name: string;
  side: Side | "River";
  x: number; // percentage 0..100 on minimap
  y: number; // percentage 0..100 on minimap
  kind: "Observer" | "Sentry";
  priority: "High" | "Standard";
  rationale: string;
}

export interface LiveMatchState {
  source: "simulation" | "gsi";
  gameTimeSec: number; // negative during horn countdown, positive after 0:00
  mapState: string;
  mapName: string;
  customGameName: string;
  isDemoMode: boolean;
  enemyDataAvailable: boolean;
  enemyInfoMessage: string | null;
  heroName: string;
  heroLevel: number;
  side: Side;
  hp: number;
  maxHp: number;
  mana: number;
  maxMana: number;
  gold: number;
  netWorth: number;
  kills: number;
  deaths: number;
  assists: number;
  allyScore: number | null;
  enemyScore: number | null;
  lastHits: number;
  denies: number;
  gpm: number;
  xpm: number;
  wardScore: number;
  roshanStatus: "alive" | "dead";
  roshanDeathTimeSec: number | null;
  aegisExpireTimeSec: number | null;
  tormentorDeathTimeSec: number | null;
  glyphCooldownSec: number;
  scanCharges: number;
  scanCooldownSec: number;
  enemyGlyphReady: boolean;
  enemyGlyphCooldownSec: number;
  buybackReady: boolean;
  buybackCooldownSec: number;
  buybackCost: number;
  playerZone: string;
  activeWardIds: string[];
  enemies: EnemyHeroLive[];
  currentItems: string[];
  skillBuildStep: string;
  nextTalent: string;
  recommendedItems: Array<{ item: string; timing: string; reason: string; priority: "Core" | "Situational" }>;
  warnings: DangerWarning[];
  voiceLog: Array<{ id: string; timeSec: number; text: string }>;
  events: Array<{ timeSec: number; type: "kill" | "death" | "objective" | "warning"; text: string }>;
}

export interface HeroCatalogEntry {
  id: string;
  name: string;
  attribute: "STR" | "AGI" | "INT" | "UNI";
  roles: RolePosition[];
  metaWinRate: number;
  tier: "S" | "A" | "B";
  powerSpike: string;
  counters: string[]; // hero ids this hero is strong against
  synergies: string[]; // hero ids that pair well
  laneStrength: number; // 1-10
  coreItems: Array<{ item: string; timing: string; reason: string }>;
  situationalItems: Array<{ item: string; reason: string }>;
  skillOrder: string;
  talents: {
    lvl10: string;
    lvl15: string;
    lvl20: string;
    lvl25: string;
  };
}

export interface MatchEventRecord {
  time: string;
  type: "Objective" | "Fight" | "Death" | "Power Spike";
  label: string;
}

export interface DeathAnalysisRecord {
  time: string;
  location: string;
  missingEnemies: string[];
  cause: string;
  correction: string;
}

export interface AiReviewResult {
  summary: string;
  keyStrength: string;
  improvements: Array<{ title: string; action: string }>;
  model?: string;
}

export interface MatchRecord {
  id: string;
  date: string;
  hero: string;
  role: RolePosition;
  rank: RankTier;
  side: Side;
  result: "Win" | "Loss";
  durationMin: number;
  kills: number;
  deaths: number;
  assists: number;
  gpm: number;
  xpm: number;
  lastHits: number;
  lastHitsAt10: number;
  heroDamage: number;
  towerDamage: number;
  wardScore: number;
  netWorth: number;
  events: MatchEventRecord[];
  deathsDetail: DeathAnalysisRecord[];
  aiReview?: AiReviewResult;
}

export interface GsiStatusInfo {
  connected: boolean;
  lastPacketAt: number | null;
  packetCount: number;
  lastAuthTokenValid: boolean;
  hasPayload: boolean;
  lastRejectedReason?: string | null;
}

export interface DesktopPrefs {
  voiceEnabled: boolean;
  voiceLanguage: VoiceLanguage;
  minimapCorner: "bottom-left" | "bottom-right";
}

export interface DesktopMinimapStatus {
  enabled: boolean;
  status: "off" | "reading" | "error";
  error: string | null;
  corner?: "bottom-left" | "bottom-right";
  lastScanAt?: number | null;
  rosterHeroes?: string[];
  rosterComplete?: boolean;
  rosterError?: string | null;
}

export interface DesktopTestCalloutPayload {
  headline: string;
  tone: "danger" | "warning" | "positive";
  durationMs?: number;
  speak?: boolean;
}

declare global {
  interface Window {
    dotaCoachDesktop?: {
      isDesktop: boolean;
      setClickThrough: (ignore: boolean) => Promise<boolean>;
      toggleOverlay: () => Promise<boolean>;
      toggleMinimap: () => Promise<boolean>;
      getMinimapStatus: () => Promise<DesktopMinimapStatus>;
      getPrefs: () => Promise<DesktopPrefs>;
      openDashboard: () => Promise<boolean>;
      triggerTestCallout: () => Promise<boolean>;
      installGsiConfig: (endpointUrl?: string) => Promise<unknown>;
      getDotaGsiPaths: () => Promise<string[]>;
      onPrefsUpdated: (cb: (prefs: DesktopPrefs) => void) => () => void;
      onMinimapStatusUpdated: (cb: (status: DesktopMinimapStatus) => void) => () => void;
      onTestCallout: (cb: (payload: DesktopTestCalloutPayload) => void) => () => void;
    };
  }
}
