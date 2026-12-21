import { ref, get, set, update, onValue, onDisconnect, serverTimestamp }
  from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";
import { db } from "./firebase-init.js";

const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ"; // sans I ni O (confusion avec 1 et 0)

function randomCode() {
  let c = "";
  for (let i = 0; i < 4; i++) c += LETTERS[Math.floor(Math.random() * LETTERS.length)];
  return c;
}

// Crée la partie. `order` = IDs opaques dans l'ordre de jeu. Aucune photo-année associée ici.
export async function createGame(hostUid, config, order) {
  for (let i = 0; i < 10; i++) {
    const code = randomCode();
    const snap = await get(ref(db, `games/${code}/meta`));
    if (snap.exists()) continue;
    await set(ref(db, `games/${code}`), {
      meta: { hostUid, createdAt: Date.now(), config },
      state: { phase: "lobby", roundIndex: -1 },
      order,
    });
    return code;
  }
  throw new Error("Impossible de générer un code libre, réessaie.");
}

export function watchPlayers(code, callback) {
  return onValue(ref(db, `games/${code}/players`), (snap) => callback(snap.val() || {}));
}
export async function getGameMeta(code) {
  const snap = await get(ref(db, `games/${code}/meta`));
  return snap.exists() ? snap.val() : null;
}

export async function getPhase(code) {
  const snap = await get(ref(db, `games/${code}/state/phase`));
  return snap.val();
}

export async function getPlayer(code, uid) {
  const snap = await get(ref(db, `games/${code}/players/${uid}`));
  return snap.exists() ? snap.val() : null;
}

// Crée le joueur avec son stock personnel d'années (sans écraser s'il existe déjà)
export async function joinGame(code, uid, name, years) {
  const pRef = ref(db, `games/${code}/players/${uid}`);
  const snap = await get(pRef);
  if (snap.exists()) return;
  await set(pRef, {
    name,
    joinedAt: Date.now(),
    connected: true,
    lastSeen: Date.now(),
    remaining: years,
  });
}

// Présence : passe connected à false automatiquement si le téléphone perd la connexion
export function watchPresence(code, uid) {
  const pRef = ref(db, `games/${code}/players/${uid}`);
  return onValue(ref(db, ".info/connected"), (snap) => {
    if (snap.val() !== true) return;
    onDisconnect(pRef)
      .update({ connected: false, lastSeen: serverTimestamp() })
      .then(() => update(pRef, { connected: true, lastSeen: serverTimestamp() }));
  });
}

export function watchState(code, callback) {
  return onValue(ref(db, `games/${code}/state`), (snap) => callback(snap.val() || {}));
}

export function watchPlayer(code, uid, callback) {
  return onValue(ref(db, `games/${code}/players/${uid}`), (snap) => callback(snap.val()));
}
// Décalage entre l'horloge de l'appareil et celle du serveur (chrono identique partout)
let offset = 0;
onValue(ref(db, ".info/serverTimeOffset"), (s) => { offset = s.val() || 0; });
export const serverNow = () => Date.now() + offset;

export function startRound(code, roundIndex, deadline) {
  return update(ref(db, `games/${code}/state`), {
    phase: "playing", roundIndex, roundDeadline: deadline, // null = pas de chrono
  });
}

export function endRounds(code) {
  return update(ref(db, `games/${code}/state`), {
    phase: "reveal", revealIndex: 0, roundDeadline: null,
  });
}

// Renvoie la fonction pour arrêter l'écoute
export function watchProgress(code, roundIndex, callback) {
  return onValue(ref(db, `games/${code}/progress/${roundIndex}`), (s) => callback(s.val() || {}));
}

// Vote atomique : vote + année retirée du stock + "a voté", en une seule écriture
export function submitVote(code, uid, roundIndex, year, remaining) {
  const next = [...remaining];
  const idx = next.indexOf(year);
  if (idx !== -1) next.splice(idx, 1); // retire UNE seule occurrence
  console.log("submitVote v2 : avant", remaining, "après", next);

  return update(ref(db, `games/${code}`), {
    [`players/${uid}/votes/${roundIndex}`]: { year, r: remaining.length, at: serverTimestamp() },
    [`players/${uid}/remaining`]: next,
    [`progress/${roundIndex}/${uid}`]: true,
  });
}
export async function getPlayers(code) {
  const snap = await get(ref(db, `games/${code}/players`));
  return snap.val() || {};
}

// Écrit la vraie année + les scores de cette photo, et avance l'index de révélation
export function showReveal(code, i, data) {
  return update(ref(db, `games/${code}`), {
    [`reveal/${i}`]: data,
    "state/phase": "reveal",
    "state/revealIndex": i,
    "state/roundDeadline": null,
  });
}

export function endGame(code, totals) {
  return update(ref(db, `games/${code}`), { totals, "state/phase": "podium" });
}

export function watchReveal(code, i, callback) {
  return onValue(ref(db, `games/${code}/reveal/${i}`), (s) => callback(s.val()));
}

export function watchTotals(code, callback) {
  return onValue(ref(db, `games/${code}/totals`), (s) => callback(s.val()));
}
export async function getState(code) {
  const snap = await get(ref(db, `games/${code}/state`));
  return snap.val();
}
// Le podium commence : les téléphones passent en mode suspense (pas encore de totaux)
export function startPodium(code) {
  return update(ref(db, `games/${code}`), { "state/phase": "podium", "state/podiumDone": false });
}

// Dernier joueur révélé : on publie les totaux, les téléphones affichent leur rang
export function finishPodium(code, totals) {
  return update(ref(db, `games/${code}`), { totals, "state/podiumDone": true });
}