/**
 * Step 2.2: honest camera handling for every "Record" button.
 *
 * Before this, Record on mobile clicked a hidden `<input capture>` and
 * hoped the OS opened a camera. In browsers/WebViews with no camera (or no
 * file-chooser support) that click does nothing at all — the silent failure
 * the audit found on /profile and /upload?mode=hiring. Now every Record
 * button picks a route up front:
 * - the in-browser recorder when getUserMedia + MediaRecorder exist (it
 *   reports permission/no-camera/busy errors with an Upload fallback), or
 * - the native capture input only when the recorder is unavailable, with a
 *   toast if the picker is cancelled/never opens, or
 * - an honest "camera unavailable, use Upload" message.
 */

export interface RecorderEnv {
  mediaDevices?: { getUserMedia?: unknown } | null;
  MediaRecorder?: unknown;
}

export function isRecorderSupported(env?: RecorderEnv): boolean {
  const e: RecorderEnv =
    env ??
    (typeof navigator !== "undefined"
      ? {
          mediaDevices: navigator.mediaDevices,
          MediaRecorder: (window as { MediaRecorder?: unknown }).MediaRecorder,
        }
      : {});
  return (
    !!e.mediaDevices &&
    typeof e.mediaDevices.getUserMedia === "function" &&
    typeof e.MediaRecorder === "function"
  );
}

export type RecordRoute = "recorder" | "capture-input" | "unsupported";

export function pickRecordRoute(opts: {
  recorderSupported: boolean;
  isMobile: boolean;
}): RecordRoute {
  if (opts.recorderSupported) return "recorder";
  if (opts.isMobile) return "capture-input";
  return "unsupported";
}

export type CameraErrorKind = "permission" | "no-camera" | "busy" | "unsupported" | "unknown";

export interface CameraErrorInfo {
  kind: CameraErrorKind;
  message: string;
}

const UPLOAD_HINT = "Please use Upload Video instead.";

/** Map a getUserMedia/MediaRecorder error name to an honest user message. */
export function classifyCameraError(name: string | null | undefined): CameraErrorInfo {
  switch (name) {
    case "NotAllowedError":
    case "SecurityError":
    case "PermissionDeniedError":
      return {
        kind: "permission",
        message:
          "Camera permission was denied. Allow camera access in your browser settings, or use Upload Video instead.",
      };
    case "NotFoundError":
    case "OverconstrainedError":
    case "DevicesNotFoundError":
      return {
        kind: "no-camera",
        message: `No camera was found on this device. ${UPLOAD_HINT}`,
      };
    case "NotReadableError":
    case "AbortError":
    case "TrackStartError":
      return {
        kind: "busy",
        message:
          "Your camera is busy or could not be started — it may be in use by another app. Close it and try again, or use Upload Video instead.",
      };
    case "NotSupportedError":
    case "TypeError":
      return {
        kind: "unsupported",
        message: `Camera recording is not supported on this device or browser. ${UPLOAD_HINT}`,
      };
    default:
      return {
        kind: "unknown",
        message: `Camera is not available on this device. ${UPLOAD_HINT}`,
      };
  }
}

export const CAMERA_UNSUPPORTED_MESSAGE =
  "Camera recording is not available on this device or browser. Please use Upload Video instead.";

export const CAMERA_DID_NOT_OPEN_MESSAGE =
  "The camera didn't open. Please use Upload Video instead.";
