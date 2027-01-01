import { useState } from "react";
import { AlertCircle, CheckCircle2, Sparkles } from "lucide-react";
import { getExpectedBenchmark } from "../data/dotaKnowledge";
import type { AiReviewResult, MatchRecord } from "../types/dota";

interface PostGameReviewViewProps {
  matches: MatchRecord[];
  selectedMatchId: string | null;
  onSelectMatch: (id: string) => void;
  onSaveAiReview: (matchId: string, review: AiReviewResult) => void;
}

function gradeFromRatio(ratio: number): { letter: string; color: string } {
  if (ratio >= 1.1) return { letter: "S", color: "text-[#D4A446]" };
  if (ratio >= 0.98) return { letter: "A", color: "text-[#2EA063]" };
  if (ratio >= 0.85) return { letter: "B", color: "text-[#4B89C7]" };
  if (ratio >= 0.72) return { letter: "C", color: "text-[#D9822B]" };
  return { letter: "D", color: "text-[#F48A79]" };
}

export default function PostGameReviewView({
  matches,
  selectedMatchId,
  onSelectMatch,
  onSaveAiReview,
}: PostGameReviewViewProps) {
  const [loadingAi, setLoadingAi] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  const match = matches.find((m) => m.id === selectedMatchId) || matches[0];

  if (!match) {
    return (
      <div className="max-w-[1200px] mx-auto px-6 py-16 text-center">
        <h1 className="font-display text-3xl font-semibold text-white">No Matches Saved Yet</h1>
        <p className="mt-2 text-sm text-[#9AA6B8]">
          Save a live or simulated session from the Live Overlay to inspect grades, death analysis, and AI coaching.
        </p>
      </div>
    );
  }

  const benchmark = getExpectedBenchmark(match.role, match.rank);
  const farmRatio = match.gpm / Math.max(1, benchmark.gpm);
  const visionRatio = match.wardScore / Math.max(1, benchmark.wardScore);
  const fightScore = (match.kills + match.assists * 0.7) / Math.max(1, match.durationMin / 2.2);
  const objRatio = match.towerDamage / (match.role.includes("Support") ? 1400 : 5200);
  const survivalRatio = benchmark.deaths / Math.max(1, match.deaths);

  const grades = [
    {
      label: "Farm",
      ...gradeFromRatio(farmRatio),
      metric: `${match.gpm} GPM`,
      expected: `Avg ${benchmark.gpm}`,
    },
    {
      label: "Vision",
      ...gradeFromRatio(visionRatio),
      metric: `${match.wardScore} pts`,
      expected: `Avg ${benchmark.wardScore}`,
    },
    {
      label: "Fighting",
      ...gradeFromRatio(fightScore),
      metric: `${match.kills}/${match.deaths}/${match.assists}`,
      expected: `${match.heroDamage.toLocaleString()} dmg`,
    },
    {
      label: "Objectives",
      ...gradeFromRatio(objRatio),
      metric: `${match.towerDamage.toLocaleString()} bld`,
      expected: `${match.durationMin}m game`,
    },
    {
      label: "Survival",
      ...gradeFromRatio(survivalRatio),
      metric: `${match.deaths} deaths`,
      expected: `Avg ${benchmark.deaths}`,
    },
  ];

  const handleGenerateAiReview = async () => {
    setLoadingAi(true);
    setAiError(null);
    try {
      const res = await fetch("/api/coach/review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(match),
      });
      const data = (await res.json()) as AiReviewResult & { error?: string };
      if (!res.ok) {
        setAiError(data.error || "Unable to generate AI post-game review.");
        return;
      }
      onSaveAiReview(match.id, data);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : "Network error while requesting AI review.");
    } finally {
      setLoadingAi(false);
    }
  };

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 pb-5 border-b border-[#252C3A]">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-white">
            Post-Game Review · {match.hero}
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#9AA6B8]">
            <span className={match.result === "Win" ? "text-[#2EA063] font-medium" : "text-[#F48A79] font-medium"}>
              {match.result}
            </span>
            <span aria-hidden="true">·</span>
            <span>{match.role}</span>
            <span aria-hidden="true">·</span>
            <span>{match.rank}</span>
            <span aria-hidden="true">·</span>
            <span>{match.durationMin}m</span>
            <span aria-hidden="true">·</span>
            <span>{match.date}</span>
          </div>
        </div>

        <select
          value={match.id}
          onChange={(e) => onSelectMatch(e.target.value)}
          aria-label="Choose match to review"
          className="px-3 py-2 text-xs bg-[#12161E] border border-[#252C3A] rounded-md text-[#E6EBF2] max-w-xs"
        >
          {matches.map((m) => (
            <option key={m.id} value={m.id}>
              {m.date} · {m.hero} ({m.result}, {m.kills}/{m.deaths}/{m.assists})
            </option>
          ))}
        </select>
      </div>

      {/* Category Grades Strip */}
      <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {grades.map((g) => (
          <div key={g.label} className="bg-[#12161E] border border-[#252C3A] rounded-md p-4">
            <div className="flex items-baseline justify-between">
              <span className="text-xs text-[#9AA6B8]">{g.label}</span>
              <span className={`font-display text-3xl font-bold leading-none ${g.color}`}>
                {g.letter}
              </span>
            </div>
            <div className="mt-2 font-mono-num text-sm font-medium text-white">{g.metric}</div>
            <div className="mt-0.5 font-mono-num text-[11px] text-[#7A879C]">{g.expected}</div>
          </div>
        ))}
      </section>

      {/* AI Coaching Summary */}
      <section className="bg-[#12161E] border border-[#252C3A] rounded-md p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div>
            <h2 className="font-display text-xl font-semibold text-white">
              AI Coach Summary & Improvements
            </h2>
            <p className="text-xs text-[#9AA6B8]">
              Generates a short match summary and 2–3 concrete drills from your stats & deaths
            </p>
          </div>
          <button
            onClick={handleGenerateAiReview}
            disabled={loadingAi}
            className="px-4 py-2 text-xs font-medium bg-[#D9412C] hover:bg-[#C23622] disabled:opacity-60 text-white rounded-md flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {loadingAi ? "Generating Review..." : match.aiReview ? "Regenerate Review" : "Generate AI Review"}
          </button>
        </div>

        {aiError && (
          <div className="px-3.5 py-2.5 text-xs text-[#F48A79] bg-[#D9412C]/10 border border-[#D9412C]/40 rounded-md flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{aiError}</span>
          </div>
        )}

        {match.aiReview ? (
          <div className="space-y-4">
            <p className="text-sm text-[#E6EBF2] leading-relaxed max-w-3xl">
              {match.aiReview.summary}
            </p>
            <div className="flex items-start gap-2 text-xs text-[#7EE2AC]">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>Strongest area: {match.aiReview.keyStrength}</span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2 border-t border-[#252C3A]">
              {match.aiReview.improvements.map((imp, idx) => (
                <div key={imp.title}>
                  <div className="text-xs font-semibold text-[#D4A446]">
                    {idx + 1}. {imp.title}
                  </div>
                  <p className="mt-1 text-xs text-[#CBD4E1] leading-relaxed">{imp.action}</p>
                </div>
              ))}
            </div>
          </div>
        ) : (
          !aiError && (
            <p className="text-xs text-[#7A879C]">
              Click “Generate AI Review” to analyze this match with Gemini and save the summary locally.
            </p>
          )
        )}
      </section>

      {/* Two-Column Breakdown: Event Timeline & Death Analysis */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-5 bg-[#12161E] border border-[#252C3A] rounded-md p-4">
          <h2 className="font-display text-xl font-semibold text-white mb-3">
            Important Events Timeline
          </h2>
          <div className="divide-y divide-[#1D2330]">
            {match.events.map((ev, idx) => (
              <div key={`${ev.time}-${idx}`} className="py-2.5 flex items-start gap-3">
                <span className="font-mono-num text-xs text-[#D4A446] w-12 shrink-0">
                  {ev.time}
                </span>
                <div>
                  <div className="text-xs font-medium text-[#E6EBF2]">{ev.label}</div>
                  <div className="text-[11px] text-[#7A879C]">{ev.type}</div>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="lg:col-span-7 bg-[#12161E] border border-[#252C3A] rounded-md p-4">
          <h2 className="font-display text-xl font-semibold text-white mb-3">
            Death Analysis & Corrections
          </h2>
          {match.deathsDetail.length === 0 ? (
            <p className="text-xs text-[#9AA6B8]">No deaths logged for this match.</p>
          ) : (
            <div className="divide-y divide-[#1D2330]">
              {match.deathsDetail.map((d, idx) => (
                <div key={`${d.time}-${idx}`} className="py-3 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-white">
                      <span className="font-mono-num text-[#F48A79] mr-2">{d.time}</span>
                      {d.location}
                    </span>
                    <span className="text-[#9AA6B8]">
                      Missing: {d.missingEnemies.join(", ")}
                    </span>
                  </div>
                  <p className="text-xs text-[#CBD4E1]">{d.cause}</p>
                  <p className="text-xs text-[#7EE2AC]">Next time: {d.correction}</p>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
