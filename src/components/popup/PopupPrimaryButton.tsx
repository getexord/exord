import React from "react";

interface PopupPrimaryButtonProps {
  label: string;
  /** Hover animation, see src/styles/icon-motion.css. */
  motion: string;
  onClick: () => void;
  disabled?: boolean;
  icon: React.ReactNode;
}

/** The one main action of each popup state. */
export const PopupPrimaryButton: React.FC<PopupPrimaryButtonProps> = ({
  label,
  motion,
  onClick,
  disabled = false,
  icon,
}) => (
  <button
    type="button"
    data-motion={motion}
    onClick={onClick}
    disabled={disabled}
    className="liquid-glass-primary h-9 px-4 rounded-full flex items-center gap-1.5 bg-[var(--btn-primary-bg)] text-[var(--btn-primary-fg)] border border-[var(--btn-primary-border)] font-bold text-xs shadow-sm hover:bg-[var(--btn-primary-hover-bg)] active:scale-[0.98] transition-[background-color,transform] duration-[var(--dur-ui)] cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--input-focus-ring)]"
  >
    {icon}
    <span>{label}</span>
  </button>
);
