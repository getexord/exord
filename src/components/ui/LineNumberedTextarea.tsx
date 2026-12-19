import React, { useMemo } from "react";

interface LineNumberedTextareaProps
  extends Omit<
    React.TextareaHTMLAttributes<HTMLTextAreaElement>,
    "value" | "className" | "style"
  > {
  value: string;
  /** Classes of the frame: size, border, background. */
  className?: string;
}

/** Shared by the textarea and its hidden copy, so both wrap at the same spot. */
const TEXT_CLASS =
  "py-4 pr-4 pl-[var(--gutter)] font-mono text-[11px] leading-[18px] whitespace-pre-wrap break-words";

/**
 * Textarea with line numbers like in a code editor. A hidden copy of the text
 * sets the height and carries the numbers, so a wrapped line keeps one number
 * at its first row and the numbers scroll together with the text.
 */
export const LineNumberedTextarea: React.FC<LineNumberedTextareaProps> = ({
  value,
  className = "",
  ...textareaProps
}) => {
  const lines = useMemo(() => value.split(/\r\n|\r|\n/), [value]);
  const digits = Math.max(2, String(lines.length).length);

  return (
    <div className={`relative overflow-hidden ${className}`}>
      <div className="custom-scrollbar absolute inset-0 overflow-y-auto overflow-x-hidden scroll-py-4">
        <div
          className="relative min-h-full font-mono text-[11px]"
          style={{ "--gutter": `calc(${digits}ch + 28px)` } as React.CSSProperties}
        >
          <div aria-hidden="true" className={`${TEXT_CLASS} pointer-events-none select-none`}>
            {lines.map((line, i) => (
              <div key={i} className="relative">
                <span className="absolute top-0 right-full mr-3 tabular-nums text-[var(--text-muted)] opacity-70">
                  {i + 1}
                </span>
                {/* The zero-width space gives an empty line its height. */}
                <span className="invisible">{line || "\u200b"}</span>
              </div>
            ))}
          </div>
          <textarea
            {...textareaProps}
            value={value}
            className={`${TEXT_CLASS} absolute inset-0 block w-full h-full m-0 border-0 bg-transparent text-[var(--text)] resize-none overflow-hidden select-text focus:outline-none`}
          />
        </div>
      </div>
    </div>
  );
};
