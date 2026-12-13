import { createFileRoute } from "@tanstack/react-router";
import { buildData, saveEligibility, templateClauses } from "@/lib/agreement.server";
import { json, errorResponse } from "@/lib/agreements-http.server";

export const Route = createFileRoute("/api/agreements/deals/$dealId/preview")({
  server: {
    handlers: {
      GET: async ({ params }) => {
        try {
          const r = await buildData(params.dealId);
          const { sections, clauses } = templateClauses(r.data);
          const el = saveEligibility(r.pipeline);
          return json({ ...r, sections, clauses, canSave: el.allowed, saveReason: el.reason });
        } catch (e) {
          return errorResponse(e);
        }
      },
    },
  },
});
