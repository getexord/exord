import React from "react";
import { useTranslation } from "react-i18next";
import { CheckCircle2 } from "lucide-react";
import {
  UpdateProgressState,
  formatMegabytes,
} from "../../utils/updateProgress";

interface UpdateProgressProps {
  progress: UpdateProgressState;
  statusNotice?: string | null;
}

/** Progress bar and phase label shared by the update banner and the release notes modal. */
export const UpdateProgress: React.FC<UpdateProgressProps> = ({
  progress,
  statusNotice,
}) => {
  const { t } = useTranslation();
  const { phase, percent, downloadedBytes, totalBytes } = progress;

  let label: string | null = statusNotice || null;
  if (phase === "downloading") {
    if (percent !== null && totalBytes > 0) {
      label = t("updater.downloading_size", {
        percent,
        downloaded: formatMegabytes(downloadedBytes),
        total: formatMegabytes(totalBytes),
      });
    } else if (percent !== null) {
      label = t("updater.downloading", { percent });
    } else {
      label = t("updater.downloading_unknown");
    }
  } else if (phase === "verifying") {
    label = t("updater.verifying");
  } else if (phase === "installing") {
    label = t("updater.installing");
  } else if (phase === "ready") {
    label = t("updater.ready_to_restart");
  }

  if (phase === "idle" && !label) return null;

  const showBar = phase !== "idle";
  const indeterminate = phase === "downloading" && percent === null;
  const widthPercent =
    phase === "downloading" && percent !== null
      ? Math.max(3, Math.min(100, percent))
      : 100;

  return (
    <div className="flex flex-col gap-2" aria-live="polite">
      {showBar && (
        <div className="w-full h-2 rounded-full bg-[var(--card-surface-recess)] overflow-hidden">
          <div
            className={`h-full rounded-full bg-[var(--butter)] transition-[width] duration-200 ease-out ${
              indeterminate || phase === "verifying" || phase === "installing"
                ? "animate-pulse"
                : ""
            }`}
            style={{ width: indeterminate ? "50%" : `${widthPercent}%` }}
          />
        </div>
      )}
      {label && (
        <span className="text-[11.5px] font-medium text-[var(--text-muted)] tabular-nums flex items-center gap-1.5">
          {phase === "ready" && (
            <CheckCircle2 className="w-3.5 h-3.5 text-[var(--success)] shrink-0" />
          )}
          {label}
        </span>
      )}
    </div>
  );
};
