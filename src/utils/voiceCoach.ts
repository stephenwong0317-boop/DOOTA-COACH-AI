import type { CoachSettings, Talkativeness, VoiceLanguage } from "../types/dota";

const spokenCooldowns = new Map<string, number>();

const TALKATIVENESS_MIN_GAP_MS: Record<Talkativeness, number> = {
  quiet: 45000,
  balanced: 18000,
  active: 7000,
};

let lastGlobalSpokenAt = 0;

export const VOICE_PHRASES: Record<
  VoiceLanguage,
  {
    test: string;
    threeMissing: string;
    roshanSoon: string;
    roshanSlain: string;
    aegisSoon: string;
    buybackReady: string;
    runeSoon: string;
    stackNow: string;
    smokeCare: string;
    takeFight: string;
    farmArea: string;
    glyphUsed: string;
  }
> = {
  "en-US": {
    test: "Personal Dota Coach ready. Three missing, play safe.",
    threeMissing: "Three missing, care.",
    roshanSoon: "Roshan is up in 30.",
    roshanSlain: "Roshan down. Aegis active for five minutes.",
    aegisSoon: "Aegis expiring in 30 seconds.",
    buybackReady: "Buyback ready.",
    runeSoon: "Power rune spawning in 15 seconds.",
    stackNow: "Stack camps now.",
    smokeCare: "Back off, they have smoke.",
    takeFight: "Take the fight now.",
    farmArea: "Farm triangle safely.",
    glyphUsed: "Enemy glyph used. Five minute window.",
  },
  "es-ES": {
    test: "Entrenador listo. Tres desaparecidos, juega seguro.",
    threeMissing: "Tres fuera del mapa, cuidado.",
    roshanSoon: "Roshan aparece en 30 segundos.",
    roshanSlain: "Roshan cayó. Égida activa cinco minutos.",
    aegisSoon: "La Égida expira en 30 segundos.",
    buybackReady: "Recompra lista.",
    runeSoon: "Runa de poder en 15 segundos.",
    stackNow: "Acumula campamentos ahora.",
    smokeCare: "Retrocede, tienen humo.",
    takeFight: "Toma la pelea ahora.",
    farmArea: "Farmea el triángulo seguro.",
    glyphUsed: "Glifo enemigo usado.",
  },
  "ru-RU": {
    test: "Тренер готов. Троих нет на карте, осторожно.",
    threeMissing: "Трое пропали, осторожно.",
    roshanSoon: "Рошан через 30 секунд.",
    roshanSlain: "Рошан убит. Аегис на пять минут.",
    aegisSoon: "Аегис истекает через 30 секунд.",
    buybackReady: "Байбэк готов.",
    runeSoon: "Руна усиления через 15 секунд.",
    stackNow: "Стакайте лагерь сейчас.",
    smokeCare: "Отойди, возможен смок.",
    takeFight: "Принимайте драку.",
    farmArea: "Фарми треугольник безопасно.",
    glyphUsed: "Вражеский глиф на перезарядке.",
  },
  "zh-CN": {
    test: "教练已就绪。对面三人消失，注意安全。",
    threeMissing: "对面三人消失，小心。",
    roshanSoon: "肉山将在30秒后刷新。",
    roshanSlain: "肉山已击杀，不朽盾持续五分钟。",
    aegisSoon: "不朽盾还有30秒过期。",
    buybackReady: "买活已就绪。",
    runeSoon: "神符将在15秒后刷新。",
    stackNow: "现在拉野囤野。",
    smokeCare: "后撤，对面可能开雾。",
    takeFight: "现在可以接团。",
    farmArea: "安全刷三角野区。",
    glyphUsed: "敌方防御符文已使用。",
  },
  "fil-PH": {
    test: "Handa na ang coach. Tatlo ang nawawala, ingat.",
    threeMissing: "Tatlo ang nawawala, ingat.",
    roshanSoon: "Roshan lalabas sa 30 segundo.",
    roshanSlain: "Bagsak si Roshan. Limang minuto ang Aegis.",
    aegisSoon: "Mauubos ang Aegis sa 30 segundo.",
    buybackReady: "Handa na ang buyback.",
    runeSoon: "Power rune sa 15 segundo.",
    stackNow: "Mag-stack ng camp ngayon.",
    smokeCare: "Atras, may smoke sila.",
    takeFight: "Labanan na.",
    farmArea: "Mag-farm muna sa triangle.",
    glyphUsed: "Ginamit ang enemy glyph.",
  },
};

export function listAvailableVoices(): SpeechSynthesisVoice[] {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return [];
  return window.speechSynthesis.getVoices();
}

export function speakCoachLine(
  text: string,
  settings: CoachSettings,
  options?: { key?: string; force?: boolean; cooldownMs?: number }
): boolean {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return false;
  if (!options?.force && !settings.voiceEnabled) return false;

  const now = Date.now();
  if (!options?.force) {
    const minGap = TALKATIVENESS_MIN_GAP_MS[settings.talkativeness];
    if (now - lastGlobalSpokenAt < minGap) return false;
    if (options?.key) {
      const last = spokenCooldowns.get(options.key) || 0;
      const cd = options.cooldownMs ?? 60000;
      if (now - last < cd) return false;
      spokenCooldowns.set(options.key, now);
    }
  }

  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = settings.voiceLanguage;
    utterance.volume = Math.max(0, Math.min(1, settings.voiceVolume));
    utterance.rate = 1.05;

    if (settings.voiceName) {
      const found = window.speechSynthesis.getVoices().find((v) => v.name === settings.voiceName);
      if (found) utterance.voice = found;
    }

    window.speechSynthesis.speak(utterance);
    lastGlobalSpokenAt = now;
    return true;
  } catch {
    return false;
  }
}
