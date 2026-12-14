import { createFileRoute } from "@tanstack/react-router";
import { listDeals } from "@/lib/agreement.server";
import { json, errorResponse } from "@/lib/agreements-http.server";

export const Route = createFileRoute("/api/agreements/deals/")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          const url = new URL(request.url);
          const q = (url.searchParams.get("q") ?? "").trim();
          if (q && q.length < 2) return json({ error: "Search needs at least 2 characters" }, 400);
          const pf = url.searchParams.get("pipeline");
          const pipeline = pf === "outgoing" || pf === "incoming" ? pf : "all";
          return json({ deals: await listDeals(q, pipeline) });
        } catch (e) {
          return errorResponse(e);
        }
      },
    },
  },
});
