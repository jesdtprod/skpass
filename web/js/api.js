// Thin client for the public Edge Functions. Never throws: returns { status, data }.
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "./config.js";

const BASE = `${SUPABASE_URL}/functions/v1`;

async function call(name, init, timeoutMs = 0) {
  const controller = timeoutMs ? new AbortController() : null;
  const timeout = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const res = await fetch(`${BASE}/${name}`, {
      method: "POST",
      ...init,
      ...(controller ? { signal: controller.signal } : {}),
      headers: { apikey: SUPABASE_ANON_KEY, ...init?.headers },
    });
    let data = {};
    try {
      data = await res.json();
    } catch (error) {
      if (controller?.signal.aborted) throw error;
      // The server may return a non-JSON error body.
    }
    return { status: res.status, data };
  } catch {
    return { status: 0, data: { error: "network" } };
  } finally {
    if (timeout !== null) clearTimeout(timeout);
  }
}

export const registerVehicle = (formData) => call("register-vehicle", { body: formData });

export const myStatus = (vehicleId, claimSecret) =>
  call("my-status", {
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ vehicle_id: vehicleId, claim_secret: claimSecret }),
  }, 5000);

export const findMyQr = (plate, phone, turnstileToken) =>
  call("find-my-qr", {
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ plate, phone, turnstile_token: turnstileToken }),
  });
