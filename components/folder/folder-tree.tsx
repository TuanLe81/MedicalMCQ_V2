"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { FolderNode, Deck, FolderShareRequest } from "@/types";
import { useAuth } from "@/lib/auth-context";
import {
  Folder,
  FolderPlus,
  ChevronRight,
  ChevronDown,
  Layers,
  FileQuestion,
  Plus,
  Share2,
  Trash2,
  Lock,
  Sparkles,
  BookOpen,
  Send,
  CheckCircle2,
  XCircle,
  Clock,
  UserCheck,
  AlertCircle,
  Inbox,
  AlertTriangle,
  Pencil,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { EditDeckModal } from "@/components/deck/edit-deck-modal";
import { ShareItemModal } from "@/components/deck/share-item-modal";
import { ShareRequestsModal } from "@/components/deck/share-requests-modal";
import { FolderCombinedModal } from "@/components/folder/folder-combined-modal";

interface FolderTreeProps {
  initialFolders?: FolderNode[];
}

export function FolderTree({ initialFolders }: FolderTreeProps) {
  const {
    user,
    getUserFolders,
    saveUserFolders,
    updateUserFolder,
    deleteUserFolder,
    deleteUserDeck,
    shareRequests,
    sentShareRequests,
  } = useAuth();

  const [folders, setFolders] = useState<FolderNode[]>([]);
  const [expandedFolders, setExpandedFolders] = useState<{ [id: string]: boolean }>({});
  const [showNewFolderModal, setShowNewFolderModal] = useState(false);
  const [selectedParentId, setSelectedParentId] = useState<string | null>(null);

  // Form states
  const [newFolderName, setNewFolderName] = useState("");
  const [newFolderDesc, setNewFolderDesc] = useState("");
  const [newFolderColor, setNewFolderColor] = useState("#0284c7");

  // Edit folder states
  const [folderToEdit, setFolderToEdit] = useState<FolderNode | null>(null);
  const [editFolderName, setEditFolderName] = useState("");
  const [editFolderDesc, setEditFolderDesc] = useState("");
  const [editFolderColor, setEditFolderColor] = useState("#0284c7");

  // Share states
  const [sharingFolder, setSharingFolder] = useState<FolderNode | null>(null);
  const [deckToShare, setDeckToShare] = useState<Deck | null>(null);
  const [showShareRequestsInbox, setShowShareRequestsInbox] = useState(false);

  // Combined single-folder practice/exam modal state
  const [combinedPracticeFolder, setCombinedPracticeFolder] = useState<FolderNode | null>(null);

  // Delete states
  const [showDemoLockAlert, setShowDemoLockAlert] = useState(false);
  const [deckToDelete, setDeckToDelete] = useState<{ deck: Deck; folderName?: string } | null>(null);
  const [deckToEdit, setDeckToEdit] = useState<Deck | null>(null);
  const [folderToDelete, setFolderToDelete] = useState<FolderNode | null>(null);
  const [deleteFolderDecksToo, setDeleteFolderDecksToo] = useState<boolean>(true);

  const isDemoUser = user?.isDemo ?? false;

  // Load active user folders and listen for live cloud sync events
  useEffect(() => {
    const refresh = () => {
      const userFolders = getUserFolders();
      setFolders(userFolders);
      setExpandedFolders((prev) => {
        const next = { ...prev };
        userFolders.forEach((f) => {
          if (next[f.id] === undefined) next[f.id] = true;
        });
        return next;
      });
    };

    refresh();

    window.addEventListener("medlearn_data_synced", refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener("medlearn_data_synced", refresh);
      window.removeEventListener("storage", refresh);
    };
  }, [user]);

  const toggleExpand = (folderId: string) => {
    setExpandedFolders((prev) => ({
      ...prev,
      [folderId]: !prev[folderId],
    }));
  };

  const handleCreateFolder = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim()) return;

    if (isDemoUser) {
      setShowDemoLockAlert(true);
      setShowNewFolderModal(false);
      return;
    }

    const newFolder: FolderNode = {
      id: `folder_${Date.now()}`,
      name: newFolderName.trim(),
      description: newFolderDesc.trim() || undefined,
      color: newFolderColor,
      icon: "Folder",
      parentId: selectedParentId,
      children: [],
      decks: [],
      createdAt: new Date().toLocaleDateString("vi-VN"),
      isSystemMock: false,
    };

    let updatedFolders: FolderNode[] = [];

    if (!selectedParentId) {
      updatedFolders = [newFolder, ...folders];
    } else {
      const addSubfolder = (list: FolderNode[]): FolderNode[] => {
        return list.map((f) => {
          if (f.id === selectedParentId) {
            return {
              ...f,
              children: [...(f.children || []), newFolder],
            };
          }
          if (f.children && f.children.length > 0) {
            return {
              ...f,
              children: addSubfolder(f.children),
            };
          }
          return f;
        });
      };
      updatedFolders = addSubfolder(folders);
      setExpandedFolders((prev) => ({ ...prev, [selectedParentId]: true }));
    }

    setFolders(updatedFolders);
    saveUserFolders(updatedFolders);

    setNewFolderName("");
    setNewFolderDesc("");
    setShowNewFolderModal(false);
    setSelectedParentId(null);
  };

  const handleOpenEditFolder = (folder: FolderNode, e: React.MouseEvent) => {
    e.stopPropagation();
    if (isDemoUser) {
      setShowDemoLockAlert(true);
      return;
    }
    setFolderToEdit(folder);
    setEditFolderName(folder.name);
    setEditFolderDesc(folder.description || "");
    setEditFolderColor(folder.color || "#0284c7");
  };

  const handleSaveEditFolder = (e: React.FormEvent) => {
    e.preventDefault();
    if (!folderToEdit || !editFolderName.trim()) return;
    if (isDemoUser) {
      setShowDemoLockAlert(true);
      setFolderToEdit(null);
      return;
    }

    const res = updateUserFolder(folderToEdit.id, {
      name: editFolderName.trim(),
      description: editFolderDesc.trim() || undefined,
      color: editFolderColor,
    });
    if (res.success) {
      setFolders(getUserFolders());
      setFolderToEdit(null);
    }
  };

  const confirmDeleteFolder = () => {
    if (!folderToDelete) return;
    if (isDemoUser) {
      setShowDemoLockAlert(true);
      setFolderToDelete(null);
      return;
    }

    deleteUserFolder(folderToDelete.id, deleteFolderDecksToo);
    setFolders(getUserFolders());
    setFolderToDelete(null);
  };

  // DELETE INDIVIDUAL DECK (MCQ / Flashcard)
  const confirmDeleteDeck = () => {
    if (!deckToDelete) return;
    if (isDemoUser) {
      setShowDemoLockAlert(true);
      setDeckToDelete(null);
      return;
    }

    deleteUserDeck(deckToDelete.deck.id);
    setFolders(getUserFolders());
    setDeckToDelete(null);
  };

  const handleOpenShareModal = (folder: FolderNode, e: React.MouseEvent) => {
    e.stopPropagation();
    if (isDemoUser) {
      setShowDemoLockAlert(true);
      return;
    }
    setSharingFolder(folder);
  };

  const renderDeckCard = (deck: Deck, folderName?: string) => {
    const isMCQ = deck.type === "MCQ";
    return (
      <div
        key={deck.id}
        className="group relative flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-2xl border border-border bg-card hover:border-sky-300 dark:hover:border-sky-700 shadow-xs hover:shadow-md transition-all"
      >
        <div className="flex items-start sm:items-center gap-3">
          <div
            className={cn(
              "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl font-bold shadow-xs",
              isMCQ
                ? "bg-sky-100 dark:bg-sky-950 text-sky-600 dark:text-sky-400"
                : "bg-purple-100 dark:bg-purple-950 text-purple-600 dark:text-purple-400"
            )}
          >
            {isMCQ ? <FileQuestion className="h-5 w-5" /> : <Layers className="h-5 w-5" />}
          </div>
          <div className="space-y-0.5">
            <div className="flex items-center gap-2 flex-wrap">
              <h4 className="font-bold text-sm text-foreground group-hover:text-sky-600 transition-colors">
                {deck.title}
              </h4>
              <span
                className={cn(
                  "text-[10px] font-bold px-2 py-0.5 rounded-full uppercase",
                  isMCQ
                    ? "bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300"
                    : "bg-purple-50 text-purple-700 dark:bg-purple-950/60 dark:text-purple-300"
                )}
              >
                {deck.type}
              </span>
              <span className="text-[10px] text-muted-foreground bg-muted px-2 py-0.5 rounded-full font-medium">
                {deck.specialty}
              </span>
            </div>
            {deck.description && (
              <p className="text-xs text-muted-foreground line-clamp-1">
                {deck.description}
              </p>
            )}
          </div>
        </div>

        {/* Action Buttons: Study & Delete */}
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-xs font-semibold text-muted-foreground mr-1">
            {deck.itemCount} {isMCQ ? "câu hỏi" : "thẻ"}
          </span>

          <Link
            href={isMCQ ? `/quiz/${deck.id}` : `/flashcards/${deck.id}`}
            className={cn(
              "inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold text-white transition-all shadow-xs hover:scale-105",
              isMCQ
                ? "bg-sky-600 hover:bg-sky-700 shadow-sky-600/20"
                : "bg-purple-600 hover:bg-purple-700 shadow-purple-600/20"
            )}
          >
            <span>{isMCQ ? "Luyện Đề" : "Lật Thẻ"}</span>
            <ChevronRight className="h-3.5 w-3.5" />
          </Link>

          {/* Append More Questions / Flashcards Button */}
          {isDemoUser ? (
            <button
              type="button"
              onClick={() => setShowDemoLockAlert(true)}
              className="p-1.5 rounded-xl text-muted-foreground hover:text-sky-600 hover:bg-sky-50 dark:hover:bg-sky-950/50 transition-colors"
              title={`Nạp thêm ${isMCQ ? "câu hỏi" : "thẻ"} vào bộ đề này`}
            >
              <Plus className="h-4 w-4" />
            </button>
          ) : (
            <Link
              href={`/create?appendDeckId=${deck.id}&type=${deck.type}`}
              className="p-1.5 rounded-xl text-muted-foreground hover:text-sky-600 hover:bg-sky-50 dark:hover:bg-sky-950/50 transition-colors"
              title={`Nạp thêm ${isMCQ ? "câu hỏi" : "thẻ"} vào bộ đề này`}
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
            className="p-1.5 rounded-xl text-muted-foreground hover:text-sky-600 hover:bg-sky-50 dark:hover:bg-sky-950/50 transition-colors"
            title="Chia sẻ bộ đề này cho bạn học hoặc đồng nghiệp"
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
            className="p-1.5 rounded-xl text-muted-foreground hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/50 transition-colors"
            title="Đổi tên hoặc chuyên khoa bộ đề này"
          >
            <Pencil className="h-4 w-4" />
          </button>

          {/* Delete Deck Button */}
          <button
            type="button"
            onClick={() => setDeckToDelete({ deck, folderName })}
            className="p-1.5 rounded-xl text-muted-foreground hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition-colors"
            title="Xóa bộ câu hỏi / thẻ này"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </div>
    );
  };

  const renderFolder = (folder: FolderNode, level: number = 0) => {
    const isExpanded = !!expandedFolders[folder.id];
    const hasChildren =
      (folder.children && folder.children.length > 0) ||
      (folder.decks && folder.decks.length > 0);

    return (
      <div key={folder.id} className="space-y-2">
        {/* Folder Bar */}
        <div
          className={cn(
            "flex items-center justify-between p-3 rounded-2xl border transition-all select-none",
            level === 0
              ? "bg-muted/40 border-border font-bold text-foreground hover:bg-muted/70"
              : "bg-card border-border/80 text-foreground hover:border-sky-300 dark:hover:border-sky-700",
            folder.isShared && "border-indigo-300 dark:border-indigo-800 bg-indigo-50/20 dark:bg-indigo-950/20"
          )}
          style={{ marginLeft: `${level * 18}px` }}
        >
          <div
            className="flex items-center gap-2.5 flex-1 cursor-pointer"
            onClick={() => toggleExpand(folder.id)}
          >
            {hasChildren ? (
              isExpanded ? (
                <ChevronDown className="h-4 w-4 text-muted-foreground" />
              ) : (
                <ChevronRight className="h-4 w-4 text-muted-foreground" />
              )
            ) : (
              <span className="w-4" />
            )}

            <div
              className="flex h-8 w-8 items-center justify-center rounded-xl text-white shadow-xs"
              style={{ backgroundColor: folder.color || "#0284c7" }}
            >
              <Folder className="h-4 w-4" />
            </div>

            <div className="space-y-0.5">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs sm:text-sm font-bold">{folder.name}</span>
                {folder.isShared && (
                  <span className="text-[10px] bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 px-2 py-0.2 rounded-full font-semibold">
                    🔗 Được chia sẻ bởi {folder.sharedBy}
                  </span>
                )}
                {folder.isSystemMock && (
                  <span className="text-[10px] bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 px-2 py-0.2 rounded-full font-semibold">
                    🔒 Thư mục mẫu (Chỉ xem)
                  </span>
                )}
              </div>
              {folder.description && (
                <p className="text-[11px] text-muted-foreground line-clamp-1 font-normal">
                  {folder.description}
                </p>
              )}
            </div>
          </div>

          {/* Folder Actions */}
          <div className="flex items-center gap-1 shrink-0">
            {hasChildren && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setCombinedPracticeFolder(folder);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-gradient-to-r from-sky-600 to-indigo-600 hover:from-sky-700 hover:to-indigo-700 text-white text-[11px] font-bold shadow-2xs transition-all hover:scale-105 mr-0.5"
                title="Gộp các bộ đề trong thư mục này thành 1 bài kiểm tra tổng hợp hoặc lật thẻ tổng hợp"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Ôn Tổng Hợp</span>
              </button>
            )}

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (isDemoUser) {
                  setShowDemoLockAlert(true);
                  return;
                }
                setSelectedParentId(folder.id);
                setShowNewFolderModal(true);
              }}
              className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
              title="Thêm thư mục con"
            >
              <Plus className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={(e) => handleOpenShareModal(folder, e)}
              className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground hover:text-indigo-600 transition-colors"
              title="Chia sẻ thư mục"
            >
              <Share2 className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={(e) => handleOpenEditFolder(folder, e)}
              className="p-1.5 rounded-lg hover:bg-amber-50 dark:hover:bg-amber-950/50 text-muted-foreground hover:text-amber-600 transition-colors"
              title="Đổi tên & chỉnh sửa thư mục"
            >
              <Pencil className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (isDemoUser) {
                  setShowDemoLockAlert(true);
                  return;
                }
                setDeleteFolderDecksToo(true);
                setFolderToDelete(folder);
              }}
              className="p-1.5 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950 text-muted-foreground hover:text-rose-600 transition-colors"
              title="Xóa thư mục"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Expanded Folder Content (Subfolders & Decks) */}
        {isExpanded && (
          <div className="space-y-2 pt-1" style={{ marginLeft: `${level * 18 + 14}px` }}>
            {/* Render Decks inside this folder */}
            {folder.decks && folder.decks.length > 0 && (
              <div className="space-y-2">
                {folder.decks.map((deck) => renderDeckCard(deck, folder.name))}
              </div>
            )}

            {/* Render Subfolders */}
            {folder.children && folder.children.length > 0 && (
              <div className="space-y-2">
                {folder.children.map((child) => renderFolder(child, level + 1))}
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  const pendingRequests = shareRequests.filter((r) => r.status === "PENDING");

  return (
    <div className="space-y-6">
      {/* Top Header Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5 rounded-3xl border border-border bg-card shadow-xs">
        <div className="space-y-1">
          <h2 className="text-xl font-bold text-foreground flex items-center gap-2">
            <BookOpen className="h-5 w-5 text-sky-600" />
            <span>Cây Thư Mục Học Tập Cá Nhân</span>
          </h2>
          <p className="text-xs text-muted-foreground">
            Tổ chức các module Nội, Ngoại, Sản, Nhi và các chuyên khoa đa cấp linh hoạt
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {/* Share Inbox Button */}
          <button
            type="button"
            onClick={() => setShowShareRequestsInbox(true)}
            className="relative inline-flex items-center gap-1.5 px-3.5 py-2 rounded-2xl border border-border bg-background hover:bg-muted font-bold text-xs text-foreground transition-all shadow-xs"
          >
            <Inbox className="h-4 w-4 text-indigo-600" />
            <span>Hộp Thư Chia Sẻ</span>
            {pendingRequests.length > 0 ? (
              <span className="flex h-5 min-w-5 px-1 items-center justify-center rounded-full bg-rose-500 text-white text-[10px] font-bold animate-pulse">
                {pendingRequests.length}
              </span>
            ) : (shareRequests.length > 0 || sentShareRequests.length > 0) ? (
              <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-300 font-bold">
                {shareRequests.length + sentShareRequests.length}
              </span>
            ) : null}
          </button>

          {/* New Root Folder Button */}
          <button
            type="button"
            onClick={() => {
              if (isDemoUser) {
                setShowDemoLockAlert(true);
                return;
              }
              setSelectedParentId(null);
              setShowNewFolderModal(true);
            }}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-2xl bg-sky-600 hover:bg-sky-700 text-white font-bold text-xs sm:text-sm shadow-md shadow-sky-600/20 transition-all hover:scale-105"
          >
            <FolderPlus className="h-4 w-4" />
            <span>Tạo Thư Mục Mới</span>
          </button>
        </div>
      </div>

      {/* Demo Mode Notice Banner */}
      {isDemoUser && (
        <div className="p-4 rounded-2xl border border-amber-300 dark:border-amber-900/60 bg-amber-50/80 dark:bg-amber-950/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs animate-in fade-in">
          <div className="flex items-center gap-2.5 text-amber-900 dark:text-amber-200">
            <Lock className="h-4 w-4 text-amber-600 shrink-0" />
            <span>
              <strong>Chế độ Xem Thử Nghiệm:</strong> Bạn đang truy cập bằng Tài Khoản Mẫu (demo_guest). Các thao tác tạo, sửa đổi hoặc xóa tài liệu đều bị khóa ở chế độ này.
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

      {/* EMPTY STATE FOR NEW USERS */}
      {folders.length === 0 ? (
        <div className="p-10 sm:p-14 rounded-3xl border-2 border-dashed border-border bg-card/40 text-center space-y-6 animate-in fade-in">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-3xl bg-sky-50 dark:bg-sky-950 text-sky-600 shadow-inner">
            <Folder className="h-8 w-8" />
          </div>
          <div className="space-y-1.5 max-w-md mx-auto">
            <h3 className="text-lg font-bold text-foreground">
              Cây Thư Mục Của Bạn Đang Trống
            </h3>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Bạn chưa có thư mục học tập nào. Hãy tạo thư mục đầu tiên để tổ chức các bài trắc nghiệm MCQ và Flashcard theo từng chuyên khoa!
            </p>
          </div>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => {
                if (isDemoUser) {
                  setShowDemoLockAlert(true);
                  return;
                }
                setSelectedParentId(null);
                setShowNewFolderModal(true);
              }}
              className="px-5 py-2.5 rounded-2xl bg-sky-600 hover:bg-sky-700 text-white font-bold text-xs shadow-md shadow-sky-600/20 transition-all"
            >
              Tạo Thư Mục Đầu Tiên
            </button>
            <Link
              href="/create"
              className="px-5 py-2.5 rounded-2xl border border-border bg-card hover:bg-muted font-bold text-xs text-foreground transition-all"
            >
              🤖 Dùng AI Tạo Đề Mới
            </Link>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {folders.map((folder) => renderFolder(folder, 0))}
        </div>
      )}

      {/* CONFIRM DELETE DECK MODAL */}
      {deckToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-background/80 backdrop-blur-sm animate-in fade-in">
          <div className="w-full max-w-md rounded-3xl border border-border bg-card p-6 shadow-2xl space-y-5 animate-in zoom-in-95">
            <div className="flex items-center gap-3 text-rose-600">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-100 dark:bg-rose-950">
                <Trash2 className="h-6 w-6" />
              </div>
              <div>
                <h3 className="text-base font-black text-foreground">Xác Nhận Xóa Bộ Đề</h3>
                <p className="text-xs text-muted-foreground">Thao tác này sẽ xóa vĩnh viễn bộ câu hỏi</p>
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-muted/40 border border-border space-y-1.5 text-xs">
              <div className="font-bold text-foreground text-sm">{deckToDelete.deck.title}</div>
              <div className="text-muted-foreground">
                Loại: <strong>{deckToDelete.deck.type}</strong> • Chuyên khoa: <strong>{deckToDelete.deck.specialty}</strong> • Số lượng: <strong>{deckToDelete.deck.itemCount} câu/thẻ</strong>
              </div>
              {deckToDelete.folderName && (
                <div className="text-[11px] text-sky-600 font-semibold">📁 Nằm trong: {deckToDelete.folderName}</div>
              )}
            </div>

            <p className="text-xs text-muted-foreground leading-relaxed">
              Bạn có chắc chắn muốn xóa bộ đề này khỏi Cây Thư Mục không? Toàn bộ câu hỏi và thẻ trong bộ đề này sẽ bị gỡ bỏ.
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
                Xóa Bộ Đề
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CONFIRM DELETE FOLDER MODAL */}
      {folderToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-background/80 backdrop-blur-sm animate-in fade-in">
          <div className="w-full max-w-md rounded-3xl border border-border bg-card p-6 shadow-2xl space-y-5 animate-in zoom-in-95">
            <div className="flex items-center gap-3 text-rose-600">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-100 dark:bg-rose-950">
                <Trash2 className="h-6 w-6" />
              </div>
              <div>
                <h3 className="text-base font-black text-foreground">Xác Nhận Xóa Thư Mục</h3>
                <p className="text-xs text-muted-foreground">Lưu thay đổi vĩnh viễn trên tài khoản của bạn</p>
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-muted/40 border border-border text-xs space-y-1">
              <div className="font-bold text-foreground text-sm">📁 {folderToDelete.name}</div>
              {folderToDelete.description && <div className="text-muted-foreground">{folderToDelete.description}</div>}
            </div>

            <div className="space-y-2 text-xs">
              <label className="flex items-start gap-2.5 p-3 rounded-2xl border border-border bg-background cursor-pointer hover:border-rose-300 transition-colors">
                <input
                  type="radio"
                  name="delete_folder_mode"
                  checked={deleteFolderDecksToo}
                  onChange={() => setDeleteFolderDecksToo(true)}
                  className="mt-0.5 h-4 w-4 text-rose-600"
                />
                <div>
                  <div className="font-bold text-foreground">Xóa thư mục và toàn bộ bộ đề bên trong</div>
                  <div className="text-[11px] text-muted-foreground">
                    Xóa đồng bộ vĩnh viễn cả thư mục con lẫn tất cả bộ đề MCQ/Flashcard nằm trong thư mục này.
                  </div>
                </div>
              </label>

              <label className="flex items-start gap-2.5 p-3 rounded-2xl border border-border bg-background cursor-pointer hover:border-sky-300 transition-colors">
                <input
                  type="radio"
                  name="delete_folder_mode"
                  checked={!deleteFolderDecksToo}
                  onChange={() => setDeleteFolderDecksToo(false)}
                  className="mt-0.5 h-4 w-4 text-sky-600"
                />
                <div>
                  <div className="font-bold text-foreground">Chỉ gỡ thư mục, giữ lại các bộ đề</div>
                  <div className="text-[11px] text-muted-foreground">
                    Các bộ đề bên trong sẽ được chuyển tự động về Ngân Hàng Bộ Đề Của Tôi.
                  </div>
                </div>
              </label>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setFolderToDelete(null)}
                className="px-4 py-2.5 rounded-xl border border-border text-xs font-semibold hover:bg-muted"
              >
                Hủy Bỏ
              </button>
              <button
                type="button"
                onClick={confirmDeleteFolder}
                className="px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-md shadow-rose-600/20 transition-all hover:scale-105"
              >
                Xác Nhận Xóa
              </button>
            </div>
          </div>
        </div>
      )}

      {/* EDIT FOLDER MODAL */}
      {folderToEdit && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-background/80 backdrop-blur-sm animate-in fade-in">
          <div className="w-full max-w-md rounded-3xl border border-border bg-card p-6 shadow-2xl space-y-4 animate-in zoom-in-95">
            <div className="flex items-center justify-between border-b border-border/60 pb-3">
              <div className="flex items-center gap-2">
                <Pencil className="h-4 w-4 text-amber-600" />
                <h3 className="font-bold text-base text-foreground">
                  Đổi Tên &amp; Chỉnh Sửa Thư Mục
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setFolderToEdit(null)}
                className="text-muted-foreground hover:text-foreground text-sm"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveEditFolder} className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-bold uppercase text-muted-foreground">
                  Tên Thư Mục *
                </label>
                <input
                  type="text"
                  required
                  value={editFolderName}
                  onChange={(e) => setEditFolderName(e.target.value)}
                  placeholder="Nhập tên thư mục mới..."
                  className="w-full px-4 py-2.5 rounded-2xl border border-border bg-background text-xs sm:text-sm font-bold text-foreground focus:ring-2 focus:ring-sky-500/50 outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-bold uppercase text-muted-foreground">
                  Mô Tả (Tùy chọn)
                </label>
                <textarea
                  rows={2}
                  value={editFolderDesc}
                  onChange={(e) => setEditFolderDesc(e.target.value)}
                  placeholder="Mô tả nội dung thư mục..."
                  className="w-full p-3 rounded-2xl border border-border bg-background text-xs text-foreground focus:ring-2 focus:ring-sky-500/50 outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-bold uppercase text-muted-foreground">
                  Màu Sắc Biểu Tượng
                </label>
                <div className="flex items-center gap-2">
                  {["#0284c7", "#f43f5e", "#8b5cf6", "#10b981", "#f59e0b", "#06b6d4", "#6366f1"].map((color) => (
                    <button
                      key={color}
                      type="button"
                      onClick={() => setEditFolderColor(color)}
                      className={cn(
                        "h-7 w-7 rounded-xl transition-all",
                        editFolderColor === color ? "ring-2 ring-foreground ring-offset-2 scale-110" : "opacity-80"
                      )}
                      style={{ backgroundColor: color }}
                    />
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-border/60">
                <button
                  type="button"
                  onClick={() => setFolderToEdit(null)}
                  className="px-4 py-2.5 rounded-xl border border-border text-xs font-semibold hover:bg-muted"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold shadow-md shadow-sky-600/20 transition-all hover:scale-105"
                >
                  Lưu Thay Đổi
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CREATE FOLDER MODAL */}
      {showNewFolderModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-background/80 backdrop-blur-sm animate-in fade-in">
          <div className="w-full max-w-md rounded-3xl border border-border bg-card p-6 shadow-2xl space-y-4 animate-in zoom-in-95">
            <div className="flex items-center justify-between border-b border-border/60 pb-3">
              <h3 className="font-bold text-base text-foreground">
                {selectedParentId ? "Tạo Thư Mục Con" : "Tạo Thư Mục Gốc Mới"}
              </h3>
              <button
                type="button"
                onClick={() => setShowNewFolderModal(false)}
                className="text-muted-foreground hover:text-foreground text-sm"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleCreateFolder} className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-bold uppercase text-muted-foreground">
                  Tên Thư Mục *
                </label>
                <input
                  type="text"
                  required
                  placeholder="VD: Module Tim Mạch, Dược Lý Y4..."
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-2xl border border-border bg-background text-xs sm:text-sm text-foreground focus:ring-2 focus:ring-sky-500/50 outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-bold uppercase text-muted-foreground">
                  Mô Tả (Tùy chọn)
                </label>
                <textarea
                  rows={2}
                  placeholder="Mô tả mục tiêu học tập của thư mục này..."
                  value={newFolderDesc}
                  onChange={(e) => setNewFolderDesc(e.target.value)}
                  className="w-full p-3 rounded-2xl border border-border bg-background text-xs text-foreground focus:ring-2 focus:ring-sky-500/50 outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-bold uppercase text-muted-foreground">
                  Màu Sắc Biểu Tượng
                </label>
                <div className="flex items-center gap-2">
                  {["#0284c7", "#f43f5e", "#8b5cf6", "#10b981", "#f59e0b", "#06b6d4"].map((color) => (
                    <button
                      key={color}
                      type="button"
                      onClick={() => setNewFolderColor(color)}
                      className={cn(
                        "h-7 w-7 rounded-xl transition-all",
                        newFolderColor === color ? "ring-2 ring-foreground ring-offset-2 scale-110" : "opacity-80"
                      )}
                      style={{ backgroundColor: color }}
                    />
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-border/60">
                <button
                  type="button"
                  onClick={() => setShowNewFolderModal(false)}
                  className="px-4 py-2.5 rounded-xl border border-border text-xs font-semibold hover:bg-muted"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold shadow-md shadow-sky-600/20 transition-all hover:scale-105"
                >
                  Tạo Thư Mục
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* SHARE FOLDER MODAL */}
      <ShareItemModal
        isOpen={!!sharingFolder}
        onClose={() => setSharingFolder(null)}
        folder={sharingFolder}
        itemType="FOLDER"
      />

      {/* SHARE INDIVIDUAL DECK MODAL */}
      <ShareItemModal
        isOpen={!!deckToShare}
        onClose={() => setDeckToShare(null)}
        deck={deckToShare}
        itemType="DECK"
      />

      {/* SHARE REQUESTS INBOX MODAL */}
      <ShareRequestsModal
        isOpen={showShareRequestsInbox}
        onClose={() => setShowShareRequestsInbox(false)}
        onAccepted={() => setFolders(getUserFolders())}
      />


      {/* DEMO LOCKED ALERT MODAL */}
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
                Tài khoản mẫu dùng thử đang ở chế độ <strong>&ldquo;Chỉ Xem&rdquo;</strong>. Hệ thống không cho phép sửa hoặc xóa dữ liệu mẫu chung.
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
                className="px-5 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold shadow-md shadow-sky-600/20"
              >
                Tạo Tài Khoản Riêng Ngay
              </Link>
            </div>
          </div>
        </div>
      )}

      {/* EDIT DECK MODAL */}
      <EditDeckModal
        isOpen={!!deckToEdit}
        onClose={() => setDeckToEdit(null)}
        deck={deckToEdit}
        onSuccess={() => {
          const userFolders = getUserFolders();
          setFolders(userFolders);
        }}
      />

      {/* COMBINED SINGLE-FOLDER PRACTICE / EXAM MODAL */}
      <FolderCombinedModal
        isOpen={!!combinedPracticeFolder}
        onClose={() => setCombinedPracticeFolder(null)}
        lockedFolder={combinedPracticeFolder}
      />
    </div>
  );
}
