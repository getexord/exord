export type UpdatePhase = "idle" | "downloading" | "verifying" | "installing" | "ready";

export interface UpdateProgressState {
  phase: UpdatePhase;
  /** 0-100 while downloading, null when the total size is unknown. */
  percent: number | null;
  downloadedBytes: number;
  /** 0 when unknown. */
  totalBytes: number;
}

export const IDLE_UPDATE_PROGRESS: UpdateProgressState = {
  phase: "idle",
  percent: null,
  downloadedBytes: 0,
  totalBytes: 0,
};

export function formatMegabytes(bytes: number): string {
  return (bytes / 1_000_000).toFixed(1);
}

/** Marker carried by the fake update object created by the dev-only "Test update" button. */
export interface DevPreviewMarker {
  devPreview?: true;
}

export function isDevPreviewUpdate(update: object | null): boolean {
  return (
    import.meta.env.DEV &&
    update !== null &&
    (update as DevPreviewMarker).devPreview === true
  );
}

/**
 * Dev-only simulation of the download -> verify -> ready flow so the progress UI
 * can be inspected without touching the installed app. Returns a cancel function.
 * Only ever called behind `import.meta.env.DEV`, so it is dropped from production builds.
 */
export function startDevUpdateSimulation(
  onProgress: (state: UpdateProgressState) => void,
  onReady: () => void
): () => void {
  const TOTAL_BYTES = 18_400_000;
  const DOWNLOAD_MS = 5200;
  const VERIFY_MS = 1500;

  let rafId = 0;
  let verifyTimer: number | undefined;
  let cancelled = false;
  const startedAt = performance.now();

  onProgress({
    phase: "downloading",
    percent: 0,
    downloadedBytes: 0,
    totalBytes: TOTAL_BYTES,
  });

  const tick = (now: number) => {
    if (cancelled) return;
    const t = Math.min(1, (now - startedAt) / DOWNLOAD_MS);
    // Monotonic progress with slight speed variation, like a real download.
    const p = Math.min(1, t + 0.04 * Math.sin(t * 14));
    onProgress({
      phase: "downloading",
      percent: Math.round(p * 100),
      downloadedBytes: Math.round((TOTAL_BYTES * p) / 100_000) * 100_000,
      totalBytes: TOTAL_BYTES,
    });

    if (t < 1) {
      rafId = requestAnimationFrame(tick);
      return;
    }

    onProgress({
      phase: "verifying",
      percent: 100,
      downloadedBytes: TOTAL_BYTES,
      totalBytes: TOTAL_BYTES,
    });
    verifyTimer = window.setTimeout(() => {
      if (cancelled) return;
      onProgress({
        phase: "ready",
        percent: 100,
        downloadedBytes: TOTAL_BYTES,
        totalBytes: TOTAL_BYTES,
      });
      onReady();
    }, VERIFY_MS);
  };

  rafId = requestAnimationFrame(tick);

  return () => {
    cancelled = true;
    cancelAnimationFrame(rafId);
    if (verifyTimer !== undefined) window.clearTimeout(verifyTimer);
  };
}
