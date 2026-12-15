import { ReactNode, useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { LayoutDashboard, FileText, LogOut, Menu, X, Truck, Users, CalendarDays, ClipboardCheck, ShieldCheck, MapPin } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useCompanyName } from "@/hooks/useCompanyName";
import { useCrewBadges } from "@/hooks/useCrewBadges";
import { useCrewViewEligibility } from "@/hooks/useCrewViewEligibility";
import { useCrewLocationTracking } from "@/hooks/useCrewLocationTracking";
import { BugReportDialog } from "@/components/BugReportDialog";
import { ContextualHelpPanel, HelpIconButton } from "@/components/help/ContextualHelpPanel";
import { NotificationBell } from "@/components/notifications/NotificationBell";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { PageTour } from "@/components/tour/PageTour";
import { supabase } from "@/integrations/supabase/client";
import { LocationHelpDialog } from "@/components/crew/LocationHelpDialog";
import { toast } from "sonner";

const crewNav = [
  { path: "/crew-dashboard", label: "Crew Dashboard", icon: LayoutDashboard, badgeKey: "dashboard" as const },
  { path: "/crew-patients", label: "Patients", icon: Users, badgeKey: null },
  { path: "/my-schedule", label: "Schedule", icon: CalendarDays, badgeKey: "schedule" as const },
  { path: "/crew-checklist", label: "Checklist", icon: ClipboardCheck, badgeKey: "checklist" as const },
  { path: "/pcr", label: "PCR", icon: FileText, badgeKey: "pcr" as const },
  { path: "/crew-certifications", label: "My Certifications", icon: ShieldCheck, badgeKey: null },
];

export function CrewLayout({ children }: { children: ReactNode }) {
  const { user, signOut, profileId } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const { companyName } = useCompanyName();
  const badges = useCrewBadges(profileId);
  const { eligible, loading: eligibilityLoading } = useCrewViewEligibility(user?.id ?? null);
  // Track location whenever a cleared crew member is in the crew workspace.
  const { trackable, permission, requestPermission, autoPrompted } = useCrewLocationTracking(eligible, profileId);
  // The hook auto-fires the browser prompt on shift, so only fall back to the
  // manual banner if the crew member blocked it or dismissed the auto prompt.
  const showLocationPrompt =
    eligible && trackable && (permission === "denied" || (permission === "prompt" && autoPrompted));
  // Until all three certifications are approved, the only reachable crew page
  // is My Certifications. While the check is in flight, show the full nav so
  // an already-cleared crew member never sees a flash of the locked state.
  const navLocked = !eligibilityLoading && !eligible;
  const visibleNav = navLocked
    ? crewNav.filter((i) => i.path === "/crew-certifications")
    : crewNav;
  const [helpOpen, setHelpOpen] = useState(false);
  const [locationHelpOpen, setLocationHelpOpen] = useState(false);
  const [displayName, setDisplayName] = useState<string>("");

  useEffect(() => {
    if (!profileId) { setDisplayName(""); return; }
    let cancelled = false;
    supabase
      .from("profiles")
      .select("full_name")
      .eq("id", profileId)
      .maybeSingle()
      .then(({ data }) => {
        if (cancelled) return;
        const raw = (data?.full_name ?? "").trim();
        // Never display anything that looks like an email at the top of the sidebar.
        const looksLikeEmail = raw.includes("@");
        setDisplayName(looksLikeEmail ? raw.split("@")[0] : raw);
      });
    return () => { cancelled = true; };
  }, [profileId]);

  return (
    <div className="flex h-screen overflow-hidden bg-background">
      {sidebarOpen && (
        <div className="fixed inset-0 z-40 bg-foreground/20 lg:hidden" onClick={() => setSidebarOpen(false)} />
      )}

      <aside className={cn(
        "fixed inset-y-0 left-0 z-50 flex w-60 flex-col bg-sidebar text-sidebar-foreground transition-transform lg:static lg:translate-x-0",
        sidebarOpen ? "translate-x-0" : "-translate-x-full"
      )}>
        <div className="flex h-14 items-center gap-2 border-b border-sidebar-border px-4">
          <Truck className="h-5 w-5 text-sidebar-primary" />
          <span className="font-bold text-sidebar-primary">{companyName}</span>
          <Button variant="ghost" size="icon" className="ml-auto lg:hidden text-sidebar-foreground" onClick={() => setSidebarOpen(false)}>
            <X className="h-4 w-4" />
          </Button>
        </div>

        <nav className="flex-1 space-y-1 p-3">
          {navLocked && (
            <p className="mb-2 rounded-md bg-sidebar-accent/60 px-3 py-2 text-xs text-sidebar-foreground/80">
              Review and confirm your three certifications — all must be approved and confirmed by you to unlock the crew tools.
            </p>
          )}
          {visibleNav.map((item) => {
            const active = location.pathname === item.path;
            const showBadge = item.badgeKey ? badges[item.badgeKey] : false;
            return (
              <Link key={item.path} to={item.path} onClick={() => setSidebarOpen(false)}
                className={cn(
                  "flex items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium transition-colors relative",
                  active ? "bg-sidebar-accent text-sidebar-primary" : "text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-foreground"
                )}>
                <item.icon className="h-4 w-4" />
                {item.label}
                {showBadge && (
                  <span className="ml-auto h-2.5 w-2.5 rounded-full bg-destructive animate-pulse" />
                )}
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-sidebar-border p-3">
          <p className="px-3 mb-2 text-sm font-medium text-sidebar-foreground truncate">
            {displayName || "Crew Member"}
          </p>
          <button onClick={() => { signOut(); navigate("/login"); }}
            className="flex w-full items-center gap-3 rounded-md px-3 py-2 text-sm font-medium text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-foreground transition-colors">
            <LogOut className="h-4 w-4" /> Sign Out
          </button>
          <a
            href="/legal"
            target="_blank"
            rel="noopener noreferrer"
            className="mt-1 flex w-full items-center gap-3 rounded-md px-3 py-2 text-xs font-medium text-sidebar-foreground/50 hover:bg-sidebar-accent hover:text-sidebar-foreground transition-colors"
          >
            Legal & Compliance
          </a>
        </div>
      </aside>

      <div className="flex flex-1 flex-col overflow-hidden">
        <header className="flex h-14 items-center gap-3 border-b bg-card px-4">
          <Button variant="ghost" size="icon" className="lg:hidden" onClick={() => setSidebarOpen(true)}>
            <Menu className="h-5 w-5" />
          </Button>
          <h2 className="text-lg font-semibold text-foreground flex-1">
            {crewNav.find(i => i.path === location.pathname)?.label ?? "Crew"}
          </h2>
          <NotificationBell mode="crew" />
          <ThemeToggle />
          <BugReportDialog currentPath={location.pathname} userId={user?.id} />
          <HelpIconButton onClick={() => setHelpOpen((p) => !p)} />
        </header>
        <main className="flex-1 overflow-y-auto">{children}</main>
        {showLocationPrompt && (
          <div className="border-t bg-muted/60 px-4 py-3">
            <div className="flex flex-wrap items-center gap-3">
              <MapPin className="h-4 w-4 text-primary shrink-0" />
              <p className="flex-1 min-w-[12rem] text-xs text-muted-foreground">
                {permission === "denied"
                  ? "Location is blocked on this device, so dispatch can't see your unit on the fleet map."
                  : "Share your location so dispatch can see your unit on the live fleet map while you're on shift."}
              </p>
              {permission === "denied" ? (
                <Button size="sm" onClick={() => setLocationHelpOpen(true)}>
                  Turn on location
                </Button>
              ) : (
                <Button size="sm" onClick={requestPermission}>
                  Allow location
                </Button>
              )}
            </div>
          </div>
        )}
        <LocationHelpDialog
          open={locationHelpOpen}
          onOpenChange={setLocationHelpOpen}
          onCheckAgain={async () => {
            const ok = await requestPermission();
            if (ok) { setLocationHelpOpen(false); toast.success("Location is on"); }
            else toast.error("Location is still blocked", { description: "Finish the steps above, then tap Check again." });
          }}
        />
        <ContextualHelpPanel routeKey={location.pathname} open={helpOpen} onOpenChange={setHelpOpen} />
        {/* Anyone in the crew workspace gets the crew tours, whatever their admin role is. */}
        <PageTour roleOverride="crew" />
      </div>
    </div>
  );
}
