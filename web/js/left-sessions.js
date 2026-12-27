// Sessions of guards who signed out before everything was finished with the server.
//
// Signing out must always end the session on this phone, but the server client keeps it when there
// is no connection. So the session is moved away from where the app looks for one. left-sync.js
// uses it to send that guard's scans and then ends it on the server too.

export const AUTH_KEY = "skpass.auth";
const LEFT = "skpass.left.";

/** End the session on this phone. What is needed to finish with the server is put aside. */
export function leaveSession(storage, now = Date.now()) {
  try {
    const value = storage.getItem(AUTH_KEY);
    for (const end of ["", "-user", "-code-verifier"]) storage.removeItem(AUTH_KEY + end);
    if (!JSON.parse(value ?? "null")?.user?.id) return;
    let at = now;
    while (storage.getItem(LEFT + at) !== null) at += 1;
    storage.setItem(LEFT + at, value);
  } catch { /* damaged, full or no storage: the session is gone from the app either way */ }
}

/** `{ key, userId }` of each session put aside, the oldest first. */
export function leftSessions(storage) {
  const found = [];
  try {
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (!key.startsWith(LEFT) || !/^\d+$/.test(key.slice(LEFT.length))) continue;
      const userId = JSON.parse(storage.getItem(key))?.user?.id;
      if (userId) found.push({ key, userId });
    }
  } catch { /* no storage */ }
  const at = ({ key }) => Number(key.slice(LEFT.length));
  return found.sort((a, b) => at(a) - at(b));
}
