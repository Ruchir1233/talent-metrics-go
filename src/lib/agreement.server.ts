import PizZip from "pizzip";
import Docxtemplater from "docxtemplater";
import { bigin, mockMode, BiginError } from "./zoho.server";
import { AGREEMENT_TEMPLATE_B64 } from "./agreement-template.server";
import { applyClauseChanges, cleanClauseText, describeClauses, type ClauseAddition, type ClauseEdit } from "./agreement-clauses.server";
import { canWrite, biginAttach, biginAddNote } from "./zoho.server";

export const DEFAULT_STAGE = "Customised Agreement Sent";
export const LIST_STAGES = ["Generate Customized Agreement", "Customised Agreement Sent"];
export const BIGIN_ORG_ID = "org60074590092";
// Bigin's "Pipeline" field holds the stage-flow name ("Sales Pipeline Standard"); the pipeline you see in Bigin
// ("Incoming Pipeline" / "Outgoing Pipeline") is the deal's Layout.
const pipelineName = (d: any): string | null => (d?.Layout?.name ?? d?.$layout_id?.name ?? d?.Pipeline ?? null);
const ACCOUNT_FIELDS = "Account_Name,Billing_Street,Billing_City,Billing_State,Billing_Code,Billing_Country,Address,GST_Number";

export type Overrides = {
  agreementDate?: string; feePercent?: number; paymentDays?: number; replacementDays?: number;
  companyName?: string; companyAddress?: string; signatoryName?: string; signatoryDesignation?: string;
  clauseEdits?: ClauseEdit[]; additions?: ClauseAddition[];
};

// ---------- mock data (AGREEMENTS_MOCK=1) so the flow can be tested before Zoho is connected ----------
const MOCK_ACC: Record<string, any> = {
  a1: { id: "a1", Account_Name: "M & V Ventures Pvt. Ltd.", Billing_Street: "12 Ring Road", Billing_City: "Surat", Billing_State: "Gujarat", Billing_Code: "395002", Billing_Country: "India" },
  a2: { id: "a2", Account_Name: "No Address Industries" },
};
const MOCK_CON: Record<string, any> = {
  c1: { id: "c1", Full_Name: "Priya Shah", Title: "Director" },
  c2: { id: "c2", Full_Name: "HR Team" },
};
const MOCK_DEALS: any[] = [
  { id: "d1", Deal_Name: "M & V Ventures – Hiring", Stage: DEFAULT_STAGE, Pipeline: "Outgoing Pipeline", Account_Name: { id: "a1", name: "M & V Ventures Pvt. Ltd." }, Contact_Name: { id: "c1", name: "Priya Shah" }, Modified_Time: "2026-12-12T10:00:00+05:30", Fee_Percent: 10, Payment_Days: 15, Replacement_Days: 60 },
  { id: "d2", Deal_Name: "No Address Industries", Stage: DEFAULT_STAGE, Pipeline: "Outgoing Pipeline", Account_Name: { id: "a2", name: "No Address Industries" }, Contact_Name: { id: "c2", name: "HR Team" }, Modified_Time: "2026-12-11T10:00:00+05:30" },
  { id: "d4", Deal_Name: "Civtech | Harsh", Stage: "Generate Customized Agreement", Pipeline: "Outgoing Pipeline", Account_Name: { id: "a1", name: "M & V Ventures Pvt. Ltd." }, Contact_Name: null, Modified_Time: "2026-12-13T10:00:00+05:30" },
  { id: "d3", Deal_Name: "Inbound call – unknown", Stage: DEFAULT_STAGE, Pipeline: "Incoming Pipeline", Account_Name: null, Contact_Name: null, Modified_Time: "2026-12-10T10:00:00+05:30" },
];

// ---------- helpers ----------
function indiaToday() {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata" }).format(new Date()); // DD/MM/YYYY
}
export function indiaTodayISO() {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date()); // YYYY-MM-DD
  return p;
}

export function addressOf(acc: any): string {
  if (!acc) return "";
  const joined = [acc.Billing_Street, acc.Billing_City, acc.Billing_State, acc.Billing_Code, acc.Billing_Country]
    .map((x: any) => (typeof x === "string" ? x.trim() : x))
    .filter(Boolean)
    .join(", ");
  return joined || (typeof acc.Address === "string" ? acc.Address.trim() : "") || "";
}

function fmtFee(n: number) {
  return n.toFixed(2).replace(/\.00$/, "");
}

export function validateOverrides(o: any): { ok: true; value: Overrides } | { ok: false; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const value: Overrides = {};
  if (o == null) return { ok: true, value };
  if (o.feePercent !== undefined && o.feePercent !== null && o.feePercent !== "") {
    const n = Number(o.feePercent);
    if (!Number.isFinite(n) || n < 0 || n > 100) errors.feePercent = "Fee must be between 0 and 100";
    else value.feePercent = n;
  }
  for (const k of ["paymentDays", "replacementDays"] as const) {
    if (o[k] !== undefined && o[k] !== null && o[k] !== "") {
      const n = Number(o[k]);
      if (!Number.isInteger(n) || n < 1 || n > 365) errors[k] = "Days must be a whole number between 1 and 365";
      else value[k] = n;
    }
  }
  const text = (k: "companyName" | "companyAddress" | "signatoryName" | "signatoryDesignation", max: number, label: string) => {
    const raw = o[k];
    if (raw === undefined || raw === null) return;
    if (typeof raw !== "string") { errors[k] = `${label} must be text`; return; }
    // eslint-disable-next-line no-control-regex
    const clean = raw.replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim();
    if (clean.length > max) errors[k] = `${label} is too long (max ${max} characters)`;
    else if (clean) value[k] = clean;
  };
  text("companyName", 150, "Company name");
  text("companyAddress", 400, "Address");
  text("signatoryName", 100, "Signatory name");
  text("signatoryDesignation", 100, "Designation");
  if (o.agreementDate !== undefined && o.agreementDate !== null && o.agreementDate !== "") {
    const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(o.agreementDate));
    let okDate = false;
    if (m) {
      const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
      const dt = new Date(Date.UTC(y, mo - 1, d));
      okDate = dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d && y >= 2000 && y <= 2100;
    }
    if (!okDate) errors.agreementDate = "Date must be DD/MM/YYYY";
    else value.agreementDate = String(o.agreementDate);
  }
  if (o.clauseEdits !== undefined && o.clauseEdits !== null) {
    if (!Array.isArray(o.clauseEdits) || o.clauseEdits.length > 20) errors.clauseEdits = "At most 20 clause edits";
    else {
      const seen = new Set<string>();
      const list: ClauseEdit[] = [];
      for (const e of o.clauseEdits) {
        const id = typeof e?.id === "string" ? e.id : "";
        const t = cleanClauseText(e?.text, 2000, `Clause ${id || "?"}`, true);
        if (!/^\d{1,2}\.\d{1,2}$/.test(id)) errors.clauseEdits = "Invalid clause number";
        else if (seen.has(id)) errors.clauseEdits = `Clause ${id} is edited twice`;
        else if (!t.ok) errors.clauseEdits = t.error;
        else { seen.add(id); list.push({ id, text: t.text }); }
      }
      if (!errors.clauseEdits && list.length) value.clauseEdits = list;
    }
  }
  if (o.additions !== undefined && o.additions !== null) {
    if (!Array.isArray(o.additions) || o.additions.length > 20) errors.additions = "At most 20 new clauses";
    else {
      const list: ClauseAddition[] = [];
      for (const a of o.additions) {
        const section = typeof a?.section === "string" ? a.section : "";
        const t = cleanClauseText(a?.text, 3000, "New clause", true);
        if (!/^(\d{1,2}|new)$/.test(section)) { errors.additions = "Choose where the new clause goes"; break; }
        if (!t.ok) { errors.additions = t.error; break; }
        if (t.text.split("\n").some((l) => l.length > 2000)) { errors.additions = "A new clause line is too long (max 2000 characters)"; break; }
        if (section === "new") {
          const h = cleanClauseText(a?.heading, 100, "Section heading", false);
          if (!h.ok) { errors.additions = h.error; break; }
          list.push({ section, heading: h.text, text: t.text });
        } else list.push({ section, text: t.text });
      }
      if (!errors.additions && list.length) value.additions = list;
    }
  }
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, value };
}

// ---------- list ----------
export async function listDeals(q: string, pipelineFilter: "all" | "outgoing" | "incoming" = "all") {
  let deals: any[];
  if (mockMode()) {
    const needle = q.toLowerCase();
    deals = MOCK_DEALS.filter((d) => (q ? `${d.Deal_Name} ${d.Account_Name?.name ?? ""}`.toLowerCase().includes(needle) : LIST_STAGES.includes(d.Stage)));
  } else if (q) {
    // Bigin word-search; "word" needs 2+ characters.
    deals = (await bigin(`/Pipelines/search?word=${encodeURIComponent(q)}&per_page=50`)).data;
  } else {
    const parts = await Promise.all(
      LIST_STAGES.map((st) => bigin(`/Pipelines/search?criteria=${encodeURIComponent(`(Stage:equals:${st})`)}&per_page=50`).then((r) => r.data as any[])),
    );
    deals = parts.flat();
  }
  if (pipelineFilter !== "all") deals = deals.filter((d) => new RegExp(pipelineFilter, "i").test(pipelineName(d) ?? ""));
  deals = deals
    .sort((a, b) => String(b.Modified_Time ?? "").localeCompare(String(a.Modified_Time ?? "")))
    .slice(0, 50);

  // One bulk call to learn which linked companies have an address (for the Ready / Missing badge).
  const accIds = Array.from(new Set(deals.map((d) => d.Account_Name?.id).filter(Boolean))) as string[];
  const accMap: Record<string, any> = {};
  if (accIds.length) {
    if (mockMode()) accIds.forEach((id) => (accMap[id] = MOCK_ACC[id]));
    else {
      const accs = (await bigin(`/Accounts?ids=${accIds.join(",")}&fields=${ACCOUNT_FIELDS}`)).data;
      accs.forEach((a: any) => (accMap[a.id] = a));
    }
  }
  return deals.map((d) => {
    const acc = d.Account_Name?.id ? accMap[d.Account_Name.id] : null;
    return {
      id: d.id as string,
      dealName: d.Deal_Name as string,
      company: (d.Account_Name?.name as string) ?? null,
      contact: (d.Contact_Name?.name as string) ?? null,
      pipeline: pipelineName(d),
      stage: d.Stage as string,
      modifiedTime: d.Modified_Time as string,
      ready: !!(d.Account_Name?.id && addressOf(acc)),
    };
  });
}

// ---------- one deal ----------
export async function buildData(dealId: string, o: Overrides = {}) {
  if (!/^[0-9a-z_-]{1,40}$/i.test(dealId)) throw new BiginError("Invalid deal id", 400);
  let deal: any, acc: any = null, con: any = null;
  if (mockMode()) {
    deal = MOCK_DEALS.find((d) => d.id === dealId);
    if (!deal) throw new BiginError("Deal not found", 404);
    acc = deal.Account_Name?.id ? MOCK_ACC[deal.Account_Name.id] : null;
    con = deal.Contact_Name?.id ? MOCK_CON[deal.Contact_Name.id] : null;
  } else {
    deal = (await bigin(`/Pipelines/${dealId}`)).data[0];
    if (!deal) throw new BiginError("Deal not found", 404);
    if (deal.Account_Name?.id) acc = (await bigin(`/Accounts/${deal.Account_Name.id}?fields=${ACCOUNT_FIELDS}`)).data[0] ?? null;
    if (deal.Contact_Name?.id) con = (await bigin(`/Contacts/${deal.Contact_Name.id}?fields=Full_Name,First_Name,Last_Name,Title,Email`)).data[0] ?? null;
  }

  const warnings: string[] = [];
  const missing: string[] = [];

  const company = o.companyName || acc?.Account_Name || ""; // typed name wins; allows deals with no linked company
  const biginAddress = addressOf(acc);
  const address = o.companyAddress || biginAddress; // typed address wins over Bigin
  const missingCompany: string[] = [];
  if (!company) missingCompany.push(deal.Account_Name?.id ? "Company name is empty on the company in Bigin — type it below." : "No company is linked to this deal in Bigin — type the company name below.");
  missing.push(...missingCompany);
  if (company && !address) missing.push("Company address is empty — type it below, or fill Billing Street/City/State/PIN on the company in Bigin.");

  const pick = (override: number | undefined, fromDeal: any, def: number, label: string, unit: string) => {
    if (override !== undefined) return override;
    const n = fromDeal === null || fromDeal === undefined || fromDeal === "" ? NaN : Number(fromDeal);
    if (Number.isFinite(n) && n > 0) return n;
    warnings.push(`Using default ${def}${unit} — fill ${label} on the deal in Bigin.`);
    return def;
  };
  const fee = pick(o.feePercent, deal.Fee_Percent, 8.33, "Fee Percent", "%");
  const pay = pick(o.paymentDays, deal.Payment_Days, 7, "Payment Days", " days");
  const rep = pick(o.replacementDays, deal.Replacement_Days, 30, "Replacement Days", " days");

  const biginSignatory = con?.Full_Name || [con?.First_Name, con?.Last_Name].filter(Boolean).join(" ") || "";
  const signatory = o.signatoryName || biginSignatory;
  if (!deal.Contact_Name?.id) warnings.push("No contact on this deal — the signatory name will be blank.");
  else if (!signatory) warnings.push("Contact has no name — the signatory name will be blank.");
  else if (/^hr\s*team$/i.test(signatory.trim())) warnings.push(`Signatory is "${signatory}" — change the contact if a named person should sign.`);
  const designation = o.signatoryDesignation || con?.Title || "Authorized Signatory";
  if (con && !con.Title) warnings.push('Contact has no Title — using "Authorized Signatory".');

  const data = {
    agreement_date: o.agreementDate || indiaToday(),
    company_name: company,
    company_address: address,
    fee_percent: fmtFee(fee),
    payment_days: String(pay),
    replacement_days: String(rep),
    signatory_name: signatory,
    signatory_designation: designation,
  };
  return {
    dealName: deal.Deal_Name as string,
    pipeline: pipelineName(deal),
    data,
    missing,
    missingCompany,
    warnings,
    biginUrl: `https://bigin.zoho.in/bigin/${BIGIN_ORG_ID}/Home#/deals/${dealId}`,
  };
}

// ---------- document ----------
function templateZip() {
  return new PizZip(AGREEMENT_TEMPLATE_B64, { base64: true });
}

export function templateClauses(data: Record<string, string>) {
  return describeClauses(templateZip().file("word/document.xml")!.asText(), data);
}

export function renderDocx(data: Record<string, string>, changes?: { edits?: ClauseEdit[]; additions?: ClauseAddition[] }): Uint8Array {
  const zip = templateZip();
  const edits = changes?.edits ?? [];
  const additions = changes?.additions ?? [];
  if (edits.length || additions.length) {
    zip.file("word/document.xml", applyClauseChanges(zip.file("word/document.xml")!.asText(), edits, additions));
  }
  const doc = new Docxtemplater(zip, { paragraphLoop: true, linebreaks: true, delimiters: { start: "{", end: "}" } });
  doc.render(data);
  return doc.getZip().generate({ type: "uint8array", compression: "DEFLATE" });
}

// ---------- v2: save to Bigin (Outgoing and Incoming pipelines; only adds a file + note, never edits the deal or Stage) ----------
export function saveEligibility(_pipeline?: string | null) {
  if (!canWrite()) return { allowed: false, reason: "Write access to Bigin is not connected yet (ZOHO_WRITE_REFRESH_TOKEN is not set)." };
  return { allowed: true as const, reason: "" };
}

export async function saveToBigin(opts: { dealId: string; pipeline: string | null; bytes: Uint8Array; filename: string; note: string }) {
  const el = saveEligibility(opts.pipeline);
  if (!el.allowed) throw new BiginError(el.reason, 403);
  await biginAttach(opts.dealId, opts.bytes, opts.filename);
  await biginAddNote(opts.dealId, "Agreement generated", opts.note);
}

export function safeFileName(company: string) {
  const clean = company.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "Client";
  return `Kaapro_Agreement_${clean}_${indiaTodayISO()}.docx`;
}
