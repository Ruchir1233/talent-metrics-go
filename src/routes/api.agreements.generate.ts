import { createFileRoute } from "@tanstack/react-router";
import { buildData, renderDocx, safeFileName, validateOverrides } from "@/lib/agreement.server";
import { json, errorResponse } from "@/lib/agreements-http.server";

export const Route = createFileRoute("/api/agreements/generate")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const body: any = await request.json().catch(() => null);
          if (!body || typeof body.dealId !== "string") return json({ error: "dealId is required" }, 400);
          const v = validateOverrides(body.overrides);
          if (!v.ok) return json({ error: "Invalid values", fields: v.errors }, 400);

          // Re-read everything from Bigin; only the four validated overrides come from the browser.
          const { data, missing, dealName } = await buildData(body.dealId, v.value);
          if (missing.length) return json({ error: "Missing information", missing }, 422);

          let bytes: Uint8Array;
          try {
            bytes = renderDocx(data);
          } catch (e: any) {
            console.error("Template error:", JSON.stringify(e?.properties?.errors ?? e?.message ?? e));
            return json({ error: "The agreement template has an error." }, 500);
          }
          const filename = safeFileName(data.company_name);
          // Log who/what/when only — never the document content. (No login yet, so "who" is unknown.)
          console.log(JSON.stringify({ event: "agreement_generated", dealId: body.dealId, dealName, company: data.company_name, user: "unknown", at: new Date().toISOString() }));
          return new Response(bytes, {
            status: 200,
            headers: {
              "content-type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
              "content-disposition": `attachment; filename="${filename}"`,
              "cache-control": "no-store",
              "access-control-expose-headers": "content-disposition",
            },
          });
        } catch (e) {
          return errorResponse(e);
        }
      },
    },
  },
});
