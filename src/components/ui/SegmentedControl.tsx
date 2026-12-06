import React, { useRef } from "react";

export interface SegmentedControlOption<T extends string> {
  value: T;
  label: string;
}

export interface SegmentedControlProps<T extends string> {
  id?: string;
  label?: string;
  hint?: string;
  value: T;
  onChange: (value: T) => void;
  options: SegmentedControlOption<T>[];
  className?: string;
}

export function SegmentedControl<T extends string>({
  label,
  hint,
  value,
  onChange,
  options,
  className = "",
}: SegmentedControlProps<T>): React.ReactElement {
  const buttonRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const handleKeyDown = (e: React.KeyboardEvent, index: number) => {
    let nextIndex = index;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") {
      e.preventDefault();
      nextIndex = (index + 1) % options.length;
    } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
      e.preventDefault();
      nextIndex = (index - 1 + options.length) % options.length;
    } else if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      onChange(options[index].value);
      return;
    } else {
      return;
    }

    buttonRefs.current[nextIndex]?.focus();
    onChange(options[nextIndex].value);
  };

  return (
    <div className={`flex flex-col gap-1.5 w-full ${className}`}>
      {label && (
        <span className="text-xs font-medium text-[var(--text-muted)] select-none">
          {label}
        </span>
      )}
      <div
        role="group"
        aria-label={label}
        className="liquid-glass inline-flex h-[40px] min-h-[40px] p-1 rounded-full bg-[var(--surface-2)] border border-[var(--border)] gap-1 w-full items-stretch"
      >
        {options.map((opt, i) => {
          const isSelected = value === opt.value;
          return (
            <button
              key={opt.value}
              ref={(el) => (buttonRefs.current[i] = el)}
              type="button"
              aria-pressed={isSelected}
              tabIndex={isSelected ? 0 : -1}
              onClick={() => onChange(opt.value)}
              onKeyDown={(e) => handleKeyDown(e, i)}
              className={`flex-1 h-full flex items-center justify-center px-3 py-1 text-xs rounded-full transition-colors duration-[var(--dur-ui)] ease-[cubic-bezier(0.2,0.8,0.2,1)] select-none cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-[#F5D076]/40 ${
                isSelected
                  ? "bg-[var(--butter)] text-[var(--on-butter)] font-medium border border-[var(--btn-primary-border)]"
                  : "bg-transparent text-[var(--text-muted)] hover:text-[var(--text)] border border-transparent"
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
      {hint && (
        <span className="text-xs text-[var(--text-muted)] leading-normal select-none">
          {hint}
        </span>
      )}
    </div>
  );
}
