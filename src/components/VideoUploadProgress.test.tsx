import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import VideoUploadProgress from "@/components/VideoUploadProgress";
import {
  initialUploadProgress,
  type UploadProgressState,
} from "@/lib/videoUploadProgress";

const MB = 1024 * 1024;

const state = (patch: Partial<UploadProgressState>): UploadProgressState => ({
  ...initialUploadProgress(),
  status: "running",
  ...patch,
});

const renderCard = (progress: UploadProgressState, onRetry = vi.fn()) =>
  render(
    <VideoUploadProgress
      progress={progress}
      successMessage="Your video is live."
      onRetry={onRetry}
      leavePromptOpen={false}
      onConfirmLeave={vi.fn()}
      onCancelLeave={vi.fn()}
    />,
  );

describe("VideoUploadProgress", () => {
  it("shows the compressing heading with the original size", () => {
    renderCard(
      state({
        stage: "preparing",
        percent: 18,
        sizeInfo: { originalBytes: 42 * MB, preparedBytes: null, compressed: false },
      }),
    );
    expect(screen.getByText("Compressing your video")).toBeTruthy();
    expect(screen.getByText(/Your video is 42 MB\./)).toBeTruthy();
    expect(screen.getByText("18%")).toBeTruthy();
  });

  it("shows the compressed size while uploading a large file", () => {
    renderCard(
      state({
        stage: "uploading",
        percent: 55,
        sizeInfo: { originalBytes: 42 * MB, preparedBytes: 7.4 * MB, compressed: true },
      }),
    );
    expect(screen.getByText("Uploading your video")).toBeTruthy();
    expect(
      screen.getByText("Compressed to 7.4 MB. Uploading now, please keep this screen open."),
    ).toBeTruthy();
  });

  it("shows the plain line for a small file that skipped compression", () => {
    renderCard(
      state({
        stage: "uploading",
        percent: 55,
        sizeInfo: { originalBytes: 3 * MB, preparedBytes: 3 * MB, compressed: false },
      }),
    );
    expect(screen.getByText("Please keep this screen open.")).toBeTruthy();
    expect(screen.queryByText(/Compressed to/)).toBeNull();
  });

  it("failure shows the plain error with a working Retry", () => {
    const onRetry = vi.fn();
    renderCard(
      state({ status: "error", error: "Network hiccup. Please try again." }),
      onRetry,
    );
    expect(screen.getByText("Network hiccup. Please try again.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Retry/ }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("success shows the success message", () => {
    renderCard(state({ status: "done", percent: 100 }));
    expect(screen.getByText("Your video is live.")).toBeTruthy();
  });
});
