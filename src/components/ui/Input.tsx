import React from "react";

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  hint?: string;
  mono?: boolean;
}

export const Input: React.FC<InputProps> = ({
  label,
  error,
  hint,
  id,
  mono = false,
  className = "",
  disabled,
  ...props
}) => {
  return (
    <div className="flex flex-col gap-1.5 w-full">
      {label && (
        <label
          htmlFor={id}
          className="text-xs font-medium text-[var(--text-muted)] select-none"
        >
          {label}
        </label>
      )}
      <input
        id={id}
        disabled={disabled}
        spellCheck={props.spellCheck ?? false}
        autoCorrect={props.autoCorrect ?? "off"}
        autoCapitalize={props.autoCapitalize ?? "off"}
        className={`liquid-glass w-full h-[40px] min-h-[40px] px-4 py-2 text-sm rounded-full bg-[var(--surface)] text-[var(--text)] border border-[var(--border-strong)] placeholder:text-[var(--text-muted)] transition-colors duration-[var(--dur-ui)] ease-[cubic-bezier(0.2,0.8,0.2,1)] focus:outline-none focus:ring-1 focus:ring-[var(--input-focus-ring)] focus:border-[var(--mark)] disabled:bg-[var(--disabled-bg)] disabled:text-[var(--disabled-fg)] disabled:cursor-not-allowed ${
          mono ? "font-mono text-xs" : ""
        } ${error ? "border-[var(--danger)]" : ""} ${className}`}
        {...props}
      />
      {error ? (
        <span className="text-xs text-[var(--danger)] leading-normal">{error}</span>
      ) : hint ? (
        <span className="text-xs text-[var(--text-muted)] leading-normal select-none">
          {hint}
        </span>
      ) : null}
    </div>
  );
};
