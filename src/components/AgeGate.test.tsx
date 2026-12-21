import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AgeGate from "@/components/AgeGate";
import { AGE_GATE_COPY } from "@/lib/ageGate";

/**
 * Wrong-DOB recovery (Muhammad, 2026-12-21): a mistyped date of
 * birth must not trap a real adult with only Delete / Sign out.
 * The under-18 result offers "I entered the wrong date" back to
 * the cleared form, capped at 3 submissions per dialog session.
 */

const mocks = vi.hoisted(() => ({
  updateMock: vi.fn(async () => ({ error: null })),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getSession: vi.fn(async () => ({
        data: { session: { user: { id: "user-1" } } },
      })),
      onAuthStateChange: vi.fn(() => ({
        data: { subscription: { unsubscribe: vi.fn() } },
      })),
      signOut: vi.fn(async () => ({ error: null })),
    },
    from: vi.fn(() => ({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          maybeSingle: vi.fn(async () => ({
            data: { age_verified: false },
            error: null,
          })),
        })),
      })),
      update: vi.fn(() => ({
        eq: mocks.updateMock,
      })),
    })),
    functions: { invoke: vi.fn(async () => ({ error: null })) },
  },
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

async function renderGate() {
  render(<AgeGate />);
  return screen.findByLabelText(AGE_GATE_COPY.dobLabel);
}

function submitDob(input: HTMLElement, value: string) {
  fireEvent.change(input, { target: { value } });
  fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
}

describe("AgeGate wrong-DOB recovery", () => {
  beforeEach(() => {
    mocks.updateMock.mockClear();
  });

  it("lets a mistyped DOB be corrected and then verifies", async () => {
    const input = await renderGate();
    submitDob(input, "2015-06-15");
    expect(
      await screen.findByRole("button", { name: AGE_GATE_COPY.wrongDate }),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Delete my account" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: AGE_GATE_COPY.wrongDate }));
    const cleared = await screen.findByLabelText(AGE_GATE_COPY.dobLabel);
    expect((cleared as HTMLInputElement).value).toBe("");

    submitDob(cleared, "1990-06-15");
    await waitFor(() => expect(mocks.updateMock).toHaveBeenCalled());
    await waitFor(() =>
      expect(screen.queryByText("Please confirm your age")).toBeNull(),
    );
  });

  it("removes the retry after 3 under-18 attempts and points to support", async () => {
    let input = await renderGate();
    for (let attempt = 0; attempt < 3; attempt += 1) {
      submitDob(input, "2015-06-15");
      const retry = await screen.findByRole("button", {
        name: AGE_GATE_COPY.wrongDate,
      }).catch(() => null);
      if (attempt < 2) {
        expect(retry).toBeTruthy();
        fireEvent.click(retry as HTMLElement);
        input = await screen.findByLabelText(AGE_GATE_COPY.dobLabel);
      }
    }
    expect(
      screen.queryByRole("button", { name: AGE_GATE_COPY.wrongDate }),
    ).toBeNull();
    expect(screen.getByText(AGE_GATE_COPY.retriesExhausted)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Delete my account" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeTruthy();
  });
});
