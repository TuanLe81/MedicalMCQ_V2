"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { MOCK_FLASHCARDS } from "@/lib/mock-data";
import { BLOOM_TAXONOMY_MAP } from "@/constants/bloom";
import { BloomLevel, FlashcardItem, Deck, FolderNode } from "@/types";
import { useAuth } from "@/lib/auth-context";
import { FlashcardViewer } from "@/components/flashcard/flashcard-viewer";
import { AuthGuard } from "@/components/auth-guard";
import { EditDeckModal } from "@/components/deck/edit-deck-modal";
import { FolderCombinedModal } from "@/components/folder/folder-combined-modal";
import {
  COMBINED_SESSION_DECK_ID,
  buildBalancedCombinedFlashcards,
  findFolderNodeById,
  validateAndFilterSingleFolderDecks,
} from "@/lib/combined-session";
import { ArrowLeft, Stethoscope, Sparkles, Layers, FolderTree, PlusCircle, Plus, Pencil, Trash2 } from "lucide-react";

export default function FlashcardsPage() {
  const params = useParams();
  const {
    user,
    getUserFolders,
    getUserDecks,
    syncCloudData,
    updateDeckFlashcard,
    deleteDeckFlashcard,
  } = useAuth();

  const [deckTitle, setDeckTitle] = useState("Bộ Thẻ Flashcard 3D Y Khoa");
  const [currentDeck, setCurrentDeck] = useState<Deck | null>(null);
  const [showEditDeckModal, setShowEditDeckModal] = useState(false);
  const [cards, setCards] = useState<FlashcardItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Combined Single-Folder Flashcard States
  const [isCombinedSession, setIsCombinedSession] = useState(false);
  const [combinedFolder, setCombinedFolder] = useState<FolderNode | null>(null);
  const [combinedDeckCount, setCombinedDeckCount] = useState<number>(0);
  const [showCombinedReconfigModal, setShowCombinedReconfigModal] = useState(false);
  const [combinedReloadTick, setCombinedReloadTick] = useState(0);

  const [editingCard, setEditingCard] = useState<FlashcardItem | null>(null);
  const [editFront, setEditFront] = useState("");
  const [editBack, setEditBack] = useState("");
  const [editHint, setEditHint] = useState("");
  const [editBloom, setEditBloom] = useState<BloomLevel>("REMEMBERING");
  const [deletingCard, setDeletingCard] = useState<FlashcardItem | null>(null);

  useEffect(() => {
    const onReconfig = () => setCombinedReloadTick((t) => t + 1);
    window.addEventListener("medlearn_combined_reconfigured", onReconfig);
    return () => window.removeEventListener("medlearn_combined_reconfigured", onReconfig);
  }, []);

  useEffect(() => {
    let isMounted = true;
    const targetId = String(params?.deckId || "");
    const baseId = targetId.replace(/^shared_deck_/, "");

    if (targetId === COMBINED_SESSION_DECK_ID) {
      setIsCombinedSession(true);

      const loadCombinedFlashcards = async () => {
        setIsLoading(true);
        try {
          const sp =
            typeof window !== "undefined"
              ? new URLSearchParams(window.location.search)
              : new URLSearchParams();
          const folderId = sp.get("folderId") || "";
          const requestedDeckIds = (sp.get("decks") || "")
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean);
          const includeSubfolders = sp.get("sub") === "1";
          const limitRaw = sp.get("limit") || "all";
          const limit: number | "ALL" =
            limitRaw === "all" ? "ALL" : Math.max(1, Number(limitRaw) || 20);
          const shuffle = sp.get("shuffle") !== "0";

          let foundFolder = findFolderNodeById(getUserFolders(), folderId);
          if (!foundFolder && user && !user.isDemo && folderId) {
            await syncCloudData();
            foundFolder = findFolderNodeById(getUserFolders(), folderId);
          }

          if (!isMounted) return;

          if (!foundFolder) {
            setCombinedFolder(null);
            setCards([]);
            return;
          }

          const { validDecks } = validateAndFilterSingleFolderDecks(
            foundFolder.folder,
            getUserDecks(),
            requestedDeckIds,
            "FLASHCARD",
            includeSubfolders
          );

          const sampled = buildBalancedCombinedFlashcards(validDecks, {
            limit,
            shuffleCards: shuffle,
          });

          const title = `Tổng hợp: ${foundFolder.folder.name}`;
          setCombinedFolder(foundFolder.folder);
          setCombinedDeckCount(validDecks.length);
          setDeckTitle(title);
          setCurrentDeck({
            id: COMBINED_SESSION_DECK_ID,
            title,
            type: "FLASHCARD",
            specialty: foundFolder.folder.name,
            itemCount: sampled.length,
            flashcards: sampled,
            updatedAt: new Date().toISOString().split("T")[0],
          });
          setCards(sampled);
        } catch (e) {
          if (isMounted) setCards([]);
        } finally {
          if (isMounted) setIsLoading(false);
        }
      };

      loadCombinedFlashcards();
      return () => {
        isMounted = false;
      };
    }

    setIsCombinedSession(false);
    setCombinedFolder(null);

    const findMatchingDeck = () => {
      const allDecks = getUserDecks();
      return allDecks.find(
        (d) =>
          d.id === targetId ||
          d.id === `shared_deck_${baseId}` ||
          d.id === baseId ||
          d.originalDeckId === baseId
      );
    };

    const loadDeck = async () => {
      try {
        let matched = findMatchingDeck();

        if (!matched && user && !user.isDemo && targetId && targetId !== "deck_pharm_01") {
          setIsLoading(true);
          await syncCloudData();
          matched = findMatchingDeck();
        }

        if (!isMounted) return;

        if (matched && matched.flashcards && matched.flashcards.length > 0) {
          setCurrentDeck(matched);
          setDeckTitle(matched.title);
          setCards(matched.flashcards);
        } else if (user?.isDemo || targetId === "deck_pharm_01") {
          const demoDeck: Deck = {
            id: "deck_pharm_01",
            title: "Flashcard Cơ Chế Thuốc Tim Mạch & Cấp Cứu (Demo)",
            type: "FLASHCARD",
            specialty: "Dược Lý Lâm Sàng",
            description: "Bộ thẻ flashcard dược lý mẫu",
            itemCount: MOCK_FLASHCARDS.length,
            flashcards: MOCK_FLASHCARDS,
            createdAt: "2026-08-01",
            updatedAt: "2026-08-01",
          };
          setCurrentDeck(demoDeck);
          setDeckTitle(demoDeck.title);
          setCards(MOCK_FLASHCARDS);
        } else {
          setCards([]);
        }
      } catch (e) {
        if (isMounted) setCards([]);
      } finally {
        if (isMounted) setIsLoading(false);
      }
    };

    loadDeck();

    const handleSync = () => {
      const matched = findMatchingDeck();
      if (matched && matched.flashcards && matched.flashcards.length > 0) {
        setCurrentDeck(matched);
        setDeckTitle(matched.title);
        setCards(matched.flashcards);
        setIsLoading(false);
      }
    };

    window.addEventListener("medlearn_data_synced", handleSync);
    return () => {
      isMounted = false;
      window.removeEventListener("medlearn_data_synced", handleSync);
    };
  }, [params?.deckId, user, combinedReloadTick]);

  return (
    <AuthGuard
      featureTitle="Học Thẻ Flashcard 3D Spaced Repetition"
      featureDescription="Vui lòng đăng nhập để lật thẻ 3D, đánh giá mức độ ghi nhớ và lưu lại chuỗi ôn tập lặp lại ngắt quãng."
    >
      <div className="container mx-auto max-w-5xl px-4 sm:px-6 py-6 sm:py-10 space-y-8">
        {/* EMPTY FLASHCARD DECK STATE */}
        {!isLoading && cards.length === 0 ? (
          <div className="p-10 sm:p-16 rounded-3xl border-2 border-dashed border-border bg-card/60 text-center space-y-6">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-3xl bg-purple-50 dark:bg-purple-950 text-purple-600 shadow-inner">
              <Layers className="h-8 w-8" />
            </div>
            <div className="space-y-2 max-w-md mx-auto">
              <h2 className="text-xl sm:text-2xl font-black text-foreground">
                Bộ Thẻ Flashcard Hiện Đang Trống
              </h2>
              <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                Tài khoản của bạn chưa có thẻ flashcard nào trong bộ đề này. Hãy chuyển sang <strong>Cây Thư Mục</strong> để tạo thư mục mới hoặc <strong>Tạo Thẻ Flashcard 3D</strong>!
              </p>
            </div>
            <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
              <Link
                href="/folders"
                className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-2xl bg-purple-600 hover:bg-purple-700 text-white font-bold text-xs sm:text-sm shadow-md shadow-purple-600/20 transition-all hover:scale-[1.02]"
              >
                <FolderTree className="h-4 w-4" />
                <span>Chuyển Đến Cây Thư Mục</span>
              </Link>

              <Link
                href="/create"
                className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-2xl border border-border bg-card hover:bg-muted font-bold text-xs sm:text-sm text-foreground transition-all"
              >
                <PlusCircle className="h-4 w-4 text-purple-600" />
                <span>Tạo Thẻ Flashcard Mới</span>
              </Link>
            </div>
          </div>
        ) : (
          <>
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border/60 pb-4">
              <div className="flex items-center gap-3">
                <Link
                  href="/flashcards"
                  className="p-2 rounded-xl border border-border bg-card hover:bg-muted text-muted-foreground hover:text-foreground transition-all"
                  title="Quay lại danh sách bộ thẻ Flashcard"
                >
                  <ArrowLeft className="h-4 w-4" />
                </Link>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-purple-100 dark:bg-purple-950 text-purple-700 dark:text-purple-300 uppercase">
                      {isCombinedSession
                        ? `🗂️ Lật Thẻ Tổng Hợp (${combinedDeckCount} bộ • ${cards.length} thẻ)`
                        : `Flashcard 3D (${cards.length} thẻ)`}
                    </span>
                    <span className="text-xs text-muted-foreground">Spaced Repetition</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <h1 className="text-lg sm:text-xl font-bold text-foreground leading-tight">
                      {deckTitle}
                    </h1>
                    {currentDeck && !isCombinedSession && (
                      <button
                        type="button"
                        onClick={() => setShowEditDeckModal(true)}
                        className="p-1 rounded-lg text-muted-foreground hover:text-purple-600 hover:bg-purple-50 dark:hover:bg-purple-950/40 transition-colors"
                        title="Đổi tên hoặc chuyên khoa bộ đề"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Action: Append More Cards or Reconfigure Combined Decks */}
              {isCombinedSession ? (
                <button
                  type="button"
                  onClick={() => setShowCombinedReconfigModal(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-purple-200 dark:border-purple-800 bg-purple-50 dark:bg-purple-950/40 hover:bg-purple-100 dark:hover:bg-purple-900/60 text-purple-700 dark:text-purple-300 font-bold text-xs transition-all shadow-2xs self-start sm:self-center"
                  title="Chọn lại các bộ thẻ trong thư mục này"
                >
                  <Layers className="h-3.5 w-3.5" />
                  <span>Chọn Lại Bộ Gộp</span>
                </button>
              ) : (
                <Link
                  href={`/create?appendDeckId=${params?.deckId}&type=FLASHCARD`}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-purple-200 dark:border-purple-800 bg-purple-50 dark:bg-purple-950/40 hover:bg-purple-100 dark:hover:bg-purple-900/60 text-purple-700 dark:text-purple-300 font-bold text-xs transition-all shadow-2xs self-start sm:self-center"
                  title="Nạp thêm thẻ vào bộ flashcard này"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Nạp Thêm Thẻ</span>
                </Link>
              )}
            </div>

            {/* 3D Flashcard Player */}
            <FlashcardViewer
              cards={cards}
              deckTitle={deckTitle}
              onEditCard={
                !user?.isDemo &&
                currentDeck &&
                currentDeck.id !== "deck_pharm_01" &&
                (!isCombinedSession || cards.some((c) => Boolean(c.sourceDeckId)))
                  ? (card) => {
                      setEditingCard(card);
                      setEditFront(card.front || "");
                      setEditBack(card.back || "");
                      setEditHint(card.hint || "");
                      setEditBloom(card.bloomLevel || "REMEMBERING");
                    }
                  : undefined
              }
              onDeleteCard={
                !user?.isDemo &&
                currentDeck &&
                currentDeck.id !== "deck_pharm_01" &&
                (!isCombinedSession || cards.some((c) => Boolean(c.sourceDeckId)))
                  ? (card) => setDeletingCard(card)
                  : undefined
              }
            />

            {/* Edit Single Flashcard Modal */}
            {editingCard && currentDeck && (
              <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in">
                <div className="w-full max-w-lg rounded-3xl border border-border bg-card p-6 shadow-2xl space-y-4 animate-in zoom-in-95">
                  <div className="flex items-center justify-between border-b border-border/60 pb-3">
                    <div className="flex items-center gap-2">
                      <Pencil className="h-4 w-4 text-amber-600" />
                      <h3 className="font-bold text-base text-foreground">
                        Chỉnh Sửa Thẻ Flashcard
                      </h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => setEditingCard(null)}
                      className="text-muted-foreground hover:text-foreground text-sm"
                    >
                      ✕
                    </button>
                  </div>

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!editFront.trim() || !editBack.trim()) return;
                      const targetDeckId = editingCard.sourceDeckId || currentDeck.id;
                      const res = updateDeckFlashcard(targetDeckId, editingCard.id, {
                        ...editingCard,
                        front: editFront.trim(),
                        back: editBack.trim(),
                        hint: editHint.trim() || undefined,
                        bloomLevel: editBloom,
                      });
                      if (res.success) {
                        setCards((prev) =>
                          prev.map((c) =>
                            c.id === editingCard.id
                              ? {
                                  ...c,
                                  front: editFront.trim(),
                                  back: editBack.trim(),
                                  hint: editHint.trim() || undefined,
                                  bloomLevel: editBloom,
                                }
                              : c
                          )
                        );
                        if (!isCombinedSession && res.updatedDeck) setCurrentDeck(res.updatedDeck);
                        setEditingCard(null);
                      }
                    }}
                    className="space-y-4"
                  >
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-foreground">
                        Mặt trước (Câu hỏi / Thuật ngữ) *
                      </label>
                      <textarea
                        rows={3}
                        required
                        value={editFront}
                        onChange={(e) => setEditFront(e.target.value)}
                        className="w-full p-3 rounded-xl border border-border bg-background text-xs sm:text-sm font-bold outline-none focus:ring-2 focus:ring-purple-500/50"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-bold text-foreground">
                        Mặt sau (Đáp án / Cơ chế) *
                      </label>
                      <textarea
                        rows={4}
                        required
                        value={editBack}
                        onChange={(e) => setEditBack(e.target.value)}
                        className="w-full p-3 rounded-xl border border-border bg-background text-xs sm:text-sm outline-none focus:ring-2 focus:ring-purple-500/50"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label className="text-xs font-bold text-muted-foreground">Gợi ý (Tùy chọn)</label>
                        <input
                          type="text"
                          value={editHint}
                          onChange={(e) => setEditHint(e.target.value)}
                          placeholder="Từ khóa gợi nhớ..."
                          className="w-full p-2.5 rounded-xl border border-border bg-background text-xs outline-none"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-bold text-muted-foreground">Bậc Bloom</label>
                        <select
                          value={editBloom}
                          onChange={(e) => setEditBloom(e.target.value as BloomLevel)}
                          className="w-full p-2.5 rounded-xl border border-border bg-background text-xs font-bold outline-none"
                        >
                          {(Object.keys(BLOOM_TAXONOMY_MAP) as BloomLevel[]).map((k) => (
                            <option key={k} value={k}>
                              {BLOOM_TAXONOMY_MAP[k]?.vietnameseName}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-3 border-t border-border/60">
                      <button
                        type="button"
                        onClick={() => setEditingCard(null)}
                        className="px-4 py-2 rounded-xl border border-border text-xs font-semibold hover:bg-muted"
                      >
                        Hủy
                      </button>
                      <button
                        type="submit"
                        className="px-5 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold shadow-md shadow-purple-600/20"
                      >
                        Lưu Thẻ
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            )}

            {/* Delete Single Flashcard Modal */}
            {deletingCard && currentDeck && (
              <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in">
                <div className="w-full max-w-md rounded-3xl border border-border bg-card p-6 shadow-2xl space-y-4 animate-in zoom-in-95">
                  <div className="flex items-center gap-3 text-rose-600">
                    <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-rose-100 dark:bg-rose-950">
                      <Trash2 className="h-5 w-5" />
                    </div>
                    <div>
                      <h3 className="text-base font-black text-foreground">Xóa Thẻ Flashcard Này?</h3>
                      <p className="text-xs text-muted-foreground">Lưu thay đổi vĩnh viễn vào bộ thẻ</p>
                    </div>
                  </div>
                  <div className="p-3.5 rounded-2xl bg-muted/40 border border-border text-xs font-medium text-foreground line-clamp-3">
                    {deletingCard.front}
                  </div>
                  <div className="flex items-center justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setDeletingCard(null)}
                      className="px-4 py-2 rounded-xl border border-border text-xs font-semibold hover:bg-muted"
                    >
                      Hủy
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const targetDeckId = deletingCard.sourceDeckId || currentDeck.id;
                        const res = deleteDeckFlashcard(targetDeckId, deletingCard.id);
                        if (res.success) {
                          setCards((prev) => prev.filter((c) => c.id !== deletingCard.id));
                          if (!isCombinedSession && res.updatedDeck) setCurrentDeck(res.updatedDeck);
                        }
                        setDeletingCard(null);
                      }}
                      className="px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-md shadow-rose-600/20"
                    >
                      Xóa Vĩnh Viễn
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Edit Deck Modal */}
            <EditDeckModal
              isOpen={showEditDeckModal}
              onClose={() => setShowEditDeckModal(false)}
              deck={currentDeck}
              onSuccess={(updated) => {
                setDeckTitle(updated.title);
                setCurrentDeck(updated);
              }}
            />

            {/* Reconfigure Single-Folder Combined Flashcard Modal */}
            <FolderCombinedModal
              isOpen={showCombinedReconfigModal}
              onClose={() => setShowCombinedReconfigModal(false)}
              lockedFolder={combinedFolder}
              defaultMode="FLASHCARD"
            />
          </>
        )}
      </div>
    </AuthGuard>
  );
}
