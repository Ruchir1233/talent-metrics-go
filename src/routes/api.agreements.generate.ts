import { createFileRoute } from "@tanstack/react-router";
import { buildData, renderDocx, safeFileName, saveEligibility, saveToBigin, validateOverrides } from "@/lib/agreement.server";
import { BiginError } from "@/lib/zoho.server";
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
          const { data, missing, dealName, pipeline } = await buildData(body.dealId, v.value);
          if (missing.length) return json({ error: "Missing information", missing }, 422);

          let bytes: Uint8Array;
          try {
            bytes = renderDocx(data, { edits: v.value.clauseEdits, additions: v.value.additions });
          } catch (e: any) {
            if (e instanceof BiginError) throw e;
            console.error("Template error:", JSON.stringify(e?.properties?.errors ?? e?.message ?? e));
            return json({ error: "The agreement template has an error." }, 500);
          }
          const filename = safeFileName(data.company_name);

          // v2: optional save to Bigin (OFF unless the box was ticked). Outgoing Pipeline only; Stage is never changed.
          let saveStatus = "skipped";
          let saveMessage = "";
          if (body.saveToBigin === true) {
            const el = saveEligibility(pipeline);
            if (!el.allowed) { saveStatus = "refused"; saveMessage = el.reason; }
            else {
              try {
                const edited = (v.value.clauseEdits?.length ?? 0) + (v.value.additions?.length ?? 0);
                const note = `Agreement generated via Kaapro app on ${data.agreement_date}: fee ${data.fee_percent}%, payment ${data.payment_days} days, replacement ${data.replacement_days} days` + (edited ? `, ${edited} clause change(s)` : "") + `. File: ${filename}`;
                await saveToBigin({ dealId: body.dealId, pipeline, bytes, filename, note });
                saveStatus = "saved";
              } catch (e: any) {
                console.error("Save to Bigin failed:", e?.message);
                saveStatus = "failed"; saveMessage = String(e?.message ?? "Could not save to Bigin").slice(0, 200);
              }
            }
          }
          // Log who/what/when only — never the document content. (No login yet, so "who" is unknown.)
          console.log(JSON.stringify({ event: "agreement_generated", dealId: body.dealId, dealName, company: data.company_name, user: "unknown", at: new Date().toISOString() }));
          return new Response(bytes as unknown as BodyInit, {
            status: 200,
            headers: {
              "content-type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
              "content-disposition": `attachment; filename="${filename}"`,
              "cache-control": "no-store",
              "x-bigin-save": saveStatus,
              "x-bigin-save-message": encodeURIComponent(saveMessage),
              "access-control-expose-headers": "content-disposition, x-bigin-save, x-bigin-save-message",
            },
          });
        } catch (e) {
          return errorResponse(e);
        }
      },
    },
  },
});
