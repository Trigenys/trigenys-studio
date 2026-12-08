import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router";
import { useMe } from "./api/queries";
import { Shell } from "./components/Shell";
import { ErrorState, Loading } from "./components/States";
import { AlertsPage } from "./pages/Alerts";
import { BriefingPage } from "./pages/Briefing";
import { BrandKitsPage } from "./pages/BrandKits";
import { CalendarPage } from "./pages/Calendar";
import { DashboardPage } from "./pages/Dashboard";
import { DocumentsPage } from "./pages/Documents";
import { EditorialSeriesPage } from "./pages/EditorialSeries";
import { ImportsPage } from "./pages/Imports";
import { LoginPage } from "./pages/Login";
import { NewTaskPage } from "./pages/NewTask";
import { ReportingPage } from "./pages/Reporting";
import { OrganisationPage } from "./pages/Organisation";
import { GovernancePage } from "./pages/Governance";
import { InboxPage } from "./pages/Inbox";
import { TeamPage } from "./pages/Team";
import { RoadmapsPage } from "./pages/Roadmaps";
import { AiOperationsPage } from "./pages/AiOperations";
import { AutomationsPage } from "./pages/Automations";
import { SocialAccountsPage } from "./pages/SocialAccounts";
import { TaskPage } from "./pages/TaskPage";
import { SettingsPage } from "./pages/Settings";
import { WatchPage } from "./pages/Watch";
import { PreferencesProvider } from "./theme/preferences";

const queryClient = new QueryClient({
  defaultOptions: { queries: { refetchOnWindowFocus: true, retry: 1 } },
});

// Everything behind the session: /me is the single source of truth for
// identity and grants; a 401 sends the visitor to the login page.
function Authenticated() {
  const me = useMe();
  const location = useLocation();
  if (me.isPending) return <Loading label="Ouverture de la session…" />;
  if (me.isError) {
    if (me.error.status === 401) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
    return <ErrorState error={me.error} retry={() => void me.refetch()} />;
  }
  return (
    <Shell me={me.data}>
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
        <Route path="governance" element={<GovernancePage me={me.data} />} />
        <Route path="tasks/new" element={<NewTaskPage me={me.data} />} />
        <Route path="tasks/:id" element={<TaskPage me={me.data} />} />
        <Route path="inbox" element={<InboxPage />} />
        <Route path="alerts" element={<AlertsPage me={me.data} />} />
        <Route path="roadmaps" element={<RoadmapsPage me={me.data} />} />
        <Route path="ai-ops" element={<AiOperationsPage me={me.data} />} />
        <Route path="automations" element={<AutomationsPage me={me.data} />} />
        <Route path="watch" element={<WatchPage me={me.data} />} />
        <Route path="documents" element={<DocumentsPage me={me.data} />} />
        <Route path="settings" element={<SettingsPage me={me.data} />} />
        <Route path=":view" element={<DashboardPage me={me.data} />} />
      </Routes>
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
            <Route path="/*" element={<Authenticated />} />
          </Routes>
        </BrowserRouter>
      </QueryClientProvider>
    </PreferencesProvider>
  );
}
