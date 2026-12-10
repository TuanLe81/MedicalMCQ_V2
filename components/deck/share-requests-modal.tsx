"use client";

import React, { useState } from "react";
import Link from "next/link";
import { FolderNode, FolderShareRequest } from "@/types";
import { useAuth } from "@/lib/auth-context";
import {
  Inbox,
  Send,
  Check,
  X,
  RefreshCw,
  Folder,
  Layers,
  FileQuestion,
  Clock,
  ArrowRight,
  CheckCircle2,
} from "lucide-react";
import { cn } from "@/lib/utils";

interface ShareRequestsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAccepted?: () => void;
}

function computeRecursiveFolderCounts(node?: FolderNode | null): { decks: number; items: number } {
  if (!node) return { decks: 0, items: 0 };
  let decks = (node.decks || []).length;
  let items = (node.decks || []).reduce(
    (sum, d) => sum + ((d.questions?.length || 0) + (d.flashcards?.length || 0) || d.itemCount || 0),
    0
  );
  for (const child of node.children || []) {
    const sub = computeRecursiveFolderCounts(child);
    decks += sub.decks;
    items += sub.items;
  }
  return { decks, items };
}

function describeRequestCounts(req: FolderShareRequest): string {
  const isDeckReq = req.itemType === "DECK" || (!req.folderData && Boolean(req.deckData));
  if (isDeckReq) {
    const items =
      req.totalItemsCount ||
      req.deckData?.questions?.length ||
      req.deckData?.flashcards?.length ||
      req.deckData?.itemCount ||
      0;
    return `${items} câu/thẻ`;
  }
  const fallback = computeRecursiveFolderCounts(req.folderData);
  const decks = req.totalDecksCount ?? fallback.decks;
  const items = req.totalItemsCount ?? fallback.items;
  if (items > 0) {
    return `${decks} bộ đề • ${items} câu/thẻ`;
  }
  return `${decks} bộ đề`;
}

export function ShareRequestsModal({
  isOpen,
  onClose,
  onAccepted,
}: ShareRequestsModalProps) {
  const {
    shareRequests,
    sentShareRequests,
    respondShareRequest,
    refreshShareRequests,
  } = useAuth();

  const [activeTab, setActiveTab] = useState<"INBOX" | "SENT">("INBOX");
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ id: string; message: string; success: boolean } | null>(null);

  if (!isOpen) return null;

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      await refreshShareRequests();
    } finally {
      setTimeout(() => setIsRefreshing(false), 500);
    }
  };

  const handleAction = async (requestId: string, accept: boolean) => {
    setProcessingId(requestId);
    setFeedback(null);
    try {
      const res = await respondShareRequest(requestId, accept);
      if (res.success) {
        setFeedback({
          id: requestId,
          message: accept
            ? "Đã xác nhận và lưu tài liệu vào thư viện của bạn!"
            : "Đã từ chối và gỡ tài liệu chia sẻ khỏi thư viện.",
          success: true,
        });
        if (onAccepted) {
          onAccepted();
        }
      } else {
        setFeedback({
          id: requestId,
          message: res.error || "Có lỗi xảy ra, vui lòng thử lại!",
          success: false,
        });
      }
    } catch (e: any) {
      setFeedback({
        id: requestId,
        message: e?.message || "Lỗi xử lý yêu cầu!",
        success: false,
      });
    } finally {
      setProcessingId(null);
    }
  };

  const getDestinationHref = (req: FolderShareRequest) => {
    const isDeckReq = req.itemType === "DECK" || (!req.folderData && Boolean(req.deckData));
    if (isDeckReq && req.deckData?.id) {
      const baseId = String(req.deckData.id).replace(/^shared_deck_/, "");
      const sharedId = `shared_deck_${baseId}`;
      return req.deckData.type === "FLASHCARD"
        ? `/flashcards/${sharedId}`
        : `/quiz/${sharedId}`;
    }
    return "/folders";
  };

  const pendingRequests = (shareRequests || []).filter((r) => r.status === "PENDING");
  const processedRequests = (shareRequests || []).filter((r) => r.status !== "PENDING");

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-background/80 backdrop-blur-md animate-in fade-in">
      <div className="w-full max-w-xl rounded-3xl border border-border bg-card p-5 sm:p-6 shadow-2xl space-y-4 animate-in zoom-in-95">
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-border/60 pb-3">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-indigo-50 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-400 shadow-inner">
              <Inbox className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base sm:text-lg font-black text-foreground">
                  Trung Tâm Chia Sẻ Tài Liệu
                </h3>
                {pendingRequests.length > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-bold animate-pulse">
                    {pendingRequests.length} mới
                  </span>
                )}
              </div>
              <p className="text-[11px] text-muted-foreground">
                Đồng bộ tức thì hai chiều giữa các tài khoản • Cô lập an toàn dữ liệu cá nhân
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleRefresh}
              disabled={isRefreshing}
              className="p-2 rounded-xl text-muted-foreground hover:text-foreground hover:bg-muted transition-colors disabled:opacity-50"
              title="Làm mới ngay lập tức từ Cloud"
            >
              <RefreshCw className={cn("h-4 w-4", isRefreshing && "animate-spin text-sky-600")} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
              title="Đóng"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Inbox / Sent Tabs */}
        <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-muted/60 border border-border">
          <button
            type="button"
            onClick={() => setActiveTab("INBOX")}
            className={cn(
              "py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all",
              activeTab === "INBOX"
                ? "bg-card text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            <Inbox className="h-3.5 w-3.5 text-indigo-600" />
            <span>Nhận Được ({shareRequests.length})</span>
            {pendingRequests.length > 0 && (
              <span className="px-1.5 py-0.2 rounded-full bg-rose-600 text-white text-[10px] font-black">
                {pendingRequests.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("SENT")}
            className={cn(
              "py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all",
              activeTab === "SENT"
                ? "bg-card text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            <Send className="h-3.5 w-3.5 text-sky-600" />
            <span>Đã Chia Sẻ Đi ({sentShareRequests.length})</span>
          </button>
        </div>

        {/* TAB 1: INCOMING REQUESTS */}
        {activeTab === "INBOX" && (
          <div className="max-h-[55vh] overflow-y-auto space-y-3 pr-1">
            {shareRequests.length === 0 ? (
              <div className="py-12 text-center text-xs text-muted-foreground space-y-3">
                <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-muted/50 text-muted-foreground/50">
                  <Inbox className="h-7 w-7" />
                </div>
                <div className="space-y-1">
                  <p className="font-bold text-foreground text-sm">Chưa có tài liệu chia sẻ đến</p>
                  <p className="text-[11px] max-w-sm mx-auto opacity-80 leading-relaxed">
                    Khi đồng nghiệp hoặc bạn cùng lớp chia sẻ bộ đề MCQ, Flashcard hoặc thư mục môn học, tài liệu sẽ tự động hiển thị tại đây và trong thư mục <strong>📥 Tài Liệu Được Chia Sẻ</strong>.
                  </p>
                </div>
              </div>
            ) : (
              <>
                {pendingRequests.map((req) => {
                  const isDeckReq = req.itemType === "DECK" || (!req.folderData && Boolean(req.deckData));
                  const isMCQ = isDeckReq && req.deckData?.type !== "FLASHCARD";
                  const isProcessing = processingId === req.id;
                  const feedbackItem = feedback?.id === req.id ? feedback : null;
                  const destHref = getDestinationHref(req);

                  return (
                    <div
                      key={req.id}
                      className="p-4 rounded-2xl border-2 border-indigo-200 dark:border-indigo-900/60 bg-gradient-to-r from-indigo-50/40 to-sky-50/30 dark:from-indigo-950/20 dark:to-sky-950/20 space-y-3 text-xs shadow-xs"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-3">
                          <div
                            className={cn(
                              "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl font-bold shadow-xs",
                              isDeckReq
                                ? isMCQ
                                  ? "bg-sky-100 dark:bg-sky-950 text-sky-600"
                                  : "bg-purple-100 dark:bg-purple-950 text-purple-600"
                                : "bg-emerald-100 dark:bg-emerald-950 text-emerald-600"
                            )}
                          >
                            {isDeckReq ? (
                              isMCQ ? <FileQuestion className="h-5 w-5" /> : <Layers className="h-5 w-5" />
                            ) : (
                              <Folder className="h-5 w-5" />
                            )}
                          </div>
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-bold text-sm text-foreground">
                                {req.deckTitle || req.folderName}
                              </span>
                              <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300">
                                {isDeckReq ? `Bộ đề ${req.deckData?.type || "MCQ"}` : "Thư mục đầy đủ"}
                              </span>
                              <span className="text-[10px] font-medium text-muted-foreground">
                                • {describeRequestCounts(req)}
                              </span>
                            </div>
                            <p className="text-[11px] text-muted-foreground">
                              Người gửi: <strong className="text-foreground">{req.ownerName}</strong>
                              {req.ownerEmail ? ` (${req.ownerEmail})` : ""} • {req.ownerSchool || "Trường Y"}
                            </p>
                            <div className="flex items-center gap-1 text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold pt-0.5">
                              <CheckCircle2 className="h-3 w-3" />
                              <span>Đã nạp sẵn vào thư mục &ldquo;📥 Tài Liệu Được Chia Sẻ&rdquo; • {req.createdAt}</span>
                            </div>
                          </div>
                        </div>

                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase shrink-0 bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 border border-amber-300 dark:border-amber-800">
                          Mới Nhận
                        </span>
                      </div>

                      <div className="flex items-center justify-end gap-2 pt-2 border-t border-border/60 flex-wrap">
                        <button
                          type="button"
                          disabled={isProcessing}
                          onClick={() => handleAction(req.id, false)}
                          className="px-3 py-1.5 rounded-xl border border-border text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors disabled:opacity-50"
                        >
                          Từ Chối &amp; Gỡ
                        </button>
                        <Link
                          href={destHref}
                          onClick={onClose}
                          className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-xl border border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 font-bold text-xs hover:bg-sky-100 transition-colors"
                        >
                          <span>Mở Học Ngay</span>
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Link>
                        <button
                          type="button"
                          disabled={isProcessing}
                          onClick={() => handleAction(req.id, true)}
                          className="px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-all shadow-md shadow-emerald-600/20 active:scale-95 disabled:opacity-50 flex items-center gap-1.5"
                        >
                          <Check className="h-3.5 w-3.5" />
                          <span>Xác Nhận Đã Lưu</span>
                        </button>
                      </div>

                      {feedbackItem && (
                        <p
                          className={cn(
                            "text-[11px] font-semibold pt-1",
                            feedbackItem.success ? "text-emerald-600" : "text-rose-600"
                          )}
                        >
                          {feedbackItem.message}
                        </p>
                      )}
                    </div>
                  );
                })}

                {processedRequests.length > 0 && (
                  <div className="pt-2 space-y-2">
                    <div className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider px-1">
                      Lịch sử tài liệu đã nhận ({processedRequests.length})
                    </div>
                    {processedRequests.map((req) => {
                      const isAccepted = req.status === "ACCEPTED";
                      const destHref = getDestinationHref(req);
                      return (
                        <div
                          key={req.id}
                          className="p-3 rounded-2xl border border-border/80 bg-background/50 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="space-y-0.5 min-w-0">
                            <span className="font-bold text-foreground truncate block">
                              {req.deckTitle || req.folderName}
                            </span>
                            <p className="text-[10px] text-muted-foreground">
                              Từ <strong>{req.ownerName}</strong> • {describeRequestCounts(req)} • {req.createdAt}
                            </p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {isAccepted && (
                              <Link
                                href={destHref}
                                onClick={onClose}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 font-bold text-[11px] hover:bg-sky-100 transition-colors"
                              >
                                <span>Mở học ngay</span>
                                <ArrowRight className="h-3 w-3" />
                              </Link>
                            )}
                            <span
                              className={cn(
                                "px-2 py-0.5 rounded-full text-[10px] font-bold uppercase",
                                isAccepted
                                  ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
                                  : "bg-muted text-muted-foreground"
                              )}
                            >
                              {isAccepted ? "Đã lưu" : "Đã gỡ"}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* TAB 2: OUTGOING SENT SHARES */}
        {activeTab === "SENT" && (
          <div className="max-h-[55vh] overflow-y-auto space-y-2.5 pr-1">
            {sentShareRequests.length === 0 ? (
              <div className="py-12 text-center text-xs text-muted-foreground space-y-3">
                <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-muted/50 text-muted-foreground/50">
                  <Send className="h-6 w-6" />
                </div>
                <div className="space-y-1">
                  <p className="font-bold text-foreground text-sm">Bạn chưa gửi chia sẻ tài liệu nào</p>
                  <p className="text-[11px] max-w-sm mx-auto opacity-80 leading-relaxed">
                    Bấm biểu tượng <strong>Chia sẻ</strong> trên bất kỳ Thư mục hoặc Bộ đề MCQ / Flashcard nào để gửi bản sao học tập cho một hoặc nhiều người dùng khác.
                  </p>
                </div>
              </div>
            ) : (
              sentShareRequests.map((req) => {
                const isDeckReq = req.itemType === "DECK" || (!req.folderData && Boolean(req.deckData));
                const isRejected = req.status === "REJECTED";
                const isAccepted = req.status === "ACCEPTED";
                return (
                  <div
                    key={req.id}
                    className="p-3.5 rounded-2xl border border-border/80 bg-background/60 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-bold text-foreground truncate">
                          {req.deckTitle || req.folderName}
                        </span>
                        <span className="text-[10px] px-2 py-0.2 rounded-full bg-muted text-muted-foreground font-semibold">
                          {isDeckReq ? "Bộ đề" : "Thư mục"} • {describeRequestCounts(req)}
                        </span>
                      </div>
                      <p className="text-[11px] text-muted-foreground truncate">
                        Người nhận:{" "}
                        <strong className="text-foreground">
                          {req.recipientName || req.recipientEmail}
                        </strong>
                        {req.recipientName && req.recipientEmail && req.recipientName !== req.recipientEmail
                          ? ` (${req.recipientEmail})`
                          : ""}
                      </p>
                      <div className="flex items-center gap-1 text-[10px] text-muted-foreground">
                        <Clock className="h-3 w-3" />
                        <span>Đã gửi ngày: {req.createdAt}</span>
                      </div>
                    </div>

                    <span
                      className={cn(
                        "px-2.5 py-1 rounded-full text-[10px] font-bold shrink-0",
                        isRejected
                          ? "bg-muted text-muted-foreground"
                          : isAccepted
                          ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
                          : "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300"
                      )}
                    >
                      {isRejected
                        ? "Người nhận đã gỡ"
                        : isAccepted
                        ? "✓ Đã xác nhận"
                        : "✓ Đã chuyển tới thư viện"}
                    </span>
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* Footer */}
        <div className="flex items-center justify-between pt-2 border-t border-border/60 text-xs">
          <span className="text-[11px] text-muted-foreground">
            Tự động đồng bộ tức thì mỗi 8 giây
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-muted hover:bg-muted/80 font-bold text-xs text-foreground transition-colors"
          >
            Đóng
          </button>
        </div>
      </div>
    </div>
  );
}

export default ShareRequestsModal;
