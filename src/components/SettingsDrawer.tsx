import { useEffect, useState } from "react";
import { RotateCcw, Volume2, X } from "lucide-react";
import { DEFAULT_SETTINGS, RANK_OPTIONS, ROLE_OPTIONS } from "../data/dotaKnowledge";
import type { CoachAlertsConfig, CoachSettings, Talkativeness, VoiceLanguage } from "../types/dota";
import { listAvailableVoices, speakCoachLine, VOICE_PHRASES } from "../utils/voiceCoach";

interface SettingsDrawerProps {
  open: boolean;
  settings: CoachSettings;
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

export default function SettingsDrawer({ open, settings, onChange, onClose }: SettingsDrawerProps) {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);

  useEffect(() => {
    if (!open) return;
    const load = () => setVoices(listAvailableVoices());
    load();
    window.speechSynthesis?.addEventListener?.("voiceschanged", load);
    return () => {
      window.speechSynthesis?.removeEventListener?.("voiceschanged", load);
    };
  }, [open]);

  if (!open) return null;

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
