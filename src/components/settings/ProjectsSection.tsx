import React, { useState, useEffect, useRef, useCallback } from "react";
import { useTranslation } from "react-i18next";
import { invoke } from "@tauri-apps/api/core";
import {
  Folder,
  FolderGit2,
  RefreshCw,
  Trash2,
  AlertCircle,
  FolderOpen,
  Plus,
  X,
} from "lucide-react";
import { ProjectScanPreview, RegisteredProject } from "../../types/project";
import { AppSettings } from "../../types/settings";
import { BlockingPrivacyPreviewModal } from "../projects/BlockingPrivacyPreviewModal";
import { StartPromptEditorModal } from "../projects/StartPromptEditorModal";
import { SectionHeader, CountBadge, IconButton } from "./primitives";

interface ProjectsSectionProps {
  settings: AppSettings;
  onProjectsCountChange?: (count: number) => void;
  triggerAddProjectNonce?: number;
  onAddProjectTriggered?: () => void;
  modalOnly?: boolean;
}

export const ProjectsSection: React.FC<ProjectsSectionProps> = ({
  settings,
  onProjectsCountChange,
  triggerAddProjectNonce,
  onAddProjectTriggered,
  modalOnly = false,
}) => {
  const { t } = useTranslation();
  const [projects, setProjects] = useState<RegisteredProject[]>([]);
  const [licenseTier, setLicenseTier] = useState<string>("free");
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [activeScanPreview, setActiveScanPreview] =
    useState<ProjectScanPreview | null>(null);
  const [scanning, setScanning] = useState<boolean>(false);
  const [generating, setGenerating] = useState<boolean>(false);
  const [rescanTargetProject, setRescanTargetProject] =
    useState<RegisteredProject | null>(null);

  const [editingProject, setEditingProject] =
    useState<RegisteredProject | null>(null);
  const handledAddNonceRef = useRef<number>(0);

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      const [projList, tier] = await Promise.all([
        invoke<RegisteredProject[]>("get_projects"),
        invoke<string>("get_license_tier").catch(() => "free"),
      ]);
      setProjects(projList);
      setLicenseTier(tier);
      onProjectsCountChange?.(projList.length);
      setErrorMsg(null);
    } catch (err) {
      console.error("Failed to load projects:", err);
      setErrorMsg(String(err));
    } finally {
      setLoading(false);
    }
  }, [onProjectsCountChange]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const isFreeTier = licenseTier === "free";
  const isLimitReached = isFreeTier && projects.length >= 3;

  const handleAddProject = useCallback(async () => {
    if (isLimitReached) return;
    setErrorMsg(null);
    try {
      const selectedPath = await invoke<string | null>("pick_project_folder");
      if (!selectedPath) return;

      setScanning(true);
      const preview = await invoke<ProjectScanPreview>("scan_project", {
        path: selectedPath,
      });
      setRescanTargetProject(null);
      setActiveScanPreview(preview);
    } catch (err) {
      console.error("Failed to pick or scan project:", err);
      setErrorMsg(String(err));
    } finally {
      setScanning(false);
    }
  }, [isLimitReached]);

  useEffect(() => {
    if (!triggerAddProjectNonce || loading) return;
    if (triggerAddProjectNonce === handledAddNonceRef.current) return;
    handledAddNonceRef.current = triggerAddProjectNonce;
    onAddProjectTriggered?.();
    if (isLimitReached) {
      setErrorMsg(t("projects.limit_warning"));
      return;
    }
    if (!scanning) {
      void handleAddProject();
    }
  }, [
    triggerAddProjectNonce,
    loading,
    isLimitReached,
    scanning,
    onAddProjectTriggered,
    handleAddProject,
    t,
  ]);

  const handleRescanProject = async (proj: RegisteredProject) => {
    setErrorMsg(null);
    try {
      setScanning(true);
      const preview = await invoke<ProjectScanPreview>("scan_project", {
        path: proj.path,
      });
      setRescanTargetProject(proj);
      setActiveScanPreview(preview);
    } catch (err) {
      console.error("Failed to rescan project:", err);
      setErrorMsg(String(err));
    } finally {
      setScanning(false);
    }
  };

  const handleApproveScan = async (consent: boolean) => {
    if (!activeScanPreview) return;
    setGenerating(true);
    setErrorMsg(null);
    try {
      const generatedPrompt = await invoke<string>("generate_start_prompt", {
        payload: activeScanPreview.raw_payload,
        providerId: settings.provider,
        modelId: settings.model_id,
        existingPrompt: rescanTargetProject
          ? rescanTargetProject.start_prompt
          : null,
      });

      const updatedProject: RegisteredProject = {
        id: rescanTargetProject
          ? rescanTargetProject.id
          : "proj_" + Date.now(),
        name: activeScanPreview.project_name,
        path: activeScanPreview.root_path,
        start_prompt: generatedPrompt,
        last_scanned_at: new Date().toISOString(),
        external_api_consent: consent,
      };

      await invoke("save_project", { project: updatedProject });
      setActiveScanPreview(null);
      setRescanTargetProject(null);
      await loadData();
    } catch (err) {
      console.error("Failed to generate or save start prompt:", err);
      setErrorMsg(String(err));
    } finally {
      setGenerating(false);
    }
  };

  const handleDeleteProject = async (id: string) => {
    try {
      await invoke("delete_project", { id });
      await loadData();
    } catch (err) {
      console.error("Failed to delete project:", err);
      setErrorMsg(String(err));
    }
  };

  const handleSaveEditedPrompt = async (updatedPrompt: string) => {
    if (!editingProject) return;
    const updated = {
      ...editingProject,
      start_prompt: updatedPrompt,
    };
    await invoke("save_project", { project: updated });
    setEditingProject(null);
    await loadData();
  };

  const formatTimestamp = (iso: string) => {
    try {
      const d = new Date(iso);
      return d.toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch {
      return iso;
    }
  };

  if (modalOnly) {
    return (
      <>
        {errorMsg && (
          <div
            className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[60] liquid-glass flex items-center gap-2 px-4 py-2 rounded-full bg-[var(--card-surface)] border border-[var(--card-border-strong)] text-[12px] text-[var(--danger)] shadow-lg max-w-[90vw]"
            role="alert"
          >
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span className="truncate">{errorMsg}</span>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              className="p-0.5 rounded-full hover:bg-[var(--nav-hover-bg)] text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
              aria-label={t("common.close")}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {activeScanPreview && (
          <BlockingPrivacyPreviewModal
            preview={activeScanPreview}
            providerName={settings.provider}
            isGenerating={generating}
            onApprove={handleApproveScan}
            onCancel={() => {
              setActiveScanPreview(null);
              setRescanTargetProject(null);
              setErrorMsg(null);
            }}
          />
        )}
      </>
    );
  }

  return (
    <div className="flex flex-col gap-5 settings-stagger">
      <SectionHeader
        title={t("settings.projects.title")}
        description={t("settings.projects.subtitle")}
        actions={
          <>
            <CountBadge count={projects.length} max={3} />
            <IconButton
              variant="primary"
              onClick={handleAddProject}
              disabled={isLimitReached || scanning}
              title={
                isLimitReached
                  ? t("projects.limit_warning")
                  : t("projects.add_project")
              }
              aria-label={t("projects.add_project")}
            >
              <Plus className="w-4 h-4 stroke-[2.2]" />
            </IconButton>
          </>
        }
      />

      {errorMsg && (
        <div
          className="liquid-glass flex items-center gap-2 px-3.5 py-2.5 rounded-2xl bg-[var(--card-surface)] border border-[var(--card-border-strong)] text-[12px] text-[var(--danger)]"
          role="alert"
        >
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span className="truncate">{errorMsg}</span>
        </div>
      )}

      {loading && (
        <div className="py-12 flex flex-col items-center justify-center gap-2 text-[var(--text-muted)] text-[12px]">
          <RefreshCw className="w-5 h-5 animate-spin" />
          <span>{t("common.loading")}</span>
        </div>
      )}

      {!loading && projects.length === 0 && (
        <div
          className="liquid-glass py-12 px-6 flex flex-col items-center justify-center text-center gap-3 rounded-3xl bg-[var(--card-surface)] border border-[var(--card-border)]"
        >
          <div className="p-3 rounded-2xl bg-[var(--card-surface-recess)] text-[var(--text-muted)]">
            <FolderGit2 className="w-7 h-7 stroke-[1.5]" />
          </div>
          <div className="max-w-xs">
            <h3 className="text-[13px] font-semibold text-[var(--text)]">
              {t("projects.empty_title")}
            </h3>
            <p className="text-[12px] text-[var(--text-muted)] mt-1 leading-relaxed">
              {t("projects.empty_description")}
            </p>
          </div>
          <button
            type="button"
            onClick={handleAddProject}
            className="mt-1 text-[12px] font-medium text-[var(--link)] hover:underline flex items-center gap-1.5 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--input-focus-ring)] rounded"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            {t("projects.add_first_project")}
          </button>
        </div>
      )}

      {!loading && projects.length > 0 && (
        <div className="flex flex-col gap-3">
          {projects.map((proj) => (
            <div
              key={proj.id}
              className="liquid-glass rounded-3xl border border-[var(--card-border)] bg-[var(--card-surface)] transition-[border-color] duration-[var(--dur-ui)] hover:border-[var(--card-border-strong)] overflow-hidden"
                >
              {/* Upper info zone */}
              <div className="p-4 flex items-start justify-between gap-4">
                <div className="flex items-start gap-3.5 min-w-0 flex-1 select-none">
                  <Folder
                    className="w-6 h-6 text-[var(--gold-accent)] stroke-[1.8] shrink-0 mt-0.5"
                    aria-hidden="true"
                  />

                  <div className="flex flex-col min-w-0">
                    <h3 className="text-[14px] font-semibold text-[var(--text)] tracking-tight truncate leading-tight">
                      {proj.name}
                    </h3>
                    <p className="text-[11px] font-mono text-[var(--text-muted)] truncate leading-tight mt-1 tabular-nums">
                      {proj.path}
                    </p>
                    <div className="flex items-center gap-1.5 mt-1.5">
                      <span
                        className="w-1.5 h-1.5 rounded-full shrink-0"
                        style={{ backgroundColor: "var(--status-dot-active)" }}
                        aria-hidden="true"
                      />
                      <span className="text-[11px] text-[var(--text-muted)] truncate">
                        {t("projects.scanned_at")}{" "}
                        {formatTimestamp(proj.last_scanned_at)}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="shrink-0 pt-0.5">
                  <button
                    type="button"
                    onClick={() => handleDeleteProject(proj.id)}
                    className="liquid-glass p-1.5 rounded-full text-[var(--text-muted)] hover:text-[var(--danger)] hover:bg-[var(--danger)]/10 transition-[color,background-color] duration-[var(--dur-ui)] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--input-focus-ring)] opacity-60 hover:opacity-100"
                    title={t("projects.delete_tooltip")}
                    aria-label={t("common.delete")}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Lower actions zone: inset rounded sub-panel */}
              <div className="px-3 pb-3 sm:px-4 sm:pb-4">
                <div className="liquid-glass rounded-full bg-[var(--subpanel-surface)] border border-[var(--subpanel-border)] px-3 py-2.5 flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => handleRescanProject(proj)}
                    disabled={scanning}
                    className="liquid-glass rounded-full px-3.5 py-1.5 text-[12px] font-medium text-[var(--text)] bg-[var(--card-surface)] border border-[var(--card-border)] hover:bg-[var(--card-surface-hover)] hover:border-[var(--card-border-strong)] transition-[background-color,border-color,transform] duration-[var(--dur-ui)] cursor-pointer active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--input-focus-ring)] disabled:opacity-50 flex items-center gap-1.5"
                    title={t("projects.rescan_tooltip")}
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    {t("projects.rescan")}
                  </button>

                  <button
                    type="button"
                    onClick={() => setEditingProject(proj)}
                    className="liquid-glass rounded-full px-3.5 py-1.5 text-[12px] font-medium text-[var(--text)] bg-[var(--card-surface)] border border-[var(--card-border)] hover:bg-[var(--card-surface-hover)] hover:border-[var(--card-border-strong)] transition-[background-color,border-color,transform] duration-[var(--dur-ui)] cursor-pointer active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--input-focus-ring)]"
                    title={t("projects.edit_prompt_tooltip")}
                  >
                    {t("projects.edit_prompt")}
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {activeScanPreview && (
        <BlockingPrivacyPreviewModal
          preview={activeScanPreview}
          providerName={settings.provider}
          isGenerating={generating}
          onApprove={handleApproveScan}
          onCancel={() => {
            setActiveScanPreview(null);
            setRescanTargetProject(null);
            setErrorMsg(null);
          }}
        />
      )}

      {editingProject && (
        <StartPromptEditorModal
          project={editingProject}
          onSave={handleSaveEditedPrompt}
          onClose={() => setEditingProject(null)}
        />
      )}
    </div>
  );
};
