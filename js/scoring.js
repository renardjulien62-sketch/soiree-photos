import { SCORING } from "./config.js";

// r = nombre de choix restants AVANT le vote, P = taille totale du stock
export function multiplier(r, P, cfg = SCORING) {
  if (P <= 1) return cfg.multMax;
  return cfg.multMin + (cfg.multMax - cfg.multMin) * (r - 1) / (P - 1);
}

export function points(votedYear, trueYear, r, P, cfg = SCORING) {
  const d = Math.abs(votedYear - trueYear);
  const base = cfg.base * Math.pow(cfg.decay, d) + (d === 0 ? cfg.exactBonus : 0);
  return Math.round(base * multiplier(r, P, cfg));
}