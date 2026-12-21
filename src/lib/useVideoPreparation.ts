import { useEffect, useRef, useState } from "react";
import {
  VideoPreparation,
  type VideoPreparationHandle,
  type VideoPreparationSnapshot,
} from "@/lib/videoPreparation";

/**
 * Starts background preparation as soon as a video is chosen, so
 * compression runs while the user fills in the rest of the form.
 * Picking a different video cancels the previous preparation, and
 * clearing the video (or leaving the form) cancels it too.
 */
export interface UseVideoPreparation {
  status: VideoPreparationSnapshot["status"];
  error: string | null;
  fraction: number | null;
  sizeInfo: VideoPreparationSnapshot["sizeInfo"];
  /** Pass to the upload call at Save time; null when no video. */
  preparation: VideoPreparationHandle | null;
}

const idleSnapshot: VideoPreparationSnapshot = {
  status: "idle",
  error: null,
  fraction: null,
  sizeInfo: { originalBytes: null, preparedBytes: null, compressed: false },
};

export function useVideoPreparation(file: File | null): UseVideoPreparation {
  const [snapshot, setSnapshot] =
    useState<VideoPreparationSnapshot>(idleSnapshot);
  const preparationRef = useRef<VideoPreparation | null>(null);
  const [preparation, setPreparation] =
    useState<VideoPreparationHandle | null>(null);

  useEffect(() => {
    if (!file) {
      preparationRef.current?.cancel();
      preparationRef.current = null;
      setPreparation(null);
      setSnapshot(idleSnapshot);
      return;
    }
    const current = preparationRef.current;
    if (current && current.file === file && !current.isCancelled) {
      return;
    }
    current?.cancel();
    const next = new VideoPreparation(file);
    preparationRef.current = next;
    setPreparation(next);
    setSnapshot(next.snapshot);
    const unsubscribe = next.subscribe(setSnapshot);
    void next.start();
    return () => {
      unsubscribe();
      next.cancel();
      if (preparationRef.current === next) {
        preparationRef.current = null;
      }
    };
  }, [file]);

  return {
    status: snapshot.status,
    error: snapshot.error,
    fraction: snapshot.fraction,
    sizeInfo: snapshot.sizeInfo,
    preparation,
  };
}
