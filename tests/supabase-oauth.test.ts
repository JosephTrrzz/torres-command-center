import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { availableLoginProviders, beginProviderLogin, finishProviderLogin } from "../lib/supabase-oauth";
import { createAuthSessionFromTokens } from "../lib/supabase-auth";
import { isSafeReturnTo } from "../lib/access-control";
vi.mock("../lib/supabase-auth", () => ({ createAuthSessionFromTokens: vi.fn() }));
let values: Map<string, string>;
beforeEach(() => {
  values = new Map();
  vi.stubGlobal("sessionStorage", { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value), removeItem: (key: string) => values.delete(key) });
  vi.stubGlobal("window", { location: { origin: "https://admin.example.com" } });
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://test.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "public-test");
  vi.mocked(createAuthSessionFromTokens).mockReset();
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
it("uses S256 PKCE with a fixed same-origin callback, never the returnTo URL", async () => {
  const url = new URL(await beginProviderLogin("google", false, "https://evil.example"));
  expect(url.searchParams.get("redirect_to")).toBe("https://admin.example.com/login/");
  expect(url.searchParams.get("code_challenge_method")).toBe("s256");
  expect(url.searchParams.get("code_challenge")).toHaveLength(43);
  expect(url.toString()).not.toContain(JSON.parse(values.get("torres-oauth-pkce")!).verifier);
  expect(JSON.parse(values.get("torres-oauth-pkce")!).returnTo).toBeNull();
});
it.each(["/\\evil.example", "//evil.example", "/%5cevil.example", "/%2fevil.example", "/\nevil.example", "/%00test", "/%invalid"])("rejects unsafe return path %s", (path) => expect(isSafeReturnTo(path)).toBe(false));
it("keeps safe local return paths", () => expect(isSafeReturnTo("/website/?client=abc")).toBe(true));
it("only enables explicitly configured providers", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ external: { apple: false, google: true } })));
  expect(await availableLoginProviders()).toEqual({ apple: false, google: true });
});
it.each(["missing", "expired", "future", "cancelled", "malformed"])("rejects %s callbacks without exchanging credentials", async (kind) => {
  await beginProviderLogin("apple", false, "/today/");
  const transaction = JSON.parse(values.get("torres-oauth-pkce")!);
  if (kind === "missing") values.clear();
  if (kind === "expired" || kind === "future") values.set("torres-oauth-pkce", JSON.stringify({ ...transaction, createdAt: Date.now() + (kind === "future" ? 60000 : -660000) }));
  if (kind === "malformed") values.set("torres-oauth-pkce", "{}");
  const fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock);
  await expect(finishProviderLogin("code", kind === "cancelled")).rejects.toThrow("verified");
  expect(fetchMock).not.toHaveBeenCalled();
  expect(values.size).toBe(0);
});
it("exchanges once and requires an authorized existing profile", async () => {
  await beginProviderLogin("google", true, "/today/");
  const fetchMock = vi.fn().mockResolvedValue(Response.json({ access_token: "access", refresh_token: "refresh", expires_in: 3600, user: { id: "assigned-user" } }));
  vi.stubGlobal("fetch", fetchMock);
  const session = { profile: { role: "customer", client_id: "my-client" } };
  vi.mocked(createAuthSessionFromTokens).mockResolvedValue(session as never);
  expect(await finishProviderLogin("code", false)).toEqual({ session, remember: true, returnTo: "/today/" });
  await expect(finishProviderLogin("code", false)).rejects.toThrow("verified");
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toHaveProperty("auth_code", "code");
});
it("revokes a provider session with no assigned workspace", async () => {
  await beginProviderLogin("apple", false, null);
  const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(Response.json({ access_token: "access", refresh_token: "refresh", expires_in: 3600, user: { id: "unassigned" } })));
  vi.stubGlobal("fetch", fetchMock);
  vi.mocked(createAuthSessionFromTokens).mockResolvedValue({ profile: { role: "customer", client_id: null } } as never);
  await expect(finishProviderLogin("code", false)).rejects.toThrow("no active workspace");
  expect(fetchMock.mock.calls[1][0]).toContain("logout?scope=local");
});
