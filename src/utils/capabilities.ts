import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { Capabilities } from "../types/platform";

/** Command users bind to a key when the desktop has no global shortcut API. */
export const TRIGGER_COMMAND = "exord --trigger";

/** What the app can do on this system. `null` until it is known or if it cannot be read. */
export const loadCapabilities = (): Promise<Capabilities | null> =>
  invoke<Capabilities>("get_capabilities").catch(() => null);

export const useCapabilities = (): Capabilities | null => {
  const [capabilities, setCapabilities] = useState<Capabilities | null>(null);
  useEffect(() => {
    let cancelled = false;
    void loadCapabilities().then((caps) => {
      if (!cancelled) setCapabilities(caps);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return capabilities;
};

/** True when the result cannot be pasted for the user and has to be pasted by hand. */
export const needsManualPaste = (caps: Capabilities | null): boolean =>
  caps !== null && caps.paste === "none";
