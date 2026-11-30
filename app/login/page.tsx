"use client";

import { useWaveMotion } from "../../components/wave-motion";
import { WaveBackground } from "../../components/wave-background";
import Link from "next/link";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { appRoleForOrganizationRole, canAccessPath, defaultRouteForRole, isSafeReturnTo } from "../../lib/access-control";
import { createAuthSession, createAuthSessionFromTokens, requestPasswordReset, storeAuthSession } from "../../lib/supabase-auth";
import { BrandedAppLoader, prepareSignatureEntryHandoff } from "../../components/loading-system";
import { TurnstileChallenge } from "../../components/turnstile";

import { availableLoginProviders, beginProviderLogin, finishProviderLogin, type LoginProvider } from "../../lib/supabase-oauth";

export default function LoginPage() {
  const { animationPaused } = useWaveMotion();
  const [notice, setNotice] = useState(false);
  const [message, setMessage] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [remember, setRemember] = useState(false);
  const [captchaToken, setCaptchaToken] = useState("");
  const [challengeKey, setChallengeKey] = useState(0);
  const [inviteSession, setInviteSession] = useState<{ access_token: string; refresh_token?: string; expires_at?: number; user: { id: string; email?: string } } | null>(null);
  const router = useRouter();
  const oauthHandled = useRef(false);
  const [providers, setProviders] = useState<{ apple: boolean; google: boolean } | null>(null);
  const [providerNotice, setProviderNotice] = useState("");

  useEffect(() => {
    void availableLoginProviders().then(setProviders).catch(() => {
      setProviders({ apple: false, google: false });
      setProviderNotice("Other sign-in options are unavailable. Please use email.");
    });
    const query = new URLSearchParams(window.location.search);
    const callbackHash = new URLSearchParams(window.location.hash.slice(1));
    if (oauthHandled.current || (!query.has("code") && !query.has("error") && !callbackHash.has("error"))) return;
    oauthHandled.current = true;
    const code = query.get("code");
    const failed = query.has("error") || callbackHash.has("error");
    window.history.replaceState({}, document.title, window.location.pathname);
    setBusy(true);
    void finishProviderLogin(code, failed).then(({ session, remember: persist, returnTo }) => {
      storeAuthSession(session, persist ? "local" : "session");
      const role = appRoleForOrganizationRole(session.organization?.role, session.profile.role);
      prepareSignatureEntryHandoff();
      router.replace(returnTo && canAccessPath(role, returnTo) ? returnTo : defaultRouteForRole(role));
    }).catch((error) => {
      setMessage(error instanceof Error ? error.message : "Unable to sign in. Please try again.");
      setBusy(false);
    });
  }, [router]);

  async function providerSignIn(provider: LoginProvider) {
    if (!providers?.[provider]) return;
    setBusy(true); setMessage("");
    try {
      window.location.assign(await beginProviderLogin(provider, remember, new URLSearchParams(window.location.search).get("returnTo")));
    } catch {
      setMessage("Unable to start sign-in. Allow browser storage and try again, or use email.");
      setBusy(false);
    }
  }
  const turnstileSiteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim() || "";

  useEffect(() => {
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const accessToken = hash.get("access_token");
    const linkType = hash.get("type");
    if (!accessToken || !["invite", "magiclink"].includes(linkType || "")) return;
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!supabaseUrl || !supabaseKey) { setMessage("Account activation is not configured."); return; }
    void fetch(`${supabaseUrl.replace(/\/$/, "")}/auth/v1/user`, { headers: { apikey: supabaseKey, Authorization: `Bearer ${accessToken}` } })
      .then(async (response) => {
        if (!response.ok) throw new Error("This activation link has expired. Ask Torres & Co. to send a new one.");
        const user = await response.json() as { id?: string; email?: string };
        if (!user.id) throw new Error("This activation link is incomplete. Ask Torres & Co. to send a new one.");
        setEmail(user.email || "");
        setInviteSession({ access_token: accessToken, refresh_token: hash.get("refresh_token") || undefined, expires_at: Number(hash.get("expires_at") || 0) || undefined, user: { id: user.id, email: user.email } });
        window.history.replaceState({}, document.title, `${window.location.pathname}${window.location.search}`);
      })
      .catch((error) => setMessage(error instanceof Error ? error.message : "Unable to open this activation link."));
  }, []);

  async function activateAccount(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!inviteSession) return;
    const form = new FormData(event.currentTarget);
    const nextPassword = String(form.get("new_password") || "");
    const confirmPassword = String(form.get("confirm_password") || "");
    if (nextPassword.length < 8) { setMessage("Choose a password with at least 8 characters."); return; }
    if (nextPassword !== confirmPassword) { setMessage("The passwords do not match."); return; }
    setBusy(true); setMessage("");
    try {
      const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
      const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
      if (!supabaseUrl || !supabaseKey) throw new Error("Account activation is not configured.");
      const response = await fetch(`${supabaseUrl.replace(/\/$/, "")}/auth/v1/user`, { method: "PUT", headers: { apikey: supabaseKey, Authorization: `Bearer ${inviteSession.access_token}`, "Content-Type": "application/json" }, body: JSON.stringify({ password: nextPassword }) });
      if (!response.ok) throw new Error("Unable to finish activation. Ask Torres & Co. to send a new link.");
      const acceptanceResponse = await fetch("/api/invitation-accept", { method: "POST", headers: { Authorization: `Bearer ${inviteSession.access_token}` } });
      const acceptanceBody = await acceptanceResponse.json().catch(() => ({})) as { error?: string };
      if (!acceptanceResponse.ok) throw new Error(acceptanceBody.error || "Your organization invitation could not be activated.");
      const session = await createAuthSessionFromTokens(inviteSession.access_token, inviteSession.refresh_token, inviteSession.expires_at, inviteSession.user);
      storeAuthSession(session, "session");
      await fetch("/api/customer-activate", { method: "POST", headers: { Authorization: `Bearer ${session.access_token}` } });
      prepareSignatureEntryHandoff();
      router.replace(defaultRouteForRole(appRoleForOrganizationRole(session.organization?.role, session.profile.role)));
    } catch (error) { setMessage(error instanceof Error ? error.message : "Unable to activate your portal."); setBusy(false); }
  }

  async function signIn(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      if (turnstileSiteKey && !captchaToken) throw new Error("Complete the security check before signing in.");
      const session = await createAuthSession(email, password, captchaToken || undefined);
      storeAuthSession(session, remember ? "local" : "session");
      const effectiveRole = appRoleForOrganizationRole(session.organization?.role, session.profile.role);
      const requestedPath = new URLSearchParams(window.location.search).get("returnTo");
      const destination = requestedPath && isSafeReturnTo(requestedPath) && canAccessPath(effectiveRole, requestedPath) ? requestedPath : defaultRouteForRole(effectiveRole);
      prepareSignatureEntryHandoff();
      router.replace(destination);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to sign in.");
      setCaptchaToken("");
      setChallengeKey((value) => value + 1);
      setBusy(false);
    }
  }

  if (busy) return <BrandedAppLoader animate label={inviteSession ? "Activating your private workspace" : "Verifying secure access"} />;

  return (
    <main className="login-page" data-wave-paused={animationPaused}>
      <WaveBackground paused={animationPaused} />

      <div className="login-private-office-layout">
      <section className="login-private-office-intro" aria-label="Torres Private Office">
        <div className="login-brand"><Image src="/brand/torres-co-wordmark.png" alt="Torres & Co. Technology" width={270} height={106} priority className="login-wordmark" /></div>
        <div><p className="private-office-kicker">Private Office</p><h2>Your business,<br />composed.</h2><p>One secure entrance to your projects, service record, conversations, account details, and connected performance.</p></div>
        <footer><span>Private client access</span><span>Protected workspace</span></footer>
      </section>
      <section className="login-card" aria-labelledby="login-title">
        <div className="login-intro">
          <p className="eyebrow">Private Office access</p>
          <h1 id="login-title">Welcome back.</h1>
          <p>Sign in with your work account. Your permissions automatically open the correct workspace.</p>
        </div>
        <div className="login-role-copy"><span className="role-kicker">Secure access</span><h2>One sign-in for every account type</h2><p>Owners, employees, and customers only see the areas assigned to them.</p></div>
        {inviteSession ? <form onSubmit={activateAccount}>
          <p className="eyebrow">Account activation</p><h2>Activate your workspace.</h2><p className="login-role-copy">Create your password to open the private workspace assigned to {email}.</p>
          <label htmlFor="new_password">Create password</label><input id="new_password" name="new_password" type="password" autoComplete="new-password" minLength={8} required />
          <label htmlFor="confirm_password">Confirm password</label><input id="confirm_password" name="confirm_password" type="password" autoComplete="new-password" minLength={8} required />
          <button className="button button-login" type="submit" disabled={busy}>{busy ? "Activating…" : "Activate account"}<span>→︎</span></button>
        </form> : <form onSubmit={signIn}>
          <div className="login-provider-options" aria-label="Sign-in options">
            {(["apple", "google"] as const).map((provider) => <button key={provider} className="login-provider-button" type="button" disabled={!providers?.[provider]} onClick={() => void providerSignIn(provider)}>
              <span className="login-provider-label">
                {provider === "google" && <svg className="login-provider-logo" width="20" height="20" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
                  <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5Z" />
                  <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6C44.4 38.03 46.98 31.87 46.98 24.55Z" />
                  <path fill="#FBBC05" d="M10.53 28.59A14.41 14.41 0 0 1 9.75 24c0-1.59.27-3.13.76-4.59l-7.98-6.19A23.87 23.87 0 0 0 0 24c0 3.87.93 7.52 2.56 10.78l7.97-6.19Z" />
                  <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.91-5.8l-7.73-6c-2.15 1.45-4.92 2.3-8.18 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48Z" />
                </svg>}
                Continue with {provider === "apple" ? "Apple" : "Google"}
              </span>
              {!providers?.[provider] && <small>{providers ? "Not configured yet" : "Checking availability…"}</small>}
            </button>)}
          </div>
          {providerNotice && <p className="login-notice" role="status">{providerNotice}</p>}
          <div className="login-email-divider"><span>or continue with email</span></div>
          <label htmlFor="email">Work email</label>
          <input id="email" type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
          <label htmlFor="password">Password</label>
          <input id="password" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required />
          {turnstileSiteKey && <TurnstileChallenge key={challengeKey} siteKey={turnstileSiteKey} onToken={setCaptchaToken} />}
          <div className="login-options"><label className="remember"><input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} /> <span>Keep me signed in on this device</span></label><button type="button" className="forgot" onClick={async () => { setMessage(""); try { if (turnstileSiteKey && !captchaToken) throw new Error("Complete the security check before requesting a reset."); await requestPasswordReset(email, captchaToken || undefined); setNotice(true); setCaptchaToken(""); setChallengeKey((value) => value + 1); } catch (error) { setMessage(error instanceof Error ? error.message : "Unable to request a password reset."); } }}>Forgot password?</button></div>
          <button className="button button-login" type="submit" disabled={busy || Boolean(turnstileSiteKey && !captchaToken)}>{busy ? "Signing in…" : "Sign in securely"}<span>→︎</span></button>
        </form>}
        {notice && <p className="login-notice" role="status">If that email exists, a password-reset link has been sent.</p>}
        {message && <p className="login-notice" role="alert">{message}</p>}
        <p className="login-help">Need an account? <Link href="https://torrescotechnology.com">Ask Torres &amp; Co. for an invitation.</Link></p>
      </section>
      </div>
      <p className="login-footer">Secure access for Torres &amp; Co. Technology</p>
    </main>
  );
}
