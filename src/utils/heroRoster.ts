/**
 * Canonical Dota 2 hero list + strict normalization for vision identification
 * and manual fallback roster editing.
 */
export const ALL_DOTA_HEROES: string[] = [
  "Abaddon", "Alchemist", "Ancient Apparition", "Anti-Mage", "Arc Warden",
  "Axe", "Bane", "Batrider", "Beastmaster", "Bloodseeker",
  "Bounty Hunter", "Brewmaster", "Bristleback", "Broodmother", "Centaur Warrunner",
  "Chaos Knight", "Chen", "Clinkz", "Clockwerk", "Crystal Maiden",
  "Dark Seer", "Dark Willow", "Dawnbreaker", "Dazzle", "Death Prophet",
  "Disruptor", "Doom", "Dragon Knight", "Drow Ranger", "Earth Spirit",
  "Earthshaker", "Elder Titan", "Ember Spirit", "Enchantress", "Enigma",
  "Faceless Void", "Grimstroke", "Gyrocopter", "Hoodwink", "Huskar",
  "Invoker", "Io", "Jakiro", "Juggernaut", "Keeper of the Light",
  "Kez", "Kunkka", "Legion Commander", "Leshrac", "Lich",
  "Lifestealer", "Lina", "Lion", "Lone Druid", "Luna",
  "Lycan", "Magnus", "Marci", "Mars", "Medusa",
  "Meepo", "Mirana", "Monkey King", "Morphling", "Muerta",
  "Naga Siren", "Nature's Prophet", "Necrophos", "Night Stalker", "Nyx Assassin",
  "Ogre Magi", "Omniknight", "Oracle", "Outworld Destroyer", "Pangolier",
  "Phantom Assassin", "Phantom Lancer", "Phoenix", "Primal Beast", "Puck",
  "Pudge", "Pugna", "Queen of Pain", "Razor", "Riki",
  "Ringmaster", "Rubick", "Sand King", "Shadow Demon", "Shadow Fiend",
  "Shadow Shaman", "Silencer", "Skywrath Mage", "Slardar", "Slark",
  "Snapfire", "Sniper", "Spectre", "Spirit Breaker", "Storm Spirit",
  "Sven", "Techies", "Templar Assassin", "Terrorblade", "Tidehunter",
  "Timbersaw", "Tinker", "Tiny", "Treant Protector", "Troll Warlord",
  "Tusk", "Underlord", "Undying", "Ursa", "Vengeful Spirit",
  "Venomancer", "Viper", "Visage", "Void Spirit", "Warlock",
  "Weaver", "Windranger", "Winter Wyvern", "Witch Doctor", "Wraith King",
  "Zeus",
];

const HERO_ALIAS_MAP = new Map<string, string>([
  ["am", "Anti-Mage"],
  ["antimage", "Anti-Mage"],
  ["aa", "Ancient Apparition"],
  ["bb", "Bristleback"],
  ["bh", "Bounty Hunter"],
  ["bs", "Bloodseeker"],
  ["centaur", "Centaur Warrunner"],
  ["ck", "Chaos Knight"],
  ["cm", "Crystal Maiden"],
  ["dk", "Dragon Knight"],
  ["dp", "Death Prophet"],
  ["drow", "Drow Ranger"],
  ["ds", "Dark Seer"],
  ["dw", "Dark Willow"],
  ["es", "Earthshaker"],
  ["et", "Elder Titan"],
  ["furion", "Nature's Prophet"],
  ["fv", "Faceless Void"],
  ["gyro", "Gyrocopter"],
  ["kotl", "Keeper of the Light"],
  ["lc", "Legion Commander"],
  ["ls", "Lifestealer"],
  ["mk", "Monkey King"],
  ["np", "Nature's Prophet"],
  ["ns", "Night Stalker"],
  ["nyx", "Nyx Assassin"],
  ["od", "Outworld Destroyer"],
  ["ogre", "Ogre Magi"],
  ["omni", "Omniknight"],
  ["pa", "Phantom Assassin"],
  ["pl", "Phantom Lancer"],
  ["qop", "Queen of Pain"],
  ["sb", "Spirit Breaker"],
  ["sd", "Shadow Demon"],
  ["sf", "Shadow Fiend"],
  ["shaman", "Shadow Shaman"],
  ["sk", "Sand King"],
  ["sky", "Skywrath Mage"],
  ["ss", "Shadow Shaman"],
  ["ta", "Templar Assassin"],
  ["tb", "Terrorblade"],
  ["tide", "Tidehunter"],
  ["timber", "Timbersaw"],
  ["treant", "Treant Protector"],
  ["troll", "Troll Warlord"],
  ["venge", "Vengeful Spirit"],
  ["vengeful", "Vengeful Spirit"],
  ["veno", "Venomancer"],
  ["void", "Faceless Void"],
  ["wd", "Witch Doctor"],
  ["wk", "Wraith King"],
  ["wr", "Windranger"],
  ["ww", "Winter Wyvern"],
  ["zuus", "Zeus"],
]);

const CANONICAL_BY_KEY = new Map<string, string>();
for (const hero of ALL_DOTA_HEROES) {
  CANONICAL_BY_KEY.set(hero.toLowerCase().replace(/[^a-z0-9]/g, ""), hero);
}

/**
 * Normalizes a raw hero name (from Gemini, Valve internal name, or manual entry)
 * to a canonical Dota 2 hero name. Returns null if unrecognized.
 */
export function normalizeDotaHeroName(raw: string): string | null {
  if (!raw || typeof raw !== "string") return null;
  const cleaned = raw
    .trim()
    .replace(/^npc_dota_hero_/, "")
    .replace(/_/g, " ")
    .replace(/\s+/g, " ");
  if (!cleaned) return null;

  const lower = cleaned.toLowerCase();
  const key = lower.replace(/[^a-z0-9]/g, "");

  if (CANONICAL_BY_KEY.has(key)) {
    return CANONICAL_BY_KEY.get(key)!;
  }
  if (HERO_ALIAS_MAP.has(lower)) {
    return HERO_ALIAS_MAP.get(lower)!;
  }
  if (HERO_ALIAS_MAP.has(key)) {
    return HERO_ALIAS_MAP.get(key)!;
  }
  return null;
}

/**
 * Restricts a minimap hero identification strictly to the 5 known enemy heroes.
 * Returns "enemy" whenever unsure or not in the roster.
 */
export function matchAgainstRoster(rawName: string, roster: string[], confidence: number, minConfidence = 0.72): string {
  if (!Array.isArray(roster) || roster.length === 0) return "enemy";
  if (!Number.isFinite(confidence) || confidence < minConfidence) return "enemy";

  const normalized = normalizeDotaHeroName(rawName);
  if (!normalized) return "enemy";

  const found = roster.find((h) => h.toLowerCase() === normalized.toLowerCase());
  return found || "enemy";
}
