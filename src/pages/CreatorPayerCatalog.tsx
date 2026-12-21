import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Pencil, Plus, Upload } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { CreatorLayout } from "@/components/layout/CreatorLayout";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { CLAIM_FILING_INDICATORS, payerDisplayLabel } from "@/lib/payer-directory-rules";
import { catalogPayerMissing, resolvePayerFromCatalog, type CatalogPayerRow } from "@/lib/payer-catalog-core";
import { clearPayerCatalogCache, loadBillablePayerCatalog } from "@/lib/payer-directory-lookup";
import {
  buildPayerImportPlan, chunk, detectPayerListColumns, distinctTransactionTypes,
  looksLikeProfessionalClaims, parseDelimited, type PayerListMapping,
} from "@/lib/payer-list-import";

const PAGE_SIZE = 50;
const CLASSES = [
  { value: "medicare", label: "Medicare" },
  { value: "medicaid", label: "Medicaid (incl. managed care)" },
  { value: "commercial", label: "Commercial" },
  { value: "facility", label: "Facility contract" },
];
const NONE = "__none__";

type CatalogRow = CatalogPayerRow & { timely_filing_days: number | null; source: string; verified_at: string | null };

const emptyForm = {
  payer_name: "", oa_payer_id: "", payer_class: "", claim_filing_indicator: "",
  filing_indicator_needs_confirmation: false, is_class_default: false, aliases: "",
  enrollment_required: false, timely_filing_days: "", is_active: true,
};

const errorText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.");

export default function CreatorPayerCatalog() {
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const q = params.get("q") ?? "";
  const show = params.get("show") === "all" ? "all" : "billable";
  const page = Math.max(0, parseInt(params.get("page") ?? "0", 10) || 0);
  const setParam = (key: string, value: string) =>
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      if (value) next.set(key, value); else next.delete(key);
      if (key !== "page") next.delete("page");
      return next;
    }, { replace: true });

  const list = useQuery({
    queryKey: ["payer-catalog", q, show, page],
    queryFn: async () => {
      let query = (supabase as any).from("payer_catalog").select("*", { count: "exact" });
      if (show === "billable") query = query.not("claim_filing_indicator", "is", null);
      const term = q.trim().replace(/[%_,()]/g, " ").trim();
      if (term) query = query.or(`payer_name.ilike.%${term}%,oa_payer_id.ilike.%${term}%`);
      const { data, error, count } = await query
        .order("payer_name", { ascending: true }).order("id", { ascending: true })
        .range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1);
      if (error) throw new Error(error.message);
      return { rows: (data ?? []) as CatalogRow[], count: count ?? 0 };
    },
  });

  const refreshAll = () => {
    clearPayerCatalogCache();
    qc.invalidateQueries({ queryKey: ["payer-catalog"] });
    qc.invalidateQueries({ queryKey: ["billable-payer-catalog"] });
    qc.invalidateQueries({ queryKey: ["catalog-enrollments"] });
  };

  // ---- add / edit ----
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [formError, setFormError] = useState<string | null>(null);

  const openEdit = (r: CatalogRow | null) => {
    setEditingId(r?.id ?? null);
    setFormError(null);
    setForm(r ? {
      payer_name: r.payer_name, oa_payer_id: r.oa_payer_id ?? "", payer_class: r.payer_class ?? "",
      claim_filing_indicator: r.claim_filing_indicator ?? "",
      filing_indicator_needs_confirmation: r.filing_indicator_needs_confirmation === true,
      is_class_default: r.is_class_default === true, aliases: (r.aliases ?? []).join(", "),
      enrollment_required: r.enrollment_required === true,
      timely_filing_days: r.timely_filing_days ? String(r.timely_filing_days) : "", is_active: r.is_active !== false,
    } : emptyForm);
    setSheetOpen(true);
  };

  const save = useMutation({
    mutationFn: async () => {
      const name = form.payer_name.trim();
      // The payer ID is stored exactly as typed (Office Ally: use it as listed).
      const payerId = form.oa_payer_id.trim();
      if (!name) throw new Error("Enter the payer name.");
      if (!payerId) throw new Error("Enter the Office Ally payer ID exactly as it appears on Office Ally's payer list.");
      if (form.is_class_default && (!form.payer_class || !form.claim_filing_indicator)) {
        throw new Error("A standard payer for a class needs both a class and a filing indicator.");
      }
      const days = form.timely_filing_days.trim() ? parseInt(form.timely_filing_days, 10) : null;
      if (days !== null && !(days > 0)) throw new Error("Timely filing days must be a positive number.");
      const payload = {
        payer_name: name, oa_payer_id: payerId,
        payer_class: form.payer_class || null,
        claim_filing_indicator: form.claim_filing_indicator || null,
        filing_indicator_needs_confirmation: !!form.claim_filing_indicator && form.filing_indicator_needs_confirmation,
        is_class_default: form.is_class_default,
        aliases: form.aliases.split(",").map((a) => a.trim()).filter(Boolean),
        enrollment_required: form.enrollment_required,
        timely_filing_days: days, is_active: form.is_active,
      };
      const table = (supabase as any).from("payer_catalog");
      const { data, error } = editingId
        ? await table.update(payload).eq("id", editingId).select("id")
        : await table.insert({ ...payload, source: "manual" }).select("id");
      if (error) {
        if (/one_default_per_class/.test(error.message)) throw new Error("Another active payer is already the standard payer for this class. Turn that one off first.");
        if (/id_name_key/.test(error.message)) throw new Error("A payer with this name and payer ID already exists.");
        throw new Error(error.message);
      }
      if (!data || data.length === 0) throw new Error("Nothing was saved. Reload and try again.");
    },
    onSuccess: () => { toast.success(editingId ? "Payer updated" : "Payer added"); setSheetOpen(false); refreshAll(); },
    onError: (e) => setFormError(errorText(e)),
  });

  // ---- import ----
  const [fileName, setFileName] = useState("");
  const [table, setTable] = useState<string[][]>([]);
  const [mapping, setMapping] = useState<PayerListMapping | null>(null);
  const [types, setTypes] = useState<string[]>([]);
  const [progress, setProgress] = useState<string | null>(null);
  const headers = table[0] ?? [];
  const dataRows = useMemo(() => table.slice(1), [table]);
  const allTypes = useMemo(() => (mapping ? distinctTransactionTypes(dataRows, mapping) : []), [dataRows, mapping]);
  const plan = useMemo(
    () => (mapping && mapping.name >= 0 && mapping.payerId >= 0 ? buildPayerImportPlan(dataRows, mapping, types) : null),
    [dataRows, mapping, types],
  );

  const onFile = async (file: File | undefined) => {
    setTable([]); setMapping(null); setTypes([]); setProgress(null); setFileName("");
    if (!file) return;
    if (file.size > 15 * 1024 * 1024) { toast.error("That file is too large (15 MB limit)."); return; }
    const rows = parseDelimited(await file.text());
    if (rows.length < 2) { toast.error("No rows found. Save the payer list as CSV and try again."); return; }
    const m = detectPayerListColumns(rows[0]);
    setFileName(file.name); setTable(rows); setMapping(m);
    setTypes(distinctTransactionTypes(rows.slice(1), m).filter(looksLikeProfessionalClaims));
  };

  const runImport = useMutation({
    mutationFn: async () => {
      if (!plan || plan.rows.length === 0) throw new Error("There is nothing to import.");
      let inserted = 0, updated = 0;
      const batches = chunk(plan.rows, 500);
      for (let i = 0; i < batches.length; i++) {
        setProgress(`Loading ${Math.min((i + 1) * 500, plan.rows.length)} of ${plan.rows.length}…`);
        const { data, error } = await (supabase as any).rpc("import_payer_catalog", { p_rows: batches[i] });
        if (error) throw new Error(`Stopped after ${inserted + updated} payers: ${error.message}`);
        inserted += Number(data?.inserted ?? 0); updated += Number(data?.updated ?? 0);
      }
      return { inserted, updated };
    },
    onSuccess: (r) => { setProgress(`Done: ${r.inserted} added, ${r.updated} already listed and refreshed.`); toast.success("Payer list imported"); refreshAll(); },
    onError: (e) => { setProgress(errorText(e)); toast.error(errorText(e)); refreshAll(); },
  });

  const columnSelect = (label: string, key: keyof PayerListMapping, optional = false) => mapping && (
    <div>
      <Label className="text-xs">{label}</Label>
      <Select value={mapping[key] >= 0 ? String(mapping[key]) : NONE}
        onValueChange={(v) => setMapping({ ...mapping, [key]: v === NONE ? -1 : parseInt(v, 10) })}>
        <SelectTrigger aria-label={label}><SelectValue /></SelectTrigger>
        <SelectContent>
          {optional && <SelectItem value={NONE}>Not in this file</SelectItem>}
          {!optional && mapping[key] < 0 && <SelectItem value={NONE}>Choose a column</SelectItem>}
          {headers.map((h, i) => <SelectItem key={i} value={String(i)}>{h.trim() || `Column ${i + 1}`}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  );

  const totalPages = Math.max(1, Math.ceil((list.data?.count ?? 0) / PAGE_SIZE));

  return (
    <CreatorLayout title="Payer Catalog">
      <div className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Shared payer list</CardTitle>
            <CardDescription>
              One list for every company. A payer can be billed once it has an Office Ally payer ID and a claim filing
              indicator. Customers never enter either value.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex flex-wrap items-end gap-3">
              <div className="flex-1 min-w-[220px]">
                <Label htmlFor="catalog-search" className="text-xs">Search by name or payer ID</Label>
                <Input id="catalog-search" value={q} onChange={(e) => setParam("q", e.target.value)} placeholder="Search payers" />
              </div>
              <div>
                <Label className="text-xs">Show</Label>
                <Select value={show} onValueChange={(v) => setParam("show", v === "all" ? "all" : "")}>
                  <SelectTrigger className="w-[190px]" aria-label="Show"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="billable">Set up for billing</SelectItem>
                    <SelectItem value="all">Every listed payer</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <Button size="sm" onClick={() => openEdit(null)}><Plus className="h-3.5 w-3.5 mr-1.5" />Add payer</Button>
            </div>

            {list.isError && <p className="text-sm text-destructive" role="alert">The payer list could not be loaded: {errorText(list.error)}</p>}
            <div className="rounded-lg border overflow-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-muted/50 text-left">
                    <th className="p-2 font-medium">Payer</th>
                    <th className="p-2 font-medium">Payer ID</th>
                    <th className="p-2 font-medium">Class</th>
                    <th className="p-2 font-medium">Filing indicator</th>
                    <th className="p-2 font-medium">Enrollment</th>
                    <th className="p-2 font-medium">Status</th>
                    <th className="p-2" />
                  </tr>
                </thead>
                <tbody>
                  {list.isLoading && <tr><td colSpan={7} className="p-6 text-center text-muted-foreground">Loading…</td></tr>}
                  {list.data?.rows.length === 0 && <tr><td colSpan={7} className="p-6 text-center text-muted-foreground">No payers match.</td></tr>}
                  {list.data?.rows.map((r) => {
                    const missing = catalogPayerMissing(r);
                    return (
                      <tr key={r.id} className="border-b last:border-0">
                        <td className="p-2 font-medium">
                          {r.payer_name}
                          {r.is_class_default && <Badge variant="outline" className="ml-2 text-[10px]">Standard</Badge>}
                        </td>
                        <td className="p-2 font-mono text-xs">{r.oa_payer_id}</td>
                        <td className="p-2 capitalize">{r.payer_class ?? "—"}</td>
                        <td className="p-2">
                          {r.claim_filing_indicator ?? "—"}
                          {r.filing_indicator_needs_confirmation && (
                            <Badge variant="outline" className="ml-2 text-[10px] border-[hsl(var(--status-yellow))]/50 text-[hsl(var(--status-yellow))]">Confirm with biller</Badge>
                          )}
                        </td>
                        <td className="p-2">{r.enrollment_required ? "Required" : "Not required"}</td>
                        <td className="p-2 text-xs">
                          {r.is_active === false ? <span className="text-muted-foreground">Inactive</span>
                            : missing.length === 0 ? <span className="text-[hsl(var(--status-green))] font-medium">Ready to bill</span>
                            : <span className="text-muted-foreground">Needs {missing.join(" and ")}</span>}
                        </td>
                        <td className="p-2 text-right">
                          <Button variant="ghost" size="sm" aria-label={`Edit ${r.payer_name}`} onClick={() => openEdit(r)}><Pencil className="h-3.5 w-3.5" /></Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>{list.data?.count ?? 0} payers</span>
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" disabled={page === 0} onClick={() => setParam("page", page > 1 ? String(page - 1) : "")}>Previous</Button>
                <span>Page {page + 1} of {totalPages}</span>
                <Button variant="outline" size="sm" disabled={page + 1 >= totalPages} onClick={() => setParam("page", String(page + 1))}>Next</Button>
              </div>
            </div>
          </CardContent>
        </Card>

        <CompanyEnrollments />
        <UnmatchedPayers />

        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2"><Upload className="h-4 w-4" />Import Office Ally's payer list</CardTitle>
            <CardDescription>
              Save Office Ally's payer list as a CSV file and choose it here. Payer IDs are loaded exactly as listed.
              The list has no filing indicator or class, so imported payers stay unbillable until you set both. Payers
              already set up keep their filing indicator, class and standard flag.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <Input type="file" accept=".csv,.txt,.tsv,text/csv" aria-label="Payer list file" onChange={(e) => onFile(e.target.files?.[0])} />
            {mapping && (
              <>
                <p className="text-xs text-muted-foreground">{fileName}: {dataRows.length} rows</p>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  {columnSelect("Payer name column", "name")}
                  {columnSelect("Payer ID column", "payerId")}
                  {columnSelect("Transaction type column", "transactionType", true)}
                  {columnSelect("Enrollment required column", "enrollment", true)}
                </div>
                {allTypes.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-xs font-medium">Transaction types to load (professional claims only)</p>
                    <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                      {allTypes.map((t) => (
                        <label key={t} className="flex items-center gap-1.5 text-xs">
                          <Checkbox checked={types.includes(t)}
                            onCheckedChange={(on) => setTypes(on ? [...types, t] : types.filter((x) => x !== t))} />
                          {t || "(blank)"}
                        </label>
                      ))}
                    </div>
                  </div>
                )}
                {plan ? (
                  <div className="rounded-md border p-3 text-xs space-y-0.5" data-testid="import-plan">
                    <p className="font-medium text-sm">{plan.rows.length} payers ready to load</p>
                    {plan.skippedOtherType > 0 && <p>{plan.skippedOtherType} rows left out: other transaction types</p>}
                    {plan.duplicates > 0 && <p>{plan.duplicates} repeated rows merged</p>}
                    {plan.skippedIncomplete > 0 && <p>{plan.skippedIncomplete} rows left out: missing or over-long name or payer ID</p>}
                    {plan.skippedUnknownEnrollment > 0 && (
                      <p className="text-[hsl(var(--status-yellow))]">{plan.skippedUnknownEnrollment} rows left out: the enrollment value was not recognised (expected yes/no)</p>
                    )}
                  </div>
                ) : <p className="text-xs text-destructive">Choose the payer name and payer ID columns.</p>}
                <div className="flex items-center gap-3">
                  <Button size="sm" disabled={!plan || plan.rows.length === 0 || runImport.isPending} onClick={() => runImport.mutate()}>
                    {runImport.isPending ? "Importing…" : "Import payers"}
                  </Button>
                  {progress && <span className="text-xs text-muted-foreground" role="status">{progress}</span>}
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>

      <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
        <SheetContent className="w-full sm:max-w-md overflow-y-auto">
          <SheetHeader><SheetTitle>{editingId ? "Edit payer" : "Add payer"}</SheetTitle></SheetHeader>
          <div className="space-y-4 mt-4">
            <div>
              <Label htmlFor="cp-name">Payer name *</Label>
              <Input id="cp-name" value={form.payer_name} onChange={(e) => { setFormError(null); setForm({ ...form, payer_name: e.target.value }); }} />
            </div>
            <div>
              <Label htmlFor="cp-id">Office Ally payer ID *</Label>
              <Input id="cp-id" value={form.oa_payer_id} autoComplete="off" onChange={(e) => { setFormError(null); setForm({ ...form, oa_payer_id: e.target.value }); }} />
              <p className="text-xs text-muted-foreground mt-1">Exactly as shown on Office Ally's payer list.</p>
            </div>
            <div>
              <Label>Payer class</Label>
              <Select value={form.payer_class || NONE} onValueChange={(v) => setForm({ ...form, payer_class: v === NONE ? "" : v })}>
                <SelectTrigger aria-label="Payer class"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>Not set</SelectItem>
                  {CLASSES.map((c) => <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Claim filing indicator</Label>
              <Select value={form.claim_filing_indicator || NONE} onValueChange={(v) => setForm({ ...form, claim_filing_indicator: v === NONE ? "" : v })}>
                <SelectTrigger aria-label="Claim filing indicator"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>Not set (cannot be billed)</SelectItem>
                  {CLAIM_FILING_INDICATORS.map((c) => <SelectItem key={c.code} value={c.code}>{c.code} · {c.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            {([
              ["filing_indicator_needs_confirmation", "Filing indicator needs biller confirmation"],
              ["is_class_default", "Standard payer for its class (used when no plan is chosen)"],
              ["enrollment_required", "Office Ally requires provider enrollment"],
              ["is_active", "Active"],
            ] as const).map(([key, label]) => (
              <div key={key} className="flex items-center justify-between gap-3">
                <Label htmlFor={`cp-${key}`} className="font-normal">{label}</Label>
                <Switch id={`cp-${key}`} checked={form[key]} onCheckedChange={(v) => { setFormError(null); setForm({ ...form, [key]: v }); }} />
              </div>
            ))}
            <div>
              <Label htmlFor="cp-aliases">Also known as</Label>
              <Input id="cp-aliases" value={form.aliases} onChange={(e) => setForm({ ...form, aliases: e.target.value })} placeholder="Other names, separated by commas" />
            </div>
            <div>
              <Label htmlFor="cp-days">Timely filing (days)</Label>
              <Input id="cp-days" type="number" value={form.timely_filing_days} onChange={(e) => setForm({ ...form, timely_filing_days: e.target.value })} />
            </div>
            {formError && <p className="text-xs text-destructive" role="alert">{formError}</p>}
            <Button className="w-full" disabled={save.isPending} onClick={() => save.mutate()}>
              {save.isPending ? "Saving…" : editingId ? "Update payer" : "Add payer"}
            </Button>
          </div>
        </SheetContent>
      </Sheet>
    </CreatorLayout>
  );
}

/** Per-company enrollment with catalog payers. Creator-edited; companies see it read-only. */
function CompanyEnrollments() {
  const qc = useQueryClient();
  const [companyId, setCompanyId] = useState("");
  const companies = useQuery({
    queryKey: ["catalog-companies"],
    queryFn: async () => {
      const { data, error } = await supabase.from("companies").select("id, name").is("deleted_at", null).order("name");
      if (error) throw new Error(error.message);
      return data ?? [];
    },
  });
  const catalog = useQuery({
    queryKey: ["billable-payer-catalog"],
    queryFn: async () => {
      const r = await loadBillablePayerCatalog();
      if (!r.ok) throw new Error("The payer list could not be loaded.");
      return r.rows;
    },
  });
  const enrollments = useQuery({
    queryKey: ["catalog-enrollments", companyId],
    enabled: !!companyId,
    queryFn: async () => {
      const { data, error } = await (supabase as any).from("customer_payer_enrollments")
        .select("catalog_payer_id, edi_enrolled, era_enrolled, eft_enrolled")
        .eq("company_id", companyId).not("catalog_payer_id", "is", null);
      if (error) throw new Error(error.message);
      return (data ?? []) as Array<{ catalog_payer_id: string; edi_enrolled: boolean; era_enrolled: boolean; eft_enrolled: boolean }>;
    },
  });
  const byPayer = new Map((enrollments.data ?? []).map((e) => [e.catalog_payer_id, e]));
  const rows = (catalog.data ?? []).filter((r) => r.enrollment_required === true || byPayer.has(r.id));

  const toggle = useMutation({
    mutationFn: async (v: { payerId: string; key: "edi" | "era" | "eft"; on: boolean }) => {
      const current = byPayer.get(v.payerId);
      const payload: Record<string, unknown> = {
        company_id: companyId, catalog_payer_id: v.payerId,
        edi_enrolled: current?.edi_enrolled ?? false, era_enrolled: current?.era_enrolled ?? false, eft_enrolled: current?.eft_enrolled ?? false,
        [`${v.key}_enrolled`]: v.on, [`${v.key}_enrolled_at`]: v.on ? new Date().toISOString() : null,
      };
      const { data, error } = await (supabase as any).from("customer_payer_enrollments")
        .upsert(payload, { onConflict: "company_id,catalog_payer_id" }).select("id");
      if (error) throw new Error(error.message);
      if (!data || data.length === 0) throw new Error("Nothing was saved. Reload and try again.");
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["catalog-enrollments", companyId] }),
    onError: (e) => toast.error(errorText(e)),
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Company enrollment</CardTitle>
        <CardDescription>
          Enrollment is per company and per payer. Record it here once the payer approves it; the company sees the
          status read-only and gets a warning, not a hold, on claims to an enrollment-required payer.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <Select value={companyId} onValueChange={setCompanyId}>
          <SelectTrigger className="max-w-sm" aria-label="Company"><SelectValue placeholder="Choose a company" /></SelectTrigger>
          <SelectContent>{(companies.data ?? []).map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
        </Select>
        {(companies.isError || catalog.isError || enrollments.isError) && (
          <p className="text-sm text-destructive" role="alert">Enrollment could not be loaded. Reload and try again.</p>
        )}
        {companyId && !enrollments.isLoading && !enrollments.isError && (
          rows.length === 0 ? <p className="text-sm text-muted-foreground">No enrollment-required payers are set up for billing.</p> : (
            <div className="rounded-lg border overflow-auto">
              <table className="w-full text-sm">
                <thead><tr className="border-b bg-muted/50 text-left">
                  <th className="p-2 font-medium">Payer</th>
                  <th className="p-2 font-medium">Claims (EDI)</th>
                  <th className="p-2 font-medium">Remittance (ERA)</th>
                  <th className="p-2 font-medium">Deposit (EFT)</th>
                </tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id} className="border-b last:border-0">
                      <td className="p-2 font-medium">{r.payer_name}</td>
                      {(["edi", "era", "eft"] as const).map((k) => (
                        <td key={k} className="p-2">
                          <Switch aria-label={`${r.payer_name} ${k.toUpperCase()} enrolled`} disabled={toggle.isPending}
                            checked={!!byPayer.get(r.id)?.[`${k}_enrolled`]}
                            onCheckedChange={(on) => toggle.mutate({ payerId: r.id, key: k, on })} />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        )}
      </CardContent>
    </Card>
  );
}

/** Payers that unsent claims ask for but the shared list cannot bill yet. Names and counts only. */
function UnmatchedPayers() {
  const check = useQuery({
    queryKey: ["catalog-unmatched"],
    enabled: false,
    queryFn: async () => {
      const [catalog, claims] = await Promise.all([
        loadBillablePayerCatalog(),
        (supabase as any).from("claim_records")
          .select("id, catalog_payer_id, payer_name, payer_type")
          .is("submitted_at", null)
          .in("status", ["needs_review", "ready_to_bill", "needs_correction", "pending", "blocked_payer_mapping"])
          .order("id", { ascending: true }).limit(1000),
      ]);
      if (!catalog.ok) throw new Error("The payer list could not be loaded.");
      if (claims.error) throw new Error(claims.error.message);
      const counts = new Map<string, number>();
      for (const c of (claims.data ?? []) as any[]) {
        const r = resolvePayerFromCatalog(catalog.rows, c);
        if (r.ok === true || r.reason === "missing_inputs") continue;
        const label = r.reason === "plan_required" || r.reason === "ambiguous_payer_type"
          ? `${payerDisplayLabel(null, r.payer_class)}: no plan chosen on the patient chart`
          : r.row?.payer_name ?? payerDisplayLabel(c.payer_name, c.payer_type);
        counts.set(label, (counts.get(label) ?? 0) + 1);
      }
      return { checked: (claims.data ?? []).length, items: [...counts.entries()].sort((a, b) => b[1] - a[1]) };
    },
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Claims waiting on the payer list</CardTitle>
        <CardDescription>Checks unsent claims across all companies (up to 1,000) for payers the shared list cannot bill yet.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        <Button size="sm" variant="outline" disabled={check.isFetching} onClick={() => check.refetch()}>
          {check.isFetching ? "Checking…" : "Check unsent claims"}
        </Button>
        {check.isError && <p className="text-sm text-destructive" role="alert">{errorText(check.error)}</p>}
        {check.data && (check.data.items.length === 0
          ? <p className="text-sm text-muted-foreground">All {check.data.checked} unsent claims resolve to a billable payer.</p>
          : <ul className="text-sm space-y-0.5">{check.data.items.map(([label, n]) => <li key={label}>{label} · {n} claim{n === 1 ? "" : "s"}</li>)}</ul>)}
      </CardContent>
    </Card>
  );
}
