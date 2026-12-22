import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { invoke } from "@tauri-apps/api/core";
import { AppSettings } from "../../types/settings";
import { SettingsGroup, Switch } from "./primitives";

interface DailyUseGroupProps {
  settings: AppSettings;
  onChange: (updated: Partial<AppSettings>) => void;
}

interface ToggleRowProps {
  title: string;
  description: string;
  checked: boolean;
  onChange: (value: boolean) => void;
  error?: string | null;
}

const ToggleRow: React.FC<ToggleRowProps> = ({
  title,
  description,
  checked,
  onChange,
  error,
}) => (
  <div className="flex items-center justify-between gap-4 px-4 py-3.5">
    <div className="flex flex-col gap-0.5 min-w-0">
      <span className="text-[13.5px] font-medium text-[var(--text)] tracking-tight leading-tight">
        {title}
      </span>
      <p className="text-[12px] text-[var(--text-muted)] leading-relaxed max-w-md">
        {description}
      </p>
      {error && (
        <p role="alert" className="text-[12px] text-[var(--danger)] font-medium">
          {error}
        </p>
      )}
    </div>
    <Switch checked={checked} onChange={onChange} aria-label={title} />
  </div>
);

/** What happens around the shortcut: improve at once, start with the system. */
export const DailyUseGroup: React.FC<DailyUseGroupProps> = ({ settings, onChange }) => {
  const { t } = useTranslation();
  // The operating system keeps this one, so it is read from there and not from the settings.
  const [autostart, setAutostart] = useState<boolean>(false);
  const [autostartFailed, setAutostartFailed] = useState<boolean>(false);

  useEffect(() => {
    let mounted = true;
    invoke<boolean>("get_autostart")
      .then((enabled) => mounted && setAutostart(enabled === true))
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

  const handleAutostart = async (enabled: boolean) => {
    setAutostart(enabled);
    setAutostartFailed(false);
    try {
      setAutostart(await invoke<boolean>("set_autostart", { enabled }));
    } catch {
      setAutostart(!enabled);
      setAutostartFailed(true);
    }
  };

  return (
    <SettingsGroup eyebrow={t("settings.shortcut.daily_eyebrow")}>
      <ToggleRow
        title={t("settings.shortcut.sharpen_on_trigger_title")}
        description={t("settings.shortcut.sharpen_on_trigger_desc")}
        checked={settings.sharpen_on_trigger === true}
        onChange={(v) => onChange({ sharpen_on_trigger: v })}
      />
      <ToggleRow
        title={t("settings.shortcut.autostart_title")}
        description={t("settings.shortcut.autostart_desc")}
        checked={autostart}
        onChange={(v) => void handleAutostart(v)}
        error={autostartFailed ? t("settings.shortcut.autostart_error") : null}
      />
    </SettingsGroup>
  );
};
