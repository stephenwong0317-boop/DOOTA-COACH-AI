import { useEffect, useState } from "react";
import { RotateCcw, RefreshCw, Volume2, X } from "lucide-react";
import { DEFAULT_SETTINGS, RANK_OPTIONS, ROLE_OPTIONS } from "../data/dotaKnowledge";
import type { CoachAlertsConfig, CoachSettings, Talkativeness, VoiceLanguage } from "../types/dota";
import type { EnemyRosterState, GankWarningEvent } from "../utils/enemyTracker";
import { ALL_DOTA_HEROES } from "../utils/heroRoster";
import { listAvailableVoices, speakCoachLine, VOICE_PHRASES } from "../utils/voiceCoach";

type RosterPayload = EnemyRosterState & {
  gankWarnings?: GankWarningEvent[];
  debugImages?: { topbar: boolean; minimap: boolean };
};

interface SettingsDrawerProps {
  open: boolean;
  settings: CoachSettings;
  roster?: RosterPayload | null;
  focusRoster?: boolean;
  onChange: (next: CoachSettings) => void;
  onClose: () => void;
}

const LANGUAGE_LABELS: Record<VoiceLanguage, string> = {
  "en-US": "English (US)",
  "es-ES": "Español",
  "ru-RU": "Русский",
  "zh-CN": "中文 (Mandarin)",
  "fil-PH": "Tagalog / Filipino",
};

const ALERT_LABELS: Array<{ key: keyof CoachAlertsConfig; label: string; desc: string }> = [
  { key: "roshan", label: "Roshan & Aegis Timers", desc: "Respawn window and 30s Aegis expiry warning" },
  { key: "runes", label: "Rune Timers", desc: "Power, Bounty, Water, Wisdom, and Lotus Pool" },
  { key: "neutralStack", label: "Neutral Stack Cue", desc: "Pull prompt around the :53 second mark" },
  { key: "tormentor", label: "Tormentor & Glyph", desc: "20:00 spawn, 10:00 respawn, and Glyph CD" },
  { key: "missingHeroes", label: "Missing Heroes", desc: "Tracks enemies off map with duration timer" },
  { key: "dangerWarnings", label: "Danger Warnings", desc: "Smoke gank, 3+ missing, and low-HP alerts" },
  { key: "wardSuggestions", label: "Ward Vision Spots", desc: "Highlights dark high-value observer cliffs" },
  { key: "itemTips", label: "Item & Build Tips", desc: "Dynamic counter-item advice vs enemy lineup" },
];

export default function SettingsDrawer({
  open,
  settings,
  roster,
  focusRoster = false,
  onChange,
  onClose,
}: SettingsDrawerProps) {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [heroInputs, setHeroInputs] = useState<string[]>(["", "", "", "", ""]);
  const [rosterMsg, setRosterMsg] = useState<string | null>(null);
  const [rosterBusy, setRosterBusy] = useState(false);
  const [imgBust, setImgBust] = useState(Date.now());

  useEffect(() => {
    if (!open) return;
    const load = () => setVoices(listAvailableVoices());
    load();
    window.speechSynthesis?.addEventListener?.("voiceschanged", load);
    return () => {
      window.speechSynthesis?.removeEventListener?.("voiceschanged", load);
    };
  }, [open]);

  useEffect(() => {
    if (!open || !roster?.heroes) return;
    setHeroInputs(Array.from({ length: 5 }, (_, i) => roster.heroes[i] || ""));
  }, [open, roster?.heroes?.join(",")]);

  if (!open) return null;

  const handleSaveRoster = async () => {
    setRosterBusy(true);
    setRosterMsg(null);
    try {
      const res = await fetch("/api/roster/manual", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ heroes: heroInputs }),
      });
      const data = await res.json();
      if (!res.ok) {
        setRosterMsg(data.error || "Could not save roster.");
      } else {
        setRosterMsg(`Saved ${data.heroes?.length || 0}/5 enemy heroes.`);
        setImgBust(Date.now());
      }
    } catch {
      setRosterMsg("Failed to contact local server.");
    } finally {
      setRosterBusy(false);
    }
  };

  const handleResetRoster = async () => {
    setRosterBusy(true);
    setRosterMsg(null);
    try {
      await fetch("/api/roster/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      setHeroInputs(["", "", "", "", ""]);
      setRosterMsg("Roster cleared. Auto-detection will retry.");
    } catch {
      setRosterMsg("Failed to reset roster.");
    } finally {
      setRosterBusy(false);
    }
  };

  const rosterSection = (
    <section
      className={`space-y-3 ${focusRoster ? "pb-4 border-b border-[#252C3A]" : "pt-4 border-t border-[#252C3A]"}`}
    >
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-white">Enemy Roster (Manual Fallback)</h3>
          <p className="text-[11px] text-[#7A879C]">
            Auto-detected from the top bar. Edit only if a portrait was misread.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setImgBust(Date.now())}
          title="Refresh debug screenshots"
          className="p-1.5 text-[#9AA6B8] hover:text-white rounded-md hover:bg-[#171C26]"
        >
          <RefreshCw className="w-3.5 h-3.5" />
        </button>
      </div>

      {roster?.lastError && (
        <div className="text-[11px] text-[#E6B86A] bg-[#D4A446]/10 border border-[#D4A446]/30 rounded px-2.5 py-1.5">
          {roster.lastError}
        </div>
      )}

      <datalist id="dota-hero-list">
        {ALL_DOTA_HEROES.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>

      <div className="grid grid-cols-1 gap-2">
        {heroInputs.map((val, idx) => (
          <div key={idx} className="flex items-center gap-2">
            <span className="w-5 text-[11px] font-mono-num text-[#7A879C]">{idx + 1}.</span>
            <input
              type="text"
              list="dota-hero-list"
              value={val}
              placeholder={`Enemy hero ${idx + 1}`}
              onChange={(e) => {
                const next = [...heroInputs];
                next[idx] = e.target.value;
                setHeroInputs(next);
              }}
              className="flex-1 px-2.5 py-1.5 text-xs bg-[#0B0D11] border border-[#252C3A] rounded-md text-[#E6EBF2]"
            />
          </div>
        ))}
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={rosterBusy}
          onClick={handleSaveRoster}
          className="flex-1 px-3 py-1.5 text-xs font-medium bg-[#D4A446] hover:bg-[#C29338] text-[#0B0D11] rounded-md transition-colors disabled:opacity-60"
        >
          Save Roster
        </button>
        <button
          type="button"
          disabled={rosterBusy}
          onClick={handleResetRoster}
          className="px-3 py-1.5 text-xs font-medium bg-[#171C26] border border-[#252C3A] hover:bg-[#1F2634] text-[#CBD4E1] rounded-md transition-colors disabled:opacity-60"
        >
          Reset
        </button>
      </div>

      {rosterMsg && <div className="text-[11px] text-[#7EE2AC]">{rosterMsg}</div>}

      {roster && roster.tracked && roster.tracked.length > 0 && (
        <div className="space-y-1.5 pt-2">
          <div className="text-[11px] font-medium text-[#9AA6B8]">
            Live Tracking · {roster.deadDetectionSupported ? "Dead check active" : "Dead check unavailable"}
          </div>
          <div className="text-[10px] text-[#7A879C]">{roster.deadDetectionNote}</div>
          <div className="divide-y divide-[#1D2330] border border-[#252C3A] rounded-md bg-[#0B0D11]">
            {roster.tracked.map((hero) => {
              const statusText = hero.dead
                ? "Likely dead"
                : hero.visible
                ? `Visible (${hero.lastSeenZone || "map"})`
                : hero.missing
                ? `Missing ${hero.missingSec}s (${hero.lastSeenZone || "unknown"})`
                : "Not seen yet";
              return (
                <div key={hero.name} className="px-2.5 py-1.5 flex items-center justify-between text-[11px]">
                  <span className="text-[#E6EBF2] font-medium">{hero.name}</span>
                  <span
                    className={
                      hero.dead
                        ? "text-[#7A879C]"
                        : hero.missing
                        ? "text-[#F17A68]"
                        : hero.visible
                        ? "text-[#7EE2AC]"
                        : "text-[#9AA6B8]"
                    }
                  >
                    {statusText}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {roster?.debugImages && (roster.debugImages.topbar || roster.debugImages.minimap) && (
        <div className="space-y-2 pt-2">
          <div className="text-[11px] font-medium text-[#9AA6B8]">Latest Annotated Screenshots</div>
          {roster.debugImages.topbar && (
            <div className="space-y-1">
              <div className="text-[10px] text-[#7A879C]">Top hero bar</div>
              <img
                src={`/api/debug/image/topbar?t=${imgBust}`}
                alt="Annotated top hero bar"
                className="w-full rounded border border-[#252C3A] bg-[#0B0D11]"
              />
            </div>
          )}
          {roster.debugImages.minimap && (
            <div className="space-y-1">
              <div className="text-[10px] text-[#7A879C]">Minimap detections</div>
              <img
                src={`/api/debug/image/minimap?t=${imgBust}`}
                alt="Annotated minimap detections"
                className="w-48 rounded border border-[#252C3A] bg-[#0B0D11]"
              />
            </div>
          )}
        </div>
      )}
    </section>
  );

  const update = <K extends keyof CoachSettings>(key: K, value: CoachSettings[K]) => {
    onChange({ ...settings, [key]: value });
  };

  const toggleAlert = (key: keyof CoachAlertsConfig) => {
    onChange({
      ...settings,
      alerts: { ...settings.alerts, [key]: !settings.alerts[key] },
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="absolute inset-0 bg-black/60 backdrop-blur-[2px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        role="dialog"
        aria-label="Coach Settings"
        className="relative z-10 w-full max-w-md h-full bg-[#12161E] border-l border-[#252C3A] flex flex-col"
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#252C3A]">
          <div>
            <h2 className="font-display text-2xl font-semibold text-white">Coach Settings</h2>
            <p className="text-xs text-[#9AA6B8]">Stored locally on this device · 100% free</p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close settings"
            className="p-2 text-[#9AA6B8] hover:text-white rounded-md hover:bg-[#171C26] transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {focusRoster && rosterSection}

          {/* Role & Rank Benchmarks */}
          <section className="space-y-3">
            <h3 className="text-sm font-semibold text-white">Role & Rank Benchmarks</h3>
            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs text-[#9AA6B8]">Primary Role</span>
                <select
                  value={settings.role}
                  onChange={(e) => update("role", e.target.value as CoachSettings["role"])}
                  className="w-full px-3 py-2 text-xs bg-[#0B0D11] border border-[#252C3A] rounded-md text-[#E6EBF2]"
                >
                  {ROLE_OPTIONS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-xs text-[#9AA6B8]">Target Rank</span>
                <select
                  value={settings.rank}
                  onChange={(e) => update("rank", e.target.value as CoachSettings["rank"])}
                  className="w-full px-3 py-2 text-xs bg-[#0B0D11] border border-[#252C3A] rounded-md text-[#E6EBF2]"
                >
                  {RANK_OPTIONS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </section>

          {/* Overlay Appearance & Hotkey */}
          <section className="space-y-3 pt-4 border-t border-[#252C3A]">
            <h3 className="text-sm font-semibold text-white">Overlay & Hotkeys</h3>
            <label className="block space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#9AA6B8]">Overlay Panel Opacity</span>
                <span className="font-mono-num text-[#E6EBF2]">
                  {Math.round(settings.overlayOpacity * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.4}
                max={1}
                step={0.05}
                value={settings.overlayOpacity}
                onChange={(e) => update("overlayOpacity", Number(e.target.value))}
                className="w-full accent-[#D4A446]"
              />
            </label>

            <label className="flex items-center justify-between gap-4 pt-1">
              <div>
                <div className="text-xs font-medium text-[#E6EBF2]">Hide / Show Hotkey</div>
                <div className="text-[11px] text-[#7A879C]">Instantly hides overlay HUD without stealing focus</div>
              </div>
              <select
                value={settings.hideHotkey}
                onChange={(e) => update("hideHotkey", e.target.value)}
                className="px-3 py-1.5 text-xs font-mono-num bg-[#0B0D11] border border-[#252C3A] rounded-md text-[#E6EBF2]"
              >
                {["F7", "F8", "F9", "F10", "F11"].map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
            </label>
          </section>

          {/* Voice Coach */}
          <section className="space-y-3 pt-4 border-t border-[#252C3A]">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">Voice Coach</h3>
              <button
                onClick={() => update("voiceEnabled", !settings.voiceEnabled)}
                className={`px-3 py-1 text-xs font-medium rounded-md border transition-colors ${
                  settings.voiceEnabled
                    ? "bg-[#2EA063]/15 border-[#2EA063]/60 text-[#7EE2AC]"
                    : "bg-[#171C26] border-[#252C3A] text-[#9AA6B8]"
                }`}
              >
                {settings.voiceEnabled ? "Enabled" : "Muted"}
              </button>
            </div>

            <label className="flex items-center justify-between gap-4 py-1 cursor-pointer">
              <div>
                <div className="text-xs font-medium text-[#E6EBF2]">Hands-Free Floating Subtitles</div>
                <div className="text-[11px] text-[#7A879C]">
                  Automatically displays what the coach says on screen (no clicking)
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.autoCallouts}
                onChange={() => update("autoCallouts", !settings.autoCallouts)}
                className="w-4 h-4 accent-[#D4A446] rounded cursor-pointer shrink-0"
              />
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs text-[#9AA6B8]">Language</span>
                <select
                  value={settings.voiceLanguage}
                  onChange={(e) => update("voiceLanguage", e.target.value as VoiceLanguage)}
                  className="w-full px-3 py-2 text-xs bg-[#0B0D11] border border-[#252C3A] rounded-md text-[#E6EBF2]"
                >
                  {(Object.keys(LANGUAGE_LABELS) as VoiceLanguage[]).map((lang) => (
                    <option key={lang} value={lang}>
                      {LANGUAGE_LABELS[lang]}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-xs text-[#9AA6B8]">Talkativeness</span>
                <select
                  value={settings.talkativeness}
                  onChange={(e) => update("talkativeness", e.target.value as Talkativeness)}
                  className="w-full px-3 py-2 text-xs bg-[#0B0D11] border border-[#252C3A] rounded-md text-[#E6EBF2]"
                >
                  <option value="quiet">Quiet (critical only)</option>
                  <option value="balanced">Balanced</option>
                  <option value="active">Active (full coach)</option>
                </select>
              </label>
            </div>

            {voices.length > 0 && (
              <label className="block space-y-1">
                <span className="text-xs text-[#9AA6B8]">System Voice</span>
                <select
                  value={settings.voiceName}
                  onChange={(e) => update("voiceName", e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-[#0B0D11] border border-[#252C3A] rounded-md text-[#E6EBF2]"
                >
                  <option value="">Default Browser Voice</option>
                  {voices.map((v) => (
                    <option key={v.name} value={v.name}>
                      {v.name} ({v.lang})
                    </option>
                  ))}
                </select>
              </label>
            )}

            <label className="block space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#9AA6B8]">Voice Volume</span>
                <span className="font-mono-num text-[#E6EBF2]">
                  {Math.round(settings.voiceVolume * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={settings.voiceVolume}
                onChange={(e) => update("voiceVolume", Number(e.target.value))}
                className="w-full accent-[#2EA063]"
              />
            </label>

            <button
              onClick={() =>
                speakCoachLine(VOICE_PHRASES[settings.voiceLanguage].test, settings, { force: true })
              }
              className="w-full px-3 py-2 text-xs font-medium bg-[#171C26] border border-[#252C3A] hover:bg-[#1F2634] text-[#E6EBF2] rounded-md flex items-center justify-center gap-2 transition-colors"
            >
              <Volume2 className="w-3.5 h-3.5" />
              Test Voice Line
            </button>
          </section>

          {/* Active Overlay Alerts */}
          <section className="space-y-2.5 pt-4 border-t border-[#252C3A]">
            <h3 className="text-sm font-semibold text-white">Active Alerts</h3>
            <div className="divide-y divide-[#1D2330]">
              {ALERT_LABELS.map((item) => (
                <label
                  key={item.key}
                  className="py-2.5 flex items-center justify-between gap-4 cursor-pointer"
                >
                  <div>
                    <div className="text-xs font-medium text-[#E6EBF2]">{item.label}</div>
                    <div className="text-[11px] text-[#7A879C]">{item.desc}</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.alerts[item.key]}
                    onChange={() => toggleAlert(item.key)}
                    className="w-4 h-4 accent-[#D4A446] rounded cursor-pointer shrink-0"
                  />
                </label>
              ))}
            </div>
          </section>

          {!focusRoster && rosterSection}
        </div>

        <div className="px-6 py-4 border-t border-[#252C3A] flex items-center justify-between">
          <button
            onClick={() => onChange(DEFAULT_SETTINGS)}
            className="text-xs text-[#9AA6B8] hover:text-white flex items-center gap-1.5 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Defaults
          </button>
          <button
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium bg-[#D9412C] hover:bg-[#C23622] text-white rounded-md transition-colors"
          >
            Done
          </button>
        </div>
      </aside>
    </div>
  );
}
