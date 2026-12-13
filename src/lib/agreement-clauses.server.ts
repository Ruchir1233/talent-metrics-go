import { BiginError } from "./zoho.server";

// Clause-level editing of the agreement template.
// The template stores numbers as typed text ("3.2)\t…"), so clauses can be found, replaced and appended
// by working on word/document.xml paragraphs, keeping each paragraph's own formatting.

export type ClauseEdit = { id: string; text: string };
export type ClauseAddition = { section: string; heading?: string; text: string }; // section: "1".."9" or "new"

const P_RE = /<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g;
const R_RE = /<w:r(?:\s[^>]*)?>[\s\S]*?<\/w:r>/g;

type Run = { bold: boolean; rPr: string; text: string };
type Para = { raw: string; open: string; pPr: string; runs: Run[]; plain: string; id: string; kind: "heading" | "clause" | "other" };

const decode = (s: string) =>
  s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function parsePara(raw: string): Para {
  const open = /^<w:p(?:\s[^>]*)?>/.exec(raw)![0];
  const pPr = /<w:pPr>[\s\S]*?<\/w:pPr>/.exec(raw)?.[0] ?? "";
  const runs: Run[] = (raw.match(R_RE) ?? []).map((r) => {
    let text = "";
    for (const m of r.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:tab\/>/g)) text += m[0] === "<w:tab/>" ? "\t" : decode(m[1] ?? "");
    return { bold: /<w:b\/>/.test(r), rPr: /<w:rPr>[\s\S]*?<\/w:rPr>/.exec(r)?.[0] ?? "", text };
  });
  const plain = runs.map((r) => r.text).join("");
  const m = /^(\d+(?:\.\d+)?)\)\t/.exec(plain);
  const id = m?.[1] ?? "";
  return { raw, open, pPr, runs, plain, id, kind: !m ? "other" : id.includes(".") ? "clause" : "heading" };
}

function parseAll(xml: string): Para[] {
  return (xml.match(P_RE) ?? []).map(parsePara);
}

/** Body text of a clause with **bold** markers; tags like {fee_percent} are replaced from `data` when given. */
function bodyText(p: Para, data?: Record<string, string>) {
  const segs: { t: string; b: boolean }[] = [];
  for (const r of p.runs.slice(1)) {
    if (!r.text) continue;
    const last = segs[segs.length - 1];
    if (last && last.b === r.bold) last.t += r.text;
    else segs.push({ t: r.text, b: r.bold });
  }
  let out = segs.map((s) => (s.b ? `**${s.t}**` : s.t)).join("");
  if (data) out = out.replace(/\{(\w+)\}/g, (m, k) => data[k] ?? m);
  return out;
}

export function describeClauses(xml: string, data: Record<string, string>) {
  const ps = parseAll(xml);
  const sections = ps.filter((p) => p.kind === "heading").map((p) => ({ id: p.id, title: p.plain.replace(/^\d+\)\t/, "") }));
  const title = (sid: string) => sections.find((s) => s.id === sid)?.title ?? "";
  const clauses = ps
    .filter((p) => p.kind === "clause")
    .map((p) => ({ id: p.id, section: p.id.split(".")[0], sectionTitle: title(p.id.split(".")[0]), text: bodyText(p, data) }));
  return { sections, clauses };
}

function runXml(seg: string, bold: boolean, rPr: string) {
  if (!seg) return "";
  const rp = bold && !/<w:b\/>/.test(rPr) ? rPr.replace(/(<w:rFonts[^>]*\/>)/, "$1<w:b/><w:bCs/>") : rPr;
  const inner = seg.split("\n").map((l) => `<w:t xml:space="preserve">${esc(l)}</w:t>`).join("<w:br/>");
  return `<w:r>${rp}${inner}</w:r>`;
}

/** "plain **bold** plain" -> runs */
function runsFromMarkup(text: string, rPr: string) {
  return text.split("**").map((seg, i) => runXml(seg, i % 2 === 1, rPr)).join("");
}

function clauseXml(style: Para, number: string, text: string) {
  const numRPr = style.runs[0]?.rPr ?? "";
  const numRun = `<w:r>${numRPr}<w:t xml:space="preserve">${number})\t</w:t></w:r>`;
  return `${style.open}${style.pPr}${numRun}${runsFromMarkup(text, numRPr)}</w:p>`;
}

export function applyClauseChanges(xml: string, edits: ClauseEdit[], additions: ClauseAddition[]): string {
  if (!edits.length && !additions.length) return xml;
  const ps = parseAll(xml);
  const out = ps.map((p) => p.raw);
  const after = ps.map(() => "");

  const clauseStyle = [...ps].reverse().find((p) => p.kind === "clause");
  const headStyle = [...ps].reverse().find((p) => p.kind === "heading");
  if (!clauseStyle || !headStyle) throw new BiginError("The agreement template has no numbered clauses.", 500);

  for (const e of edits) {
    const i = ps.findIndex((p) => p.kind === "clause" && p.id === e.id);
    if (i < 0) throw new BiginError(`Clause ${e.id} was not found in the template.`, 400);
    out[i] = clauseXml(ps[i], e.id, e.text);
  }

  // section bookkeeping: last paragraph index + next minor number
  const info: Record<string, { last: number; next: number }> = {};
  ps.forEach((p, i) => {
    if (p.kind === "heading") info[p.id] = { last: i, next: 1 };
    if (p.kind === "clause") {
      const [s, minor] = p.id.split(".");
      if (info[s]) { info[s].last = i; info[s].next = Math.max(info[s].next, Number(minor) + 1); }
    }
  });

  const sigIdx = ps.findIndex((p) => /^Signed on behalf of/.test(p.plain));
  const tailIdx = sigIdx > 0 ? sigIdx - 1 : ps.length - 1;
  let nextSection = Math.max(0, ...Object.keys(info).map(Number)) + 1;
  let tail = "";

  const linesOf = (t: string) => t.split("\n").map((l) => l.trim()).filter(Boolean);

  // additions to existing sections first, then brand-new sections at the end
  for (const a of additions.filter((x) => x.section !== "new")) {
    const sec = info[a.section];
    if (!sec) throw new BiginError(`Section ${a.section} was not found in the template.`, 400);
    for (const line of linesOf(a.text)) {
      after[sec.last] += clauseXml(clauseStyle, `${a.section}.${sec.next}`, line);
      sec.next += 1;
    }
  }
  for (const a of additions.filter((x) => x.section === "new")) {
    const n = nextSection++;
    const numRPr = headStyle.runs[0]?.rPr ?? "";
    const titleRPr = headStyle.runs[1]?.rPr ?? numRPr;
    tail += `${headStyle.open}${headStyle.pPr}<w:r>${numRPr}<w:t xml:space="preserve">${n})\t</w:t></w:r><w:r>${titleRPr}<w:t xml:space="preserve">${esc(a.heading ?? "")}</w:t></w:r></w:p>`;
    linesOf(a.text).forEach((line, k) => { tail += clauseXml(clauseStyle, `${n}.${k + 1}`, line); });
  }
  after[tailIdx] += tail;

  let k = 0;
  return xml.replace(P_RE, () => {
    const s = out[k] + after[k];
    k += 1;
    return s;
  });
}

// ---------- validation helpers ----------
export function cleanClauseText(raw: unknown, max: number, label: string, multiline: boolean): { ok: true; text: string } | { ok: false; error: string } {
  if (typeof raw !== "string") return { ok: false, error: `${label} must be text` };
  // eslint-disable-next-line no-control-regex
  let t = raw.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, " ");
  t = t.split("\n").map((l) => l.replace(/[ \t]+/g, " ").trim()).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  if (!multiline) t = t.replace(/\n+/g, " ");
  if (!t) return { ok: false, error: `${label} cannot be empty` };
  if (t.length > max) return { ok: false, error: `${label} is too long (max ${max} characters)` };
  if (/[{}]/.test(t)) return { ok: false, error: `${label} cannot contain { or } characters` };
  return { ok: true, text: t };
}
