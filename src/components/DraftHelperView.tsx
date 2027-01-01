import { useMemo, useState } from "react";
import { RotateCcw, Search, Sparkles, X } from "lucide-react";
import { HERO_CATALOG, ROLE_OPTIONS } from "../data/dotaKnowledge";
import type { HeroCatalogEntry, RolePosition, Side } from "../types/dota";

interface DraftHelperViewProps {
  defaultRole: RolePosition;
}

interface RankedSuggestion {
  hero: HeroCatalogEntry;
  winProbDelta: number;
  score: number;
  countered: string[];
  synergized: string[];
  laneEdge: string;
}

export default function DraftHelperView({ defaultRole }: DraftHelperViewProps) {
  const [role, setRole] = useState<RolePosition>(defaultRole);
  const [side, setSide] = useState<Side>("Radiant");
  const [allies, setAllies] = useState<string[]>(["crystal_maiden", "axe"]);
  const [enemies, setEnemies] = useState<string[]>(["phantom_assassin", "puck", "lion"]);
  const [pickingFor, setPickingFor] = useState<"ally" | "enemy">("enemy");
  const [search, setSearch] = useState("");
  const [aiTip, setAiTip] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiLoading, setAiLoading] = useState(false);

  const pickedSet = useMemo(() => new Set([...allies, ...enemies]), [allies, enemies]);

  const heroById = useMemo(() => {
    const map = new Map<string, HeroCatalogEntry>();
    for (const h of HERO_CATALOG) map.set(h.id, h);
    return map;
  }, []);

  const suggestions = useMemo<RankedSuggestion[]>(() => {
    const candidates = HERO_CATALOG.filter(
      (h) => !pickedSet.has(h.id) && h.roles.includes(role)
    );
    const pool = candidates.length > 0 ? candidates : HERO_CATALOG.filter((h) => !pickedSet.has(h.id));

    return pool
      .map((hero) => {
        const countered = enemies.filter((eid) => hero.counters.includes(eid));
        const synergized = allies.filter((aid) => hero.synergies.includes(aid));
        const counteredBy = enemies.filter((eid) => heroById.get(eid)?.counters.includes(hero.id));

        const baseEdge = hero.metaWinRate - 50;
        const delta = baseEdge + countered.length * 1.4 + synergized.length * 0.9 - counteredBy.length * 1.3;
        const roundedDelta = Number(delta.toFixed(1));

        const laneEdge =
          hero.laneStrength >= 8 && counteredBy.length === 0
            ? "Favored lane (+60/40)"
            : counteredBy.length > countered.length
            ? "Tough lane (42/58)"
            : "Even lane (50/50)";

        return {
          hero,
          winProbDelta: roundedDelta,
          score: roundedDelta,
          countered: countered.map((id) => heroById.get(id)?.name || id),
          synergized: synergized.map((id) => heroById.get(id)?.name || id),
          laneEdge,
        };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 6);
  }, [allies, enemies, heroById, pickedSet, role]);

  const estimatedWinProb = useMemo(() => {
    let prob = 50;
    for (const a of allies) {
      const hero = heroById.get(a);
      if (!hero) continue;
      prob += (hero.metaWinRate - 50) * 0.6;
      for (const e of enemies) {
        if (hero.counters.includes(e)) prob += 1.4;
      }
    }
    for (const e of enemies) {
      const hero = heroById.get(e);
      if (!hero) continue;
      prob -= (hero.metaWinRate - 50) * 0.6;
      for (const a of allies) {
        if (hero.counters.includes(a)) prob -= 1.4;
      }
    }
    return Math.max(25, Math.min(75, Math.round(prob)));
  }, [allies, enemies, heroById]);

  const filteredPool = useMemo(() => {
    const q = search.trim().toLowerCase();
    return HERO_CATALOG.filter(
      (h) => !pickedSet.has(h.id) && (!q || h.name.toLowerCase().includes(q))
    );
  }, [pickedSet, search]);

  const addHero = (id: string) => {
    if (pickedSet.has(id)) return;
    if (pickingFor === "ally" && allies.length < 5) {
      setAllies([...allies, id]);
    } else if (pickingFor === "enemy" && enemies.length < 5) {
      setEnemies([...enemies, id]);
    }
  };

  const removeAlly = (id: string) => setAllies(allies.filter((x) => x !== id));
  const removeEnemy = (id: string) => setEnemies(enemies.filter((x) => x !== id));

  const fetchAiDraftTip = async () => {
    setAiLoading(true);
    setAiError(null);
    setAiTip(null);
    try {
      const res = await fetch("/api/coach/draft-tip", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          role,
          side,
          allies: allies.map((id) => heroById.get(id)?.name || id),
          enemies: enemies.map((id) => heroById.get(id)?.name || id),
          suggested: suggestions.slice(0, 4).map((s) => s.hero.name),
        }),
      });
      const data = (await res.json()) as { tip?: string; error?: string };
      if (!res.ok) {
        setAiError(data.error || "Unable to fetch AI draft advice.");
        return;
      }
      setAiTip(data.tip || "No advice returned.");
    } catch (err) {
      setAiError(err instanceof Error ? err.message : "Network error while requesting draft tip.");
    } finally {
      setAiLoading(false);
    }
  };

  const lanePredictions = [
    {
      lane: "Safelane",
      matchup: `${heroById.get(allies[0])?.name || "Open"} vs ${heroById.get(enemies[2])?.name || "Open"}`,
      edge: allies[0] && enemies[2] && heroById.get(allies[0])?.counters.includes(enemies[2])
        ? "Favored"
        : "Even",
      note: "Contest lotus at 3:00 and keep pull camp unblocked.",
    },
    {
      lane: "Midlane",
      matchup: `${role === "Pos 2 Mid" ? suggestions[0]?.hero.name || "Flex" : "Open"} vs ${
        heroById.get(enemies[1])?.name || "Open"
      }`,
      edge: "Skill Matchup",
      note: "Control 2:00 and 4:00 water runes to sustain lane pressure.",
    },
    {
      lane: "Offlane",
      matchup: `${heroById.get(allies[1])?.name || "Open"} vs ${heroById.get(enemies[0])?.name || "Open"}`,
      edge: allies[1] && enemies[0] && heroById.get(allies[1])?.counters.includes(enemies[0])
        ? "Favored"
        : "Contested",
      note: "Disrupt enemy pull at :53 and force support rotations early.",
    },
  ];

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 pb-5 border-b border-[#252C3A]">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-white">
            Draft Helper
          </h1>
          <p className="mt-1 text-xs text-[#9AA6B8]">
            Pick allies and enemies to calculate counters, lane matchups, and win probability delta
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center p-1 bg-[#12161E] border border-[#252C3A] rounded-md">
            {(["Radiant", "Dire"] as Side[]).map((s) => (
              <button
                key={s}
                onClick={() => setSide(s)}
                className={`px-3 py-1.5 text-xs font-medium rounded-sm transition-colors whitespace-nowrap ${
                  side === s ? "bg-[#222938] text-white" : "text-[#9AA6B8] hover:text-white"
                }`}
              >
                {s}
              </button>
            ))}
          </div>

          <select
            value={role}
            onChange={(e) => setRole(e.target.value as RolePosition)}
            aria-label="Select your drafting role"
            className="px-3 py-2 text-xs bg-[#12161E] border border-[#252C3A] rounded-md text-[#E6EBF2]"
          >
            {ROLE_OPTIONS.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>

          <button
            onClick={() => {
              setAllies([]);
              setEnemies([]);
              setAiTip(null);
              setAiError(null);
            }}
            className="px-3 py-2 text-xs font-medium bg-[#171C26] border border-[#252C3A] hover:bg-[#1F2634] text-[#CBD4E1] rounded-md flex items-center gap-1.5 whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Clear Draft
          </button>
        </div>
      </div>

      {/* Win Probability Strip */}
      <section className="bg-[#12161E] border border-[#252C3A] rounded-md p-4">
        <div className="flex items-center justify-between text-xs mb-2">
          <span className="font-semibold text-[#2EA063] font-mono-num">
            {side} · {estimatedWinProb}% Projected
          </span>
          <span className="text-[#9AA6B8]">Draft balance based on counters & meta win rates</span>
          <span className="font-semibold text-[#F48A79] font-mono-num">
            Enemy · {100 - estimatedWinProb}%
          </span>
        </div>
        <div className="h-2.5 w-full bg-[#3A1E1B] rounded-sm overflow-hidden flex">
          <div
            className="h-full bg-[#2EA063] transition-transform duration-300 origin-left"
            style={{ width: `${estimatedWinProb}%` }}
          />
        </div>

        {/* Ally & Enemy Pick Slots */}
        <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-medium text-[#CBD4E1]">Your Team ({allies.length}/5)</span>
              <button
                onClick={() => setPickingFor("ally")}
                className={`text-xs transition-colors ${
                  pickingFor === "ally"
                    ? "text-[#2EA063] font-semibold underline underline-offset-4"
                    : "text-[#7A879C] hover:text-white"
                }`}
              >
                Adding allies
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {allies.map((id) => (
                <button
                  key={id}
                  onClick={() => removeAlly(id)}
                  className="px-2.5 py-1.5 text-xs bg-[#172620] border border-[#2EA063]/40 text-[#E6EBF2] rounded-md flex items-center gap-1.5 hover:bg-[#1E332A]"
                >
                  <span>{heroById.get(id)?.name || id}</span>
                  <X className="w-3 h-3 text-[#9AA6B8]" />
                </button>
              ))}
              {allies.length === 0 && (
                <span className="text-xs text-[#7A879C]">Click heroes below to add allied picks</span>
              )}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-medium text-[#CBD4E1]">Enemy Team ({enemies.length}/5)</span>
              <button
                onClick={() => setPickingFor("enemy")}
                className={`text-xs transition-colors ${
                  pickingFor === "enemy"
                    ? "text-[#F48A79] font-semibold underline underline-offset-4"
                    : "text-[#7A879C] hover:text-white"
                }`}
              >
                Adding enemies
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {enemies.map((id) => (
                <button
                  key={id}
                  onClick={() => removeEnemy(id)}
                  className="px-2.5 py-1.5 text-xs bg-[#261717] border border-[#D9412C]/40 text-[#E6EBF2] rounded-md flex items-center gap-1.5 hover:bg-[#331D1D]"
                >
                  <span>{heroById.get(id)?.name || id}</span>
                  <X className="w-3 h-3 text-[#9AA6B8]" />
                </button>
              ))}
              {enemies.length === 0 && (
                <span className="text-xs text-[#7A879C]">Click heroes below to add enemy picks</span>
              )}
            </div>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Ranked Counter & Synergy Suggestions */}
        <section className="lg:col-span-7 space-y-4">
          <div className="bg-[#12161E] border border-[#252C3A] rounded-md p-4">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
              <div>
                <h2 className="font-display text-xl font-semibold text-white">
                  Recommended Picks for {role}
                </h2>
                <p className="text-xs text-[#9AA6B8]">
                  Ranked by meta win rate, enemy counter advantage, and team synergy
                </p>
              </div>
              <button
                onClick={fetchAiDraftTip}
                disabled={aiLoading}
                className="px-3.5 py-2 text-xs font-medium bg-[#D9412C] hover:bg-[#C23622] disabled:opacity-60 text-white rounded-md flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5" />
                {aiLoading ? "Analyzing..." : "Ask AI Coach"}
              </button>
            </div>

            {aiError && (
              <div className="mb-3 px-3.5 py-2.5 text-xs text-[#F48A79] bg-[#D9412C]/10 border border-[#D9412C]/40 rounded-md">
                {aiError}
              </div>
            )}
            {aiTip && (
              <div className="mb-3 px-3.5 py-3 text-xs text-[#E6EBF2] bg-[#171C26] border border-[#D4A446]/40 rounded-md leading-relaxed">
                {aiTip}
              </div>
            )}

            <div className="divide-y divide-[#1D2330]">
              {suggestions.map((s) => (
                <div key={s.hero.id} className="py-3 flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-white">{s.hero.name}</span>
                      <span className="text-[11px] text-[#9AA6B8]">
                        Tier {s.hero.tier} · {s.hero.attribute} · Meta {s.hero.metaWinRate}%
                      </span>
                    </div>
                    <div className="mt-1 text-xs text-[#CBD4E1]">
                      {s.countered.length > 0 && `Counters ${s.countered.join(", ")}`}
                      {s.countered.length > 0 && s.synergized.length > 0 && " · "}
                      {s.synergized.length > 0 && `Synergizes with ${s.synergized.join(", ")}`}
                      {s.countered.length === 0 &&
                        s.synergized.length === 0 &&
                        `Power spike: ${s.hero.powerSpike}`}
                    </div>
                    <div className="mt-0.5 text-[11px] text-[#7A879C]">{s.laneEdge}</div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <div
                      className={`font-mono-num text-sm font-semibold ${
                        s.winProbDelta >= 0 ? "text-[#2EA063]" : "text-[#F48A79]"
                      }`}
                    >
                      {s.winProbDelta >= 0 ? `+${s.winProbDelta}%` : `${s.winProbDelta}%`}
                    </div>
                    <button
                      onClick={() => {
                        if (allies.length < 5) setAllies([...allies, s.hero.id]);
                      }}
                      className="px-2.5 py-1.5 text-xs font-medium bg-[#171C26] border border-[#252C3A] hover:bg-[#1F2634] text-[#E6EBF2] rounded-md whitespace-nowrap"
                    >
                      Pick
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Lane Matchup Predictions */}
          <div className="bg-[#12161E] border border-[#252C3A] rounded-md p-4">
            <h2 className="font-display text-xl font-semibold text-white mb-3">
              Lane Matchup Predictions
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {lanePredictions.map((lp) => (
                <div key={lp.lane} className="pt-2 border-t border-[#252C3A]">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-white">{lp.lane}</span>
                    <span className="text-[#D4A446]">{lp.edge}</span>
                  </div>
                  <div className="mt-1 text-xs text-[#CBD4E1]">{lp.matchup}</div>
                  <p className="mt-1 text-[11px] text-[#7A879C]">{lp.note}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Hero Picker Grid */}
        <section className="lg:col-span-5 bg-[#12161E] border border-[#252C3A] rounded-md p-4">
          <div className="flex items-center justify-between gap-3 mb-3">
            <h2 className="font-display text-xl font-semibold text-white">
              Add {pickingFor === "ally" ? "Ally" : "Enemy"} Hero
            </h2>
            <div className="flex items-center p-0.5 bg-[#0B0D11] border border-[#252C3A] rounded-md">
              <button
                onClick={() => setPickingFor("ally")}
                className={`px-2.5 py-1 text-xs rounded-sm ${
                  pickingFor === "ally" ? "bg-[#1E332A] text-[#7EE2AC]" : "text-[#9AA6B8]"
                }`}
              >
                Ally
              </button>
              <button
                onClick={() => setPickingFor("enemy")}
                className={`px-2.5 py-1 text-xs rounded-sm ${
                  pickingFor === "enemy" ? "bg-[#331D1D] text-[#F48A79]" : "text-[#9AA6B8]"
                }`}
              >
                Enemy
              </button>
            </div>
          </div>

          <div className="relative mb-3">
            <Search className="w-3.5 h-3.5 text-[#7A879C] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search hero name..."
              className="w-full pl-9 pr-3 py-2 text-xs bg-[#0B0D11] border border-[#252C3A] rounded-md text-[#E6EBF2] placeholder:text-[#667285]"
            />
          </div>

          <div className="grid grid-cols-2 gap-2 max-h-[420px] overflow-y-auto pr-1">
            {filteredPool.map((hero) => (
              <button
                key={hero.id}
                onClick={() => addHero(hero.id)}
                className="text-left px-3 py-2 bg-[#171C26] border border-[#252C3A] hover:border-[#414B5E] hover:bg-[#1F2634] rounded-md transition-colors"
              >
                <div className="text-xs font-medium text-[#E6EBF2] truncate">{hero.name}</div>
                <div className="text-[11px] text-[#7A879C] font-mono-num">
                  {hero.attribute} · {hero.metaWinRate}%
                </div>
              </button>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
