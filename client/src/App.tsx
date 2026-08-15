import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/NotFound";
import { lazy, Suspense } from "react";
import { Route, Switch } from "wouter";
import ErrorBoundary from "./components/ErrorBoundary";
import { ThemeProvider } from "./contexts/ThemeContext";
import Home from "./pages/Home";
import DashboardLayout from "./components/DashboardLayout";

const Dashboard = lazy(() => import("./pages/Dashboard"));
const ReturnDetail = lazy(() => import("./pages/ReturnDetail"));
const Onboarding = lazy(() => import("./pages/Onboarding"));
const PilotReport = lazy(() => import("./pages/PilotReport"));
const Integrations = lazy(() => import("./pages/Integrations"));
const Team = lazy(() => import("./pages/Team"));
const FraudRules = lazy(() => import("./pages/FraudRules"));
const AuditLogs = lazy(() => import("./pages/AuditLogs"));
const AcceptInvite = lazy(() => import("./pages/AcceptInvite"));

function RouteFallback() {
  return <div className="workspace-page flex min-h-[40vh] items-center justify-center text-sm text-muted-foreground" role="status">Chargement de l’espace…</div>;
}

function Workspace({ children }: { children: React.ReactNode }) {
  return <DashboardLayout><Suspense fallback={<RouteFallback />}>{children}</Suspense></DashboardLayout>;
}

function Router() {
  return (
    <Switch>
      <Route path="/" component={Home} />
      <Route path="/onboarding" component={Onboarding} />
      <Route path="/invite/:token">
        <Suspense fallback={<RouteFallback />}>
          <AcceptInvite />
        </Suspense>
      </Route>
      <Route path="/app">
        <Workspace><Dashboard /></Workspace>
      </Route>
      <Route path="/app/returns">
        <Workspace><Dashboard /></Workspace>
      </Route>
      <Route path="/app/integrations">
        <Workspace><Integrations /></Workspace>
      </Route>
      <Route path="/app/report">
        <Workspace><PilotReport /></Workspace>
      </Route>
      <Route path="/app/team">
        <Workspace><Team /></Workspace>
      </Route>
      <Route path="/app/rules">
        <Workspace><FraudRules /></Workspace>
      </Route>
      <Route path="/app/audit">
        <Workspace><AuditLogs /></Workspace>
      </Route>
      <Route path="/app/return/:id">
        {params => <Workspace><ReturnDetail id={Number(params.id)} /></Workspace>}
      </Route>
      <Route path="/404" component={NotFound} />
      <Route component={NotFound} />
    </Switch>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider defaultTheme="light">
        <TooltipProvider>
          <Toaster />
          <Router />
        </TooltipProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
