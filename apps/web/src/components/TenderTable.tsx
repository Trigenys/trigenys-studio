import { TENDERS, formatXaf, type Tender } from "../api/demo";
import { formatDay, orMissing } from "./DemoKit";
import { DataTable, StatusBadge, type BadgeTone, type DataColumn } from "./ui";

const TENDER_STATUS: Record<Tender["status"], { label: string; tone: BadgeTone }> = {
  watching: { label: "En veille", tone: "neutral" },
  preparing: { label: "Réponse en préparation", tone: "warn" },
  submitted: { label: "Offre déposée", tone: "success" },
};
const COLUMNS: readonly DataColumn<Tender>[] = [
  { id: "id", header: "Référence", sortValue: (t) => t.id, render: (t) => <span className="demo-mono">{t.id}</span> },
  { id: "title", header: "Objet", sortValue: (t) => t.title, render: (t) => t.title },
  { id: "buyer", header: "Acheteur", sortValue: (t) => t.buyer, render: (t) => t.buyer },
  { id: "deadline", header: "Date limite", sortValue: (t) => t.deadline, render: (t) => formatDay(t.deadline) },
  { id: "amount", header: "Montant estimé", numeric: true, sortValue: (t) => t.amountXaf ?? -1, render: (t) => orMissing(formatXaf(t.amountXaf)) },
  { id: "status", header: "Statut", render: (t) => <StatusBadge tone={TENDER_STATUS[t.status].tone}>{TENDER_STATUS[t.status].label}</StatusBadge> },
];

/** Tenders, shared by the CRM and the watch. */
export function TenderTable() {
  return <DataTable ariaLabel="Appels d'offres" columns={COLUMNS} rows={TENDERS} rowKey={(t) => t.id} stackable />;
}
