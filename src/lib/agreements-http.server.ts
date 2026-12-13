import { BiginError } from "./zoho.server";

export function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
}

export function errorResponse(e: unknown) {
  if (e instanceof BiginError) return json({ error: e.message }, e.status);
  console.error("agreements error:", e);
  return json({ error: "Something went wrong generating the agreement." }, 500);
}
