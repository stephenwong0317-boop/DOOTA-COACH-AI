import { useEffect, useState } from "react";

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

/**
 * Pure Highground-style top-center callout banner:
 * - Dark box with thin gold left accent bar
 * - Small gold uppercase label: "PERSONAL DOTA COACH"
 * - Large bold condensed uppercase white text, max 2 lines
 * - Fade in, hold ~5s, fade out; hidden when there is nothing to say
 */
export default function LiveCoachCaption({
  callout,
  opacity = 0.9,
  overlayPlacement = false,
}: LiveCoachCaptionProps) {
  const [rendered, setRendered] = useState<LiveCalloutMessage | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!callout) {
      setVisible(false);
      const hideTimer = window.setTimeout(() => setRendered(null), 320);
      return () => window.clearTimeout(hideTimer);
    }

    const holdMs = callout.durationMs > 0 ? callout.durationMs : 5000;
    setRendered(callout);

    // Next frame fade-in
    const rafId = window.requestAnimationFrame(() => {
      setVisible(true);
    });

    // Begin fade-out after hold duration
    const fadeTimer = window.setTimeout(() => {
      setVisible(false);
    }, holdMs);

    // Unmount completely after fade-out finishes
    const clearTimer = window.setTimeout(() => {
      setRendered((prev) => (prev?.id === callout.id ? null : prev));
    }, holdMs + 340);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(fadeTimer);
      window.clearTimeout(clearTimer);
    };
  }, [callout]);

  if (!rendered) return null;

  return (
    <div
      aria-live="polite"
      className={`pointer-events-none select-none z-50 flex justify-center transition-opacity duration-300 ease-out ${
        visible ? "opacity-100" : "opacity-0"
      } ${
        overlayPlacement
          ? "fixed top-2 left-1/2 -translate-x-1/2 w-[min(96vw,720px)]"
          : "w-full max-w-2xl mx-auto"
      }`}
    >
      <div
        style={{
          backgroundColor: `rgba(10, 12, 16, ${Math.min(0.95, Math.max(0.75, opacity)).toFixed(2)})`,
        }}
        className="w-full border-l-[4px] border-l-[#D4A446] px-5 py-3.5 shadow-[0_12px_36px_rgba(0,0,0,0.65)]"
      >
        <div className="text-[11px] font-semibold tracking-[0.18em] uppercase text-[#D4A446]">
          Personal Dota Coach
        </div>
        <p className="mt-1 font-display text-[28px] sm:text-[32px] font-bold uppercase leading-[1.08] tracking-tight text-white line-clamp-2">
          {rendered.headline}
        </p>
      </div>
    </div>
  );
}
