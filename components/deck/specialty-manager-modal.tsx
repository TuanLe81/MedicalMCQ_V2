"use client";

import React, { useState, useEffect } from "react";
import { useAuth } from "@/lib/auth-context";
import {
  Stethoscope,
  Plus,
  Pencil,
  Trash2,
  Check,
  X,
  RotateCcw,
  Lock,
  Layers,
} from "lucide-react";
import { cn } from "@/lib/utils";

interface SpecialtyManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectSpecialty?: (specialty: string) => void;
  onChanged?: () => void;
}

export function SpecialtyManagerModal({
  isOpen,
  onClose,
  onSelectSpecialty,
  onChanged,
}: SpecialtyManagerModalProps) {
  const {
    user,
    getUserSpecialties,
    getUserDecks,
    addUserSpecialty,
    renameUserSpecialty,
    deleteUserSpecialty,
    resetDefaultSpecialties,
  } = useAuth();

  const [specialties, setSpecialties] = useState<string[]>([]);
  const [deckCountBySpec, setDeckCountBySpec] = useState<Record<string, number>>({});
  const [newSpecName, setNewSpecName] = useState("");
  const [editingSpec, setEditingSpec] = useState<string | null>(null);
  const [editingValue, setEditingValue] = useState("");
  const [feedback, setFeedback] = useState<{ success: boolean; message: string } | null>(null);

  const refreshList = () => {
    const list = getUserSpecialties(false);
    setSpecialties(list);

    const allDecks = getUserDecks();
    const counts: Record<string, number> = {};
    for (const d of allDecks) {
      const key = (d.specialty || "").trim().toLowerCase();
      if (key) counts[key] = (counts[key] || 0) + 1;
    }
    setDeckCountBySpec(counts);
  };

  useEffect(() => {
    if (isOpen) {
      refreshList();
      setNewSpecName("");
      setEditingSpec(null);
      setEditingValue("");
      setFeedback(null);
    }
  }, [isOpen, user]);

  if (!isOpen) return null;

  if (user?.isDemo) {
    return (
      <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in">
        <div className="w-full max-w-md rounded-3xl border border-amber-300 dark:border-amber-900 bg-card p-6 shadow-2xl space-y-4 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-100 dark:bg-amber-950 text-amber-600">
            <Lock className="h-6 w-6" />
          </div>
          <h3 className="text-base font-bold text-foreground">
            Tài Khoản Mẫu Ở Chế Độ Chỉ Xem
          </h3>
          <p className="text-xs text-muted-foreground">
            Vui lòng đăng nhập tài khoản cá nhân để thêm, đổi tên hoặc xóa các mục chuyên khoa.
          </p>
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-xl bg-sky-600 text-white text-xs font-bold"
          >
            Đóng
          </button>
        </div>
      </div>
    );
  }

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newSpecName.trim();
    if (!clean) return;
    const res = addUserSpecialty(clean);
    if (res.success) {
      setNewSpecName("");
      refreshList();
      setFeedback({
        success: true,
        message: `Đã thêm chuyên khoa "${clean}" vào danh sách lựa chọn!`,
      });
      if (onSelectSpecialty) onSelectSpecialty(clean);
      if (onChanged) onChanged();
    } else {
      setFeedback({ success: false, message: res.error || "Không thể thêm chuyên khoa." });
    }
  };

  const handleSaveRename = (oldName: string) => {
    const cleanNew = editingValue.trim();
    if (!cleanNew) return;
    const res = renameUserSpecialty(oldName, cleanNew, true);
    if (res.success) {
      setEditingSpec(null);
      setEditingValue("");
      refreshList();
      setFeedback({
        success: true,
        message:
          res.updatedCount && res.updatedCount > 0
            ? `Đã đổi tên "${oldName}" → "${cleanNew}" và đồng bộ ${res.updatedCount} bộ đề!`
            : `Đã đổi tên chuyên khoa thành "${cleanNew}"!`,
      });
      if (onSelectSpecialty) onSelectSpecialty(cleanNew);
      if (onChanged) onChanged();
    } else {
      setFeedback({ success: false, message: res.error || "Lỗi đổi tên chuyên khoa." });
    }
  };

  const handleDelete = (specName: string) => {
    const res = deleteUserSpecialty(specName);
    if (res.success) {
      refreshList();
      setFeedback({
        success: true,
        message: `Đã xóa "${specName}" khỏi danh sách chọn chuyên khoa.`,
      });
      if (onChanged) onChanged();
    } else {
      setFeedback({ success: false, message: res.error || "Không thể xóa chuyên khoa." });
    }
  };

  const handleResetDefaults = () => {
    resetDefaultSpecialties();
    refreshList();
    setFeedback({
      success: true,
      message: "Đã khôi phục đầy đủ các chuyên khoa Y khoa mặc định (vẫn giữ nguyên các chuyên khoa bạn tự tạo)!",
    });
    if (onChanged) onChanged();
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in">
      <div className="w-full max-w-lg rounded-3xl border-2 border-border bg-card p-5 sm:p-6 shadow-2xl space-y-4 animate-in zoom-in-95">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border/60 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-sky-100 dark:bg-sky-950 text-sky-600 dark:text-sky-400">
              <Stethoscope className="h-5 w-5" />
            </div>
            <div>
              <h3 className="font-black text-base text-foreground">
                Quản Lý &amp; Chỉnh Sửa Chuyên Khoa
              </h3>
              <p className="text-[11px] text-muted-foreground">
                Thêm mới, đổi tên đồng bộ hoặc xóa bớt các loại chọn chuyên khoa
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

        {/* Add New Specialty Form */}
        <form onSubmit={handleAdd} className="flex items-center gap-2">
          <input
            type="text"
            value={newSpecName}
            onChange={(e) => setNewSpecName(e.target.value)}
            placeholder="Thêm chuyên khoa / môn học mới (VD: Răng Hàm Mặt, Da Liễu, Lý Luận...)"
            className="flex-1 px-3.5 py-2.5 rounded-xl border border-border bg-background text-xs font-semibold text-foreground focus:ring-2 focus:ring-sky-500/50 outline-none"
          />
          <button
            type="submit"
            disabled={!newSpecName.trim()}
            className="px-4 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 shrink-0 shadow-xs transition-all"
          >
            <Plus className="h-4 w-4" />
            <span>Thêm Mục</span>
          </button>
        </form>

        {/* Feedback Banner */}
        {feedback && (
          <div
            className={cn(
              "p-2.5 rounded-xl text-xs font-semibold border animate-in fade-in",
              feedback.success
                ? "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800"
                : "bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800"
            )}
          >
            {feedback.message}
          </div>
        )}

        {/* Specialties List */}
        <div className="max-h-[48vh] overflow-y-auto space-y-2 pr-1">
          {specialties.map((spec) => {
            const isEditing = editingSpec === spec;
            const count = deckCountBySpec[spec.trim().toLowerCase()] || 0;

            return (
              <div
                key={spec}
                className="flex items-center justify-between gap-2 p-2.5 rounded-2xl border border-border bg-background/70 hover:border-sky-300 dark:hover:border-sky-800 transition-colors"
              >
                {isEditing ? (
                  <div className="flex items-center gap-2 flex-1">
                    <input
                      type="text"
                      value={editingValue}
                      onChange={(e) => setEditingValue(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          handleSaveRename(spec);
                        } else if (e.key === "Escape") {
                          setEditingSpec(null);
                        }
                      }}
                      autoFocus
                      className="flex-1 px-3 py-1.5 rounded-xl border border-sky-400 bg-card text-xs font-bold text-foreground outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => handleSaveRename(spec)}
                      className="px-2.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1"
                      title="Lưu tên mới"
                    >
                      <Check className="h-3.5 w-3.5" />
                      <span>Lưu</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingSpec(null)}
                      className="p-1.5 rounded-xl border border-border text-muted-foreground hover:bg-muted"
                      title="Hủy"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        if (onSelectSpecialty) {
                          onSelectSpecialty(spec);
                          onClose();
                        } else {
                          setEditingSpec(spec);
                          setEditingValue(spec);
                        }
                      }}
                      className="flex items-center gap-2 min-w-0 flex-1 text-left group"
                    >
                      <span className="font-bold text-xs text-foreground group-hover:text-sky-600 truncate">
                        {spec}
                      </span>
                      {count > 0 && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 text-[10px] font-bold shrink-0">
                          <Layers className="h-2.5 w-2.5" />
                          {count} bộ đề
                        </span>
                      )}
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      {onSelectSpecialty && (
                        <button
                          type="button"
                          onClick={() => {
                            onSelectSpecialty(spec);
                            onClose();
                          }}
                          className="px-2.5 py-1 rounded-lg bg-sky-50 dark:bg-sky-950 text-sky-700 dark:text-sky-300 hover:bg-sky-100 text-[11px] font-bold"
                        >
                          Chọn
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setEditingSpec(spec);
                          setEditingValue(spec);
                        }}
                        className="p-1.5 rounded-lg text-muted-foreground hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/50 transition-colors"
                        title="Đổi tên chuyên khoa này"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(spec)}
                        className="p-1.5 rounded-lg text-muted-foreground hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition-colors"
                        title="Xóa khỏi danh sách lựa chọn"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between pt-3 border-t border-border/60 gap-2 flex-wrap">
          <button
            type="button"
            onClick={handleResetDefaults}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-border hover:bg-muted text-[11px] font-semibold text-muted-foreground hover:text-foreground transition-colors"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Khôi phục chuyên khoa mặc định</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-xl bg-muted hover:bg-muted/80 text-xs font-bold text-foreground transition-colors"
          >
            Hoàn Tất
          </button>
        </div>
      </div>
    </div>
  );
}
