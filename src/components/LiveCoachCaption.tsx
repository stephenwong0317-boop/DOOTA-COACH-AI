import { useEffect, useState } from "react";
import { Radio } from "lucide-react";

export type CoachCalloutTone = "danger" | "warning" | "positive";

export interface LiveCalloutMessage {
  id: string;
  headline: string;
  tone: CoachCalloutTone;
  riskPct?: number;
  createdAt: number;
  durationMs: number;
}

interface LiveCoachCaptionProps {
  callout: LiveCalloutMessage | null;
  opacity?: number;
  overlayPlacement?: boolean;
}

const TONE_STYLES: Record<
  CoachCalloutTone,
  { accentText: string; barBg: string; border: string; kicker: string }
> = {
  danger: {
    accentText: "text-[#FF6B57]",
    barBg: "bg-[#D9412C]",
    border: "border-[#D9412C]/70",
    kicker: "text-[#FF8D7D]",
  },
  warning: {
    accentText: "text-[#F0C25B]",
    barBg: "bg-[#D4A446]",
    border: "border-[#D4A446]/65",
    kicker: "text-[#E7C06A]",
  },
  positive: {
    accentText: "text-[#58D691]",
    barBg: "bg-[#2EA063]",
    border: "border-[#2EA063]/65",
    kicker: "text-[#7EE2AC]",
  },
};

export default function LiveCoachCaption({
  callout,
  opacity = 0.92,
  overlayPlacement = false,
}: LiveCoachCaptionProps) {
  const [progress, setProgress] = useState(1);

  useEffect(() => {
    if (!callout) {
      setProgress(0);
      return;
    }
    setProgress(1);
    const start = Date.now();
    const timer = window.setInterval(() => {
      const elapsed = Date.now() - start;
      const left = Math.max(0, 1 - elapsed / callout.durationMs);
      setProgress(left);
      if (left <= 0) {
        window.clearInterval(timer);
      }
    }, 80);
    return () => window.clearInterval(timer);
  }, [callout]);

  if (!callout || progress <= 0) return null;

  const tone = TONE_STYLES[callout.tone];

  return (
    <div
      aria-live="polite"
      className={`pointer-events-none select-none z-40 flex justify-center transition-all duration-200 ${
        overlayPlacement
          ? "fixed top-36 left-1/2 -translate-x-1/2 w-[min(92vw,760px)]"
          : "w-full max-w-3xl mx-auto"
      }`}
    >
      <div
        style={{
          backgroundColor: `rgba(11, 14, 19, ${Math.min(0.96, opacity).toFixed(2)})`,
        }}
        className={`relative w-full overflow-hidden rounded-sm border ${tone.border} shadow-2xl backdrop-blur-md`}
      >
        <div className="px-5 py-3 flex items-center gap-4">
          {typeof callout.riskPct === "number" && (
            <div className="shrink-0 pr-4 border-r border-[#2B3344] text-center">
              <div className={`font-display text-3xl font-bold leading-none tabular-nums ${tone.accentText}`}>
                {callout.riskPct}%
              </div>
              <div className="mt-0.5 text-[10px] tracking-wider uppercase text-[#9AA6B8]">
                Death Risk
              </div>
            </div>
          )}

          <div className="min-w-0 flex-1">
            <div className={`flex items-center gap-1.5 text-[11px] font-medium tracking-wide uppercase ${tone.kicker}`}>
              <Radio className="w-3 h-3 shrink-0" />
              <span>Personal Dota Coach</span>
            </div>
            <p className="mt-0.5 font-display text-2xl sm:text-[28px] font-semibold leading-tight tracking-tight text-white">
              {callout.headline}
            </p>
          </div>
        </div>

        {/* Auto-dismiss hairline progress bar */}
        <div className="h-[3px] w-full bg-[#1C222E]">
          <div
            className={`h-full origin-left transition-transform duration-75 ${tone.barBg}`}
            style={{ transform: `scaleX(${progress})` }}
          />
        </div>
      </div>
    </div>
  );
}
