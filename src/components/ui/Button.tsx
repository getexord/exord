import React from "react";

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "danger" | "ghost";
  size?: "sm" | "md";
}

export const Button: React.FC<ButtonProps> = ({
  children,
  variant = "primary",
  size = "md",
  className = "",
  disabled,
  ...props
}) => {
  const baseStyles =
    "inline-flex items-center justify-center font-medium transition-colors duration-[var(--dur-ui)] ease-[cubic-bezier(0.2,0.8,0.2,1)] cursor-pointer select-none focus:outline-none focus-visible:ring-1 focus-visible:ring-[var(--input-focus-ring)] disabled:bg-[var(--disabled-bg)] disabled:text-[var(--disabled-fg)] disabled:border-transparent disabled:cursor-not-allowed disabled:pointer-events-none";

  const sizeStyles =
    size === "sm"
      ? "px-3 py-1 text-xs min-h-[var(--target-min)] rounded-full"
      : "px-3.5 py-1.5 text-sm min-h-[36px] rounded-full";

  let variantStyles = "";
  if (variant === "primary") {
    variantStyles =
      "liquid-glass-primary bg-[var(--btn-primary-bg)] text-[var(--btn-primary-fg)] border border-[var(--btn-primary-border)] hover:bg-[var(--btn-primary-hover-bg)] active:bg-[var(--btn-primary-hover-bg)]";
  } else if (variant === "secondary") {
    variantStyles =
      "liquid-glass bg-transparent text-[var(--btn-secondary-fg)] border border-[var(--btn-secondary-border)] hover:bg-[var(--btn-secondary-hover-bg)]";
  } else if (variant === "danger") {
    variantStyles =
      "liquid-glass bg-transparent text-[var(--danger)] border border-[var(--border)] hover:border-[var(--danger)] hover:bg-[var(--surface-2)]";
  } else if (variant === "ghost") {
    variantStyles =
      "liquid-glass bg-transparent text-[var(--text-muted)] border border-transparent hover:text-[var(--text)] hover:bg-[var(--surface-2)]";
  }

  return (
    <button
      className={`${baseStyles} ${sizeStyles} ${variantStyles} ${className}`}
      disabled={disabled}
      {...props}
    >
      {children}
    </button>
  );
};
