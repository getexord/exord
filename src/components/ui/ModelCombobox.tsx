import React, { useState, useEffect, useRef, useId, useMemo, useCallback } from "react";
import { useTranslation } from "react-i18next";
import { invoke } from "@tauri-apps/api/core";
import { ChevronDown, Check, RotateCw, AlertCircle, Loader2 } from "lucide-react";
import { ProviderMark } from "./ProviderMark";
import { getProvider } from "../../data/providers";

export interface ModelComboboxProps {
  id: string;
  label?: string;
  hint?: string;
  placeholder?: string;
  value: string;
  providerId: string;
  profileId?: string;
  customUrl?: string;
  apiKey?: string;
  refreshTrigger?: number | string;
  onModelsLoaded?: (models: string[]) => void;
  onChange: (value: string) => void;
  className?: string;
}

const sessionModelCache = new Map<string, string[]>();

/** Wait for typing to pause before using an API key typed in a form to list models. */
const API_KEY_DEBOUNCE_MS = 800;

function parseErrorCode(err: unknown): string {
  if (typeof err === "object" && err !== null && "code" in err) {
    return String((err as { code: unknown }).code);
  }
  const str = String(err);
  if (str.includes("NoKey")) return "NoKey";
  if (str.includes("Unauthorized")) return "Unauthorized";
  if (str.includes("RateLimited")) return "RateLimited";
  if (str.includes("Unsupported")) return "Unsupported";
  if (str.includes("Network")) return "Network";
  return "Network";
}

export const ModelCombobox: React.FC<ModelComboboxProps> = ({
  id,
  label,
  hint,
  placeholder,
  value,
  providerId,
  profileId,
  customUrl,
  apiKey,
  refreshTrigger,
  onModelsLoaded,
  onChange,
  className = "",
}) => {
  const { t } = useTranslation();
  const comboboxId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const listboxRef = useRef<HTMLUListElement>(null);
  const onModelsLoadedRef = useRef(onModelsLoaded);
  onModelsLoadedRef.current = onModelsLoaded;
  const fetchSeqRef = useRef(0);

  // A key being typed must not be sent to the provider on every keystroke, and a key
  // typed for one provider must never be used for another one while the debounce runs.
  const keyScope = `${providerId}|${profileId || ""}`;
  const [debounced, setDebounced] = useState({ scope: keyScope, key: apiKey });
  useEffect(() => {
    if (debounced.scope === keyScope && debounced.key === apiKey) return;
    const timer = window.setTimeout(
      () => setDebounced({ scope: keyScope, key: apiKey }),
      API_KEY_DEBOUNCE_MS
    );
    return () => window.clearTimeout(timer);
  }, [apiKey, keyScope, debounced]);
  const effectiveApiKey = apiKey && debounced.scope === keyScope ? debounced.key : undefined;

  const cacheKey = `${providerId}::${providerId === "custom" ? `${profileId || ""}::${(customUrl || "").trim()}` : ""}`;

  const [open, setOpen] = useState(false);
  const [inputValue, setInputValue] = useState(value);
  const [activeIndex, setActiveIndex] = useState(0);

  const [models, setModels] = useState<string[]>(() => sessionModelCache.get(cacheKey) || []);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setInputValue(value);
  }, [value]);

  const fetchModels = useCallback(async (force = false) => {
    if (!providerId) return;
    if (providerId === "custom" && !(customUrl || "").trim()) {
      setModels([]);
      setError(null);
      return;
    }

    const seq = ++fetchSeqRef.current;

    if (!force && sessionModelCache.has(cacheKey)) {
      const cached = sessionModelCache.get(cacheKey)!;
      setModels(cached);
      setError(null);
      onModelsLoadedRef.current?.(cached);
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const res = await invoke<string[]>("list_models", {
        providerId,
        customUrl: providerId === "custom" ? (customUrl || "").trim() || null : null,
        apiKey: effectiveApiKey?.trim() || null,
        profileId: profileId || null,
      });
      if (seq !== fetchSeqRef.current) return;
      sessionModelCache.set(cacheKey, res);
      setModels(res);
      onModelsLoadedRef.current?.(res);
    } catch (err: unknown) {
      if (seq !== fetchSeqRef.current) return;
      const code = parseErrorCode(err);
      setError(code);
      setModels([]);
    } finally {
      if (seq === fetchSeqRef.current) {
        setLoading(false);
      }
    }
  }, [providerId, profileId, customUrl, effectiveApiKey, cacheKey]);

  useEffect(() => {
    fetchModels(false);
  }, [fetchModels]);

  useEffect(() => {
    if (refreshTrigger !== undefined && refreshTrigger !== 0) {
      sessionModelCache.delete(cacheKey);
      fetchModels(true);
    }
  }, [fetchModels, cacheKey, refreshTrigger]);

  const filteredModels = useMemo(() => {
    const q = inputValue.trim().toLowerCase();
    if (!q) return models;
    return models.filter((m) => m.toLowerCase().includes(q));
  }, [inputValue, models]);

  const flatItems = useMemo(() => {
    const items: ({ type: "model"; id: string } | { type: "custom"; id: string })[] = [];
    for (const m of filteredModels) {
      items.push({ type: "model", id: m });
    }
    const displayCustom = inputValue.trim() || value;
    if (displayCustom) {
      items.push({ type: "custom", id: displayCustom });
    }
    return items;
  }, [filteredModels, inputValue, value]);

  useEffect(() => {
    setActiveIndex((prev) => Math.max(0, Math.min(prev, flatItems.length - 1)));
  }, [flatItems.length]);

  const selectItem = (index: number) => {
    const item = flatItems[index];
    if (!item) return;
    setInputValue(item.id);
    onChange(item.id);
    setOpen(false);
    inputRef.current?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        if (models.length === 0 && !loading && !error) fetchModels();
      } else {
        setActiveIndex((prev) => (prev < flatItems.length - 1 ? prev + 1 : prev));
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        if (models.length === 0 && !loading && !error) fetchModels();
      } else {
        setActiveIndex((prev) => (prev > 0 ? prev - 1 : 0));
      }
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (open && flatItems.length > 0) {
        selectItem(activeIndex);
      } else {
        onChange(inputValue.trim());
      }
    } else if (e.key === "Escape") {
      e.preventDefault();
      if (open) {
        setOpen(false);
        setInputValue(value);
      }
    } else if (e.key === "Tab") {
      if (open) {
        setOpen(false);
      }
    }
  };

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (
        inputRef.current &&
        !inputRef.current.contains(e.target as Node) &&
        listboxRef.current &&
        !listboxRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [open]);

  useEffect(() => {
    if (!open || !listboxRef.current) return;
    const activeEl = listboxRef.current.querySelector(`[data-index="${activeIndex}"]`);
    if (activeEl) {
      activeEl.scrollIntoView({ block: "nearest" });
    }
  }, [activeIndex, open]);

  const getErrorMessage = (code: string) => {
    switch (code) {
      case "NoKey":
        return t("model.error_no_key");
      case "Unauthorized":
        return t("model.error_unauthorized");
      case "RateLimited":
        return t("model.error_rate_limited");
      case "Unsupported":
        return t("model.error_unsupported");
      case "Network":
      default:
        return t("model.error_network");
    }
  };

  const currentProvider = getProvider(providerId);
  const providerLabel = currentProvider ? t(`settings.provider.${currentProvider.id}`) : providerId;
  const providerLetter = (providerLabel[0] || "?").toUpperCase();

  return (
    <div className={`flex flex-col gap-1.5 w-full relative ${className}`}>
      {label && (
        <label
          htmlFor={id}
          className="text-xs font-medium text-[var(--text-muted)] select-none"
        >
          {label}
        </label>
      )}

      <div className="relative w-full">
        <div className="absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none flex items-center justify-center z-10">
          <ProviderMark
            providerId={providerId}
            modelId={inputValue || value}
            letter={providerLetter}
            size="sm"
          />
        </div>
        <input
          ref={inputRef}
          id={id}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-autocomplete="list"
          aria-controls={`${comboboxId}-listbox`}
          aria-haspopup="listbox"
          value={inputValue}
          placeholder={placeholder || t("model.search_placeholder")}
          spellCheck={false}
          autoCorrect="off"
          autoCapitalize="off"
          onFocus={() => {
            setOpen(true);
            if (models.length === 0 && !loading && !error) fetchModels();
          }}
          onChange={(e) => {
            const nextVal = e.target.value;
            setInputValue(nextVal);
            onChange(nextVal.trim());
            if (!open) setOpen(true);
            setActiveIndex(0);
          }}
          onBlur={() => {
            const trimmed = inputValue.trim();
            if (trimmed !== value) {
              onChange(trimmed);
            }
          }}
          onKeyDown={handleKeyDown}
          className="liquid-glass w-full h-[40px] min-h-[40px] pl-10 pr-9 py-2 font-mono text-xs rounded-full bg-[var(--card-surface-recess)] text-[var(--text)] border border-[var(--card-border)] placeholder:text-[var(--text-muted)] transition-colors duration-[var(--dur-ui)] ease-[cubic-bezier(0.2,0.8,0.2,1)] focus:outline-none focus:ring-1 focus:ring-[var(--input-focus-ring)] focus:border-[var(--mark)]"
        />
        <button
          type="button"
          tabIndex={-1}
          aria-label="Toggle model list"
          onClick={() => {
            if (!open) {
              setOpen(true);
              if (models.length === 0 && !loading && !error) fetchModels();
            } else {
              setOpen(false);
            }
            inputRef.current?.focus();
          }}
          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text)] transition-colors cursor-pointer select-none"
        >
          <ChevronDown
            className={`w-4 h-4 transition-transform duration-[120ms] ${open ? "rotate-180" : ""}`}
            strokeWidth={2}
          />
        </button>

        {open && (
          <ul
            ref={listboxRef}
            id={`${comboboxId}-listbox`}
            role="listbox"
            tabIndex={-1}
            className="liquid-glass glass-popover absolute z-50 mt-1 w-full max-h-72 overflow-y-auto rounded-2xl bg-[var(--surface)] border border-[var(--border-strong)] focus:outline-none py-1 model-combobox-dropdown custom-scrollbar"
            style={{
              animation: "model-combobox-enter 120ms cubic-bezier(0.2, 0.8, 0.2, 1) 1",
            }}
          >
            <style>{`
              @keyframes model-combobox-enter {
                0% { opacity: 0; transform: translateY(-3px); }
                100% { opacity: 1; transform: translateY(0); }
              }
              @media (prefers-reduced-motion: reduce) {
                .model-combobox-dropdown {
                  animation: none !important;
                }
              }
            `}</style>

            <li role="presentation" className="px-3 py-1.5 border-b border-[var(--border)] flex items-center justify-between text-xs select-none">
              <span className="text-[11px] font-medium text-[var(--text-muted)] uppercase tracking-wider">
                {loading ? t("model.loading") : `${models.length} models`}
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  fetchModels(true);
                }}
                disabled={loading}
                className="flex items-center gap-1 text-[11px] text-[var(--link)] hover:underline focus:outline-none focus-visible:ring-1 focus-visible:ring-[var(--input-focus-ring)] rounded px-1 cursor-pointer disabled:opacity-50"
              >
                <RotateCw className={`w-3 h-3 ${loading ? "animate-spin" : ""}`} />
                {t("model.refresh")}
              </button>
            </li>

            {loading && (
              <li role="presentation" className="px-3 py-4 flex items-center justify-center gap-2 text-xs text-[var(--text-muted)] select-none">
                <Loader2 className="w-4 h-4 animate-spin text-[var(--text-muted)]" />
                <span>{t("model.loading")}</span>
              </li>
            )}

            {!loading && error && (
              <li role="presentation" className="px-3 py-3 mx-1 my-1 rounded-xl bg-[var(--warning-bg)] border border-[var(--border)] text-xs text-[var(--warning)] select-none flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={2} />
                <span className="leading-tight">{getErrorMessage(error)}</span>
              </li>
            )}

            {!loading && !error && models.length === 0 && (
              <li role="presentation" className="px-3 py-3 text-xs text-[var(--text-muted)] select-none text-center">
                {t("model.empty")}
              </li>
            )}

            {!loading && !error && models.length > 0 && filteredModels.length === 0 && (
              <li role="presentation" className="px-3 py-3 text-xs text-[var(--text-muted)] select-none text-center">
                {t("model.no_match")}
              </li>
            )}

            {!loading && filteredModels.map((m, itemIdx) => {
              const isSelected = m === value;
              const isActive = itemIdx === activeIndex;

              return (
                <li
                  key={m}
                  role="option"
                  id={`${comboboxId}-opt-${itemIdx}`}
                  data-index={itemIdx}
                  aria-selected={isSelected}
                  onClick={() => selectItem(itemIdx)}
                  onMouseEnter={() => setActiveIndex(itemIdx)}
                  className={`flex items-center justify-between gap-3 px-3 py-2 cursor-pointer text-xs ${
                    isActive
                      ? "bg-[var(--surface-2)] font-semibold text-[var(--text)]"
                      : "hover:bg-[var(--surface-2)]"
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <ProviderMark
                      providerId={providerId}
                      modelId={m}
                      letter={providerLetter}
                      size="sm"
                    />
                    <span className="font-mono text-xs text-[var(--text)] truncate">
                      {m}
                    </span>
                  </div>
                  {isSelected && (
                    <Check
                      className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0"
                      strokeWidth={2}
                    />
                  )}
                </li>
              );
            })}

            {(() => {
              const displayCustomId = inputValue.trim() || value || "model-id";
              const customIdx = flatItems.length - 1;
              const isActive = customIdx === activeIndex;
              return (
                <li
                  role="option"
                  id={`${comboboxId}-opt-custom`}
                  data-index={customIdx}
                  aria-selected={value === displayCustomId}
                  onClick={() => selectItem(customIdx)}
                  onMouseEnter={() => setActiveIndex(customIdx)}
                  className={`mt-1 border-t border-[var(--border)] px-3 py-2 cursor-pointer text-xs select-none flex items-center justify-between ${
                    isActive
                      ? "bg-[var(--surface-2)] font-semibold text-[var(--text)]"
                      : "hover:bg-[var(--surface-2)]"
                  }`}
                >
                  <div className="flex items-center gap-2.5 truncate">
                    <ProviderMark
                      providerId={providerId}
                      modelId={displayCustomId}
                      letter={providerLetter}
                      size="sm"
                    />
                    <div className="flex items-center gap-1.5 truncate">
                      <span className="text-[var(--text-muted)] font-sans">
                        {t("model.use_this_id")}:
                      </span>
                      <span className="font-mono font-medium text-[var(--text)] truncate">
                        "{displayCustomId}"
                      </span>
                    </div>
                  </div>
                  {value === displayCustomId && (
                    <Check
                      className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0"
                      strokeWidth={2}
                    />
                  )}
                </li>
              );
            })()}
          </ul>
        )}
      </div>

      {hint && (
        <span className="text-xs text-[var(--text-muted)] leading-normal select-none">
          {hint}
        </span>
      )}
    </div>
  );
};
