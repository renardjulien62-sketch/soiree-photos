export const MAX_PHOTOS = 40;

export const SCORING = {
  base: 100,        // points pour un écart de 0 (hors bonus)
  decay: 0.55,      // facteur de décroissance par année d'écart
  exactBonus: 50,   // bonus année exacte
  multMin: 0.5,     // coefficient quand il reste 1 seul choix
  multMax: 2.0      // coefficient quand tous les choix sont disponibles
};

export const firebaseConfig = {
  apiKey: "AIzaSyBdTT47QLB18aQCC8rMXRHeZ-ZMi9cV3xs",
  authDomain: "photos-381bf.firebaseapp.com",
  databaseURL: "https://photos-381bf-default-rtdb.europe-west1.firebasedatabase.app",
  projectId: "photos-381bf",
  appId: "1:518390505586:web:e1ec50c7c3d853ed88e2eb"
};