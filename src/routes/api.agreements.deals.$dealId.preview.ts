import { createFileRoute } from "@tanstack/react-router";
import { buildData } from "@/lib/agreement.server";
import { json, errorResponse } from "@/lib/agreements-http.server";

export const Route = createFileRoute("/api/agreements/deals/$dealId/preview")({
  server: {
    handlers: {
      GET: async ({ params }) => {
        try {
          return json(await buildData(params.dealId));
        } catch (e) {
          return errorResponse(e);
        }
      },
    },
  },
});
