"use client";

import React, { useState, useEffect, useMemo } from "react";
import { useRouter } from "next/navigation";
import { FolderNode } from "@/types";
import { useAuth } from "@/lib/auth-context";
import {
  buildCombinedSessionUrl,
  collectSingleFolderDecks,
  flattenFoldersForSelection,
  suggestCombinedTimerMinutes,
} from "@/lib/combined-session";
import {
  Layers,
  FileQuestion,
  Folder,
  FolderTree,
  Check,
  X,
  Shuffle,
  Clock,
  Infinity as InfinityIcon,
  Play,
  Sparkles,
  ShieldCheck,
} from "lucide-react";
import { cn } from "@/lib/utils";

interface FolderCombinedModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** When provided (e.g. from FolderTree), strictly locks selection to this folder */
  lockedFolder?: FolderNode | null;
  defaultMode?: "MCQ" | "FLASHCARD";
}

export function FolderCombinedModal({
  isOpen,
  onClose,
  lockedFolder,
  defaultMode = "MCQ",
}: FolderCombinedModalProps) {
  const router = useRouter();
  const { getUserFolders, getUserDecks } = useAuth();

  const [mode, setMode] = useState<"MCQ" | "FLASHCARD">(defaultMode);
  const [selectedFolderId, setSelectedFolderId] = useState<string>("");
  const [includeSubfolders, setIncludeSubfolders] = useState<boolean>(false);
  const [selectedDeckIds, setSelectedDeckIds] = useState<string[]>([]);

  // Count limit options: "ALL" | "20" | "50" | "100" | "CUSTOM"
  const [limitPreset, setLimitPreset] = useState<"20" | "50" | "100" | "ALL" | "CUSTOM">("ALL");
  const [customLimitInput, setCustomLimitInput] = useState<string>("30");
  const [shuffleEnabled, setShuffleEnabled] = useState<boolean>(true);

  // MCQ Timer options: "AUTO" | "UNLIMITED" | number string
  const [timerChoice, setTimerChoice] = useState<string>("AUTO");

  const userFolders = useMemo(() => (isOpen ? getUserFolders() : []), [isOpen, getUserFolders]);
  const masterDecks = useMemo(() => (isOpen ? getUserDecks() : []), [isOpen, getUserDecks]);

  const folderOptions = useMemo(
    () => flattenFoldersForSelection(userFolders, masterDecks),
    [userFolders, masterDecks]
  );

  // Active single target folder
  const activeFolder: FolderNode | null = useMemo(() => {
    if (lockedFolder) return lockedFolder;
    const found = folderOptions.find((f) => f.id === selectedFolderId);
    return found ? found.folder : folderOptions[0]?.folder || null;
  }, [lockedFolder, folderOptions, selectedFolderId]);

  // Initialize state whenever modal opens or lockedFolder changes
  useEffect(() => {
    if (!isOpen) return;

    setIncludeSubfolders(false);
    setLimitPreset("ALL");
    setShuffleEnabled(true);
    setTimerChoice("AUTO");

    let targetFolder: FolderNode | null = lockedFolder || null;
    if (!targetFolder && folderOptions.length > 0) {
      // Pick the first folder that has decks matching defaultMode (direct or in subfolders)
      const preferred =
        folderOptions.find((f) =>
          defaultMode === "MCQ" ? f.totalMcqDecks > 0 : f.totalFlashcardDecks > 0
        ) || folderOptions[0];
      setSelectedFolderId(preferred.id);
      targetFolder = preferred.folder;
    } else if (targetFolder) {
      setSelectedFolderId(targetFolder.id);
    }

    // Auto-select mode if lockedFolder has 0 decks in defaultMode but has decks in the other mode
    if (targetFolder) {
      const directMcq = collectSingleFolderDecks(targetFolder, masterDecks, "MCQ", false).filter(
        (d) => d.itemCount > 0
      );
      const totalMcq = collectSingleFolderDecks(targetFolder, masterDecks, "MCQ", true).filter(
        (d) => d.itemCount > 0
      );
      const directFc = collectSingleFolderDecks(
        targetFolder,
        masterDecks,
        "FLASHCARD",
        false
      ).filter((d) => d.itemCount > 0);
      const totalFc = collectSingleFolderDecks(
        targetFolder,
        masterDecks,
        "FLASHCARD",
        true
      ).filter((d) => d.itemCount > 0);

      let resolvedMode = defaultMode;
      if (defaultMode === "MCQ" && totalMcq.length === 0 && totalFc.length > 0) {
        resolvedMode = "FLASHCARD";
      } else if (defaultMode === "FLASHCARD" && totalFc.length === 0 && totalMcq.length > 0) {
        resolvedMode = "MCQ";
      }
      setMode(resolvedMode);

      // Default includeSubfolders stays false per user requirement, unless direct has 0 and user toggles it
      const initialDirect = resolvedMode === "MCQ" ? directMcq : directFc;
      setSelectedDeckIds(initialDirect.map((d) => d.deck.id));
    }
  }, [isOpen, lockedFolder, defaultMode]);

  // Eligible decks strictly inside `activeFolder` for current `mode` and `includeSubfolders`
  const directMcqCount = useMemo(
    () =>
      collectSingleFolderDecks(activeFolder, masterDecks, "MCQ", false).filter(
        (d) => d.itemCount > 0
      ).length,
    [activeFolder, masterDecks]
  );
  const subtreeMcqCount = useMemo(
    () =>
      collectSingleFolderDecks(activeFolder, masterDecks, "MCQ", true).filter(
        (d) => d.itemCount > 0
      ).length,
    [activeFolder, masterDecks]
  );
  const directFcCount = useMemo(
    () =>
      collectSingleFolderDecks(activeFolder, masterDecks, "FLASHCARD", false).filter(
        (d) => d.itemCount > 0
      ).length,
    [activeFolder, masterDecks]
  );
  const subtreeFcCount = useMemo(
    () =>
      collectSingleFolderDecks(activeFolder, masterDecks, "FLASHCARD", true).filter(
        (d) => d.itemCount > 0
      ).length,
    [activeFolder, masterDecks]
  );

  const availableDecks = useMemo(
    () =>
      collectSingleFolderDecks(activeFolder, masterDecks, mode, includeSubfolders).filter(
        (d) => d.itemCount > 0
      ),
    [activeFolder, masterDecks, mode, includeSubfolders]
  );

  // Whenever folder, mode, or includeSubfolders changes, prune/reset selection strictly to `availableDecks`
  useEffect(() => {
    if (!isOpen) return;
    const allowedSet = new Set(availableDecks.map((d) => d.deck.id));
    setSelectedDeckIds((prev) => {
      const surviving = prev.filter((id) => allowedSet.has(id));
      // When switching folder/mode/subfolder toggle and nothing was selected yet, select all available in this folder
      if (surviving.length === 0 && availableDecks.length > 0) {
        return availableDecks.map((d) => d.deck.id);
      }
      return surviving;
    });
  }, [availableDecks, isOpen]);

  if (!isOpen) return null;

  const extraSubfolderDecksCount =
    mode === "MCQ"
      ? Math.max(0, subtreeMcqCount - directMcqCount)
      : Math.max(0, subtreeFcCount - directFcCount);

  const selectedEntries = availableDecks.filter((d) => selectedDeckIds.includes(d.deck.id));
  const totalSelectedItems = selectedEntries.reduce((sum, d) => sum + d.itemCount, 0);

  const effectiveItemCount = (() => {
    if (totalSelectedItems === 0) return 0;
    if (limitPreset === "ALL") return totalSelectedItems;
    if (limitPreset === "CUSTOM") {
      const parsed = Math.max(1, Number(customLimitInput) || 1);
      return Math.min(totalSelectedItems, parsed);
    }
    return Math.min(totalSelectedItems, Number(limitPreset));
  })();

  const suggestedMinutes = suggestCombinedTimerMinutes(effectiveItemCount);

  const toggleDeck = (deckId: string) => {
    setSelectedDeckIds((prev) =>
      prev.includes(deckId) ? prev.filter((id) => id !== deckId) : [...prev, deckId]
    );
  };

  const handleSelectAll = () => {
    if (selectedDeckIds.length === availableDecks.length) {
      setSelectedDeckIds([]);
    } else {
      setSelectedDeckIds(availableDecks.map((d) => d.deck.id));
    }
  };

  const handleFolderSwitch = (newFolderId: string) => {
    setSelectedFolderId(newFolderId);
    // Strict single-folder rule: reset previous folder's deck IDs immediately
    const nextOpt = folderOptions.find((f) => f.id === newFolderId);
    if (nextOpt) {
      const nextDecks = collectSingleFolderDecks(
        nextOpt.folder,
        masterDecks,
        mode,
        includeSubfolders
      ).filter((d) => d.itemCount > 0);
      setSelectedDeckIds(nextDecks.map((d) => d.deck.id));
    } else {
      setSelectedDeckIds([]);
    }
  };

  const handleModeSwitch = (nextMode: "MCQ" | "FLASHCARD") => {
    setMode(nextMode);
    const nextDecks = collectSingleFolderDecks(
      activeFolder,
      masterDecks,
      nextMode,
      includeSubfolders
    ).filter((d) => d.itemCount > 0);
    setSelectedDeckIds(nextDecks.map((d) => d.deck.id));
  };

  const handleStartCombinedSession = () => {
    if (!activeFolder || selectedEntries.length === 0 || effectiveItemCount === 0) return;

    const limitParam: number | "ALL" =
      limitPreset === "ALL" || effectiveItemCount >= totalSelectedItems
        ? "ALL"
        : effectiveItemCount;

    const timerParam: number | "UNLIMITED" =
      timerChoice === "UNLIMITED"
        ? "UNLIMITED"
        : timerChoice === "AUTO"
        ? suggestedMinutes
        : Math.max(1, Number(timerChoice) || suggestedMinutes);

    const url = buildCombinedSessionUrl({
      mode,
      folderId: activeFolder.id,
      deckIds: selectedEntries.map((e) => e.deck.id),
      includeSubfolders,
      limit: limitParam,
      shuffle: shuffleEnabled,
      timerMinutes: mode === "MCQ" ? timerParam : undefined,
    });

    onClose();
    router.push(url);
    if (typeof window !== "undefined") {
      setTimeout(() => {
        window.dispatchEvent(new CustomEvent("medlearn_combined_reconfigured", { detail: { url } }));
      }, 60);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs animate-in fade-in">
      <div className="w-full max-w-2xl max-h-[92vh] flex flex-col rounded-3xl border border-border bg-card shadow-2xl overflow-hidden animate-in zoom-in-95">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 sm:px-6 py-4 border-b border-border/60 bg-gradient-to-r from-sky-500/10 via-indigo-500/5 to-purple-500/10">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={cn(
                "flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-white shadow-md",
                mode === "MCQ"
                  ? "bg-gradient-to-tr from-sky-600 to-indigo-600"
                  : "bg-gradient-to-tr from-purple-600 to-indigo-600"
              )}
            >
              <Sparkles className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base sm:text-lg font-black text-foreground truncate">
                Bài Kiểm Tra &amp; Ôn Tập Tổng Hợp Theo Thư Mục
              </h3>
              <p className="text-[11px] text-muted-foreground flex items-center gap-1">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                <span className="truncate">
                  Chỉ gộp tài liệu cùng loại trong 1 thư mục duy nhất • Không nhân đôi dữ liệu gốc
                </span>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl border border-border/70 text-muted-foreground hover:text-foreground hover:bg-muted transition-colors shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
          {/* 1. Target Single Folder Selector / Locked Banner */}
          {lockedFolder ? (
            <div className="p-3.5 rounded-2xl border border-sky-200 dark:border-sky-900/70 bg-sky-50/60 dark:bg-sky-950/30 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-white shadow-xs"
                  style={{ backgroundColor: lockedFolder.color || "#0284c7" }}
                >
                  <Folder className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-sky-700 dark:text-sky-300">
                    Phạm vi thư mục được khóa cố định
                  </div>
                  <div className="text-sm font-black text-foreground truncate">
                    {lockedFolder.name}
                  </div>
                </div>
              </div>
              <span className="shrink-0 text-[10px] font-bold px-2.5 py-1 rounded-full bg-card border border-border text-muted-foreground">
                1 Thư Mục Duy Nhất
              </span>
            </div>
          ) : (
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-foreground flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <FolderTree className="h-3.5 w-3.5 text-sky-600" />
                  <span>Chọn 1 Thư Mục Để Làm Bài Tổng Hợp:</span>
                </span>
                <span className="text-[10px] text-muted-foreground font-medium">
                  Đổi thư mục sẽ tự chuyển danh sách về thư mục đó
                </span>
              </label>
              <select
                value={activeFolder?.id || ""}
                onChange={(e) => handleFolderSwitch(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-border bg-background text-xs sm:text-sm font-bold text-foreground outline-none focus:ring-2 focus:ring-sky-500/50"
              >
                {folderOptions.length === 0 ? (
                  <option value="">Chưa có thư mục nào</option>
                ) : (
                  folderOptions.map((opt) => {
                    const indent = opt.depth > 0 ? `${"　".repeat(opt.depth)}↳ ` : "📁 ";
                    return (
                      <option key={opt.id} value={opt.id}>
                        {indent}
                        {opt.name} ({opt.totalMcqDecks} bộ MCQ • {opt.totalFlashcardDecks} bộ Flashcard)
                      </option>
                    );
                  })
                )}
              </select>
            </div>
          )}

          {/* 2. Separate Mode Switcher: MCQ vs FLASHCARD (Never mixed) */}
          <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-muted/60 border border-border">
            <button
              type="button"
              onClick={() => handleModeSwitch("MCQ")}
              className={cn(
                "py-2.5 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-all",
                mode === "MCQ"
                  ? "bg-sky-600 text-white shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <FileQuestion className="h-4 w-4 shrink-0" />
              <span>
                Kiểm Tra MCQ ({includeSubfolders ? subtreeMcqCount : directMcqCount} bộ)
              </span>
            </button>

            <button
              type="button"
              onClick={() => handleModeSwitch("FLASHCARD")}
              className={cn(
                "py-2.5 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-all",
                mode === "FLASHCARD"
                  ? "bg-purple-600 text-white shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <Layers className="h-4 w-4 shrink-0" />
              <span>
                Lật Thẻ Flashcard ({includeSubfolders ? subtreeFcCount : directFcCount} bộ)
              </span>
            </button>
          </div>

          {/* 3. Subfolder Option Toggle (Default OFF) */}
          {Array.isArray(activeFolder?.children) && activeFolder!.children!.length > 0 && (
            <label className="flex items-center justify-between gap-3 p-3 rounded-2xl border border-border bg-muted/30 cursor-pointer hover:border-sky-300 dark:hover:border-sky-800 transition-colors">
              <div className="space-y-0.5">
                <div className="text-xs font-bold text-foreground flex items-center gap-2">
                  <span>Bao gồm cả các bộ đề trong thư mục con</span>
                  {extraSubfolderDecksCount > 0 && (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300">
                      +{extraSubfolderDecksCount} bộ ở thư mục con
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Chỉ lấy các thư mục con nằm bên trong thư mục &ldquo;{activeFolder?.name}&rdquo;
                </p>
              </div>
              <input
                type="checkbox"
                checked={includeSubfolders}
                onChange={(e) => setIncludeSubfolders(e.target.checked)}
                className="h-4 w-4 rounded accent-sky-600 shrink-0"
              />
            </label>
          )}

          {/* 4. Deck Checklist inside this single folder */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-foreground">
                Chọn các bộ {mode === "MCQ" ? "câu hỏi MCQ" : "thẻ Flashcard"} cần gộp ({selectedEntries.length}/{availableDecks.length}):
              </span>
              {availableDecks.length > 0 && (
                <button
                  type="button"
                  onClick={handleSelectAll}
                  className="text-xs font-bold text-sky-600 dark:text-sky-400 hover:underline"
                >
                  {selectedDeckIds.length === availableDecks.length
                    ? "Bỏ chọn tất cả"
                    : "Chọn tất cả"}
                </button>
              )}
            </div>

            {availableDecks.length === 0 ? (
              <div className="p-6 rounded-2xl border border-dashed border-border bg-muted/20 text-center space-y-2">
                <p className="text-xs font-bold text-foreground">
                  Chưa có bộ {mode === "MCQ" ? "câu hỏi MCQ" : "thẻ Flashcard"} nào trực tiếp trong thư mục này.
                </p>
                {!includeSubfolders && extraSubfolderDecksCount > 0 ? (
                  <button
                    type="button"
                    onClick={() => setIncludeSubfolders(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold shadow-xs"
                  >
                    <span>Bật &ldquo;Bao gồm cả thư mục con&rdquo; (+{extraSubfolderDecksCount} bộ)</span>
                  </button>
                ) : (
                  <p className="text-[11px] text-muted-foreground">
                    Hãy chọn tab định dạng còn lại hoặc nạp bộ đề vào thư mục này trước khi gộp.
                  </p>
                )}
              </div>
            ) : (
              <div className="max-h-52 overflow-y-auto rounded-2xl border border-border bg-background/60 p-2 space-y-1.5">
                {availableDecks.map((entry) => {
                  const isChecked = selectedDeckIds.includes(entry.deck.id);
                  return (
                    <button
                      key={entry.deck.id}
                      type="button"
                      onClick={() => toggleDeck(entry.deck.id)}
                      className={cn(
                        "w-full flex items-center justify-between gap-3 p-2.5 rounded-xl border text-left transition-all",
                        isChecked
                          ? mode === "MCQ"
                            ? "border-sky-500 bg-sky-50/70 dark:bg-sky-950/50"
                            : "border-purple-500 bg-purple-50/70 dark:bg-purple-950/50"
                          : "border-transparent hover:border-border hover:bg-muted/50"
                      )}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={cn(
                            "flex h-5 w-5 shrink-0 items-center justify-center rounded-md border text-white transition-colors",
                            isChecked
                              ? mode === "MCQ"
                                ? "bg-sky-600 border-sky-600"
                                : "bg-purple-600 border-purple-600"
                              : "border-muted-foreground/40 bg-background"
                          )}
                        >
                          {isChecked && <Check className="h-3.5 w-3.5" />}
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-foreground truncate">
                            {entry.deck.title}
                          </div>
                          <div className="flex items-center gap-1.5 flex-wrap text-[10px] text-muted-foreground">
                            <span>{entry.deck.specialty}</span>
                            {entry.relativeSubfolderPath && (
                              <span className="px-1.5 py-0.2 rounded bg-muted font-semibold text-foreground/80">
                                📂 {entry.relativeSubfolderPath}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <span
                        className={cn(
                          "shrink-0 text-[11px] font-bold px-2.5 py-0.5 rounded-full",
                          mode === "MCQ"
                            ? "bg-sky-100 dark:bg-sky-950 text-sky-700 dark:text-sky-300"
                            : "bg-purple-100 dark:bg-purple-950 text-purple-700 dark:text-purple-300"
                        )}
                      >
                        {entry.itemCount} {mode === "MCQ" ? "câu" : "thẻ"}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* 5. Session Sampling, Shuffle & Timer Configuration */}
          {availableDecks.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
              {/* Item Count Selector */}
              <div className="space-y-2 p-3.5 rounded-2xl border border-border bg-muted/20">
                <label className="text-xs font-bold text-foreground block">
                  Số lượng {mode === "MCQ" ? "câu hỏi lấy ra" : "thẻ ôn tập"}:
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {(["20", "50", "100", "ALL", "CUSTOM"] as const).map((preset) => {
                    if (
                      (preset === "20" && totalSelectedItems <= 20) ||
                      (preset === "50" && totalSelectedItems <= 50) ||
                      (preset === "100" && totalSelectedItems <= 100)
                    ) {
                      return null;
                    }
                    const label =
                      preset === "ALL"
                        ? `Toàn bộ (${totalSelectedItems})`
                        : preset === "CUSTOM"
                        ? "Tự nhập"
                        : `${preset} ${mode === "MCQ" ? "câu" : "thẻ"}`;
                    return (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setLimitPreset(preset)}
                        className={cn(
                          "px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition-all",
                          limitPreset === preset
                            ? mode === "MCQ"
                              ? "bg-sky-600 text-white border-sky-600 shadow-2xs"
                              : "bg-purple-600 text-white border-purple-600 shadow-2xs"
                            : "bg-background border-border text-muted-foreground hover:text-foreground"
                        )}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>

                {limitPreset === "CUSTOM" && (
                  <div className="pt-1 flex items-center gap-2">
                    <input
                      type="number"
                      min={1}
                      max={Math.max(1, totalSelectedItems)}
                      value={customLimitInput}
                      onChange={(e) => setCustomLimitInput(e.target.value)}
                      className="w-24 px-3 py-1.5 rounded-xl border border-border bg-background text-xs font-bold text-foreground outline-none focus:ring-2 focus:ring-sky-500/50"
                    />
                    <span className="text-[11px] text-muted-foreground">
                      / {totalSelectedItems} {mode === "MCQ" ? "câu hiện có" : "thẻ hiện có"}
                    </span>
                  </div>
                )}

                <p className="text-[10px] text-muted-foreground leading-relaxed">
                  Tự động lấy mẫu cân bằng đồng đều giữa {selectedEntries.length} bộ đã chọn.
                </p>
              </div>

              {/* Shuffle & Timer Box */}
              <div className="space-y-3 p-3.5 rounded-2xl border border-border bg-muted/20">
                <label className="flex items-center justify-between gap-2 cursor-pointer">
                  <span className="flex items-center gap-1.5 text-xs font-bold text-foreground">
                    <Shuffle className="h-3.5 w-3.5 text-indigo-600" />
                    <span>
                      {mode === "MCQ" ? "Xáo trộn câu hỏi & đáp án" : "Xáo trộn thứ tự thẻ"}
                    </span>
                  </span>
                  <input
                    type="checkbox"
                    checked={shuffleEnabled}
                    onChange={(e) => setShuffleEnabled(e.target.checked)}
                    className="h-4 w-4 rounded accent-indigo-600"
                  />
                </label>

                {mode === "MCQ" && (
                  <div className="space-y-1.5 pt-2 border-t border-border/60">
                    <label className="text-xs font-bold text-foreground flex items-center gap-1.5">
                      <Clock className="h-3.5 w-3.5 text-sky-600" />
                      <span>Thời gian làm bài (vẫn đổi được trong lúc thi):</span>
                    </label>
                    <select
                      value={timerChoice}
                      onChange={(e) => setTimerChoice(e.target.value)}
                      className="w-full px-3 py-1.5 rounded-xl border border-border bg-background text-xs font-bold text-foreground outline-none"
                    >
                      <option value="AUTO">
                        ⏱️ Gợi ý theo số câu ({suggestedMinutes} phút cho {effectiveItemCount} câu)
                      </option>
                      <option value="UNLIMITED">♾️ Tự do (Không giới hạn thời gian)</option>
                      <option value="15">15 phút</option>
                      <option value="30">30 phút</option>
                      <option value="45">45 phút</option>
                      <option value="60">60 phút</option>
                      <option value="90">90 phút</option>
                      <option value="120">120 phút</option>
                    </select>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 sm:px-6 py-4 border-t border-border/60 bg-muted/20">
          <div className="text-xs text-muted-foreground">
            Đã chọn:{" "}
            <strong className="text-foreground">{selectedEntries.length} bộ đề</strong> •{" "}
            <strong className={mode === "MCQ" ? "text-sky-600" : "text-purple-600"}>
              {effectiveItemCount} {mode === "MCQ" ? "câu hỏi" : "thẻ"}
            </strong>
          </div>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl border border-border text-xs font-semibold hover:bg-muted transition-colors"
            >
              Đóng
            </button>
            <button
              type="button"
              disabled={!activeFolder || selectedEntries.length === 0 || effectiveItemCount === 0}
              onClick={handleStartCombinedSession}
              className={cn(
                "inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-white text-xs font-bold shadow-md transition-all hover:scale-[1.02] disabled:opacity-50 disabled:hover:scale-100",
                mode === "MCQ"
                  ? "bg-gradient-to-r from-sky-600 to-indigo-600 hover:from-sky-700 hover:to-indigo-700 shadow-sky-600/20"
                  : "bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-700 hover:to-indigo-700 shadow-purple-600/20"
              )}
            >
              <Play className="h-3.5 w-3.5 fill-white" />
              <span>
                {mode === "MCQ"
                  ? `Bắt Đầu Thi Tổng Hợp (${effectiveItemCount} câu)`
                  : `Bắt Đầu Lật Thẻ Tổng Hợp (${effectiveItemCount} thẻ)`}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
