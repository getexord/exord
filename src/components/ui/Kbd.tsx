import React from "react";

export interface KbdProps extends React.HTMLAttributes<HTMLElement> {
  children: React.ReactNode;
  className?: string;
}

export const Kbd: React.FC<KbdProps> = ({ children, className = "", ...props }) => {
  return (
    <kbd
      className={`inline-flex items-center justify-center px-1.5 py-0.5 text-[11px] font-mono leading-none rounded-[var(--radius-kbd)] bg-[var(--kbd-bg)] text-[var(--text-muted)] border border-[var(--kbd-border)] select-none ${className}`}
      {...props}
    >
      {children}
    </kbd>
  );
};
