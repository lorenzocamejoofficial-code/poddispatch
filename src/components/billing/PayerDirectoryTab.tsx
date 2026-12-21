import { useEffect, useState, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Badge } from "@/components/ui/badge";
import { ExternalLink, Phone, Plus, Pencil } from "lucide-react";
import { toast } from "sonner";
import { NO_COMPANY } from "@/lib/company-scope";
import { loadBillablePayerCatalog } from "@/lib/payer-directory-lookup";
import type { CatalogPayerRow } from "@/lib/payer-catalog-core";

interface PayerEntry {
  id: string;
  payer_name: string;
  payer_type: string | null;
  phone_number: string | null;
  fax_number: string | null;
  claims_address: string | null;
  portal_url: string | null;
  timely_filing_days: number | null;
  notes: string | null;
}

interface EnrollmentRow {
  catalog_payer_id: string;
  era_enrolled: boolean;
  eft_enrolled: boolean;
  edi_enrolled: boolean;
}

const PAYER_TYPES = ["medicare", "medicaid", "facility", "commercial", "other"];

const emptyForm = {
  payer_name: "",
  payer_type: "other",
  phone_number: "",
  fax_number: "",
  claims_address: "",
  portal_url: "",
  timely_filing_days: "365",
  notes: "",
};

function EnrollmentBadges({ e, required }: { e: EnrollmentRow | undefined; required: boolean }) {
  if (!required && !e) return <span className="text-xs text-muted-foreground">Not required</span>;
  const cell = (label: string, on: boolean) => (
    <span
      className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-semibold border ${
        on
          ? "border-[hsl(var(--status-green))]/40 bg-[hsl(var(--status-green))]/10 text-[hsl(var(--status-green))]"
          : "border-muted-foreground/20 bg-muted/40 text-muted-foreground"
      }`}
    >
      {label} {on ? "enrolled" : "not confirmed"}
    </span>
  );
  return (
    <div className="flex flex-wrap gap-1">
      {cell("Claims", !!e?.edi_enrolled)}
      {cell("ERA", !!e?.era_enrolled)}
      {cell("EFT", !!e?.eft_enrolled)}
    </div>
  );
}

export function PayerDirectoryTab() {
  const { activeCompanyId } = useAuth();
  const [payers, setPayers] = useState<PayerEntry[]>([]);
  const [catalog, setCatalog] = useState<CatalogPayerRow[]>([]);
  const [catalogFailed, setCatalogFailed] = useState(false);
  const [enrollments, setEnrollments] = useState<Record<string, EnrollmentRow>>({});
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);

  const fetchPayers = useCallback(async () => {
    if (!activeCompanyId) return;
    const [{ data: pd }, { data: en }, shared] = await Promise.all([
      supabase.from("payer_directory").select("*").eq("company_id", activeCompanyId ?? NO_COMPANY).order("payer_name"),
      supabase.from("customer_payer_enrollments" as any)
        .select("catalog_payer_id, era_enrolled, eft_enrolled, edi_enrolled")
        .eq("company_id", activeCompanyId ?? NO_COMPANY).not("catalog_payer_id", "is", null),
      loadBillablePayerCatalog(),
    ]);
    setPayers((pd as any[]) ?? []);
    setCatalog(shared.rows);
    setCatalogFailed(!shared.ok);
    const map: Record<string, EnrollmentRow> = {};
    for (const r of (en as any[]) ?? []) map[r.catalog_payer_id] = r as EnrollmentRow;
    setEnrollments(map);
    setLoading(false);
  }, [activeCompanyId]);

  useEffect(() => { fetchPayers(); }, [fetchPayers]);

  const openAdd = () => {
    setEditingId(null);
    setForm(emptyForm);
    setSheetOpen(true);
  };

  const openEdit = (p: PayerEntry) => {
    setEditingId(p.id);
    setForm({
      payer_name: p.payer_name,
      payer_type: p.payer_type ?? "other",
      phone_number: p.phone_number ?? "",
      fax_number: p.fax_number ?? "",
      claims_address: p.claims_address ?? "",
      portal_url: p.portal_url ?? "",
      timely_filing_days: String(p.timely_filing_days ?? 365),
      notes: p.notes ?? "",
    });
    setSheetOpen(true);
  };

  const handleSave = async () => {
    if (!activeCompanyId || !form.payer_name.trim()) return;
    setSaving(true);

    // Contact details only. Payer IDs and filing indicators live in the
    // shared payer list and are never entered per company.
    const payload: any = {
      company_id: activeCompanyId,
      payer_name: form.payer_name.trim(),
      payer_type: form.payer_type,
      phone_number: form.phone_number.trim() || null,
      fax_number: form.fax_number.trim() || null,
      claims_address: form.claims_address.trim() || null,
      portal_url: form.portal_url.trim() || null,
      timely_filing_days: parseInt(form.timely_filing_days) || 365,
      notes: form.notes.trim() || null,
    };

    const { data: saved, error } = editingId
      ? await supabase.from("payer_directory").update(payload).eq("id", editingId).eq("company_id", activeCompanyId).select("id")
      : await supabase.from("payer_directory").insert(payload).select("id");
    if (error || !saved || saved.length === 0) {
      toast.error(editingId ? "Failed to update" : "Failed to add payer contact");
      setSaving(false);
      return;
    }

    toast.success(editingId ? "Payer contact updated" : "Payer contact added");
    setSaving(false);
    setSheetOpen(false);
    fetchPayers();
  };

  if (loading) return <div className="py-8 text-center text-muted-foreground">Loading payer directory…</div>;

  const term = search.trim().toLowerCase();
  const shownCatalog = term
    ? catalog.filter((r) => r.payer_name.toLowerCase().includes(term) || String(r.oa_payer_id ?? "").toLowerCase().includes(term))
    : catalog;

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">Payers you can bill</h2>
            <p className="text-xs text-muted-foreground max-w-2xl">
              PodDispatch maintains this list and its electronic billing details for every company, so there is nothing
              to set up here. If a payer you bill is missing, contact PodDispatch support. Enrollment status is updated
              by PodDispatch once the payer approves your enrollment.
            </p>
          </div>
          <Input className="max-w-xs" aria-label="Search payers" placeholder="Search payers" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        {catalogFailed && <p className="text-sm text-destructive" role="alert">The payer list could not be loaded. Reload the page and try again.</p>}
        <div className="rounded-lg border bg-card overflow-auto max-h-[420px]">
          <table className="w-full text-sm" data-testid="shared-payer-list">
            <thead className="sticky top-0">
              <tr className="border-b bg-muted">
                <th className="text-left p-3 font-medium">Payer</th>
                <th className="text-left p-3 font-medium">Type</th>
                <th className="text-left p-3 font-medium">Payer ID</th>
                <th className="text-left p-3 font-medium">Filing indicator</th>
                <th className="text-left p-3 font-medium">Your enrollment</th>
              </tr>
            </thead>
            <tbody>
              {shownCatalog.length === 0 && !catalogFailed && (
                <tr><td colSpan={5} className="text-center py-8 text-muted-foreground">No payers match.</td></tr>
              )}
              {shownCatalog.map((r) => (
                <tr key={r.id} className="border-b last:border-0">
                  <td className="p-3 font-medium">
                    {r.payer_name}
                    {r.is_class_default && <Badge variant="outline" className="ml-2 text-[10px]">Standard</Badge>}
                  </td>
                  <td className="p-3 capitalize">{r.payer_class ?? "—"}</td>
                  <td className="p-3 font-mono text-xs">{r.oa_payer_id}</td>
                  <td className="p-3">
                    {r.claim_filing_indicator}
                    {r.filing_indicator_needs_confirmation && (
                      <Badge variant="outline" className="ml-2 text-[10px] border-[hsl(var(--status-yellow))]/50 text-[hsl(var(--status-yellow))]">Confirm with biller</Badge>
                    )}
                  </td>
                  <td className="p-3"><EnrollmentBadges e={enrollments[r.id]} required={r.enrollment_required === true} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold">Your payer contacts</h2>
          <p className="text-xs text-muted-foreground">Phone numbers, portals and timely-filing limits your team keeps for follow-up.</p>
        </div>
        <Button size="sm" onClick={openAdd}><Plus className="h-3.5 w-3.5 mr-1.5" />Add contact</Button>
      </div>

      <div className="rounded-lg border bg-card overflow-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b bg-muted/50">
              <th className="text-left p-3 font-medium">Payer Name</th>
              <th className="text-left p-3 font-medium">Type</th>
              <th className="text-left p-3 font-medium">Phone</th>
              <th className="text-left p-3 font-medium">Portal</th>
              <th className="text-right p-3 font-medium">Timely Filing</th>
              <th className="text-right p-3 font-medium">Actions</th>
            </tr>
          </thead>
          <tbody>
            {payers.length === 0 && (
              <tr><td colSpan={6} className="text-center py-10 text-muted-foreground">No payer contacts yet. They are optional.</td></tr>
            )}
            {payers.map(p => (
              <tr key={p.id} className="border-b hover:bg-muted/30 transition-colors">
                <td className="p-3 font-medium">{p.payer_name}</td>
                <td className="p-3">
                  <Badge variant="outline" className="text-xs capitalize">{p.payer_type ?? "—"}</Badge>
                </td>
                <td className="p-3">
                  {p.phone_number ? (
                    <a href={`tel:${p.phone_number}`} className="text-primary hover:underline inline-flex items-center gap-1">
                      <Phone className="h-3 w-3" />{p.phone_number}
                    </a>
                  ) : "—"}
                </td>
                <td className="p-3">
                  {p.portal_url ? (
                    <a href={p.portal_url} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline inline-flex items-center gap-1">
                      <ExternalLink className="h-3 w-3" />Portal
                    </a>
                  ) : "—"}
                </td>
                <td className="p-3 text-right">{p.timely_filing_days ?? 365} days</td>
                <td className="p-3 text-right">
                  <Button variant="ghost" size="sm" aria-label={`Edit ${p.payer_name}`} onClick={() => openEdit(p)}>
                    <Pencil className="h-3.5 w-3.5" />
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Add/Edit Sheet */}
      <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
        <SheetContent className="w-full sm:max-w-md overflow-y-auto">
          <SheetHeader>
            <SheetTitle>{editingId ? "Edit payer contact" : "Add payer contact"}</SheetTitle>
          </SheetHeader>
          <div className="space-y-4 mt-4">
            <div>
              <Label>Payer Name *</Label>
              <Input value={form.payer_name} onChange={e => setForm(f => ({ ...f, payer_name: e.target.value }))} />
            </div>
            <div>
              <Label>Payer Type</Label>
              <Select value={form.payer_type} onValueChange={v => setForm(f => ({ ...f, payer_type: v }))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {PAYER_TYPES.map(t => <SelectItem key={t} value={t} className="capitalize">{t}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Phone Number</Label>
              <Input value={form.phone_number} onChange={e => setForm(f => ({ ...f, phone_number: e.target.value }))} placeholder="1-800-..." />
            </div>
            <div>
              <Label>Fax Number</Label>
              <Input value={form.fax_number} onChange={e => setForm(f => ({ ...f, fax_number: e.target.value }))} />
            </div>
            <div>
              <Label>Claims Address</Label>
              <Textarea value={form.claims_address} onChange={e => setForm(f => ({ ...f, claims_address: e.target.value }))} className="min-h-[60px]" />
            </div>
            <div>
              <Label>Portal URL</Label>
              <Input value={form.portal_url} onChange={e => setForm(f => ({ ...f, portal_url: e.target.value }))} placeholder="https://..." />
            </div>
            <div>
              <Label>Timely Filing (days)</Label>
              <Input type="number" value={form.timely_filing_days} onChange={e => setForm(f => ({ ...f, timely_filing_days: e.target.value }))} />
            </div>
            <div>
              <Label>Notes</Label>
              <Textarea value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} className="min-h-[60px]" />
            </div>

            <Button className="w-full" disabled={!form.payer_name.trim() || saving} onClick={handleSave}>
              {saving ? "Saving…" : editingId ? "Update contact" : "Add contact"}
            </Button>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}

/* Reusable lookup component for AR detail panel */
export function PayerContactLookup({ payerType, payerName }: { payerType: string | null; payerName: string | null }) {
  const { activeCompanyId } = useAuth();
  const [entry, setEntry] = useState<PayerEntry | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!activeCompanyId) return;
    (async () => {
      // Try payer_type match first
      if (payerType) {
        const { data } = await supabase
          .from("payer_directory")
          .select("*")
          .eq("company_id", activeCompanyId)
          .eq("payer_type", payerType.toLowerCase())
          .limit(1)
          .maybeSingle();
        if (data) { setEntry(data as any); setLoaded(true); return; }
      }
      // Fallback: payer_name match
      if (payerName) {
        const { data } = await supabase
          .from("payer_directory")
          .select("*")
          .eq("company_id", activeCompanyId)
          .ilike("payer_name", payerName)
          .limit(1)
          .maybeSingle();
        if (data) { setEntry(data as any); setLoaded(true); return; }
      }
      setLoaded(true);
    })();
  }, [activeCompanyId, payerType, payerName]);

  if (!loaded) return null;

  if (!entry) {
    return (
      <div className="text-xs text-muted-foreground">
        No contact on file · <a href="/billing?tab=payer-directory" className="text-primary hover:underline">Add a payer contact</a>
      </div>
    );
  }

  return (
    <div className="rounded-md bg-muted/50 p-3 text-sm space-y-1.5">
      <p className="font-medium">{entry.payer_name}</p>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
        {entry.phone_number && (
          <a href={`tel:${entry.phone_number}`} className="text-primary hover:underline inline-flex items-center gap-1">
            <Phone className="h-3 w-3" />{entry.phone_number}
          </a>
        )}
        {entry.portal_url && (
          <a href={entry.portal_url} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline inline-flex items-center gap-1">
            <ExternalLink className="h-3 w-3" />Portal
          </a>
        )}
        {entry.timely_filing_days && (
          <span className="text-muted-foreground">Filing limit: {entry.timely_filing_days} days</span>
        )}
      </div>
    </div>
  );
}
