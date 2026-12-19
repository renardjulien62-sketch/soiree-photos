const KEY = "soiree-photos-session";

export function saveSession(data) {
  try { localStorage.setItem(KEY, JSON.stringify(data)); } catch {}
}

export function loadSession() {
  try { return JSON.parse(localStorage.getItem(KEY)) || null; } catch { return null; }
}

export function clearSession() {
  try { localStorage.removeItem(KEY); } catch {}
}
const HOST_KEY = "soiree-photos-host";

export function saveHost(data) {
  try { localStorage.setItem(HOST_KEY, JSON.stringify(data)); } catch {}
}

export function loadHost() {
  try { return JSON.parse(localStorage.getItem(HOST_KEY)) || null; } catch { return null; }
}

export function clearHost() {
  try { localStorage.removeItem(HOST_KEY); } catch {}
}