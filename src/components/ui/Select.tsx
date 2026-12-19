import React from "react";

export interface SelectOption {
  value: string;
  label: string;
}

export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  hint?: string;
  options: SelectOption[];
}

export const Select: React.FC<SelectProps> = ({
  label,
  hint,
  options,
  id,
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
      <select
        id={id}
        disabled={disabled}
        className={`liquid-glass w-full h-[40px] min-h-[40px] px-4 py-2 text-sm rounded-full bg-[var(--surface)] text-[var(--text)] border border-[var(--border-strong)] transition-colors duration-[var(--dur-ui)] ease-[cubic-bezier(0.2,0.8,0.2,1)] focus:outline-none focus:ring-1 focus:ring-[var(--input-focus-ring)] focus:border-[var(--mark)] disabled:bg-[var(--disabled-bg)] disabled:text-[var(--disabled-fg)] disabled:cursor-not-allowed ${className}`}
        {...props}
      >
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
      {hint && (
        <span className="text-xs text-[var(--text-muted)] leading-normal select-none">
          {hint}
        </span>
      )}
    </div>
  );
};
