/**
 * Loads which patients / trips have an uploaded PCS document, for the
 * signed-PCS readiness rule. Company-scoped; reads only ids and upload
 * timestamps (never file names). Returns null when the read fails so callers
 * report "could not verify" instead of treating the document as present.
 */
import { supabase } from "@/integrations/supabase/client";
import type { PcsDocumentIndex } from "@/lib/pcs-document";

const ID_CHUNK = 100;
const PAGE = 1000;

export async function loadPcsDocumentIndex(
  companyId: string | null | undefined,
  recordIds: (string | null | undefined)[],
): Promise<PcsDocumentIndex | null> {
  const index: PcsDocumentIndex = new Map();
  const ids = [...new Set(recordIds.filter(Boolean) as string[])];
  if (!ids.length) return index;
  if (!companyId) return null;
  try {
    for (let i = 0; i < ids.length; i += ID_CHUNK) {
      const chunk = ids.slice(i, i + ID_CHUNK);
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await supabase
          .from("document_attachments" as any)
          .select("id, record_id, created_at")
          .eq("company_id", companyId)
          .eq("document_type", "pcs")
          .in("record_id", chunk)
          .order("id", { ascending: true })
          .range(from, from + PAGE - 1);
        if (error) return null;
        const rows = (data ?? []) as any[];
        for (const r of rows) {
          const list = index.get(r.record_id) ?? [];
          list.push(String(r.created_at ?? "").slice(0, 10));
          index.set(r.record_id, list);
        }
        if (rows.length < PAGE) break;
      }
    }
    return index;
  } catch {
    return null;
  }
}
