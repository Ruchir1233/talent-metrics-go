import { createFileRoute } from "@tanstack/react-router";
import { listDeals, DEFAULT_STAGE } from "@/lib/agreement.server";
import { json, errorResponse } from "@/lib/agreements-http.server";

export const Route = createFileRoute("/api/agreements/deals/")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          const url = new URL(request.url);
          const q = (url.searchParams.get("q") ?? "").trim();
          if (q && q.length < 2) return json({ error: "Search needs at least 2 characters" }, 400);
          const stage = (url.searchParams.get("stage") ?? DEFAULT_STAGE).trim() || DEFAULT_STAGE;
          return json({ deals: await listDeals(q, stage) });
        } catch (e) {
          return errorResponse(e);
        }
      },
    },
  },
});
