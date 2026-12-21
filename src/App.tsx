import { useEffect, lazy, Suspense } from "react";
import { ONBOARDING_REACHABLE_PATHS, type OnboardingReachablePath } from "@/lib/onboarding-routes";
import { Toaster } from "@/components/ui/toaster";
import { toast } from "@/hooks/use-toast";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { UserThemeProvider } from "@/components/theme/UserThemeProvider";
import { BrowserRouter, Routes, Route, Navigate, useParams, useLocation, useNavigate } from "react-router-dom";
import { AuthProvider, useAuth } from "@/hooks/useAuth";
import { SchedulingProvider } from "@/hooks/useSchedulingStore";
import { SimulationSessionProvider } from "@/hooks/useSimulationSession";
import { HipaaAcknowledgmentGate } from "@/components/compliance/HipaaAcknowledgmentGate";
import { MfaEnrollmentGate } from "@/components/compliance/MfaEnrollmentGate";
// Eagerly load only what's needed for first paint on the public/auth path.
import Login from "./pages/Login";
import Index from "./pages/Index";
import NotFound from "./pages/NotFound";

// Each route is lazy-loaded, but we capture the importer so we can warm
// all chunks on idle right after auth resolves. That makes subsequent
// navigations feel instantaneous (no network round-trip on click).
const importers: Array<() => Promise<unknown>> = [];
function lazyRoute<T extends { default: React.ComponentType<any> }>(
  factory: () => Promise<T>,
) {
  importers.push(factory);
  return lazy(factory);
}
const DispatchBoard = lazyRoute(() => import("./pages/DispatchBoard"));
const Patients = lazyRoute(() => import("./pages/Patients"));
const Employees = lazyRoute(() => import("./pages/Employees"));
const TrucksCrews = lazyRoute(() => import("./pages/TrucksCrews"));
const Scheduling = lazyRoute(() => import("./pages/Scheduling"));
const AdminSettings = lazyRoute(() => import("./pages/AdminSettings"));
const CrewScheduleAdmin = lazyRoute(() => import("./pages/CrewScheduleAdmin"));
const DailyRunSheet = lazyRoute(() => import("./pages/DailyRunSheet"));
const TripsAndClinical = lazyRoute(() => import("./pages/TripsAndClinical"));
const BillingAndClaims = lazyRoute(() => import("./pages/BillingAndClaims"));
const ComplianceAndQA = lazyRoute(() => import("./pages/ComplianceAndQA"));
const FacilitiesPage = lazyRoute(() => import("./pages/FacilitiesPage"));
const ReportsAndMetrics = lazyRoute(() => import("./pages/ReportsAndMetrics"));
const MigrationOnboarding = lazyRoute(() => import("./pages/MigrationOnboarding"));
const SystemCreatorDashboard = lazyRoute(() => import("./pages/SystemCreatorDashboard"));
const CompanySignup = lazyRoute(() => import("./pages/CompanySignup"));
const PendingApproval = lazyRoute(() => import("./pages/PendingApproval"));
const CreatorConsole = lazyRoute(() => import("./pages/CreatorConsole"));
const CreatorCompanyDetail = lazyRoute(() => import("./pages/CreatorCompanyDetail"));
const CreatorSettings = lazyRoute(() => import("./pages/CreatorSettings"));
const SimulationLab = lazyRoute(() => import("./pages/SimulationLab"));
const CrewUIPreview = lazyRoute(() => import("./pages/CrewUIPreview"));
const OverrideMonitor = lazyRoute(() => import("./pages/OverrideMonitor"));
const EmailActivity = lazyRoute(() => import("./pages/EmailActivity"));
const AcceptInvite = lazyRoute(() => import("./pages/AcceptInvite"));
const CreateCompany = lazyRoute(() => import("./pages/CreateCompany"));
const AccountSettings = lazyRoute(() => import("./pages/AccountSettings"));
const ForgotPassword = lazyRoute(() => import("./pages/ForgotPassword"));
const ResetPassword = lazyRoute(() => import("./pages/ResetPassword"));
const ForgotEmail = lazyRoute(() => import("./pages/ForgotEmail"));
const CreatorRecovery = lazyRoute(() => import("./pages/CreatorRecovery"));
const SysRecovery = lazyRoute(() => import("./pages/SysRecovery"));
const SuspendedPage = lazyRoute(() => import("./pages/SuspendedPage"));
const CrewDashboard = lazyRoute(() => import("./pages/CrewDashboard"));
const PCRPage = lazyRoute(() => import("./pages/PCRPage"));
const CrewPatients = lazyRoute(() => import("./pages/crew/CrewPatients"));
const CrewSchedulePage = lazyRoute(() => import("./pages/crew/CrewSchedule"));
const CrewCertifications = lazyRoute(() => import("./pages/crew/CrewCertifications"));
const CertificationReviewQueue = lazyRoute(() => import("./pages/CertificationReviewQueue"));
const OnboardingWizard = lazyRoute(() => import("./pages/OnboardingWizard"));
const TrialExpired = lazyRoute(() => import("./pages/TrialExpired"));
const SubscriptionCanceled = lazyRoute(() => import("./pages/SubscriptionCanceled"));
const CompletePayment = lazyRoute(() => import("./pages/CompletePayment"));
const ChoosePlan = lazyRoute(() => import("./pages/ChoosePlan"));
const EDIExport = lazyRoute(() => import("./pages/EDIExport"));
const LegalPage = lazyRoute(() => import("./pages/LegalPage"));
const RemittanceImport = lazyRoute(() => import("./pages/RemittanceImport"));
const OwnerDashboard = lazyRoute(() => import("./pages/OwnerDashboard"));
const FleetMap = lazyRoute(() => import("./pages/FleetMap"));
const SelectCompany = lazyRoute(() => import("./pages/SelectCompany"));
const CrewInspectionChecklist = lazyRoute(() => import("./components/inspection/CrewInspectionChecklist"));
const CreatorPayerCatalog = lazyRoute(() => import("./pages/CreatorPayerCatalog"));
const CreatorPlaybook = lazyRoute(() => import("./pages/CreatorPlaybook"));
const CreatorNemsisCta = lazyRoute(() => import("./pages/CreatorNemsisCta"));
const CreatorNemsisDem1 = lazyRoute(() => import("./pages/CreatorNemsisDem1"));
const CreatorNemsisAgency = lazyRoute(() => import("./pages/CreatorNemsisAgency"));
const CreatorNemsisEms = lazyRoute(() => import("./pages/CreatorNemsisEms"));

/**
 * Warm route chunks gently after the app is fully idle. We only download
 * the JS (via <link rel="modulepreload">) instead of importing+executing
 * each module — executing every page module up-front runs their top-level
 * side effects (Supabase subscriptions, queries, context setup) and locks
 * up the main thread, which the user perceives as a UI freeze when
 * clicking around.
 */
function prefetchAllRoutes() {
  // Best-effort: rely on Vite's lazy() chunks being fetched on first nav.
  // No eager execution — keeps the main thread free and avoids freezes.
  void importers;
}
import { useCrewViewEligibility } from "./hooks/useCrewViewEligibility";
import { MaintenanceGate } from "./components/MaintenanceGate";

// Lightweight fallback shown while a route chunk is downloading. Stays
// visually consistent with the app's existing loading screens.
function RouteFallback() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background">
      <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
    </div>
  );
}

/** Wrapper that renders crew routes only if the user is truly cleared to ride
 * (public.crew_assignable: 3 approved, unexpired certifications).
 * Ineligible users are sent to /crew-certifications so they can complete them. */
function CrewRouteGate({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const { eligible, loading } = useCrewViewEligibility(user?.id ?? null);
  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
      </div>
    );
  }
  if (!eligible) return <Navigate to="/crew-certifications" replace />;
  return <>{children}</>;
}

/** Preserves the entrance selected before authentication. Login unmounts as
 * soon as the session appears, so the authenticated router must honor the
 * persisted query parameter instead of relying on Login's local state. */
function AuthenticatedLoginRedirect({ fallback }: { fallback: string }) {
  const location = useLocation();
  const queryMode = new URLSearchParams(location.search).get("mode");
  const storedMode = window.sessionStorage.getItem("poddispatch_login_mode");
  const crewMode = queryMode === "crew" || (!queryMode && storedMode === "crew");
  window.sessionStorage.removeItem("poddispatch_login_mode");
  return <Navigate to={crewMode ? "/crew-dashboard" : fallback} replace />;
}

// Token links redirect to login with crew mode when unauthenticated
function TokenLoginRedirect() {
  const { token } = useParams<{ token: string }>();
  return <Navigate to={`/login?mode=crew&token_redirect=${token}`} replace />;
}
// SandboxModeProvider and PreviewRoleProvider removed — no role-based view filtering
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5 * 60_000, // 5min — re-visited pages render instantly from cache
      gcTime: 30 * 60_000,
      refetchOnWindowFocus: false,
    },
  },
});

function SessionWarningBanner() {
  const { sessionWarning, signOut } = useAuth();
  if (!sessionWarning) return null;
  return (
    <div className="fixed top-0 left-0 right-0 z-[9999] flex items-center justify-between gap-4 bg-destructive px-4 py-2 text-sm text-destructive-foreground shadow-lg">
      <span>⚠️ Your session will expire in 5 minutes due to inactivity. Move your mouse or press a key to stay logged in.</span>
      <button
        onClick={signOut}
        className="rounded border border-destructive-foreground/40 px-3 py-1 text-xs font-medium hover:bg-destructive-foreground/10 transition-colors"
      >
        Sign Out Now
      </button>
    </div>
  );
}

/**
 * Watches for `?payment=success` (or `?payment=cancelled`) on any route and
 * surfaces a toast / banner to the user. Used by the Stripe checkout
 * success_url + cancel_url flow.
 */
function PaymentResultHandler() {
  const location = useLocation();
  const navigate = useNavigate();
  const { refreshOnboardingStatus } = useAuth();
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const result = params.get("payment");
    if (!result) return;
    if (result === "success") {
      toast({
        title: "Welcome to PodDispatch",
        description: "Your subscription is active.",
      });
      // Pull the latest onboarding_status (webhook flips it to `active`).
      refreshOnboardingStatus().catch(() => {});
      // Stripe redirects to /onboarding?payment=success after checkout.
      // The webhook flips the company gate to `active`; once auth state
      // refreshes, the wizard-completion gate will route the owner into
      // the Getting Started (Onboarding) wizard automatically.
      params.delete("payment");
      const cleanSearch = params.toString();
      navigate(
        { pathname: "/onboarding", search: cleanSearch ? `?${cleanSearch}` : "" },
        { replace: true },
      );
      return;
    } else if (result === "cancelled") {
      toast({
        title: "Checkout cancelled",
        description: "You can subscribe again whenever you're ready.",
        variant: "destructive",
      });
    }
    params.delete("payment");
    const search = params.toString();
    navigate(
      { pathname: location.pathname, search: search ? `?${search}` : "" },
      { replace: true },
    );
  }, [location.pathname, location.search, navigate]);
  return null;
}

/**
 * Pages reachable while the setup wizard is incomplete. The path list lives in
 * src/lib/onboarding-routes.ts (tested against the wizard's step buttons); the
 * Record type forces a page for every listed path.
 */
const ONBOARDING_PAGES: Record<OnboardingReachablePath, JSX.Element> = {
  "/patients": <Patients />,
  "/trucks": <TrucksCrews />,
  "/employees": <Employees />,
  "/facilities": <FacilitiesPage />,
  "/billing": <BillingAndClaims />,
  "/settings": <AdminSettings />,
};

function AppRoutes() {
  const { user, role, loading, membershipLoaded, isSystemCreator, onboardingStatus, activeCompanyId, subscriptionStatus, wizardCompleted, passwordRecoveryMode, needsCompanySelection } = useAuth();
  const location = useLocation();
  // Once auth has resolved, warm every route chunk in the background so
  // clicking a nav link feels instantaneous (no per-route network fetch).
  useEffect(() => {
    if (!loading) prefetchAllRoutes();
  }, [loading]);
  const isPasswordRecoveryFlow =
    passwordRecoveryMode ||
    location.pathname === "/reset-password" ||
    location.hash.includes("type=recovery") ||
    new URLSearchParams(location.search).get("type") === "recovery" ||
    new URLSearchParams(location.search).has("token_hash");

  // Show loading while auth session OR membership data is still resolving
  if (!isPasswordRecoveryFlow && (loading || (user && !membershipLoaded))) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
          <p className="text-sm text-muted-foreground">Loading your workspace...</p>
        </div>
      </div>
    );
  }

  // Password recovery must stay public/auth-agnostic. Recovery links create a
  // temporary session, so role-based routing would otherwise send creators to
  // /system or show the app 404 before they can set a new password.
  if (isPasswordRecoveryFlow) {
    return (
      <Routes>
        <Route path="*" element={<ResetPassword />} />
      </Routes>
    );
  }

  // Public routes (no auth)
  if (!user) {
    return (
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/signup" element={<CompanySignup />} />
        <Route path="/legal" element={<LegalPage />} />
        <Route path="/invite" element={<AcceptInvite />} />
        {/* Token links redirect to login with crew mode pre-selected */}
        <Route path="/crew/:token" element={<TokenLoginRedirect />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/forgot-email" element={<ForgotEmail />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/creator-recovery" element={<CreatorRecovery />} />
        <Route path="/sys-r/:slug" element={<SysRecovery />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }

  // Authenticated but no company membership — must create or accept invite
  if (!isSystemCreator && !activeCompanyId && !needsCompanySelection) {
    return (
      <Routes>
        <Route path="/create-company" element={<CreateCompany />} />
        <Route path="/invite" element={<AcceptInvite />} />
        <Route path="*" element={<Navigate to="/create-company" replace />} />
      </Routes>
    );
  }

  // Multi-membership user with no active company picked — gate to selector.
  if (!isSystemCreator && needsCompanySelection) {
    return (
      <Routes>
        <Route path="/select-company" element={<SelectCompany />} />
        <Route path="*" element={<Navigate to="/select-company" replace />} />
      </Routes>
    );
  }

  // Suspended — company exists but suspended
  if (!isSystemCreator && onboardingStatus === "suspended") {
    return (
      <Routes>
        <Route path="/suspended" element={<SuspendedPage />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="*" element={<Navigate to="/suspended" replace />} />
      </Routes>
    );
  }

  // Approved by admin but payment not yet completed — gate behind Stripe checkout.
  // Must come BEFORE the generic pending-approval gate below, otherwise
  // approved_pending_payment would be routed to /pending-approval.
  if (!isSystemCreator && onboardingStatus === "approved_pending_payment") {
    return (
      <Routes>
        <Route path="/complete-payment" element={<CompletePayment />} />
        <Route path="/choose-plan" element={<ChoosePlan />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="*" element={<Navigate to="/complete-payment" replace />} />
      </Routes>
    );
  }

  // Pending approval — company created but not yet activated
  if (!isSystemCreator && onboardingStatus && onboardingStatus !== "active") {
    return (
      <Routes>
        <Route path="/pending-approval" element={<PendingApproval />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="*" element={<Navigate to="/pending-approval" replace />} />
      </Routes>
    );
  }

  // Trial expired — block access for non-creators
  if (!isSystemCreator && subscriptionStatus === "trial_expired") {
    return (
      <Routes>
        <Route path="/trial-expired" element={<TrialExpired />} />
        <Route path="/choose-plan" element={<ChoosePlan />} />
        <Route path="*" element={<Navigate to="/trial-expired" replace />} />
      </Routes>
    );
  }

  // Fully cancelled — read-only landing with reactivate + data export contact
  if (!isSystemCreator && subscriptionStatus === "cancelled") {
    return (
      <Routes>
        <Route path="/subscription-cancelled" element={<SubscriptionCanceled />} />
        <Route path="/choose-plan" element={<ChoosePlan />} />
        <Route path="/legal" element={<LegalPage />} />
        <Route path="*" element={<Navigate to="/subscription-cancelled" replace />} />
      </Routes>
    );
  }

  // New owner hasn't completed wizard — force redirect (owner/admin only)
  if (!isSystemCreator && (role === "owner" || role === "creator") && wizardCompleted === false) {
    return (
      <SchedulingProvider>
        <Routes>
          <Route path="/onboarding" element={<OnboardingWizard />} />
          <Route path="/account" element={<AccountSettings />} />
          {/*
            Allow the production pages that the onboarding wizard links to.
            Without these, navigate("/patients") etc. from the wizard would
            hit the catch-all below and bounce back to /onboarding, making
            the "Go to ..." buttons appear broken. The wizard's focus
            listener auto-detects completion when the user returns.
            DO NOT remove these without also redesigning the wizard CTAs.
          */}
          {ONBOARDING_REACHABLE_PATHS.map((path) => (
            <Route key={path} path={path} element={ONBOARDING_PAGES[path]} />
          ))}
          <Route path="/legal" element={<LegalPage />} />
          <Route path="*" element={<Navigate to="/onboarding" replace />} />
        </Routes>
      </SchedulingProvider>
    );
  }

  // Newly approved companies route to migration first
  // (handled naturally — they have active status and land on "/" which is DispatchBoard)
  
  // System creator — full access to everything
  if (isSystemCreator) {
    return (
      <SchedulingProvider>
        <Routes>
          {/* Creator-specific pages (use CreatorLayout internally) */}
          <Route path="/system" element={<SystemCreatorDashboard />} />
          <Route path="/creator-console" element={<CreatorConsole />} />
          <Route path="/creator-console/:companyId" element={<CreatorCompanyDetail />} />
          <Route path="/creator-settings" element={<CreatorSettings />} />
          <Route path="/creator-playbook" element={<CreatorPlaybook />} />
          <Route path="/creator-payer-catalog" element={<CreatorPayerCatalog />} />
          <Route path="/creator-nemsis-cta" element={<CreatorNemsisCta />} />
          <Route path="/creator-nemsis-dem1" element={<CreatorNemsisDem1 />} />
          <Route path="/creator-nemsis-agency" element={<CreatorNemsisAgency />} />
          <Route path="/creator-nemsis-ems" element={<CreatorNemsisEms />} />
          <Route path="/simulation-lab" element={<SimulationLab />} />
          <Route path="/crew-preview" element={<CrewUIPreview />} />
          <Route path="/override-monitor" element={<OverrideMonitor />} />
          <Route path="/crew-dashboard" element={<CrewDashboard />} />
          <Route path="/admin/email-activity" element={<EmailActivity />} />
          <Route path="/crew-patients" element={<CrewPatients />} />
           <Route path="/pcr" element={<PCRPage />} />
           <Route path="/crew-checklist" element={<CrewInspectionChecklist />} />
           <Route path="/crew-certifications" element={<CrewCertifications />} />
          {/* App Simulation — all operational pages */}
          <Route path="/simulation" element={<DispatchBoard />} />
          <Route path="/dispatch" element={<DispatchBoard />} />
          <Route path="/scheduling" element={<Scheduling />} />
          <Route path="/crew-schedule" element={<CrewScheduleAdmin />} />
          <Route path="/crew/:token" element={<DailyRunSheet />} />
          <Route path="/patients" element={<Patients />} />
          <Route path="/trips" element={<TripsAndClinical />} />
          <Route path="/billing" element={<BillingAndClaims />} />
          <Route path="/edi-export" element={<EDIExport />} />
          <Route path="/remittance-import" element={<RemittanceImport />} />
            <Route path="/owner-dashboard" element={<OwnerDashboard />} />
            <Route path="/fleet-map" element={<FleetMap />} />
          <Route path="/my-schedule" element={<CrewSchedulePage />} />
          <Route path="/compliance" element={<ComplianceAndQA />} />
          <Route path="/facilities" element={<FacilitiesPage />} />
          <Route path="/reports" element={<ReportsAndMetrics />} />
          <Route path="/migration" element={<MigrationOnboarding />} />
          <Route path="/employees" element={<Employees />} />
          <Route path="/trucks" element={<TrucksCrews />} />
          <Route path="/settings" element={<AdminSettings />} />
          <Route path="/certification-queue" element={<CertificationReviewQueue />} />
          <Route path="/account" element={<AccountSettings />} />
          <Route path="/legal" element={<LegalPage />} />
          {/* Default: creator lands on System Dashboard */}
          <Route path="/" element={<Navigate to="/system" replace />} />
          <Route path="/login" element={<AuthenticatedLoginRedirect fallback="/system" />} />
          <Route path="/signup" element={<Navigate to="/system" replace />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </SchedulingProvider>
    );
  }

  // Pending approval route (available to all authenticated users)
  // The actual gating by onboarding_status will be checked in the individual pages

  // Crew role — mobile-only view
  if (role === "crew") {
    return (
      <HipaaAcknowledgmentGate>
        <Routes>
          <Route path="/" element={<CrewRouteGate><CrewDashboard /></CrewRouteGate>} />
          <Route path="/crew-dashboard" element={<CrewRouteGate><CrewDashboard /></CrewRouteGate>} />
          <Route path="/crew-patients" element={<CrewRouteGate><CrewPatients /></CrewRouteGate>} />
          <Route path="/my-schedule" element={<CrewRouteGate><CrewSchedulePage /></CrewRouteGate>} />
          <Route path="/crew-schedule" element={<Navigate to="/my-schedule" replace />} />
          <Route path="/pcr" element={<CrewRouteGate><PCRPage /></CrewRouteGate>} />
          <Route path="/crew-checklist" element={<CrewRouteGate><CrewInspectionChecklist /></CrewRouteGate>} />
          <Route path="/crew-certifications" element={<CrewCertifications />} />
          <Route path="/crew/:token" element={<DailyRunSheet />} />
          <Route path="/account" element={<AccountSettings />} />
          <Route path="/legal" element={<LegalPage />} />
           <Route path="/login" element={<AuthenticatedLoginRedirect fallback="/" />} />
          <Route path="/signup" element={<Navigate to="/" replace />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </HipaaAcknowledgmentGate>
    );
  }

  // Dispatcher role — dispatch + scheduling + trips + patients, no billing/reports/settings
  if (role === "dispatcher") {
    return (
      <HipaaAcknowledgmentGate>
        <MfaEnrollmentGate>
        <SchedulingProvider>
          <Routes>
            <Route path="/" element={<DispatchBoard />} />
            <Route path="/dispatch" element={<DispatchBoard />} />
            <Route path="/scheduling" element={<Scheduling />} />
            <Route path="/crew-schedule" element={<CrewScheduleAdmin />} />
            <Route path="/crew/:token" element={<DailyRunSheet />} />
            <Route path="/patients" element={<Patients />} />
            <Route path="/facilities" element={<FacilitiesPage />} />
            <Route path="/employees" element={<Employees />} />
            <Route path="/my-schedule" element={<CrewRouteGate><CrewSchedulePage /></CrewRouteGate>} />
            <Route path="/trucks" element={<TrucksCrews />} />
            <Route path="/migration" element={<MigrationOnboarding />} />
            <Route path="/settings" element={<AdminSettings />} />
            <Route path="/account" element={<AccountSettings />} />
            <Route path="/legal" element={<LegalPage />} />
            <Route path="/certification-queue" element={<CertificationReviewQueue />} />
            {/* Crew routes for dispatchers with cert + crew assignment */}
            <Route path="/crew-dashboard" element={<CrewRouteGate><CrewDashboard /></CrewRouteGate>} />
            <Route path="/crew-patients" element={<CrewRouteGate><CrewPatients /></CrewRouteGate>} />
            <Route path="/pcr" element={<CrewRouteGate><PCRPage /></CrewRouteGate>} />
            <Route path="/crew-checklist" element={<CrewRouteGate><CrewInspectionChecklist /></CrewRouteGate>} />
            <Route path="/crew-certifications" element={<CrewCertifications />} />
             <Route path="/login" element={<AuthenticatedLoginRedirect fallback="/" />} />
            <Route path="/signup" element={<Navigate to="/" replace />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </SchedulingProvider>
        </MfaEnrollmentGate>
      </HipaaAcknowledgmentGate>
    );
  }

  // Biller role — completed trips + claims + compliance + facilities
  if (role === "biller") {
    return (
      <HipaaAcknowledgmentGate>
        <MfaEnrollmentGate>
        <SchedulingProvider>
          <Routes>
            <Route path="/" element={<Navigate to="/trips" replace />} />
            <Route path="/patients" element={<Patients />} />
            <Route path="/trips" element={<TripsAndClinical />} />
            <Route path="/billing" element={<BillingAndClaims />} />
            <Route path="/edi-export" element={<EDIExport />} />
            <Route path="/remittance-import" element={<RemittanceImport />} />
            <Route path="/compliance" element={<ComplianceAndQA />} />
            <Route path="/facilities" element={<FacilitiesPage />} />
            <Route path="/reports" element={<ReportsAndMetrics />} />
            <Route path="/account" element={<AccountSettings />} />
            <Route path="/legal" element={<LegalPage />} />
            {/* Crew routes for billers with cert + crew assignment */}
            <Route path="/crew-dashboard" element={<CrewRouteGate><CrewDashboard /></CrewRouteGate>} />
            <Route path="/crew-patients" element={<CrewRouteGate><CrewPatients /></CrewRouteGate>} />
            <Route path="/my-schedule" element={<CrewRouteGate><CrewSchedulePage /></CrewRouteGate>} />
            <Route path="/pcr" element={<CrewRouteGate><PCRPage /></CrewRouteGate>} />
            <Route path="/crew-checklist" element={<CrewRouteGate><CrewInspectionChecklist /></CrewRouteGate>} />
            <Route path="/crew-certifications" element={<CrewCertifications />} />
             <Route path="/login" element={<AuthenticatedLoginRedirect fallback="/" />} />
            <Route path="/signup" element={<Navigate to="/" replace />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </SchedulingProvider>
        </MfaEnrollmentGate>
      </HipaaAcknowledgmentGate>
    );
  }

  // Admin role — full access
  return (
    <MfaEnrollmentGate>
    <SchedulingProvider>
      <Routes>
        <Route path="/pending-approval" element={<PendingApproval />} />
        <Route path="/onboarding" element={<OnboardingWizard />} />
        <Route path="/trial-expired" element={<TrialExpired />} />
        <Route path="/choose-plan" element={<ChoosePlan />} />
        {/* Owners land on a role-aware redirector; per the audit, the
         * Lovable placeholder Index is replaced with role-based routing. */}
        <Route path="/" element={<Index />} />
        <Route path="/dispatch" element={<DispatchBoard />} />
        <Route path="/scheduling" element={<Scheduling />} />
        <Route path="/crew-schedule" element={<CrewScheduleAdmin />} />
        <Route path="/crew/:token" element={<DailyRunSheet />} />
        <Route path="/patients" element={<Patients />} />
        <Route path="/trips" element={<TripsAndClinical />} />
        <Route path="/my-schedule" element={<HipaaAcknowledgmentGate force><CrewRouteGate><CrewSchedulePage /></CrewRouteGate></HipaaAcknowledgmentGate>} />
        <Route path="/billing" element={<BillingAndClaims />} />
        <Route path="/edi-export" element={<EDIExport />} />
        <Route path="/remittance-import" element={<RemittanceImport />} />
          <Route path="/owner-dashboard" element={<OwnerDashboard />} />
          <Route path="/fleet-map" element={<FleetMap />} />
        <Route path="/compliance" element={<ComplianceAndQA />} />
        <Route path="/facilities" element={<FacilitiesPage />} />
        <Route path="/reports" element={<ReportsAndMetrics />} />
        <Route path="/migration" element={<MigrationOnboarding />} />
        <Route path="/employees" element={<Employees />} />
        <Route path="/trucks" element={<TrucksCrews />} />
        <Route path="/settings" element={<AdminSettings />} />
        <Route path="/override-monitor" element={<OverrideMonitor />} />
        <Route path="/certification-queue" element={<CertificationReviewQueue />} />
        <Route path="/account" element={<AccountSettings />} />
        <Route path="/admin/email-activity" element={<EmailActivity />} />
        <Route path="/legal" element={<LegalPage />} />
        {/* Crew routes for owners with cert + crew assignment */}
        <Route path="/crew-dashboard" element={<HipaaAcknowledgmentGate force><CrewRouteGate><CrewDashboard /></CrewRouteGate></HipaaAcknowledgmentGate>} />
        <Route path="/crew-patients" element={<HipaaAcknowledgmentGate force><CrewRouteGate><CrewPatients /></CrewRouteGate></HipaaAcknowledgmentGate>} />
        <Route path="/pcr" element={<HipaaAcknowledgmentGate force><CrewRouteGate><PCRPage /></CrewRouteGate></HipaaAcknowledgmentGate>} />
        {/* Office-created PCRs (owner/manager) — no crew-view gate; PCRPage enforces the role. */}
        <Route path="/pcr-office" element={<HipaaAcknowledgmentGate force><PCRPage /></HipaaAcknowledgmentGate>} />
        <Route path="/crew-checklist" element={<HipaaAcknowledgmentGate force><CrewRouteGate><CrewInspectionChecklist /></CrewRouteGate></HipaaAcknowledgmentGate>} />
        <Route path="/crew-certifications" element={<HipaaAcknowledgmentGate force><CrewCertifications /></HipaaAcknowledgmentGate>} />
         <Route path="/login" element={<AuthenticatedLoginRedirect fallback="/" />} />
        <Route path="/signup" element={<Navigate to="/" replace />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </SchedulingProvider>
    </MfaEnrollmentGate>
  );
}

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <BrowserRouter>
        <AuthProvider>
          <UserThemeProvider>
          <SimulationSessionProvider>
            <SessionWarningBanner />
            <MaintenanceGate>
              <PaymentResultHandler />
              <Suspense fallback={<RouteFallback />}>
                <AppRoutes />
              </Suspense>
            </MaintenanceGate>
          </SimulationSessionProvider>
          </UserThemeProvider>
        </AuthProvider>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
