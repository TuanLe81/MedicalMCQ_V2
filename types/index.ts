// Type definitions for MedLearn Platform

export type BloomLevel = 
  | 'REMEMBERING'   // 1. Nhớ
  | 'UNDERSTANDING' // 2. Hiểu
  | 'APPLYING'      // 3. Vận dụng
  | 'ANALYZING'     // 4. Phân tích
  | 'EVALUATING'    // 5. Đánh giá
  | 'CREATING';     // 6. Sáng tạo

export interface BloomInfo {
  level: BloomLevel;
  vietnameseName: string;
  shortDesc: string;
  order: number;
  colorClass: string;
  bgLight: string;
  borderColor: string;
  textColor: string;
  badgeBg: string;
}

export type DeckType = 'MCQ' | 'FLASHCARD' | 'HYBRID';

export interface MCQOption {
  id: string;
  text: string;
}

export interface MCQQuestion {
  id: string;
  deckId?: string;
  sourceDeckId?: string;
  sourceDeckTitle?: string;
  clinicalVignette?: string; // Tình huống lâm sàng
  questionText: string;
  bloomLevel: BloomLevel;
  difficulty: 'EASY' | 'MEDIUM' | 'HARD';
  options: string[]; // [A, B, C, D]
  correctIndex: number;
  explanation: string; // Giải thích bệnh học / cơ chế
}

export interface FlashcardItem {
  id: string;
  deckId?: string;
  sourceDeckId?: string;
  sourceDeckTitle?: string;
  front: string; // Mặt trước (Câu hỏi/Triệu chứng)
  back: string; // Mặt sau (Cơ chế/Giải đáp)
  hint?: string; // Gợi ý
  bloomLevel: BloomLevel;
  specialty?: string;
}

export interface Deck {
  id: string;
  title: string;
  description?: string;
  type: DeckType;
  specialty: string;
  folderId?: string | null;
  questions?: MCQQuestion[];
  flashcards?: FlashcardItem[];
  itemCount: number;
  updatedAt: string;
  updatedAtMs?: number;
  createdAt?: string;
  isSystemMock?: boolean;
  isShared?: boolean;
  sharedBy?: string;
  originalDeckId?: string;
}

export interface FolderNode {
  id: string;
  name: string;
  description?: string;
  color?: string;
  icon?: string;
  parentId?: string | null;
  children?: FolderNode[];
  decks?: Deck[];
  createdAt?: string;
  updatedAtMs?: number;
  isShared?: boolean;
  sharedBy?: string;
  sharedAt?: string;
  isSystemMock?: boolean;
}

export interface FolderShareRequest {
  id: string;
  folderId: string;
  folderName: string;
  ownerId: string;
  ownerName: string;
  ownerEmail?: string;
  ownerSchool?: string;
  // Recipient identifiers - both email AND username stored for reliable matching across devices
  recipientIdentity?: string;        // primary: email (lowercase)
  recipientEmail?: string;           // email of recipient (lowercase)
  recipientUsername?: string;        // username of recipient (lowercase)
  recipientId?: string;              // user id of recipient (most reliable)
  recipientName?: string;            // display name of recipient
  targetUsernameOrEmail?: string;    // legacy field kept for backward compat
  status: 'PENDING' | 'ACCEPTED' | 'REJECTED';
  createdAt: string;
  sharedAtMs?: number;
  folderData?: FolderNode;
  deckData?: Deck;
  deckTitle?: string;
  itemType?: 'FOLDER' | 'DECK';
  totalDecksCount?: number;
  totalItemsCount?: number;
}

export interface BloomScoreMatrix {
  [level: string]: {
    bloomLevel: BloomLevel;
    vietnameseName: string;
    total: number;
    correct: number;
    percentage: number;
  };
}

export interface DeckBreakdownItem {
  deckId: string;
  deckTitle: string;
  correct: number;
  total: number;
  percentage: number;
}

export interface QuizResult {
  deckId: string;
  deckTitle: string;
  totalQuestions: number;
  correctCount: number;
  incorrectCount: number;
  scorePercentage: number;
  timeSpentSeconds: number;
  bloomMatrix: BloomScoreMatrix;
  userAnswers: { [questionIndex: number]: number };
  isCombinedSession?: boolean;
  sourceFolderId?: string;
  sourceFolderName?: string;
  deckBreakdown?: DeckBreakdownItem[];
}

export interface LeaderboardEntry {
  id: string;
  name: string;
  username?: string;
  email?: string;
  medicalSchool: string;
  yearOfStudy: number;
  role: string;
  streakCount: number;
  streakDays?: number;
  totalCorrectAnswers: number;
  correctAnswers?: number;
  totalQuestionsAnswered: number;
  overallAccuracy: number;
  rankScore: number; // Formula: (streakCount * 10) + (totalCorrectAnswers * 5)
  rank: number;
  isCurrentUser?: boolean;
}

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  username?: string;
  password?: string;
  isDemo?: boolean; // Flag to lock demo accounts from editing
  role: 'STUDENT' | 'RESIDENT_DOCTOR' | 'LECTURER';
  medicalSchool: string;
  yearOfStudy: number;
  streakCount: number;
  lastCheckInDate?: string; // YYYY-MM-DD
  totalQuestionsAnswered: number;
  totalCorrectAnswers?: number;
  overallAccuracy: number;
  bloomTaxonomyStats: {
    [key in BloomLevel]: {
      total: number;
      correct: number;
      percentage: number;
    }
  };
}
