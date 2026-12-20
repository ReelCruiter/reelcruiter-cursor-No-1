import { act, renderHook } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useVideoUpload, type VideoUploadRunner } from "@/lib/useVideoUpload";

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <MemoryRouter>{children}</MemoryRouter>
);

const deferred = <T,>() => {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
};

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("useVideoUpload progress", () => {
  it("reports stages, keeps moving, and never reaches 100 before done", async () => {
    const gate = deferred<{ ok: true; value: string }>();
    const runner: VideoUploadRunner<string> = async (reporter) => {
      reporter.setStage("preparing", { expectedMs: 2_000 });
      reporter.setStageProgress(0.5);
      reporter.completeStage();
      reporter.setStage("uploading", { expectedMs: 4_000 });
      return gate.promise;
    };
    const { result } = renderHook(() => useVideoUpload<string>(), { wrapper });

    let runPromise!: Promise<unknown>;
    act(() => {
      runPromise = result.current.run(runner);
    });
    // Let the runner reach the uploading stage.
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.progress.stage).toBe("uploading");
    expect(result.current.progress.percent).toBeGreaterThanOrEqual(40);

    const seen: number[] = [];
    for (let i = 0; i < 10; i += 1) {
      act(() => {
        vi.advanceTimersByTime(1_000);
      });
      seen.push(result.current.progress.percent);
    }
    // Monotonic, moving, and capped below the stage end.
    for (let i = 1; i < seen.length; i += 1) {
      expect(seen[i]).toBeGreaterThanOrEqual(seen[i - 1]);
    }
    expect(seen[seen.length - 1]).toBeGreaterThan(seen[0]);
    expect(seen[seen.length - 1]).toBeLessThan(90);
    expect(result.current.progress.percent).toBeLessThan(100);

    await act(async () => {
      gate.resolve({ ok: true, value: "post-1" });
      await runPromise;
    });
    expect(result.current.progress.status).toBe("done");
    expect(result.current.progress.percent).toBe(100);
  });

  it("failure keeps the file for Retry, and Retry can succeed", async () => {
    let attempt = 0;
    const runner: VideoUploadRunner<string> = async () => {
      attempt += 1;
      return attempt === 1
        ? { ok: false, error: "Network hiccup." }
        : { ok: true, value: "post-2" };
    };
    const onSuccess = vi.fn();
    const { result } = renderHook(() => useVideoUpload<string>(), { wrapper });

    await act(async () => {
      await result.current.run(runner, { onSuccess });
    });
    expect(result.current.progress.status).toBe("error");
    expect(result.current.progress.error).toBe("Network hiccup.");
    expect(onSuccess).not.toHaveBeenCalled();

    await act(async () => {
      result.current.retry();
      await Promise.resolve();
    });
    expect(attempt).toBe(2);
    expect(result.current.progress.status).toBe("done");
    expect(onSuccess).toHaveBeenCalledWith("post-2");
  });
});

describe("useVideoUpload leave guard", () => {
  const startRunning = async () => {
    const gate = deferred<{ ok: true; value: string }>();
    const runner: VideoUploadRunner<string> = () => gate.promise;
    const hook = renderHook(() => useVideoUpload<string>(), { wrapper });
    act(() => {
      void hook.result.current.run(runner);
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(hook.result.current.isRunning).toBe(true);
    return { ...hook, gate };
  };

  it("browser back asks before leaving; Stay keeps uploading", async () => {
    const { result } = await startRunning();
    act(() => {
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(result.current.leavePromptOpen).toBe(true);

    act(() => {
      result.current.cancelLeave();
    });
    expect(result.current.leavePromptOpen).toBe(false);
    expect(result.current.isRunning).toBe(true);

    // The guard re-armed: a second back press asks again.
    act(() => {
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(result.current.leavePromptOpen).toBe(true);
  });

  it("confirming leave performs the back navigation", async () => {
    const backSpy = vi.spyOn(window.history, "back").mockImplementation(() => {});
    const { result } = await startRunning();
    act(() => {
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(result.current.leavePromptOpen).toBe(true);
    act(() => {
      result.current.confirmLeave();
    });
    expect(result.current.leavePromptOpen).toBe(false);
    expect(backSpy).toHaveBeenCalled();
  });

  it("guardClose intercepts dialog closes only while running", async () => {
    const { result, gate } = await startRunning();
    const close = vi.fn();
    let intercepted = false;
    act(() => {
      intercepted = result.current.guardClose(close);
    });
    expect(intercepted).toBe(true);
    expect(close).not.toHaveBeenCalled();
    expect(result.current.leavePromptOpen).toBe(true);

    act(() => {
      result.current.confirmLeave();
    });
    expect(close).toHaveBeenCalledTimes(1);

    await act(async () => {
      gate.resolve({ ok: true, value: "x" });
      await Promise.resolve();
    });
    expect(result.current.isRunning).toBe(false);
    act(() => {
      intercepted = result.current.guardClose(close);
    });
    expect(intercepted).toBe(false);
  });

  it("beforeunload is blocked while running", async () => {
    await startRunning();
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });

  it("internal link taps ask before navigating", async () => {
    const { result } = await startRunning();
    const anchor = document.createElement("a");
    anchor.href = "/feed";
    anchor.textContent = "Feed";
    document.body.appendChild(anchor);
    const click = new MouseEvent("click", { bubbles: true, cancelable: true });
    act(() => {
      anchor.dispatchEvent(click);
    });
    expect(click.defaultPrevented).toBe(true);
    expect(result.current.leavePromptOpen).toBe(true);
    anchor.remove();
  });
});
