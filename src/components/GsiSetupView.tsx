import { useState } from "react";
import { AlertTriangle, Check, Copy, Download, RefreshCw, Send } from "lucide-react";
import type { GsiStatusInfo } from "../types/dota";
import { buildDemoHeroGsiPayload, buildSampleGsiPayload } from "../utils/gsiParser";

interface GsiSetupViewProps {
  gsiStatus: GsiStatusInfo;
}

const GSI_CONFIG_PREVIEW = `"Personal Dota Coach Integration"
{
  "uri"           "http://127.0.0.1:3000/api/gsi"
  "timeout"       "5.0"
  "buffer"        "0.1"
  "throttle"      "0.5"
  "heartbeat"     "15.0"
  "data"
  {
    "buildings"     "1"
    "provider"      "1"
    "map"           "1"
    "player"        "1"
    "hero"          "1"
    "abilities"     "1"
    "items"         "1"
    "events"        "1"
    "draft"         "1"
    "wearables"     "0"
  }
  "auth"
  {
    "token"         "personal_dota_coach_local"
  }
}`;

export default function GsiSetupView({ gsiStatus }: GsiSetupViewProps) {
  const [osTab, setOsTab] = useState<"windows" | "macos">("windows");
  const [copied, setCopied] = useState(false);
  const [testResult, setTestResult] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [debugPayload, setDebugPayload] = useState<Record<string, unknown> | null>(null);
  const [debugError, setDebugError] = useState<string | null>(null);

  const isCloudHost =
    typeof window !== "undefined" &&
    window.location.hostname !== "localhost" &&
    window.location.hostname !== "127.0.0.1";

  const handleLoadDebug = async () => {
    setDebugError(null);
    try {
      const res = await fetch("/api/gsi/debug");
      const data = (await res.json()) as {
        lastPayload?: Record<string, unknown> | null;
        lastRejectedReason?: string | null;
      };
      if (data.lastRejectedReason) {
        setDebugError(data.lastRejectedReason);
      }
      setDebugPayload(data.lastPayload || null);
    } catch (err) {
      setDebugError(err instanceof Error ? err.message : "Could not inspect last GSI packet.");
    }
  };

  const pathSnippet =
    osTab === "windows"
      ? "C:\\Program Files (x86)\\Steam\\steamapps\\common\\dota 2 beta\\game\\dota\\cfg\\gamestate_integration\\gamestate_integration_personal_coach.cfg"
      : "~/Library/Application Support/Steam/steamapps/common/dota 2 beta/game/dota/cfg/gamestate_integration/gamestate_integration_personal_coach.cfg";

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(GSI_CONFIG_PREVIEW);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const handleSendTestPacket = async () => {
    setSending(true);
    setTestResult(null);
    try {
      const payload = buildSampleGsiPayload("npc_dota_hero_juggernaut", 1525);
      const res = await fetch("/api/gsi", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { ok?: boolean; packetCount?: number; error?: string };
      if (!res.ok) {
        setTestResult(`Error: ${data.error || res.statusText}`);
      } else {
        setTestResult(
          `Test packet received (total #${data.packetCount}). Switch to Live Overlay to inspect live GSI telemetry.`
        );
      }
    } catch (err) {
      setTestResult(err instanceof Error ? err.message : "Failed to send test GSI packet.");
    } finally {
      setSending(false);
    }
  };

  const handleSendDemoHeroPacket = async () => {
    setSending(true);
    setTestResult(null);
    try {
      const payload = buildDemoHeroGsiPayload();
      const res = await fetch("/api/gsi", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { ok?: boolean; packetCount?: number; error?: string };
      if (!res.ok) {
        setTestResult(`Error: ${data.error || res.statusText}`);
      } else {
        setTestResult(
          `Demo Hero packet received (total #${data.packetCount}). Switch to Live Overlay to verify Ember Spirit, disabled missing warnings, and no fake death risk.`
        );
      }
    } catch (err) {
      setTestResult(err instanceof Error ? err.message : "Failed to send Demo Hero GSI packet.");
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 pb-5 border-b border-[#252C3A]">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-white">
            Game State Integration Setup
          </h1>
          <p className="mt-1 text-xs text-[#9AA6B8]">
            Official Valve GSI only — zero memory reading, zero injection, zero input automation
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href="/api/gsi/config"
            download="gamestate_integration_personal_coach.cfg"
            className="px-3.5 py-2 text-xs font-medium bg-[#D9412C] hover:bg-[#C23622] text-white rounded-md flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Download .cfg File
          </a>
          <button
            onClick={handleSendTestPacket}
            disabled={sending}
            className="px-3.5 py-2 text-xs font-medium bg-[#171C26] border border-[#252C3A] hover:bg-[#1F2634] text-[#E6EBF2] rounded-md flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <Send className="w-3.5 h-3.5" />
            {sending ? "Sending..." : "Send Test GSI Packet"}
          </button>
          <button
            onClick={handleSendDemoHeroPacket}
            disabled={sending}
            className="px-3.5 py-2 text-xs font-medium bg-[#171C26] border border-[#252C3A] hover:bg-[#1F2634] text-[#F0C25B] rounded-md flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            Test Demo Hero
          </button>
        </div>
      </div>

      {isCloudHost && (
        <div className="px-4 py-3.5 bg-[#D9822B]/12 border border-[#D9822B]/50 rounded-md flex items-start gap-3">
          <AlertTriangle className="w-4 h-4 text-[#F2B76D] shrink-0 mt-0.5" />
          <div className="text-xs text-[#E6EBF2] leading-relaxed">
            <span className="font-semibold text-[#F2B76D]">
              Why Dota 2 can&apos;t connect to this online preview URL:
            </span>{" "}
            You are viewing this app in the cloud (<span className="font-mono-num">{window.location.hostname}</span>).
            Dota 2 sends GSI packets to <span className="font-mono-num">http://127.0.0.1:3000/api/gsi</span> on{" "}
            <strong>your own PC</strong>. Export the project to GitHub, download it, and run{" "}
            <span className="font-mono-num">npm run dev</span> +{" "}
            <span className="font-mono-num">npm run electron:dev</span> locally so Dota 2 can connect in bot and live matches.
          </div>
        </div>
      )}

      {/* Live Receiver Status Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-[#12161E] border border-[#252C3A] rounded-md p-4">
          <div className="text-xs text-[#9AA6B8]">Receiver Status</div>
          <div
            className={`mt-1 text-lg font-semibold ${
              gsiStatus.connected ? "text-[#2EA063]" : "text-[#CBD4E1]"
            }`}
          >
            {gsiStatus.connected ? "Connected & Streaming" : "Waiting for Dota 2"}
          </div>
          <div className="mt-1 text-[11px] text-[#7A879C] font-mono-num">
            POST /api/gsi · SSE /api/gsi/stream
          </div>
        </div>

        <div className="bg-[#12161E] border border-[#252C3A] rounded-md p-4">
          <div className="text-xs text-[#9AA6B8]">Packets Received</div>
          <div className="mt-1 font-mono-num text-2xl font-semibold text-white">
            {gsiStatus.packetCount}
          </div>
          <div className="mt-1 text-[11px] text-[#7A879C] font-mono-num">
            {gsiStatus.lastPacketAt
              ? `Last packet ${new Date(gsiStatus.lastPacketAt).toLocaleTimeString()}`
              : "No packets received yet"}
          </div>
        </div>

        <div className="bg-[#12161E] border border-[#252C3A] rounded-md p-4">
          <div className="text-xs text-[#9AA6B8]">Privacy & Cost</div>
          <div className="mt-1 text-lg font-semibold text-[#D4A446]">100% Free Forever</div>
          <div className="mt-1 text-[11px] text-[#7A879C]">
            No login · No subscription · No game limits
          </div>
        </div>
      </section>

      {testResult && (
        <div className="px-4 py-3 text-xs text-[#7EE2AC] bg-[#2EA063]/10 border border-[#2EA063]/40 rounded-md">
          {testResult}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Config Preview */}
        <section className="lg:col-span-6 bg-[#12161E] border border-[#252C3A] rounded-md p-4">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h2 className="font-display text-xl font-semibold text-white">
              gamestate_integration_personal_coach.cfg
            </h2>
            <button
              onClick={handleCopy}
              className="px-2.5 py-1.5 text-xs bg-[#171C26] border border-[#252C3A] hover:bg-[#1F2634] text-[#CBD4E1] rounded-md flex items-center gap-1.5"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-[#2EA063]" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
          <pre className="p-3.5 bg-[#0B0D11] border border-[#252C3A] rounded-md text-xs font-mono-num text-[#CBD4E1] overflow-x-auto leading-relaxed">
            {GSI_CONFIG_PREVIEW}
          </pre>
        </section>

        {/* OS Installation & Electron Desktop App */}
        <section className="lg:col-span-6 space-y-4">
          <div className="bg-[#12161E] border border-[#252C3A] rounded-md p-4 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-display text-xl font-semibold text-white">
                Automatic & Manual Install
              </h2>
              <div className="flex items-center p-0.5 bg-[#0B0D11] border border-[#252C3A] rounded-md">
                <button
                  onClick={() => setOsTab("windows")}
                  className={`px-3 py-1 text-xs rounded-sm ${
                    osTab === "windows" ? "bg-[#222938] text-white" : "text-[#9AA6B8]"
                  }`}
                >
                  Windows
                </button>
                <button
                  onClick={() => setOsTab("macos")}
                  className={`px-3 py-1 text-xs rounded-sm ${
                    osTab === "macos" ? "bg-[#222938] text-white" : "text-[#9AA6B8]"
                  }`}
                >
                  macOS
                </button>
              </div>
            </div>

            <ol className="space-y-2.5 text-xs text-[#CBD4E1] list-decimal list-inside">
              <li>Download the config file above (or let the Electron launcher auto-install it).</li>
              <li>
                Place it inside your Steam Dota 2 folder:
                <div className="mt-1.5 p-2.5 bg-[#0B0D11] border border-[#252C3A] rounded-md font-mono-num text-[11px] break-all text-[#E6EBF2]">
                  {pathSnippet}
                </div>
              </li>
              <li>In Dota 2 Video Settings, choose <strong>Borderless Window</strong> mode.</li>
              <li>Make sure Windows didn&apos;t save the file as <span className="font-mono-num">.cfg.txt</span>.</li>
              <li><strong>Completely restart Dota 2</strong> after placing the file (GSI configs only load at startup).</li>
              <li>Launch Dota 2 (optional launch flag: <span className="font-mono-num">-gamestateintegration</span>).</li>
            </ol>
          </div>

          <div className="bg-[#12161E] border border-[#252C3A] rounded-md p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-xl font-semibold text-white">
                Last Received Payload
              </h2>
              <button
                onClick={handleLoadDebug}
                className="px-2.5 py-1.5 text-xs bg-[#171C26] border border-[#252C3A] hover:bg-[#1F2634] text-[#CBD4E1] rounded-md flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Inspect
              </button>
            </div>
            {debugError && (
              <div className="text-xs text-[#F48A79]">{debugError}</div>
            )}
            {debugPayload ? (
              <pre className="p-3 bg-[#0B0D11] border border-[#252C3A] rounded-md text-[11px] font-mono-num text-[#CBD4E1] max-h-44 overflow-auto">
                {JSON.stringify(debugPayload, null, 2)}
              </pre>
            ) : (
              <p className="text-xs text-[#7A879C]">
                No raw Dota 2 packet captured yet. Click Inspect after starting a local bot match or clicking Send Test GSI Packet.
              </p>
            )}
          </div>

          <div className="bg-[#12161E] border border-[#252C3A] rounded-md p-4 space-y-2">
            <h2 className="font-display text-xl font-semibold text-white">
              One-Click Desktop App (Windows & macOS)
            </h2>
            <p className="text-xs text-[#9AA6B8]">
              Electron now starts the local GSI server automatically, installs your Dota 2 config, and opens the click-through overlay in one click:
            </p>
            <ul className="space-y-1 text-xs text-[#CBD4E1] font-mono-num">
              <li>Windows: double-click Start-Personal-Dota-Coach.bat</li>
              <li>macOS: double-click Start-Personal-Dota-Coach.command</li>
              <li>Standalone installer: npm run dist:win / npm run dist:mac</li>
            </ul>
            <p className="pt-1 text-xs text-[#9AA6B8]">
              Hotkeys: <span className="font-mono-num text-white">F9</span> hide/show overlay ·{" "}
              <span className="font-mono-num text-white">F10</span> toggle click-through.
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}
