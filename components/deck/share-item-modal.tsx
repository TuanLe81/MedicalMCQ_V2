"use client";

import React, { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import { FolderNode, Deck } from "@/types";
import { useAuth, DeckWithFolder } from "@/lib/auth-context";
import {
  Share2,
  Check,
  X,
  User,
  Users,
  Mail,
  Layers,
  FileQuestion,
  FolderTree,
  AlertCircle,
  CheckCircle2,
  Send,
  Lock,
  Search,
  RefreshCw,
} from "lucide-react";
import { cn } from "@/lib/utils";

interface ShareItemModalProps {
  isOpen: boolean;
  onClose: () => void;
  folder?: FolderNode | null;
  deck?: Deck | DeckWithFolder | null;
  itemType: "FOLDER" | "DECK";
  onSuccess?: () => void;
}

interface SuggestedRecipient {
  id: string;
  name: string;
  username?: string;
  email: string;
  medicalSchool?: string;
  isMockSeed: boolean;
  targetToken: string;
}

const MOCK_SEED_IDS = new Set(["user_001", "user_002", "user_003", "user_004"]);

export const ShareItemModal: React.FC<ShareItemModalProps> = ({
  isOpen,
  onClose,
  folder,
  deck,
  itemType,
  onSuccess,
}) => {
  const { user, sendMultiShareRequests } = useAuth();

  const [manualInput, setManualInput] = useState("");
  const [selectedTargets, setSelectedTargets] = useState<string[]>([]);
  const [feedback, setFeedback] = useState<{ success: boolean; message: string } | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isLoadingUsers, setIsLoadingUsers] = useState(false);
  const [suggestedUsers, setSuggestedUsers] = useState<SuggestedRecipient[]>([]);

  const filterAndDedupeUsers = (rawUsers: any[]): SuggestedRecipient[] => {
    const seen = new Set<string>();
    const result: SuggestedRecipient[] = [];
    const myEmail = (user?.email || "").toLowerCase().trim();
    const myUsername = (user?.username || "").toLowerCase().trim();

    for (const u of rawUsers || []) {
      if (!u || u.isDemo || u.id === "user_demo_guest") continue;
      if (u.id === user?.id) continue;
      const uEmail = String(u.email || "").toLowerCase().trim();
      const uUsername = String(u.username || "").toLowerCase().trim();
      if (myEmail && uEmail && uEmail === myEmail) continue;
      if (myUsername && uUsername && uUsername === myUsername) continue;

      const key = uEmail || uUsername || String(u.id || "").toLowerCase().trim();
      if (!key || seen.has(key)) continue;
      seen.add(key);

      const targetToken = (u.email || u.username || u.id || "").trim();
      if (!targetToken) continue;

      const isMockSeed =
        MOCK_SEED_IDS.has(String(u.id || "")) ||
        (uEmail.endsWith("@med.edu.vn") && MOCK_SEED_IDS.has(String(u.id || "")));

      result.push({
        id: String(u.id || key),
        name: u.name || u.username || "Thành viên",
        username: u.username || undefined,
        email: u.email || "",
        medicalSchool: u.medicalSchool || undefined,
        isMockSeed,
        targetToken,
      });
    }

    // Prioritize real registered accounts above mock leaderboard accounts
    result.sort((a, b) => {
      if (a.isMockSeed !== b.isMockSeed) return a.isMockSeed ? 1 : -1;
      return a.name.localeCompare(b.name, "vi");
    });

    return result;
  };

  const loadUsersFromCloud = async () => {
    setIsLoadingUsers(true);
    try {
      const res = await fetch(`/api/cloud-sync/users?fresh=1&t=${Date.now()}`, {
        cache: "no-store",
      });
      if (res.ok) {
        const data = await res.json();
        if (data.success && Array.isArray(data.users)) {
          setSuggestedUsers(filterAndDedupeUsers(data.users));
          try {
            localStorage.setItem("medlearn_users", JSON.stringify(data.users));
          } catch (e) {}
          setIsLoadingUsers(false);
          return;
        }
      }
    } catch (e) {}

    try {
      const storedStr = localStorage.getItem("medlearn_users");
      if (storedStr) {
        const list = JSON.parse(storedStr);
        setSuggestedUsers(filterAndDedupeUsers(list));
      }
    } catch (e) {}
    setIsLoadingUsers(false);
  };

  useEffect(() => {
    if (isOpen) {
      setManualInput("");
      setSelectedTargets([]);
      setFeedback(null);
      setIsSubmitting(false);
      loadUsersFromCloud();
    }
  }, [isOpen, user?.id]);

  const filteredUsers = useMemo(() => {
    const q = manualInput.split(",")[manualInput.split(",").length - 1].trim().toLowerCase().replace(/^@/, "");
    if (!q) return suggestedUsers;
    return suggestedUsers.filter(
      (u) =>
        u.name.toLowerCase().includes(q) ||
        (u.username && u.username.toLowerCase().includes(q)) ||
        (u.email && u.email.toLowerCase().includes(q))
    );
  }, [suggestedUsers, manualInput]);

  if (!isOpen) return null;
  if (itemType === "FOLDER" && !folder) return null;
  if (itemType === "DECK" && !deck) return null;

  if (user?.isDemo) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in">
        <div className="w-full max-w-md rounded-3xl border border-amber-300 dark:border-amber-900 bg-card p-6 shadow-2xl space-y-4 animate-in zoom-in-95 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-100 dark:bg-amber-950 text-amber-600 shadow-xs">
            <Lock className="h-7 w-7" />
          </div>
          <div className="space-y-1.5">
            <h3 className="text-lg font-bold text-foreground">
              Tài Khoản Mẫu Đang Ở Chế Độ Chỉ Xem
            </h3>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Bạn đang đăng nhập bằng Tài Khoản Mẫu (demo_guest). Chế độ này không cho phép gửi lời mời chia sẻ dữ liệu. Vui lòng đăng ký tài khoản cá nhân!
            </p>
          </div>
          <div className="pt-2 flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl border border-border text-xs font-semibold hover:bg-muted"
            >
              Đóng
            </button>
            <Link
              href="/register"
              onClick={onClose}
              className="px-5 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold shadow-md shadow-sky-600/20"
            >
              Tạo Tài Khoản Riêng
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const itemName = itemType === "FOLDER" ? folder?.name : deck?.title;
  const isMCQ = itemType === "DECK" && deck?.type === "MCQ";

  const countFolderStats = (node?: FolderNode | null): { deckCount: number; itemCount: number } => {
    if (!node) return { deckCount: 0, itemCount: 0 };
    let deckCount = (node.decks || []).length;
    let itemCount = (node.decks || []).reduce(
      (sum, d) => sum + ((d.questions?.length || 0) + (d.flashcards?.length || 0) || d.itemCount || 0),
      0
    );
    for (const child of node.children || []) {
      const sub = countFolderStats(child);
      deckCount += sub.deckCount;
      itemCount += sub.itemCount;
    }
    return { deckCount, itemCount };
  };

  const folderStats = itemType === "FOLDER" ? countFolderStats(folder) : { deckCount: 0, itemCount: 0 };
  const deckItemCount =
    itemType === "DECK"
      ? (deck?.questions?.length || 0) + (deck?.flashcards?.length || 0) || deck?.itemCount || 0
      : 0;

  const toggleTarget = (token: string) => {
    const norm = token.trim();
    if (!norm) return;
    setSelectedTargets((prev) => {
      const exists = prev.some((t) => t.toLowerCase() === norm.toLowerCase());
      if (exists) {
        return prev.filter((t) => t.toLowerCase() !== norm.toLowerCase());
      }
      return [...prev, norm];
    });
    setFeedback(null);
  };

  const buildCombinedTargets = (): string[] => {
    const list = [...selectedTargets];
    const typedTokens = manualInput
      .split(/[,;\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    for (const tok of typedTokens) {
      if (!list.some((existing) => existing.toLowerCase() === tok.toLowerCase())) {
        list.push(tok);
      }
    }
    return list;
  };

  const handleSendShare = async (e: React.FormEvent) => {
    e.preventDefault();
    const allTargets = buildCombinedTargets();
    if (allTargets.length === 0) {
      setFeedback({
        success: false,
        message: "Vui lòng chọn ít nhất một người nhận hoặc nhập Email / Tên đăng nhập!",
      });
      return;
    }

    setIsSubmitting(true);
    setFeedback(null);

    try {
      const itemToShare = itemType === "FOLDER" ? folder! : deck!;
      const res = await sendMultiShareRequests(itemToShare, allTargets, itemType);

      setIsSubmitting(false);
      if (res.success) {
        const namesLabel =
          res.deliveredNames && res.deliveredNames.length > 0
            ? res.deliveredNames.join(", ")
            : allTargets.join(", ");
        const partialNote =
          res.failedTargets && res.failedTargets.length > 0
            ? ` (Không tìm thấy: ${res.failedTargets.join(", ")})`
            : "";

        setFeedback({
          success: true,
          message: `Đã chia sẻ và đồng bộ trực tiếp "${itemName}" tới thư viện của: ${namesLabel}!${partialNote}`,
        });
        setSelectedTargets([]);
        setManualInput("");
        if (onSuccess) onSuccess();
        setTimeout(() => {
          onClose();
        }, 2200);
      } else {
        setFeedback({
          success: false,
          message: res.error || "Không thể gửi lời mời chia sẻ. Vui lòng kiểm tra lại tên đăng nhập hoặc email người nhận.",
        });
      }
    } catch (err: any) {
      setIsSubmitting(false);
      setFeedback({
        success: false,
        message: "Đã xảy ra lỗi kết nối khi gửi chia sẻ, vui lòng thử lại.",
      });
    }
  };

  const totalRecipientsCount = buildCombinedTargets().length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in">
      <div className="w-full max-w-lg rounded-3xl border border-border bg-card p-5 sm:p-6 shadow-2xl space-y-4 animate-in zoom-in-95">
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-border/60 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-100 dark:bg-sky-950 text-sky-600 dark:text-sky-400">
              <Share2 className="h-5 w-5" />
            </div>
            <div>
              <h3 className="font-bold text-base text-foreground">
                {itemType === "FOLDER" ? "Chia Sẻ Thư Mục Đa Người Dùng" : "Chia Sẻ Bộ Đề Đa Người Dùng"}
              </h3>
              <p className="text-[11px] text-muted-foreground">
                Chọn 1 hoặc nhiều người nhận cùng lúc • Bản sao độc lập, không ảnh hưởng dữ liệu cá nhân
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-8 w-8 rounded-full flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Item Summary Card */}
        <div className="p-3.5 rounded-2xl border border-border bg-muted/30 flex items-center gap-3">
          <div
            className={cn(
              "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl font-bold shadow-xs",
              itemType === "FOLDER"
                ? "bg-amber-100 dark:bg-amber-950 text-amber-600 dark:text-amber-400"
                : isMCQ
                ? "bg-sky-100 dark:bg-sky-950 text-sky-600 dark:text-sky-400"
                : "bg-purple-100 dark:bg-purple-950 text-purple-600 dark:text-purple-400"
            )}
          >
            {itemType === "FOLDER" ? (
              <FolderTree className="h-5 w-5" />
            ) : isMCQ ? (
              <FileQuestion className="h-5 w-5" />
            ) : (
              <Layers className="h-5 w-5" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <h4 className="font-bold text-sm text-foreground truncate">{itemName}</h4>
            <p className="text-[11px] text-muted-foreground truncate">
              {itemType === "FOLDER"
                ? `Thư mục gồm ${folderStats.deckCount} bộ đề • ${folderStats.itemCount} câu hỏi / thẻ`
                : `${deck?.specialty || "Y Khoa"} • ${deckItemCount} câu hỏi / thẻ`}
            </p>
          </div>
        </div>

        {/* Share Form */}
        <form onSubmit={handleSendShare} className="space-y-3.5">
          {/* Selected Recipient Chips */}
          {selectedTargets.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-bold text-sky-700 dark:text-sky-300">
                <span className="flex items-center gap-1">
                  <Users className="h-3.5 w-3.5" />
                  <span>Đã chọn {selectedTargets.length} người nhận:</span>
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedTargets([])}
                  className="text-[10px] text-rose-600 hover:underline font-semibold"
                >
                  Bỏ chọn tất cả
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5 p-2.5 rounded-2xl border border-sky-200 dark:border-sky-800 bg-sky-50/50 dark:bg-sky-950/30">
                {selectedTargets.map((tok) => {
                  const matched = suggestedUsers.find(
                    (u) => u.targetToken.toLowerCase() === tok.toLowerCase()
                  );
                  return (
                    <span
                      key={tok}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-sky-600 text-white text-[11px] font-bold shadow-2xs"
                    >
                      <span>{matched ? `${matched.name} (${matched.username ? `@${matched.username}` : matched.email})` : tok}</span>
                      <button
                        type="button"
                        onClick={() => toggleTarget(tok)}
                        className="hover:bg-white/20 rounded-full p-0.5"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  );
                })}
              </div>
            </div>
          )}

          {/* Input / Search */}
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-foreground flex items-center justify-between">
              <span>Tìm kiếm hoặc nhập Username / Email người nhận:</span>
              <span className="text-[10px] text-muted-foreground font-normal">
                Có thể nhập nhiều người, ngăn cách bằng dấu phẩy
              </span>
            </label>
            <div className="relative">
              <Search className="absolute left-3.5 top-3 h-4 w-4 text-muted-foreground" />
              <input
                type="text"
                value={manualInput}
                onChange={(e) => setManualInput(e.target.value)}
                placeholder="VD: bs_tunalee, glinh_3012 hoặc email@gmail.com..."
                className="w-full pl-10 pr-9 py-2.5 rounded-xl border border-border bg-background text-xs sm:text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-sky-500 font-medium"
                autoFocus
              />
              {manualInput && (
                <button
                  type="button"
                  onClick={() => setManualInput("")}
                  className="absolute right-3 top-2.5 p-0.5 rounded-md text-muted-foreground hover:text-foreground"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>

          {/* Full Scrollable Registered Members Picker */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">
                Danh sách tài khoản thành viên trên hệ thống ({filteredUsers.length}):
              </p>
              <button
                type="button"
                onClick={loadUsersFromCloud}
                disabled={isLoadingUsers}
                className="inline-flex items-center gap-1 text-[10px] font-bold text-sky-600 hover:underline disabled:opacity-50"
              >
                <RefreshCw className={cn("h-3 w-3", isLoadingUsers && "animate-spin")} />
                <span>Làm mới</span>
              </button>
            </div>

            <div className="max-h-48 overflow-y-auto rounded-2xl border border-border bg-background/60 p-2 space-y-1">
              {filteredUsers.length === 0 ? (
                <p className="text-[11px] text-muted-foreground text-center py-4">
                  {isLoadingUsers
                    ? "Đang tải danh sách thành viên..."
                    : "Không khớp gợi ý có sẵn — bạn vẫn có thể bấm Gửi trực tiếp theo Email/Username đã nhập ở trên."}
                </p>
              ) : (
                filteredUsers.map((su) => {
                  const isSelected = selectedTargets.some(
                    (t) => t.toLowerCase() === su.targetToken.toLowerCase()
                  );
                  return (
                    <button
                      key={su.id}
                      type="button"
                      onClick={() => {
                        toggleTarget(su.targetToken);
                        if (manualInput && !manualInput.includes(",")) {
                          setManualInput("");
                        }
                      }}
                      className={cn(
                        "w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-left transition-all",
                        isSelected
                          ? "border-sky-500 bg-sky-50 dark:bg-sky-950/60 text-sky-900 dark:text-sky-200 shadow-2xs"
                          : "border-transparent hover:border-border hover:bg-muted/60 text-foreground"
                      )}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={cn(
                            "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[11px] font-bold",
                            isSelected
                              ? "bg-sky-600 text-white"
                              : "bg-muted text-muted-foreground"
                          )}
                        >
                          {isSelected ? <Check className="h-3.5 w-3.5" /> : <User className="h-3.5 w-3.5" />}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs font-bold truncate">{su.name}</span>
                            {su.username && (
                              <span className="text-[10px] font-semibold text-sky-600 dark:text-sky-400">
                                @{su.username}
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] text-muted-foreground truncate">
                            {su.email}
                            {su.medicalSchool ? ` • ${su.medicalSchool}` : ""}
                          </div>
                        </div>
                      </div>

                      <span
                        className={cn(
                          "text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0",
                          isSelected
                            ? "bg-sky-600 text-white"
                            : "bg-muted text-muted-foreground"
                        )}
                      >
                        {isSelected ? "Đã chọn" : "+ Chọn"}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Feedback message */}
          {feedback && (
            <div
              className={cn(
                "p-3 rounded-xl border text-xs flex items-start gap-2",
                feedback.success
                  ? "bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-300"
                  : "bg-rose-50 border-rose-200 text-rose-800 dark:bg-rose-950/40 dark:border-rose-800 dark:text-rose-300"
              )}
            >
              {feedback.success ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
              )}
              <span className="leading-relaxed">{feedback.message}</span>
            </div>
          )}

          {/* Actions */}
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-border/60">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-border text-xs font-semibold text-foreground hover:bg-muted transition-colors"
            >
              Đóng
            </button>
            <button
              type="submit"
              disabled={isSubmitting || totalRecipientsCount === 0}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white text-xs font-bold transition-all shadow-xs"
            >
              <Send className="h-3.5 w-3.5" />
              <span>
                {isSubmitting
                  ? "Đang đồng bộ chia sẻ..."
                  : totalRecipientsCount > 1
                  ? `Chia Sẻ Tới ${totalRecipientsCount} Người`
                  : "Chia Sẻ Ngay"}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default ShareItemModal;
