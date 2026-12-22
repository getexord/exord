import React from "react";
import { useTranslation } from "react-i18next";
import {
  Check,
  Cpu,
  FolderGit2,
  History,
  PenLine,
  Settings as SettingsIcon,
} from "lucide-react";
import { RegisteredProject } from "../../types/project";
import type { RecentResult } from "../../types/prompt";
import { ProfilePopover } from "./ProfilePopover";
import { RecentPopover } from "./RecentPopover";

export type RailPopover = "profile" | "context" | "recent" | null;

interface PopupRailProps {
  openPopover: RailPopover;
  onOpenPopover: (popover: RailPopover) => void;
  availableProjects: RegisteredProject[];
  activeProject: RegisteredProject | null;
  attachedFiles: string[];
  recentResults: RecentResult[];
  onSelectRecent: (result: RecentResult) => void;
  onClearRecent: () => void;
  onSelectProject: (id: string | null) => void;
  onOpenSettings: () => void;
  onOpenProviderSettings: () => void;
  onProfileChanged: () => void;
}

interface RailButtonProps {
  label: string;
  /** Hover animation, see src/styles/icon-motion.css. */
  motion: string;
  active?: boolean;
  onClick: () => void;
  children: React.ReactNode;
  hideTooltip?: boolean;
  badge?: number;
}

const RailButton: React.FC<RailButtonProps> = ({
  label,
  motion,
  active = false,
  onClick,
  children,
  hideTooltip = false,
  badge,
}) => (
  <div className="relative group">
    <button
      type="button"
      data-motion={motion}
      onClick={onClick}
      aria-label={label}
      aria-pressed={active}
      className={`glass-rail-btn relative w-8 h-8 rounded-lg border border-transparent flex items-center justify-center transition-colors duration-[var(--dur-ui)] cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-[var(--input-focus-ring)] ${
        active
          ? "bg-[var(--surface-2)] text-[var(--text)]"
          : "text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--nav-hover-bg)]"
      }`}
    >
      {children}
      {badge !== undefined && badge > 0 && (
        <span className="absolute -top-0.5 -right-0.5 min-w-[14px] h-[14px] px-[3px] rounded-full bg-[var(--butter)] text-[var(--on-butter)] text-[9px] font-mono font-bold leading-[14px] text-center tabular-nums">
          {badge}
        </span>
      )}
    </button>
    {!hideTooltip && (
      <span
        role="tooltip"
        className="pointer-events-none absolute left-full top-1/2 -translate-y-1/2 ml-2 px-2 py-1 rounded-md bg-[var(--surface-2)] border border-[var(--border)] text-[11px] text-[var(--text)] whitespace-nowrap opacity-0 group-hover:opacity-100 group-hover:delay-300 transition-opacity duration-100 z-50"
      >
        {label}
      </span>
    )}
  </div>
);

const POPOVER_CLASS =
  "liquid-glass glass-popover absolute left-full top-0 ml-2 w-[264px] max-h-[250px] overflow-y-auto custom-scrollbar z-40 rounded-2xl bg-[var(--surface)] border border-[var(--card-border-strong)] shadow-[var(--shadow-popup)] p-1.5 flex flex-col gap-0.5 text-xs select-none animate-in fade-in zoom-in-95 duration-100";

/** Slim icon rail on the left side of the popup: prompt, profile/model, project context, settings. */
export const PopupRail: React.FC<PopupRailProps> = ({
  openPopover,
  onOpenPopover,
  availableProjects,
  activeProject,
  attachedFiles,
  recentResults,
  onSelectRecent,
  onClearRecent,
  onSelectProject,
  onOpenSettings,
  onOpenProviderSettings,
  onProfileChanged,
}) => {
  const { t } = useTranslation();
  const toggle = (popover: Exclude<RailPopover, null>) =>
    onOpenPopover(openPopover === popover ? null : popover);
  const iconProps = { className: "motion-icon w-[18px] h-[18px]", strokeWidth: 1.6 };

  return (
    <nav
      data-tauri-drag-region
      aria-label={t("popup.rail_label")}
      className="relative z-40 w-[46px] shrink-0 rounded-l-popup border-r border-[var(--border)] bg-[var(--rail-bg)] flex flex-col items-center py-3.5 gap-1.5"
    >
      {openPopover && (
        <div
          className="fixed inset-0 z-[-1]"
          onClick={() => onOpenPopover(null)}
          aria-hidden="true"
        />
      )}

      <RailButton
        label={t("popup.rail_prompt")}
        motion="pen"
        active={openPopover === null}
        onClick={() => onOpenPopover(null)}
      >
        <PenLine {...iconProps} />
      </RailButton>

      <div className="relative">
        <RailButton
          label={t("popup.rail_profile")}
          motion="chip"
          active={openPopover === "profile"}
          hideTooltip={openPopover === "profile"}
          onClick={() => toggle("profile")}
        >
          <Cpu {...iconProps} />
        </RailButton>
        {openPopover === "profile" && (
          <div className={POPOVER_CLASS}>
            <ProfilePopover
              onChanged={onProfileChanged}
              onOpenSettings={onOpenProviderSettings}
            />
          </div>
        )}
      </div>

      <div className="relative">
        <RailButton
          label={t("popup.rail_context")}
          motion="branch"
          active={openPopover === "context"}
          hideTooltip={openPopover === "context"}
          badge={activeProject ? attachedFiles.length : 0}
          onClick={() => toggle("context")}
        >
          <FolderGit2 {...iconProps} />
        </RailButton>
        {openPopover === "context" && (
          <div className={POPOVER_CLASS}>
            <div className="px-2 py-1 text-[10px] font-semibold text-[var(--text-muted)] uppercase tracking-wider">
              {t("popup.project_context_title")}
            </div>

            <button
              type="button"
              onClick={() => onSelectProject(null)}
              className={`w-full px-2.5 py-1.5 rounded-lg flex items-center justify-between text-left transition-colors cursor-pointer ${
                !activeProject
                  ? "bg-[var(--surface-2)] text-[var(--text)] font-semibold"
                  : "text-[var(--text-muted)] hover:bg-[var(--nav-hover-bg)] hover:text-[var(--text)]"
              }`}
            >
              <span className="text-xs">{t("popup.global_mode")}</span>
              {!activeProject && (
                <Check className="w-3.5 h-3.5 text-[var(--mark)] shrink-0" />
              )}
            </button>

            {availableProjects.map((p) => {
              const isSelected = activeProject?.id === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onSelectProject(p.id)}
                  className={`w-full px-2.5 py-1.5 rounded-lg flex items-center justify-between text-left transition-colors cursor-pointer ${
                    isSelected
                      ? "bg-[var(--surface-2)] text-[var(--text)] font-semibold"
                      : "text-[var(--text-muted)] hover:bg-[var(--nav-hover-bg)] hover:text-[var(--text)]"
                  }`}
                >
                  <div className="min-w-0 pr-2">
                    <div className="text-xs truncate font-medium text-[var(--text)]">
                      {p.name}
                    </div>
                    <div className="text-[10px] text-[var(--text-muted)] font-mono truncate">
                      {p.path}
                    </div>
                  </div>
                  {isSelected && (
                    <Check className="w-3.5 h-3.5 text-[var(--mark)] shrink-0" />
                  )}
                </button>
              );
            })}

            <div className="my-1 border-t border-[var(--border)]" />
            <div className="px-2 py-1 text-[10px] font-semibold text-[var(--text-muted)] uppercase tracking-wider">
              {t("popup.rail_files_title", { count: attachedFiles.length })}
            </div>
            {activeProject && attachedFiles.length > 0 ? (
              <div className="px-2 pb-1 flex flex-col gap-1 text-[11px] font-mono text-[var(--text-muted)]">
                {attachedFiles.map((file, idx) => (
                  <div key={idx} className="flex items-center gap-2 min-h-[18px]">
                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--link)] shrink-0" />
                    <span className="truncate select-text" title={file}>
                      {file}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="px-2 pb-1.5 text-[11px] text-[var(--text-muted)] leading-relaxed">
                {activeProject
                  ? t("popup.rail_files_empty")
                  : t("popup.rail_files_no_project")}
              </div>
            )}
          </div>
        )}
      </div>

      <div className="relative">
        <RailButton
          label={t("popup.rail_recent")}
          motion="turn"
          active={openPopover === "recent"}
          hideTooltip={openPopover === "recent"}
          onClick={() => toggle("recent")}
        >
          <History {...iconProps} />
        </RailButton>
        {openPopover === "recent" && (
          <div className={POPOVER_CLASS}>
            <RecentPopover
              results={recentResults}
              onSelect={onSelectRecent}
              onClear={onClearRecent}
            />
          </div>
        )}
      </div>

      <div className="mt-auto">
        <RailButton
          label={t("popup.rail_settings")}
          motion="gear"
          onClick={onOpenSettings}
        >
          <SettingsIcon {...iconProps} />
        </RailButton>
      </div>
    </nav>
  );
};
