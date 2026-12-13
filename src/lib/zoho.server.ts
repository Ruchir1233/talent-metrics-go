import process from "node:process";

// Read-only Bigin access (India data centre). Secrets stay on the server.
// Env vars are read inside functions (per request), never at module scope.

let cached: { token: string; exp: number } | null = null;

export class BiginError extends Error {
  status: number;
  constructor(message: string, status = 502) {
    super(message);
    this.status = status;
  }
}

export function mockMode() {
  return process.env.AGREEMENTS_MOCK === "1";
}

export async function zohoToken(): Promise<string> {
  if (cached && Date.now() < cached.exp) return cached.token;
  const { ZOHO_CLIENT_ID, ZOHO_CLIENT_SECRET, ZOHO_REFRESH_TOKEN } = process.env;
  if (!ZOHO_CLIENT_ID || !ZOHO_CLIENT_SECRET || !ZOHO_REFRESH_TOKEN) {
    throw new BiginError(
      "Bigin is not connected yet — ZOHO_CLIENT_ID, ZOHO_CLIENT_SECRET and ZOHO_REFRESH_TOKEN are not set on the server.",
      503,
    );
  }
  const r = await fetch("https://accounts.zoho.in/oauth/v2/token", {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "refresh_token",
      client_id: ZOHO_CLIENT_ID,
      client_secret: ZOHO_CLIENT_SECRET,
      refresh_token: ZOHO_REFRESH_TOKEN,
    }),
  });
  const j: any = await r.json().catch(() => ({}));
  if (!j.access_token) {
    // Never log the secrets; the error body from Zoho does not contain them.
    console.error("Zoho token error:", j?.error ?? r.status);
    throw new BiginError("Could not connect to Bigin — the Zoho refresh token may have been revoked.", 502);
  }
  cached = { token: j.access_token, exp: Date.now() + 55 * 60 * 1000 };
  return cached.token;
}

/** GET-only helper. There is deliberately no write helper in v1. */
export async function bigin(path: string): Promise<{ data: any[] }> {
  const r = await fetch("https://www.zohoapis.in/bigin/v2" + path, {
    headers: { Authorization: "Zoho-oauthtoken " + (await zohoToken()) },
    cache: "no-store",
  });
  if (r.status === 204) return { data: [] };
  if (!r.ok) {
    if (r.status === 401) cached = null; // force a fresh token next time
    throw new BiginError(`Bigin ${r.status}: ${(await r.text()).slice(0, 300)}`, 502);
  }
  return r.json();
}
