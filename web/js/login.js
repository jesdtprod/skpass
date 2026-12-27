import { endSession, HOME, myProfile, sb } from "./auth.js";
import { leftSessions } from "./left-sessions.js";

const form = document.getElementById("login-form");
const alertBox = document.getElementById("alert");
const btn = document.getElementById("submit");
const sessionSkeleton = document.getElementById("session-skeleton");
const authCard = document.getElementById("auth-card");
const toggleBtn = document.getElementById("toggle-password");

toggleBtn?.addEventListener("click", () => {
  if (form?.password) {
    form.password.type = form.password.type === "password" ? "text" : "password";
  }
});

function show(msg, kind = "error") {
  alertBox.textContent = msg;
  alertBox.className = `alert ${kind}`;
  alertBox.hidden = !msg;
}

const reason = new URLSearchParams(location.search).get("r");
if (reason === "noaccess") show("This account does not have access to staff pages.");

// Already signed in with a valid staff profile? Go straight in.
sb.auth.getSession().then(async ({ data: { session } }) => {
  if (!session) {
    document.documentElement.classList.remove("has-auth-session");
    if (sessionSkeleton) sessionSkeleton.hidden = true;
    if (authCard) authCard.hidden = false;
    return;
  }
  if (sessionSkeleton) sessionSkeleton.hidden = false;
  if (authCard) authCard.hidden = true;
  const p = await myProfile(session.user.id);
  if (p?.active && HOME[p.role]) {
    location.replace(HOME[p.role]);
    return;
  }
  document.documentElement.classList.remove("has-auth-session");
  if (sessionSkeleton) sessionSkeleton.hidden = true;
  if (authCard) authCard.hidden = false;
}).catch(() => {
  document.documentElement.classList.remove("has-auth-session");
  if (sessionSkeleton) sessionSkeleton.hidden = true;
  if (authCard) authCard.hidden = false;
});

// "Forgot key?": email a password-reset link that lands on the /reset/ page.
document.getElementById("forgot")?.addEventListener("click", async (e) => {
  e.preventDefault();
  const email = form.email.value.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    return show("Enter your email above first, then choose “Forgot key?” again.");
  }
  const redirectTo = new URL("../reset/", location.href).href;
  const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo });
  // Same answer whether or not the account exists, so this cannot be used to probe for accounts.
  show(
    error && /fetch|network/i.test(error.message)
      ? "No connection. Check your internet and try again."
      : error && /rate|seconds|too many/i.test(error.message)
      ? "Please wait a minute before asking for another link."
      : "If that email belongs to a staff account, a reset link is on its way. Check your inbox.",
    error && /fetch|network|rate|seconds|too many/i.test(error.message) ? "error" : "info",
  );
});

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  show("");
  btn.disabled = true;
  btn.textContent = "Signing in…";
  try {
    const { data, error } = await sb.auth.signInWithPassword({
      email: form.email.value.trim(),
      password: form.password.value,
    });
    if (error) {
      // Same message for unknown user and wrong password.
      show(
        error.status === 0 || /fetch|network/i.test(error.message)
          ? "No connection. Check your internet and try again."
          : "Wrong email or password.",
      );
      return;
    }
    const p = await myProfile(data.user.id);
    if (!p || !p.active || !HOME[p.role]) {
      await endSession();
      show("This account does not have access to staff pages.");
      return;
    }
    location.replace(HOME[p.role]);
  } finally {
    btn.disabled = false;
    btn.textContent = "Sign in";
  }
});

// A guard who signed out with no connection may have left unsent scans, and the server still has to
// be told that the session ended. Loaded only then, so that signing in stays fast.
async function finishLeftSessions() {
  if (!navigator.onLine || document.hidden || !leftSessions(globalThis.localStorage).length) return;
  try {
    const { sendLeftScans } = await import("./left-sync.js");
    await sendLeftScans();
  } catch { /* phone storage or the download failed: again in a moment */ }
}
finishLeftSessions();
addEventListener("online", finishLeftSessions);
setInterval(finishLeftSessions, 20_000);
