"use client";

import React, { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { MOCK_MCQ_QUESTIONS } from "@/lib/mock-data";
import { BLOOM_TAXONOMY_MAP } from "@/constants/bloom";
import { BloomLevel, Deck, FolderNode, MCQQuestion, QuizResult } from "@/types";
import { useAuth } from "@/lib/auth-context";
import { AuthGuard } from "@/components/auth-guard";
import { QuestionCard } from "@/components/mcq/question-card";
import { QuizResultModal } from "@/components/mcq/quiz-result-modal";
import { FolderCombinedModal } from "@/components/folder/folder-combined-modal";
import {
  COMBINED_SESSION_DECK_ID,
  buildBalancedCombinedQuestions,
  calculateDeckBreakdown,
  findFolderNodeById,
  suggestCombinedTimerMinutes,
  validateAndFilterSingleFolderDecks,
} from "@/lib/combined-session";
import { calculateBloomMatrix, formatTime } from "@/lib/utils";
import {
  ArrowLeft,
  Plus,
  Send,
  RotateCcw,
  Sparkles,
  Clock,
  Infinity as InfinityIcon,
  Sliders,
  FolderTree,
  FileQuestion,
  Shuffle,
  Pause,
  Play,
  CheckCircle2,
  AlertCircle,
  ListOrdered,
  ChevronUp,
  Layers,
  Lock,
  Save,
  LogOut,
  Check,
  Pencil,
  Trash2,
  Minus,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { EditDeckModal } from "@/components/deck/edit-deck-modal";

export interface SavedQuizProgress {
  deckId: string;
  deckTitle: string;
  userAnswers: { [index: number]: number };
  secondsRemaining: number;
  elapsedSeconds: number;
  timerMinutes: number;
  isUnlimitedTime: boolean;
  isExamMode: boolean;
  totalQuestions: number;
  answeredCount: number;
  savedAt: string;
  timestamp: number;
  savedQuestions?: MCQQuestion[];
}

export default function QuizPage() {
  const params = useParams();
  const router = useRouter();
  const {
    user,
    recordQuizSubmission,
    getUserFolders,
    getUserDecks,
    syncCloudData,
    updateDeckQuestion,
    deleteDeckQuestion,
  } = useAuth();

  const [deckTitle, setDeckTitle] = useState("Bộ Đề Luyện Trắc Nghiệm Y Khoa");
  const [currentDeck, setCurrentDeck] = useState<Deck | null>(null);
  const [showEditDeckModal, setShowEditDeckModal] = useState(false);
  const [questions, setQuestions] = useState<MCQQuestion[]>([]);
  const [isLoadingDeck, setIsLoadingDeck] = useState(true);

  // Combined Single-Folder Exam States
  const [isCombinedSession, setIsCombinedSession] = useState(false);
  const [combinedFolder, setCombinedFolder] = useState<FolderNode | null>(null);
  const [combinedDeckCount, setCombinedDeckCount] = useState<number>(0);
  const [showCombinedReconfigModal, setShowCombinedReconfigModal] = useState(false);
  const [combinedReloadTick, setCombinedReloadTick] = useState(0);
  const combinedConfigRef = useRef<{
    folderId: string;
    deckIds: string[];
    includeSubfolders: boolean;
    limit: number | "ALL";
    shuffle: boolean;
  } | null>(null);

  // Edit / Delete Single Question Modal States
  const [editingQuestion, setEditingQuestion] = useState<MCQQuestion | null>(null);
  const [editQVignette, setEditQVignette] = useState("");
  const [editQText, setEditQText] = useState("");
  const [editQOptions, setEditQOptions] = useState<string[]>([]);
  const [editQCorrectIndex, setEditQCorrectIndex] = useState<number>(0);
  const [editQExplanation, setEditQExplanation] = useState("");
  const [editQBloom, setEditQBloom] = useState<BloomLevel>("UNDERSTANDING");
  const [editQDifficulty, setEditQDifficulty] = useState<"EASY" | "MEDIUM" | "HARD">("MEDIUM");
  const [deletingQuestion, setDeletingQuestion] = useState<MCQQuestion | null>(null);

  // Configuration States: Custom Time Settings
  const [timerMinutes, setTimerMinutes] = useState<number>(15);
  const [customInputMinutes, setCustomInputMinutes] = useState<string>("15");
  const [isUnlimitedTime, setIsUnlimitedTime] = useState<boolean>(false);
  const [isExamMode, setIsExamMode] = useState<boolean>(false); // false = instant feedback; true = test mode
  const [showTimeModal, setShowTimeModal] = useState<boolean>(false);
  const [modalTimeMode, setModalTimeMode] = useState<"TIMED" | "UNLIMITED">("TIMED");
  const [shuffleToast, setShuffleToast] = useState<string | null>(null);

  // In-Quiz States
  const [userAnswers, setUserAnswers] = useState<{ [index: number]: number }>({});
  const [hasSubmitted, setHasSubmitted] = useState<boolean>(false);
  const [quizResult, setQuizResult] = useState<QuizResult | null>(null);
  const [reviewMode, setReviewMode] = useState<boolean>(false);
  const [secondsRemaining, setSecondsRemaining] = useState<number>(15 * 60);
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);

  // Pause & Progress Persistence States
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [mobilePaletteOpen, setMobilePaletteOpen] = useState<boolean>(false);
  const [pauseSaveToast, setPauseSaveToast] = useState<boolean>(false);
  const [savedResumeProgress, setSavedResumeProgress] = useState<SavedQuizProgress | null>(null);
  const [showResumeModal, setShowResumeModal] = useState<boolean>(false);

  const getProgressStorageKey = (deckId: string, userId?: string) => {
    if (deckId === COMBINED_SESSION_DECK_ID && typeof window !== "undefined") {
      const fid = new URLSearchParams(window.location.search).get("folderId") || "folder";
      return `medlearn_quiz_paused_${userId || "guest"}_${deckId}_${fid}`;
    }
    return `medlearn_quiz_paused_${userId || "guest"}_${deckId}`;
  };

  useEffect(() => {
    const onReconfig = () => setCombinedReloadTick((t) => t + 1);
    window.addEventListener("medlearn_combined_reconfigured", onReconfig);
    return () => window.removeEventListener("medlearn_combined_reconfigured", onReconfig);
  }, []);

  // Load user-scoped deck logic (or ephemeral single-folder combined exam) with live cloud sync recovery
  useEffect(() => {
    let isMounted = true;
    const targetId = String(params?.deckId || "");
    const baseId = targetId.replace(/^shared_deck_/, "");

    if (targetId === COMBINED_SESSION_DECK_ID) {
      setIsCombinedSession(true);

      const loadCombinedExam = async () => {
        setIsLoadingDeck(true);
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
          const timeParam = sp.get("time");

          let foundFolder = findFolderNodeById(getUserFolders(), folderId);
          if (!foundFolder && user && !user.isDemo && folderId) {
            await syncCloudData();
            foundFolder = findFolderNodeById(getUserFolders(), folderId);
          }

          if (!isMounted) return;

          if (!foundFolder) {
            setCombinedFolder(null);
            setQuestions([]);
            return;
          }

          const { validDecks } = validateAndFilterSingleFolderDecks(
            foundFolder.folder,
            getUserDecks(),
            requestedDeckIds,
            "MCQ",
            includeSubfolders
          );

          const sampled = buildBalancedCombinedQuestions(validDecks, {
            limit,
            shuffleQuestions: shuffle,
            shuffleOptions: shuffle,
          });

          combinedConfigRef.current = {
            folderId: foundFolder.folder.id,
            deckIds: validDecks.map((d) => d.deck.id),
            includeSubfolders,
            limit,
            shuffle,
          };

          const title = `Tổng hợp: ${foundFolder.folder.name}`;
          setCombinedFolder(foundFolder.folder);
          setCombinedDeckCount(validDecks.length);
          setDeckTitle(title);
          setCurrentDeck({
            id: COMBINED_SESSION_DECK_ID,
            title,
            type: "MCQ",
            specialty: foundFolder.folder.name,
            itemCount: sampled.length,
            questions: sampled,
            updatedAt: new Date().toISOString().split("T")[0],
          });
          setQuestions(sampled);
          setUserAnswers({});
          setHasSubmitted(false);
          setQuizResult(null);
          setReviewMode(false);
          setElapsedSeconds(0);

          if (timeParam === "unlimited") {
            setIsUnlimitedTime(true);
          } else {
            const mins =
              timeParam && Number(timeParam) > 0
                ? Math.min(300, Math.max(1, Number(timeParam)))
                : suggestCombinedTimerMinutes(sampled.length);
            setIsUnlimitedTime(false);
            setTimerMinutes(mins);
            setCustomInputMinutes(String(mins));
            setSecondsRemaining(mins * 60);
          }
        } catch (e) {
          if (isMounted) setQuestions([]);
        } finally {
          if (isMounted) setIsLoadingDeck(false);
        }
      };

      loadCombinedExam();
      return () => {
        isMounted = false;
      };
    }

    setIsCombinedSession(false);
    setCombinedFolder(null);
    combinedConfigRef.current = null;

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

        if (!matched && user && !user.isDemo && targetId && targetId !== "deck_cardio_01") {
          setIsLoadingDeck(true);
          await syncCloudData();
          matched = findMatchingDeck();
        }

        if (!isMounted) return;

        if (matched && matched.questions && matched.questions.length > 0) {
          setCurrentDeck(matched);
          setDeckTitle(matched.title);
          setQuestions((prev) => (prev.length === 0 ? matched!.questions! : prev));
        } else if (user?.isDemo || targetId === "deck_cardio_01") {
          const demoDeck: Deck = {
            id: "deck_cardio_01",
            title: "Bộ Đề MCQ Mẫu: Suy Tim & Bệnh Mạch Vành (Demo)",
            type: "MCQ",
            specialty: "Nội Tim Mạch",
            description: "Bộ câu hỏi trắc nghiệm tim mạch mẫu",
            itemCount: MOCK_MCQ_QUESTIONS.length,
            questions: MOCK_MCQ_QUESTIONS,
            createdAt: "2026-08-01",
            updatedAt: "2026-08-01",
          };
          setCurrentDeck(demoDeck);
          setDeckTitle(demoDeck.title);
          setQuestions(MOCK_MCQ_QUESTIONS);
        } else {
          setQuestions([]);
        }
      } catch (e) {
        if (isMounted) setQuestions([]);
      } finally {
        if (isMounted) setIsLoadingDeck(false);
      }
    };

    loadDeck();

    const handleSync = () => {
      const matched = findMatchingDeck();
      if (matched && matched.questions && matched.questions.length > 0) {
        setCurrentDeck(matched);
        setDeckTitle(matched.title);
        setQuestions((prev) => (prev.length === 0 ? matched.questions! : prev));
        setIsLoadingDeck(false);
      }
    };

    window.addEventListener("medlearn_data_synced", handleSync);
    return () => {
      isMounted = false;
      window.removeEventListener("medlearn_data_synced", handleSync);
    };
  }, [params?.deckId, user, combinedReloadTick]);

  // Check if user has a previously paused quiz session for this deck
  useEffect(() => {
    if (!params?.deckId) return;
    try {
      const key = getProgressStorageKey(params.deckId as string, user?.id);
      const stored = localStorage.getItem(key);
      if (stored) {
        const parsed: SavedQuizProgress = JSON.parse(stored);
        if (parsed && Object.keys(parsed.userAnswers || {}).length > 0) {
          setSavedResumeProgress(parsed);
          setShowResumeModal(true);
        }
      }
    } catch (e) {}
  }, [params?.deckId, user?.id]);

  // Restore saved quiz progress
  const handleRestoreProgress = () => {
    if (!savedResumeProgress) return;
    if (
      Array.isArray(savedResumeProgress.savedQuestions) &&
      savedResumeProgress.savedQuestions.length > 0
    ) {
      setQuestions(savedResumeProgress.savedQuestions);
    }
    setUserAnswers(savedResumeProgress.userAnswers || {});
    setSecondsRemaining(savedResumeProgress.secondsRemaining ?? timerMinutes * 60);
    setElapsedSeconds(savedResumeProgress.elapsedSeconds ?? 0);
    setTimerMinutes(savedResumeProgress.timerMinutes ?? 15);
    setIsUnlimitedTime(savedResumeProgress.isUnlimitedTime ?? false);
    setIsExamMode(savedResumeProgress.isExamMode ?? false);
    setShowResumeModal(false);
    setIsPaused(false);
  };

  // Discard saved quiz progress and start fresh
  const handleDiscardSavedProgress = () => {
    if (!params?.deckId) return;
    try {
      const key = getProgressStorageKey(params.deckId as string, user?.id);
      localStorage.removeItem(key);
    } catch (e) {}
    setSavedResumeProgress(null);
    setShowResumeModal(false);
  };

  // Timer Tick Effect (Freezes when isPaused is true)
  useEffect(() => {
    if (hasSubmitted || isPaused || isLoadingDeck || questions.length === 0) return;

    const interval = setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);

      if (!isUnlimitedTime) {
        setSecondsRemaining((prev) => {
          if (prev <= 1) {
            clearInterval(interval);
            handleSubmitQuiz();
            return 0;
          }
          return prev - 1;
        });
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [hasSubmitted, isPaused, isUnlimitedTime, isLoadingDeck, questions.length]);

  // Handle Option Click (Strictly NOT auto-saved unless user presses Pause)
  const handleSelectOption = (questionIdx: number, optionIndex: number) => {
    if (isPaused || (hasSubmitted && !isExamMode)) return;

    setUserAnswers((prev) => ({
      ...prev,
      [questionIdx]: optionIndex,
    }));
  };

  // RANDOM SHUFFLE QUESTIONS & CHOICES ALGORITHM (Fisher-Yates)
  const handleShuffleQuiz = () => {
    if (hasSubmitted || isPaused || questions.length === 0) return;

    // 1. Shuffle option choices in each question and accurately re-map the correctIndex
    const shuffledQuestions = questions.map((q) => {
      const originalCorrectText = q.options[q.correctIndex];
      const newOptions = [...q.options];

      for (let i = newOptions.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [newOptions[i], newOptions[j]] = [newOptions[j], newOptions[i]];
      }

      const newCorrectIndex = newOptions.indexOf(originalCorrectText);
      return {
        ...q,
        options: newOptions,
        correctIndex: newCorrectIndex >= 0 ? newCorrectIndex : 0,
      };
    });

    // 2. Shuffle question order
    for (let i = shuffledQuestions.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffledQuestions[i], shuffledQuestions[j]] = [shuffledQuestions[j], shuffledQuestions[i]];
    }

    setQuestions(shuffledQuestions);
    setUserAnswers({});
    setShuffleToast("Đã xáo trộn ngẫu nhiên toàn bộ danh sách câu hỏi & đáp án! 🔀");
    setTimeout(() => setShuffleToast(null), 3000);
  };

  // Toggle Pause State & Save in-progress session strictly on Pause
  const handleTogglePause = () => {
    if (hasSubmitted) return;

    if (!isPaused) {
      // FREEZE TIMER & SAVE IN-PROGRESS STATE
      const key = getProgressStorageKey(params?.deckId as string, user?.id);
      const answered = Object.keys(userAnswers).length;
      const progressData: SavedQuizProgress = {
        deckId: (params?.deckId as string) || "deck_custom",
        deckTitle,
        userAnswers,
        secondsRemaining,
        elapsedSeconds,
        timerMinutes,
        isUnlimitedTime,
        isExamMode,
        totalQuestions: questions.length,
        answeredCount: answered,
        savedAt: new Date().toLocaleString("vi-VN"),
        timestamp: Date.now(),
        ...(isCombinedSession ? { savedQuestions: questions } : {}),
      };

      try {
        localStorage.setItem(key, JSON.stringify(progressData));
        setSavedResumeProgress(progressData);
      } catch (e) {}

      setIsPaused(true);
      setPauseSaveToast(true);
      setTimeout(() => setPauseSaveToast(false), 4000);
    } else {
      setIsPaused(false);
    }
  };

  // Smooth Scroll to Question
  const scrollToQuestion = (idx: number) => {
    const el = document.getElementById(`question-card-${idx}`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    setMobilePaletteOpen(false);
  };

  // Submit and Calculate Score + Bloom Matrix + Record to Leaderboard
  const handleSubmitQuiz = () => {
    if (hasSubmitted) return;

    // 1. Clear saved paused progress on official submit (Finishing the quiz)
    try {
      const key = getProgressStorageKey(params?.deckId as string, user?.id);
      localStorage.removeItem(key);
      setSavedResumeProgress(null);
    } catch (e) {}

    let correct = 0;
    questions.forEach((q, idx) => {
      if (userAnswers[idx] === q.correctIndex) {
        correct += 1;
      }
    });

    const total = questions.length;
    const incorrect = total - correct;
    const percentage = total > 0 ? Math.round((correct / total) * 100) : 0;
    const bloomMatrix = calculateBloomMatrix(questions, userAnswers);
    const deckBreakdown = isCombinedSession
      ? calculateDeckBreakdown(questions, userAnswers)
      : undefined;

    const result: QuizResult = {
      deckId: (params?.deckId as string) || "deck_custom",
      deckTitle,
      totalQuestions: total,
      correctCount: correct,
      incorrectCount: incorrect,
      scorePercentage: percentage,
      timeSpentSeconds: isUnlimitedTime ? elapsedSeconds : timerMinutes * 60 - secondsRemaining,
      bloomMatrix,
      userAnswers,
      isCombinedSession,
      sourceFolderId: combinedFolder?.id,
      sourceFolderName: combinedFolder?.name,
      deckBreakdown,
    };

    // Update real-time score in Leaderboard & AuthContext (Only when submitting)
    recordQuizSubmission(correct, total, bloomMatrix);

    setQuizResult(result);
    setHasSubmitted(true);
    setIsPaused(false);
  };

  const handleRetake = () => {
    // Clear any saved progress on retake
    try {
      const key = getProgressStorageKey(params?.deckId as string, user?.id);
      localStorage.removeItem(key);
      setSavedResumeProgress(null);
    } catch (e) {}

    // If combined folder exam, re-sample a fresh balanced test from the selected folder decks
    if (isCombinedSession && combinedConfigRef.current) {
      const cfg = combinedConfigRef.current;
      const found = findFolderNodeById(getUserFolders(), cfg.folderId);
      if (found) {
        const { validDecks } = validateAndFilterSingleFolderDecks(
          found.folder,
          getUserDecks(),
          cfg.deckIds,
          "MCQ",
          cfg.includeSubfolders
        );
        const resampled = buildBalancedCombinedQuestions(validDecks, {
          limit: cfg.limit,
          shuffleQuestions: cfg.shuffle,
          shuffleOptions: cfg.shuffle,
        });
        if (resampled.length > 0) {
          setQuestions(resampled);
        }
      }
    }

    setUserAnswers({});
    setHasSubmitted(false);
    setQuizResult(null);
    setReviewMode(false);
    setElapsedSeconds(0);
    setSecondsRemaining(timerMinutes * 60);
    setIsPaused(false);
  };

  const handleReview = () => {
    setReviewMode(true);
    setQuizResult(null);
  };

  const openTimeModal = () => {
    setModalTimeMode(isUnlimitedTime ? "UNLIMITED" : "TIMED");
    setCustomInputMinutes(String(timerMinutes));
    setShowTimeModal(true);
  };

  const handleSetUnlimitedTime = () => {
    setIsUnlimitedTime(true);
    setShowTimeModal(false);
  };

  const handleStepMinutes = (delta: number) => {
    const current = Number(customInputMinutes) || 15;
    const updated = Math.max(1, Math.min(300, current + delta));
    setCustomInputMinutes(String(updated));
  };

  const applyCustomTime = (mins: number) => {
    const validMins = Math.max(1, Math.min(300, mins));
    setTimerMinutes(validMins);
    setSecondsRemaining(validMins * 60);
    setCustomInputMinutes(String(validMins));
    setIsUnlimitedTime(false);
    setShowTimeModal(false);
  };

  const answeredCount = Object.keys(userAnswers).length;
  const progressPercent = questions.length > 0 ? Math.round((answeredCount / questions.length) * 100) : 0;

  return (
    <AuthGuard
      featureTitle="Phòng Thi & Luyện Trắc Nghiệm MCQ"
      featureDescription="Vui lòng đăng nhập để tham gia làm bài thi thử, bấm giờ hẹn giờ và lưu lại ma trận đánh giá năng lực Bloom."
    >
      <div className="container mx-auto max-w-7xl px-3 sm:px-6 py-6 sm:py-8 space-y-6">
        {/* EMPTY DECK STATE - REDIRECT TO FOLDER TREE */}
        {!isLoadingDeck && questions.length === 0 ? (
          <div className="p-10 sm:p-16 rounded-3xl border-2 border-dashed border-border bg-card/60 text-center space-y-6">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-3xl bg-sky-50 dark:bg-sky-950 text-sky-600 shadow-inner">
              <FileQuestion className="h-8 w-8" />
            </div>
            <div className="space-y-2 max-w-md mx-auto">
              <h2 className="text-xl sm:text-2xl font-black text-foreground">
                Bộ Đề Hiện Đang Trống
              </h2>
              <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                Tài khoản của bạn chưa có câu hỏi nào trong bộ đề này. Hãy chuyển sang <strong>Cây Thư Mục</strong> để tạo thư mục học tập mới hoặc dùng <strong>AI Tự Động Sinh Đề</strong>!
              </p>
            </div>
            <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
              <Link
                href="/folders"
                className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-2xl bg-sky-600 hover:bg-sky-700 text-white font-bold text-xs sm:text-sm shadow-md shadow-sky-600/20 transition-all hover:scale-[1.02]"
              >
                <FolderTree className="h-4 w-4" />
                <span>Chuyển Đến Cây Thư Mục</span>
              </Link>

              <Link
                href="/create"
                className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-2xl border border-border bg-card hover:bg-muted font-bold text-xs sm:text-sm text-foreground transition-all"
              >
                <Sparkles className="h-4 w-4 text-indigo-600" />
                <span>Dùng AI Tự Động Tạo Đề</span>
              </Link>
            </div>
          </div>
        ) : (
          <>
            {/* Top Navigation & Breadcrumbs */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border/60 pb-4">
              <div className="flex items-center gap-3">
                <Link
                  href="/quiz"
                  className="p-2.5 rounded-2xl border border-border bg-card hover:bg-muted text-muted-foreground hover:text-foreground transition-all"
                  title="Quay lại danh sách bộ đề MCQ"
                >
                  <ArrowLeft className="h-4 w-4" />
                </Link>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className={cn(
                        "text-[11px] font-bold px-2 py-0.5 rounded-md uppercase",
                        isCombinedSession
                          ? "bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300"
                          : "bg-sky-100 dark:bg-sky-950 text-sky-700 dark:text-sky-300"
                      )}
                    >
                      {isCombinedSession
                        ? `🎯 Bài Thi Tổng Hợp (${combinedDeckCount} bộ • ${questions.length} câu)`
                        : `Luyện Tập Cuộn (${questions.length} câu)`}
                    </span>
                    <span className="text-xs text-muted-foreground">Chuẩn Thang Đo Bloom</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <h1 className="text-lg sm:text-2xl font-black text-foreground leading-tight">
                      {deckTitle}
                    </h1>
                    {currentDeck && !isCombinedSession && (
                      <button
                        type="button"
                        onClick={() => setShowEditDeckModal(true)}
                        className="p-1 rounded-lg text-muted-foreground hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/40 transition-colors"
                        title="Đổi tên hoặc chuyên khoa bộ đề"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                {isCombinedSession ? (
                  <button
                    type="button"
                    onClick={() => setShowCombinedReconfigModal(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 font-bold text-xs transition-all shadow-2xs"
                    title="Chọn lại các bộ đề hoặc số câu trong thư mục này"
                  >
                    <Layers className="h-3.5 w-3.5" />
                    <span>Chọn Lại Bộ Gộp</span>
                  </button>
                ) : (
                  <Link
                    href={`/create?appendDeckId=${params?.deckId}&type=MCQ`}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/40 hover:bg-sky-100 dark:hover:bg-sky-900/60 text-sky-700 dark:text-sky-300 font-bold text-xs transition-all shadow-2xs"
                    title="Nạp thêm câu hỏi vào bộ đề này"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Nạp Thêm Câu</span>
                  </Link>
                )}

                {/* Mode Switcher */}
                {!hasSubmitted && !reviewMode && (
                  <div className="flex items-center gap-1.5 p-1 rounded-xl bg-muted/60 border border-border text-xs">
                    <button
                      type="button"
                      onClick={() => setIsExamMode(false)}
                      className={cn(
                        "px-3 py-1.5 rounded-lg font-bold transition-all",
                        !isExamMode
                          ? "bg-sky-600 text-white shadow-xs"
                          : "text-muted-foreground hover:text-foreground"
                      )}
                    >
                      Giải Thích Tức Thì
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsExamMode(true)}
                      className={cn(
                        "px-3 py-1.5 rounded-lg font-bold transition-all",
                        isExamMode
                          ? "bg-sky-600 text-white shadow-xs"
                          : "text-muted-foreground hover:text-foreground"
                      )}
                    >
                      Chế Độ Thi Thử
                    </button>
                  </div>
                )}

                {/* Timer Quick Adjustment Button - Visible on All Devices (Mobile, Tablet, Laptop, Desktop) */}
                {!hasSubmitted && !reviewMode && (
                  <button
                    type="button"
                    onClick={openTimeModal}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-sky-300 dark:border-sky-800 bg-sky-50/90 dark:bg-sky-950/60 hover:bg-sky-100 dark:hover:bg-sky-900/60 text-sky-700 dark:text-sky-300 font-bold text-xs transition-all shadow-xs active:scale-95 cursor-pointer"
                    title="Chỉnh sửa thời gian làm bài (Hẹn giờ hoặc Tự do)"
                  >
                    <Clock className="h-3.5 w-3.5 text-sky-600 shrink-0" />
                    <span className="font-mono font-bold">
                      {isUnlimitedTime ? formatTime(elapsedSeconds) : formatTime(secondsRemaining)}
                    </span>
                    <span className="hidden sm:inline text-[10px] text-sky-600/80 dark:text-sky-400/80 font-medium">
                      {isUnlimitedTime ? "(Tự do)" : `(${timerMinutes}p)`}
                    </span>
                    <Sliders className="h-3 w-3 text-sky-500 opacity-80 shrink-0" />
                  </button>
                )}
              </div>
            </div>

            {/* Pause Save Notification Toast */}
            {pauseSaveToast && (
              <div className="p-4 rounded-2xl bg-emerald-600 text-white text-xs font-bold shadow-lg shadow-emerald-600/25 flex items-center justify-between gap-3 animate-in fade-in slide-in-from-top-2">
                <div className="flex items-center gap-2.5">
                  <CheckCircle2 className="h-5 w-5 shrink-0" />
                  <div>
                    <div className="font-extrabold text-sm">Đã Lưu Tiến Độ Làm Bài Thành Công!</div>
                    <div className="text-[11px] text-white/90 font-medium">
                      Đã lưu {answeredCount}/{questions.length} câu hỏi. Bạn có thể an tâm thoát ra hoặc quay lại làm tiếp bất kỳ lúc nào.
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setPauseSaveToast(false)}
                  className="px-2.5 py-1 rounded-lg bg-white/20 hover:bg-white/30 text-white text-xs"
                >
                  Đóng
                </button>
              </div>
            )}

            {/* PAUSE BANNER */}
            {isPaused && (
              <div className="p-5 rounded-3xl bg-amber-500/10 border-2 border-amber-500 text-amber-950 dark:text-amber-100 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-sm animate-in fade-in zoom-in-95">
                <div className="flex items-start sm:items-center gap-3.5">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-amber-500 text-white font-bold shadow-md">
                    <Pause className="h-6 w-6" />
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h4 className="font-extrabold text-base text-amber-900 dark:text-amber-100">
                        Bài Thi Đang Tạm Dừng • Tiến Độ Đã Được Lưu
                      </h4>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-200 dark:bg-amber-900 text-amber-900 dark:text-amber-200">
                        {isExamMode ? "Chế độ thi thử" : "Giải thích tức thì"}
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      Thời gian đếm giờ đã đóng băng. Các câu hỏi đã chọn ({answeredCount}/{questions.length} câu) đã được lưu vào bộ nhớ an toàn. Bạn có thể tiếp tục làm ngay hoặc lưu &amp; thoát ra ngoài.
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2.5 self-end md:self-center shrink-0">
                  <Link
                    href="/quiz"
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-2xl border border-amber-300 dark:border-amber-800 bg-background hover:bg-muted text-foreground font-bold text-xs shadow-xs transition-all"
                  >
                    <LogOut className="h-4 w-4 text-amber-600" />
                    <span>Lưu &amp; Thoát Ra Ngoài</span>
                  </Link>

                  <button
                    type="button"
                    onClick={handleTogglePause}
                    className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-2xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs sm:text-sm shadow-md shadow-amber-600/20 transition-all hover:scale-105"
                  >
                    <Play className="h-4 w-4 fill-white" />
                    <span>Tiếp Tục Làm Bài</span>
                  </button>
                </div>
              </div>
            )}

            {/* Shuffle Toast Notification */}
            {shuffleToast && (
              <div className="p-3.5 rounded-2xl bg-sky-600 text-white text-xs font-bold shadow-lg shadow-sky-600/20 flex items-center justify-between gap-2 animate-in fade-in zoom-in-95">
                <div className="flex items-center gap-2">
                  <Shuffle className="h-4 w-4 shrink-0" />
                  <span>{shuffleToast}</span>
                </div>
                <span className="text-[10px] bg-white/20 px-2 py-0.5 rounded-full">Sẵn sàng làm bài</span>
              </div>
            )}

            {/* MAIN TWO-COLUMN LAYOUT: QUESTIONS LIST (LEFT) + STICKY PALETTE (RIGHT) */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* LEFT COLUMN: SCROLLABLE FULL QUESTIONS LIST (col-span-8) */}
              <div className="lg:col-span-8 space-y-6">
                {questions.map((q, idx) => {
                  const targetSourceDeckId = q.sourceDeckId || currentDeck?.id;
                  const canMutateQuestion =
                    !user?.isDemo &&
                    !!targetSourceDeckId &&
                    targetSourceDeckId !== "deck_cardio_01" &&
                    targetSourceDeckId !== COMBINED_SESSION_DECK_ID;
                  return (
                    <QuestionCard
                      key={q.id || idx}
                      question={q}
                      questionIndex={idx}
                      totalQuestions={questions.length}
                      selectedOption={userAnswers[idx] ?? null}
                      onSelectOption={(optIdx) => handleSelectOption(idx, optIdx)}
                      isExamMode={isExamMode}
                      hasSubmitted={hasSubmitted || reviewMode}
                      isPaused={isPaused}
                      onAskAI={(quest) => {
                        router.push(`/ai-tutor?questionId=${quest.id}`);
                      }}
                      onEditQuestion={
                        canMutateQuestion
                          ? (quest) => {
                              setEditingQuestion(quest);
                              setEditQVignette(quest.clinicalVignette || "");
                              setEditQText(quest.questionText || "");
                              setEditQOptions(
                                quest.options && quest.options.length >= 2
                                  ? [...quest.options]
                                  : ["Phương án A", "Phương án B", "Phương án C", "Phương án D"]
                              );
                              setEditQCorrectIndex(quest.correctIndex || 0);
                              setEditQExplanation(quest.explanation || "");
                              setEditQBloom(quest.bloomLevel || "UNDERSTANDING");
                              setEditQDifficulty(quest.difficulty || "MEDIUM");
                            }
                          : undefined
                      }
                      onDeleteQuestion={
                        canMutateQuestion ? (quest) => setDeletingQuestion(quest) : undefined
                      }
                    />
                  );
                })}

                {/* Bottom Finish Prompt */}
                <div className="p-6 sm:p-8 rounded-3xl border border-border bg-card/60 text-center space-y-4">
                  <h3 className="font-bold text-base text-foreground">
                    Bạn đã xem hết {questions.length} câu hỏi trong bộ đề
                  </h3>
                  <p className="text-xs text-muted-foreground max-w-md mx-auto">
                    Kiểm tra lại thanh Palette bên phải để đảm bảo không bỏ sót câu hỏi trước khi nộp bài.
                  </p>
                  {!hasSubmitted && !reviewMode && (
                    <button
                      type="button"
                      onClick={handleSubmitQuiz}
                      className="inline-flex items-center gap-2 px-6 py-3 rounded-2xl bg-gradient-to-r from-sky-600 to-indigo-600 hover:from-sky-700 hover:to-indigo-700 text-white font-bold text-sm shadow-md shadow-sky-600/20 transition-all hover:scale-105"
                    >
                      <Send className="h-4 w-4" />
                      <span>Nộp Bài Thi ({answeredCount}/{questions.length})</span>
                    </button>
                  )}
                </div>
              </div>

              {/* RIGHT COLUMN: STICKY MCQ ACTION PALETTE (col-span-4) - DESKTOP */}
              <div className="hidden lg:block lg:col-span-4 sticky top-20 space-y-4">
                <div className="p-6 rounded-3xl border border-border bg-card shadow-lg space-y-5">
                  {/* Timer & Controls Header */}
                  <div className="space-y-3 border-b border-border/60 pb-4">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                        <Clock className="h-3.5 w-3.5 text-sky-600" />
                        <span>Thời Gian Làm Bài</span>
                      </span>
                      {!hasSubmitted && !isPaused && (
                        <button
                          type="button"
                          onClick={openTimeModal}
                          className="text-[11px] font-bold text-sky-600 hover:underline flex items-center gap-1"
                        >
                          <Sliders className="h-3 w-3" />
                          <span>Hẹn giờ</span>
                        </button>
                      )}
                    </div>

                    {/* Big Digital Clock */}
                    <div
                      onClick={() => !hasSubmitted && !isPaused && openTimeModal()}
                      className={cn(
                        "flex items-center justify-between p-3.5 rounded-2xl bg-gradient-to-br from-sky-50 to-indigo-50 dark:from-sky-950/40 dark:to-indigo-950/40 border border-sky-200 dark:border-sky-900",
                        !hasSubmitted && !isPaused && "cursor-pointer hover:border-sky-400 dark:hover:border-sky-700 transition-all group"
                      )}
                      title={!hasSubmitted && !isPaused ? "Nhấp để đổi thời gian làm bài" : undefined}
                    >
                      <div className="space-y-0.5">
                        <div className="text-2xl font-mono font-black text-sky-700 dark:text-sky-300 group-hover:text-sky-600 transition-colors">
                          {isUnlimitedTime
                            ? formatTime(elapsedSeconds)
                            : formatTime(secondsRemaining)}
                        </div>
                        <span className="text-[10px] text-muted-foreground font-semibold flex items-center gap-1">
                          <span>{isUnlimitedTime ? "Thời gian tự do" : "Thời gian còn lại"}</span>
                          {!hasSubmitted && !isPaused && (
                            <span className="text-sky-600 dark:text-sky-400 opacity-0 group-hover:opacity-100 transition-opacity">
                              • Đổi giờ
                            </span>
                          )}
                        </span>
                      </div>

                      {/* Action Buttons inside Timer */}
                      {!hasSubmitted && !reviewMode && (
                        <div className="flex items-center gap-1.5">
                          {/* Pause Button */}
                          <button
                            type="button"
                            onClick={handleTogglePause}
                            className={cn(
                              "flex items-center gap-1 px-3 py-1.5 rounded-xl font-bold text-xs transition-all shadow-xs",
                              isPaused
                                ? "bg-amber-600 text-white"
                                : "bg-card border border-border hover:bg-muted text-foreground"
                            )}
                            title={isPaused ? "Tiếp tục làm bài" : "Tạm dừng bài thi"}
                          >
                            {isPaused ? <Play className="h-3.5 w-3.5 fill-white" /> : <Pause className="h-3.5 w-3.5" />}
                            <span>{isPaused ? "Tiếp Tục" : "Tạm Dừng"}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Progress Stats */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs font-bold">
                      <span className="text-foreground">Tiến độ làm bài:</span>
                      <span className="text-sky-600 dark:text-sky-400">
                        {answeredCount} / {questions.length} câu ({progressPercent}%)
                      </span>
                    </div>

                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-sky-500 to-indigo-600 transition-all duration-500"
                        style={{ width: `${progressPercent}%` }}
                      />
                    </div>
                  </div>

                  {/* Quick Question Navigation Palette */}
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-muted-foreground uppercase tracking-wider text-[11px]">
                        Bảng Câu Hỏi (Palette)
                      </span>
                      <span className="text-[10px] text-muted-foreground">Nhấp để cuộn nhanh</span>
                    </div>

                    <div className="grid grid-cols-5 gap-2 max-h-56 overflow-y-auto p-1">
                      {questions.map((q, idx) => {
                        const isAnswered = userAnswers[idx] !== undefined;
                        const isCorrect = userAnswers[idx] === q.correctIndex;

                        let style = "bg-muted/70 text-muted-foreground border-border hover:bg-muted";

                        if ((hasSubmitted || reviewMode || !isExamMode) && isAnswered) {
                          style = isCorrect
                            ? "bg-emerald-600 text-white border-emerald-700 shadow-xs font-bold"
                            : "bg-rose-600 text-white border-rose-700 shadow-xs font-bold";
                        } else if (isAnswered) {
                          style = "bg-sky-600 text-white border-sky-700 shadow-xs font-bold";
                        }

                        return (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => scrollToQuestion(idx)}
                            className={cn(
                              "flex flex-col items-center justify-center py-2.5 rounded-xl border text-xs font-bold transition-all hover:scale-105",
                              style
                            )}
                            title={`Cuộn đến Câu ${idx + 1}`}
                          >
                            <span>{idx + 1}</span>
                            <span className="text-[9px] opacity-80">
                              {isAnswered ? "✓" : "•"}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    {/* Palette Legend */}
                    <div className="flex items-center justify-between text-[11px] text-muted-foreground pt-1 px-1">
                      <div className="flex items-center gap-1.5">
                        <div className="h-2.5 w-2.5 rounded-full bg-sky-600" />
                        <span>Đã làm</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <div className="h-2.5 w-2.5 rounded-full bg-muted border border-border" />
                        <span>Chưa làm</span>
                      </div>
                    </div>
                  </div>

                  {/* Primary Actions: Shuffle & Submit */}
                  <div className="space-y-2 pt-2 border-t border-border/60">
                    {!hasSubmitted && !reviewMode ? (
                      <>
                        <button
                          type="button"
                          disabled={isPaused}
                          onClick={handleShuffleQuiz}
                          className="w-full py-2.5 rounded-2xl border border-sky-200 dark:border-sky-800 bg-sky-50/50 dark:bg-sky-950/30 hover:bg-sky-100 text-sky-700 dark:text-sky-300 font-bold text-xs flex items-center justify-center gap-2 transition-all disabled:opacity-50"
                        >
                          <Shuffle className="h-4 w-4" />
                          <span>Xáo Trộn Câu Hỏi &amp; Đáp Án</span>
                        </button>

                        <button
                          type="button"
                          onClick={handleSubmitQuiz}
                          className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-sky-600 to-indigo-600 hover:from-sky-700 hover:to-indigo-700 text-white font-bold text-sm shadow-md shadow-sky-600/20 flex items-center justify-center gap-2 transition-all hover:scale-[1.01]"
                        >
                          <Send className="h-4 w-4" />
                          <span>Nộp Bài ({answeredCount}/{questions.length})</span>
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={handleRetake}
                        className="w-full py-3.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm shadow-md flex items-center justify-center gap-2 transition-all hover:scale-[1.01]"
                      >
                        <RotateCcw className="h-4 w-4" />
                        <span>Làm Lại Bộ Đề Này</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* FLOATING ACTION BAR FOR MOBILE / TABLET (Tối ưu thiết bị di động) */}
            <div className="lg:hidden fixed bottom-0 left-0 right-0 z-40 p-3 bg-background/95 backdrop-blur-md border-t border-border shadow-2xl">
              <div className="container mx-auto flex items-center justify-between gap-2">
                {/* Timer Display / Tap to Adjust Button */}
                <button
                  type="button"
                  onClick={openTimeModal}
                  className="flex items-center gap-1.5 font-mono font-bold text-xs sm:text-sm text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/60 px-2.5 sm:px-3 py-2 rounded-xl border border-sky-200 dark:border-sky-800 active:scale-95 transition-all shadow-xs"
                  title="Nhấn để điều chỉnh thời gian làm bài"
                >
                  <Clock className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                  <span>
                    {isUnlimitedTime ? formatTime(elapsedSeconds) : formatTime(secondsRemaining)}
                  </span>
                  <Sliders className="h-3 w-3 text-sky-500/70 shrink-0 ml-0.5" />
                </button>

                {/* Quick Toggle Palette Drawer */}
                <button
                  type="button"
                  onClick={() => setMobilePaletteOpen(!mobilePaletteOpen)}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-border bg-card font-bold text-xs text-foreground"
                >
                  <ListOrdered className="h-4 w-4 text-sky-600" />
                  <span>Palette ({answeredCount}/{questions.length})</span>
                  <ChevronUp className={cn("h-3.5 w-3.5 transition-transform", mobilePaletteOpen && "rotate-180")} />
                </button>

                {/* Pause Button */}
                {!hasSubmitted && !reviewMode && (
                  <button
                    type="button"
                    onClick={handleTogglePause}
                    className={cn(
                      "p-2 rounded-xl border font-bold text-xs transition-all",
                      isPaused ? "bg-amber-600 text-white" : "bg-card border-border text-foreground"
                    )}
                  >
                    {isPaused ? <Play className="h-4 w-4 fill-white" /> : <Pause className="h-4 w-4" />}
                  </button>
                )}

                {/* Submit button */}
                {!hasSubmitted && !reviewMode ? (
                  <button
                    type="button"
                    onClick={handleSubmitQuiz}
                    className="flex-1 py-2 px-3 rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-sm"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>Nộp Bài</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleRetake}
                    className="flex-1 py-2 px-3 rounded-xl bg-indigo-600 text-white font-bold text-xs flex items-center justify-center gap-1.5"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Làm Lại</span>
                  </button>
                )}
              </div>

              {/* Expandable Mobile Palette Drawer */}
              {mobilePaletteOpen && (
                <div className="pt-3 mt-3 border-t border-border/80 space-y-3 animate-in slide-in-from-bottom-2">
                  {/* Quick Timer Row on mobile drawer */}
                  <div className="flex items-center justify-between p-2.5 rounded-xl bg-muted/50 border border-border text-xs">
                    <div className="flex items-center gap-2">
                      <Clock className="h-4 w-4 text-sky-600 shrink-0" />
                      <div className="flex flex-col">
                        <span className="font-bold text-foreground">
                          {isUnlimitedTime ? "Thời gian: Tự do" : `Thời gian: ${timerMinutes} phút`}
                        </span>
                        <span className="text-[10px] text-muted-foreground">
                          {isUnlimitedTime ? "Đếm xuôi" : `Còn lại: ${formatTime(secondsRemaining)}`}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={openTimeModal}
                      className="px-2.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white font-bold text-xs flex items-center gap-1.5 transition-colors shadow-xs"
                    >
                      <Sliders className="h-3.5 w-3.5" />
                      <span>Đổi Giờ</span>
                    </button>
                  </div>

                  <div className="flex items-center justify-between text-xs font-bold">
                    <span>Chọn câu để cuộn nhanh:</span>
                    <button
                      type="button"
                      disabled={isPaused}
                      onClick={handleShuffleQuiz}
                      className="text-sky-600 dark:text-sky-400 font-bold flex items-center gap-1"
                    >
                      <Shuffle className="h-3 w-3" />
                      <span>Xáo câu</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-6 gap-1.5 max-h-40 overflow-y-auto">
                    {questions.map((q, idx) => {
                      const isAnswered = userAnswers[idx] !== undefined;
                      const isCorrect = userAnswers[idx] === q.correctIndex;

                      let style = "bg-muted text-muted-foreground";

                      if ((hasSubmitted || reviewMode || !isExamMode) && isAnswered) {
                        style = isCorrect ? "bg-emerald-600 text-white" : "bg-rose-600 text-white";
                      } else if (isAnswered) {
                        style = "bg-sky-600 text-white font-bold";
                      }

                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => scrollToQuestion(idx)}
                          className={cn(
                            "py-2 rounded-lg border border-border/80 text-xs font-bold flex items-center justify-center",
                            style
                          )}
                        >
                          {idx + 1}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Custom Time Modal */}
            {showTimeModal && (
              <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-background/80 backdrop-blur-sm animate-in fade-in">
                <div className="w-full max-w-md rounded-3xl border border-border bg-card p-6 shadow-2xl space-y-4 animate-in zoom-in-95">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5 text-foreground font-bold text-base">
                      <div className="p-2 rounded-xl bg-sky-100 dark:bg-sky-950 text-sky-600">
                        <Clock className="h-5 w-5" />
                      </div>
                      <div>
                        <h3 className="font-bold text-sm sm:text-base text-foreground leading-tight">
                          Cài Đặt Thời Gian Làm Bài
                        </h3>
                        <p className="text-[11px] text-muted-foreground">
                          Hỗ trợ trên mọi thiết bị: Điện thoại, Tablet, Laptop
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowTimeModal(false)}
                      className="p-1.5 rounded-xl text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  {/* Mode Tabs */}
                  <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-muted/60 border border-border/80 text-xs font-bold">
                    <button
                      type="button"
                      onClick={() => setModalTimeMode("TIMED")}
                      className={cn(
                        "py-2 rounded-xl transition-all flex items-center justify-center gap-1.5",
                        modalTimeMode === "TIMED"
                          ? "bg-card text-sky-600 dark:text-sky-400 shadow-xs"
                          : "text-muted-foreground hover:text-foreground"
                      )}
                    >
                      <Clock className="h-3.5 w-3.5" />
                      <span>Có Hẹn Giờ</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setModalTimeMode("UNLIMITED")}
                      className={cn(
                        "py-2 rounded-xl transition-all flex items-center justify-center gap-1.5",
                        modalTimeMode === "UNLIMITED"
                          ? "bg-card text-emerald-600 dark:text-emerald-400 shadow-xs"
                          : "text-muted-foreground hover:text-foreground"
                      )}
                    >
                      <InfinityIcon className="h-3.5 w-3.5" />
                      <span>Không Giới Hạn</span>
                    </button>
                  </div>

                  {modalTimeMode === "TIMED" ? (
                    <div className="space-y-4">
                      {/* Stepper & Direct Input */}
                      <div>
                        <label className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider block mb-1.5">
                          Thời gian làm bài (Phút)
                        </label>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleStepMinutes(-5)}
                            className="h-11 w-11 shrink-0 rounded-2xl border border-border bg-muted/50 hover:bg-muted flex items-center justify-center text-foreground font-bold active:scale-95 transition-all"
                            title="Giảm 5 phút"
                          >
                            <Minus className="h-4 w-4" />
                          </button>
                          <div className="relative flex-1">
                            <input
                              type="number"
                              min={1}
                              max={300}
                              value={customInputMinutes}
                              onChange={(e) => setCustomInputMinutes(e.target.value)}
                              placeholder="Số phút"
                              className="w-full h-11 px-4 text-center rounded-2xl border border-border bg-background text-base font-black text-foreground focus:ring-2 focus:ring-sky-500/50 outline-none"
                            />
                            <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-semibold text-muted-foreground pointer-events-none">
                              phút
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleStepMinutes(5)}
                            className="h-11 w-11 shrink-0 rounded-2xl border border-border bg-muted/50 hover:bg-muted flex items-center justify-center text-foreground font-bold active:scale-95 transition-all"
                            title="Tăng 5 phút"
                          >
                            <Plus className="h-4 w-4" />
                          </button>
                        </div>
                      </div>

                      {/* Quick Presets */}
                      <div>
                        <div className="flex items-center justify-between text-[11px] text-muted-foreground font-semibold mb-1.5">
                          <span>Mốc thời gian phổ biến:</span>
                          {questions.length > 0 && Number(customInputMinutes) > 0 && (
                            <span className="text-sky-600 dark:text-sky-400 font-bold">
                              ~{Math.round(((Number(customInputMinutes) || 1) * 60) / questions.length)}s / câu
                            </span>
                          )}
                        </div>
                        <div className="grid grid-cols-4 sm:grid-cols-5 gap-1.5">
                          {[5, 10, 15, 20, 30, 45, 60, 90, 120].map((m) => {
                            const isSelected = Number(customInputMinutes) === m;
                            return (
                              <button
                                key={m}
                                type="button"
                                onClick={() => setCustomInputMinutes(String(m))}
                                className={cn(
                                  "py-2 rounded-xl text-xs font-bold border transition-all active:scale-95",
                                  isSelected
                                    ? "border-sky-500 bg-sky-500 text-white shadow-xs"
                                    : "border-border/80 bg-muted/30 hover:bg-muted text-foreground"
                                )}
                              >
                                {m}p
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Actions */}
                      <div className="flex items-center justify-end gap-2 pt-2 border-t border-border/60">
                        <button
                          type="button"
                          onClick={() => setShowTimeModal(false)}
                          className="px-4 py-2.5 rounded-xl border border-border text-xs font-semibold hover:bg-muted text-foreground transition-colors"
                        >
                          Hủy
                        </button>
                        <button
                          type="button"
                          onClick={() => applyCustomTime(Number(customInputMinutes) || 15)}
                          className="px-5 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold shadow-md shadow-sky-600/20 transition-all active:scale-95 flex items-center gap-1.5"
                        >
                          <Check className="h-3.5 w-3.5" />
                          <span>Áp Dụng {Number(customInputMinutes) || 15} Phút</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      <div className="p-4 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 space-y-2 text-xs">
                        <div className="flex items-center gap-2 font-bold text-emerald-800 dark:text-emerald-300">
                          <InfinityIcon className="h-4 w-4" />
                          <span>Chế độ không giới hạn thời gian</span>
                        </div>
                        <p className="text-emerald-700/90 dark:text-emerald-400 text-xs leading-relaxed">
                          Đồng hồ sẽ đếm xuôi từ 00:00 giúp bạn đo lường tổng thời gian làm bài mà không bị áp lực hết giờ tự động nộp bài.
                        </p>
                      </div>

                      <div className="flex items-center justify-end gap-2 pt-2 border-t border-border/60">
                        <button
                          type="button"
                          onClick={() => setShowTimeModal(false)}
                          className="px-4 py-2.5 rounded-xl border border-border text-xs font-semibold hover:bg-muted text-foreground transition-colors"
                        >
                          Hủy
                        </button>
                        <button
                          type="button"
                          onClick={handleSetUnlimitedTime}
                          className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-md shadow-emerald-600/20 transition-all active:scale-95 flex items-center gap-1.5"
                        >
                          <Check className="h-3.5 w-3.5" />
                          <span>Bật Thời Gian Tự Do</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* MODAL KHÔI PHỤC TIẾN ĐỘ BÀI THI ĐÃ TẠM DỪNG */}
            {showResumeModal && savedResumeProgress && (
              <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-background/80 backdrop-blur-md animate-in fade-in">
                <div className="w-full max-w-md rounded-3xl border-2 border-sky-500 bg-card p-6 sm:p-7 shadow-2xl space-y-5 animate-in zoom-in-95">
                  <div className="flex items-center gap-3">
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-sky-100 dark:bg-sky-950 text-sky-600 shadow-inner">
                      <Clock className="h-6 w-6" />
                    </div>
                    <div>
                      <div className="text-[10px] font-bold uppercase tracking-wider text-sky-600 dark:text-sky-400">
                        Phát hiện tiến độ bài thi
                      </div>
                      <h3 className="text-base font-black text-foreground">
                        Tiếp Tục Bài Thi Đang Làm Dở?
                      </h3>
                    </div>
                  </div>

                  <div className="p-4 rounded-2xl bg-muted/40 border border-border space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground font-semibold">Tên bộ đề:</span>
                      <span className="font-bold text-foreground truncate max-w-[220px]">{savedResumeProgress.deckTitle}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground font-semibold">Tiến độ đã làm:</span>
                      <span className="font-bold text-sky-600">
                        {savedResumeProgress.answeredCount} / {savedResumeProgress.totalQuestions} câu ({savedResumeProgress.totalQuestions > 0 ? Math.round((savedResumeProgress.answeredCount / savedResumeProgress.totalQuestions) * 100) : 0}%)
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground font-semibold">Thời gian còn lại:</span>
                      <span className="font-mono font-bold text-foreground">
                        {savedResumeProgress.isUnlimitedTime ? "Thời gian tự do" : formatTime(savedResumeProgress.secondsRemaining)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground font-semibold">Chế độ thi:</span>
                      <span className="font-bold text-indigo-600 dark:text-indigo-400">
                        {savedResumeProgress.isExamMode ? "Chế độ thi thử" : "Giải thích tức thì"}
                      </span>
                    </div>
                    <div className="flex items-center justify-between border-t border-border/60 pt-1.5 text-[11px] text-muted-foreground">
                      <span>Tạm dừng lúc:</span>
                      <span>{savedResumeProgress.savedAt}</span>
                    </div>
                  </div>

                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Hệ thống nhận thấy bạn đã từng bấm tạm dừng bài thi này trước đó. Bạn muốn tiếp tục hoàn thành bài làm hay làm lại từ đầu?
                  </p>

                  <div className="flex flex-col gap-2 pt-1">
                    <button
                      type="button"
                      onClick={handleRestoreProgress}
                      className="w-full py-3 rounded-2xl bg-gradient-to-r from-sky-600 to-indigo-600 hover:from-sky-700 hover:to-indigo-700 text-white font-bold text-xs sm:text-sm shadow-md shadow-sky-600/20 flex items-center justify-center gap-2 transition-all hover:scale-[1.01]"
                    >
                      <Play className="h-4 w-4 fill-white" />
                      <span>Tiếp Tục Bài Làm ({savedResumeProgress.answeredCount}/{savedResumeProgress.totalQuestions} câu)</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleDiscardSavedProgress}
                      className="w-full py-2.5 rounded-2xl border border-border bg-background hover:bg-muted text-muted-foreground hover:text-foreground font-bold text-xs flex items-center justify-center gap-1.5 transition-all"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>Bắt Đầu Lượt Thi Mới (Xóa tiến độ cũ)</span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Edit Single MCQ Question Modal */}
            {editingQuestion && currentDeck && (
              <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in">
                <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-3xl border border-border bg-card p-6 shadow-2xl space-y-4 animate-in zoom-in-95">
                  <div className="flex items-center justify-between border-b border-border/60 pb-3">
                    <div className="flex items-center gap-2">
                      <Pencil className="h-4 w-4 text-amber-600" />
                      <h3 className="font-bold text-base text-foreground">
                        Chỉnh Sửa Câu Hỏi Trắc Nghiệm
                      </h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => setEditingQuestion(null)}
                      className="text-muted-foreground hover:text-foreground text-sm"
                    >
                      ✕
                    </button>
                  </div>

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!editQText.trim()) return;
                      const targetDeckId = editingQuestion.sourceDeckId || currentDeck.id;
                      const res = updateDeckQuestion(targetDeckId, editingQuestion.id, {
                        ...editingQuestion,
                        clinicalVignette: editQVignette.trim() || undefined,
                        questionText: editQText.trim(),
                        options: editQOptions.map((o) => o.trim() || "Phương án"),
                        correctIndex: editQCorrectIndex,
                        explanation: editQExplanation.trim(),
                        bloomLevel: editQBloom,
                        difficulty: editQDifficulty,
                      });
                      if (res.success) {
                        setQuestions((prev) =>
                          prev.map((q) =>
                            q.id === editingQuestion.id
                              ? {
                                  ...q,
                                  clinicalVignette: editQVignette.trim() || undefined,
                                  questionText: editQText.trim(),
                                  options: editQOptions.map((o) => o.trim() || "Phương án"),
                                  correctIndex: editQCorrectIndex,
                                  explanation: editQExplanation.trim(),
                                  bloomLevel: editQBloom,
                                  difficulty: editQDifficulty,
                                }
                              : q
                          )
                        );
                        if (!isCombinedSession && res.updatedDeck) setCurrentDeck(res.updatedDeck);
                        setEditingQuestion(null);
                      }
                    }}
                    className="space-y-4"
                  >
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-muted-foreground">
                        Tình huống lâm sàng (Tùy chọn)
                      </label>
                      <textarea
                        rows={2}
                        value={editQVignette}
                        onChange={(e) => setEditQVignette(e.target.value)}
                        placeholder="Mô tả ca lâm sàng nếu có..."
                        className="w-full p-3 rounded-xl border border-border bg-background text-xs outline-none focus:ring-2 focus:ring-sky-500/50"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-bold text-foreground">
                        Nội dung câu hỏi *
                      </label>
                      <textarea
                        rows={2}
                        required
                        value={editQText}
                        onChange={(e) => setEditQText(e.target.value)}
                        className="w-full p-3 rounded-xl border border-border bg-background text-xs sm:text-sm font-bold outline-none focus:ring-2 focus:ring-sky-500/50"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label className="text-xs font-bold text-muted-foreground">Bậc Bloom</label>
                        <select
                          value={editQBloom}
                          onChange={(e) => setEditQBloom(e.target.value as BloomLevel)}
                          className="w-full p-2.5 rounded-xl border border-border bg-background text-xs font-bold outline-none"
                        >
                          {(Object.keys(BLOOM_TAXONOMY_MAP) as BloomLevel[]).map((k) => (
                            <option key={k} value={k}>
                              {BLOOM_TAXONOMY_MAP[k]?.vietnameseName}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-bold text-muted-foreground">Độ khó</label>
                        <select
                          value={editQDifficulty}
                          onChange={(e) => setEditQDifficulty(e.target.value as "EASY" | "MEDIUM" | "HARD")}
                          className="w-full p-2.5 rounded-xl border border-border bg-background text-xs font-bold outline-none"
                        >
                          <option value="EASY">Cơ Bản</option>
                          <option value="MEDIUM">Trung Bình</option>
                          <option value="HARD">Khó (Chuyên Sâu)</option>
                        </select>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <label className="text-xs font-bold text-foreground">
                        Các phương án trả lời (Tích chọn đáp án đúng)
                      </label>
                      {editQOptions.map((opt, idx) => (
                        <div key={idx} className="flex items-center gap-2">
                          <input
                            type="radio"
                            name="edit_q_correct"
                            checked={editQCorrectIndex === idx}
                            onChange={() => setEditQCorrectIndex(idx)}
                            className="h-4 w-4 text-emerald-600"
                          />
                          <span className="text-xs font-bold text-muted-foreground w-5">
                            {String.fromCharCode(65 + idx)}.
                          </span>
                          <input
                            type="text"
                            required
                            value={opt}
                            onChange={(e) => {
                              const next = [...editQOptions];
                              next[idx] = e.target.value;
                              setEditQOptions(next);
                            }}
                            className="flex-1 p-2.5 rounded-xl border border-border bg-background text-xs font-medium outline-none focus:ring-2 focus:ring-sky-500/50"
                          />
                        </div>
                      ))}
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-bold text-muted-foreground">
                        Giải thích cơ chế &amp; đáp án
                      </label>
                      <textarea
                        rows={3}
                        value={editQExplanation}
                        onChange={(e) => setEditQExplanation(e.target.value)}
                        className="w-full p-3 rounded-xl border border-border bg-background text-xs outline-none focus:ring-2 focus:ring-sky-500/50"
                      />
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-3 border-t border-border/60">
                      <button
                        type="button"
                        onClick={() => setEditingQuestion(null)}
                        className="px-4 py-2 rounded-xl border border-border text-xs font-semibold hover:bg-muted"
                      >
                        Hủy
                      </button>
                      <button
                        type="submit"
                        className="px-5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold shadow-md shadow-sky-600/20"
                      >
                        Lưu Câu Hỏi
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            )}

            {/* Delete Single MCQ Question Modal */}
            {deletingQuestion && currentDeck && (
              <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in">
                <div className="w-full max-w-md rounded-3xl border border-border bg-card p-6 shadow-2xl space-y-4 animate-in zoom-in-95">
                  <div className="flex items-center gap-3 text-rose-600">
                    <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-rose-100 dark:bg-rose-950">
                      <Trash2 className="h-5 w-5" />
                    </div>
                    <div>
                      <h3 className="text-base font-black text-foreground">Xóa Câu Hỏi Này?</h3>
                      <p className="text-xs text-muted-foreground">Lưu thay đổi vĩnh viễn vào bộ đề</p>
                    </div>
                  </div>
                  <div className="p-3.5 rounded-2xl bg-muted/40 border border-border text-xs font-medium text-foreground line-clamp-3">
                    {deletingQuestion.questionText}
                  </div>
                  <div className="flex items-center justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setDeletingQuestion(null)}
                      className="px-4 py-2 rounded-xl border border-border text-xs font-semibold hover:bg-muted"
                    >
                      Hủy
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const deletedIdx = questions.findIndex((q) => q.id === deletingQuestion.id);
                        const targetDeckId = deletingQuestion.sourceDeckId || currentDeck.id;
                        const res = deleteDeckQuestion(targetDeckId, deletingQuestion.id);
                        if (res.success) {
                          setQuestions((prev) => prev.filter((q) => q.id !== deletingQuestion.id));
                          if (deletedIdx >= 0) {
                            setUserAnswers((prev) => {
                              const next: { [index: number]: number } = {};
                              Object.entries(prev).forEach(([k, v]) => {
                                const idxNum = Number(k);
                                if (idxNum < deletedIdx) next[idxNum] = v;
                                else if (idxNum > deletedIdx) next[idxNum - 1] = v;
                              });
                              return next;
                            });
                          }
                          if (!isCombinedSession && res.updatedDeck) setCurrentDeck(res.updatedDeck);
                        }
                        setDeletingQuestion(null);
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

            {/* Reconfigure Single-Folder Combined Exam Modal */}
            <FolderCombinedModal
              isOpen={showCombinedReconfigModal}
              onClose={() => setShowCombinedReconfigModal(false)}
              lockedFolder={combinedFolder}
              defaultMode="MCQ"
            />

            {/* Quiz Result Modal */}
            {quizResult && (
              <QuizResultModal
                result={quizResult}
                onRetake={handleRetake}
                onReview={handleReview}
              />
            )}
          </>
        )}
      </div>
    </AuthGuard>
  );
}
