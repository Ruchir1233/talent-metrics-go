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


// ---------------------------------------------------------------------------------------------
// v2 WRITE access — deliberately separate from the read token above.
// Uses its own refresh token (ZOHO_WRITE_REFRESH_TOKEN, scopes for attachments + notes) so the
// read-only paths can never write. Only attachFile / addNote below call Bigin with POST.
// ---------------------------------------------------------------------------------------------
let cachedWrite: { token: string; exp: number } | null = null;

export function canWrite() {
  return mockMode() || !!(process.env.ZOHO_CLIENT_ID && process.env.ZOHO_CLIENT_SECRET && process.env.ZOHO_WRITE_REFRESH_TOKEN);
}

async function writeToken(): Promise<string> {
  if (cachedWrite && Date.now() < cachedWrite.exp) return cachedWrite.token;
  const { ZOHO_CLIENT_ID, ZOHO_CLIENT_SECRET, ZOHO_WRITE_REFRESH_TOKEN } = process.env;
  if (!ZOHO_CLIENT_ID || !ZOHO_CLIENT_SECRET || !ZOHO_WRITE_REFRESH_TOKEN) {
    throw new BiginError("Write access to Bigin is not connected yet (ZOHO_WRITE_REFRESH_TOKEN is not set).", 503);
  }
  const r = await fetch("https://accounts.zoho.in/oauth/v2/token", {
    method: "POST",
    body: new URLSearchParams({ grant_type: "refresh_token", client_id: ZOHO_CLIENT_ID, client_secret: ZOHO_CLIENT_SECRET, refresh_token: ZOHO_WRITE_REFRESH_TOKEN }),
  });
  const j: any = await r.json().catch(() => ({}));
  if (!j.access_token) {
    console.error("Zoho write token error:", j?.error ?? r.status);
    throw new BiginError("Could not get write access to Bigin — the write refresh token may be missing, revoked or have the wrong scopes.", 502);
  }
  cachedWrite = { token: j.access_token, exp: Date.now() + 55 * 60 * 1000 };
  return cachedWrite.token;
}

async function biginPost(path: string, init: { body: BodyInit; headers?: Record<string, string> }) {
  const r = await fetch("https://www.zohoapis.in/bigin/v2" + path, {
    method: "POST",
    headers: { Authorization: "Zoho-oauthtoken " + (await writeToken()), ...(init.headers ?? {}) },
    body: init.body,
    cache: "no-store",
  });
  const text = await r.text();
  let j: any = null;
  try { j = JSON.parse(text); } catch { /* not json */ }
  const first = j?.data?.[0];
  if (!r.ok || (first && first.status && first.status !== "success")) {
    if (r.status === 401) cachedWrite = null;
    throw new BiginError(`Bigin ${r.status}: ${(first?.message ?? text).toString().slice(0, 300)}`, 502);
  }
  return j;
}

/** POST /Pipelines/{id}/Attachments — attaches the generated .docx to the deal. */
export async function biginAttach(dealId: string, bytes: Uint8Array, filename: string) {
  if (mockMode()) { console.log("[mock] would attach", filename, "to", dealId); return; }
  const form = new FormData();
  form.append("file", new Blob([bytes as BlobPart], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }), filename);
  await biginPost(`/Pipelines/${encodeURIComponent(dealId)}/Attachments`, { body: form });
}

/** POST /Notes — adds a note on the deal. */
export async function biginAddNote(dealId: string, title: string, content: string) {
  if (mockMode()) { console.log("[mock] would add note to", dealId, ":", content); return; }
  await biginPost(`/Notes`, {
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ data: [{ Note_Title: title, Note_Content: content, Parent_Id: dealId, se_module: "Pipelines" }] }),
  });
}
