import React from "react";
import { Mascot } from "../common/Mascot";
import type { MascotState } from "../common/Mascot";

interface PopupHeaderProps {
  title: string;
  subtitle?: React.ReactNode;
  /** `null` when the mascot is hidden in Appearance. */
  mascot: MascotState | null;
  children?: React.ReactNode;
}

/** The same header in every state, so the popup does not jump when the state changes. */
export const PopupHeader: React.FC<PopupHeaderProps> = ({
  title,
  subtitle,
  mascot,
  children,
}) => (
  <div
    data-tauri-drag-region
    className="flex items-center gap-3 min-h-[44px] select-none"
  >
    {mascot && (
      <div className="pointer-events-none shrink-0 w-11 h-11 flex items-center justify-center overflow-visible">
        <Mascot state={mascot} size={44} className="overflow-visible" />
      </div>
    )}
    <div className="flex-1 min-w-0 flex flex-col gap-1 pointer-events-none">
      <h2 className="text-[14px] font-semibold text-[var(--text)] tracking-tight leading-tight truncate">
        {title}
      </h2>
      {subtitle && (
        <div className="flex items-center gap-1.5 min-w-0 text-[11px] text-[var(--text-muted)] leading-tight">
          {subtitle}
        </div>
      )}
    </div>
    {children && <div className="shrink-0">{children}</div>}
  </div>
);
