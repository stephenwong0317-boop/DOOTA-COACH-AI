import type { CoachCalloutTone, LiveCalloutMessage } from "../components/LiveCoachCaption";
import type { LiveMatchState, VoiceLanguage } from "../types/dota";
import { computeRoshanTimers, computeRuneTimers, formatClock } from "./timers";

export function computeDeathRiskPct(state: LiveMatchState): number {
  const missingAlive = state.enemies.filter((e) => e.alive && e.missing);
  const missingLong = missingAlive.filter((e) => e.missingSec >= 10);
  const hpPct = state.maxHp > 0 ? state.hp / state.maxHp : 1;

  let risk = 5;
  risk += missingAlive.length * 8;
  risk += missingLong.length * 5;
  if (hpPct < 0.65) risk += 10;
  if (hpPct < 0.42) risk += 22;
  if (!state.buybackReady) risk += 14;
  if (state.aegisExpireTimeSec !== null && state.gameTimeSec < state.aegisExpireTimeSec) {
    risk -= 12;
  }

  return Math.max(5, Math.min(88, Math.round(risk)));
}

function buildLocalizedHeadline(
  key:
    | "deathRisk"
    | "noBuyback"
    | "roshSoon"
    | "aegisExpiring"
    | "powerRune"
    | "stackCue"
    | "winningPush"
    | "smokeThreat",
  lang: VoiceLanguage,
  data: {
    riskPct: number;
    missingNames: string;
    aegisSec: number;
    powerSec: number;
  }
): string {
  if (lang === "fil-PH") {
    switch (key) {
      case "deathRisk":
        return `${data.riskPct}% panganib mamatay. Nawawala sina ${data.missingNames}.`;
      case "noBuyback":
        return "Walang buyback. Huwag lumaban dito, mag-farm muna nang ligtas.";
      case "roshSoon":
        return "Magbubukas na ang Roshan window sa 30 segundo. Maghanda ng sentry.";
      case "aegisExpiring":
        return `Mauubos ang Aegis sa ${formatClock(data.aegisSec)}. Pumosisyon nang ligtas.`;
      case "powerRune":
        return `Power rune lalabas sa ${data.powerSec} segundo. Kontrolin ang ilog.`;
      case "stackCue":
        return "Oras nang mag-stack ng camp. Hila sa :53 mark.";
      case "winningPush":
        return "Lamang kayo sa laban. Tulak ng tower o secure ang Roshan.";
      case "smokeThreat":
        return "May smoke threat. Umatras sa malapit na vision at tower.";
    }
  }

  if (lang === "es-ES") {
    switch (key) {
      case "deathRisk":
        return `${data.riskPct}% riesgo de muerte. Faltan ${data.missingNames}.`;
      case "noBuyback":
        return "Sin recompra. No pelees aquí, retrocede.";
      case "roshSoon":
        return "Ventana de Roshan en 30 segundos.";
      case "aegisExpiring":
        return `Égida expira en ${formatClock(data.aegisSec)}.`;
      case "powerRune":
        return `Runa de poder en ${data.powerSec} segundos.`;
      case "stackCue":
        return "Acumula campamento neutral ahora (:53).";
      case "winningPush":
        return "Ventaja en pelea. Presiona objetivo.";
      case "smokeThreat":
        return "Posible humo enemigo. Vuelve a visión segura.";
    }
  }

  if (lang === "ru-RU") {
    switch (key) {
      case "deathRisk":
        return `${data.riskPct}% риск смерти. Нет на карте: ${data.missingNames}.`;
      case "noBuyback":
        return "Нет байбэка. Не принимай драку здесь.";
      case "roshSoon":
        return "Окно Рошана откроется через 30 секунд.";
      case "aegisExpiring":
        return `Аегис истекает через ${formatClock(data.aegisSec)}.`;
      case "powerRune":
        return `Руна усиления через ${data.powerSec} секунд.`;
      case "stackCue":
        return "Стакайте нейтральный лагерь сейчас (:53).";
      case "winningPush":
        return "Драка за вами. Давите башню.";
      case "smokeThreat":
        return "Опасность смока. Отойдите к вышке.";
    }
  }

  if (lang === "zh-CN") {
    switch (key) {
      case "deathRisk":
        return `${data.riskPct}% 阵亡风险。${data.missingNames} 消失。`;
      case "noBuyback":
        return "没有买活，不要在这里接团。";
      case "roshSoon":
        return "肉山将在30秒后进入刷新窗口。";
      case "aegisExpiring":
        return `不朽盾剩余 ${formatClock(data.aegisSec)}。`;
      case "powerRune":
        return `神符将在 ${data.powerSec} 秒后刷新。`;
      case "stackCue":
        return "现在拉野囤野（:53）。";
      case "winningPush":
        return "团战占优，推进外塔。";
      case "smokeThreat":
        return "对面可能开雾，退回安全视野。";
    }
  }

  // Default English — crisp Highground-style spoken subtitles
  switch (key) {
    case "deathRisk":
      return `${data.missingNames} are missing. Back off to safer vision.`;
    case "noBuyback":
      return "No buyback. Do not fight here — farm the safe wave.";
    case "roshSoon":
      return "Roshan window opens in 30 seconds. Set sentry vision now.";
    case "aegisExpiring":
      return `Aegis expiring in ${formatClock(data.aegisSec)}. Reset before pushing.`;
    case "powerRune":
      return `Power rune spawning in ${data.powerSec} seconds. Shove mid early.`;
    case "stackCue":
      return "Neutral stack window open. Pull camp at the :53 mark.";
    case "winningPush":
      return "Winning tempo. Take the tower or secure objective control.";
    case "smokeThreat":
      return "High smoke risk. Three enemies dark across river.";
  }
}

export function generateContextualCallout(
  state: LiveMatchState,
  lang: VoiceLanguage,
  rotationIndex: number
): LiveCalloutMessage {
  const riskPct = computeDeathRiskPct(state);
  const missingAlive = state.enemies.filter((e) => e.alive && e.missing);
  const missingNames =
    missingAlive.length > 0
      ? missingAlive
          .slice(0, 2)
          .map((e) => e.name)
          .join(" and ")
      : "Enemy Mid and Offlane";
  const roshan = computeRoshanTimers(
    state.gameTimeSec,
    state.roshanDeathTimeSec,
    state.aegisExpireTimeSec
  );
  const runes = computeRuneTimers(state.gameTimeSec);

  const candidates: Array<{
    key: Parameters<typeof buildLocalizedHeadline>[0];
    tone: CoachCalloutTone;
    includeRisk?: boolean;
  }> = [];

  if (missingAlive.length >= 3) {
    candidates.push({ key: "deathRisk", tone: "danger", includeRisk: true });
    candidates.push({ key: "smokeThreat", tone: "danger", includeRisk: true });
  }
  if (!state.buybackReady) {
    candidates.push({ key: "noBuyback", tone: "danger" });
  }
  if (roshan.aegisInSec !== null && roshan.aegisInSec <= 45 && roshan.aegisInSec > 0) {
    candidates.push({ key: "aegisExpiring", tone: "warning" });
  }
  if (roshan.status === "dead" && roshan.minRespawnInSec !== null && roshan.minRespawnInSec <= 45) {
    candidates.push({ key: "roshSoon", tone: "warning" });
  }
  if (runes.powerInSec <= 25 && runes.powerInSec > 0) {
    candidates.push({ key: "powerRune", tone: "warning" });
  }
  if (runes.isStackWindow) {
    candidates.push({ key: "stackCue", tone: "warning" });
  }
  if (candidates.length === 0) {
    candidates.push(
      { key: "deathRisk", tone: riskPct >= 30 ? "danger" : "warning", includeRisk: true },
      { key: "winningPush", tone: "positive" },
      { key: "noBuyback", tone: "danger" }
    );
  }

  const pick = candidates[rotationIndex % candidates.length];
  const headline = buildLocalizedHeadline(pick.key, lang, {
    riskPct,
    missingNames,
    aegisSec: roshan.aegisInSec ?? 0,
    powerSec: runes.powerInSec,
  });

  return {
    id: `call-${Date.now()}-${rotationIndex}`,
    headline,
    tone: pick.tone,
    riskPct: pick.includeRisk ? riskPct : undefined,
    createdAt: Date.now(),
    durationMs: 6500,
  };
}
