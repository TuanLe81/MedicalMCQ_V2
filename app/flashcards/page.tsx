"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { useAuth, DeckWithFolder } from "@/lib/auth-context";
import { AuthGuard } from "@/components/auth-guard";
import { MEDICAL_SPECIALTIES } from "@/constants/bloom";
import {
  Layers,
  Search,
  Plus,
  PlusCircle,
  FolderTree,
  Play,
  Trash2,
  Sparkles,
  BookOpen,
  ArrowRight,
  Filter,
  CheckCircle2,
  Calendar,
  Shuffle,
  Clock,
  Lock,
  Stethoscope,
  Rotate3D,
  Pencil,
  Share2,
  Settings2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { EditDeckModal } from "@/components/deck/edit-deck-modal";
import { ShareItemModal } from "@/components/deck/share-item-modal";
import { SpecialtyManagerModal } from "@/components/deck/specialty-manager-modal";
import { FolderCombinedModal } from "@/components/folder/folder-combined-modal";

export default function FlashcardsIndexPage() {
  const { user, getUserDecks, deleteUserDeck, getUserSpecialties } = useAuth();

  const [decks, setDecks] = useState<DeckWithFolder[]>([]);
  const [specialtyOptions, setSpecialtyOptions] = useState<string[]>(MEDICAL_SPECIALTIES);
  const [showSpecialtyManager, setShowSpecialtyManager] = useState(false);
  const [showFolderCombinedModal, setShowFolderCombinedModal] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedSpecialty, setSelectedSpecialty] = useState("Tất cả chuyên khoa");
  const [deckToDelete, setDeckToDelete] = useState<DeckWithFolder | null>(null);
  const [deckToEdit, setDeckToEdit] = useState<DeckWithFolder | null>(null);
  const [deckToShare, setDeckToShare] = useState<DeckWithFolder | null>(null);
  const [showDemoLockAlert, setShowDemoLockAlert] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  const isDemoUser = user?.isDemo ?? false;

  // Load all user-scoped Flashcard decks & dynamic specialty options
  const loadAllFlashcardDecks = () => {
    setIsLoading(true);
    try {
      const list = getUserDecks("FLASHCARD");
      setDecks(list);

      const specs = getUserSpecialties(true);
      setSpecialtyOptions(specs);
      setSelectedSpecialty((prev) =>
        prev !== "Tất cả chuyên khoa" && !specs.includes(prev) ? "Tất cả chuyên khoa" : prev
      );
    } catch (e) {
      setDecks([]);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadAllFlashcardDecks();

    const handleSync = () => {
      loadAllFlashcardDecks();
    };

    window.addEventListener("medlearn_data_synced", handleSync);
    window.addEventListener("storage", handleSync);
    return () => {
      window.removeEventListener("medlearn_data_synced", handleSync);
      window.removeEventListener("storage", handleSync);
    };
  }, [user]);

  // Handle Delete Deck with clean synchronization
  const confirmDeleteDeck = () => {
    if (!deckToDelete) return;
    if (isDemoUser) {
      setShowDemoLockAlert(true);
      setDeckToDelete(null);
      return;
    }

    deleteUserDeck(deckToDelete.id);
    setDeckToDelete(null);
    loadAllFlashcardDecks();
  };

  // Filtered decks
  const filteredDecks = decks.filter((d) => {
    const matchesSearch =
      d.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (d.description && d.description.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (d.folderName && d.folderName.toLowerCase().includes(searchQuery.toLowerCase()));

    const matchesSpecialty =
      selectedSpecialty === "Tất cả chuyên khoa" || d.specialty === selectedSpecialty;

    return matchesSearch && matchesSpecialty;
  });

  const totalCardsCount = decks.reduce((acc, curr) => acc + (curr.itemCount || 0), 0);

  return (
    <AuthGuard
      featureTitle="Trung Tâm Thẻ Flashcard 3D Spaced Repetition"
      featureDescription="Vui lòng đăng nhập để truy cập tất cả các bộ thẻ ghi nhớ y khoa trong Cây Thư Mục của bạn."
    >
      <div className="container mx-auto max-w-7xl px-4 sm:px-6 py-8 sm:py-10 space-y-8">
        {/* Header Banner */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-border/60 pb-6">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-purple-600 dark:text-purple-400 font-bold text-xs">
              <Stethoscope className="h-4 w-4" />
              <span>TRUNG TÂM THẺ GHI NHỚ Y KHOA 3D SPACED REPETITION</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-black text-foreground">
              Danh Sách Tất Cả Bộ Thẻ Flashcard
            </h1>
            <p className="text-xs sm:text-sm text-muted-foreground">
              Tổng hợp toàn bộ các bộ thẻ định nghĩa, triệu chứng và cơ chế bệnh học trong Cây Thư Mục riêng của bạn
            </p>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            <button
              type="button"
              onClick={() => setShowFolderCombinedModal(true)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl border border-purple-200 dark:border-purple-800 bg-purple-50/80 dark:bg-purple-950/50 hover:bg-purple-100 dark:hover:bg-purple-900/60 font-bold text-xs text-purple-700 dark:text-purple-300 transition-all shadow-xs"
            >
              <Sparkles className="h-4 w-4 text-purple-600 dark:text-purple-400" />
              <span>Ôn Tổng Hợp Theo Thư Mục</span>
            </button>

            <Link
              href="/folders"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl border border-border bg-card hover:bg-muted font-bold text-xs text-foreground transition-all shadow-xs"
            >
              <FolderTree className="h-4 w-4 text-purple-600" />
              <span>Cây Thư Mục</span>
            </Link>

            <Link
              href="/create"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl bg-purple-600 hover:bg-purple-700 text-white font-bold text-xs sm:text-sm shadow-md shadow-purple-600/20 transition-all hover:scale-105"
            >
              <PlusCircle className="h-4 w-4" />
              <span>Tạo Bộ Thẻ Mới</span>
            </Link>
          </div>
        </div>

        {/* Demo Notice Banner */}
        {isDemoUser && (
          <div className="p-4 rounded-2xl border border-amber-300 dark:border-amber-900/60 bg-amber-50/80 dark:bg-amber-950/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs animate-in fade-in">
            <div className="flex items-center gap-2.5 text-amber-900 dark:text-amber-200">
              <Lock className="h-4 w-4 text-amber-600 shrink-0" />
              <span>
                <strong>Chế độ Xem Thử Nghiệm:</strong> Bạn đang dùng Tài Khoản Mẫu (demo_guest). Bạn có thể lật thẻ Flashcard ôn tập thử, nhưng không thể tạo, chỉnh sửa hoặc xóa bộ thẻ.
              </span>
            </div>
            <Link
              href="/register"
              className="shrink-0 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-center transition-all shadow-xs"
            >
              Đăng Ký Tài Khoản Thật
            </Link>
          </div>
        )}

        {/* Quick Stat Overview Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="p-5 rounded-3xl border border-purple-200 dark:border-purple-900/60 bg-gradient-to-br from-purple-500/10 via-card to-background shadow-xs space-y-1">
            <div className="flex items-center justify-between text-muted-foreground text-xs font-bold uppercase">
              <span>Tổng Số Bộ Thẻ Flashcard</span>
              <Layers className="h-4 w-4 text-purple-600" />
            </div>
            <div className="text-2xl sm:text-3xl font-black text-purple-700 dark:text-purple-300">
              {decks.length}
            </div>
            <p className="text-[11px] text-muted-foreground">Đang lưu trong Cây Thư Mục</p>
          </div>

          <div className="p-5 rounded-3xl border border-indigo-200 dark:border-indigo-900/60 bg-gradient-to-br from-indigo-500/10 via-card to-background shadow-xs space-y-1">
            <div className="flex items-center justify-between text-muted-foreground text-xs font-bold uppercase">
              <span>Tổng Số Thuật Ngữ &amp; Cơ Chế</span>
              <Stethoscope className="h-4 w-4 text-indigo-600" />
            </div>
            <div className="text-2xl sm:text-3xl font-black text-indigo-700 dark:text-indigo-300">
              {totalCardsCount}
            </div>
            <p className="text-[11px] text-muted-foreground">Sẵn sàng để lật thẻ ôn tập</p>
          </div>

          <div className="p-5 rounded-3xl border border-emerald-200 dark:border-emerald-900/60 bg-gradient-to-br from-emerald-500/10 via-card to-background shadow-xs space-y-1">
            <div className="flex items-center justify-between text-muted-foreground text-xs font-bold uppercase">
              <span>Công Nghệ Lật Thẻ</span>
              <Sparkles className="h-4 w-4 text-emerald-600" />
            </div>
            <div className="text-lg sm:text-xl font-black text-emerald-700 dark:text-emerald-300">
              Hiệu Ứng 3D + Xáo Thẻ
            </div>
            <p className="text-[11px] text-muted-foreground">Spaced Repetition ghi nhớ sâu</p>
          </div>
        </div>

        {/* Search & Filter Controls */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 p-3 rounded-2xl border border-border bg-card shadow-xs">
          <div className="relative flex-1">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <input
              type="text"
              placeholder="Tìm kiếm bộ thẻ theo tên, thư mục, mô tả..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-10 pr-4 py-2 rounded-xl border border-border bg-background text-xs sm:text-sm text-foreground focus:ring-2 focus:ring-purple-500/50 outline-none"
            />
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <Filter className="h-4 w-4 text-muted-foreground shrink-0 ml-1" />
            <select
              value={selectedSpecialty}
              onChange={(e) => setSelectedSpecialty(e.target.value)}
              className="px-3 py-2 rounded-xl border border-border bg-background text-xs font-bold text-foreground outline-none focus:ring-2 focus:ring-purple-500/50"
            >
              {specialtyOptions.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => {
                if (isDemoUser) {
                  setShowDemoLockAlert(true);
                  return;
                }
                setShowSpecialtyManager(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-border bg-background hover:bg-muted text-xs font-bold text-purple-700 dark:text-purple-300 transition-colors"
              title="Thêm, đổi tên hoặc xóa các mục chuyên khoa"
            >
              <Settings2 className="h-3.5 w-3.5" />
              <span>Chuyên khoa</span>
            </button>
          </div>
        </div>

        {/* DECKS GRID */}
        {!isLoading && filteredDecks.length === 0 ? (
          <div className="p-12 rounded-3xl border-2 border-dashed border-border bg-card/40 text-center space-y-6 animate-in fade-in">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-3xl bg-purple-50 dark:bg-purple-950 text-purple-600 shadow-inner">
              <Layers className="h-8 w-8" />
            </div>
            <div className="space-y-1.5 max-w-md mx-auto">
              <h3 className="text-lg font-bold text-foreground">
                {searchQuery || selectedSpecialty !== "Tất cả chuyên khoa"
                  ? "Không Tìm Thấy Bộ Thẻ Phù Hợp"
                  : "Chưa Có Bộ Thẻ Flashcard Nào Trong Cây Thư Mục"}
              </h3>
              <p className="text-xs text-muted-foreground leading-relaxed">
                {searchQuery || selectedSpecialty !== "Tất cả chuyên khoa"
                  ? "Hãy thử tìm kiếm với từ khóa khác hoặc chuyển bộ lọc chuyên khoa về 'Tất cả chuyên khoa'."
                  : "Hãy tạo bộ thẻ Flashcard 3D đầu tiên của bạn để bắt đầu học tập Spaced Repetition!"}
              </p>
            </div>
            <div className="flex items-center justify-center gap-3">
              <Link
                href="/create"
                className="px-5 py-2.5 rounded-2xl bg-purple-600 hover:bg-purple-700 text-white font-bold text-xs shadow-md shadow-purple-600/20 transition-all hover:scale-105"
              >
                ➕ Tạo Thẻ Flashcard Mới
              </Link>
              <Link
                href="/folders"
                className="px-5 py-2.5 rounded-2xl border border-border bg-card hover:bg-muted font-bold text-xs text-foreground transition-all"
              >
                📁 Quản Lý Cây Thư Mục
              </Link>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {filteredDecks.map((deck) => (
              <div
                key={deck.id}
                className="group relative flex flex-col justify-between p-6 rounded-3xl border border-border bg-card hover:border-purple-300 dark:hover:border-purple-700 shadow-xs hover:shadow-lg transition-all space-y-5"
              >
                <div className="space-y-3">
                  {/* Top Tags */}
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-purple-100 dark:bg-purple-950 text-purple-700 dark:text-purple-300 uppercase tracking-wider">
                      {deck.specialty}
                    </span>

                    <span className="text-[11px] font-semibold text-purple-700 dark:text-purple-300 bg-purple-50 dark:bg-purple-950/60 border border-purple-200 dark:border-purple-900/60 px-2.5 py-0.5 rounded-lg flex items-center gap-1 line-clamp-1 max-w-[200px]">
                      📁 {deck.folderName || "Thư Mục Gốc"}
                    </span>
                  </div>

                  {/* Title & Description */}
                  <div>
                    <h3 className="text-base font-bold text-foreground group-hover:text-purple-600 transition-colors leading-snug line-clamp-2">
                      {deck.title}
                    </h3>
                    {deck.description && (
                      <p className="text-xs text-muted-foreground mt-1.5 line-clamp-2 leading-relaxed font-normal">
                        {deck.description}
                      </p>
                    )}
                  </div>

                  {/* Prominent Folder Origin Badge */}
                  <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-muted/40 border border-border/80 text-[11px] text-muted-foreground font-medium">
                    <FolderTree className="h-3.5 w-3.5 text-purple-600 shrink-0" />
                    <span className="truncate">Nguồn Cây Thư Mục: <strong className="text-foreground">{deck.folderName || "Thư Mục Gốc"}</strong></span>
                  </div>
                </div>

                {/* Bottom Meta & Actions */}
                <div className="pt-4 border-t border-border/60 space-y-3">
                  <div className="flex items-center justify-between text-xs text-muted-foreground font-semibold">
                    <span className="flex items-center gap-1 text-purple-600 dark:text-purple-400 font-bold">
                      <Layers className="h-3.5 w-3.5" />
                      <span>{deck.itemCount} thẻ Flashcard</span>
                    </span>
                    <span className="text-[11px] opacity-80">{deck.updatedAt}</span>
                  </div>

                  <div className="flex items-center gap-2">
                    <Link
                      href={`/flashcards/${deck.id}`}
                      className="flex-1 py-2.5 px-4 rounded-2xl bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-700 hover:to-indigo-700 text-white font-bold text-xs shadow-md shadow-purple-600/20 flex items-center justify-center gap-2 transition-all hover:scale-[1.02]"
                    >
                      <Play className="h-3.5 w-3.5 fill-white" />
                      <span>Lật Thẻ 3D</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>

                    {isDemoUser ? (
                      <button
                        type="button"
                        onClick={() => setShowDemoLockAlert(true)}
                        className="p-2.5 rounded-2xl border border-border hover:bg-purple-50 dark:hover:bg-purple-950/40 text-muted-foreground hover:text-purple-600 transition-colors"
                        title="Nạp thêm thẻ vào bộ flashcard này"
                      >
                        <Plus className="h-4 w-4" />
                      </button>
                    ) : (
                      <Link
                        href={`/create?appendDeckId=${deck.id}&type=FLASHCARD`}
                        className="p-2.5 rounded-2xl border border-border hover:bg-purple-50 dark:hover:bg-purple-950/40 text-muted-foreground hover:text-purple-600 transition-colors"
                        title="Nạp thêm thẻ vào bộ flashcard này"
                      >
                        <Plus className="h-4 w-4" />
                      </Link>
                    )}

                    {/* Share Deck Button */}
                    <button
                      type="button"
                      onClick={() => {
                        if (isDemoUser) {
                          setShowDemoLockAlert(true);
                          return;
                        }
                        setDeckToShare(deck);
                      }}
                      className="p-2.5 rounded-2xl border border-border hover:bg-purple-50 dark:hover:bg-purple-950/40 text-muted-foreground hover:text-purple-600 transition-colors"
                      title="Chia sẻ bộ flashcard này cho bạn học hoặc đồng nghiệp"
                    >
                      <Share2 className="h-4 w-4" />
                    </button>

                    {/* Edit Deck Button (Rename & Change Specialty) */}
                    <button
                      type="button"
                      onClick={() => {
                        if (isDemoUser) {
                          setShowDemoLockAlert(true);
                          return;
                        }
                        setDeckToEdit(deck);
                      }}
                      className="p-2.5 rounded-2xl border border-border hover:bg-amber-50 dark:hover:bg-amber-950/40 text-muted-foreground hover:text-amber-600 transition-colors"
                      title="Đổi tên hoặc chuyên khoa bộ đề này"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (isDemoUser) {
                          setShowDemoLockAlert(true);
                          return;
                        }
                        setDeckToDelete(deck);
                      }}
                      className="p-2.5 rounded-2xl border border-border hover:bg-rose-50 dark:hover:bg-rose-950/40 text-muted-foreground hover:text-rose-600 transition-colors"
                      title="Xóa bộ thẻ này"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* DELETE CONFIRMATION MODAL */}
        {deckToDelete && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-background/80 backdrop-blur-sm animate-in fade-in">
            <div className="w-full max-w-md rounded-3xl border border-border bg-card p-6 shadow-2xl space-y-5 animate-in zoom-in-95">
              <div className="flex items-center gap-3 text-rose-600">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-100 dark:bg-rose-950">
                  <Trash2 className="h-6 w-6" />
                </div>
                <div>
                  <h3 className="text-base font-black text-foreground">Xác Nhận Xóa Bộ Thẻ Flashcard</h3>
                  <p className="text-xs text-muted-foreground">Xóa đồng bộ khỏi Cây Thư Mục và Trung Tâm Flashcard</p>
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-muted/40 border border-border space-y-1.5 text-xs">
                <div className="font-bold text-foreground text-sm">{deckToDelete.title}</div>
                <div className="text-muted-foreground">
                  Chuyên khoa: <strong>{deckToDelete.specialty}</strong> • Số lượng: <strong>{deckToDelete.itemCount} thẻ</strong>
                </div>
                <div className="text-[11px] text-purple-600 font-semibold">📁 Nguồn thư mục: {deckToDelete.folderName || "Thư Mục Gốc"}</div>
              </div>

              <p className="text-xs text-muted-foreground leading-relaxed">
                Bạn có chắc chắn muốn xóa bộ thẻ này khỏi Cây Thư Mục không? Toàn bộ thẻ ghi nhớ trong bộ này sẽ bị gỡ bỏ đồng thời.
              </p>

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setDeckToDelete(null)}
                  className="px-4 py-2.5 rounded-xl border border-border text-xs font-semibold hover:bg-muted"
                >
                  Hủy Bỏ
                </button>
                <button
                  type="button"
                  onClick={confirmDeleteDeck}
                  className="px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-md shadow-rose-600/20 transition-all hover:scale-105"
                >
                  Xác Nhận Xóa
                </button>
              </div>
            </div>
          </div>
        )}

        {/* DEMO LOCK ALERT */}
        {showDemoLockAlert && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-background/80 backdrop-blur-sm animate-in fade-in">
            <div className="w-full max-w-md rounded-3xl border border-amber-300 dark:border-amber-900 bg-card p-6 shadow-2xl space-y-4 animate-in zoom-in-95 text-center">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-100 dark:bg-amber-950 text-amber-600 shadow-xs">
                <Lock className="h-7 w-7" />
              </div>
              <div className="space-y-1.5">
                <h3 className="text-lg font-bold text-foreground">
                  Tài Khoản Dùng Thử Được Bảo Vệ
                </h3>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Tài khoản mẫu dùng thử đang ở chế độ <strong>&ldquo;Chỉ Xem&rdquo;</strong>. Không thể xóa bộ thẻ mẫu.
                </p>
              </div>
              <div className="pt-2 flex items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => setShowDemoLockAlert(false)}
                  className="px-4 py-2.5 rounded-xl border border-border text-xs font-semibold hover:bg-muted"
                >
                  Đã Hiểu
                </button>
                <Link
                  href="/register"
                  className="px-5 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold shadow-md shadow-purple-600/20"
                >
                  Tạo Tài Khoản Riêng
                </Link>
              </div>
            </div>
          </div>
        )}

        {/* SHARE DECK MODAL */}
        <ShareItemModal
          isOpen={!!deckToShare}
          onClose={() => setDeckToShare(null)}
          deck={deckToShare}
          itemType="DECK"
        />

        {/* EDIT DECK MODAL */}
        <EditDeckModal
          isOpen={!!deckToEdit}
          onClose={() => setDeckToEdit(null)}
          deck={deckToEdit}
          onSuccess={() => {
            loadAllFlashcardDecks();
          }}
        />

        {/* SPECIALTY MANAGER MODAL */}
        <SpecialtyManagerModal
          isOpen={showSpecialtyManager}
          onClose={() => setShowSpecialtyManager(false)}
          onChanged={() => loadAllFlashcardDecks()}
        />

        {/* COMBINED SINGLE-FOLDER FLASHCARD MODAL */}
        <FolderCombinedModal
          isOpen={showFolderCombinedModal}
          onClose={() => setShowFolderCombinedModal(false)}
          defaultMode="FLASHCARD"
        />
      </div>
    </AuthGuard>
  );
}
