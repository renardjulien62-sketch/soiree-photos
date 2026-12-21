import { MAX_PHOTOS } from "./config.js";

// Cherche une année (1900-2099) dans le nom de fichier : "2015_noel.jpg" → 2015
export function parseYear(name) {
  const m = name.match(/(?<!\d)(19|20)\d{2}(?!\d)/);
  return m ? Number(m[0]) : null;
}

export function loadFiles(fileList) {
  return [...fileList]
    .filter((f) => f.type.startsWith("image/"))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((file, key) => ({
      key,
      name: file.name,
      url: URL.createObjectURL(file), // blob: local, jamais envoyé nulle part
      year: parseYear(file.name),
    }));
}

export function validate(photos) {
  const errors = [];
  const warnings = [];
  if (photos.length < 2) errors.push("Il faut au moins 2 photos.");
  if (photos.length > MAX_PHOTOS) errors.push(`Maximum ${MAX_PHOTOS} photos (tu en as ${photos.length}).`);

  const missing = photos.filter((p) => !p.year);
  if (missing.length) errors.push(`${missing.length} photo(s) sans année : renseigne-la dans la case.`);

    const counts = new Map();
  for (const p of photos) {
    if (p.year) counts.set(p.year, (counts.get(p.year) || 0) + 1);
  }
  const multi = [...counts].filter(([, n]) => n > 1).sort((a, b) => a[0] - b[0]);
  if (multi.length) {
    warnings.push("Années avec plusieurs photos : " + multi.map(([y, n]) => `${y} (×${n})`).join(", "));
  }
  return { errors, warnings };
}

export function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}