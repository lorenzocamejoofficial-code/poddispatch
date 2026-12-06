/**
 * RSNAT prior-authorization request packet (PDF) for HUMAN submission by fax
 * or the MAC's portal. No electronic submission happens here. The packet lists
 * what is on file; supporting medical records must be attached by the biller.
 * Generated in the browser and downloaded — no PHI is logged or uploaded.
 */
import jsPDF from "jspdf";

export interface PaPacketData {
  patient: { name: string; dob: string | null; memberId: string | null; address: string | null };
  supplier: { name: string; npi: string | null; address: string | null; stateLicense: string | null };
  requestor: { name: string | null; npi: string | null };
  pcs: { onFile: boolean; signedDate: string | null; physicianName: string | null; physicianNpi: string | null };
  request: { requestedRoundTrips: number | null; windowStart: string | null; windowEnd: string | null; transportKind: string | null };
  checklist: { label: string; satisfied: boolean }[];
  generatedOn: string;
}

export function buildPaPacketPdf(d: PaPacketData): jsPDF {
  const doc = new jsPDF({ unit: "pt", format: "letter" });
  let y = 56;
  const line = (label: string, value: string | null | undefined) => {
    doc.setFont("helvetica", "bold").text(label, 56, y);
    doc.setFont("helvetica", "normal").text(String(value || "—"), 220, y);
    y += 18;
  };
  const head = (t: string) => { y += 8; doc.setFontSize(12).setFont("helvetica", "bold").text(t, 56, y); doc.setFontSize(10); y += 18; };
  doc.setFontSize(16).setFont("helvetica", "bold").text("Prior Authorization Request — Repetitive Scheduled Non-Emergent Ambulance", 56, y, { maxWidth: 500 });
  y += 36; doc.setFontSize(10);
  head("Beneficiary");
  line("Name", d.patient.name); line("Date of birth", d.patient.dob); line("Medicare ID (MBI)", d.patient.memberId); line("Address", d.patient.address);
  head("Ambulance supplier");
  line("Name", d.supplier.name); line("NPI", d.supplier.npi); line("Address", d.supplier.address); line("State license", d.supplier.stateLicense);
  head("Certifying practitioner / requestor");
  line("Name", d.requestor.name); line("NPI", d.requestor.npi);
  head("Request");
  line("Transport", d.request.transportKind); line("Round trips requested", d.request.requestedRoundTrips?.toString() ?? null);
  line("Requested start", d.request.windowStart); line("Requested end", d.request.windowEnd);
  head("Physician Certification Statement");
  line("On file", d.pcs.onFile ? "Yes" : "No"); line("Signed date", d.pcs.signedDate); line("Physician", d.pcs.physicianName); line("Physician NPI", d.pcs.physicianNpi);
  head("Supporting documents (biller checklist)");
  if (!d.checklist.length) { doc.text("No checklist configured. Attach PCS and supporting medical records.", 56, y); y += 18; }
  for (const c of d.checklist) { doc.text(`${c.satisfied ? "[x]" : "[ ]"} ${c.label}`, 56, y); y += 16; }
  y += 12;
  doc.setFontSize(9).setTextColor(110).text(`Generated ${d.generatedOn}. Attach the signed PCS and medical records before faxing or uploading.`, 56, y, { maxWidth: 500 });
  return doc;
}
