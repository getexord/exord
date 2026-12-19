import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { ExternalLink, Globe } from "lucide-react";
import { Mascot } from "../common/Mascot";

export interface SidebarItem<Id extends string> {
  id: Id;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  /** Hover animation, see src/styles/icon-motion.css. */
  motion: string;
}

interface SidebarProps<Id extends string> {
  items: Array<SidebarItem<Id>>;
  activeId: Id;
  onSelect: (id: Id) => void;
  hideMascot: boolean;
  mascotReacting: boolean;
  onMascotClick: () => void;
  onOpenWebsite: () => void;
  appVersion?: string | null;
  /** Version of a pending update, without the leading "v". */
  updateVersion?: string | null;
  onOpenUpdate: () => void;
  /** Extra links shown only while expanded (dev builds). */
  devLinks?: React.ReactNode;
}

const ROW =
  "sidebar-item relative z-10 flex items-center gap-3 w-full shrink-0 px-3 rounded-full whitespace-nowrap cursor-pointer select-none transition-colors duration-[var(--dur-ui)] focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--input-focus-ring)]";

/**
 * Icon rail that slides out over the content on hover or keyboard focus.
 * The page next to it never moves: only the rail width is reserved.
 * Motion lives in src/styles/sidebar.css and icon-motion.css.
 */
export function Sidebar<Id extends string>({
  items,
  activeId,
  onSelect,
  hideMascot,
  mascotReacting,
  onMascotClick,
  onOpenWebsite,
  appVersion,
  updateVersion,
  onOpenUpdate,
  devLinks,
}: SidebarProps<Id>) {
  const { t } = useTranslation();
  const [hovered, setHovered] = useState(false);
  const [keyboardFocus, setKeyboardFocus] = useState(false);
  const isOpen = hovered || keyboardFocus;
  const activeIndex = Math.max(
    0,
    items.findIndex((item) => item.id === activeId)
  );

  return (
    <div className="sidebar-slot relative z-30 h-full shrink-0">
      <aside
        data-open={isOpen}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        onFocus={(e) => setKeyboardFocus(e.target.matches(":focus-visible"))}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) setKeyboardFocus(false);
        }}
        className="sidebar absolute inset-y-0 left-0 rounded-r-card bg-[var(--surface)] border border-l-0 border-[var(--card-border)] flex flex-col overflow-x-hidden overflow-y-auto custom-scrollbar"
      >
        <div className="pl-[13px] pr-3 pt-6 pb-5 min-h-[82px] flex items-center gap-3 shrink-0 whitespace-nowrap">
          {!hideMascot && (
            <button
              type="button"
              onClick={onMascotClick}
              disabled={mascotReacting}
              aria-label={t("mascot.name")}
              title={t("mascot.name")}
              className="cursor-pointer hover:scale-105 active:scale-95 transition-transform duration-[var(--dur-ui)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--input-focus-ring)] rounded-xl shrink-0 select-none"
            >
              <Mascot state={mascotReacting ? "success" : "idle"} size={38} />
            </button>
          )}

          <div className="flex flex-col">
            {/* Without the mascot the app name stays as the rail header. */}
            <h1
              className={`font-semibold text-[15px] text-[var(--text)] tracking-tight leading-tight ${
                hideMascot ? "" : "sidebar-label"
              }`}
            >
              {t("app.title")}
            </h1>
            <p className="sidebar-label text-[11px] text-[var(--text-muted)] mt-0.5">
              {t("app.subtitle")}
            </p>
          </div>
        </div>

        <nav
          aria-label={t("settings.nav_label")}
          className="relative flex-1 px-3 flex flex-col gap-1"
        >
          <span
            aria-hidden="true"
            className="liquid-glass absolute left-3 right-3 top-0 h-10 rounded-full bg-[var(--nav-active-bg)] border border-transparent pointer-events-none transition-transform duration-[var(--dur-sidebar)] ease-[var(--ease-ui)]"
            style={{ transform: `translateY(${activeIndex * 44}px)` }}
          />
          {items.map((item) => {
            const isActive = activeId === item.id;
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                data-motion={item.motion}
                onClick={() => onSelect(item.id)}
                className={`${ROW} h-10 text-[13px] ${
                  isActive
                    ? "text-[var(--text)] font-semibold"
                    : "text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--nav-hover-bg)] font-medium"
                }`}
              >
                <Icon className="motion-icon w-4 h-4 shrink-0" />
                <span className="sidebar-label">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="px-3 pb-4 pt-4 shrink-0 flex flex-col gap-1">
          {devLinks && (
            <div className="sidebar-label sidebar-extra flex items-center gap-2 px-3 whitespace-nowrap">
              {devLinks}
            </div>
          )}

          {updateVersion && (
            <button
              type="button"
              onClick={onOpenUpdate}
              title={t("updater.whats_new")}
              className={`${ROW} h-8 text-[11.5px] font-medium bg-[var(--tint-gold)] text-[var(--keycap-trigger-text)] hover:bg-[var(--tint-gold-strong)]`}
            >
              <span
                aria-hidden="true"
                className="w-4 shrink-0 flex items-center justify-center"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-[var(--mark)]" />
              </span>
              <span className="sidebar-label">
                {t("updater.sidebar_available", { version: updateVersion })}
              </span>
            </button>
          )}

          <button
            type="button"
            data-motion="globe"
            onClick={onOpenWebsite}
            title={t("website.tooltip")}
            className={`${ROW} h-9 text-[11.5px] font-medium text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--nav-hover-bg)]`}
          >
            <Globe className="motion-icon w-4 h-4 shrink-0" />
            <span className="sidebar-label flex flex-1 items-center gap-1.5">
              {t("website.label")}
              <ExternalLink className="w-2.5 h-2.5 shrink-0 opacity-60" />
              {appVersion && (
                <span className="ml-auto font-mono text-[11px] font-normal text-[var(--text-muted)] tabular-nums">
                  v{appVersion}
                </span>
              )}
            </span>
          </button>
        </div>
      </aside>
    </div>
  );
}
