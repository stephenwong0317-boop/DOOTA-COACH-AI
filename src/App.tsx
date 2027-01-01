import { useCallback, useEffect, useRef, useState } from "react";
import DraftHelperView from "./components/DraftHelperView";
import GsiSetupView from "./components/GsiSetupView";
import LiveCoachCaption, { type LiveCalloutMessage } from "./components/LiveCoachCaption";
import LiveOverlayView from "./components/LiveOverlayView";
import MatchHistoryView from "./components/MatchHistoryView";
import PostGameReviewView from "./components/PostGameReviewView";
import SettingsDrawer from "./components/SettingsDrawer";
import { DEFAULT_SETTINGS, INITIAL_MATCH_HISTORY } from "./data/dotaKnowledge";
import type {
  AiReviewResult,
  AppTab,
  CoachSettings,
  GsiStatusInfo,
  LiveMatchState,
  MatchRecord,
} from "./types/dota";
import {
  createCalloutTracker,
  evaluateCoachCallout,
  generateContextualCallout,
} from "./utils/autoCalloutEngine";
import {
  computeWarnings,
  createSimulatedState,
  parseValveGsiPayload,
  tickSimulation,
} from "./utils/gsiParser";
import {
  createEmptyMinimapState,
  type MinimapScanResult,
} from "./utils/minimapAnalyzer";
import type { EnemyRosterState, GankWarningEvent } from "./utils/enemyTracker";
import { formatClock } from "./utils/timers";
import { speakCoachLine, VOICE_PHRASES } from "./utils/voiceCoach";

const STORAGE_SETTINGS_KEY = "personal_dota_coach_settings_v1";
const STORAGE_HISTORY_KEY = "personal_dota_coach_history_v1";

function loadStoredSettings(): CoachSettings {
  try {
    const raw = localStorage.getItem(STORAGE_SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<CoachSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      alerts: {
        ...DEFAULT_SETTINGS.alerts,
        ...(parsed.alerts || {}),
      },
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function loadStoredHistory(): MatchRecord[] {
  try {
    const raw = localStorage.getItem(STORAGE_HISTORY_KEY);
    if (!raw) return INITIAL_MATCH_HISTORY;
    const parsed = JSON.parse(raw) as MatchRecord[];
    return Array.isArray(parsed) ? parsed : INITIAL_MATCH_HISTORY;
  } catch {
    return INITIAL_MATCH_HISTORY;
  }
}

const NAV_ITEMS: Array<{ id: AppTab; label: string }> = [
  { id: "overlay", label: "Live Overlay" },
  { id: "draft", label: "Draft Helper" },
  { id: "review", label: "Post-Game" },
  { id: "history", label: "History" },
  { id: "gsi", label: "GSI Setup" },
];

export default function App() {
  const isElectronOverlayQuery =
    typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).get("mode") === "overlay";

  const [activeTab, setActiveTab] = useState<AppTab>("overlay");
  const [settings, setSettings] = useState<CoachSettings>(() => {
    const base = loadStoredSettings();
    return isElectronOverlayQuery ? { ...base, voiceEnabled: true, autoCallouts: true } : base;
  });
  const [matches, setMatches] = useState<MatchRecord[]>(() => loadStoredHistory());
  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(
    () => loadStoredHistory()[0]?.id || null
  );
  const [liveState, setLiveState] = useState<LiveMatchState>(() =>
    isElectronOverlayQuery
      ? {
          ...createSimulatedState(loadStoredSettings().role),
          source: "gsi",
          enemies: [],
          enemyDataAvailable: false,
          enemyInfoMessage: "Waiting for Dota 2 GSI",
          isDemoMode: false,
          allyScore: null,
          enemyScore: null,
          roshanDeathTimeSec: null,
          aegisExpireTimeSec: null,
          warnings: [],
          events: [],
          recommendedItems: [],
          currentItems: [],
          heroName: "Waiting for Dota 2",
          heroLevel: 0,
          hp: 0,
          maxHp: 0,
          gameTimeSec: 0,
          gpm: 0,
          xpm: 0,
          netWorth: 0,
          gold: 0,
          lastHits: 0,
          denies: 0,
          kills: 0,
          deaths: 0,
          assists: 0,
        }
      : createSimulatedState(loadStoredSettings().role)
  );
  const [minimapState, setMinimapState] = useState<MinimapScanResult>(() =>
    createEmptyMinimapState("off", null)
  );
  const openParam =
    typeof window !== "undefined"
      ? new URLSearchParams(window.location.search).get("open")
      : null;
  const isOpenSettingsQuery = openParam === "settings" || openParam === "roster";
  const isOpenRosterQuery = openParam === "roster";

  const [simRunning, setSimRunning] = useState(!isElectronOverlayQuery);
  const [overlayFullMode, setOverlayFullMode] = useState(isElectronOverlayQuery);
  const [hudHidden, setHudHidden] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(!isElectronOverlayQuery && isOpenSettingsQuery);
  const [rosterState, setRosterState] = useState<
    (EnemyRosterState & { gankWarnings?: GankWarningEvent[]; debugImages?: { topbar: boolean; minimap: boolean } }) | null
  >(null);
  const rosterStateRef = useRef(rosterState);
  rosterStateRef.current = rosterState;
  const [activeCallout, setActiveCallout] = useState<LiveCalloutMessage | null>(null);
  const calloutIndexRef = useRef(0);
  const calloutTrackerRef = useRef(createCalloutTracker());
  const liveStateRef = useRef(liveState);
  liveStateRef.current = liveState;
  const minimapStateRef = useRef(minimapState);
  minimapStateRef.current = minimapState;
  const [gsiStatus, setGsiStatus] = useState<GsiStatusInfo>({
    connected: false,
    lastPacketAt: null,
    packetCount: 0,
    lastAuthTokenValid: true,
    hasPayload: false,
  });

  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  // Apply transparent window class strictly in ?mode=overlay
  useEffect(() => {
    if (!isElectronOverlayQuery) return;
    document.documentElement.classList.add("overlay-mode");
    return () => {
      document.documentElement.classList.remove("overlay-mode");
    };
  }, [isElectronOverlayQuery]);

  // Sync preferences & minimap errors from Electron tray menu
  useEffect(() => {
    const bridge = window.dotaCoachDesktop;
    if (!bridge) return;

    void bridge.getPrefs?.().then((prefs) => {
      if (prefs) {
        setSettings((prev) => ({
          ...prev,
          voiceEnabled: prefs.voiceEnabled,
          voiceLanguage: prefs.voiceLanguage,
        }));
      }
    });

    const offPrefs = bridge.onPrefsUpdated?.((prefs) => {
      setSettings((prev) => ({
        ...prev,
        voiceEnabled: prefs.voiceEnabled,
        voiceLanguage: prefs.voiceLanguage,
      }));
    });

    const offMinimap = bridge.onMinimapStatusUpdated?.((status) => {
      setMinimapState((prev) => ({
        ...prev,
        status: status.status,
        error: status.error,
      }));
    });

    const offTestCallout = bridge.onTestCallout?.((payload) => {
      if (!isElectronOverlayQuery) return;
      const msg: LiveCalloutMessage = {
        id: `test-${Date.now()}`,
        headline: payload.headline.toUpperCase(),
        tone: payload.tone || "warning",
        createdAt: Date.now(),
        durationMs: payload.durationMs || 5000,
      };
      setActiveCallout(msg);
      if (payload.speak !== false && settingsRef.current.voiceEnabled) {
        speakCoachLine(payload.headline, settingsRef.current, { force: true });
      }
    });

    return () => {
      offPrefs?.();
      offMinimap?.();
      offTestCallout?.();
    };
  }, [isElectronOverlayQuery]);

  // Persist settings locally (dashboard mode only so overlay doesn't clobber user defaults)
  useEffect(() => {
    if (isElectronOverlayQuery) return;
    try {
      localStorage.setItem(STORAGE_SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage quota errors
    }
  }, [isElectronOverlayQuery, settings]);

  // Persist match history locally
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_HISTORY_KEY, JSON.stringify(matches));
    } catch {
      // Ignore storage quota errors
    }
  }, [matches]);

  // Escape exits the in-browser Banner Preview only. F9 is handled globally by Electron for the banner window.
  useEffect(() => {
    if (isElectronOverlayQuery) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && overlayFullMode) {
        setOverlayFullMode(false);
        return;
      }
      if (!window.dotaCoachDesktop && e.key.toUpperCase() === settingsRef.current.hideHotkey.toUpperCase()) {
        e.preventDefault();
        setHudHidden((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isElectronOverlayQuery, overlayFullMode]);

  // Event-driven coach evaluation helper (speaks aloud only when something important changes)
  const evaluateLiveCallout = useCallback(
    (
      nextMatch: LiveMatchState,
      nextMinimap: MinimapScanResult,
      nextRoster?: (EnemyRosterState & { gankWarnings?: GankWarningEvent[] }) | null
    ) => {
      if (!settingsRef.current.autoCallouts) return;
      const activeRoster = nextRoster !== undefined ? nextRoster : rosterStateRef.current;
      const callout = evaluateCoachCallout(
        nextMatch,
        nextMinimap,
        settingsRef.current.voiceLanguage,
        calloutTrackerRef.current,
        Date.now(),
        activeRoster,
        activeRoster?.gankWarnings ?? nextMinimap?.gankWarnings ?? null
      );
      if (!callout) return;
      setActiveCallout(callout);
      if (settingsRef.current.voiceEnabled) {
        speakCoachLine(callout.headline, settingsRef.current, { force: true });
      }
    },
    []
  );

  // Connect to live Valve Dota 2 GSI + Minimap SSE stream
  useEffect(() => {
    const es = new EventSource("/api/gsi/stream");

    es.addEventListener("status", (evt) => {
      try {
        const data = JSON.parse((evt as MessageEvent).data) as {
          connected: boolean;
          lastPacketAt: number | null;
          packetCount: number;
          payload: Record<string, unknown> | null;
          minimap?: MinimapScanResult;
          roster?: EnemyRosterState & { gankWarnings?: GankWarningEvent[]; debugImages?: { topbar: boolean; minimap: boolean } };
        };
        setGsiStatus({
          connected: data.connected,
          lastPacketAt: data.lastPacketAt,
          packetCount: data.packetCount,
          lastAuthTokenValid: true,
          hasPayload: Boolean(data.payload),
        });
        if (data.minimap) {
          setMinimapState(data.minimap);
          minimapStateRef.current = data.minimap;
        }
        if (data.roster) {
          setRosterState(data.roster);
          rosterStateRef.current = data.roster;
        }
        if (data.payload) {
          setLiveState((prev) => {
            const parsed = parseValveGsiPayload(data.payload!, prev);
            liveStateRef.current = parsed;
            return parsed;
          });
        }
      } catch {
        // Ignore malformed event
      }
    });

    es.addEventListener("gsi", (evt) => {
      try {
        const data = JSON.parse((evt as MessageEvent).data) as {
          timestamp: number;
          packetCount: number;
          payload: Record<string, unknown>;
        };
        setGsiStatus({
          connected: true,
          lastPacketAt: data.timestamp,
          packetCount: data.packetCount,
          lastAuthTokenValid: true,
          hasPayload: true,
        });
        setSimRunning(false);
        const parsed = parseValveGsiPayload(data.payload, liveStateRef.current);
        liveStateRef.current = parsed;
        setLiveState(parsed);
        evaluateLiveCallout(parsed, minimapStateRef.current, rosterStateRef.current);
      } catch {
        // Ignore malformed packet
      }
    });

    es.addEventListener("minimap", (evt) => {
      try {
        const data = JSON.parse((evt as MessageEvent).data) as MinimapScanResult;
        minimapStateRef.current = data;
        setMinimapState(data);
        if (liveStateRef.current.source === "gsi") {
          evaluateLiveCallout(liveStateRef.current, data, rosterStateRef.current);
        }
      } catch {
        // Ignore malformed minimap event
      }
    });

    es.addEventListener("roster", (evt) => {
      try {
        const data = JSON.parse((evt as MessageEvent).data) as EnemyRosterState & {
          gankWarnings?: GankWarningEvent[];
          debugImages?: { topbar: boolean; minimap: boolean };
        };
        rosterStateRef.current = data;
        setRosterState(data);
        if (liveStateRef.current.source === "gsi" || data.complete) {
          evaluateLiveCallout(liveStateRef.current, minimapStateRef.current, data);
        }
      } catch {
        // Ignore malformed roster event
      }
    });

    return () => {
      es.close();
    };
  }, [evaluateLiveCallout]);

  // Simulation tick loop (dashboard preview only — NEVER runs in ?mode=overlay)
  useEffect(() => {
    if (isElectronOverlayQuery || !simRunning || gsiStatus.connected) return;
    const id = window.setInterval(() => {
      setLiveState((prev) => {
        const next = tickSimulation(prev);
        const curSettings = settingsRef.current;
        if (curSettings.voiceEnabled) {
          const phrases = VOICE_PHRASES[curSettings.voiceLanguage];
          if (
            curSettings.alerts.roshan &&
            next.roshanDeathTimeSec !== null &&
            next.gameTimeSec - next.roshanDeathTimeSec === 450
          ) {
            speakCoachLine(phrases.roshanSoon, curSettings, { key: "rosh30", cooldownMs: 120000 });
          } else if (
            curSettings.alerts.roshan &&
            next.aegisExpireTimeSec !== null &&
            next.aegisExpireTimeSec - next.gameTimeSec === 30
          ) {
            speakCoachLine(phrases.aegisSoon, curSettings, { key: "aegis30", cooldownMs: 120000 });
          } else if (
            curSettings.alerts.neutralStack &&
            next.gameTimeSec % 60 === 48 &&
            curSettings.talkativeness === "active"
          ) {
            speakCoachLine(phrases.stackNow, curSettings, { key: "stack", cooldownMs: 55000 });
          }
        }
        return next;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [gsiStatus.connected, isElectronOverlayQuery, simRunning]);

  const triggerVoiceDemo = useCallback(
    (cue: "threeMissing" | "roshanSoon" | "buybackReady" | "smokeCare") => {
      const text = VOICE_PHRASES[settings.voiceLanguage][cue];
      setActiveCallout({
        id: `demo-${Date.now()}`,
        headline: text.toUpperCase(),
        tone: cue === "roshanSoon" || cue === "buybackReady" ? "warning" : "danger",
        createdAt: Date.now(),
        durationMs: 5000,
      });
      speakCoachLine(text, { ...settings, voiceEnabled: true }, { force: true });
    },
    [settings]
  );

  // Dashboard preview caption ONLY (never runs in ?mode=overlay)
  useEffect(() => {
    if (isElectronOverlayQuery || liveState.source === "gsi" || !settings.autoCallouts) {
      if (isElectronOverlayQuery) return;
      if (liveState.source === "gsi") setActiveCallout(null);
      return;
    }

    const pushPreviewCallout = () => {
      const msg = generateContextualCallout(
        liveStateRef.current,
        settingsRef.current.voiceLanguage,
        calloutIndexRef.current
      );
      calloutIndexRef.current += 1;
      setActiveCallout(msg);
    };

    pushPreviewCallout();
    const timer = window.setInterval(pushPreviewCallout, 10000);
    return () => window.clearInterval(timer);
  }, [isElectronOverlayQuery, liveState.source, settings.autoCallouts, settings.voiceLanguage]);

  // PURE ELECTRON IN-GAME OVERLAY WINDOW (?mode=overlay):
  // Only ONE small top-center callout banner. Zero header, tabs, cards, timers, buttons, images, or fake map.
  if (isElectronOverlayQuery) {
    return (
      <div className="fixed inset-0 bg-transparent pointer-events-none select-none overflow-hidden">
        <LiveCoachCaption callout={activeCallout} opacity={0.9} overlayPlacement={true} />
      </div>
    );
  }

  const handleMarkRoshanDead = () => {
    setLiveState((prev) => {
      const next: LiveMatchState = {
        ...prev,
        roshanStatus: "dead",
        roshanDeathTimeSec: prev.gameTimeSec,
        aegisExpireTimeSec: prev.gameTimeSec + 300,
        events: [
          { timeSec: prev.gameTimeSec, type: "objective", text: "Roshan slain (Aegis 5:00)" },
          ...prev.events,
        ],
      };
      next.warnings = computeWarnings(next);
      return next;
    });
    if (settings.voiceEnabled && settings.alerts.roshan) {
      speakCoachLine(VOICE_PHRASES[settings.voiceLanguage].roshanSlain, settings, { force: true });
    }
  };

  const handleResetRoshan = () => {
    setLiveState((prev) => ({
      ...prev,
      roshanStatus: "alive",
      roshanDeathTimeSec: null,
      aegisExpireTimeSec: null,
    }));
  };

  const handleMarkTormentorDead = () => {
    setLiveState((prev) => ({
      ...prev,
      tormentorDeathTimeSec: prev.gameTimeSec,
    }));
  };

  const handleUseGlyph = () => {
    setLiveState((prev) => ({ ...prev, glyphCooldownSec: 300 }));
  };

  const handleUseEnemyGlyph = () => {
    setLiveState((prev) => ({
      ...prev,
      enemyGlyphReady: false,
      enemyGlyphCooldownSec: 300,
    }));
    if (settings.voiceEnabled) {
      speakCoachLine(VOICE_PHRASES[settings.voiceLanguage].glyphUsed, settings, { force: true });
    }
  };

  const handleUseScan = () => {
    setLiveState((prev) => ({
      ...prev,
      scanCharges: Math.max(0, prev.scanCharges - 1),
      scanCooldownSec: 210,
    }));
  };

  const handleToggleEnemyMissing = (enemyId: string) => {
    setLiveState((prev) => {
      const enemies = prev.enemies.map((e) =>
        e.id === enemyId
          ? {
              ...e,
              alive: true,
              missing: !e.missing,
              missingSec: !e.missing ? 1 : 0,
            }
          : e
      );
      const next = { ...prev, enemies };
      next.warnings = computeWarnings(next);
      return next;
    });
  };

  const handleToggleEnemyBuyback = (enemyId: string) => {
    setLiveState((prev) => ({
      ...prev,
      enemies: prev.enemies.map((e) =>
        e.id === enemyId
          ? {
              ...e,
              buybackReady: !e.buybackReady,
              buybackCooldownSec: e.buybackReady ? 480 : 0,
            }
          : e
      ),
    }));
  };

  const handleToggleWard = (wardId: string) => {
    setLiveState((prev) => {
      const exists = prev.activeWardIds.includes(wardId);
      const activeWardIds = exists
        ? prev.activeWardIds.filter((id) => id !== wardId)
        : [...prev.activeWardIds, wardId];
      return { ...prev, activeWardIds };
    });
  };

  const handleSaveCurrentMatch = () => {
    const durationMin = Math.max(1, Math.round(liveState.gameTimeSec / 60));
    const missingNames = liveState.enemies.filter((e) => e.missing).map((e) => e.name);
    const newRecord: MatchRecord = {
      id: `m-${Date.now()}`,
      date: new Date().toISOString().slice(0, 10),
      hero: liveState.heroName,
      role: settings.role,
      rank: settings.rank,
      side: liveState.side,
      result: liveState.gpm >= 520 ? "Win" : "Loss",
      durationMin,
      kills: liveState.kills,
      deaths: liveState.deaths,
      assists: liveState.assists,
      gpm: liveState.gpm,
      xpm: liveState.xpm,
      lastHits: liveState.lastHits,
      lastHitsAt10: Math.round((liveState.lastHits / durationMin) * 10),
      heroDamage: Math.round(liveState.netWorth * 1.9),
      towerDamage: Math.round(liveState.netWorth * 0.42),
      wardScore: liveState.wardScore,
      netWorth: liveState.netWorth,
      events: liveState.events.map((ev) => ({
        time: formatClock(ev.timeSec),
        type:
          ev.type === "objective"
            ? "Objective"
            : ev.type === "death"
            ? "Death"
            : "Fight",
        label: ev.text,
      })),
      deathsDetail:
        liveState.deaths > 0
          ? [
              {
                time: formatClock(Math.max(180, liveState.gameTimeSec - 320)),
                location: liveState.playerZone,
                missingEnemies: missingNames,
                cause: liveState.enemyDataAvailable
                  ? "Caught while enemies were off the minimap."
                  : "Recorded without live enemy visibility data.",
                correction: "Reset behind tower vision or wait for team sentry before pushing wave.",
              },
            ]
          : [],
    };
    setMatches((prev) => [newRecord, ...prev]);
    setSelectedMatchId(newRecord.id);
  };

  const handleSaveAiReview = (matchId: string, review: AiReviewResult) => {
    setMatches((prev) => prev.map((m) => (m.id === matchId ? { ...m, aiReview: review } : m)));
  };

  const handleDeleteMatch = (matchId: string) => {
    setMatches((prev) => prev.filter((m) => m.id !== matchId));
    if (selectedMatchId === matchId) {
      setSelectedMatchId(null);
    }
  };

  // Pure Overlay Banner Preview inside the web dashboard when user clicks "Overlay Mode"
  if (overlayFullMode) {
    return (
      <div
        onClick={() => setOverlayFullMode(false)}
        title="Click anywhere or press Escape to exit overlay preview"
        className="fixed inset-0 bg-[#07090D] cursor-pointer"
      >
        <LiveCoachCaption
          callout={
            activeCallout || {
              id: "preview-static",
              headline: "35% DEATH RISK. TWO OF THEM AHEAD IN THEIR JUNGLE. CAREFUL.",
              tone: "danger",
              createdAt: Date.now(),
              durationMs: 60000,
            }
          }
          opacity={settings.overlayOpacity}
          overlayPlacement={true}
        />
      </div>
    );
  }

  // One-click hide-all hotkey state
  if (hudHidden) {
    return (
      <div className="min-h-screen bg-[#0B0D11] flex items-center justify-center p-6">
        <button
          onClick={() => setHudHidden(false)}
          className="px-4 py-2 text-xs font-medium bg-[#12161E] border border-[#252C3A] text-[#CBD4E1] hover:text-white rounded-md transition-colors"
        >
          Overlay hidden · Press {settings.hideHotkey} or click to restore
        </button>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0B0D11] text-[#E6EBF2] flex flex-col">
      {/* Top Bar Contract */}
      <header className="sticky top-0 z-30 h-16 px-4 sm:px-6 lg:px-8 bg-[#0B0D11]/95 backdrop-blur-md border-b border-[#252C3A] flex items-center justify-between gap-8">
        <button
          onClick={() => {
            setOverlayFullMode(false);
            setActiveTab("overlay");
          }}
          className="font-display text-2xl font-bold tracking-tight text-white whitespace-nowrap shrink-0"
        >
          Personal Dota Coach
        </button>

        <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
          {NAV_ITEMS.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => {
                  setActiveTab(item.id);
                  if (item.id !== "overlay") setOverlayFullMode(false);
                }}
                className={`py-1 whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                  active
                    ? "text-white border-[#D9412C]"
                    : "text-[#9AA6B8] border-transparent hover:text-white"
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-3 shrink-0">
          <button
            onClick={() => setSettingsOpen(true)}
            className="px-3 py-2 text-xs font-medium text-[#CBD4E1] hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            Settings
          </button>
          <button
            onClick={() => {
              setActiveTab("overlay");
              setOverlayFullMode(true);
            }}
            className="px-4 py-2 text-xs font-medium bg-[#D9412C] hover:bg-[#C23622] text-white rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            Banner Preview
          </button>
        </div>
      </header>

      {/* Mobile Nav Strip */}
      <nav className="md:hidden flex items-center gap-4 px-4 py-2.5 bg-[#0F131A] border-b border-[#252C3A] overflow-x-auto text-xs font-medium">
        {NAV_ITEMS.map((item) => (
          <button
            key={item.id}
            onClick={() => {
              setActiveTab(item.id);
              if (item.id !== "overlay") setOverlayFullMode(false);
            }}
            className={`whitespace-nowrap shrink-0 ${
              activeTab === item.id ? "text-white underline underline-offset-4" : "text-[#9AA6B8]"
            }`}
          >
            {item.label}
          </button>
        ))}
      </nav>

      {/* Main Content */}
      <main className="flex-1">
        {activeTab === "overlay" && (
          <LiveOverlayView
            state={liveState}
            settings={settings}
            gsiStatus={gsiStatus}
            minimapState={minimapState}
            simRunning={simRunning}
            overlayFullMode={overlayFullMode}
            activeCallout={activeCallout}
            onToggleSim={() => setSimRunning((prev) => !prev)}
            onResetSim={() => {
              setSimRunning(true);
              setLiveState(createSimulatedState(settings.role));
            }}
            onMarkRoshanDead={handleMarkRoshanDead}
            onResetRoshan={handleResetRoshan}
            onMarkTormentorDead={handleMarkTormentorDead}
            onUseGlyph={handleUseGlyph}
            onUseEnemyGlyph={handleUseEnemyGlyph}
            onUseScan={handleUseScan}
            onToggleEnemyMissing={handleToggleEnemyMissing}
            onToggleEnemyBuyback={handleToggleEnemyBuyback}
            onToggleWard={handleToggleWard}
            onSaveMatch={handleSaveCurrentMatch}
            onToggleVoiceMute={() =>
              setSettings((prev) => ({ ...prev, voiceEnabled: !prev.voiceEnabled }))
            }
            onToggleAutoCallouts={() =>
              setSettings((prev) => ({ ...prev, autoCallouts: !prev.autoCallouts }))
            }
            onToggleOverlayFullMode={() => setOverlayFullMode((prev) => !prev)}
            onTriggerVoiceDemo={triggerVoiceDemo}
            onOpenSettings={() => setSettingsOpen(true)}
          />
        )}

        {activeTab === "draft" && <DraftHelperView defaultRole={settings.role} />}

        {activeTab === "review" && (
          <PostGameReviewView
            matches={matches}
            selectedMatchId={selectedMatchId}
            onSelectMatch={setSelectedMatchId}
            onSaveAiReview={handleSaveAiReview}
          />
        )}

        {activeTab === "history" && (
          <MatchHistoryView
            matches={matches}
            onOpenReview={(id) => {
              setSelectedMatchId(id);
              setActiveTab("review");
            }}
            onDeleteMatch={handleDeleteMatch}
          />
        )}

        {activeTab === "gsi" && <GsiSetupView gsiStatus={gsiStatus} />}
      </main>

      <SettingsDrawer
        open={settingsOpen}
        settings={settings}
        roster={rosterState}
        focusRoster={isOpenRosterQuery}
        onChange={setSettings}
        onClose={() => setSettingsOpen(false)}
      />
    </div>
  );
}
