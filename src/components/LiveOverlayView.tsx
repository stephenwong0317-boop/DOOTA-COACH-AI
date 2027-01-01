import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  BookmarkPlus,
  Camera,
  CameraOff,
  Check,
  Clock,
  Eye,
  EyeOff,
  Pause,
  Play,
  RotateCcw,
  Shield,
  Volume2,
  VolumeX,
} from "lucide-react";
import { getExpectedBenchmark, WARD_SPOTS } from "../data/dotaKnowledge";
import type { CoachSettings, GsiStatusInfo, LiveMatchState, WardSpot } from "../types/dota";
import {
  computeRoshanTimers,
  computeRuneTimers,
  computeTormentorTimer,
  formatClock,
  formatShortDuration,
} from "../utils/timers";
import LiveCoachCaption, { type LiveCalloutMessage } from "./LiveCoachCaption";

const BATTLEFIELD_BACKDROP = "/src/assets/images/dota_battlefield_backdrop_1798800812166.jpg";
const MINIMAP_TEXTURE = "/src/assets/images/dota_minimap_tactical_1798800812576.jpg";

interface LiveOverlayViewProps {
  state: LiveMatchState;
  settings: CoachSettings;
  gsiStatus: GsiStatusInfo;
  simRunning: boolean;
  overlayFullMode: boolean;
  activeCallout: LiveCalloutMessage | null;
  onToggleSim: () => void;
  onResetSim: () => void;
  onMarkRoshanDead: () => void;
  onResetRoshan: () => void;
  onMarkTormentorDead: () => void;
  onUseGlyph: () => void;
  onUseEnemyGlyph: () => void;
  onUseScan: () => void;
  onToggleEnemyMissing: (enemyId: string) => void;
  onToggleEnemyBuyback: (enemyId: string) => void;
  onToggleWard: (wardId: string) => void;
  onSaveMatch: () => void;
  onToggleVoiceMute: () => void;
  onToggleAutoCallouts: () => void;
  onToggleOverlayFullMode: () => void;
  onTriggerVoiceDemo: (cue: "threeMissing" | "roshanSoon" | "buybackReady" | "smokeCare") => void;
  onOpenSettings: () => void;
}

export default function LiveOverlayView({
  state,
  settings,
  gsiStatus,
  simRunning,
  overlayFullMode,
  activeCallout,
  onToggleSim,
  onResetSim,
  onMarkRoshanDead,
  onResetRoshan,
  onMarkTormentorDead,
  onUseGlyph,
  onUseEnemyGlyph,
  onUseScan,
  onToggleEnemyMissing,
  onToggleEnemyBuyback,
  onToggleWard,
  onSaveMatch,
  onToggleVoiceMute,
  onToggleAutoCallouts,
  onToggleOverlayFullMode,
  onTriggerVoiceDemo,
  onOpenSettings,
}: LiveOverlayViewProps) {
  const [selectedWard, setSelectedWard] = useState<WardSpot | null>(WARD_SPOTS[0]);
  const [backdropOk, setBackdropOk] = useState(true);
  const [minimapOk, setMinimapOk] = useState(true);
  const [savedNotice, setSavedNotice] = useState(false);
  const [screenStreamActive, setScreenStreamActive] = useState(false);
  const [screenError, setScreenError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const runes = computeRuneTimers(state.gameTimeSec);
  const roshan = computeRoshanTimers(
    state.gameTimeSec,
    state.roshanDeathTimeSec,
    state.aegisExpireTimeSec
  );
  const tormentor = computeTormentorTimer(state.gameTimeSec, state.tormentorDeathTimeSec);
  const benchmark = getExpectedBenchmark(settings.role, settings.rank);

  const minutesElapsed = Math.max(1, state.gameTimeSec / 60);
  const expectedNetWorth = Math.round(benchmark.gpm * minutesElapsed);
  const netWorthDelta = state.netWorth - expectedNetWorth;
  const expectedLh = Math.round(benchmark.lhPerMin * minutesElapsed);
  const lhDelta = state.lastHits - expectedLh;
  const missingEnemies = state.enemies.filter((e) => e.alive && e.missing);
  const darkWards = WARD_SPOTS.filter((w) => !state.activeWardIds.includes(w.id));

  const stopScreenCapture = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setScreenStreamActive(false);
  };

  useEffect(() => {
    return () => {
      stopScreenCapture();
    };
  }, []);

  const handleToggleScreenCapture = async () => {
    if (screenStreamActive) {
      stopScreenCapture();
      return;
    }
    setScreenError(null);
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setScreenError("Window capture is not supported in this browser context.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: 10 },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
      stream.getVideoTracks()[0]?.addEventListener("ended", () => {
        stopScreenCapture();
      });
      setScreenStreamActive(true);
    } catch (err) {
      setScreenError(err instanceof Error ? err.message : "Screen capture cancelled.");
    }
  };

  const handleSaveMatch = () => {
    onSaveMatch();
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 2400);
  };

  const overlaySurfaceStyle = {
    backgroundColor: `rgba(14, 18, 25, ${settings.overlayOpacity.toFixed(2)})`,
  };

  // Transparent Borderless Windowed Overlay Preview Mode
  if (overlayFullMode) {
    return (
      <div className="relative min-h-[calc(100vh-64px)] w-full overflow-hidden bg-[#07090D]">
        {backdropOk ? (
          <img
            src={BATTLEFIELD_BACKDROP}
            alt="Tactical MOBA river crossing backdrop"
            referrerPolicy="no-referrer"
            onError={() => setBackdropOk(false)}
            className="absolute inset-0 h-full w-full object-cover opacity-85"
          />
        ) : (
          <div className="absolute inset-0 bg-gradient-to-br from-[#0F1F18] via-[#0E131B] to-[#261410]" />
        )}
        <div className="absolute inset-0 bg-gradient-to-b from-black/55 via-black/15 to-black/75" />

        {/* Zero-click spoken AI coach banner centered below the top bar */}
        {settings.autoCallouts && (
          <LiveCoachCaption
            callout={activeCallout}
            opacity={settings.overlayOpacity}
            overlayPlacement={true}
          />
        )}

        {/* Top-Center Floating Timer Bar */}
        <div className="relative z-10 flex flex-col justify-between min-h-[calc(100vh-64px)] p-4 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div
              style={overlaySurfaceStyle}
              className="flex flex-wrap items-center gap-5 px-4 py-2.5 border border-[#2C3546] backdrop-blur-md rounded-md"
            >
              <div>
                <div className="text-[11px] text-[#9AA6B8]">Clock</div>
                <div className="font-mono-num text-base font-semibold text-white">
                  {formatClock(state.gameTimeSec)}
                </div>
              </div>
              {settings.alerts.roshan && (
                <div>
                  <div className="text-[11px] text-[#9AA6B8]">Roshan</div>
                  <div className="font-mono-num text-sm font-semibold text-[#D4A446]">
                    {roshan.status === "alive"
                      ? "UP"
                      : roshan.status === "maybe"
                      ? `0:00–${formatClock(roshan.maxRespawnInSec ?? 0)}`
                      : `${formatClock(roshan.minRespawnInSec ?? 0)}–${formatClock(
                          roshan.maxRespawnInSec ?? 0
                        )}`}
                  </div>
                </div>
              )}
              {roshan.aegisInSec !== null && (
                <div>
                  <div className="text-[11px] text-[#9AA6B8]">Aegis</div>
                  <div className="font-mono-num text-sm font-semibold text-[#2EA063]">
                    {formatClock(roshan.aegisInSec)}
                  </div>
                </div>
              )}
              {settings.alerts.runes && (
                <>
                  <div>
                    <div className="text-[11px] text-[#9AA6B8]">Power Rune</div>
                    <div className="font-mono-num text-sm font-semibold text-[#4B89C7]">
                      {runes.powerActive ? "NOW" : formatClock(runes.powerInSec)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[#9AA6B8]">Bounty</div>
                    <div className="font-mono-num text-sm font-semibold text-[#D4A446]">
                      {formatClock(runes.bountyInSec)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[#9AA6B8]">Lotus</div>
                    <div className="font-mono-num text-sm font-semibold text-[#D9822B]">
                      {formatClock(runes.lotusInSec)}
                    </div>
                  </div>
                </>
              )}
              {settings.alerts.neutralStack && (
                <div>
                  <div className="text-[11px] text-[#9AA6B8]">Stack</div>
                  <div
                    className={`font-mono-num text-sm font-semibold ${
                      runes.isStackWindow ? "text-[#2EA063]" : "text-[#CBD4E1]"
                    }`}
                  >
                    {runes.isStackWindow ? "PULL" : `${runes.neutralStackInSec}s`}
                  </div>
                </div>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={onToggleVoiceMute}
                className="px-3 py-2 text-xs font-medium bg-[#12161E]/90 border border-[#2C3546] text-[#E6EBF2] rounded-md hover:bg-[#1B2230] transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                {settings.voiceEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                {settings.voiceEnabled ? "Voice On" : "Muted"}
              </button>
              <button
                onClick={onOpenSettings}
                className="px-3 py-2 text-xs font-medium bg-[#12161E]/90 border border-[#2C3546] text-[#E6EBF2] rounded-md hover:bg-[#1B2230] transition-colors whitespace-nowrap shrink-0"
              >
                Opacity {Math.round(settings.overlayOpacity * 100)}%
              </button>
              <button
                onClick={onToggleOverlayFullMode}
                className="px-3 py-2 text-xs font-medium bg-[#D9412C] text-white rounded-md hover:bg-[#C23622] transition-colors whitespace-nowrap shrink-0"
              >
                Exit Overlay
              </button>
            </div>
          </div>

          {/* Center-Right Danger Alert & Compact Coaching Call */}
          <div className="flex flex-wrap items-end justify-between gap-4">
            {/* Compact Minimap with Ward spots */}
            {settings.alerts.wardSuggestions && (
              <div
                style={overlaySurfaceStyle}
                className="w-56 border border-[#2C3546] rounded-md p-2 backdrop-blur-md"
              >
                <div className="relative aspect-square w-full overflow-hidden rounded-sm bg-[#0E131B]">
                  <img
                    src={MINIMAP_TEXTURE}
                    alt="Minimap ward overlay"
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover opacity-90"
                  />
                  {WARD_SPOTS.map((spot) => {
                    const active = state.activeWardIds.includes(spot.id);
                    return (
                      <button
                        key={spot.id}
                        onClick={() => onToggleWard(spot.id)}
                        title={`${spot.name}: ${active ? "Warded" : "Dark"}`}
                        style={{ left: `${spot.x}%`, top: `${spot.y}%` }}
                        className={`absolute -translate-x-1/2 -translate-y-1/2 w-3.5 h-3.5 rounded-full border transition-transform hover:scale-125 ${
                          active
                            ? "bg-[#2EA063] border-white"
                            : "bg-[#D9822B]/80 border-[#0B0D11]"
                        }`}
                      />
                    );
                  })}
                </div>
                <div className="mt-1.5 flex items-center justify-between text-[11px] text-[#B7C1D1]">
                  <span>{darkWards.length} dark ward spots</span>
                  <span className="font-mono-num">
                    {state.isDemoMode
                      ? "Demo Hero"
                      : state.enemyDataAvailable
                      ? `${missingEnemies.length} missing`
                      : "Enemies n/a"}
                  </span>
                </div>
              </div>
            )}

            {/* Right-side Missing & Danger stack */}
            <div className="flex flex-col items-end gap-2.5 max-w-sm ml-auto">
              {settings.alerts.dangerWarnings &&
                state.warnings.slice(0, 2).map((w) => (
                  <div
                    key={w.id}
                    style={overlaySurfaceStyle}
                    className="w-full px-3.5 py-2.5 border border-[#D9412C]/70 rounded-md backdrop-blur-md"
                  >
                    <div className="flex items-center gap-2 text-xs font-semibold text-[#F48A79]">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      <span>{w.title}</span>
                    </div>
                    <p className="mt-1 text-xs text-[#CBD4E1]">{w.detail}</p>
                  </div>
                ))}

              {settings.alerts.missingHeroes && (
                <div
                  style={overlaySurfaceStyle}
                  className="w-full px-3.5 py-2.5 border border-[#2C3546] rounded-md backdrop-blur-md"
                >
                  <div className="text-[11px] text-[#9AA6B8] mb-1.5">
                    {state.source === "simulation"
                      ? "Mock Preview · Enemy Status"
                      : "Live GSI · Enemy Status"}
                  </div>
                  {!state.enemyDataAvailable || state.isDemoMode ? (
                    <div className="text-xs text-[#CBD4E1]">
                      {state.enemyInfoMessage || "Enemy information unavailable"}
                    </div>
                  ) : (
                    <div className="space-y-1">
                      {state.enemies.map((e) => (
                        <div key={e.id} className="flex items-center justify-between gap-4 text-xs">
                          <span className="text-[#E6EBF2]">{e.name}</span>
                          <span className="font-mono-num text-[#B7C1D1]">
                            {!e.alive
                              ? `Dead ${e.respawnSec}s`
                              : e.missing
                              ? `Miss ${e.missingSec}s`
                              : "Shown"}{" "}
                            ·{" "}
                            <span className={e.buybackReady ? "text-[#D4A446]" : "text-[#7A879C]"}>
                              {e.buybackReady ? "BB" : formatClock(e.buybackCooldownSec)}
                            </span>
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div
                style={overlaySurfaceStyle}
                className="px-3.5 py-2 border border-[#2C3546] rounded-md backdrop-blur-md text-xs text-[#CBD4E1] font-mono-num"
              >
                LH {state.lastHits} ({lhDelta >= 0 ? "+" : ""}
                {lhDelta}) · NW {state.netWorth.toLocaleString()} · Press {settings.hideHotkey} to
                hide
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Full Tactical Coaching Deck Mode
  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      {/* Control Toolbar & Live Source Summary */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 pb-5 border-b border-[#252C3A]">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-white">
            Live Coaching Deck
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#9AA6B8]">
            <span
              className={
                state.source === "gsi"
                  ? "text-[#58D691] font-medium"
                  : "text-[#F0C25B] font-medium"
              }
            >
              {state.source === "gsi"
                ? state.isDemoMode
                  ? "Live Valve GSI · Demo Hero Mode"
                  : "Live Valve GSI Telemetry"
                : "Mock / Preview Simulation"}
            </span>
            <span aria-hidden="true">·</span>
            <span>{state.heroName}</span>
            <span aria-hidden="true">·</span>
            <span>{settings.role}</span>
            <span aria-hidden="true">·</span>
            <span>{settings.rank} Benchmark</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-num">
              {gsiStatus.connected
                ? `GSI Packets: ${gsiStatus.packetCount}`
                : "Preview Mode (No Live GSI)"}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={onToggleSim}
            className="px-3.5 py-2 text-xs font-medium bg-[#171C26] border border-[#252C3A] hover:bg-[#1F2634] text-[#E6EBF2] rounded-md transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            {simRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {simRunning ? "Pause Clock" : "Resume Clock"}
          </button>
          <button
            onClick={onResetSim}
            className="px-3.5 py-2 text-xs font-medium bg-[#171C26] border border-[#252C3A] hover:bg-[#1F2634] text-[#E6EBF2] rounded-md transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset
          </button>
          <button
            onClick={onToggleAutoCallouts}
            className={`px-3.5 py-2 text-xs font-medium border rounded-md transition-colors whitespace-nowrap shrink-0 ${
              settings.autoCallouts
                ? "bg-[#D4A446]/15 border-[#D4A446]/60 text-[#F0C25B]"
                : "bg-[#171C26] border-[#252C3A] text-[#9AA6B8] hover:text-white"
            }`}
          >
            {settings.autoCallouts ? "Auto Captions On" : "Auto Captions Off"}
          </button>
          <button
            onClick={onToggleVoiceMute}
            className="px-3.5 py-2 text-xs font-medium bg-[#171C26] border border-[#252C3A] hover:bg-[#1F2634] text-[#E6EBF2] rounded-md transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            {settings.voiceEnabled ? (
              <Volume2 className="w-3.5 h-3.5 text-[#2EA063]" />
            ) : (
              <VolumeX className="w-3.5 h-3.5 text-[#9AA6B8]" />
            )}
            {settings.voiceEnabled ? "Voice On" : "Voice Off"}
          </button>
          <button
            onClick={handleSaveMatch}
            className="px-3.5 py-2 text-xs font-medium bg-[#171C26] border border-[#252C3A] hover:bg-[#1F2634] text-[#E6EBF2] rounded-md transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            {savedNotice ? (
              <Check className="w-3.5 h-3.5 text-[#2EA063]" />
            ) : (
              <BookmarkPlus className="w-3.5 h-3.5" />
            )}
            {savedNotice ? "Saved to History" : "Save Match"}
          </button>
        </div>
      </div>

      {/* Live Hands-Free Floating AI Callout Preview */}
      {settings.autoCallouts && activeCallout && (
        <LiveCoachCaption callout={activeCallout} opacity={settings.overlayOpacity} />
      )}

      {/* Primary Timers Grid (Roshan, Runes, Stack, Tormentor, Glyph, Scan) */}
      <section aria-label="Objective and Rune Timers">
        <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-3">
          {/* Game Clock */}
          <div className="bg-[#12161E] border border-[#252C3A] rounded-md p-3.5">
            <div className="text-xs text-[#9AA6B8] flex items-center justify-between">
              <span>Game Clock</span>
              <Clock className="w-3.5 h-3.5 text-[#7A879C]" />
            </div>
            <div className="mt-1.5 font-mono-num text-2xl font-semibold text-white">
              {formatClock(state.gameTimeSec)}
            </div>
            <div className="mt-1 text-[11px] text-[#7A879C]">
              {state.side} · Lvl {state.heroLevel}
            </div>
          </div>

          {/* Roshan + Aegis */}
          <div className="bg-[#12161E] border border-[#252C3A] rounded-md p-3.5 col-span-2 md:col-span-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-[#9AA6B8]">Roshan & Aegis</span>
              <div className="flex items-center gap-2">
                <button
                  onClick={onMarkRoshanDead}
                  className="text-[11px] font-medium text-[#D4A446] hover:text-[#F0C86E] transition-colors whitespace-nowrap"
                >
                  Mark Slain
                </button>
                {state.roshanDeathTimeSec !== null && (
                  <button
                    onClick={onResetRoshan}
                    className="text-[11px] text-[#7A879C] hover:text-[#CBD4E1] transition-colors whitespace-nowrap"
                  >
                    Reset
                  </button>
                )}
              </div>
            </div>
            <div className="mt-1.5 flex items-baseline justify-between gap-3">
              <div className="font-mono-num text-2xl font-semibold text-[#D4A446]">
                {roshan.status === "alive"
                  ? "Alive"
                  : roshan.status === "maybe"
                  ? `0:00–${formatClock(roshan.maxRespawnInSec ?? 0)}`
                  : `${formatClock(roshan.minRespawnInSec ?? 0)}–${formatClock(
                      roshan.maxRespawnInSec ?? 0
                    )}`}
              </div>
              <div className="font-mono-num text-sm text-[#2EA063]">
                {roshan.aegisInSec !== null ? `Aegis ${formatClock(roshan.aegisInSec)}` : "No Aegis"}
              </div>
            </div>
            <div className="mt-2 h-1.5 w-full bg-[#1C222E] rounded-sm overflow-hidden">
              <div
                className="h-full bg-[#D4A446] transition-transform duration-300 origin-left"
                style={{ transform: `scaleX(${roshan.progressPct / 100})` }}
              />
            </div>
          </div>

          {/* Power & Water Runes */}
          <div className="bg-[#12161E] border border-[#252C3A] rounded-md p-3.5">
            <div className="text-xs text-[#9AA6B8]">Power Rune</div>
            <div
              className={`mt-1.5 font-mono-num text-2xl font-semibold ${
                runes.powerActive ? "text-[#2EA063]" : "text-[#4B89C7]"
              }`}
            >
              {runes.powerActive ? "Active" : formatClock(runes.powerInSec)}
            </div>
            <div className="mt-1 text-[11px] text-[#7A879C] font-mono-num">
              {runes.waterInSec !== null
                ? `Water ${formatClock(runes.waterInSec)}`
                : "Every 2:00"}
            </div>
          </div>

          {/* Bounty / Wisdom / Lotus */}
          <div className="bg-[#12161E] border border-[#252C3A] rounded-md p-3.5">
            <div className="text-xs text-[#9AA6B8]">Bounty & Lotus</div>
            <div className="mt-1.5 font-mono-num text-2xl font-semibold text-[#D9822B]">
              {formatClock(runes.bountyInSec)}
            </div>
            <div className="mt-1 text-[11px] text-[#7A879C] font-mono-num">
              Wisdom {formatClock(runes.wisdomInSec)}
            </div>
          </div>

          {/* Neutral Stack */}
          <div className="bg-[#12161E] border border-[#252C3A] rounded-md p-3.5">
            <div className="text-xs text-[#9AA6B8]">Neutral Stack</div>
            <div
              className={`mt-1.5 font-mono-num text-2xl font-semibold ${
                runes.isStackWindow ? "text-[#2EA063]" : "text-[#E6EBF2]"
              }`}
            >
              {runes.isStackWindow ? "Pull Now" : `${runes.neutralStackInSec}s`}
            </div>
            <div className="mt-1 text-[11px] text-[#7A879C]">Pull at :53 mark</div>
          </div>

          {/* Tormentor / Glyph / Scan */}
          <div className="bg-[#12161E] border border-[#252C3A] rounded-md p-3.5">
            <div className="flex items-center justify-between gap-1 text-xs text-[#9AA6B8]">
              <span>Tormentor</span>
              <button
                onClick={onMarkTormentorDead}
                className="text-[11px] text-[#CBD4E1] hover:text-white whitespace-nowrap"
              >
                Kill
              </button>
            </div>
            <div
              className={`mt-1.5 font-mono-num text-xl font-semibold ${
                tormentor.up ? "text-[#2EA063]" : "text-[#E6EBF2]"
              }`}
            >
              {tormentor.up ? "Up Now" : formatClock(tormentor.respawnInSec)}
            </div>
            <div className="mt-1 flex items-center justify-between text-[11px] text-[#7A879C] font-mono-num">
              <button onClick={onUseGlyph} className="hover:text-white transition-colors">
                Glyph {state.glyphCooldownSec > 0 ? formatClock(state.glyphCooldownSec) : "RDY"}
              </button>
              <button onClick={onUseScan} className="hover:text-white transition-colors">
                Scan {state.scanCharges}
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Main 2-Column Tactical Split: Left Minimap + Wards / Right Coaching & Missing */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Tactical Minimap & Ward Vision Suggestions */}
        <section className="lg:col-span-5 bg-[#12161E] border border-[#252C3A] rounded-md p-4">
          <div className="flex items-center justify-between gap-3 mb-3">
            <div>
              <h2 className="font-display text-xl font-semibold text-white">
                Minimap & Ward Vision
              </h2>
              <p className="text-xs text-[#9AA6B8]">
                Click a marker to mark ward placed or dark · {darkWards.length} dark key spots
              </p>
            </div>
            <button
              onClick={handleToggleScreenCapture}
              className="px-3 py-1.5 text-xs font-medium bg-[#171C26] border border-[#252C3A] hover:bg-[#1F2634] text-[#CBD4E1] rounded-md transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              {screenStreamActive ? (
                <CameraOff className="w-3.5 h-3.5 text-[#D9412C]" />
              ) : (
                <Camera className="w-3.5 h-3.5" />
              )}
              {screenStreamActive ? "Stop Capture" : "Screen Read"}
            </button>
          </div>

          {screenError && (
            <div className="mb-3 px-3 py-2 text-xs text-[#F48A79] bg-[#D9412C]/10 border border-[#D9412C]/40 rounded-md">
              {screenError}
            </div>
          )}

          {screenStreamActive && (
            <div className="mb-3 overflow-hidden rounded-md border border-[#252C3A] bg-black">
              <video ref={videoRef} autoPlay muted playsInline className="w-full max-h-48 object-cover" />
              <div className="px-3 py-1.5 text-[11px] text-[#9AA6B8] flex items-center justify-between">
                <span>Optional OS window capture active (read-only)</span>
                <span>No memory reading</span>
              </div>
            </div>
          )}

          <div className="relative aspect-square w-full overflow-hidden rounded-md border border-[#252C3A] bg-[#0B0D11]">
            {minimapOk ? (
              <img
                src={MINIMAP_TEXTURE}
                alt="Tactical Dota 2 minimap with ward vision markers"
                referrerPolicy="no-referrer"
                onError={() => setMinimapOk(false)}
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="h-full w-full bg-gradient-to-tr from-[#13261C] via-[#12161E] to-[#2B1914]" />
            )}

            {/* Ward spots */}
            {WARD_SPOTS.map((spot) => {
              const active = state.activeWardIds.includes(spot.id);
              const isSelected = selectedWard?.id === spot.id;
              return (
                <button
                  key={spot.id}
                  onClick={() => {
                    setSelectedWard(spot);
                    onToggleWard(spot.id);
                  }}
                  onMouseEnter={() => setSelectedWard(spot)}
                  style={{ left: `${spot.x}%`, top: `${spot.y}%` }}
                  aria-label={`${spot.name} (${active ? "Active" : "Dark"})`}
                  className={`absolute -translate-x-1/2 -translate-y-1/2 w-6 h-6 rounded-full border-2 flex items-center justify-center transition-transform hover:scale-115 ${
                    active
                      ? "bg-[#2EA063] border-white text-white"
                      : spot.kind === "Sentry"
                      ? "bg-[#4B89C7] border-[#0B0D11] text-white"
                      : "bg-[#D9822B] border-[#0B0D11] text-[#0B0D11]"
                  } ${isSelected ? "ring-2 ring-white/80" : ""}`}
                >
                  {active ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                </button>
              );
            })}
          </div>

          {selectedWard && (
            <div className="mt-3 pt-3 border-t border-[#252C3A] flex items-start justify-between gap-4">
              <div>
                <div className="text-sm font-semibold text-white">{selectedWard.name}</div>
                <div className="mt-0.5 text-xs text-[#9AA6B8]">
                  {selectedWard.side} · {selectedWard.kind} · {selectedWard.priority} priority
                </div>
                <p className="mt-1.5 text-xs text-[#CBD4E1]">{selectedWard.rationale}</p>
              </div>
              <button
                onClick={() => onToggleWard(selectedWard.id)}
                className="px-2.5 py-1.5 text-xs font-medium bg-[#171C26] border border-[#252C3A] hover:bg-[#1F2634] rounded-md text-[#E6EBF2] whitespace-nowrap shrink-0"
              >
                {state.activeWardIds.includes(selectedWard.id) ? "Mark Dark" : "Mark Warded"}
              </button>
            </div>
          )}
        </section>

        {/* Right Column: Danger Alerts, Missing/Buyback, Benchmarks, Item/Skill Build */}
        <div className="lg:col-span-7 space-y-6">
          {/* Danger Warnings + Quick Voice Cues */}
          <section className="bg-[#12161E] border border-[#252C3A] rounded-md p-4">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
              <h2 className="font-display text-xl font-semibold text-white">
                Danger Warnings & Voice Coach
              </h2>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <button
                  onClick={() => onTriggerVoiceDemo("threeMissing")}
                  className="text-[#CBD4E1] hover:text-white underline underline-offset-4 transition-colors"
                >
                  Speak: 3 missing
                </button>
                <span aria-hidden="true" className="text-[#414B5E]">·</span>
                <button
                  onClick={() => onTriggerVoiceDemo("roshanSoon")}
                  className="text-[#CBD4E1] hover:text-white underline underline-offset-4 transition-colors"
                >
                  Rosh 30s
                </button>
                <span aria-hidden="true" className="text-[#414B5E]">·</span>
                <button
                  onClick={() => onTriggerVoiceDemo("smokeCare")}
                  className="text-[#CBD4E1] hover:text-white underline underline-offset-4 transition-colors"
                >
                  Smoke care
                </button>
                <span aria-hidden="true" className="text-[#414B5E]">·</span>
                <button
                  onClick={() => onTriggerVoiceDemo("buybackReady")}
                  className="text-[#CBD4E1] hover:text-white underline underline-offset-4 transition-colors"
                >
                  Buyback ready
                </button>
              </div>
            </div>

            {state.warnings.length === 0 ? (
              <p className="text-xs text-[#9AA6B8]">
                {state.isDemoMode
                  ? "Demo Hero mode detected. Enemy missing warnings and death-risk alerts are disabled."
                  : !state.enemyDataAvailable
                  ? "No live objective danger alerts. Enemy information unavailable in current GSI payload."
                  : "No immediate danger alerts. Farm lane vision lines and watch power rune timing."}
              </p>
            ) : (
              <div className="space-y-2.5">
                {state.warnings.map((w) => (
                  <div
                    key={w.id}
                    className={`px-3.5 py-2.5 rounded-md border ${
                      w.severity === "high"
                        ? "bg-[#D9412C]/10 border-[#D9412C]/50"
                        : "bg-[#D9822B]/10 border-[#D9822B]/40"
                    }`}
                  >
                    <div
                      className={`flex items-center gap-2 text-xs font-semibold ${
                        w.severity === "high" ? "text-[#F48A79]" : "text-[#F2B76D]"
                      }`}
                    >
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      <span>{w.title}</span>
                    </div>
                    <p className="mt-1 text-xs text-[#CBD4E1]">{w.detail}</p>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Enemy Missing & Buyback Table */}
          <section className="bg-[#12161E] border border-[#252C3A] rounded-md p-4">
            <div className="flex items-center justify-between gap-3 mb-3">
              <div>
                <h2 className="font-display text-xl font-semibold text-white">
                  Missing Heroes & Enemy Buyback
                </h2>
                <p className="text-xs text-[#9AA6B8]">
                  {state.source === "simulation"
                    ? "Preview simulation data — click status controls to test missing-hero alerts"
                    : state.isDemoMode
                    ? "Disabled automatically in Demo Hero mode"
                    : "Official Valve player-perspective GSI does not expose enemy fog-of-war visibility"}
                </p>
              </div>
              <button
                onClick={onUseEnemyGlyph}
                className="px-3 py-1.5 text-xs font-medium bg-[#171C26] border border-[#252C3A] hover:bg-[#1F2634] text-[#CBD4E1] rounded-md flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Shield className="w-3.5 h-3.5" />
                {state.enemyGlyphReady
                  ? "Mark Enemy Glyph"
                  : `Enemy Glyph ${formatClock(state.enemyGlyphCooldownSec)}`}
              </button>
            </div>

            {!state.enemyDataAvailable || state.isDemoMode || state.enemies.length === 0 ? (
              <div className="py-5 px-4 bg-[#0E1218] border border-[#252C3A] rounded-md text-xs text-[#CBD4E1]">
                <div className="font-semibold text-white">
                  {state.enemyInfoMessage || "Enemy information unavailable"}
                </div>
                <p className="mt-1 text-[#9AA6B8]">
                  {state.isDemoMode
                    ? `Detected map "${state.mapName || "hero_demo"}"${
                        state.customGameName ? ` (${state.customGameName})` : ""
                      }. Enemy missing alerts and death-risk percentages are disabled in Demo Hero mode.`
                    : "No reliable enemy roster or visibility telemetry is present in the received Valve GSI payload, so missing-hero warnings and death risk are paused."}
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[#252C3A] text-left text-[#7A879C]">
                      <th className="py-2 font-medium">Enemy Hero</th>
                      <th className="py-2 font-medium">Map Status</th>
                      <th className="py-2 font-medium">Last Seen</th>
                      <th className="py-2 font-medium text-right">Buyback Cost</th>
                      <th className="py-2 font-medium text-right">Buyback</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1D2330]">
                    {state.enemies.map((enemy) => (
                      <tr key={enemy.id} className="hover:bg-[#171C26]/70 transition-colors">
                        <td className="py-2.5 text-[#E6EBF2] font-medium">
                          {enemy.name}
                          <span className="ml-2 text-[11px] font-normal text-[#7A879C]">
                            {enemy.role.replace("Pos ", "P").split(" ")[0]}
                          </span>
                        </td>
                        <td className="py-2.5">
                          <button
                            onClick={() => onToggleEnemyMissing(enemy.id)}
                            className={`font-mono-num text-left transition-colors ${
                              !enemy.alive
                                ? "text-[#7A879C]"
                                : enemy.missing
                                ? "text-[#F2B76D] hover:text-white"
                                : "text-[#2EA063] hover:text-white"
                            }`}
                          >
                            {!enemy.alive
                              ? `Respawn ${enemy.respawnSec}s`
                              : enemy.missing
                              ? `Missing ${formatShortDuration(enemy.missingSec)}`
                              : "Visible"}
                          </button>
                        </td>
                        <td className="py-2.5 text-[#9AA6B8]">{enemy.lastSeenZone}</td>
                        <td className="py-2.5 text-right font-mono-num text-[#CBD4E1]">
                          {enemy.buybackCost}g
                        </td>
                        <td className="py-2.5 text-right">
                          <button
                            onClick={() => onToggleEnemyBuyback(enemy.id)}
                            className={`font-mono-num transition-colors ${
                              enemy.buybackReady
                                ? "text-[#D4A446] hover:text-[#F0C86E]"
                                : "text-[#7A879C] hover:text-[#CBD4E1]"
                            }`}
                          >
                            {enemy.buybackReady
                              ? "Ready"
                              : `CD ${formatClock(enemy.buybackCooldownSec)}`}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Last-Hit Pace & Net Worth Benchmark */}
          <section className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="bg-[#12161E] border border-[#252C3A] rounded-md p-4">
              <div className="text-xs text-[#9AA6B8]">Last-Hit Pace</div>
              <div className="mt-1 flex items-baseline justify-between gap-2">
                <span className="font-mono-num text-2xl font-semibold text-white">
                  {state.lastHits} <span className="text-sm font-normal text-[#7A879C]">/ {state.denies}</span>
                </span>
                <span
                  className={`font-mono-num text-xs font-medium ${
                    lhDelta >= 0 ? "text-[#2EA063]" : "text-[#F2B76D]"
                  }`}
                >
                  {lhDelta >= 0 ? `+${lhDelta}` : lhDelta} vs {settings.rank} avg ({expectedLh})
                </span>
              </div>
              <div className="mt-2 h-1.5 w-full bg-[#1C222E] rounded-sm overflow-hidden">
                <div
                  className={`h-full transition-transform duration-300 origin-left ${
                    lhDelta >= 0 ? "bg-[#2EA063]" : "bg-[#D9822B]"
                  }`}
                  style={{
                    transform: `scaleX(${Math.min(1, state.lastHits / Math.max(1, expectedLh * 1.15))})`,
                  }}
                />
              </div>
            </div>

            <div className="bg-[#12161E] border border-[#252C3A] rounded-md p-4">
              <div className="text-xs text-[#9AA6B8]">Net Worth vs Expected</div>
              <div className="mt-1 flex items-baseline justify-between gap-2">
                <span className="font-mono-num text-2xl font-semibold text-[#D4A446]">
                  {state.netWorth.toLocaleString()}g
                </span>
                <span
                  className={`font-mono-num text-xs font-medium ${
                    netWorthDelta >= 0 ? "text-[#2EA063]" : "text-[#F2B76D]"
                  }`}
                >
                  {netWorthDelta >= 0
                    ? `+${netWorthDelta.toLocaleString()}g`
                    : `${netWorthDelta.toLocaleString()}g`}{" "}
                  · {state.gpm} GPM
                </span>
              </div>
              <div className="mt-2 flex items-center justify-between text-[11px] text-[#9AA6B8] font-mono-num">
                <span>Your Buyback: {state.buybackReady ? "Ready" : formatClock(state.buybackCooldownSec)}</span>
                <span>Cost {state.buybackCost}g</span>
              </div>
            </div>
          </section>

          {/* Item Recommendations & Skill/Talent Build */}
          <section className="bg-[#12161E] border border-[#252C3A] rounded-md p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h2 className="font-display text-xl font-semibold text-white">
                Item, Skill & Talent Build
              </h2>
              <div className="text-xs text-[#9AA6B8]">
                <span className="font-mono-num text-[#E6EBF2]">{state.skillBuildStep}</span>
                <span aria-hidden="true" className="mx-2">·</span>
                <span>Next Talent: {state.nextTalent}</span>
              </div>
            </div>

            {state.recommendedItems.length === 0 ? (
              <p className="text-xs text-[#9AA6B8]">
                No local item guide stored for {state.heroName} yet. Actual equipped items will appear here as Valve GSI reports them.
              </p>
            ) : (
              <div className="divide-y divide-[#1D2330]">
                {state.recommendedItems.map((rec) => {
                  const owned = state.currentItems.some(
                    (i) => i.toLowerCase() === rec.item.toLowerCase()
                  );
                  return (
                    <div key={rec.item} className="py-2.5 flex items-center justify-between gap-4">
                      <div>
                        <div className="flex items-center gap-2 text-sm font-medium text-[#E6EBF2]">
                          <span>{rec.item}</span>
                          <span className="text-[11px] font-normal text-[#7A879C]">
                            {rec.priority} · {owned ? "Owned" : `Target ${rec.timing}`}
                          </span>
                        </div>
                        <p className="text-xs text-[#9AA6B8] mt-0.5">{rec.reason}</p>
                      </div>
                      <span
                        className={`text-xs font-mono-num whitespace-nowrap ${
                          owned ? "text-[#2EA063]" : "text-[#D4A446]"
                        }`}
                      >
                        {owned ? "Completed" : "Queue Next"}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
