import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { invoke } from "@tauri-apps/api/core";
import { Copy, Check, RotateCcw, Globe } from "lucide-react";

const WEBSITE_URL = "https://getexord.xyz";
import { AppStats } from "../../types/stats";
import { AppSettings } from "../../types/settings";
import { SectionHeader, IconButton } from "./primitives";

interface StatsSectionProps {
  settings?: AppSettings | null;
}

export const StatsSection: React.FC<StatsSectionProps> = () => {
  const { t, i18n } = useTranslation();
  const [stats, setStats] = useState<AppStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    loadStats();
  }, []);

  const loadStats = async () => {
    try {
      setLoading(true);
      const data = await invoke<AppStats>("get_stats");
      setStats(data);
    } catch {
      setStats({
        total_sharpened: 0,
        total_applied: 0,
        total_copied: 0,
        rate_limit_errors: 0,
        avg_latency_ms: 0,
        complexity_counts: { trivial: 0, small: 0, medium: 0, large: 0 },
      });
    } finally {
      setLoading(false);
    }
  };

  const handleCopyStats = async () => {
    try {
      const summary = await invoke<string>("get_stats_summary");
      await navigator.clipboard.writeText(summary);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      if (stats) {
        const rate =
          stats.total_sharpened > 0
            ? ((stats.total_applied / stats.total_sharpened) * 100).toFixed(0)
            : "0";
        const text = `Exord Stats: ${stats.total_sharpened} sharpened, ${stats.total_applied} applied (${rate}%), ${stats.total_copied} copied, avg latency ${stats.avg_latency_ms}ms.`;
        await navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }
    }
  };

  const handleResetStats = async () => {
    try {
      const resetted = await invoke<AppStats>("reset_stats");
      setStats(resetted);
    } catch {
      // Ignore reset error
    }
  };

  const handleOpenWebsite = async () => {
    try {
      await invoke("open_external_url", { url: WEBSITE_URL });
    } catch (err) {
      console.error("Failed to open website:", err);
    }
  };

  const totalSharpened = stats?.total_sharpened || 0;
  const totalApplied = stats?.total_applied || 0;
  const applyRate =
    totalSharpened > 0
      ? ((totalApplied / totalSharpened) * 100).toFixed(0)
      : "0";

  const rateLimits = stats?.rate_limit_errors || 0;

  const trivialCount = stats?.complexity_counts?.trivial || 0;
  const smallCount = stats?.complexity_counts?.small || 0;
  const mediumCount = stats?.complexity_counts?.medium || 0;
  const largeCount = stats?.complexity_counts?.large || 0;
  const isAllZero =
    trivialCount === 0 &&
    smallCount === 0 &&
    mediumCount === 0 &&
    largeCount === 0;

  // Ordered ember-to-white ramp for the complexity bar. Color never carries
  // meaning alone: the legend below pairs each swatch with a text label.
  const swatch = {
    trivial: "var(--ramp-1)",
    small: "var(--ramp-2)",
    medium: "var(--ramp-3)",
    large: "var(--ramp-4)",
    empty: "var(--card-surface-recess)",
  };

  return (
    <section className="flex flex-col gap-5 select-none settings-stagger">
      <SectionHeader
        title={t("settings.stats.title")}
        description={t("settings.stats.subtitle")}
        actions={
          <>
            <IconButton
              onClick={handleCopyStats}
              title={t("settings.stats.copy_tooltip")}
              aria-label={t("settings.stats.copy_tooltip")}
            >
              {copied ? (
                <Check className="w-3.5 h-3.5 text-[var(--success)]" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
            </IconButton>
            <button
              type="button"
              onClick={() => void handleOpenWebsite()}
              className="liquid-glass h-8 px-3 rounded-full inline-flex items-center gap-1.5 bg-[var(--card-surface-recess)] border border-[var(--card-border)] text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--nav-hover-bg)] transition-[background-color,color,transform] duration-[var(--dur-ui)] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--input-focus-ring)] active:scale-[0.98] whitespace-nowrap select-none"
              title={t("website.tooltip")}
            >
              <Globe className="w-3.5 h-3.5 shrink-0" />
              <span>{t("website.label")}</span>
            </button>
            <IconButton
              variant="danger"
              onClick={handleResetStats}
              title={t("settings.stats.reset_tooltip")}
              aria-label={t("settings.stats.reset_tooltip")}
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </IconButton>
          </>
        }
      />

      {/* Headline counters — one grouped card, vertical hairlines between columns */}
      <div
        className="liquid-glass rounded-card bg-[var(--card-surface)] border border-[var(--card-border)] px-5 py-4"
      >
        <div className="grid grid-cols-4 divide-x divide-[var(--hairline)]">
          <div className="flex flex-col pr-3">
            <span className="text-[11px] font-medium text-[var(--text-muted)]">
              {t("settings.stats.sharpened")}
            </span>
            <span className="text-[22px] font-semibold font-mono tabular-nums text-[var(--text)] leading-tight mt-1">
              {loading ? "…" : totalSharpened}
            </span>
          </div>

          <div className="flex flex-col px-4">
            <span className="text-[11px] font-medium text-[var(--text-muted)]">
              {t("settings.stats.applied")}
            </span>
            <div className="flex items-center gap-1.5 leading-tight mt-1">
              <span className="text-[22px] font-semibold font-mono tabular-nums text-[var(--text)]">
                {loading ? "…" : totalApplied}
              </span>
              <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold font-mono tabular-nums bg-[var(--butter)] text-[var(--on-butter)]">
                {applyRate}%
              </span>
            </div>
          </div>

          <div className="flex flex-col px-4">
            <span className="text-[11px] font-medium text-[var(--text-muted)]">
              {t("settings.stats.avg_latency")}
            </span>
            <div className="flex items-baseline gap-1 leading-tight mt-1">
              <span className="text-[22px] font-semibold font-mono tabular-nums text-[var(--text)]">
                {loading
                  ? "…"
                  : ((stats?.avg_latency_ms || 0) / 1000).toLocaleString(i18n.language, {
                      maximumFractionDigits: 1,
                    })}
              </span>
              <span className="text-[11px] text-[var(--text-muted)] font-mono">
                s
              </span>
            </div>
          </div>

          <div className="flex flex-col pl-4">
            <span className="text-[11px] font-medium text-[var(--text-muted)]">
              {t("settings.stats.rate_limits")}
            </span>
            <div className="flex items-center gap-1.5 leading-tight mt-1">
              <span className="text-[22px] font-semibold font-mono tabular-nums text-[var(--text)]">
                {loading ? "…" : rateLimits}
              </span>
              <div className="flex items-center gap-1">
                <span
                  className="w-1.5 h-1.5 rounded-full"
                  style={{
                    backgroundColor:
                      rateLimits === 0
                        ? "var(--status-dot-active)"
                        : "var(--status-dot-warning)",
                  }}
                />
                <span className="text-[11px] text-[var(--text-muted)] font-mono tabular-nums">
                  429
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Complexity distribution */}
      <div className="liquid-glass rounded-card bg-[var(--card-surface)] border border-[var(--card-border)] px-5 py-4 flex flex-col gap-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-[13px] font-semibold text-[var(--text)]">
            {t("settings.stats.complexity")}
          </h3>
          <span className="text-[11px] text-[var(--text-muted)] font-mono tabular-nums">
            {t("settings.stats.copied_times", {
              count: stats?.total_copied || 0,
            })}
          </span>
        </div>

        <div className="flex h-2.5 gap-1.5 w-full">
          <div
            style={{ flex: trivialCount || (isAllZero ? 1 : 0) }}
            className="h-full rounded-full transition-all duration-[var(--dur-ui)]"
            title={`${t("settings.stats.complexity_trivial")}: ${trivialCount}`}
          >
            <div
              className="w-full h-full rounded-full"
              style={{ backgroundColor: isAllZero ? swatch.empty : swatch.trivial }}
            />
          </div>
          <div
            style={{ flex: smallCount || (isAllZero ? 1 : 0) }}
            className="h-full rounded-full transition-all duration-[var(--dur-ui)]"
            title={`${t("settings.stats.complexity_small")}: ${smallCount}`}
          >
            <div
              className="w-full h-full rounded-full"
              style={{ backgroundColor: isAllZero ? swatch.empty : swatch.small }}
            />
          </div>
          <div
            style={{ flex: mediumCount || (isAllZero ? 1 : 0) }}
            className="h-full rounded-full transition-all duration-[var(--dur-ui)]"
            title={`${t("settings.stats.complexity_medium")}: ${mediumCount}`}
          >
            <div
              className="w-full h-full rounded-full"
              style={{ backgroundColor: isAllZero ? swatch.empty : swatch.medium }}
            />
          </div>
          <div
            style={{ flex: largeCount || (isAllZero ? 1 : 0) }}
            className="h-full rounded-full transition-all duration-[var(--dur-ui)]"
            title={`${t("settings.stats.complexity_large")}: ${largeCount}`}
          >
            <div
              className="w-full h-full rounded-full"
              style={{ backgroundColor: isAllZero ? swatch.empty : swatch.large }}
            />
          </div>
        </div>

        <div className="flex items-center gap-5 text-[11px] text-[var(--text-muted)] mt-0.5 flex-wrap">
          <div className="flex items-center gap-1.5">
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{ backgroundColor: swatch.trivial }}
            />
            <span>{t("settings.stats.complexity_trivial")}</span>
            <span className="font-semibold text-[var(--text)] ml-0.5 font-mono tabular-nums">
              {trivialCount}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{ backgroundColor: swatch.small }}
            />
            <span>{t("settings.stats.complexity_small")}</span>
            <span className="font-semibold text-[var(--text)] ml-0.5 font-mono tabular-nums">
              {smallCount}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{ backgroundColor: swatch.medium }}
            />
            <span>{t("settings.stats.complexity_medium")}</span>
            <span className="font-semibold text-[var(--text)] ml-0.5 font-mono tabular-nums">
              {mediumCount}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{ backgroundColor: swatch.large }}
            />
            <span>{t("settings.stats.complexity_large")}</span>
            <span className="font-semibold text-[var(--text)] ml-0.5 font-mono tabular-nums">
              {largeCount}
            </span>
          </div>
        </div>
      </div>

    </section>
  );
};
