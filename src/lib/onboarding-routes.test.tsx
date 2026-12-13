import { render, screen } from "@testing-library/react";
import { MemoryRouter, Navigate, Route, Routes } from "react-router-dom";
import { describe, expect, it } from "vitest";
import {
  ONBOARDING_REACHABLE_PATHS,
  ONBOARDING_STEP_ROUTES,
  isReachableDuringOnboarding,
} from "./onboarding-routes";

/** Same shape App.tsx renders for an active company whose wizard is incomplete. */
function OnboardingGroup({ at }: { at: string }) {
  return (
    <MemoryRouter initialEntries={[at]}>
      <Routes>
        <Route path="/onboarding" element={<div>wizard</div>} />
        {ONBOARDING_REACHABLE_PATHS.map((p) => (
          <Route key={p} path={p} element={<div>page {p}</div>} />
        ))}
        <Route path="*" element={<Navigate to="/onboarding" replace />} />
      </Routes>
    </MemoryRouter>
  );
}

describe("onboarding reachable routes", () => {
  it("keeps /facilities reachable while the wizard is incomplete", () => {
    expect(isReachableDuringOnboarding("/facilities")).toBe(true);
    render(<OnboardingGroup at="/facilities" />);
    expect(screen.getByText("page /facilities")).toBeInTheDocument();
    expect(screen.queryByText("wizard")).toBeNull();
  });

  it("every wizard step button points at a reachable page", () => {
    for (const route of Object.values(ONBOARDING_STEP_ROUTES)) {
      expect(isReachableDuringOnboarding(route), route).toBe(true);
    }
  });

  it("still bounces pages outside the list back to the wizard", () => {
    expect(isReachableDuringOnboarding("/dispatch")).toBe(false);
    render(<OnboardingGroup at="/dispatch" />);
    expect(screen.getByText("wizard")).toBeInTheDocument();
  });
});
