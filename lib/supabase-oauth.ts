import { isSafeReturnTo } from "./access-control";
import { createAuthSessionFromTokens } from "./supabase-auth";

export type LoginProvider = "apple" | "google";
const TRANSACTION_KEY = "torres-oauth-pkce";
const MAX_AGE = 10 * 60 * 1000;
const RETRY = "This sign-in could not be verified. Please start again from the login page.";

function config() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error("Sign-in is not configured. Please contact Torres & Co.");
  return { url: url.replace(/\/$/, ""), key };
}

export async function availableLoginProviders(): Promise<Record<LoginProvider, boolean>> {
  const { url, key } = config();
  const response = await fetch(`${url}/auth/v1/settings`, { headers: { apikey: key }, cache: "no-store", signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error("Unable to check sign-in options. You can still use email.");
  const settings = await response.json();
  return { apple: settings.external?.apple === true, google: settings.external?.google === true };
}

function base64url(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...Array.from(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function beginProviderLogin(provider: LoginProvider, remember: boolean, returnTo: string | null) {
  if (provider !== "apple" && provider !== "google") throw new Error(RETRY);
  const { url } = config();
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = base64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
  // Supabase handles OAuth state. PKCE binds the returned code to this browser tab.
  sessionStorage.setItem(TRANSACTION_KEY, JSON.stringify({ verifier, createdAt: Date.now(), remember, returnTo: returnTo && isSafeReturnTo(returnTo) ? returnTo : null }));
  const authorize = new URL(`${url}/auth/v1/authorize`);
  authorize.searchParams.set("provider", provider);
  authorize.searchParams.set("redirect_to", `${window.location.origin}/login/`);
  authorize.searchParams.set("code_challenge", challenge);
  authorize.searchParams.set("code_challenge_method", "s256");
  return authorize.toString();
}

export async function finishProviderLogin(code: string | null, failed: boolean) {
  const stored = sessionStorage.getItem(TRANSACTION_KEY);
  sessionStorage.removeItem(TRANSACTION_KEY);
  if (failed || !code || code.length > 4096 || !stored) throw new Error(RETRY);
  let transaction;
  try { transaction = JSON.parse(stored); } catch { throw new Error(RETRY); }
  if (!transaction || typeof transaction.verifier !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(transaction.verifier) || typeof transaction.createdAt !== "number" || Date.now() - transaction.createdAt > MAX_AGE || Date.now() < transaction.createdAt) throw new Error(RETRY);
  const { url, key } = config();
  const response = await fetch(`${url}/auth/v1/token?grant_type=pkce`, {
    method: "POST", headers: { apikey: key, "Content-Type": "application/json" },
    body: JSON.stringify({ auth_code: code, code_verifier: transaction.verifier }),
    cache: "no-store", signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error(RETRY);
  const auth = await response.json();
  if (typeof auth.access_token !== "string" || typeof auth.refresh_token !== "string" || typeof auth.user?.id !== "string" || !Number.isFinite(auth.expires_in) || auth.expires_in <= 0) throw new Error(RETRY);
  try {
    // Only existing active workspace profiles confer access, never provider metadata.
    const session = await createAuthSessionFromTokens(auth.access_token, auth.refresh_token, Math.floor(Date.now() / 1000) + auth.expires_in, auth.user);
    if (session.profile.role === "customer" && !session.profile.client_id && !session.organization) throw new Error(RETRY);
    return { session, remember: transaction.remember === true, returnTo: typeof transaction.returnTo === "string" && isSafeReturnTo(transaction.returnTo) ? transaction.returnTo : null };
  } catch {
    await fetch(`${url}/auth/v1/logout?scope=local`, { method: "POST", headers: { apikey: key, Authorization: `Bearer ${auth.access_token}` }, signal: AbortSignal.timeout(5000) }).catch(() => undefined);
    throw new Error("This account has no active workspace access. Use your invited email or ask Torres & Co. for help.");
  }
}
