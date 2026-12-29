import { lazy, Suspense } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router";
import { useMe } from "./api/queries";
import { BootScreen, ErrorState } from "./components/States";
import { LoginPage } from "./pages/Login";
import { PreferencesProvider } from "./theme/preferences";

const Shell = lazy(() => import("./components/Shell").then((m) => ({ default: m.Shell })));
// Route pages load on demand so the sign-in screen ships without the whole workspace.
const AlertsPage = lazy(() => import("./pages/Alerts").then((m) => ({ default: m.AlertsPage })));
const BriefingPage = lazy(() => import("./pages/Briefing").then((m) => ({ default: m.BriefingPage })));
const BrandKitsPage = lazy(() => import("./pages/BrandKits").then((m) => ({ default: m.BrandKitsPage })));
const CalendarPage = lazy(() => import("./pages/Calendar").then((m) => ({ default: m.CalendarPage })));
const DashboardPage = lazy(() => import("./pages/Dashboard").then((m) => ({ default: m.DashboardPage })));
const DocumentsPage = lazy(() => import("./pages/Documents").then((m) => ({ default: m.DocumentsPage })));
const EditorialSeriesPage = lazy(() => import("./pages/EditorialSeries").then((m) => ({ default: m.EditorialSeriesPage })));
const ImportsPage = lazy(() => import("./pages/Imports").then((m) => ({ default: m.ImportsPage })));
const NewTaskPage = lazy(() => import("./pages/NewTask").then((m) => ({ default: m.NewTaskPage })));
const ReportingPage = lazy(() => import("./pages/Reporting").then((m) => ({ default: m.ReportingPage })));
const OrganisationPage = lazy(() => import("./pages/Organisation").then((m) => ({ default: m.OrganisationPage })));
const DecisionsPage = lazy(() => import("./pages/Decisions").then((m) => ({ default: m.DecisionsPage })));
const GovernancePage = lazy(() => import("./pages/Governance").then((m) => ({ default: m.GovernancePage })));
const InboxPage = lazy(() => import("./pages/Inbox").then((m) => ({ default: m.InboxPage })));
const TeamPage = lazy(() => import("./pages/Team").then((m) => ({ default: m.TeamPage })));
const RoadmapsPage = lazy(() => import("./pages/Roadmaps").then((m) => ({ default: m.RoadmapsPage })));
const AiOperationsPage = lazy(() => import("./pages/AiOperations").then((m) => ({ default: m.AiOperationsPage })));
const AutomationsPage = lazy(() => import("./pages/Automations").then((m) => ({ default: m.AutomationsPage })));
const SocialAccountsPage = lazy(() => import("./pages/SocialAccounts").then((m) => ({ default: m.SocialAccountsPage })));
const TaskPage = lazy(() => import("./pages/TaskPage").then((m) => ({ default: m.TaskPage })));
const SettingsPage = lazy(() => import("./pages/Settings").then((m) => ({ default: m.SettingsPage })));
const WatchPage = lazy(() => import("./pages/Watch").then((m) => ({ default: m.WatchPage })));
const EngineeringConsolePage = lazy(() => import("./pages/EngineeringConsole").then((m) => ({ default: m.EngineeringConsolePage })));
const DeliverablePage = lazy(() => import("./pages/Deliverables").then((m) => ({ default: m.DeliverablePage })));
const EvidencePage = lazy(() => import("./pages/EngineeringConsole").then((m) => ({ default: m.EvidencePage })));
const RndPage = lazy(() => import("./pages/Rnd").then((m) => ({ default: m.RndPage })));
const RndDossierPage = lazy(() => import("./pages/Rnd").then((m) => ({ default: m.RndDossierPage })));
const InfrastructurePage = lazy(() => import("./pages/EngineeringConsole").then((m) => ({ default: m.InfrastructurePage })));
const CrmPage = lazy(() => import("./pages/Commerce").then((m) => ({ default: m.CrmPage })));
const OpportunityPage = lazy(() => import("./pages/Commerce").then((m) => ({ default: m.OpportunityPage })));
const FinancePage = lazy(() => import("./pages/Commerce").then((m) => ({ default: m.FinancePage })));

const queryClient = new QueryClient({
  defaultOptions: { queries: { refetchOnWindowFocus: true, retry: 1 } },
});

// Everything behind the session: /me is the single source of truth for
// identity and grants; a 401 sends the visitor to the login page.
function Authenticated() {
  const me = useMe();
  const location = useLocation();
  if (me.isPending) return <BootScreen />;
  if (me.isError) {
    if (me.error.status === 401) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
    return <ErrorState error={me.error} retry={() => void me.refetch()} />;
  }
  return (
    <Shell me={me.data}>
      <Suspense fallback={<BootScreen />}>
      <Routes>
        <Route index element={<Navigate to="/today" replace />} />
        <Route path="briefing" element={<BriefingPage me={me.data} />} />
        <Route path="imports" element={<ImportsPage me={me.data} />} />
        <Route path="brand-kits" element={<BrandKitsPage me={me.data} />} />
        <Route path="calendar" element={<CalendarPage me={me.data} />} />
        <Route path="series" element={<EditorialSeriesPage me={me.data} />} />
        <Route path="reports" element={<ReportingPage me={me.data} />} />
        <Route path="social-accounts" element={<SocialAccountsPage me={me.data} />} />
        <Route path="organisation" element={<OrganisationPage me={me.data} />} />
          <Route path="team" element={<TeamPage me={me.data} />} />
        <Route path="decisions" element={<DecisionsPage />} />
        <Route path="governance" element={<GovernancePage me={me.data} />} />
        <Route path="tasks/new" element={<NewTaskPage me={me.data} />} />
        <Route path="tasks/:id" element={<TaskPage me={me.data} />} />
        <Route path="inbox" element={<InboxPage />} />
        <Route path="alerts" element={<AlertsPage me={me.data} />} />
        <Route path="roadmaps" element={<RoadmapsPage me={me.data} />} />
        <Route path="ai-ops" element={<AiOperationsPage me={me.data} />} />
        <Route path="automations" element={<AutomationsPage me={me.data} />} />
        <Route path="watch" element={<WatchPage me={me.data} />} />
        <Route path="engineering" element={<EngineeringConsolePage me={me.data} />} />
        <Route path="deliverables/:id" element={<DeliverablePage me={me.data} />} />
        <Route path="evidence" element={<EvidencePage />} />
        <Route path="rnd" element={<RndPage me={me.data} />} />
        <Route path="rnd/:id" element={<RndDossierPage me={me.data} />} />
        <Route path="infrastructure" element={<InfrastructurePage />} />
        <Route path="crm" element={<CrmPage />} />
        <Route path="crm/:id" element={<OpportunityPage />} />
        <Route path="finance" element={<FinancePage />} />
        <Route path="documents" element={<DocumentsPage me={me.data} />} />
        <Route path="settings" element={<SettingsPage me={me.data} />} />
        <Route path=":view" element={<DashboardPage me={me.data} />} />
      </Routes>
      </Suspense>
    </Shell>
  );
}

export default function App() {
  return (
    <PreferencesProvider>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter useTransitions={false}>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route
              path="/*"
              element={
                <Suspense fallback={<BootScreen />}>
                  <Authenticated />
                </Suspense>
              }
            />
          </Routes>
        </BrowserRouter>
      </QueryClientProvider>
    </PreferencesProvider>
  );
}
