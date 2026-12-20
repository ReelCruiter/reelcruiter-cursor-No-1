import { act, render } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useModalHistory } from "@/lib/useModalHistory";

/**
 * The close-then-navigate sequencing behind the invite
 * dialog fix: a navigation requested from inside a modal
 * must run only after the modal history entry is consumed,
 * or the pop lands on top of the new page and bounces the
 * user back under the modal.
 */

let closeFn: ((afterClose?: () => void) => void) | null = null;

function Harness({ onClose }: { onClose: () => void }) {
  const [open, setOpen] = useState(true);
  const close = useModalHistory(
    open,
    () => {
      setOpen(false);
      onClose();
    },
    "test-modal",
  );
  closeFn = close;
  return <div>{open ? "open" : "closed"}</div>;
}

async function flushPop() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
}

afterEach(() => {
  closeFn = null;
});

describe("useModalHistory close sequencing", () => {
  it("runs the afterClose callback only after the pop lands, after onClose", async () => {
    const order: string[] = [];
    render(<Harness onClose={() => order.push("close")} />);
    expect(window.history.state?.rcModal).toBe("test-modal");

    act(() => {
      closeFn?.(() => order.push("navigate"));
    });
    // The pop has not landed yet: navigating now would race it.
    expect(order).toEqual([]);

    await flushPop();
    expect(order).toEqual(["close", "navigate"]);
    expect(window.history.state?.rcModal).toBeUndefined();
  });

  it("plain close still closes immediately and consumes the entry", async () => {
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);

    act(() => {
      closeFn?.();
    });
    expect(onClose).toHaveBeenCalledTimes(1);

    await flushPop();
    expect(window.history.state?.rcModal).toBeUndefined();
  });

  it("treats a click event argument as no callback", async () => {
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);

    act(() => {
      // onClick passes the event as the first argument.
      (closeFn as unknown as (e: unknown) => void)?.({ type: "click" });
    });
    expect(onClose).toHaveBeenCalledTimes(1);
    await flushPop();
  });

  it("browser back closes the modal without running afterClose", async () => {
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);

    act(() => {
      window.history.back();
    });
    await flushPop();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
