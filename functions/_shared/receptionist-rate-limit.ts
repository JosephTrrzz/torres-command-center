import { sha256 } from "./receptionist";

// Client-selected tokens and origins must never reset the IP allowance.
export async function claimReceptionistAllowance(url: string, serviceKey: string, request: Request) {
  const address = request.headers.get("CF-Connecting-IP");
  if (!address) return false;
  const date = new Date();
  date.setUTCSeconds(0, 0);
  const windowStart = date.toISOString();
  const bucketHash = await sha256(`receptionist:v2|${windowStart}|${address}`);
  try {
    const response = await fetch(`${url}/rest/v1/rpc/claim_receptionist_rate_limit`, {
      method: "POST",
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_bucket_hash: bucketHash, p_window_start: windowStart, p_limit: 30 }),
      signal: AbortSignal.timeout(5000),
    });
    return response.ok && await response.json().catch(() => false) === true;
  } catch { return false; }
}
