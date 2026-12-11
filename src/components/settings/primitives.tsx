import React from "react";
import { Plus } from "lucide-react";

/**
 * Shared building blocks for the redesigned Settings view.
 *
 * All styling goes through tokens — no hex values, no font names.
 * Grouped cards use a warm elevated surface (--card-surface), a 1px hairline
 * border (--card-border), and a subtle inner top highlight. Rows inside a group
 * are separated by 1px hairlines (--hairline).
 */

/* ------------------------------------------------------------------ Switch */

export interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  "aria-label": string;
  disabled?: boolean;
  className?: string;
}

/**
 * iOS / macOS-style pill switch.
 * Off: warm recessed track + cream thumb. On: butter track + dark thumb. Flat, no glow.
 * Thumb translates with a subtle spring overshoot (220ms), respecting reduced motion.
 */
export const Switch: React.FC<SwitchProps> = ({
  checked,
  onChange,
  disabled,
  className = "",
  ...rest
}) => {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-[var(--dur-ui)] ease-[cubic-bezier(0.2,0.8,0.2,1)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--input-focus-ring)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg)] disabled:cursor-not-allowed disabled:opacity-50 select-none ${className}`}
      style={{
        backgroundColor: checked
          ? "var(--switch-track-on)"
          : "var(--switch-track-off)",
      }}
      {...rest}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none inline-block h-5 w-5 rounded-full"
        style={{
          backgroundColor: checked
            ? "var(--switch-thumb-on)"
            : "var(--switch-thumb-off)",
          transform: checked ? "translateX(20px)" : "translateX(0)",
          transition:
            "transform 220ms cubic-bezier(0.34, 1.56, 0.64, 1), background-color 150ms ease",
        }}
      />
    </button>
  );
};

/* ----------------------------------------------------------------- Eyebrow */

export const Eyebrow: React.FC<{
  children: React.ReactNode;
  className?: string;
}> = ({ children, className = "" }) => (
  <span
    className={`text-[11px] font-medium uppercase tracking-[0.08em] text-[var(--eyebrow)] select-none ${className}`}
  >
    {children}
  </span>
);

/* ---------------------------------------------------------- SectionHeader */

export interface SectionHeaderProps {
  title: string;
  description?: string;
  actions?: React.ReactNode;
}

export const SectionHeader: React.FC<SectionHeaderProps> = ({
  title,
  description,
  actions,
}) => (
  <div className="flex items-start justify-between gap-4 pb-2">
    <div className="flex flex-col gap-1.5 min-w-0">
      <h2 className="text-[17px] font-semibold text-[var(--text)] tracking-tight leading-tight">
        {title}
      </h2>
      {description && (
        <p className="text-[12px] text-[var(--text-muted)] leading-relaxed max-w-[560px]">
          {description}
        </p>
      )}
    </div>
    {actions && (
      <div className="flex items-center gap-2 shrink-0">{actions}</div>
    )}
  </div>
);

/* ---------------------------------------------------------- SettingsGroup */

export interface SettingsGroupProps {
  children: React.ReactNode;
  eyebrow?: string;
  className?: string;
  /** Padding inside the card. Defaults to none (rows fill the card edge-to-edge). */
  padded?: boolean;
  /** Render the grouped container as a full pill instead of a rounded card. */
  pill?: boolean;
}

/**
 * A grouped setting card: warm elevated surface, 1px hairline border.
 * Children are separated by 1px hairlines via divide-y. Flat and matte.
 */
export const SettingsGroup: React.FC<SettingsGroupProps> = ({
  children,
  eyebrow,
  className = "",
  padded = false,
  pill = false,
}) => (
  <div className={`flex flex-col gap-2.5 ${className}`}>
    {eyebrow && <Eyebrow>{eyebrow}</Eyebrow>}
    <div
      className={`${
        pill
          ? "liquid-glass rounded-full bg-[var(--card-surface)] border border-[var(--card-border)]"
          : "liquid-glass rounded-3xl bg-[var(--card-surface)] border border-[var(--card-border)]"
      } overflow-hidden divide-y divide-[var(--hairline)] ${
        padded ? "p-3" : ""
      }`}
    >
      {children}
    </div>
  </div>
);

/* ------------------------------------------------------------ SettingsRow */

export interface SettingsRowProps {
  title: string;
  description?: string;
  children?: React.ReactNode;
  onClick?: () => void;
  className?: string;
  /** Remove the bottom hairline for the last row in a manual layout. */
  isLast?: boolean;
}

export const SettingsRow: React.FC<SettingsRowProps> = ({
  title,
  description,
  children,
  onClick,
  className = "",
  isLast = false,
}) => {
  const interactive = Boolean(onClick);
  return (
    <div
      className={`flex items-center justify-between gap-4 w-full text-left px-4 py-3 ${
        interactive
          ? "cursor-pointer hover:bg-[var(--card-surface-hover)] active:scale-[0.997] transition-[background-color,transform] duration-[var(--dur-ui)]"
          : ""
      } ${isLast ? "rounded-b-3xl" : ""} ${className}`}
      onClick={onClick}
      role={interactive ? "button" : undefined}
      tabIndex={interactive ? 0 : undefined}
      onKeyDown={
        interactive
          ? (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onClick?.();
              }
            }
          : undefined
      }
    >
      <div className="flex flex-col gap-0.5 min-w-0">
        <span className="text-[13.5px] font-medium text-[var(--text)] leading-tight">
          {title}
        </span>
        {description && (
          <span className="text-[12px] text-[var(--text-muted)] leading-relaxed">
            {description}
          </span>
        )}
      </div>
      {children && (
        <div className="flex items-center gap-2 shrink-0">{children}</div>
      )}
    </div>
  );
};

/* --------------------------------------------------------- StatusDot + Pill */

export const StatusDot: React.FC<{
  status: "active" | "invalid" | "rate_limited" | "untested";
}> = ({ status }) => {
  const color =
    status === "active"
      ? "var(--status-dot-active)"
      : status === "rate_limited"
      ? "var(--status-dot-warning)"
      : status === "invalid"
      ? "var(--danger)"
      : "var(--text-muted)";
  return (
    <span
      aria-hidden="true"
      className="w-1.5 h-1.5 rounded-full shrink-0"
      style={{ backgroundColor: color }}
    />
  );
};

/** Compact status pill with a leading dot + text (state is never color-alone). */
export const StatusPill: React.FC<{
  status: "active" | "invalid" | "rate_limited" | "untested";
  label: string;
}> = ({ status, label }) => {
  const tone =
    status === "active"
      ? "var(--status-dot-active)"
      : status === "rate_limited"
      ? "var(--status-dot-warning)"
      : status === "invalid"
      ? "var(--danger)"
      : "var(--text-muted)";
  return (
    <span
      className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium bg-[var(--card-surface-recess)] border border-[var(--card-border)] select-none"
      style={{ color: tone }}
    >
      <span
        aria-hidden="true"
        className="w-1.5 h-1.5 rounded-full shrink-0"
        style={{ backgroundColor: tone }}
      />
      {label}
    </span>
  );
};

/* --------------------------------------------------------- CountAddPill */

/** One rounded capsule: current item count on the left, a hairline divider, and a "+" add button on the right. */
export const CountAddPill: React.FC<{
  count: number;
  onAdd: () => void;
  addTitle: string;
  addLabel: string;
  disabled?: boolean;
}> = ({ count, onAdd, addTitle, addLabel, disabled }) => (
  <div className="liquid-glass inline-flex items-stretch h-8 rounded-full bg-[var(--card-surface-recess)] border border-[var(--card-border)] select-none">
    <span className="flex items-center pl-3 pr-2.5 font-mono text-[11px] font-semibold tabular-nums text-[var(--text-muted)]">
      {count}
    </span>
    <span aria-hidden="true" className="w-px my-1.5 bg-[var(--card-border)]" />
    <button
      type="button"
      onClick={onAdd}
      disabled={disabled}
      title={addTitle}
      aria-label={addLabel}
      className="w-8 flex items-center justify-center rounded-r-full text-[var(--text)] hover:bg-[var(--butter)]/15 hover:text-[var(--gold-accent)] transition-[background-color,color,transform] duration-[var(--dur-ui)] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--input-focus-ring)] active:scale-[0.98] disabled:opacity-40 disabled:cursor-not-allowed disabled:pointer-events-none"
    >
      <Plus className="w-4 h-4 stroke-[2.2]" />
    </button>
  </div>
);

/* -------------------------------------------------------- IconButton */

export interface IconButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "ghost" | "primary" | "danger";
}

/** Tactile round icon button: hairline border, hover brighten, active press scale. */
export const IconButton: React.FC<IconButtonProps> = ({
  variant = "ghost",
  className = "",
  children,
  ...rest
}) => {
  const tone =
    variant === "primary"
      ? "text-[var(--text)] hover:bg-[var(--butter)]/15 hover:text-[var(--gold-accent)]"
      : variant === "danger"
      ? "text-[var(--text-muted)] hover:text-[var(--danger)] hover:bg-[var(--danger)]/10"
      : "text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--nav-hover-bg)]";
  return (
    <button
      type="button"
      className={`liquid-glass w-8 h-8 rounded-full flex items-center justify-center bg-[var(--card-surface-recess)] border border-[var(--card-border)] ${tone} transition-[background-color,color,transform] duration-[var(--dur-ui)] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--input-focus-ring)] active:scale-[0.98] disabled:opacity-40 disabled:cursor-not-allowed disabled:pointer-events-none ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
};
