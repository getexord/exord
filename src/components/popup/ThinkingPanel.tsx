import React, { useEffect, useState } from "react";

const LINES = ["w-full", "w-11/12", "w-full", "w-4/5", "w-2/3"];

/** Seconds since the request started, so a slow model does not look like a frozen window. */
export const ElapsedSeconds: React.FC = () => {
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    const started = performance.now();
    const timer = window.setInterval(
      () => setSeconds(Math.floor((performance.now() - started) / 1000)),
      250
    );
    return () => window.clearInterval(timer);
  }, []);

  return <span className="font-mono tabular-nums">{seconds}s</span>;
};

/** Placeholder with the shape of the result, under the prompt that is being improved. */
export const ThinkingPanel: React.FC<{ original: string }> = ({ original }) => (
  <div className="liquid-glass rounded-2xl border border-[var(--card-border)] bg-[var(--card-surface-recess)] overflow-hidden">
    <p className="px-3.5 py-2.5 text-[11px] leading-relaxed text-[var(--text-muted)] line-clamp-2 break-words">
      {original}
    </p>
    <div
      aria-hidden="true"
      className="px-3.5 py-4 flex flex-col gap-3 border-t border-[var(--hairline)] bg-[var(--card-surface)]"
    >
      {LINES.map((width, index) => (
        <span
          key={index}
          className={`h-2 rounded-full bg-[var(--surface-3)] animate-pulse ${width}`}
          style={{ animationDelay: `${index * 120}ms` }}
        />
      ))}
    </div>
  </div>
);
