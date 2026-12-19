import React from "react";

interface PopupIconButtonProps {
  label: string;
  /** Shown after the label in the tooltip, e.g. "Esc". */
  shortcut?: string;
  /** Hover animation, see src/styles/icon-motion.css. */
  motion: string;
  onClick: () => void;
  disabled?: boolean;
  /** Edge of the button the tooltip lines up with. */
  align?: "left" | "right";
  children: React.ReactNode;
}

/** Round icon action used in the popup instead of text links. */
export const PopupIconButton: React.FC<PopupIconButtonProps> = ({
  label,
  shortcut,
  motion,
  onClick,
  disabled = false,
  align = "left",
  children,
}) => (
  <div className="relative group shrink-0">
    <button
      type="button"
      data-motion={motion}
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      className="liquid-glass w-9 h-9 rounded-full flex items-center justify-center bg-[var(--subpanel-surface)] border border-[var(--card-border)] text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface-2)] hover:border-[var(--card-border-strong)] active:scale-95 transition-[color,background-color,border-color,transform] duration-[var(--dur-ui)] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--input-focus-ring)]"
    >
      {children}
    </button>
    <span
      role="tooltip"
      className={`pointer-events-none absolute bottom-full mb-1.5 ${
        align === "left" ? "left-0" : "right-0"
      } px-2 py-1 rounded-md bg-[var(--surface-2)] border border-[var(--border)] text-[11px] text-[var(--text)] whitespace-nowrap opacity-0 group-hover:opacity-100 group-hover:delay-300 transition-opacity duration-100 z-50`}
    >
      {label}
      {shortcut && (
        <span className="ml-1.5 font-mono text-[10px] text-[var(--text-muted)]">
          {shortcut}
        </span>
      )}
    </span>
  </div>
);
