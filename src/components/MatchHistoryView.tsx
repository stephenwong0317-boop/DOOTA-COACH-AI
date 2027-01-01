import { useMemo, useState } from "react";
import { Download, Search, Trash2 } from "lucide-react";
import type { MatchRecord } from "../types/dota";

interface MatchHistoryViewProps {
  matches: MatchRecord[];
  onOpenReview: (matchId: string) => void;
  onDeleteMatch: (matchId: string) => void;
}

function SparklineChart({
  title,
  values,
  labels,
  color,
  unit,
}: {
  title: string;
  values: number[];
  labels: string[];
  color: string;
  unit: string;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  if (values.length === 0) return null;

  const width = 320;
  const height = 110;
  const padX = 16;
  const padY = 18;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(1, max - min);

  const points = values.map((v, i) => {
    const x =
      values.length === 1
        ? width / 2
        : padX + (i / (values.length - 1)) * (width - padX * 2);
    const y = height - padY - ((v - min) / span) * (height - padY * 2);
    return { x, y, v, label: labels[i] };
  });

  const pathD = points.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x} ${p.y}`).join(" ");
  const activePoint = hoverIdx !== null ? points[hoverIdx] : points[points.length - 1];

  return (
    <div className="bg-[#12161E] border border-[#252C3A] rounded-md p-4">
      <div className="flex items-baseline justify-between gap-2 mb-2">
        <span className="text-xs text-[#9AA6B8]">{title}</span>
        <span className="font-mono-num text-sm font-semibold text-white">
          {activePoint.v.toLocaleString()} {unit}
          <span className="ml-1.5 text-[11px] font-normal text-[#7A879C]">
            ({activePoint.label})
          </span>
        </span>
      </div>
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-24 overflow-visible">
        <line x1={padX} y1={height - padY} x2={width - padX} y2={height - padY} stroke="#252C3A" strokeWidth="1" />
        <path d={pathD} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        {points.map((p, i) => (
          <g key={i} onMouseEnter={() => setHoverIdx(i)} onMouseLeave={() => setHoverIdx(null)}>
            <circle cx={p.x} cy={p.y} r="10" fill="transparent" className="cursor-pointer" />
            <circle
              cx={p.x}
              cy={p.y}
              r={hoverIdx === i ? 4.5 : 3}
              fill={color}
              stroke="#0B0D11"
              strokeWidth="1.5"
            />
          </g>
        ))}
      </svg>
    </div>
  );
}

export default function MatchHistoryView({
  matches,
  onOpenReview,
  onDeleteMatch,
}: MatchHistoryViewProps) {
  const [filterResult, setFilterResult] = useState<"All" | "Win" | "Loss">("All");
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return matches.filter((m) => {
      if (filterResult !== "All" && m.result !== filterResult) return false;
      if (q && !m.hero.toLowerCase().includes(q) && !m.role.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [filterResult, matches, query]);

  const chronological = useMemo(() => [...matches].reverse(), [matches]);
  const wins = matches.filter((m) => m.result === "Win").length;
  const winRate = matches.length ? Math.round((wins / matches.length) * 100) : 0;

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(matches, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "personal-dota-coach-history.json";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 pb-5 border-b border-[#252C3A]">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-white">
            Match History & Progress
          </h1>
          <div className="mt-1 text-xs text-[#9AA6B8]">
            {matches.length} local games saved · {winRate}% win rate · Stored strictly in browser localStorage
          </div>
        </div>

        <button
          onClick={handleExportJson}
          className="px-3.5 py-2 text-xs font-medium bg-[#171C26] border border-[#252C3A] hover:bg-[#1F2634] text-[#E6EBF2] rounded-md flex items-center gap-1.5 whitespace-nowrap self-start md:self-auto"
        >
          <Download className="w-3.5 h-3.5" />
          Export JSON
        </button>
      </div>

      {/* Progress Charts */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <SparklineChart
          title="Gold Per Minute (GPM)"
          values={chronological.map((m) => m.gpm)}
          labels={chronological.map((m) => m.date.slice(5))}
          color="#D4A446"
          unit="GPM"
        />
        <SparklineChart
          title="Deaths Per Game"
          values={chronological.map((m) => m.deaths)}
          labels={chronological.map((m) => m.date.slice(5))}
          color="#D9412C"
          unit="deaths"
        />
        <SparklineChart
          title="Vision / Ward Score"
          values={chronological.map((m) => m.wardScore)}
          labels={chronological.map((m) => m.date.slice(5))}
          color="#2EA063"
          unit="pts"
        />
      </section>

      {/* Filter Toolbar & Match Table */}
      <section className="bg-[#12161E] border border-[#252C3A] rounded-md p-4">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex items-center p-1 bg-[#0B0D11] border border-[#252C3A] rounded-md">
            {(["All", "Win", "Loss"] as const).map((tab) => (
              <button
                key={tab}
                onClick={() => setFilterResult(tab)}
                className={`px-3 py-1 text-xs font-medium rounded-sm transition-colors ${
                  filterResult === tab ? "bg-[#222938] text-white" : "text-[#9AA6B8] hover:text-white"
                }`}
              >
                {tab}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-[#7A879C] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter hero or role..."
              className="w-full pl-9 pr-3 py-1.5 text-xs bg-[#0B0D11] border border-[#252C3A] rounded-md text-[#E6EBF2] placeholder:text-[#667285]"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-[#252C3A] text-left text-[#7A879C]">
                <th className="py-2 font-medium">Date</th>
                <th className="py-2 font-medium">Hero</th>
                <th className="py-2 font-medium">Role</th>
                <th className="py-2 font-medium">Result</th>
                <th className="py-2 font-medium text-right">K / D / A</th>
                <th className="py-2 font-medium text-right">GPM</th>
                <th className="py-2 font-medium text-right">LH</th>
                <th className="py-2 font-medium text-right">Wards</th>
                <th className="py-2 font-medium text-right">Duration</th>
                <th className="py-2 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1D2330]">
              {filtered.map((m) => (
                <tr key={m.id} className="hover:bg-[#171C26]/70 transition-colors">
                  <td className="py-2.5 font-mono-num text-[#9AA6B8]">{m.date}</td>
                  <td className="py-2.5 font-medium text-white">{m.hero}</td>
                  <td className="py-2.5 text-[#CBD4E1]">{m.role}</td>
                  <td
                    className={`py-2.5 font-medium ${
                      m.result === "Win" ? "text-[#2EA063]" : "text-[#F48A79]"
                    }`}
                  >
                    {m.result}
                  </td>
                  <td className="py-2.5 text-right font-mono-num text-[#E6EBF2]">
                    {m.kills}/{m.deaths}/{m.assists}
                  </td>
                  <td className="py-2.5 text-right font-mono-num text-[#D4A446]">{m.gpm}</td>
                  <td className="py-2.5 text-right font-mono-num text-[#CBD4E1]">{m.lastHits}</td>
                  <td className="py-2.5 text-right font-mono-num text-[#CBD4E1]">{m.wardScore}</td>
                  <td className="py-2.5 text-right font-mono-num text-[#9AA6B8]">{m.durationMin}m</td>
                  <td className="py-2.5 text-right">
                    <div className="inline-flex items-center gap-3">
                      <button
                        onClick={() => onOpenReview(m.id)}
                        className="text-[#CBD4E1] hover:text-white underline underline-offset-4"
                      >
                        Review
                      </button>
                      <button
                        onClick={() => onDeleteMatch(m.id)}
                        aria-label={`Delete ${m.hero} match`}
                        className="text-[#7A879C] hover:text-[#F48A79] transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={10} className="py-8 text-center text-[#7A879C]">
                    No matches match the current filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
