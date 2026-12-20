import { act, renderHook } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import type { UserMode } from "@/lib/userMode";
import { useModeDeepLink } from "@/lib/useModeDeepLink";

/**
 * Regression (2026-12-20): the first cold load of
 * /my-jobs?mode=hiring rendered blank until a manual reload.
 * switchMode flips the cached mode optimistically, which
 * re-runs the deep-link effect; the old effect cleanup
 * cancelled the in-flight switch handler there, so the
 * landing never completed (param kept, toast and reloads
 * skipped). The switch must now complete exactly once even
 * when the mode changes mid-flight, and the parameter must
 * be stripped so routing settles on the destination page.
 */

const state = vi.hoisted(() => ({
  mode: "job_seeker" as UserMode,
  switchMode: vi.fn(async (next: UserMode) => {
    // Optimistic flip, like the real switchMode: the mode
    // changes before the promise resolves.
    state.mode = next;
    return { error: null as string | null };
  }),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock("@/lib/authCache", () => ({
  useAuth: () => ({ ready: true, userId: "user-1" }),
}));

vi.mock("@/lib/userMode", () => ({
  useUserMode: () => ({
    mode: state.mode,
    loading: false,
    switchMode: state.switchMode,
  }),
}));

vi.mock("@/lib/profileStore", () => ({
  useProfileStore: (selector: (s: unknown) => unknown) =>
    selector({
      loadProfileFromDb: async () => undefined,
      loadPostsFromDb: async () => undefined,
    }),
}));

vi.mock("sonner", () => ({
  toast: {
    success: state.toastSuccess,
    error: state.toastError,
  },
}));

function useProbe() {
  useModeDeepLink();
  const location = useLocation();
  return `${location.pathname}${location.search}`;
}

function renderAt(path: string) {
  return renderHook(() => useProbe(), {
    wrapper: ({ children }) => (
      <MemoryRouter initialEntries={[path]}>{children}</MemoryRouter>
    ),
  });
}

describe("useModeDeepLink cold landing", () => {
  it("completes the switch and strips the param when the mode flips mid-flight", async () => {
    state.mode = "job_seeker";
    state.switchMode.mockClear();
    state.toastSuccess.mockClear();

    const { result, rerender } = renderAt("/my-jobs?mode=hiring");

    // The optimistic flip re-runs the effect with the new
    // mode; the landing must still complete.
    rerender();
    await act(async () => {
      await Promise.resolve();
    });
    rerender();
    await act(async () => {
      await Promise.resolve();
    });

    expect(state.switchMode).toHaveBeenCalledTimes(1);
    expect(state.switchMode).toHaveBeenCalledWith("hiring");
    expect(state.toastSuccess).toHaveBeenCalledWith("You're viewing as an employer");
    expect(result.current).toBe("/my-jobs");
  });

  it("switches for a mode-specific route without a parameter", async () => {
    state.mode = "hiring";
    state.switchMode.mockClear();
    state.toastSuccess.mockClear();

    const { rerender } = renderAt("/applications");
    rerender();
    await act(async () => {
      await Promise.resolve();
    });

    expect(state.switchMode).toHaveBeenCalledTimes(1);
    expect(state.switchMode).toHaveBeenCalledWith("job_seeker");
    expect(state.toastSuccess).toHaveBeenCalledWith("You're viewing as a job seeker");
  });

  it("does not switch on a shared route", async () => {
    state.mode = "hiring";
    state.switchMode.mockClear();

    renderAt("/feed");
    await act(async () => {
      await Promise.resolve();
    });

    expect(state.switchMode).not.toHaveBeenCalled();
  });
});
