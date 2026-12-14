import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ArrowLeft, Download, ExternalLink, Search, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const Route = createFileRoute("/agreements")({
  head: () => ({ meta: [{ title: "Agreements — Kaapro" }] }),
  component: AgreementsPage,
});

type DealRow = {
  id: string; dealName: string; company: string | null; contact: string | null;
  pipeline: string | null; stage: string; modifiedTime: string; ready: boolean;
};
type Preview = {
  dealName: string;
  data: Record<string, string>;
  missing: string[];
  missingCompany: string[];
  warnings: string[];
  biginUrl: string;
  sections: { id: string; title: string }[];
  clauses: { id: string; section: string; sectionTitle: string; text: string }[];
  canSave: boolean;
  saveReason: string;
};
type Addition = { section: string; heading?: string; text: string };

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, init);
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j?.error ?? `Request failed (${r.status})`);
  return j as T;
}

const isoToDMY = (iso: string) => (iso ? iso.split("-").reverse().join("/") : "");
const todayISO = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());

function AgreementsPage() {
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [pipe, setPipe] = useState<"all" | "outgoing" | "incoming">("all");
  const [selected, setSelected] = useState<DealRow | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setQ(search.trim().length >= 2 ? search.trim() : ""), 350);
    return () => clearTimeout(t);
  }, [search]);

  const deals = useQuery({
    queryKey: ["agreement_deals", q, pipe],
    queryFn: () => api<{ deals: DealRow[] }>(`/api/agreements/deals?q=${encodeURIComponent(q)}&pipeline=${pipe}`).then((r) => r.deals),
    staleTime: 60_000,
  });

  if (selected) return <Review deal={selected} onBack={() => setSelected(null)} />;

  return (
    <div className="max-w-5xl mx-auto space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-[#111827]">Agreements</h1>
        <p className="text-sm text-[#6b7280] mt-0.5">
          {q ? "Search results across all Bigin deals." : "Deals at “Generate Customized Agreement” and “Customised Agreement Sent”, newest first."}
        </p>
      </div>

      <div className="inline-flex rounded-lg border border-[#e5e7eb] bg-white p-0.5 text-[13px]">
        {([["all", "All"], ["outgoing", "Outgoing"], ["incoming", "Incoming"]] as const).map(([k, label]) => (
          <button key={k} type="button" onClick={() => setPipe(k)} className={`px-3 py-1.5 rounded-md ${pipe === k ? "bg-[#6366f1] text-white" : "text-[#6b7280] hover:bg-[#f3f4f6]"}`}>{label}</button>
        ))}
      </div>

      <div className="relative">
        <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#9ca3af]" />
        <Input className="pl-9" placeholder="Search by company or deal name (min 2 letters)…" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>

      {deals.isLoading ? (
        <div className="text-center py-12 text-[#9ca3af]">Loading deals from Bigin…</div>
      ) : deals.error ? (
        <div className="rounded-xl border border-red-200 bg-red-50 text-red-700 text-sm p-4">{(deals.error as Error).message}</div>
      ) : (deals.data ?? []).length === 0 ? (
        <div className="text-center py-12 text-[#9ca3af]">No deals found.</div>
      ) : (
        <div className="bg-white border border-[#e5e7eb] rounded-xl overflow-hidden divide-y divide-[#f3f4f6]">
          {deals.data!.map((d) => (
            <button key={d.id} type="button" onClick={() => setSelected(d)} className="w-full text-left px-4 py-3 hover:bg-[#f9fafb] flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4">
              <div className="flex-1 min-w-0">
                <div className="text-[14px] font-semibold text-[#111827] truncate">{d.dealName}</div>
                <div className="text-[12px] text-[#6b7280] truncate">
                  {d.company ?? "No company linked"} · {d.contact ?? "No contact"}
                </div>
              </div>
              <div className="text-[12px] text-[#6b7280] sm:w-44 truncate">{d.pipeline ?? "—"}<br />{d.stage}</div>
              <span className={`text-[11px] font-semibold px-2.5 py-1 rounded-full self-start sm:self-center ${d.ready ? "bg-green-100 text-green-700" : "bg-red-100 text-red-600"}`}>
                {d.ready ? "Ready" : "Missing info"}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Review({ deal, onBack }: { deal: DealRow; onBack: () => void }) {
  const preview = useQuery({
    queryKey: ["agreement_preview", deal.id],
    queryFn: () => api<Preview>(`/api/agreements/deals/${deal.id}/preview`),
    staleTime: 0,
  });

  const [dateISO, setDateISO] = useState(todayISO());
  const [fee, setFee] = useState("");
  const [pay, setPay] = useState("");
  const [rep, setRep] = useState("");
  const [company, setCompany] = useState("");
  const [addr, setAddr] = useState("");
  const [sigName, setSigName] = useState("");
  const [sigDesig, setSigDesig] = useState("");
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [pick, setPick] = useState("");
  const [draft, setDraft] = useState("");
  const [adds, setAdds] = useState<Addition[]>([]);
  const [newSec, setNewSec] = useState("");
  const [newHead, setNewHead] = useState("");
  const [newText, setNewText] = useState("");
  const [saveBigin, setSaveBigin] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [formError, setFormError] = useState<Record<string, string>>({});

  // Pre-fill the editable inputs once, from Bigin values or the defaults.
  useEffect(() => {
    if (preview.data) {
      setFee(preview.data.data.fee_percent);
      setPay(preview.data.data.payment_days);
      setRep(preview.data.data.replacement_days);
      setAddr(preview.data.data.company_address);
      setSigName(preview.data.data.signatory_name);
      setSigDesig(preview.data.data.signatory_designation);
    }
  }, [preview.data?.dealName]); // eslint-disable-line react-hooks/exhaustive-deps

  const p = preview.data;
  const unlinked = !!p && !p.data.company_name;
  const blocked = !p || !(p.data.company_name || company.trim()) || !addr.trim();

  const pickClause = (id: string) => {
    setPick(id);
    setDraft(id ? edits[id] ?? p?.clauses.find((c) => c.id === id)?.text ?? "" : "");
  };
  const applyEdit = () => {
    const orig = p?.clauses.find((c) => c.id === pick)?.text ?? "";
    if (!pick || !draft.trim()) return;
    setEdits((e) => {
      const n = { ...e };
      if (draft.trim() === orig.trim()) delete n[pick]; else n[pick] = draft;
      return n;
    });
    setPick(""); setDraft("");
  };
  const addNew = () => {
    if (!newSec || !newText.trim() || (newSec === "new" && !newHead.trim())) return;
    setAdds((a) => [...a, { section: newSec, heading: newSec === "new" ? newHead : undefined, text: newText }]);
    setNewText(""); setNewHead("");
  };

  const generate = async () => {
    setBusy(true);
    setFormError({});
    try {
      const r = await fetch("/api/agreements/generate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          dealId: deal.id,
          overrides: { companyName: unlinked ? company : undefined, agreementDate: isoToDMY(dateISO), feePercent: fee, paymentDays: pay, replacementDays: rep, companyAddress: addr, signatoryName: sigName, signatoryDesignation: sigDesig,
            clauseEdits: Object.entries(edits).map(([id, text]) => ({ id, text })),
            additions: adds,
          },
          saveToBigin: saveBigin,
        }),
      });
      if (!r.ok) {
        const j: any = await r.json().catch(() => ({}));
        if (j.fields) setFormError(j.fields);
        if (j.fields?.clauseEdits || j.fields?.additions) throw new Error(j.fields.clauseEdits ?? j.fields.additions);
        throw new Error(j.missing?.join(" ") ?? j.error ?? `Failed (${r.status})`);
      }
      const name = /filename="([^"]+)"/.exec(r.headers.get("content-disposition") ?? "")?.[1] ?? "Kaapro_Agreement.docx";
      const url = URL.createObjectURL(await r.blob());
      const a = document.createElement("a");
      a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      const st = r.headers.get("x-bigin-save");
      const msg = decodeURIComponent(r.headers.get("x-bigin-save-message") ?? "");
      if (st === "saved") toast.success("Agreement generated and saved to the deal in Bigin (file + note)");
      else if (st === "failed" || st === "refused") { toast.success("Agreement generated"); toast.error("Not saved to Bigin: " + msg); }
      else toast.success("Agreement generated");
      setDone(true);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  };

  const Row = ({ label, value, hint }: { label: string; value: string; hint?: string }) => (
    <div className="flex flex-col sm:flex-row sm:items-start gap-1 sm:gap-4 py-2.5 border-b border-[#f3f4f6] last:border-0">
      <div className="sm:w-48 text-[12px] font-semibold text-[#6b7280] uppercase tracking-wide pt-0.5">{label}</div>
      <div className="flex-1 min-w-0">
        {value ? <div className="text-[14px] text-[#111827] break-words">{value}</div> : <div className="text-[14px] text-red-600 font-medium">Missing{hint ? ` — ${hint}` : ""}</div>}
      </div>
    </div>
  );

  return (
    <div className="max-w-3xl mx-auto space-y-5">
      <button type="button" onClick={onBack} className="flex items-center gap-1.5 text-[13px] text-[#6b7280] hover:text-[#111827]">
        <ArrowLeft className="h-4 w-4" /> Back to deals
      </button>

      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-bold text-[#111827] truncate">{deal.dealName}</h1>
          <p className="text-sm text-[#6b7280]">{deal.pipeline} · {deal.stage}</p>
        </div>
        {p && (
          <a href={p.biginUrl} target="_blank" rel="noreferrer" className="shrink-0 inline-flex items-center gap-1 text-[13px] text-[#6366f1] hover:underline">
            Open deal in Bigin <ExternalLink className="h-3.5 w-3.5" />
          </a>
        )}
      </div>

      {preview.isLoading ? (
        <div className="text-center py-12 text-[#9ca3af]">Reading deal from Bigin…</div>
      ) : preview.error ? (
        <div className="rounded-xl border border-red-200 bg-red-50 text-red-700 text-sm p-4">{(preview.error as Error).message}</div>
      ) : p ? (
        <>
          {unlinked ? (
            <div className="bg-white border border-[#e5e7eb] rounded-xl p-4 space-y-1">
              <Label className="text-xs">Company name</Label>
              <Input value={company} onChange={(e) => setCompany(e.target.value)} placeholder="Client company name as it should appear in the agreement" />
              <div className="text-[11px] text-[#9ca3af]">No company is linked to this deal in Bigin, so type the name. It is used only in this document (not saved to Bigin) — please check the spelling.</div>
              {formError.companyName && <div className="text-[11px] text-red-600">{formError.companyName}</div>}
            </div>
          ) : (
            <div className="bg-white border border-[#e5e7eb] rounded-xl px-4 py-1">
              <Row label="Company name" value={p.data.company_name} />
            </div>
          )}

          <div className="bg-white border border-[#e5e7eb] rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2 space-y-1">
              <Label className="text-xs">Company address</Label>
              <Input value={addr} onChange={(e) => setAddr(e.target.value)} placeholder="Street, City, State, PIN" />
              {!addr.trim() && <div className="text-[11px] text-red-600">Address is required — type it here (it is not saved to Bigin).</div>}
              {formError.companyAddress && <div className="text-[11px] text-red-600">{formError.companyAddress}</div>}
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Signatory name</Label>
              <Input value={sigName} onChange={(e) => setSigName(e.target.value)} placeholder="Name of the person signing" />
              {formError.signatoryName && <div className="text-[11px] text-red-600">{formError.signatoryName}</div>}
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Designation</Label>
              <Input value={sigDesig} onChange={(e) => setSigDesig(e.target.value)} placeholder="Authorized Signatory" />
              {formError.signatoryDesignation && <div className="text-[11px] text-red-600">{formError.signatoryDesignation}</div>}
            </div>
          </div>

          <div className="bg-white border border-[#e5e7eb] rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1">
              <Label className="text-xs">Agreement date</Label>
              <Input type="date" value={dateISO} onChange={(e) => setDateISO(e.target.value)} />
              {formError.agreementDate && <div className="text-[11px] text-red-600">{formError.agreementDate}</div>}
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Fee percent (%)</Label>
              <Input inputMode="decimal" value={fee} onChange={(e) => setFee(e.target.value)} />
              {formError.feePercent && <div className="text-[11px] text-red-600">{formError.feePercent}</div>}
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Payment days</Label>
              <Input inputMode="numeric" value={pay} onChange={(e) => setPay(e.target.value)} />
              {formError.paymentDays && <div className="text-[11px] text-red-600">{formError.paymentDays}</div>}
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Replacement days</Label>
              <Input inputMode="numeric" value={rep} onChange={(e) => setRep(e.target.value)} />
              {formError.replacementDays && <div className="text-[11px] text-red-600">{formError.replacementDays}</div>}
            </div>
            <p className="sm:col-span-2 text-[11px] text-[#9ca3af]">Edits here only change this document — nothing is written back to Bigin unless you tick “Also save to Bigin” below.</p>
          </div>

          <div className="bg-white border border-[#e5e7eb] rounded-xl p-4 space-y-4">
            <div>
              <div className="text-[13px] font-semibold text-[#111827]">Edit a clause</div>
              <p className="text-[11px] text-[#9ca3af]">Pick a clause, change the text, and it replaces that clause in this document. Use **double stars** around words to make them bold.</p>
            </div>
            <div className="space-y-2">
              <select className="w-full h-9 rounded-md border border-[#e5e7eb] bg-white px-2 text-[13px]" value={pick} onChange={(e) => pickClause(e.target.value)}>
                <option value="">Select a clause…</option>
                {p.clauses.map((c) => (
                  <option key={c.id} value={c.id}>{c.id}{edits[c.id] ? " ✎" : ""} — {c.sectionTitle}: {c.text.replace(/\*\*/g, "").slice(0, 60)}…</option>
                ))}
              </select>
              {pick && (
                <>
                  <textarea className="w-full min-h-[110px] rounded-md border border-[#e5e7eb] p-2 text-[13px]" value={draft} onChange={(e) => setDraft(e.target.value)} />
                  <div className="flex gap-2">
                    <Button type="button" size="sm" onClick={applyEdit}>Use this text for {pick}</Button>
                    <Button type="button" size="sm" variant="outline" onClick={() => { setPick(""); setDraft(""); }}>Cancel</Button>
                  </div>
                </>
              )}
              {Object.keys(edits).length > 0 && (
                <ul className="text-[12px] space-y-1">
                  {Object.entries(edits).map(([id, t]) => (
                    <li key={id} className="flex items-start gap-2 rounded bg-[#f9fafb] px-2 py-1.5">
                      <span className="flex-1 min-w-0"><b>Clause {id}</b> changed: <span className="text-[#6b7280]">{t.slice(0, 90)}{t.length > 90 ? "…" : ""}</span></span>
                      <button type="button" className="text-[#6366f1] shrink-0" onClick={() => pickClause(id)}>Edit</button>
                      <button type="button" className="text-red-600 shrink-0" onClick={() => setEdits((e) => { const n = { ...e }; delete n[id]; return n; })}>Undo</button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <p className="text-[11px] text-[#9ca3af]">Changed clauses are used exactly as typed — they will not follow later changes to the fee or days fields above.</p>
          </div>

          <div className="bg-white border border-[#e5e7eb] rounded-xl p-4 space-y-3">
            <div>
              <div className="text-[13px] font-semibold text-[#111827]">Add a new clause</div>
              <p className="text-[11px] text-[#9ca3af]">It is numbered automatically (next free number in that section, or a new section before the signatures). Existing clause numbers never change. One clause per line.</p>
            </div>
            <select className="w-full h-9 rounded-md border border-[#e5e7eb] bg-white px-2 text-[13px]" value={newSec} onChange={(e) => setNewSec(e.target.value)}>
              <option value="">Where should it go?</option>
              {p.sections.map((sec) => <option key={sec.id} value={sec.id}>At the end of section {sec.id}) {sec.title}</option>)}
              <option value="new">As a new section…</option>
            </select>
            {newSec === "new" && <Input placeholder="Section heading, e.g. Confidentiality" value={newHead} onChange={(e) => setNewHead(e.target.value)} />}
            {newSec && (
              <>
                <textarea className="w-full min-h-[90px] rounded-md border border-[#e5e7eb] p-2 text-[13px]" placeholder="Clause text…" value={newText} onChange={(e) => setNewText(e.target.value)} />
                <Button type="button" size="sm" onClick={addNew} disabled={!newText.trim() || (newSec === "new" && !newHead.trim())}>Add clause</Button>
              </>
            )}
            {adds.length > 0 && (
              <ul className="text-[12px] space-y-1">
                {adds.map((a, i) => (
                  <li key={i} className="flex items-start gap-2 rounded bg-[#f9fafb] px-2 py-1.5">
                    <span className="flex-1 min-w-0"><b>{a.section === "new" ? `New section “${a.heading}”` : `Section ${a.section}`}</b>: <span className="text-[#6b7280]">{a.text.slice(0, 90)}{a.text.length > 90 ? "…" : ""}</span></span>
                    <button type="button" className="text-red-600 shrink-0" onClick={() => setAdds((x) => x.filter((_, j) => j !== i))}>Remove</button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="bg-white border border-[#e5e7eb] rounded-xl p-4">
            <label className={`flex items-start gap-2 text-[13px] ${p.canSave ? "" : "opacity-60"}`}>
              <input type="checkbox" className="mt-1" checked={saveBigin && p.canSave} disabled={!p.canSave} onChange={(e) => setSaveBigin(e.target.checked)} />
              <span>
                <b>Also save to Bigin</b> — attaches this .docx to the deal and adds a note. The deal Stage is never changed.
                {!p.canSave && <span className="block text-[11px] text-[#9ca3af]">{p.saveReason}</span>}
              </span>
            </label>
          </div>

          <div className="flex items-center gap-3">
            <Button onClick={generate} disabled={blocked || busy}>
              <Download className="h-4 w-4 mr-1.5" />
              {busy ? "Generating…" : done ? "Generate again" : "Generate agreement"}
            </Button>
            {blocked && <span className="text-[12px] text-red-600">{!(p.data.company_name || company.trim()) ? "Type the company name to continue." : "Add the company address to continue."}</span>}
          </div>
        </>
      ) : null}
    </div>
  );
}
