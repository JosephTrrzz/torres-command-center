# Activate Apple and Google sign-in

Existing Supabase project: mfdunybyzpfjqziygulk. Email/password remains available.

1. In Supabase Authentication → URL Configuration, set the production Site URL to https://admin.torrescotechnology.com and allow the exact callback https://admin.torrescotechnology.com/login/. Add localhost callbacks individually only when needed; avoid production wildcard domains.
2. Google: create a Web Application OAuth client in the controlled Google Cloud project. Configure its authorized redirect URI as https://mfdunybyzpfjqziygulk.supabase.co/auth/v1/callback. Store the Google client ID and secret only in Supabase Authentication → Providers → Google. Enable the provider. Complete the consent screen and production audience configuration.
3. Apple: use the organization's Apple Developer account, configure Sign in with Apple, a Services ID and the required key. Register the Supabase callback above as the return URL and mfdunybyzpfjqziygulk.supabase.co as its domain. Store the Services ID and generated client secret only in Supabase's Apple provider configuration. Enable it and track client-secret expiration/renewal (Apple web OAuth secrets expire within six months).
4. Use an existing invited account for each provider. Apple private relay addresses must be explicitly invited/linked through an authorized process; never auto-grant workspace access based on a name or unverified email. Do not broaden roles to make login pass.
5. Test successful login, cancellation, expired callback, sign-out, and a non-invited account. Verify client A cannot read or publish client B's website. Test email login and invitation activation again.

Public Supabase publishable/anon keys and Turnstile site keys are expected browser configuration. Never use a Supabase service-role key, Apple private key, Google client secret, or deployment credential in NEXT_PUBLIC variables or Git.

References:
- https://supabase.com/docs/guides/auth/social-sign-in/auth-google
- https://supabase.com/docs/guides/auth/social-sign-in/auth-apple
- https://supabase.com/docs/guides/auth/sessions/pkce-flow
