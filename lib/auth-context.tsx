"use client";

import React, { createContext, useContext, useState, useEffect } from "react";
import {
  UserProfile,
  BloomLevel,
  FolderShareRequest,
  FolderNode,
  LeaderboardEntry,
  BloomScoreMatrix,
  Deck,
  MCQQuestion,
  FlashcardItem,
} from "@/types";
import { MOCK_FOLDERS, MOCK_MCQ_QUESTIONS, MOCK_FLASHCARDS } from "@/lib/mock-data";
import { MEDICAL_SPECIALTIES } from "@/constants/bloom";

export interface DeckWithFolder extends Deck {
  folderName?: string;
  folderId?: string;
  folderColor?: string;
  originalDeckId?: string;
  isShared?: boolean;
  sharedBy?: string;
}

interface AuthContextType {
  user: UserProfile | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (identity: string, password: string) => Promise<{ success: boolean; error?: string }>;
  register: (data: {
    name: string;
    username: string;
    email: string;
    password: string;
    medicalSchool: string;
    yearOfStudy: number;
  }) => Promise<{ success: boolean; error?: string }>;
  logout: () => void;
  updateUserProfile: (updates: {
    name?: string;
    medicalSchool?: string;
    yearOfStudy?: number;
  }) => Promise<{ success: boolean; error?: string }>;
  // Daily Attendance & Streak System
  checkInDaily: () => {
    success: boolean;
    newStreak?: number;
    message?: string;
    alreadyCheckedIn?: boolean;
  };
  // Quiz Score Recording & Real-time Bloom update
  recordQuizSubmission: (
    correctCount: number,
    totalCount: number,
    bloomMatrix: BloomScoreMatrix
  ) => void;
  // Leaderboard
  getLeaderboard: () => LeaderboardEntry[];
  // Forgot / Reset Password
  verifyAccountExists: (
    identity: string
  ) => Promise<{ success: boolean; user?: UserProfile; error?: string }>;
  resetPassword: (
    identity: string,
    newPass: string
  ) => Promise<{ success: boolean; error?: string }>;
  // Folder & Deck Sharing System
  shareRequests: FolderShareRequest[];
  sentShareRequests: FolderShareRequest[];
  sendShareRequest: (
    item: FolderNode | Deck,
    target: string,
    itemType?: "FOLDER" | "DECK"
  ) => Promise<{ success: boolean; error?: string }>;
  sendMultiShareRequests: (
    item: FolderNode | Deck,
    targets: string[],
    itemType?: "FOLDER" | "DECK"
  ) => Promise<{
    success: boolean;
    deliveredCount: number;
    deliveredNames: string[];
    failedTargets: string[];
    error?: string;
  }>;
  respondShareRequest: (
    requestId: string,
    accept: boolean,
    targetFolderId?: string
  ) => Promise<{ success: boolean; error?: string }>;
  // Folder & Deck CRUD (with Tombstone & Timestamp Sync)
  getUserFolders: () => FolderNode[];
  saveUserFolders: (folders: FolderNode[]) => { success: boolean; error?: string };
  updateUserFolder: (
    folderId: string,
    updates: { name?: string; description?: string; color?: string }
  ) => { success: boolean; error?: string };
  deleteUserFolder: (
    folderId: string,
    deleteDecksInside?: boolean
  ) => { success: boolean; error?: string };
  getUserDecks: (typeFilter?: "MCQ" | "FLASHCARD") => DeckWithFolder[];
  saveUserDeck: (
    deck: Deck,
    targetFolderId: string,
    newFolderName?: string,
    parentFolderId?: string
  ) => { success: boolean; error?: string };
  deleteUserDeck: (deckId: string) => { success: boolean; error?: string };
  appendItemsToExistingDeck: (
    deckId: string,
    newQuestions?: MCQQuestion[],
    newFlashcards?: FlashcardItem[]
  ) => { success: boolean; error?: string; updatedDeck?: Deck; folderName?: string };
  updateUserDeck: (
    deckId: string,
    updates: { title?: string; specialty?: string; description?: string }
  ) => { success: boolean; error?: string; updatedDeck?: Deck };
  // Individual MCQ Question & Flashcard CRUD inside a Deck
  updateDeckQuestion: (
    deckId: string,
    questionId: string,
    updatedQuestion: MCQQuestion
  ) => { success: boolean; error?: string; updatedDeck?: Deck };
  deleteDeckQuestion: (
    deckId: string,
    questionId: string
  ) => { success: boolean; error?: string; updatedDeck?: Deck };
  updateDeckFlashcard: (
    deckId: string,
    cardId: string,
    updatedCard: FlashcardItem
  ) => { success: boolean; error?: string; updatedDeck?: Deck };
  deleteDeckFlashcard: (
    deckId: string,
    cardId: string
  ) => { success: boolean; error?: string; updatedDeck?: Deck };
  // Dynamic Medical Specialty Options Management
  getUserSpecialties: (includeAllOption?: boolean) => string[];
  addUserSpecialty: (name: string) => { success: boolean; error?: string; specialties?: string[] };
  renameUserSpecialty: (
    oldName: string,
    newName: string,
    updateDecks?: boolean
  ) => { success: boolean; error?: string; updatedCount?: number };
  deleteUserSpecialty: (
    name: string,
    fallbackSpecialty?: string
  ) => { success: boolean; error?: string };
  resetDefaultSpecialties: () => { success: boolean };
  refreshShareRequests: () => Promise<FolderShareRequest[]>;
  syncCloudData: () => Promise<void>;
}

const initialCleanBloomStats: Record<
  BloomLevel,
  { total: number; correct: number; percentage: number }
> = {
  REMEMBERING: { total: 0, correct: 0, percentage: 0 },
  UNDERSTANDING: { total: 0, correct: 0, percentage: 0 },
  APPLYING: { total: 0, correct: 0, percentage: 0 },
  ANALYZING: { total: 0, correct: 0, percentage: 0 },
  EVALUATING: { total: 0, correct: 0, percentage: 0 },
  CREATING: { total: 0, correct: 0, percentage: 0 },
};

const defaultUsers: UserProfile[] = [
  {
    id: "user_demo_guest",
    name: "Tài Khoản Mẫu (Chỉ Xem)",
    username: "demo_guest",
    email: "demo@medlearn.vn",
    password: "demo",
    isDemo: true,
    role: "STUDENT",
    medicalSchool: "Đại học Y Dược TP.HCM",
    yearOfStudy: 4,
    streakCount: 14,
    lastCheckInDate: new Date().toISOString().split("T")[0],
    totalQuestionsAnswered: 342,
    totalCorrectAnswers: 289,
    overallAccuracy: 84.5,
    bloomTaxonomyStats: initialCleanBloomStats,
  },
];

const HISTORICAL_TUAN_ALIASES = [
  "user_1787990889812",
  "user_1788359970116",
  "user_1788455279250",
];

const BASE_DEFAULT_SPECIALTIES = MEDICAL_SPECIALTIES.filter((s) => s !== "Tất cả chuyên khoa");

// ============================================================================
// AUTHORITATIVE IN-MEMORY + INDEXEDDB (>500MB) + COMPACT LOCALSTORAGE ENGINE
// ============================================================================
const memoryFoldersByUser = new Map<string, FolderNode[]>();
const memoryDecksByUser = new Map<string, Deck[]>();
const memorySharesByUser = new Map<string, FolderShareRequest[]>();
const memorySentSharesByUser = new Map<string, FolderShareRequest[]>();
const memoryDeletedIdsByUser = new Map<string, Record<string, number>>();
const memoryCustomSpecsByUser = new Map<string, string[]>();
const memoryHiddenSpecsByUser = new Map<string, string[]>();
let memoryUsersCache: UserProfile[] | null = null;

// Monotonic mutation epoch & write queue so background polling NEVER overwrites fresh edits/deletes
let clientMutationEpoch = 0;
let cloudWriteChain: Promise<any> = Promise.resolve();

function openMedLearnIDB(): Promise<IDBDatabase | null> {
  if (typeof window === "undefined" || !window.indexedDB) return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open("MedLearnStorageV2", 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains("user_bundles")) {
          db.createObjectStore("user_bundles");
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch (e) {
      resolve(null);
    }
  });
}

async function idbLoadUserDecks(userId: string): Promise<Deck[] | null> {
  const db = await openMedLearnIDB();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction("user_bundles", "readonly");
      const store = tx.objectStore("user_bundles");
      const req = store.get(`decks_${userId}`);
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : null);
      req.onerror = () => resolve(null);
    } catch (e) {
      resolve(null);
    }
  });
}

async function idbSaveUserDecks(userId: string, decks: Deck[]): Promise<void> {
  const db = await openMedLearnIDB();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction("user_bundles", "readwrite");
      const store = tx.objectStore("user_bundles");
      store.put(decks, `decks_${userId}`);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch (e) {
      resolve();
    }
  });
}

function stripVietnameseAccentsClient(str: string): string {
  return (str || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .trim();
}

function stripDeckForCompactStorage(d: Deck): Deck {
  if (!d) return d;
  const norm = normalizeDeckSafe(d);
  const { _allowEmptyItems, ...rest } = norm as any;
  return {
    ...rest,
    questions: [],
    flashcards: [],
    itemCount: norm.itemCount,
  };
}

function stripFolderTreeForCompactStorage(nodes: FolderNode[]): FolderNode[] {
  if (!Array.isArray(nodes)) return [];
  return nodes.filter(Boolean).map((n) => ({
    ...n,
    decks: Array.isArray(n.decks) ? n.decks.map(stripDeckForCompactStorage) : [],
    children: Array.isArray(n.children) ? stripFolderTreeForCompactStorage(n.children) : [],
  }));
}

function stripShareRequestForCompactStorage(req: FolderShareRequest): FolderShareRequest {
  if (!req) return req;
  return {
    ...req,
    deckData: req.deckData ? stripDeckForCompactStorage(req.deckData) : undefined,
    folderData: req.folderData ? stripFolderTreeForCompactStorage([req.folderData])[0] : undefined,
  };
}

function safeSetLocalStorage(key: string, value: string, activeUserId?: string): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(key, value);
    return;
  } catch (e) {
    try {
      localStorage.removeItem("medlearn_share_requests");
      const keysToRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k || k === key || k === "medlearn_current_user" || k === "medlearn_users") continue;
        if (k.startsWith("medlearn_share_requests_")) {
          keysToRemove.push(k);
        } else if (
          activeUserId &&
          (k.startsWith("medlearn_folders_") || k.startsWith("medlearn_custom_decks_")) &&
          !k.endsWith(activeUserId)
        ) {
          keysToRemove.push(k);
        }
      }
      for (const rk of keysToRemove) {
        localStorage.removeItem(rk);
      }
      localStorage.setItem(key, value);
    } catch (e2) {
      // IndexedDB + In-memory store hold 100% of the data safely
    }
  }
}

// Tombstone helpers on client
function getClientDeletedIds(userId: string): Record<string, number> {
  if (!userId) return {};
  const mem = memoryDeletedIdsByUser.get(userId);
  if (mem) return { ...mem };
  if (typeof window === "undefined") return {};
  try {
    const raw = localStorage.getItem(`medlearn_deleted_ids_${userId}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") {
        memoryDeletedIdsByUser.set(userId, parsed);
        return { ...parsed };
      }
    }
  } catch (e) {}
  return {};
}

function setClientDeletedIds(userId: string, map: Record<string, number>): void {
  if (!userId) return;
  memoryDeletedIdsByUser.set(userId, { ...map });
  safeSetLocalStorage(`medlearn_deleted_ids_${userId}`, JSON.stringify(map), userId);
}

function mergeClientDeletedIds(
  a?: Record<string, number>,
  b?: Record<string, number>
): Record<string, number> {
  const merged: Record<string, number> = {};
  for (const [k, v] of Object.entries(a || {})) {
    if (k && typeof v === "number" && v > 0) merged[k] = v;
  }
  for (const [k, v] of Object.entries(b || {})) {
    if (k && typeof v === "number" && v > (merged[k] || 0)) merged[k] = v;
  }
  return merged;
}

export function isClientItemTombstoned(
  id?: string | null,
  itemUpdatedAtMs?: number,
  deletedIds?: Record<string, number>
): boolean {
  if (!id || !deletedIds) return false;
  const strId = String(id);
  let deletedAt = deletedIds[strId] || 0;
  if (!deletedAt) {
    if (strId.startsWith("shared_deck_")) {
      const base = strId.replace(/^shared_deck_/, "");
      deletedAt = deletedIds[`shared_deck_${base}`] || 0;
    } else if (strId.startsWith("shared_folder_")) {
      const base = strId.replace(/^shared_folder_/, "");
      deletedAt = deletedIds[`shared_folder_${base}`] || 0;
    }
  }
  if (!deletedAt) return false;
  return (itemUpdatedAtMs || 0) <= deletedAt;
}

function filterClientDecksByTombstones(
  decks: Deck[] = [],
  deletedIds?: Record<string, number>
): Deck[] {
  if (!Array.isArray(decks)) return [];
  if (!deletedIds || Object.keys(deletedIds).length === 0) return decks;
  return decks.filter((d) => d && d.id && !isClientItemTombstoned(d.id, d.updatedAtMs, deletedIds));
}

function filterClientFoldersByTombstones(
  folders: FolderNode[] = [],
  deletedIds?: Record<string, number>
): FolderNode[] {
  if (!Array.isArray(folders)) return [];
  if (!deletedIds || Object.keys(deletedIds).length === 0) return folders;
  return folders
    .filter((f) => f && f.id && !isClientItemTombstoned(f.id, f.updatedAtMs, deletedIds))
    .map((f) => ({
      ...f,
      decks: filterClientDecksByTombstones(f.decks || [], deletedIds),
      children: filterClientFoldersByTombstones(f.children || [], deletedIds),
    }));
}

function getClientCustomSpecialties(userId: string): string[] {
  if (!userId) return [];
  if (memoryCustomSpecsByUser.has(userId)) {
    return [...(memoryCustomSpecsByUser.get(userId) || [])];
  }
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(`medlearn_custom_specs_${userId}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        memoryCustomSpecsByUser.set(userId, parsed);
        return [...parsed];
      }
    }
  } catch (e) {}
  return [];
}

function setClientCustomSpecialties(userId: string, specs: string[]): void {
  if (!userId) return;
  const clean = Array.from(new Set(specs.map((s) => String(s || "").trim()).filter(Boolean)));
  memoryCustomSpecsByUser.set(userId, clean);
  safeSetLocalStorage(`medlearn_custom_specs_${userId}`, JSON.stringify(clean), userId);
}

function getClientHiddenSpecialties(userId: string): string[] {
  if (!userId) return [];
  if (memoryHiddenSpecsByUser.has(userId)) {
    return [...(memoryHiddenSpecsByUser.get(userId) || [])];
  }
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(`medlearn_hidden_specs_${userId}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        memoryHiddenSpecsByUser.set(userId, parsed);
        return [...parsed];
      }
    }
  } catch (e) {}
  return [];
}

function setClientHiddenSpecialties(userId: string, specs: string[]): void {
  if (!userId) return;
  const clean = Array.from(new Set(specs.map((s) => String(s || "").trim()).filter(Boolean)));
  memoryHiddenSpecsByUser.set(userId, clean);
  safeSetLocalStorage(`medlearn_hidden_specs_${userId}`, JSON.stringify(clean), userId);
}

const getStoredUsers = (): UserProfile[] => {
  if (typeof window === "undefined") return defaultUsers;
  try {
    const str = localStorage.getItem("medlearn_users");
    let list: UserProfile[] = str ? JSON.parse(str) : memoryUsersCache || [];

    if (!Array.isArray(list)) list = [];

    for (const defU of defaultUsers) {
      const alreadyExists = list.some(
        (u) =>
          u.id === defU.id ||
          (u.email && defU.email && u.email.toLowerCase().trim() === defU.email.toLowerCase().trim()) ||
          (u.username &&
            defU.username &&
            u.username.toLowerCase().trim() === defU.username.toLowerCase().trim())
      );
      if (!alreadyExists) {
        list.push(defU);
      }
    }

    memoryUsersCache = list;
    safeSetLocalStorage("medlearn_users", JSON.stringify(list));
    return list;
  } catch (e) {
    return memoryUsersCache || defaultUsers;
  }
};

const syncUsersWithCloud = async (forceFresh = false): Promise<UserProfile[]> => {
  if (typeof window === "undefined") return defaultUsers;
  try {
    const url = forceFresh ? "/api/cloud-sync/users?fresh=1" : "/api/cloud-sync/users";
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) return getStoredUsers();
    const data = await res.json();
    if (!data.success || !Array.isArray(data.users)) return getStoredUsers();

    const cloudUsers: UserProfile[] = data.users;
    const localUsers = getStoredUsers();
    const mergedMap = new Map<string, UserProfile>();

    localUsers.forEach((u) => {
      if (u && u.id) mergedMap.set(u.id, u);
    });

    cloudUsers.forEach((cloudUser) => {
      if (!cloudUser) return;
      let existingKey: string | null = null;

      if (mergedMap.has(cloudUser.id)) {
        existingKey = cloudUser.id;
      } else {
        for (const [key, localUser] of mergedMap.entries()) {
          const emailMatch =
            cloudUser.email &&
            localUser.email &&
            cloudUser.email.toLowerCase().trim() === localUser.email.toLowerCase().trim();
          const usernameMatch =
            cloudUser.username &&
            localUser.username &&
            cloudUser.username.toLowerCase().trim() === localUser.username.toLowerCase().trim();
          if (emailMatch || usernameMatch) {
            existingKey = key;
            break;
          }
        }
      }

      if (existingKey) {
        const existing = mergedMap.get(existingKey)!;
        const merged: UserProfile = {
          ...existing,
          password: cloudUser.password || existing.password,
          id: cloudUser.id || existing.id,
          totalQuestionsAnswered: Math.max(
            existing.totalQuestionsAnswered || 0,
            cloudUser.totalQuestionsAnswered || 0
          ),
          totalCorrectAnswers: Math.max(
            existing.totalCorrectAnswers || 0,
            cloudUser.totalCorrectAnswers || 0
          ),
          streakCount: Math.max(existing.streakCount || 1, cloudUser.streakCount || 1),
          email: cloudUser.email || existing.email,
          username: cloudUser.username || existing.username,
          name: cloudUser.name || existing.name,
          medicalSchool: cloudUser.medicalSchool || existing.medicalSchool,
          yearOfStudy: cloudUser.yearOfStudy || existing.yearOfStudy,
        };
        mergedMap.set(existingKey, merged);
      } else {
        mergedMap.set(
          cloudUser.id || `cloud_${Date.now()}_${Math.random().toString(36).slice(2)}`,
          cloudUser
        );
      }
    });

    const merged = Array.from(mergedMap.values());
    memoryUsersCache = merged;
    safeSetLocalStorage("medlearn_users", JSON.stringify(merged));
    return merged;
  } catch (e) {
    return getStoredUsers();
  }
};

export function normalizeDeckSafe(d: Deck): Deck {
  if (!d) return d;
  const anyD = d as any;
  const questions = Array.isArray(d.questions) ? d.questions : [];
  const flashcards = Array.isArray(d.flashcards) ? d.flashcards : [];
  const computedCount =
    d.type === "FLASHCARD"
      ? flashcards.length || (anyD._allowEmptyItems ? 0 : d.itemCount || 0)
      : questions.length || flashcards.length || (anyD._allowEmptyItems ? 0 : d.itemCount || 0);
  return {
    ...d,
    questions,
    flashcards,
    itemCount: computedCount,
  };
}

export function mergeDecksSafely(
  listA: Deck[] = [],
  listB: Deck[] = [],
  deletedIds?: Record<string, number>
): Deck[] {
  const map = new Map<string, Deck>();
  const baseIdToKey = new Map<string, string>();
  const sharedTitleToKey = new Map<string, string>();

  const getBaseDeckTitle = (title?: string) =>
    String(title || "")
      .replace(/\s*\(Từ [^)]+\)\s*$/i, "")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();

  const isLegacyTimestampSharedDeck = (id: string) => /^shared_deck_\d+$/.test(String(id));

  const upsert = (rawD: Deck) => {
    if (!rawD || !rawD.id) return;
    if (isClientItemTombstoned(rawD.id, rawD.updatedAtMs, deletedIds)) return;

    const d = normalizeDeckSafe(rawD);
    const anyD = d as any;
    const baseId = String(d.id).replace(/^shared_deck_/, "");
    const isShared =
      String(d.id).startsWith("shared_deck_") ||
      Boolean(d.isShared) ||
      Boolean(d.sharedBy) ||
      /\(Từ [^)]+\)/i.test(String(d.title || ""));
    const cleanTitle = getBaseDeckTitle(d.title);

    let matchKey: string | undefined = undefined;
    if (map.has(d.id)) {
      matchKey = d.id;
    } else if (baseId && baseIdToKey.has(baseId)) {
      matchKey = baseIdToKey.get(baseId);
    } else if (
      isShared &&
      isLegacyTimestampSharedDeck(d.id) &&
      cleanTitle &&
      sharedTitleToKey.has(cleanTitle)
    ) {
      matchKey = sharedTitleToKey.get(cleanTitle);
    }

    if (matchKey && map.has(matchKey)) {
      const existing = map.get(matchKey)!;
      const anyExist = existing as any;
      const existQ = existing.questions?.length || 0;
      const incQ = d.questions?.length || 0;
      const existF = existing.flashcards?.length || 0;
      const incF = d.flashcards?.length || 0;
      const existHasItems = existQ + existF > 0;
      const incHasItems = incQ + incF > 0;

      const existTs = existing.updatedAtMs || 0;
      const incTs = d.updatedAtMs || 0;

      let chosenId = existing.id;
      if (isLegacyTimestampSharedDeck(existing.id) && !isLegacyTimestampSharedDeck(d.id)) {
        chosenId = d.id;
      } else if (!String(existing.id).startsWith("shared_deck_") && String(d.id).startsWith("shared_deck_")) {
        chosenId = existing.id;
      }

      let merged: Deck;
      if (incTs > 0 && incTs > existTs) {
        const bestQuestions = incHasItems || anyD._allowEmptyItems ? d.questions : existing.questions;
        const bestFlashcards =
          incHasItems || anyD._allowEmptyItems ? d.flashcards : existing.flashcards;
        merged = {
          ...existing,
          ...d,
          id: chosenId,
          questions: bestQuestions,
          flashcards: bestFlashcards,
          updatedAtMs: incTs,
        };
      } else if (existTs > 0 && existTs > incTs) {
        const bestQuestions =
          existHasItems || anyExist._allowEmptyItems ? existing.questions : d.questions;
        const bestFlashcards =
          existHasItems || anyExist._allowEmptyItems ? existing.flashcards : d.flashcards;
        merged = {
          ...d,
          ...existing,
          id: chosenId,
          questions: bestQuestions,
          flashcards: bestFlashcards,
          updatedAtMs: existTs,
        };
      } else {
        const bestQuestions = incQ >= existQ ? d.questions : existing.questions;
        const bestFlashcards = incF >= existF ? d.flashcards : existing.flashcards;
        merged =
          incQ + incF >= existQ + existF
            ? { ...existing, ...d, id: chosenId, questions: bestQuestions, flashcards: bestFlashcards }
            : { ...d, ...existing, id: chosenId, questions: bestQuestions, flashcards: bestFlashcards };
      }

      const normalizedMerged = normalizeDeckSafe(merged);

      if (chosenId !== matchKey) {
        map.delete(matchKey);
      }
      map.set(chosenId, normalizedMerged);
      baseIdToKey.set(baseId, chosenId);
      baseIdToKey.set(String(chosenId).replace(/^shared_deck_/, ""), chosenId);
      if (isShared && cleanTitle) sharedTitleToKey.set(cleanTitle, chosenId);
    } else {
      map.set(d.id, d);
      if (baseId) baseIdToKey.set(baseId, d.id);
      if (isShared && cleanTitle) sharedTitleToKey.set(cleanTitle, d.id);
    }
  };

  for (const rawD of listA) upsert(rawD);
  for (const rawD of listB) upsert(rawD);

  return Array.from(map.values());
}

export function mergeFoldersSafely(
  listA: FolderNode[] = [],
  listB: FolderNode[] = [],
  deletedIds?: Record<string, number>
): FolderNode[] {
  const map = new Map<string, FolderNode>();
  const baseFolderIdToKey = new Map<string, string>();
  const sharedNameToKey = new Map<string, string>();

  const isSharedInboxFolder = (f: FolderNode) => {
    const raw = String(f?.name || "").trim();
    return (
      f?.id === "folder_shared_inbox" ||
      raw === "📥 Tài Liệu Được Chia Sẻ" ||
      raw === "Thư Mục Được Chia Sẻ"
    );
  };

  const normalizeSharedFolderName = (name?: string) =>
    String(name || "")
      .replace(/\s*\(Từ [^)]+\)\s*$/i, "")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();

  const isLegacyTimestampSharedFolder = (id: string) => /^shared_folder_\d+$/.test(String(id));

  const upsert = (f: FolderNode) => {
    if (!f || !f.id) return;
    if (isClientItemTombstoned(f.id, f.updatedAtMs, deletedIds)) return;

    const inbox = isSharedInboxFolder(f);
    const isSharedFolder =
      inbox ||
      String(f.id).startsWith("shared_folder_") ||
      Boolean(f.isShared) ||
      /\(Từ [^)]+\)/i.test(String(f.name || ""));
    const baseFolderId = String(f.id).replace(/^shared_folder_/, "");
    const sharedNormName = isSharedFolder ? normalizeSharedFolderName(f.name) : "";

    let matchKey: string | undefined = undefined;
    if (map.has(f.id)) {
      matchKey = f.id;
    } else if (inbox && map.has("folder_shared_inbox")) {
      matchKey = "folder_shared_inbox";
    } else if (isSharedFolder && baseFolderId && baseFolderIdToKey.has(baseFolderId)) {
      matchKey = baseFolderIdToKey.get(baseFolderId);
    } else if (
      isSharedFolder &&
      !inbox &&
      sharedNormName &&
      sharedNameToKey.has(sharedNormName) &&
      (isLegacyTimestampSharedFolder(f.id) ||
        isLegacyTimestampSharedFolder(sharedNameToKey.get(sharedNormName)!))
    ) {
      matchKey = sharedNameToKey.get(sharedNormName);
    }

    if (matchKey && map.has(matchKey)) {
      const existing = map.get(matchKey)!;
      const mergedDecks = mergeDecksSafely(existing.decks || [], f.decks || [], deletedIds);
      const mergedChildren = mergeFoldersSafely(existing.children || [], f.children || [], deletedIds);

      const existTs = existing.updatedAtMs || 0;
      const incTs = f.updatedAtMs || 0;
      const incomingWinsMeta = incTs >= existTs;

      let chosenId = existing.id;
      if (inbox) {
        chosenId = "folder_shared_inbox";
      } else if (isLegacyTimestampSharedFolder(existing.id) && !isLegacyTimestampSharedFolder(f.id)) {
        chosenId = f.id;
      }

      const chosenName = inbox
        ? "📥 Tài Liệu Được Chia Sẻ"
        : incomingWinsMeta
        ? f.name || existing.name
        : existing.name || f.name;

      const merged: FolderNode = incomingWinsMeta
        ? {
            ...existing,
            ...f,
            id: chosenId,
            name: chosenName,
            updatedAtMs: Math.max(existTs, incTs),
            decks: mergedDecks,
            children: mergedChildren,
          }
        : {
            ...f,
            ...existing,
            id: chosenId,
            name: chosenName,
            updatedAtMs: Math.max(existTs, incTs),
            decks: mergedDecks,
            children: mergedChildren,
          };

      if (chosenId !== matchKey) {
        map.delete(matchKey);
      }
      map.set(chosenId, merged);
      if (isSharedFolder && baseFolderId) baseFolderIdToKey.set(baseFolderId, chosenId);
      if (isSharedFolder && !inbox && sharedNormName) sharedNameToKey.set(sharedNormName, chosenId);
    } else {
      const canonicalId = inbox ? "folder_shared_inbox" : f.id;
      const canonicalName = inbox ? "📥 Tài Liệu Được Chia Sẻ" : f.name;
      const canonical: FolderNode = {
        ...f,
        id: canonicalId,
        name: canonicalName,
        decks: mergeDecksSafely([], f.decks || [], deletedIds),
        children: mergeFoldersSafely([], f.children || [], deletedIds),
      };
      map.set(canonical.id, canonical);
      if (isSharedFolder && baseFolderId) baseFolderIdToKey.set(baseFolderId, canonical.id);
      if (isSharedFolder && !inbox && sharedNormName) sharedNameToKey.set(sharedNormName, canonical.id);
    }
  };

  for (const f of listA) upsert(f);
  for (const f of listB) upsert(f);

  return Array.from(map.values());
}

export function reconcileLocalFoldersAndDecks(
  rawFolders: FolderNode[] = [],
  rawDecks: Deck[] = [],
  deletedIds?: Record<string, number>
): { folders: FolderNode[]; decks: Deck[] } {
  const cleanFoldersInput = filterClientFoldersByTombstones(rawFolders, deletedIds);
  const cleanDecksInput = filterClientDecksByTombstones(rawDecks, deletedIds);

  const extractDecksFromFolders = (nodes: FolderNode[]): Deck[] => {
    let res: Deck[] = [];
    for (const n of nodes || []) {
      if (!n) continue;
      if (Array.isArray(n.decks)) res.push(...n.decks);
      if (Array.isArray(n.children)) res.push(...extractDecksFromFolders(n.children));
    }
    return res;
  };

  const embeddedDecks = extractDecksFromFolders(cleanFoldersInput);
  // Put embeddedDecks first and cleanDecksInput second so masterDecks (full questions & latest updatedAtMs) win!
  const masterDecks = mergeDecksSafely(embeddedDecks, cleanDecksInput, deletedIds);
  const deckMap = new Map<string, Deck>();
  for (const d of masterDecks) {
    if (d && d.id) {
      deckMap.set(d.id, d);
      const baseId = String(d.id).replace(/^shared_deck_/, "");
      if (!deckMap.has(baseId)) deckMap.set(baseId, d);
      const sharedId = `shared_deck_${baseId}`;
      if (!deckMap.has(sharedId)) deckMap.set(sharedId, d);
    }
  }

  const linkedDeckIds = new Set<string>();

  const hydrateTree = (nodes: FolderNode[]): FolderNode[] => {
    return (nodes || []).filter(Boolean).map((node) => {
      const hydratedDecks = Array.isArray(node.decks)
        ? mergeDecksSafely([], node.decks, deletedIds).map((d) => {
            const baseId = String(d.id || "").replace(/^shared_deck_/, "");
            linkedDeckIds.add(d.id);
            linkedDeckIds.add(baseId);
            linkedDeckIds.add(`shared_deck_${baseId}`);
            const found =
              deckMap.get(d.id) || deckMap.get(`shared_deck_${baseId}`) || deckMap.get(baseId);
            if (found) {
              const merged = mergeDecksSafely([d], [found], deletedIds)[0] || found;
              return normalizeDeckSafe({ ...merged, id: found.id || d.id });
            }
            return normalizeDeckSafe(d);
          })
        : [];
      const hydratedChildren = Array.isArray(node.children) ? hydrateTree(node.children) : [];
      return {
        ...node,
        decks: hydratedDecks,
        children: hydratedChildren,
      };
    });
  };

  let hydratedFolders = hydrateTree(cleanFoldersInput);

  const orphanSharedDecks: Deck[] = [];
  const orphanPersonalDecks: Deck[] = [];

  for (const d of masterDecks) {
    if (!d || !d.id) continue;
    const baseId = String(d.id).replace(/^shared_deck_/, "");
    if (
      linkedDeckIds.has(d.id) ||
      linkedDeckIds.has(baseId) ||
      linkedDeckIds.has(`shared_deck_${baseId}`)
    ) {
      continue;
    }
    const isSharedDeck =
      String(d.id).startsWith("shared_deck_") ||
      Boolean(d.isShared) ||
      Boolean(d.sharedBy) ||
      (typeof d.title === "string" && d.title.includes("(Từ "));
    if (isSharedDeck) {
      orphanSharedDecks.push(d);
    } else {
      orphanPersonalDecks.push(d);
    }
  }

  if (orphanSharedDecks.length > 0) {
    const sharedIdx = hydratedFolders.findIndex(
      (f) =>
        f.id === "folder_shared_inbox" ||
        f.name === "📥 Tài Liệu Được Chia Sẻ" ||
        f.name === "Thư Mục Được Chia Sẻ"
    );
    if (sharedIdx !== -1) {
      hydratedFolders[sharedIdx] = {
        ...hydratedFolders[sharedIdx],
        decks: mergeDecksSafely(hydratedFolders[sharedIdx].decks || [], orphanSharedDecks, deletedIds),
      };
    } else {
      hydratedFolders.unshift({
        id: "folder_shared_inbox",
        name: "📥 Tài Liệu Được Chia Sẻ",
        description: "Các bộ đề và tài liệu được đồng nghiệp, bạn học chia sẻ tới bạn",
        color: "#4f46e5",
        icon: "Folder",
        isShared: true,
        decks: orphanSharedDecks,
        children: [],
        createdAt: new Date().toLocaleDateString("vi-VN"),
      });
    }
  }

  if (orphanPersonalDecks.length > 0) {
    const personalIdx = hydratedFolders.findIndex(
      (f) =>
        f.id === "folder_personal_bank" ||
        f.name === "📚 Ngân Hàng Bộ Đề Của Tôi" ||
        f.name === "Thư Mục Gốc"
    );
    if (personalIdx !== -1) {
      hydratedFolders[personalIdx] = {
        ...hydratedFolders[personalIdx],
        decks: mergeDecksSafely(hydratedFolders[personalIdx].decks || [], orphanPersonalDecks, deletedIds),
      };
    } else {
      hydratedFolders.push({
        id: "folder_personal_bank",
        name: "📚 Ngân Hàng Bộ Đề Của Tôi",
        description: "Tổng hợp các bộ đề trắc nghiệm MCQ và Flashcard cá nhân của bạn",
        color: "#0284c7",
        icon: "Folder",
        decks: orphanPersonalDecks,
        children: [],
        createdAt: new Date().toLocaleDateString("vi-VN"),
      });
    }
  }

  return {
    folders: hydratedFolders,
    decks: masterDecks,
  };
}

function persistLocalUserState(
  userId: string,
  folders: FolderNode[],
  decks: Deck[],
  deletedIds?: Record<string, number>
): { folders: FolderNode[]; decks: Deck[] } {
  const effectiveDeleted = deletedIds || getClientDeletedIds(userId);
  const reconciled = reconcileLocalFoldersAndDecks(folders, decks, effectiveDeleted);

  memoryFoldersByUser.set(userId, reconciled.folders);
  memoryDecksByUser.set(userId, reconciled.decks);
  if (deletedIds) {
    setClientDeletedIds(userId, deletedIds);
  }

  safeSetLocalStorage(
    `medlearn_folders_${userId}`,
    JSON.stringify(stripFolderTreeForCompactStorage(reconciled.folders)),
    userId
  );
  safeSetLocalStorage(
    `medlearn_custom_decks_${userId}`,
    JSON.stringify(reconciled.decks),
    userId
  );
  idbSaveUserDecks(userId, reconciled.decks).catch(() => {});

  // Clean up old local alias keys so historical localStorage keys never resurrect deleted/edited items
  if (userId === "user_tuan_le_primary") {
    for (const aliasId of HISTORICAL_TUAN_ALIASES) {
      try {
        localStorage.removeItem(`medlearn_folders_${aliasId}`);
        localStorage.removeItem(`medlearn_custom_decks_${aliasId}`);
      } catch (e) {}
    }
  }

  return reconciled;
}

function integrateShareRequestsIntoLocalData(
  userId: string,
  reqs: FolderShareRequest[]
): boolean {
  if (typeof window === "undefined" || !userId || !Array.isArray(reqs) || reqs.length === 0) {
    return false;
  }

  try {
    const foldersKey = `medlearn_folders_${userId}`;
    const decksKey = `medlearn_custom_decks_${userId}`;
    const deletedIds = getClientDeletedIds(userId);

    let localFolders: FolderNode[] = memoryFoldersByUser.get(userId) || [];
    let localDecks: Deck[] = memoryDecksByUser.get(userId) || [];
    if (localFolders.length === 0) {
      try {
        const fRaw = localStorage.getItem(foldersKey);
        if (fRaw) localFolders = JSON.parse(fRaw);
      } catch (e) {}
    }
    if (localDecks.length === 0) {
      try {
        const dRaw = localStorage.getItem(decksKey);
        if (dRaw) localDecks = JSON.parse(dRaw);
      } catch (e) {}
    }

    localFolders = filterClientFoldersByTombstones(localFolders, deletedIds);
    localDecks = filterClientDecksByTombstones(localDecks, deletedIds);

    let changed = false;

    for (const req of reqs) {
      if (!req || req.status === "REJECTED") continue;
      const ownerName = req.ownerName || "Đồng nghiệp";
      const shareTs = req.sharedAtMs || 0;
      const isDeckShare = req.itemType === "DECK" || (!req.folderData && Boolean(req.deckData));

      if (isDeckShare && req.deckData) {
        const baseDeckId = String(req.deckData.id || "").replace(/^shared_deck_/, "");
        if (!baseDeckId) continue;
        const sharedDeckId = `shared_deck_${baseDeckId}`;

        // Respect tombstone unless shareTs > deletedAt!
        if (isClientItemTombstoned(sharedDeckId, shareTs, deletedIds)) continue;
        if (deletedIds[sharedDeckId] && shareTs > deletedIds[sharedDeckId]) {
          delete deletedIds[sharedDeckId];
          setClientDeletedIds(userId, deletedIds);
        }

        const incomingItems =
          (req.deckData.questions?.length || 0) + (req.deckData.flashcards?.length || 0);
        // Never overwrite an already-hydrated local deck with a stripped 0-question compact stub!
        const existingDeck = localDecks.find((d) => d.id === sharedDeckId);
        if (existingDeck && incomingItems === 0) continue;

        const baseTitle = String(req.deckData.title || "Bộ Đề Chia Sẻ").replace(
          /\s*\(Từ [^)]+\)\s*$/,
          ""
        );
        const sharedDeckCopy: Deck = normalizeDeckSafe({
          ...req.deckData,
          id: sharedDeckId,
          originalDeckId: baseDeckId,
          isShared: true,
          sharedBy: ownerName,
          title: `${baseTitle} (Từ ${ownerName})`,
          updatedAt: req.deckData.updatedAt || new Date().toISOString().split("T")[0],
          updatedAtMs: shareTs || req.deckData.updatedAtMs,
        });

        const existingItems =
          (existingDeck?.questions?.length || 0) + (existingDeck?.flashcards?.length || 0);
        if (!existingDeck || incomingItems > existingItems || shareTs > (existingDeck.updatedAtMs || 0)) {
          localDecks = mergeDecksSafely(localDecks, [sharedDeckCopy], deletedIds);
          changed = true;
        }
      } else if (req.folderData) {
        const rootBaseId = String(req.folderData.id || "folder").replace(/^shared_folder_/, "");
        const rootSharedId = `shared_folder_${rootBaseId}`;

        if (isClientItemTombstoned(rootSharedId, shareTs, deletedIds)) continue;
        if (deletedIds[rootSharedId] && shareTs > deletedIds[rootSharedId]) {
          delete deletedIds[rootSharedId];
          setClientDeletedIds(userId, deletedIds);
        }

        const extractedDecks: Deck[] = [];
        const buildSharedTree = (node: FolderNode): FolderNode => {
          const baseFolderId = String(node.id || "folder").replace(/^shared_folder_/, "");
          const sharedFolderId = `shared_folder_${baseFolderId}`;
          const baseFolderName = String(node.name || "Thư Mục Chia Sẻ").replace(
            /\s*\(Từ [^)]+\)\s*$/,
            ""
          );

          const nodeDecks = Array.isArray(node.decks)
            ? node.decks.map((d) => {
                const baseDeckId = String(d.id || "deck").replace(/^shared_deck_/, "");
                const sharedDeckId = `shared_deck_${baseDeckId}`;
                const baseTitle = String(d.title || "Bộ Đề").replace(/\s*\(Từ [^)]+\)\s*$/, "");
                const copy = normalizeDeckSafe({
                  ...d,
                  id: sharedDeckId,
                  originalDeckId: baseDeckId,
                  isShared: true,
                  sharedBy: ownerName,
                  title: `${baseTitle} (Từ ${ownerName})`,
                  updatedAt: d.updatedAt || new Date().toISOString().split("T")[0],
                  updatedAtMs: shareTs || d.updatedAtMs,
                });
                if ((copy.questions?.length || 0) + (copy.flashcards?.length || 0) > 0) {
                  extractedDecks.push(copy);
                }
                return copy;
              })
            : [];

          const nodeChildren = Array.isArray(node.children)
            ? node.children.map((c) => buildSharedTree(c))
            : [];

          return {
            ...node,
            id: sharedFolderId,
            name: `${baseFolderName} (Từ ${ownerName})`,
            isShared: true,
            sharedBy: ownerName,
            updatedAtMs: shareTs || node.updatedAtMs,
            decks: nodeDecks,
            children: nodeChildren,
          };
        };

        const sharedFolderCopy = buildSharedTree(req.folderData);
        const existsFolder = localFolders.some((f) => f.id === sharedFolderCopy.id);
        if (!existsFolder || extractedDecks.length > 0) {
          localFolders = mergeFoldersSafely(localFolders, [sharedFolderCopy], deletedIds);
          if (extractedDecks.length > 0) {
            localDecks = mergeDecksSafely(localDecks, extractedDecks, deletedIds);
          }
          changed = true;
        }
      }
    }

    if (changed) {
      const reconciled = persistLocalUserState(userId, localFolders, localDecks, deletedIds);
      window.dispatchEvent(
        new CustomEvent("medlearn_data_synced", {
          detail: { userId, folders: reconciled.folders, decks: reconciled.decks },
        })
      );
    }

    return changed;
  } catch (e) {
    return false;
  }
}

const syncUserDataFromCloud = async (
  userId: string,
  email?: string,
  username?: string,
  forceFresh = false
): Promise<{ folders: FolderNode[]; decks: Deck[] }> => {
  if (typeof window === "undefined" || !userId) return { folders: [], decks: [] };
  const epochBeforeFetch = clientMutationEpoch;

  try {
    // Also hydrate IndexedDB in parallel so large >5MB local decks are never missed
    const idbPromise = idbLoadUserDecks(userId);

    const params = new URLSearchParams();
    params.set("userId", userId);
    if (email) params.set("email", email.toLowerCase().trim());
    if (username) params.set("username", username.toLowerCase().trim());
    if (forceFresh) params.set("fresh", "1");

    const [res, idbDecks] = await Promise.all([
      fetch(`/api/cloud-sync/user-data?${params.toString()}`, { cache: "no-store" }),
      idbPromise,
    ]);

    // If user executed a local edit/rename/delete while this network GET was in flight,
    // DO NOT let the stale GET response overwrite the user's fresh mutation!
    if (clientMutationEpoch !== epochBeforeFetch) {
      return {
        folders: memoryFoldersByUser.get(userId) || [],
        decks: memoryDecksByUser.get(userId) || [],
      };
    }

    if (!res.ok) {
      return {
        folders: memoryFoldersByUser.get(userId) || [],
        decks: memoryDecksByUser.get(userId) || idbDecks || [],
      };
    }
    const data = await res.json();
    if (!data.success || clientMutationEpoch !== epochBeforeFetch) {
      return {
        folders: memoryFoldersByUser.get(userId) || [],
        decks: memoryDecksByUser.get(userId) || idbDecks || [],
      };
    }

    const foldersKey = `medlearn_folders_${userId}`;
    const decksKey = `medlearn_custom_decks_${userId}`;

    const mergedDeletedIds = mergeClientDeletedIds(
      getClientDeletedIds(userId),
      data.deletedIds || {}
    );
    setClientDeletedIds(userId, mergedDeletedIds);

    if (Array.isArray(data.customSpecialties)) {
      const localSpecs = getClientCustomSpecialties(userId);
      setClientCustomSpecialties(userId, [...localSpecs, ...data.customSpecialties]);
    }
    if (Array.isArray(data.hiddenSpecialties)) {
      const localHidden = getClientHiddenSpecialties(userId);
      setClientHiddenSpecialties(userId, [...localHidden, ...data.hiddenSpecialties]);
    }

    let localFolders: FolderNode[] = memoryFoldersByUser.get(userId) || [];
    let localDecks: Deck[] = memoryDecksByUser.get(userId) || [];
    if (idbDecks && idbDecks.length > 0) {
      localDecks = mergeDecksSafely(localDecks, idbDecks, mergedDeletedIds);
    }
    try {
      const localFoldersRaw = localStorage.getItem(foldersKey);
      if (localFoldersRaw) {
        localFolders = mergeFoldersSafely(localFolders, JSON.parse(localFoldersRaw), mergedDeletedIds);
      }
    } catch (e) {}
    try {
      const localDecksRaw = localStorage.getItem(decksKey);
      if (localDecksRaw) {
        localDecks = mergeDecksSafely(localDecks, JSON.parse(localDecksRaw), mergedDeletedIds);
      }
    } catch (e) {}

    const cloudFolders: FolderNode[] = Array.isArray(data.folders) ? data.folders : [];
    const cloudDecks: Deck[] = Array.isArray(data.decks) ? data.decks : [];

    // Timestamp-aware & Tombstone-aware deep merge
    const mergedFolders = mergeFoldersSafely(cloudFolders, localFolders, mergedDeletedIds);
    const mergedDecks = mergeDecksSafely(cloudDecks, localDecks, mergedDeletedIds);
    const reconciled = persistLocalUserState(userId, mergedFolders, mergedDecks, mergedDeletedIds);

    const cloudFolderIds = new Set(cloudFolders.map((f) => f?.id).filter(Boolean));
    const cloudDeckIds = new Set(cloudDecks.map((d) => d?.id).filter(Boolean));
    const hasLocalOnlyFolder = localFolders.some(
      (f) =>
        f?.id &&
        f.id !== "folder_personal_bank" &&
        f.id !== "folder_shared_inbox" &&
        !cloudFolderIds.has(f.id) &&
        !isClientItemTombstoned(f.id, f.updatedAtMs, mergedDeletedIds)
    );
    const hasLocalOnlyDeck = localDecks.some(
      (d) =>
        d?.id &&
        !cloudDeckIds.has(d.id) &&
        !isClientItemTombstoned(d.id, d.updatedAtMs, mergedDeletedIds)
    );

    if (hasLocalOnlyFolder || hasLocalOnlyDeck) {
      cloudWriteChain = cloudWriteChain
        .then(() =>
          fetch("/api/cloud-sync/user-data", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              userId,
              email,
              username,
              folders: stripFolderTreeForCompactStorage(reconciled.folders),
              decks: reconciled.decks,
              deletedIds: mergedDeletedIds,
              customSpecialties: getClientCustomSpecialties(userId),
              hiddenSpecialties: getClientHiddenSpecialties(userId),
            }),
          })
        )
        .catch(() => {});
    }

    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("medlearn_data_synced", {
          detail: { userId, folders: reconciled.folders, decks: reconciled.decks },
        })
      );
    }

    return reconciled;
  } catch (e) {
    return {
      folders: memoryFoldersByUser.get(userId) || [],
      decks: memoryDecksByUser.get(userId) || [],
    };
  }
};

const syncShareRequestsFromCloud = async (
  currentUser: UserProfile,
  forceFresh = false
): Promise<{ incoming: FolderShareRequest[]; sent: FolderShareRequest[] } | null> => {
  if (typeof window === "undefined" || !currentUser || currentUser.isDemo) {
    return { incoming: [], sent: [] };
  }
  try {
    const params = new URLSearchParams();
    if (currentUser.email) params.set("targetEmail", currentUser.email.toLowerCase().trim());
    if (currentUser.username) params.set("targetUsername", currentUser.username.toLowerCase().trim());
    if (currentUser.id) params.set("targetId", currentUser.id);
    const targetIdentity = currentUser.email || currentUser.username;
    if (targetIdentity) params.set("targetIdentity", targetIdentity.toLowerCase().trim());
    if (forceFresh) params.set("fresh", "1");

    const res = await fetch(`/api/cloud-sync/share-requests?${params.toString()}`, {
      cache: "no-store",
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (data.success && Array.isArray(data.shareRequests)) {
      const incoming: FolderShareRequest[] = data.shareRequests;
      const sent: FolderShareRequest[] = Array.isArray(data.sentShareRequests)
        ? data.sentShareRequests
        : memorySentSharesByUser.get(currentUser.id) || [];

      integrateShareRequestsIntoLocalData(currentUser.id, incoming);

      memorySharesByUser.set(currentUser.id, incoming);
      memorySentSharesByUser.set(currentUser.id, sent);

      const scopedKey = `medlearn_share_requests_${currentUser.id}`;
      const compactReqs = incoming.map(stripShareRequestForCompactStorage);
      safeSetLocalStorage(scopedKey, JSON.stringify(compactReqs), currentUser.id);
      safeSetLocalStorage(
        `medlearn_sent_shares_${currentUser.id}`,
        JSON.stringify(sent.map(stripShareRequestForCompactStorage)),
        currentUser.id
      );

      return { incoming, sent };
    }
  } catch (e) {}
  return null;
};

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [shareRequests, setShareRequests] = useState<FolderShareRequest[]>([]);
  const [sentShareRequests, setSentShareRequests] = useState<FolderShareRequest[]>([]);

  useEffect(() => {
    let activeParsedUser: UserProfile | null = null;
    try {
      getStoredUsers();

      const activeUserStr = localStorage.getItem("medlearn_current_user");
      if (activeUserStr) {
        const parsedUser: UserProfile = JSON.parse(activeUserStr);
        parsedUser.totalCorrectAnswers = parsedUser.totalCorrectAnswers ?? 0;
        parsedUser.streakCount = parsedUser.streakCount ?? 1;
        activeParsedUser = parsedUser;
        setUser(parsedUser);

        const scopedKey = `medlearn_share_requests_${parsedUser.id}`;
        const storedShares = localStorage.getItem(scopedKey);
        if (storedShares) {
          const parsedShares = JSON.parse(storedShares);
          setShareRequests(parsedShares);
          memorySharesByUser.set(parsedUser.id, parsedShares);
        }
        const storedSent = localStorage.getItem(`medlearn_sent_shares_${parsedUser.id}`);
        if (storedSent) {
          const parsedSent = JSON.parse(storedSent);
          setSentShareRequests(parsedSent);
          memorySentSharesByUser.set(parsedUser.id, parsedSent);
        }

        // Hydrate IndexedDB immediately for >5MB decks before network completes
        if (!parsedUser.isDemo) {
          idbLoadUserDecks(parsedUser.id).then((idbDecks) => {
            if (idbDecks && idbDecks.length > 0) {
              const del = getClientDeletedIds(parsedUser.id);
              const curMem = memoryDecksByUser.get(parsedUser.id) || [];
              const merged = mergeDecksSafely(idbDecks, curMem, del);
              memoryDecksByUser.set(parsedUser.id, merged);
              window.dispatchEvent(
                new CustomEvent("medlearn_data_synced", {
                  detail: { userId: parsedUser.id, decks: merged },
                })
              );
            }
          });
        }
      } else {
        setUser(null);
        setShareRequests([]);
        setSentShareRequests([]);
      }
    } catch (e) {
      setUser(null);
      setShareRequests([]);
      setSentShareRequests([]);
    } finally {
      setIsLoading(false);
    }

    // Run fresh authoritative cloud sync on startup
    syncUsersWithCloud().then(() => {
      const targetU = activeParsedUser;
      if (targetU?.id && !targetU.isDemo) {
        syncUserDataFromCloud(targetU.id, targetU.email, targetU.username, true);
        syncShareRequestsFromCloud(targetU, true).then((res) => {
          if (res !== null) {
            setShareRequests(res.incoming);
            setSentShareRequests(res.sent);
          }
        });
      }
    });
  }, []);

  // Real-time background polling (every 8s) + instant fresh sync on tab focus/visibility
  useEffect(() => {
    if (!user || user.isDemo) return;

    const performBackgroundSync = (fresh = false) => {
      syncShareRequestsFromCloud(user, fresh).then((res) => {
        if (res !== null) {
          setShareRequests(res.incoming);
          setSentShareRequests(res.sent);
        }
      });
      syncUserDataFromCloud(user.id, user.email, user.username, fresh);
    };

    const interval = setInterval(() => performBackgroundSync(false), 8000);

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === "visible") {
        performBackgroundSync(true);
      }
    };

    window.addEventListener("focus", handleVisibilityOrFocus);
    document.addEventListener("visibilitychange", handleVisibilityOrFocus);

    return () => {
      clearInterval(interval);
      window.removeEventListener("focus", handleVisibilityOrFocus);
      document.removeEventListener("visibilitychange", handleVisibilityOrFocus);
    };
  }, [user]);

  const refreshShareRequests = async (): Promise<FolderShareRequest[]> => {
    if (!user || user.isDemo) return [];
    const [, res] = await Promise.all([
      syncUserDataFromCloud(user.id, user.email, user.username, true),
      syncShareRequestsFromCloud(user, true),
    ]);
    if (res !== null) {
      setShareRequests(res.incoming);
      setSentShareRequests(res.sent);
      return res.incoming;
    }
    return shareRequests;
  };

  const syncCloudData = async (): Promise<void> => {
    if (!user || user.isDemo) return;
    const [, res] = await Promise.all([
      syncUserDataFromCloud(user.id, user.email, user.username, true),
      syncShareRequestsFromCloud(user, true),
    ]);
    if (res !== null) {
      setShareRequests(res.incoming);
      setSentShareRequests(res.sent);
    }
  };

  const updateUserProfile = async (updates: {
    name?: string;
    medicalSchool?: string;
    yearOfStudy?: number;
  }): Promise<{ success: boolean; error?: string }> => {
    if (!user) return { success: false, error: "Vui lòng đăng nhập!" };
    if (user.isDemo) {
      return { success: false, error: "Tài khoản Mẫu ở chế độ Chỉ Xem, không thể sửa hồ sơ!" };
    }
    const cleanName = updates.name?.trim();
    if (updates.name !== undefined && !cleanName) {
      return { success: false, error: "Tên hiển thị không được để trống!" };
    }

    const updatedUser: UserProfile = {
      ...user,
      ...(cleanName ? { name: cleanName } : {}),
      ...(updates.medicalSchool?.trim() ? { medicalSchool: updates.medicalSchool.trim() } : {}),
      ...(updates.yearOfStudy ? { yearOfStudy: updates.yearOfStudy } : {}),
    };

    setUser(updatedUser);
    safeSetLocalStorage("medlearn_current_user", JSON.stringify(updatedUser), updatedUser.id);

    const list = getStoredUsers();
    const idx = list.findIndex(
      (u) => u.id === user.id || u.email?.toLowerCase() === user.email?.toLowerCase()
    );
    if (idx !== -1) {
      list[idx] = updatedUser;
      memoryUsersCache = list;
      safeSetLocalStorage("medlearn_users", JSON.stringify(list), updatedUser.id);
    }

    try {
      await fetch("/api/cloud-sync/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ user: updatedUser }),
      });
    } catch (e) {}

    return { success: true };
  };

  const checkInDaily = (): {
    success: boolean;
    newStreak?: number;
    message?: string;
    alreadyCheckedIn?: boolean;
  } => {
    if (!user) {
      return { success: false, message: "Vui lòng đăng nhập để điểm danh!" };
    }

    const todayStr = new Date().toISOString().split("T")[0];

    if (user.lastCheckInDate === todayStr) {
      return {
        success: false,
        alreadyCheckedIn: true,
        message: "Hôm nay bạn đã điểm danh rồi! Hãy duy trì chuỗi học tập vào ngày mai nhé.",
      };
    }

    let newStreak = user.streakCount || 0;
    if (user.lastCheckInDate) {
      const lastDate = new Date(user.lastCheckInDate);
      const today = new Date(todayStr);
      const diffTime = Math.abs(today.getTime() - lastDate.getTime());
      const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

      if (diffDays === 1) {
        newStreak += 1;
      } else if (diffDays > 1) {
        newStreak = 1;
      }
    } else {
      newStreak = Math.max(1, newStreak);
    }

    const updatedUser: UserProfile = {
      ...user,
      streakCount: newStreak,
      lastCheckInDate: todayStr,
    };

    setUser(updatedUser);
    safeSetLocalStorage("medlearn_current_user", JSON.stringify(updatedUser), updatedUser.id);

    const list = getStoredUsers();
    const idx = list.findIndex(
      (u) => u.id === user.id || u.email?.toLowerCase() === user.email?.toLowerCase()
    );
    if (idx !== -1) {
      list[idx] = updatedUser;
      memoryUsersCache = list;
      safeSetLocalStorage("medlearn_users", JSON.stringify(list), updatedUser.id);
    }

    if (!user.isDemo) {
      fetch("/api/cloud-sync/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ user: updatedUser }),
      }).catch(() => {});
    }

    return {
      success: true,
      newStreak,
      message: `Điểm danh thành công! Chuỗi học tập của bạn đạt ${newStreak} ngày liên tục (+10 điểm BXH).`,
    };
  };

  const recordQuizSubmission = (
    correctCount: number,
    totalCount: number,
    bloomMatrix: BloomScoreMatrix
  ) => {
    if (!user) return;

    const currentTotalQ = (user.totalQuestionsAnswered || 0) + totalCount;
    const currentCorrect = (user.totalCorrectAnswers || 0) + correctCount;
    const newAccuracy = currentTotalQ > 0 ? Math.round((currentCorrect / currentTotalQ) * 100) : 0;

    const updatedBloom = { ...user.bloomTaxonomyStats };
    Object.keys(bloomMatrix).forEach((key) => {
      const bKey = key as BloomLevel;
      const matrixItem = bloomMatrix[bKey];
      if (matrixItem && updatedBloom[bKey]) {
        const newTot = (updatedBloom[bKey].total || 0) + matrixItem.total;
        const newCor = (updatedBloom[bKey].correct || 0) + matrixItem.correct;
        const newPct = newTot > 0 ? Math.round((newCor / newTot) * 100) : 0;
        updatedBloom[bKey] = {
          total: newTot,
          correct: newCor,
          percentage: newPct,
        };
      }
    });

    const updatedUser: UserProfile = {
      ...user,
      totalQuestionsAnswered: currentTotalQ,
      totalCorrectAnswers: currentCorrect,
      overallAccuracy: newAccuracy,
      bloomTaxonomyStats: updatedBloom,
    };

    setUser(updatedUser);
    safeSetLocalStorage("medlearn_current_user", JSON.stringify(updatedUser), updatedUser.id);

    const list = getStoredUsers();
    const idx = list.findIndex(
      (u) => u.id === user.id || u.email?.toLowerCase() === user.email?.toLowerCase()
    );
    if (idx !== -1) {
      list[idx] = updatedUser;
      memoryUsersCache = list;
      safeSetLocalStorage("medlearn_users", JSON.stringify(list), updatedUser.id);
    }

    if (!user.isDemo) {
      fetch("/api/cloud-sync/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ user: updatedUser }),
      }).catch(() => {});
    }
  };

  const getLeaderboard = (): LeaderboardEntry[] => {
    try {
      const usersList = getStoredUsers();
      const mapped: LeaderboardEntry[] = usersList.map((u) => {
        const streak = u.streakCount || 1;
        const correctAnswers = u.totalCorrectAnswers || 0;
        const rankScore = streak * 10 + correctAnswers * 5;

        return {
          id: u.id,
          name: u.name,
          username: u.username,
          email: u.email,
          role: u.role || "STUDENT",
          medicalSchool: u.medicalSchool || "Đại học Y Dược TP.HCM",
          yearOfStudy: u.yearOfStudy || 4,
          streakCount: streak,
          streakDays: streak,
          totalCorrectAnswers: correctAnswers,
          correctAnswers: correctAnswers,
          totalQuestionsAnswered: u.totalQuestionsAnswered || 0,
          overallAccuracy: u.overallAccuracy || 0,
          rankScore: rankScore,
          isCurrentUser:
            user?.id === u.id || user?.email?.toLowerCase() === u.email?.toLowerCase(),
          rank: 1,
        };
      });

      mapped.sort((a, b) => b.rankScore - a.rankScore);
      return mapped.map((entry, idx) => ({ ...entry, rank: idx + 1 }));
    } catch (e) {
      return [];
    }
  };

  const login = async (
    identity: string,
    pass: string
  ): Promise<{ success: boolean; error?: string }> => {
    try {
      const cleanIdentity = identity.trim().toLowerCase().replace(/^@/, "");
      const cleanPass = pass.trim();

      if (!cleanIdentity || !cleanPass) {
        return { success: false, error: "Vui lòng nhập đầy đủ tên đăng nhập/email và mật khẩu!" };
      }

      try {
        const res = await fetch("/api/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ identity: cleanIdentity, password: cleanPass }),
          cache: "no-store",
        });

        const data = await res.json();

        if (data.success && data.user) {
          const found: UserProfile = data.user;
          safeSetLocalStorage("medlearn_current_user", JSON.stringify(found), found.id);

          const localList = getStoredUsers();
          const existingIdx = localList.findIndex(
            (u) =>
              u.id === found.id ||
              (u.email &&
                found.email &&
                u.email.toLowerCase().trim() === found.email.toLowerCase().trim()) ||
              (u.username &&
                found.username &&
                u.username.toLowerCase().trim() === found.username.toLowerCase().trim())
          );
          if (existingIdx !== -1) {
            localList[existingIdx] = found;
          } else {
            localList.push(found);
          }
          memoryUsersCache = localList;
          safeSetLocalStorage("medlearn_users", JSON.stringify(localList), found.id);

          if (!found.isDemo) {
            const [, shareRes] = await Promise.all([
              syncUserDataFromCloud(found.id, found.email, found.username, true),
              syncShareRequestsFromCloud(found, true),
            ]);
            setShareRequests(shareRes?.incoming || []);
            setSentShareRequests(shareRes?.sent || []);
          } else {
            setShareRequests([]);
            setSentShareRequests([]);
          }

          setUser(found);
          return { success: true };
        } else if (data.error) {
          return { success: false, error: data.error };
        }
      } catch (networkErr) {}

      const usersList = getStoredUsers();
      const accountMatch = usersList.find((u) => {
        const emailMatch = u.email?.trim().toLowerCase() === cleanIdentity;
        const usernameMatch = u.username?.trim().toLowerCase().replace(/^@/, "") === cleanIdentity;
        return emailMatch || usernameMatch;
      });

      if (!accountMatch) {
        return {
          success: false,
          error:
            "Tài khoản không tồn tại trên hệ thống! Vui lòng kiểm tra lại email/tên đăng nhập hoặc đăng ký tài khoản mới.",
        };
      }

      if (
        accountMatch.password?.trim() !== cleanPass &&
        (!accountMatch.isDemo || cleanPass !== "123")
      ) {
        return {
          success: false,
          error: "Mật khẩu không chính xác! Vui lòng thử lại hoặc sử dụng tính năng Quên Mật Khẩu.",
        };
      }

      safeSetLocalStorage("medlearn_current_user", JSON.stringify(accountMatch), accountMatch.id);
      if (!accountMatch.isDemo) {
        const idbDecks = await idbLoadUserDecks(accountMatch.id);
        if (idbDecks && idbDecks.length > 0) {
          memoryDecksByUser.set(accountMatch.id, idbDecks);
        }
        const scopedShares = localStorage.getItem(`medlearn_share_requests_${accountMatch.id}`);
        if (scopedShares) {
          try {
            setShareRequests(JSON.parse(scopedShares));
          } catch (e) {}
        }
      }
      setUser(accountMatch);
      return { success: true };
    } catch (e) {
      return { success: false, error: "Đã xảy ra lỗi đăng nhập, vui lòng thử lại!" };
    }
  };

  const register = async (data: {
    name: string;
    username: string;
    email: string;
    password: string;
    medicalSchool: string;
    yearOfStudy: number;
  }): Promise<{ success: boolean; error?: string }> => {
    try {
      const cleanEmail = data.email.trim().toLowerCase();
      const cleanUsername = data.username.trim().toLowerCase().replace(/^@/, "");
      const cleanPass = data.password.trim();

      if (!cleanEmail || !cleanUsername || !cleanPass) {
        return {
          success: false,
          error: "Vui lòng điền đầy đủ tất cả các trường thông tin!",
        };
      }

      try {
        const res = await fetch("/api/auth/register", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: data.name,
            username: cleanUsername,
            email: cleanEmail,
            password: cleanPass,
            medicalSchool: data.medicalSchool,
            yearOfStudy: data.yearOfStudy,
          }),
        });

        const resData = await res.json();
        if (!resData.success) {
          return { success: false, error: resData.error || "Lỗi tạo tài khoản!" };
        }

        const newUser: UserProfile = resData.user;
        safeSetLocalStorage("medlearn_current_user", JSON.stringify(newUser), newUser.id);

        const list = getStoredUsers();
        list.push(newUser);
        memoryUsersCache = list;
        safeSetLocalStorage("medlearn_users", JSON.stringify(list), newUser.id);
        safeSetLocalStorage(`medlearn_folders_${newUser.id}`, JSON.stringify([]), newUser.id);
        safeSetLocalStorage(`medlearn_custom_decks_${newUser.id}`, JSON.stringify([]), newUser.id);
        setShareRequests([]);
        setSentShareRequests([]);
        setUser(newUser);

        return { success: true };
      } catch (networkErr) {
        return {
          success: false,
          error:
            "Không thể kết nối đến máy chủ để tạo tài khoản, vui lòng kiểm tra mạng và thử lại!",
        };
      }
    } catch (e) {
      return { success: false, error: "Lỗi tạo tài khoản, vui lòng thử lại!" };
    }
  };

  const logout = () => {
    setUser(null);
    setShareRequests([]);
    setSentShareRequests([]);
    localStorage.removeItem("medlearn_current_user");
    localStorage.removeItem("medlearn_share_requests");
  };

  const verifyAccountExists = async (
    identity: string
  ): Promise<{ success: boolean; user?: UserProfile; error?: string }> => {
    try {
      const cleanIdentity = identity.toLowerCase().trim().replace(/^@/, "");
      try {
        const res = await fetch(
          `/api/auth/reset-password?identity=${encodeURIComponent(cleanIdentity)}`,
          { cache: "no-store" }
        );
        const data = await res.json();
        if (data.success && data.user) {
          return { success: true, user: data.user };
        } else if (data.error) {
          return { success: false, error: data.error };
        }
      } catch (e) {}

      const usersList = getStoredUsers();
      const found = usersList.find(
        (u) =>
          u.email?.trim().toLowerCase() === cleanIdentity ||
          u.username?.trim().toLowerCase().replace(/^@/, "") === cleanIdentity
      );
      if (!found) {
        return {
          success: false,
          error: "Không tìm thấy tài khoản nào khớp với Email hoặc Tên đăng nhập này!",
        };
      }
      return { success: true, user: found };
    } catch (e) {
      return { success: false, error: "Lỗi kiểm tra tài khoản, vui lòng thử lại!" };
    }
  };

  const resetPassword = async (
    identity: string,
    newPass: string
  ): Promise<{ success: boolean; error?: string }> => {
    try {
      const cleanIdentity = identity.toLowerCase().trim().replace(/^@/, "");
      const cleanPass = newPass.trim();
      if (!cleanIdentity || !cleanPass) {
        return { success: false, error: "Vui lòng nhập mật khẩu mới!" };
      }
      try {
        const res = await fetch("/api/auth/reset-password", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ identity: cleanIdentity, newPassword: cleanPass }),
        });
        const data = await res.json();
        if (!data.success) {
          return { success: false, error: data.error || "Không thể đặt lại mật khẩu!" };
        }
      } catch (e) {}

      const usersList = getStoredUsers();
      const targetIdx = usersList.findIndex(
        (u) =>
          u.email?.trim().toLowerCase() === cleanIdentity ||
          u.username?.trim().toLowerCase().replace(/^@/, "") === cleanIdentity
      );
      if (targetIdx !== -1) {
        usersList[targetIdx].password = cleanPass;
        memoryUsersCache = usersList;
        safeSetLocalStorage("medlearn_users", JSON.stringify(usersList));
      }
      if (
        user &&
        (user.email?.toLowerCase() === cleanIdentity ||
          user.username?.toLowerCase() === cleanIdentity)
      ) {
        const updated = { ...user, password: cleanPass };
        setUser(updated);
        safeSetLocalStorage("medlearn_current_user", JSON.stringify(updated), updated.id);
      }
      return { success: true };
    } catch (e) {
      return { success: false, error: "Lỗi đặt lại mật khẩu!" };
    }
  };

  // Queued authoritative cloud push (with tombstones, specialties & optional isFullReplace)
  const queuePushUserStateToCloud = (
    uid: string,
    options?: { isFullReplace?: boolean }
  ): Promise<boolean> => {
    if (!uid || user?.isDemo) return Promise.resolve(false);

    const next = cloudWriteChain.then(async () => {
      try {
        const deletedIds = getClientDeletedIds(uid);
        let foldersToPush = memoryFoldersByUser.get(uid);
        let decksToPush = memoryDecksByUser.get(uid);

        if (!foldersToPush) {
          const foldersRaw = localStorage.getItem(`medlearn_folders_${uid}`);
          if (foldersRaw) foldersToPush = JSON.parse(foldersRaw);
        }
        if (!decksToPush) {
          const idbDecks = await idbLoadUserDecks(uid);
          if (idbDecks && idbDecks.length > 0) {
            decksToPush = idbDecks;
          } else {
            const decksRaw = localStorage.getItem(`medlearn_custom_decks_${uid}`);
            if (decksRaw) decksToPush = JSON.parse(decksRaw);
          }
        }

        const res = await fetch("/api/cloud-sync/user-data", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            userId: uid,
            email: user?.email,
            username: user?.username,
            folders: foldersToPush
              ? stripFolderTreeForCompactStorage(
                  filterClientFoldersByTombstones(foldersToPush, deletedIds)
                )
              : undefined,
            decks: decksToPush
              ? filterClientDecksByTombstones(decksToPush, deletedIds)
              : undefined,
            deletedIds,
            customSpecialties: getClientCustomSpecialties(uid),
            hiddenSpecialties: getClientHiddenSpecialties(uid),
            isFullReplace: Boolean(options?.isFullReplace),
          }),
        });
        return res.ok;
      } catch (e) {
        return false;
      }
    });

    cloudWriteChain = next.catch(() => false);
    return next;
  };

  const getRawUserCustomDecks = (): Deck[] => {
    if (typeof window === "undefined" || !user) return [];
    const deletedIds = getClientDeletedIds(user.id);
    let merged: Deck[] = [];

    try {
      // Historical aliases first (lowest priority)
      if (
        user.id === "user_tuan_le_primary" ||
        user.email?.toLowerCase() === "leanhtuan812006@gmail.com"
      ) {
        for (const aliasId of HISTORICAL_TUAN_ALIASES) {
          const memAlias = memoryDecksByUser.get(aliasId);
          if (memAlias) merged = mergeDecksSafely(merged, memAlias, deletedIds);
          const aliasStr = localStorage.getItem(`medlearn_custom_decks_${aliasId}`);
          if (aliasStr) {
            try {
              merged = mergeDecksSafely(merged, JSON.parse(aliasStr), deletedIds);
            } catch (e) {}
          }
        }
      }

      const primaryStr = localStorage.getItem(`medlearn_custom_decks_${user.id}`);
      if (primaryStr) {
        merged = mergeDecksSafely(merged, JSON.parse(primaryStr), deletedIds);
      }

      // In-memory store last (highest priority — always contains freshest edits & full >5MB decks)
      const memPrimary = memoryDecksByUser.get(user.id);
      if (memPrimary && memPrimary.length >= 0 && memoryDecksByUser.has(user.id)) {
        merged = mergeDecksSafely(merged, memPrimary, deletedIds);
      }
    } catch (e) {}

    return filterClientDecksByTombstones(merged, deletedIds);
  };

  const getUserFolders = (): FolderNode[] => {
    if (typeof window === "undefined") return [];
    try {
      if (!user) return [];
      if (user.isDemo) return MOCK_FOLDERS;

      const deletedIds = getClientDeletedIds(user.id);
      const key = `medlearn_folders_${user.id}`;
      let rawFolders: FolderNode[] = [];

      if (
        user.id === "user_tuan_le_primary" ||
        user.email?.toLowerCase() === "leanhtuan812006@gmail.com"
      ) {
        for (const aliasId of HISTORICAL_TUAN_ALIASES) {
          const memAlias = memoryFoldersByUser.get(aliasId);
          if (memAlias) rawFolders = mergeFoldersSafely(rawFolders, memAlias, deletedIds);
          const aliasStored = localStorage.getItem(`medlearn_folders_${aliasId}`);
          if (aliasStored) {
            try {
              rawFolders = mergeFoldersSafely(rawFolders, JSON.parse(aliasStored), deletedIds);
            } catch (e) {}
          }
        }
      }

      const stored = localStorage.getItem(key);
      if (stored) {
        try {
          rawFolders = mergeFoldersSafely(rawFolders, JSON.parse(stored), deletedIds);
        } catch (e) {}
      }

      if (memoryFoldersByUser.has(user.id)) {
        const memFolders = memoryFoldersByUser.get(user.id) || [];
        // If memoryFoldersByUser is authoritative (e.g. after delete/rename), use it directly over stale localStorage
        rawFolders = filterClientFoldersByTombstones(memFolders, deletedIds);
      }

      const rawDecks = getRawUserCustomDecks();
      const reconciled = reconcileLocalFoldersAndDecks(rawFolders, rawDecks, deletedIds);
      return reconciled.folders;
    } catch (e) {
      return memoryFoldersByUser.get(user?.id || "") || [];
    }
  };

  const dispatchUserSyncEvent = (uid: string, folders: FolderNode[], decks: Deck[]) => {
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("medlearn_data_synced", {
          detail: { userId: uid, folders, decks },
        })
      );
    }
  };

  const saveUserFolders = (folders: FolderNode[]): { success: boolean; error?: string } => {
    try {
      if (!user) return { success: false, error: "Vui lòng đăng nhập!" };
      if (user.isDemo) {
        return {
          success: false,
          error: "Tài khoản Mẫu ở chế độ Chỉ Xem, không thể tạo hoặc sửa đổi thư mục!",
        };
      }

      clientMutationEpoch++;
      const deletedIds = getClientDeletedIds(user.id);
      const rawDecks = getRawUserCustomDecks();
      const reconciled = persistLocalUserState(user.id, folders, rawDecks, deletedIds);

      queuePushUserStateToCloud(user.id, { isFullReplace: true });
      dispatchUserSyncEvent(user.id, reconciled.folders, reconciled.decks);

      return { success: true };
    } catch (e) {
      return { success: false, error: "Lỗi lưu thư mục!" };
    }
  };

  // RENAME / EDIT FOLDER (Name, Description, Color) WITH TIMESTAMP PERSISTENCE
  const updateUserFolder = (
    folderId: string,
    updates: { name?: string; description?: string; color?: string }
  ): { success: boolean; error?: string } => {
    try {
      if (!user) return { success: false, error: "Vui lòng đăng nhập!" };
      if (user.isDemo) {
        return {
          success: false,
          error: "Tài khoản Mẫu ở chế độ Chỉ Xem, không thể đổi tên hoặc chỉnh sửa thư mục!",
        };
      }
      if (updates.name !== undefined && !updates.name.trim()) {
        return { success: false, error: "Tên thư mục không được để trống!" };
      }

      clientMutationEpoch++;
      const nowMs = Date.now();
      const currentFolders = getUserFolders();
      let found = false;

      const updateNode = (nodes: FolderNode[]): FolderNode[] =>
        nodes.map((f) => {
          if (f.id === folderId) {
            found = true;
            return {
              ...f,
              ...(updates.name?.trim() ? { name: updates.name.trim() } : {}),
              ...(updates.description !== undefined
                ? { description: updates.description.trim() || undefined }
                : {}),
              ...(updates.color ? { color: updates.color } : {}),
              updatedAtMs: nowMs,
            };
          }
          return {
            ...f,
            children: f.children ? updateNode(f.children) : [],
          };
        });

      const updatedFolders = updateNode(currentFolders);
      if (!found) {
        return { success: false, error: "Không tìm thấy thư mục cần chỉnh sửa!" };
      }

      const deletedIds = getClientDeletedIds(user.id);
      const rawDecks = getRawUserCustomDecks();
      const reconciled = persistLocalUserState(user.id, updatedFolders, rawDecks, deletedIds);

      queuePushUserStateToCloud(user.id, { isFullReplace: true });
      dispatchUserSyncEvent(user.id, reconciled.folders, reconciled.decks);

      return { success: true };
    } catch (e) {
      return { success: false, error: "Lỗi cập nhật thông tin thư mục!" };
    }
  };

  // PERMANENTLY DELETE FOLDER (AND OPTIONALLY ALL SUBFOLDERS & DECKS INSIDE) WITH TOMBSTONES
  const deleteUserFolder = (
    folderId: string,
    deleteDecksInside: boolean = true
  ): { success: boolean; error?: string } => {
    try {
      if (!user) return { success: false, error: "Vui lòng đăng nhập!" };
      if (user.isDemo) {
        return {
          success: false,
          error: "Tài khoản Mẫu ở chế độ Chỉ Xem, không thể xóa thư mục!",
        };
      }

      clientMutationEpoch++;
      const nowMs = Date.now();
      const currentFolders = getUserFolders();
      const deletedIds = getClientDeletedIds(user.id);
      const removedDeckIds = new Set<string>();
      const removedFolderIds = new Set<string>();

      const collectAllInside = (node: FolderNode) => {
        removedFolderIds.add(node.id);
        deletedIds[node.id] = nowMs;
        if (String(node.id).startsWith("shared_folder_")) {
          const baseF = String(node.id).replace(/^shared_folder_/, "");
          deletedIds[`shared_folder_${baseF}`] = nowMs;
        }
        if (deleteDecksInside) {
          for (const d of node.decks || []) {
            if (!d?.id) continue;
            removedDeckIds.add(d.id);
            deletedIds[d.id] = nowMs;
            if (String(d.id).startsWith("shared_deck_")) {
              const baseD = String(d.id).replace(/^shared_deck_/, "");
              deletedIds[`shared_deck_${baseD}`] = nowMs;
            }
          }
        }
        for (const child of node.children || []) {
          collectAllInside(child);
        }
      };

      const filterTree = (nodes: FolderNode[]): FolderNode[] => {
        const res: FolderNode[] = [];
        for (const f of nodes) {
          if (f.id === folderId) {
            collectAllInside(f);
            continue;
          }
          res.push({
            ...f,
            children: f.children ? filterTree(f.children) : [],
          });
        }
        return res;
      };

      const nextFolders = filterTree(currentFolders);
      let nextDecks = getRawUserCustomDecks();
      if (deleteDecksInside && removedDeckIds.size > 0) {
        nextDecks = nextDecks.filter((d) => !removedDeckIds.has(d.id));
      }

      // Persist directly without auto-recreating deleted decks
      setClientDeletedIds(user.id, deletedIds);
      const reconciled = deleteDecksInside
        ? persistLocalUserState(user.id, nextFolders, nextDecks, deletedIds)
        : persistLocalUserState(user.id, nextFolders, nextDecks, deletedIds);

      // If user deleted `folder_personal_bank` or `folder_shared_inbox` with deleteDecksInside=true, ensure empty shell isn't left behind
      const finalFolders = reconciled.folders.filter((f) => !removedFolderIds.has(f.id));
      memoryFoldersByUser.set(user.id, finalFolders);
      safeSetLocalStorage(
        `medlearn_folders_${user.id}`,
        JSON.stringify(stripFolderTreeForCompactStorage(finalFolders)),
        user.id
      );

      // If any deleted folder was a shared folder, also reject matching incoming shareRequest so inbox stays clean
      if (shareRequests.length > 0) {
        const matchingReqs = shareRequests.filter((sr) => {
          const baseF = String(sr.folderData?.id || sr.folderId || "").replace(
            /^shared_folder_/,
            ""
          );
          return baseF && removedFolderIds.has(`shared_folder_${baseF}`);
        });
        if (matchingReqs.length > 0) {
          const updatedShares = shareRequests.map((sr) =>
            matchingReqs.some((m) => m.id === sr.id)
              ? { ...sr, status: "REJECTED" as const }
              : sr
          );
          setShareRequests(updatedShares);
          memorySharesByUser.set(user.id, updatedShares);
          for (const mr of matchingReqs) {
            fetch("/api/cloud-sync/share-requests", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ updateRequest: { id: mr.id, status: "REJECTED" } }),
            }).catch(() => {});
          }
        }
      }

      queuePushUserStateToCloud(user.id, { isFullReplace: true });
      dispatchUserSyncEvent(user.id, finalFolders, reconciled.decks);

      return { success: true };
    } catch (e) {
      return { success: false, error: "Lỗi xóa thư mục!" };
    }
  };

  const getUserDecks = (typeFilter?: "MCQ" | "FLASHCARD"): DeckWithFolder[] => {
    if (typeof window === "undefined" || !user) return [];

    const deletedIds = getClientDeletedIds(user.id);
    const rawCustomDecks = getRawUserCustomDecks();
    const folders = getUserFolders();

    const deckMasterMap = new Map<string, Deck>();
    for (const d of rawCustomDecks) {
      if (d && d.id && !isClientItemTombstoned(d.id, d.updatedAtMs, deletedIds)) {
        deckMasterMap.set(d.id, normalizeDeckSafe(d));
      }
    }

    // Only use non-rejected shareRequests as fallback if NOT already in deckMasterMap AND NOT tombstoned AND has actual items
    for (const req of shareRequests || []) {
      if (!req || req.status === "REJECTED") continue;
      const shareTs = req.sharedAtMs || 0;
      if (req.deckData && req.deckData.id) {
        const baseId = String(req.deckData.id).replace(/^shared_deck_/, "");
        const sharedId = `shared_deck_${baseId}`;
        if (isClientItemTombstoned(sharedId, shareTs, deletedIds)) continue;
        if (!deckMasterMap.has(sharedId)) {
          const itemLen =
            (req.deckData.questions?.length || 0) + (req.deckData.flashcards?.length || 0);
          if (itemLen > 0) {
            deckMasterMap.set(
              sharedId,
              normalizeDeckSafe({
                ...req.deckData,
                id: sharedId,
                isShared: true,
                sharedBy: req.ownerName,
                title: req.deckData.title?.includes("(Từ ")
                  ? req.deckData.title
                  : `${req.deckData.title || "Bộ đề chia sẻ"} (Từ ${req.ownerName || "Đồng nghiệp"})`,
              })
            );
          }
        }
      }
      if (req.folderData) {
        const rootBaseF = String(req.folderData.id || "").replace(/^shared_folder_/, "");
        if (isClientItemTombstoned(`shared_folder_${rootBaseF}`, shareTs, deletedIds)) continue;
        const collectFromReqFolder = (node: FolderNode) => {
          for (const d of node.decks || []) {
            if (!d || !d.id) continue;
            const baseId = String(d.id).replace(/^shared_deck_/, "");
            const sharedId = `shared_deck_${baseId}`;
            if (isClientItemTombstoned(sharedId, shareTs, deletedIds)) continue;
            if (!deckMasterMap.has(sharedId)) {
              const itemLen = (d.questions?.length || 0) + (d.flashcards?.length || 0);
              if (itemLen > 0) {
                deckMasterMap.set(
                  sharedId,
                  normalizeDeckSafe({
                    ...d,
                    id: sharedId,
                    isShared: true,
                    sharedBy: req.ownerName,
                    title: d.title?.includes("(Từ ")
                      ? d.title
                      : `${d.title || "Bộ đề chia sẻ"} (Từ ${req.ownerName || "Đồng nghiệp"})`,
                  })
                );
              }
            }
          }
          for (const child of node.children || []) {
            collectFromReqFolder(child);
          }
        };
        collectFromReqFolder(req.folderData);
      }
    }

    const collected: DeckWithFolder[] = [];
    const visitedIds = new Set<string>();

    const matchesFilter = (d: Deck) => {
      if (!typeFilter) return true;
      if (d.type === typeFilter) return true;
      if (
        typeFilter === "MCQ" &&
        Array.isArray(d.questions) &&
        d.questions.length > 0 &&
        d.type !== "FLASHCARD"
      ) {
        return true;
      }
      if (
        typeFilter === "FLASHCARD" &&
        Array.isArray(d.flashcards) &&
        d.flashcards.length > 0 &&
        d.type !== "MCQ"
      ) {
        return true;
      }
      return false;
    };

    function traverse(nodes: FolderNode[], pathPrefix: string = "") {
      for (const f of nodes) {
        if (isClientItemTombstoned(f.id, f.updatedAtMs, deletedIds)) continue;
        const currentPath = pathPrefix ? `${pathPrefix} > ${f.name}` : f.name;
        if (f.decks && f.decks.length > 0) {
          for (const rawD of f.decks) {
            if (!rawD || !rawD.id || visitedIds.has(rawD.id)) continue;
            if (isClientItemTombstoned(rawD.id, rawD.updatedAtMs, deletedIds)) continue;
            const masterDeck = deckMasterMap.get(rawD.id);
            const fullDeck = masterDeck
              ? mergeDecksSafely([rawD], [masterDeck], deletedIds)[0]
              : normalizeDeckSafe(rawD);

            if (fullDeck && matchesFilter(fullDeck)) {
              visitedIds.add(fullDeck.id);
              collected.push({
                ...fullDeck,
                folderName: currentPath,
                folderId: f.id,
                folderColor: f.color,
              });
            }
          }
        }
        if (f.children && f.children.length > 0) {
          traverse(f.children, currentPath);
        }
      }
    }
    traverse(folders);

    for (const d of deckMasterMap.values()) {
      if (
        !visitedIds.has(d.id) &&
        !isClientItemTombstoned(d.id, d.updatedAtMs, deletedIds) &&
        matchesFilter(d)
      ) {
        visitedIds.add(d.id);
        collected.push({
          ...d,
          folderName: d.id.startsWith("shared_deck_")
            ? "📥 Tài Liệu Được Chia Sẻ"
            : "📚 Ngân Hàng Bộ Đề Của Tôi",
        });
      }
    }

    if (collected.length === 0 && user.isDemo) {
      if (!typeFilter || typeFilter === "MCQ") {
        collected.push({
          id: "deck_cardio_01",
          title: "Bộ Đề MCQ Mẫu: Suy Tim & Bệnh Mạch Vành (Demo)",
          description:
            "Bộ câu hỏi mẫu phân loại theo 6 bậc Bloom về suy tim phân suất tống máu giảm và hội chứng vành cấp.",
          type: "MCQ",
          specialty: "Nội Tim Mạch",
          itemCount: MOCK_MCQ_QUESTIONS.length,
          questions: MOCK_MCQ_QUESTIONS,
          updatedAt: new Date().toISOString().split("T")[0],
          folderName: "Thư Mục Mẫu (Demo)",
        });
      }
      if (!typeFilter || typeFilter === "FLASHCARD") {
        collected.push({
          id: "deck_pharm_01",
          title: "Flashcard Cơ Chế Thuốc Tim Mạch & Cấp Cứu (Demo)",
          description:
            "Ghi nhớ cơ chế tác dụng, chỉ định & chống chỉ định các nhóm thuốc tim mạch và hồi sức cấp cứu.",
          type: "FLASHCARD",
          specialty: "Dược Lý Lâm Sàng",
          itemCount: MOCK_FLASHCARDS.length,
          flashcards: MOCK_FLASHCARDS,
          updatedAt: new Date().toISOString().split("T")[0],
          folderName: "Thư Mục Mẫu (Demo)",
        });
      }
    }

    return collected;
  };

  // Ensure any new custom specialty entered by user is persisted into their specialty catalog
  const registerSpecialtyIfCustom = (spec?: string) => {
    if (!user || user.isDemo || !spec?.trim()) return;
    const trimmed = spec.trim();
    const hidden = getClientHiddenSpecialties(user.id);
    if (hidden.some((h) => h.toLowerCase() === trimmed.toLowerCase())) {
      setClientHiddenSpecialties(
        user.id,
        hidden.filter((h) => h.toLowerCase() !== trimmed.toLowerCase())
      );
    }
    const isDefault = BASE_DEFAULT_SPECIALTIES.some(
      (s) => s.toLowerCase() === trimmed.toLowerCase()
    );
    if (!isDefault) {
      const cur = getClientCustomSpecialties(user.id);
      if (!cur.some((s) => s.toLowerCase() === trimmed.toLowerCase())) {
        setClientCustomSpecialties(user.id, [...cur, trimmed]);
      }
    }
  };

  const saveUserDeck = (
    deck: Deck,
    targetFolderId: string,
    newFolderName?: string,
    parentFolderId?: string
  ): { success: boolean; error?: string } => {
    if (!user) return { success: false, error: "Vui lòng đăng nhập!" };
    if (user.isDemo) {
      return {
        success: false,
        error: "Tài khoản Mẫu ở chế độ Chỉ Xem, không thể tạo hoặc thêm bộ đề mới!",
      };
    }

    clientMutationEpoch++;
    const nowMs = Date.now();
    const normalizedDeck = normalizeDeckSafe({
      ...deck,
      updatedAt: deck.updatedAt || new Date().toISOString().split("T")[0],
      updatedAtMs: nowMs,
    });
    registerSpecialtyIfCustom(normalizedDeck.specialty);

    const deletedIds = getClientDeletedIds(user.id);
    if (deletedIds[normalizedDeck.id]) {
      delete deletedIds[normalizedDeck.id];
      setClientDeletedIds(user.id, deletedIds);
    }

    const existingDecks = getRawUserCustomDecks();
    const mergedList = mergeDecksSafely(existingDecks, [normalizedDeck], deletedIds);
    memoryDecksByUser.set(user.id, mergedList);

    const currentFolders = getUserFolders();
    let nextFolders: FolderNode[] = currentFolders;

    if (targetFolderId === "CREATE_NEW") {
      const existingSameNameIdx =
        !parentFolderId || parentFolderId === "ROOT"
          ? currentFolders.findIndex(
              (f) =>
                newFolderName && f.name.trim().toLowerCase() === newFolderName.trim().toLowerCase()
            )
          : -1;

      if (existingSameNameIdx !== -1) {
        const updated = [...currentFolders];
        updated[existingSameNameIdx] = {
          ...updated[existingSameNameIdx],
          updatedAtMs: nowMs,
          decks: mergeDecksSafely(
            updated[existingSameNameIdx].decks || [],
            [normalizedDeck],
            deletedIds
          ),
        };
        nextFolders = updated;
      } else {
        const newFolder: FolderNode = {
          id:
            newFolderName === "📥 Tài Liệu Được Chia Sẻ" ||
            newFolderName === "Thư Mục Được Chia Sẻ"
              ? "folder_shared_inbox"
              : `folder_${nowMs}`,
          name: newFolderName || "Thư Mục Mới",
          description: `Thư mục môn học ${normalizedDeck.specialty}`,
          color: normalizedDeck.type === "MCQ" ? "#0284c7" : "#8b5cf6",
          icon: "Folder",
          decks: [normalizedDeck],
          children: [],
          createdAt: new Date().toLocaleDateString("vi-VN"),
          updatedAtMs: nowMs,
        };

        if (parentFolderId && parentFolderId !== "ROOT") {
          const insertIntoParent = (nodes: FolderNode[]): FolderNode[] =>
            nodes.map((f) => {
              if (f.id === parentFolderId) {
                return {
                  ...f,
                  updatedAtMs: nowMs,
                  children: [newFolder, ...(f.children || [])],
                };
              }
              if (f.children && f.children.length > 0) {
                return { ...f, children: insertIntoParent(f.children) };
              }
              return f;
            });
          nextFolders = insertIntoParent(currentFolders);
        } else {
          nextFolders = [newFolder, ...currentFolders];
        }
      }
    } else {
      let folderFound = false;
      const addDeckToTree = (nodes: FolderNode[]): FolderNode[] =>
        nodes.map((f) => {
          if (f.id === targetFolderId) {
            folderFound = true;
            return {
              ...f,
              updatedAtMs: nowMs,
              decks: mergeDecksSafely(f.decks || [], [normalizedDeck], deletedIds),
            };
          }
          if (f.children && f.children.length > 0) {
            return { ...f, children: addDeckToTree(f.children) };
          }
          return f;
        });
      const updated = addDeckToTree(currentFolders);
      if (!folderFound) {
        nextFolders = [
          {
            id: `folder_${nowMs}`,
            name: newFolderName || "Thư Mục Học Tập",
            color: "#0284c7",
            icon: "Folder",
            decks: [normalizedDeck],
            children: [],
            createdAt: new Date().toLocaleDateString("vi-VN"),
            updatedAtMs: nowMs,
          },
          ...currentFolders,
        ];
      } else {
        nextFolders = updated;
      }
    }

    const reconciled = persistLocalUserState(user.id, nextFolders, mergedList, deletedIds);
    queuePushUserStateToCloud(user.id, { isFullReplace: true });
    dispatchUserSyncEvent(user.id, reconciled.folders, reconciled.decks);

    return { success: true };
  };

  // PERMANENTLY DELETE DECK (WITH TOMBSTONE SO ALIASES & SHARES NEVER RESURRECT IT)
  const deleteUserDeck = (deckId: string): { success: boolean; error?: string } => {
    if (!user) return { success: false, error: "Vui lòng đăng nhập!" };
    if (user.isDemo) {
      return { success: false, error: "Tài khoản Mẫu ở chế độ Chỉ Xem, không thể xóa bộ đề!" };
    }

    clientMutationEpoch++;
    const nowMs = Date.now();
    const deletedIds = getClientDeletedIds(user.id);
    deletedIds[deckId] = nowMs;

    const baseId = String(deckId).replace(/^shared_deck_/, "");
    if (String(deckId).startsWith("shared_deck_")) {
      deletedIds[`shared_deck_${baseId}`] = nowMs;
    }

    const currentFolders = getUserFolders();
    const removeDeckFromHierarchy = (nodes: FolderNode[]): FolderNode[] =>
      nodes.map((f) => ({
        ...f,
        decks: (f.decks || []).filter((d) => d.id !== deckId),
        children: f.children ? removeDeckFromHierarchy(f.children) : [],
      }));

    const updatedFolders = removeDeckFromHierarchy(currentFolders);
    const updatedDecks = getRawUserCustomDecks().filter((d) => d.id !== deckId);

    // Clear any saved paused quiz session for this deleted deck
    try {
      localStorage.removeItem(`medlearn_quiz_paused_${user.id}_${deckId}`);
    } catch (e) {}

    // If it was a shared deck, also mark matching share request REJECTED so inbox doesn't re-offer it
    if (String(deckId).startsWith("shared_deck_") && shareRequests.length > 0) {
      const matching = shareRequests.filter((sr) => {
        const srBase = String(sr.deckData?.id || "").replace(/^shared_deck_/, "");
        return srBase && srBase === baseId;
      });
      if (matching.length > 0) {
        const nextShares = shareRequests.map((sr) =>
          matching.some((m) => m.id === sr.id) ? { ...sr, status: "REJECTED" as const } : sr
        );
        setShareRequests(nextShares);
        memorySharesByUser.set(user.id, nextShares);
        for (const mr of matching) {
          fetch("/api/cloud-sync/share-requests", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ updateRequest: { id: mr.id, status: "REJECTED" } }),
          }).catch(() => {});
        }
      }
    }

    const reconciled = persistLocalUserState(user.id, updatedFolders, updatedDecks, deletedIds);
    queuePushUserStateToCloud(user.id, { isFullReplace: true });
    dispatchUserSyncEvent(user.id, reconciled.folders, reconciled.decks);

    return { success: true };
  };

  // Helper to apply an arbitrary deck transformer across custom decks & folder tree atomically
  const mutateExistingDeck = (
    deckId: string,
    transform: (deck: Deck) => Deck
  ): { success: boolean; error?: string; updatedDeck?: Deck; folderName?: string } => {
    if (!user) return { success: false, error: "Vui lòng đăng nhập!" };
    if (user.isDemo) {
      return {
        success: false,
        error: "Tài khoản Mẫu ở chế độ Chỉ Xem, không thể chỉnh sửa bộ đề!",
      };
    }

    clientMutationEpoch++;
    const nowMs = Date.now();
    const todayStr = new Date().toISOString().split("T")[0];
    const baseTarget = String(deckId).replace(/^shared_deck_/, "");

    const isTargetDeck = (d: Deck) =>
      d.id === deckId ||
      (String(deckId).startsWith("shared_deck_") && d.id === `shared_deck_${baseTarget}`);

    let foundDeck: Deck | null = null;
    let foundFolderName = "Cây Thư Mục";

    const currentDecks = getRawUserCustomDecks();
    const updatedDecks = currentDecks.map((d) => {
      if (isTargetDeck(d)) {
        const next = normalizeDeckSafe({
          ...transform(d),
          updatedAt: todayStr,
          updatedAtMs: nowMs,
        });
        foundDeck = next;
        return next;
      }
      return d;
    });

    const currentFolders = getUserFolders();
    const updateInTree = (nodes: FolderNode[], pathPrefix = ""): FolderNode[] =>
      nodes.map((f) => {
        const currentPath = pathPrefix ? `${pathPrefix} / ${f.name}` : f.name;
        const nextFolderDecks = (f.decks || []).map((d) => {
          if (isTargetDeck(d)) {
            const source = foundDeck || transform(d);
            const next = normalizeDeckSafe({
              ...source,
              updatedAt: todayStr,
              updatedAtMs: nowMs,
            });
            if (!foundDeck) foundDeck = next;
            foundFolderName = currentPath;
            return next;
          }
          return d;
        });
        return {
          ...f,
          decks: nextFolderDecks,
          children: f.children ? updateInTree(f.children, currentPath) : [],
        };
      });

    const updatedFolders = updateInTree(currentFolders);

    if (!foundDeck) {
      return { success: false, error: "Không tìm thấy bộ đề cần cập nhật!" };
    }

    const finalDecks = updatedDecks.some((d) => isTargetDeck(d))
      ? updatedDecks
      : [...updatedDecks, foundDeck];

    const deletedIds = getClientDeletedIds(user.id);
    const reconciled = persistLocalUserState(user.id, updatedFolders, finalDecks, deletedIds);
    queuePushUserStateToCloud(user.id, { isFullReplace: true });
    dispatchUserSyncEvent(user.id, reconciled.folders, reconciled.decks);

    return { success: true, updatedDeck: foundDeck, folderName: foundFolderName };
  };

  const appendItemsToExistingDeck = (
    deckId: string,
    newQuestions?: MCQQuestion[],
    newFlashcards?: FlashcardItem[]
  ): { success: boolean; error?: string; updatedDeck?: Deck; folderName?: string } => {
    return mutateExistingDeck(deckId, (d) => {
      const updatedQuestions =
        newQuestions && newQuestions.length > 0
          ? [...(d.questions || []), ...newQuestions]
          : d.questions;
      const updatedCards =
        newFlashcards && newFlashcards.length > 0
          ? [...(d.flashcards || []), ...newFlashcards]
          : d.flashcards;
      return {
        ...d,
        questions: updatedQuestions,
        flashcards: updatedCards,
        itemCount:
          d.type === "FLASHCARD" ? updatedCards?.length || 0 : updatedQuestions?.length || 0,
      };
    });
  };

  const updateUserDeck = (
    deckId: string,
    updates: { title?: string; specialty?: string; description?: string }
  ): { success: boolean; error?: string; updatedDeck?: Deck } => {
    if (updates.specialty?.trim()) {
      registerSpecialtyIfCustom(updates.specialty.trim());
    }
    const res = mutateExistingDeck(deckId, (d) => ({
      ...d,
      ...(updates.title?.trim() ? { title: updates.title.trim() } : {}),
      ...(updates.specialty?.trim() ? { specialty: updates.specialty.trim() } : {}),
      ...(updates.description !== undefined ? { description: updates.description.trim() } : {}),
    }));
    return { success: res.success, error: res.error, updatedDeck: res.updatedDeck };
  };

  // INDIVIDUAL MCQ QUESTION EDIT & DELETE (PERSISTED TO CLOUD)
  const updateDeckQuestion = (
    deckId: string,
    questionId: string,
    updatedQuestion: MCQQuestion
  ): { success: boolean; error?: string; updatedDeck?: Deck } => {
    const res = mutateExistingDeck(deckId, (d) => {
      const nextQuestions = (d.questions || []).map((q) =>
        q.id === questionId ? { ...q, ...updatedQuestion, id: questionId } : q
      );
      return {
        ...d,
        questions: nextQuestions,
        itemCount: nextQuestions.length,
      };
    });
    return { success: res.success, error: res.error, updatedDeck: res.updatedDeck };
  };

  const deleteDeckQuestion = (
    deckId: string,
    questionId: string
  ): { success: boolean; error?: string; updatedDeck?: Deck } => {
    const res = mutateExistingDeck(deckId, (d) => {
      const nextQuestions = (d.questions || []).filter((q) => q.id !== questionId);
      return {
        ...d,
        questions: nextQuestions,
        itemCount: nextQuestions.length,
        _allowEmptyItems: nextQuestions.length === 0,
      } as Deck;
    });
    return { success: res.success, error: res.error, updatedDeck: res.updatedDeck };
  };

  // INDIVIDUAL FLASHCARD EDIT & DELETE (PERSISTED TO CLOUD)
  const updateDeckFlashcard = (
    deckId: string,
    cardId: string,
    updatedCard: FlashcardItem
  ): { success: boolean; error?: string; updatedDeck?: Deck } => {
    const res = mutateExistingDeck(deckId, (d) => {
      const nextCards = (d.flashcards || []).map((c) =>
        c.id === cardId ? { ...c, ...updatedCard, id: cardId } : c
      );
      return {
        ...d,
        flashcards: nextCards,
        itemCount: nextCards.length,
      };
    });
    return { success: res.success, error: res.error, updatedDeck: res.updatedDeck };
  };

  const deleteDeckFlashcard = (
    deckId: string,
    cardId: string
  ): { success: boolean; error?: string; updatedDeck?: Deck } => {
    const res = mutateExistingDeck(deckId, (d) => {
      const nextCards = (d.flashcards || []).filter((c) => c.id !== cardId);
      return {
        ...d,
        flashcards: nextCards,
        itemCount: nextCards.length,
        _allowEmptyItems: nextCards.length === 0,
      } as Deck;
    });
    return { success: res.success, error: res.error, updatedDeck: res.updatedDeck };
  };

  // ============================================================================
  // DYNAMIC MEDICAL SPECIALTIES CATALOG (ADD / RENAME / DELETE / RESET)
  // ============================================================================
  const getUserSpecialties = (includeAllOption: boolean = false): string[] => {
    const uid = user?.id || "";
    const hiddenSet = new Set(
      (uid && !user?.isDemo ? getClientHiddenSpecialties(uid) : []).map((s) =>
        s.trim().toLowerCase()
      )
    );
    const customList = uid && !user?.isDemo ? getClientCustomSpecialties(uid) : [];

    const seenLower = new Set<string>();
    const result: string[] = [];

    const pushUnique = (s?: string) => {
      const clean = String(s || "").trim();
      if (!clean || clean === "Tất cả chuyên khoa") return;
      const lower = clean.toLowerCase();
      if (hiddenSet.has(lower) || seenLower.has(lower)) return;
      seenLower.add(lower);
      result.push(clean);
    };

    // Custom user-preferred casing first or default first? Default first, except if user explicitly customized casing in customList
    const customCasingMap = new Map<string, string>();
    for (const cs of customList) {
      if (cs?.trim()) customCasingMap.set(cs.trim().toLowerCase(), cs.trim());
    }

    for (const defSpec of BASE_DEFAULT_SPECIALTIES) {
      const override = customCasingMap.get(defSpec.toLowerCase()) || defSpec;
      pushUnique(override);
    }

    for (const cs of customList) {
      pushUnique(cs);
    }

    // Also include any specialties currently used by the user's decks so every deck can ALWAYS be filtered!
    if (user && !user.isDemo) {
      const rawDecks = getRawUserCustomDecks();
      for (const d of rawDecks) {
        if (d?.specialty) {
          const override = customCasingMap.get(d.specialty.trim().toLowerCase()) || d.specialty;
          pushUnique(override);
        }
      }
    }

    if (result.length === 0) {
      result.push("Y Khoa Tổng Quát");
    }

    return includeAllOption ? ["Tất cả chuyên khoa", ...result] : result;
  };

  const addUserSpecialty = (
    name: string
  ): { success: boolean; error?: string; specialties?: string[] } => {
    if (!user) return { success: false, error: "Vui lòng đăng nhập!" };
    if (user.isDemo) {
      return {
        success: false,
        error: "Tài khoản Mẫu ở chế độ Chỉ Xem, không thể thêm chuyên khoa mới!",
      };
    }
    const clean = name.trim();
    if (!clean || clean === "Tất cả chuyên khoa") {
      return { success: false, error: "Vui lòng nhập tên chuyên khoa hợp lệ!" };
    }

    clientMutationEpoch++;
    const hidden = getClientHiddenSpecialties(user.id).filter(
      (h) => h.toLowerCase() !== clean.toLowerCase()
    );
    setClientHiddenSpecialties(user.id, hidden);

    const custom = getClientCustomSpecialties(user.id);
    const filteredCustom = custom.filter((c) => c.toLowerCase() !== clean.toLowerCase());
    setClientCustomSpecialties(user.id, [...filteredCustom, clean]);

    queuePushUserStateToCloud(user.id);
    dispatchUserSyncEvent(user.id, getUserFolders(), getRawUserCustomDecks());

    return { success: true, specialties: getUserSpecialties(false) };
  };

  const renameUserSpecialty = (
    oldName: string,
    newName: string,
    updateDecks: boolean = true
  ): { success: boolean; error?: string; updatedCount?: number } => {
    if (!user) return { success: false, error: "Vui lòng đăng nhập!" };
    if (user.isDemo) {
      return {
        success: false,
        error: "Tài khoản Mẫu ở chế độ Chỉ Xem, không thể chỉnh sửa chuyên khoa!",
      };
    }
    const cleanOld = oldName.trim();
    const cleanNew = newName.trim();
    if (!cleanOld || !cleanNew || cleanNew === "Tất cả chuyên khoa") {
      return { success: false, error: "Tên chuyên khoa mới không hợp lệ!" };
    }

    clientMutationEpoch++;
    const nowMs = Date.now();
    const todayStr = new Date().toISOString().split("T")[0];

    // If oldName was one of the default specialties and is renamed to a different name, hide old default
    if (
      cleanOld.toLowerCase() !== cleanNew.toLowerCase() &&
      BASE_DEFAULT_SPECIALTIES.some((s) => s.toLowerCase() === cleanOld.toLowerCase())
    ) {
      const hidden = getClientHiddenSpecialties(user.id);
      if (!hidden.some((h) => h.toLowerCase() === cleanOld.toLowerCase())) {
        setClientHiddenSpecialties(user.id, [...hidden, cleanOld]);
      }
    }

    // Unhide newName if it was previously hidden
    const nextHidden = getClientHiddenSpecialties(user.id).filter(
      (h) => h.toLowerCase() !== cleanNew.toLowerCase()
    );
    setClientHiddenSpecialties(user.id, nextHidden);

    const nextCustom = getClientCustomSpecialties(user.id)
      .filter(
        (c) =>
          c.toLowerCase() !== cleanOld.toLowerCase() &&
          c.toLowerCase() !== cleanNew.toLowerCase()
      )
      .concat([cleanNew]);
    setClientCustomSpecialties(user.id, nextCustom);

    let updatedCount = 0;
    let currentDecks = getRawUserCustomDecks();
    let currentFolders = getUserFolders();

    if (updateDecks) {
      currentDecks = currentDecks.map((d) => {
        if ((d.specialty || "").trim().toLowerCase() === cleanOld.toLowerCase()) {
          updatedCount++;
          return {
            ...d,
            specialty: cleanNew,
            updatedAt: todayStr,
            updatedAtMs: nowMs,
          };
        }
        return d;
      });

      const renameInTree = (nodes: FolderNode[]): FolderNode[] =>
        nodes.map((f) => ({
          ...f,
          decks: (f.decks || []).map((d) =>
            (d.specialty || "").trim().toLowerCase() === cleanOld.toLowerCase()
              ? { ...d, specialty: cleanNew, updatedAt: todayStr, updatedAtMs: nowMs }
              : d
          ),
          children: f.children ? renameInTree(f.children) : [],
        }));
      currentFolders = renameInTree(currentFolders);
    }

    const deletedIds = getClientDeletedIds(user.id);
    const reconciled = persistLocalUserState(user.id, currentFolders, currentDecks, deletedIds);
    queuePushUserStateToCloud(user.id, { isFullReplace: true });
    dispatchUserSyncEvent(user.id, reconciled.folders, reconciled.decks);

    return { success: true, updatedCount };
  };

  const deleteUserSpecialty = (
    name: string,
    fallbackSpecialty?: string
  ): { success: boolean; error?: string } => {
    if (!user) return { success: false, error: "Vui lòng đăng nhập!" };
    if (user.isDemo) {
      return {
        success: false,
        error: "Tài khoản Mẫu ở chế độ Chỉ Xem, không thể xóa chuyên khoa!",
      };
    }
    const clean = name.trim();
    if (!clean) return { success: false, error: "Chuyên khoa không hợp lệ!" };

    const allCurrent = getUserSpecialties(false);
    if (allCurrent.length <= 1) {
      return {
        success: false,
        error: "Hệ thống cần giữ lại ít nhất 1 chuyên khoa để phân loại bộ đề!",
      };
    }

    clientMutationEpoch++;
    const nowMs = Date.now();
    const todayStr = new Date().toISOString().split("T")[0];

    const nextCustom = getClientCustomSpecialties(user.id).filter(
      (c) => c.toLowerCase() !== clean.toLowerCase()
    );
    setClientCustomSpecialties(user.id, nextCustom);

    const hidden = getClientHiddenSpecialties(user.id);
    if (!hidden.some((h) => h.toLowerCase() === clean.toLowerCase())) {
      setClientHiddenSpecialties(user.id, [...hidden, clean]);
    }

    let currentDecks = getRawUserCustomDecks();
    let currentFolders = getUserFolders();

    const replacement =
      fallbackSpecialty?.trim() ||
      allCurrent.find((s) => s.toLowerCase() !== clean.toLowerCase()) ||
      "Y Khoa Tổng Quát";

    // Reassign any decks that used the deleted specialty so they remain filterable
    let modifiedDecks = false;
    currentDecks = currentDecks.map((d) => {
      if ((d.specialty || "").trim().toLowerCase() === clean.toLowerCase()) {
        modifiedDecks = true;
        return { ...d, specialty: replacement, updatedAt: todayStr, updatedAtMs: nowMs };
      }
      return d;
    });

    if (modifiedDecks) {
      const reassignTree = (nodes: FolderNode[]): FolderNode[] =>
        nodes.map((f) => ({
          ...f,
          decks: (f.decks || []).map((d) =>
            (d.specialty || "").trim().toLowerCase() === clean.toLowerCase()
              ? { ...d, specialty: replacement, updatedAt: todayStr, updatedAtMs: nowMs }
              : d
          ),
          children: f.children ? reassignTree(f.children) : [],
        }));
      currentFolders = reassignTree(currentFolders);
    }

    const deletedIds = getClientDeletedIds(user.id);
    const reconciled = persistLocalUserState(user.id, currentFolders, currentDecks, deletedIds);
    queuePushUserStateToCloud(user.id, { isFullReplace: true });
    dispatchUserSyncEvent(user.id, reconciled.folders, reconciled.decks);

    return { success: true };
  };

  const resetDefaultSpecialties = (): { success: boolean } => {
    if (!user || user.isDemo) return { success: false };
    clientMutationEpoch++;
    setClientHiddenSpecialties(user.id, []);
    queuePushUserStateToCloud(user.id);
    dispatchUserSyncEvent(user.id, getUserFolders(), getRawUserCustomDecks());
    return { success: true };
  };

  // ============================================================================
  // ATOMIC MULTI-USER DOCUMENT SHARING (1 OR MULTIPLE RECIPIENTS AT ONCE)
  // ============================================================================
  const sendMultiShareRequests = async (
    item: FolderNode | Deck,
    targets: string[],
    itemType: "FOLDER" | "DECK" = "FOLDER"
  ): Promise<{
    success: boolean;
    deliveredCount: number;
    deliveredNames: string[];
    failedTargets: string[];
    error?: string;
  }> => {
    try {
      if (!user) {
        return {
          success: false,
          deliveredCount: 0,
          deliveredNames: [],
          failedTargets: [],
          error: "Vui lòng đăng nhập!",
        };
      }
      if (user.isDemo) {
        return {
          success: false,
          deliveredCount: 0,
          deliveredNames: [],
          failedTargets: [],
          error: "Tài khoản Mẫu ở chế độ Chỉ Xem, không thể chia sẻ tài liệu!",
        };
      }

      const rawCleanTargets = Array.from(
        new Set(
          (targets || [])
            .flatMap((t) => String(t || "").split(/[,;\n]+/))
            .map((t) => t.trim())
            .filter(Boolean)
        )
      );

      if (rawCleanTargets.length === 0) {
        return {
          success: false,
          deliveredCount: 0,
          deliveredNames: [],
          failedTargets: [],
          error: "Vui lòng chọn hoặc nhập ít nhất một người nhận!",
        };
      }

      // 1. Fetch fresh registered users from Cloud so newly created accounts are always found
      const usersList = await syncUsersWithCloud(true);

      // 2. Deeply hydrate the shared Deck or Folder (recursively across all subfolders!)
      const allMyDecks = getUserDecks();
      const rawMyDecks = getRawUserCustomDecks();
      const myDeckMap = new Map<string, Deck>();
      for (const d of [...rawMyDecks, ...allMyDecks]) {
        if (d && d.id) {
          const norm = normalizeDeckSafe(d);
          const prev = myDeckMap.get(d.id);
          const best = prev ? mergeDecksSafely([prev], [norm])[0] : norm;
          myDeckMap.set(d.id, best);
          const strippedId = String(d.id).replace(/^shared_deck_/, "");
          const prevStripped = myDeckMap.get(strippedId);
          myDeckMap.set(
            strippedId,
            prevStripped ? mergeDecksSafely([prevStripped], [best])[0] : best
          );
        }
      }

      const isDeck = itemType === "DECK";
      let folderItem: FolderNode | undefined = undefined;
      let deckItem: Deck | undefined = undefined;

      if (isDeck) {
        const rawDeck = item as Deck;
        const fromMap =
          myDeckMap.get(rawDeck.id) ||
          myDeckMap.get(String(rawDeck.id).replace(/^shared_deck_/, ""));
        deckItem = fromMap ? mergeDecksSafely([rawDeck], [fromMap])[0] : normalizeDeckSafe(rawDeck);
      } else {
        // Also look up live folder from getUserFolders() so latest renamed folder/subfolders/decks are included
        const rawFolder = item as FolderNode;
        const findLiveFolder = (nodes: FolderNode[]): FolderNode | null => {
          for (const n of nodes) {
            if (n.id === rawFolder.id) return n;
            if (n.children?.length) {
              const sub = findLiveFolder(n.children);
              if (sub) return sub;
            }
          }
          return null;
        };
        const sourceFolder = findLiveFolder(getUserFolders()) || rawFolder;

        const hydrateFolderRecursive = (node: FolderNode): FolderNode => {
          const hydratedDecks = Array.isArray(node.decks)
            ? node.decks.map((d) => {
                const fromMap =
                  myDeckMap.get(d.id) || myDeckMap.get(String(d.id).replace(/^shared_deck_/, ""));
                return fromMap ? mergeDecksSafely([d], [fromMap])[0] : normalizeDeckSafe(d);
              })
            : [];
          const hydratedChildren = Array.isArray(node.children)
            ? node.children.map((c) => hydrateFolderRecursive(c))
            : [];
          return {
            ...node,
            decks: hydratedDecks,
            children: hydratedChildren,
          };
        };
        folderItem = hydrateFolderRecursive(sourceFolder);
      }

      // 3. Build share requests for each target recipient (prioritizing exact ID / Email / Username)
      const nowMs = Date.now();
      const batchRequests: FolderShareRequest[] = [];
      const selfTargets: string[] = [];

      for (const rawTarget of rawCleanTargets) {
        const cleanTarget = rawTarget.toLowerCase().trim().replace(/^@/, "");
        const cleanTargetPlain = stripVietnameseAccentsClient(cleanTarget);

        // Pass 1: exact ID, Email, or Username
        let targetUserObj = usersList.find((u) => {
          if (!u || u.isDemo) return false;
          const uEmail = u.email?.toLowerCase().trim();
          const uUser = u.username?.toLowerCase().trim().replace(/^@/, "");
          return u.id === rawTarget.trim() || uEmail === cleanTarget || uUser === cleanTarget;
        });

        // Pass 2: Email prefix or Display Name fallback
        if (!targetUserObj) {
          targetUserObj = usersList.find((u) => {
            if (!u || u.isDemo) return false;
            const uEmail = u.email?.toLowerCase().trim();
            const uEmailPrefix = uEmail ? uEmail.split("@")[0] : "";
            const uName = u.name?.toLowerCase().trim();
            const uNamePlain = stripVietnameseAccentsClient(u.name || "");
            return (
              (uEmailPrefix && uEmailPrefix === cleanTarget) ||
              uName === cleanTarget ||
              (uNamePlain && uNamePlain === cleanTargetPlain)
            );
          });
        }

        const isSelf =
          (targetUserObj &&
            (targetUserObj.id === user.id ||
              (targetUserObj.email &&
                user.email &&
                targetUserObj.email.toLowerCase().trim() === user.email.toLowerCase().trim()))) ||
          (!targetUserObj &&
            (cleanTarget === user.email?.toLowerCase().trim() ||
              cleanTarget === user.username?.toLowerCase().trim().replace(/^@/, "")));

        if (isSelf) {
          selfTargets.push(rawTarget);
          continue;
        }

        const resolvedRecipientEmail =
          targetUserObj?.email?.toLowerCase().trim() ||
          (cleanTarget.includes("@") ? cleanTarget : undefined);
        const resolvedRecipientUsername =
          targetUserObj?.username?.toLowerCase().trim() ||
          (!cleanTarget.includes("@") ? cleanTarget : undefined);
        const resolvedIdentity =
          resolvedRecipientEmail || resolvedRecipientUsername || cleanTarget;

        batchRequests.push({
          id: `req_${nowMs}_${Math.random().toString(36).slice(2, 7)}`,
          folderId: folderItem?.id || "",
          folderName: folderItem?.name || deckItem?.title || "Tài Liệu Y Khoa",
          folderData: folderItem,
          deckData: deckItem,
          deckTitle: deckItem?.title,
          itemType,
          ownerId: user.id,
          ownerName: user.name,
          ownerEmail: user.email,
          ownerSchool: user.medicalSchool,
          recipientIdentity: resolvedIdentity,
          recipientEmail: resolvedRecipientEmail,
          recipientUsername: resolvedRecipientUsername,
          recipientName: targetUserObj?.name,
          targetUsernameOrEmail: resolvedIdentity,
          recipientId: targetUserObj?.id,
          status: "PENDING",
          createdAt: new Date().toLocaleDateString("vi-VN"),
          sharedAtMs: nowMs,
        });
      }

      if (batchRequests.length === 0) {
        return {
          success: false,
          deliveredCount: 0,
          deliveredNames: [],
          failedTargets: selfTargets,
          error:
            selfTargets.length > 0
              ? "Bạn không thể tự chia sẻ tài liệu cho chính tài khoản đang đăng nhập của mình!"
              : "Không tìm thấy người nhận hợp lệ!",
        };
      }

      // 4. Send atomic batch share request + sender's latest decks/folders in ONE Cloud transaction
      const senderFolders = stripFolderTreeForCompactStorage(getUserFolders());
      const senderDecks = deckItem
        ? [deckItem]
        : folderItem
        ? (() => {
            const acc: Deck[] = [];
            const walk = (n: FolderNode) => {
              for (const dk of n.decks || []) acc.push(dk);
              for (const ch of n.children || []) walk(ch);
            };
            walk(folderItem);
            return acc;
          })()
        : [];

      const res = await fetch("/api/cloud-sync/share-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          shareRequests: batchRequests,
          senderSync: {
            userId: user.id,
            email: user.email,
            username: user.username,
            folders: senderFolders,
            decks: senderDecks,
            deletedIds: getClientDeletedIds(user.id),
          },
        }),
      });

      const resData = await res.json().catch(() => ({}));
      if (!res.ok || resData.success === false) {
        return {
          success: false,
          deliveredCount: 0,
          deliveredNames: [],
          failedTargets: resData.failedTargets || rawCleanTargets,
          error: resData.error || "Không thể gửi lời mời chia sẻ lên đám mây, vui lòng thử lại!",
        };
      }

      const deliveredList: Array<any> = Array.isArray(resData.deliveredRecipients)
        ? resData.deliveredRecipients
        : batchRequests;
      const deliveredNames = deliveredList.map(
        (r) => r.recipientName || r.recipientEmail || r.recipientUsername || "Người nhận"
      );

      // Refresh sender's outgoing share history immediately
      syncShareRequestsFromCloud(user, true).then((sRes) => {
        if (sRes) {
          setShareRequests(sRes.incoming);
          setSentShareRequests(sRes.sent);
        }
      });

      return {
        success: true,
        deliveredCount: deliveredList.length,
        deliveredNames,
        failedTargets: Array.isArray(resData.failedTargets) ? resData.failedTargets : [],
      };
    } catch (e) {
      return {
        success: false,
        deliveredCount: 0,
        deliveredNames: [],
        failedTargets: [],
        error: "Lỗi kết nối khi gửi yêu cầu chia sẻ!",
      };
    }
  };

  const sendShareRequest = async (
    item: FolderNode | Deck,
    target: string,
    itemType: "FOLDER" | "DECK" = "FOLDER"
  ): Promise<{ success: boolean; error?: string }> => {
    const res = await sendMultiShareRequests(item, [target], itemType);
    if (!res.success) {
      return { success: false, error: res.error };
    }
    return { success: true };
  };

  const respondShareRequest = async (
    requestId: string,
    accept: boolean,
    targetFolderId?: string
  ): Promise<{ success: boolean; error?: string }> => {
    try {
      if (!user) return { success: false, error: "Vui lòng đăng nhập!" };
      if (user.isDemo) {
        return {
          success: false,
          error: "Tài khoản Mẫu ở chế độ Chỉ Xem, không thể nhận tài liệu chia sẻ!",
        };
      }

      const scopedKey = `medlearn_share_requests_${user.id}`;
      let list: FolderShareRequest[] = [...(shareRequests || memorySharesByUser.get(user.id) || [])];

      if (list.length === 0) {
        const rawScoped = localStorage.getItem(scopedKey);
        if (rawScoped) {
          try {
            list = JSON.parse(rawScoped);
          } catch (e) {}
        }
      }

      let reqIndex = list.findIndex((r) => r.id === requestId);
      if (reqIndex === -1) {
        const freshRes = await syncShareRequestsFromCloud(user, true);
        if (freshRes) {
          list = freshRes.incoming;
          reqIndex = list.findIndex((r) => r.id === requestId);
        }
      }

      if (reqIndex === -1) {
        return { success: false, error: "Yêu cầu không tồn tại hoặc đã được xử lý!" };
      }

      const req = {
        ...list[reqIndex],
        status: (accept ? "ACCEPTED" : "REJECTED") as "ACCEPTED" | "REJECTED",
      };
      list[reqIndex] = req;

      memorySharesByUser.set(user.id, list);
      safeSetLocalStorage(
        scopedKey,
        JSON.stringify(list.map(stripShareRequestForCompactStorage)),
        user.id
      );
      setShareRequests(list);

      // Update status on Cloud Gist FIRST (atomically updates recipient's cloud bundle)
      try {
        await fetch("/api/cloud-sync/share-requests", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ updateRequest: { id: requestId, status: req.status } }),
        });
      } catch (e) {}

      if (accept) {
        const deletedIds = getClientDeletedIds(user.id);
        if (req.itemType === "DECK" && req.deckData?.id) {
          const baseDeckId = String(req.deckData.id).replace(/^shared_deck_/, "");
          delete deletedIds[`shared_deck_${baseDeckId}`];
        } else if (req.folderData?.id || req.folderId) {
          const baseFolderId = String(req.folderData?.id || req.folderId).replace(
            /^shared_folder_/,
            ""
          );
          delete deletedIds[`shared_folder_${baseFolderId}`];
        }
        setClientDeletedIds(user.id, deletedIds);

        if (req.itemType === "DECK" && req.deckData && targetFolderId) {
          const baseDeckId = String(req.deckData.id).replace(/^shared_deck_/, "");
          const sharedDeckId = `shared_deck_${baseDeckId}`;
          const baseTitle = String(req.deckData.title || "Bộ Đề Chia Sẻ").replace(
            /\s*\(Từ [^)]+\)\s*$/,
            ""
          );
          const sharedDeckCopy: Deck = normalizeDeckSafe({
            ...req.deckData,
            id: sharedDeckId,
            isShared: true,
            sharedBy: req.ownerName,
            title: `${baseTitle} (Từ ${req.ownerName})`,
            updatedAt: new Date().toISOString().split("T")[0],
            updatedAtMs: Date.now(),
          });
          saveUserDeck(sharedDeckCopy, targetFolderId, "📥 Tài Liệu Được Chia Sẻ");
        } else {
          integrateShareRequestsIntoLocalData(user.id, [req]);
          await syncUserDataFromCloud(user.id, user.email, user.username, true);
        }
      } else {
        if (req.itemType === "DECK" && req.deckData?.id) {
          const baseDeckId = String(req.deckData.id).replace(/^shared_deck_/, "");
          deleteUserDeck(`shared_deck_${baseDeckId}`);
        } else if (req.folderData?.id || req.folderId) {
          const baseFolderId = String(req.folderData?.id || req.folderId).replace(
            /^shared_folder_/,
            ""
          );
          deleteUserFolder(`shared_folder_${baseFolderId}`, true);
        }
      }

      dispatchUserSyncEvent(user.id, getUserFolders(), getRawUserCustomDecks());
      return { success: true };
    } catch (e) {
      return { success: false, error: "Lỗi xử lý phản hồi chia sẻ!" };
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: !!user,
        isLoading,
        login,
        register,
        logout,
        updateUserProfile,
        checkInDaily,
        recordQuizSubmission,
        getLeaderboard,
        verifyAccountExists,
        resetPassword,
        shareRequests,
        sentShareRequests,
        sendShareRequest,
        sendMultiShareRequests,
        respondShareRequest,
        getUserFolders,
        saveUserFolders,
        updateUserFolder,
        deleteUserFolder,
        getUserDecks,
        saveUserDeck,
        deleteUserDeck,
        appendItemsToExistingDeck,
        updateUserDeck,
        updateDeckQuestion,
        deleteDeckQuestion,
        updateDeckFlashcard,
        deleteDeckFlashcard,
        getUserSpecialties,
        addUserSpecialty,
        renameUserSpecialty,
        deleteUserSpecialty,
        resetDefaultSpecialties,
        refreshShareRequests,
        syncCloudData,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
