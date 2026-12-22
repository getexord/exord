import React from "react";
import { useTranslation } from "react-i18next";
import { Trash2 } from "lucide-react";
import type { RecentResult } from "../../types/prompt";

interface RecentPopoverProps {
  results: RecentResult[];
  onSelect: (result: RecentResult) => void;
  onClear: () => void;
}

/** Results of this session. They live in memory only and are gone when Exord quits. */
export const RecentPopover: React.FC<RecentPopoverProps> = ({
  results,
  onSelect,
  onClear,
}) => {
  const { t, i18n } = useTranslation();
  const time = new Intl.DateTimeFormat(i18n.language, {
    hour: "2-digit",
    minute: "2-digit",
  });

  return (
    <>
      <div className="px-2 py-1 flex items-center justify-between gap-2">
        <span className="text-[10px] font-semibold text-[var(--text-muted)] uppercase tracking-wider">
          {t("popup.recent_title")}
        </span>
        {results.length > 0 && (
          <button
            type="button"
            onClick={onClear}
            aria-label={t("popup.recent_clear")}
            title={t("popup.recent_clear")}
            className="w-6 h-6 -my-1 rounded-md flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--danger)] hover:bg-[var(--tint-danger)] transition-colors duration-[var(--dur-ui)] cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-[var(--input-focus-ring)]"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {results.map((result) => (
        <button
          key={result.id}
          type="button"
          onClick={() => onSelect(result)}
          className="w-full px-2.5 py-1.5 rounded-lg flex flex-col gap-0.5 text-left hover:bg-[var(--nav-hover-bg)] transition-colors duration-[var(--dur-ui)] cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-[var(--input-focus-ring)]"
        >
          <span className="w-full text-xs text-[var(--text)] truncate">
            {result.original}
          </span>
          <span className="w-full text-[10px] font-mono text-[var(--text-muted)] truncate">
            {time.format(result.createdAt)}
            {result.projectName ? ` · ${result.projectName}` : ""}
          </span>
        </button>
      ))}

      <p className="px-2.5 py-1.5 text-[11px] text-[var(--text-muted)] leading-relaxed">
        {results.length > 0 ? t("popup.recent_note") : t("popup.recent_empty")}
      </p>
    </>
  );
};
