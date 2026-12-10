"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { Deck } from "@/types";
import { useAuth, DeckWithFolder } from "@/lib/auth-context";
import { Pencil, Check, X, Layers, Lock, Settings2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { SpecialtyManagerModal } from "@/components/deck/specialty-manager-modal";

interface EditDeckModalProps {
  isOpen: boolean;
  onClose: () => void;
  deck: Deck | DeckWithFolder | null;
  onSuccess?: (updatedDeck: Deck) => void;
}

export function EditDeckModal({
  isOpen,
  onClose,
  deck,
  onSuccess,
}: EditDeckModalProps) {
  const { user, updateUserDeck, getUserSpecialties, addUserSpecialty } = useAuth();

  const [title, setTitle] = useState("");
  const [specialty, setSpecialty] = useState("Nội Tim Mạch");
  const [customSpecialty, setCustomSpecialty] = useState("");
  const [isCustomSpecialty, setIsCustomSpecialty] = useState(false);
  const [description, setDescription] = useState("");
  const [availableSpecialties, setAvailableSpecialties] = useState<string[]>([]);
  const [showSpecialtyManager, setShowSpecialtyManager] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const loadSpecialties = (activeSpec?: string) => {
    const list = getUserSpecialties(false);
    setAvailableSpecialties(list);
    if (activeSpec) {
      const match = list.find((s) => s.toLowerCase() === activeSpec.trim().toLowerCase());
      if (match) {
        setSpecialty(match);
        setIsCustomSpecialty(false);
        setCustomSpecialty("");
      } else {
        setSpecialty("KHAC");
        setIsCustomSpecialty(true);
        setCustomSpecialty(activeSpec);
      }
    }
  };

  useEffect(() => {
    if (deck && isOpen) {
      setTitle(deck.title || "");
      setDescription(deck.description || "");
      const currentSpec = deck.specialty || "Nội Tim Mạch";
      loadSpecialties(currentSpec);
      setError(null);
    }
  }, [deck, isOpen]);

  if (!isOpen || !deck) return null;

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
              Bạn đang đăng nhập bằng Tài Khoản Mẫu (demo_guest). Chế độ này không cho phép đổi tên hoặc chỉnh sửa thông tin bộ đề mẫu. Vui lòng đăng ký tài khoản cá nhân!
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

  const handleSpecialtySelectChange = (val: string) => {
    if (val === "KHAC") {
      setIsCustomSpecialty(true);
      setSpecialty("KHAC");
    } else {
      setIsCustomSpecialty(false);
      setSpecialty(val);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError("Vui lòng nhập tên bộ đề!");
      return;
    }

    const finalSpecialty = isCustomSpecialty
      ? customSpecialty.trim() || "Chuyên Khoa Khác"
      : specialty;

    if (isCustomSpecialty && customSpecialty.trim()) {
      addUserSpecialty(customSpecialty.trim());
    }

    setIsSubmitting(true);
    setError(null);

    const res = updateUserDeck(deck.id, {
      title: title.trim(),
      specialty: finalSpecialty,
      description: description.trim(),
    });

    setIsSubmitting(false);

    if (res.success && res.updatedDeck) {
      if (onSuccess) {
        onSuccess(res.updatedDeck);
      }
      onClose();
    } else {
      setError(res.error || "Có lỗi xảy ra khi cập nhật bộ đề!");
    }
  };

  const isMCQ = deck.type === "MCQ";

  return (
    <>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-background/80 backdrop-blur-sm animate-in fade-in">
        <div className="w-full max-w-lg rounded-3xl border-2 border-border bg-card p-6 sm:p-7 shadow-2xl space-y-5 animate-in zoom-in-95">
          {/* Modal Header */}
          <div className="flex items-center justify-between border-b border-border/60 pb-3">
            <div className="flex items-center gap-2.5">
              <div
                className={cn(
                  "flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl shadow-inner",
                  isMCQ
                    ? "bg-sky-100 dark:bg-sky-950 text-sky-600"
                    : "bg-purple-100 dark:bg-purple-950 text-purple-600"
                )}
              >
                <Pencil className="h-5 w-5" />
              </div>
              <div>
                <h3 className="font-extrabold text-base text-foreground flex items-center gap-1.5">
                  <span>Chỉnh Sửa Tên &amp; Chuyên Khoa</span>
                  <span
                    className={cn(
                      "text-[10px] font-black px-2 py-0.5 rounded-full uppercase",
                      isMCQ
                        ? "bg-sky-100 dark:bg-sky-950 text-sky-700 dark:text-sky-300"
                        : "bg-purple-100 dark:bg-purple-950 text-purple-700 dark:text-purple-300"
                    )}
                  >
                    {isMCQ ? "Trắc Nghiệm MCQ" : "Flashcard 3D"}
                  </span>
                </h3>
                <p className="text-xs text-muted-foreground">
                  Lưu đồng bộ vĩnh viễn trên Cây Thư Mục và Đám Mây
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-xl border border-border text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 text-rose-800 dark:text-rose-200 text-xs font-semibold animate-in fade-in">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4 text-xs">
            {/* Deck Title */}
            <div className="space-y-1.5">
              <label className="block font-bold text-foreground flex items-center justify-between">
                <span>Tên Bộ Đề *</span>
                <span className="text-[10px] text-muted-foreground">
                  {title.length}/120 ký tự
                </span>
              </label>
              <input
                type="text"
                required
                maxLength={120}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Nhập tên mới cho bộ đề..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-border bg-background text-sm font-semibold text-foreground focus:ring-2 focus:ring-sky-500/50 outline-none"
              />
            </div>

            {/* Medical Specialty with Dynamic Options + Manager */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="font-bold text-foreground">
                  Mục Chuyên Khoa / Môn Học *
                </label>
                <button
                  type="button"
                  onClick={() => setShowSpecialtyManager(true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-50 dark:bg-sky-950/60 hover:bg-sky-100 text-sky-700 dark:text-sky-300 text-[11px] font-bold border border-sky-200 dark:border-sky-800 transition-colors"
                >
                  <Settings2 className="h-3 w-3" />
                  <span>Sửa / Thêm Loại Chuyên Khoa</span>
                </button>
              </div>

              <select
                value={isCustomSpecialty ? "KHAC" : specialty}
                onChange={(e) => handleSpecialtySelectChange(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-border bg-background text-xs font-bold text-foreground outline-none focus:ring-2 focus:ring-sky-500/50"
              >
                {availableSpecialties.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
                <option value="KHAC">
                  ✨ [+ Thêm chuyên khoa mới] - Tự nhập tên chuyên khoa...
                </option>
              </select>

              {isCustomSpecialty && (
                <div className="pt-1 animate-in fade-in">
                  <input
                    type="text"
                    required
                    value={customSpecialty}
                    onChange={(e) => setCustomSpecialty(e.target.value)}
                    placeholder="Nhập tên chuyên khoa mới (sẽ tự động lưu vào danh sách chọn cho các lần sau)..."
                    className="w-full px-3.5 py-2 rounded-xl border border-indigo-300 dark:border-indigo-800 bg-background text-xs font-semibold text-foreground focus:ring-2 focus:ring-indigo-500/50 outline-none"
                  />
                </div>
              )}
            </div>

            {/* Description */}
            <div className="space-y-1.5">
              <label className="block font-bold text-foreground">
                Mô Tả Bộ Đề (Tùy chọn)
              </label>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Ghi chú về nội dung bộ đề, mục tiêu ôn tập..."
                className="w-full px-3.5 py-2 rounded-xl border border-border bg-background text-xs text-foreground focus:ring-2 focus:ring-sky-500/50 outline-none leading-relaxed"
              />
            </div>

            {/* Current Meta Summary */}
            <div className="p-3 rounded-2xl bg-muted/40 border border-border/80 flex items-center justify-between text-[11px] text-muted-foreground">
              <span className="flex items-center gap-1">
                <Layers className="h-3.5 w-3.5 text-sky-600" />
                <span>
                  Số lượng:{" "}
                  <strong className="text-foreground">
                    {deck.itemCount} {isMCQ ? "câu hỏi" : "thẻ"}
                  </strong>
                </span>
              </span>
              <span>Cập nhật gần nhất: {deck.updatedAt}</span>
            </div>

            {/* Action Buttons */}
            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-border/60">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 rounded-xl border border-border text-xs font-semibold hover:bg-muted transition-colors"
              >
                Hủy Bỏ
              </button>

              <button
                type="submit"
                disabled={isSubmitting}
                className={cn(
                  "px-5 py-2.5 rounded-xl text-white text-xs font-bold shadow-md flex items-center gap-1.5 transition-all hover:scale-105 disabled:opacity-50",
                  isMCQ
                    ? "bg-sky-600 hover:bg-sky-700 shadow-sky-600/20"
                    : "bg-purple-600 hover:bg-purple-700 shadow-purple-600/20"
                )}
              >
                <Check className="h-4 w-4" />
                <span>{isSubmitting ? "Đang Lưu..." : "Lưu Thay Đổi"}</span>
              </button>
            </div>
          </form>
        </div>
      </div>

      <SpecialtyManagerModal
        isOpen={showSpecialtyManager}
        onClose={() => setShowSpecialtyManager(false)}
        onSelectSpecialty={(chosen) => {
          loadSpecialties(chosen);
        }}
        onChanged={() => {
          loadSpecialties(isCustomSpecialty ? customSpecialty : specialty);
        }}
      />
    </>
  );
}
