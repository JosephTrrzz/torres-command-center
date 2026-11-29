import { afterEach, expect, it, vi } from "vitest";
import { claimReceptionistAllowance } from "../functions/_shared/receptionist-rate-limit";
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
it("rotating token or origin cannot reset the address allowance", async () => {
 vi.useFakeTimers();vi.setSystemTime(new Date("2026-11-29T12:00:01Z"));
 const fetcher = vi.fn().mockImplementation(async () => new Response("true"));vi.stubGlobal("fetch", fetcher);
 for(const [origin,token] of [["https://torrescotechnology.com","one"],["https://www.torrescotechnology.com","two"]]) {
  const request=new Request("https://admin.torrescotechnology.com/api/receptionist",{method:"POST",headers:{"CF-Connecting-IP":"192.0.2.1",Origin:origin},body:JSON.stringify({action:"start",token})});
  expect(await claimReceptionistAllowance("https://test.supabase.co","test-only",request)).toBe(true);
 }
 const first=JSON.parse(fetcher.mock.calls[0][1].body);const second=JSON.parse(fetcher.mock.calls[1][1].body);
 expect(first).toEqual(second);expect(first.p_limit).toBe(30);expect(first.p_bucket_hash).not.toContain("192.0.2.1");
});
it("fails closed on absent address, storage failure or exhausted allowance",async()=>{
 const request=new Request("https://example.com",{headers:{"CF-Connecting-IP":"192.0.2.1"}});
 const fetcher=vi.fn();vi.stubGlobal("fetch",fetcher);
 expect(await claimReceptionistAllowance("https://test.supabase.co","test-only",new Request("https://example.com"))).toBe(false);expect(fetcher).not.toHaveBeenCalled();
 fetcher.mockResolvedValue(new Response("false"));expect(await claimReceptionistAllowance("https://test.supabase.co","test-only",request)).toBe(false);
 fetcher.mockRejectedValue(new Error("offline"));expect(await claimReceptionistAllowance("https://test.supabase.co","test-only",request)).toBe(false);
});
