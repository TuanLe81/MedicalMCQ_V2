"use client";

import React, { createContext, useContext, useState, useEffect } from "react";
import { UserProfile, BloomLevel, FolderShareRequest, FolderNode, LeaderboardEntry, BloomScoreMatrix, Deck, MCQQuestion, FlashcardItem } from "@/types";
import { MOCK_USER, MOCK_FOLDERS, MOCK_MCQ_QUESTIONS, MOCK_FLASHCARDS } from "@/lib/mock-data";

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
  // Daily Attendance & Streak System
  checkInDaily: () => { success: boolean; newStreak?: number; message?: string; alreadyCheckedIn?: boolean };
  // Quiz Score Recording & Real-time Bloom update
  recordQuizSubmission: (correctCount: number, totalCount: number, bloomMatrix: BloomScoreMatrix) => void;
  // Leaderboard
  getLeaderboard: () => LeaderboardEntry[];
  // Forgot / Reset Password
  verifyAccountExists: (identity: string) => Promise<{ success: boolean; user?: UserProfile; error?: string }>;
  resetPassword: (identity: string, newPass: string) => Promise<{ success: boolean; error?: string }>;
  // Folder & Deck Sharing System
  shareRequests: FolderShareRequest[];
  sendShareRequest: (
    item: FolderNode | Deck,
    target: string,
    itemType?: "FOLDER" | "DECK"
  ) => Promise<{ success: boolean; error?: string }>;
  respondShareRequest: (
    requestId: string,
    accept: boolean,
    targetFolderId?: string
  ) => Promise<{ success: boolean; error?: string }>;
  getUserFolders: () => FolderNode[];
  saveUserFolders: (folders: FolderNode[]) => { success: boolean; error?: string };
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
  refreshShareRequests: () => Promise<FolderShareRequest[]>;
  syncCloudData: () => Promise<void>;
}

// Initial clean Bloom taxonomy stats starting from 0
const initialCleanBloomStats: Record<BloomLevel, { total: number; correct: number; percentage: number }> = {
  REMEMBERING: { total: 0, correct: 0, percentage: 0 },
  UNDERSTANDING: { total: 0, correct: 0, percentage: 0 },
  APPLYING: { total: 0, correct: 0, percentage: 0 },
  ANALYZING: { total: 0, correct: 0, percentage: 0 },
  EVALUATING: { total: 0, correct: 0, percentage: 0 },
  CREATING: { total: 0, correct: 0, percentage: 0 },
};

// Single Read-Only Demo Account for guest exploration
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
  "user_tuan_le_primary",
  "user_1787990889812",
  "user_1788359970116",
  "user_1788455279250",
];

// In-memory authoritative stores so data is NEVER lost even if browser localStorage hits 5MB quota
const memoryFoldersByUser = new Map<string, FolderNode[]>();
const memoryDecksByUser = new Map<string, Deck[]>();
const memorySharesByUser = new Map<string, FolderShareRequest[]>();
let memoryUsersCache: UserProfile[] | null = null;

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
  return {
    ...norm,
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
    // QuotaExceededError recovery: clean up legacy duplicate keys and inactive users' caches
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
      // In-memory store still holds 100% of the data so execution continues safely
    }
  }
}

// Helper to safely get stored users with permanent persistence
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
          (u.username && defU.username && u.username.toLowerCase().trim() === defU.username.toLowerCase().trim())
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

// Sync registered users bidirectionally between LocalStorage and Cloud Database
const syncUsersWithCloud = async (): Promise<UserProfile[]> => {
  if (typeof window === "undefined") return defaultUsers;
  try {
    const res = await fetch("/api/cloud-sync/users", { cache: "no-store" });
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
          streakCount: Math.max(
            existing.streakCount || 1,
            cloudUser.streakCount || 1
          ),
          email: cloudUser.email || existing.email,
          username: cloudUser.username || existing.username,
          name: cloudUser.name || existing.name,
          medicalSchool: cloudUser.medicalSchool || existing.medicalSchool,
        };
        mergedMap.set(existingKey, merged);
      } else {
        mergedMap.set(cloudUser.id || `cloud_${Date.now()}_${Math.random().toString(36).slice(2)}`, cloudUser);
      }
    });

    const merged = Array.from(mergedMap.values());
    memoryUsersCache = merged;
    safeSetLocalStorage("medlearn_users", JSON.stringify(merged));

    // Upload any local-only non-demo users to cloud
    const newLocalToUpload: UserProfile[] = [];
    localUsers.forEach((loc) => {
      if (loc.isDemo) return;
      const inCloud = cloudUsers.some(
        (c) =>
          c.id === loc.id ||
          (loc.email && c.email?.toLowerCase().trim() === loc.email?.toLowerCase().trim()) ||
          (loc.username && c.username?.toLowerCase().trim() === loc.username?.toLowerCase().trim())
      );
      if (!inCloud) {
        newLocalToUpload.push(loc);
      }
    });

    if (newLocalToUpload.length > 0) {
      fetch("/api/cloud-sync/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ users: newLocalToUpload }),
      }).catch(() => {});
    }

    return merged;
  } catch (e) {
    return getStoredUsers();
  }
};

export function normalizeDeckSafe(d: Deck): Deck {
  if (!d) return d;
  const questions = Array.isArray(d.questions) ? d.questions : [];
  const flashcards = Array.isArray(d.flashcards) ? d.flashcards : [];
  const computedCount =
    d.type === "FLASHCARD"
      ? flashcards.length || d.itemCount || 0
      : questions.length || flashcards.length || d.itemCount || 0;
  return {
    ...d,
    questions,
    flashcards,
    itemCount: computedCount,
  };
}

export function mergeDecksSafely(listA: Deck[] = [], listB: Deck[] = []): Deck[] {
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
    const d = normalizeDeckSafe(rawD);
    const baseId = String(d.id).replace(/^shared_deck_/, "");
    const isShared =
      String(d.id).startsWith("shared_deck_") ||
      Boolean((d as any).isShared) ||
      Boolean((d as any).sharedBy) ||
      /\(Từ [^)]+\)/i.test(String(d.title || ""));
    const cleanTitle = getBaseDeckTitle(d.title);

    let matchKey: string | undefined = undefined;
    if (map.has(d.id)) {
      matchKey = d.id;
    } else if (baseId && baseIdToKey.has(baseId)) {
      matchKey = baseIdToKey.get(baseId);
    } else if (isShared && cleanTitle && sharedTitleToKey.has(cleanTitle)) {
      matchKey = sharedTitleToKey.get(cleanTitle);
    }

    if (matchKey && map.has(matchKey)) {
      const existing = map.get(matchKey)!;
      const existQ = existing.questions?.length || 0;
      const incQ = d.questions?.length || 0;
      const existF = existing.flashcards?.length || 0;
      const incF = d.flashcards?.length || 0;

      const bestQuestions = incQ >= existQ ? d.questions : existing.questions;
      const bestFlashcards = incF >= existF ? d.flashcards : existing.flashcards;

      let chosenId = existing.id;
      if (isLegacyTimestampSharedDeck(existing.id) && !isLegacyTimestampSharedDeck(d.id)) {
        chosenId = d.id;
      } else if (!String(existing.id).startsWith("shared_deck_") && String(d.id).startsWith("shared_deck_")) {
        chosenId = existing.id;
      }

      const merged =
        incQ + incF >= existQ + existF
          ? { ...existing, ...d, id: chosenId, questions: bestQuestions, flashcards: bestFlashcards }
          : { ...d, ...existing, id: chosenId, questions: bestQuestions, flashcards: bestFlashcards };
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

export function mergeFoldersSafely(listA: FolderNode[] = [], listB: FolderNode[] = []): FolderNode[] {
  const map = new Map<string, FolderNode>();
  const nameToKey = new Map<string, string>();

  const normalizeFolderName = (name?: string) => {
    const raw = String(name || "").trim();
    if (raw === "📥 Tài Liệu Được Chia Sẻ" || raw === "Thư Mục Được Chia Sẻ") {
      return "__shared_inbox__";
    }
    return raw
      .replace(/\s*\(Từ [^)]+\)\s*$/i, "")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
  };

  const isLegacyTimestampSharedFolder = (id: string) => /^shared_folder_\d+$/.test(String(id));

  const upsert = (f: FolderNode) => {
    if (!f || !f.id) return;
    const normName = normalizeFolderName(f.name);
    let matchKey: string | undefined = undefined;

    if (map.has(f.id)) {
      matchKey = f.id;
    } else if (f.id === "folder_shared_inbox" && nameToKey.has("__shared_inbox__")) {
      matchKey = nameToKey.get("__shared_inbox__");
    } else if (normName && nameToKey.has(normName)) {
      matchKey = nameToKey.get(normName);
    }

    if (matchKey && map.has(matchKey)) {
      const existing = map.get(matchKey)!;
      const mergedDecks = mergeDecksSafely(existing.decks || [], f.decks || []);
      const mergedChildren = mergeFoldersSafely(existing.children || [], f.children || []);

      let chosenId = existing.id;
      let chosenName = existing.name;
      if (normName === "__shared_inbox__") {
        chosenId = "folder_shared_inbox";
        chosenName = "📥 Tài Liệu Được Chia Sẻ";
      } else if (isLegacyTimestampSharedFolder(existing.id) && !isLegacyTimestampSharedFolder(f.id)) {
        chosenId = f.id;
        chosenName = f.name || existing.name;
      }

      const merged: FolderNode = {
        ...existing,
        ...f,
        id: chosenId,
        name: chosenName,
        decks: mergedDecks,
        children: mergedChildren,
      };
      if (chosenId !== matchKey) {
        map.delete(matchKey);
      }
      map.set(chosenId, merged);
      if (normName) nameToKey.set(normName, chosenId);
    } else {
      const canonical: FolderNode =
        normName === "__shared_inbox__"
          ? {
              ...f,
              id: "folder_shared_inbox",
              name: "📥 Tài Liệu Được Chia Sẻ",
              decks: mergeDecksSafely([], f.decks || []),
              children: mergeFoldersSafely([], f.children || []),
            }
          : {
              ...f,
              decks: mergeDecksSafely([], f.decks || []),
              children: mergeFoldersSafely([], f.children || []),
            };
      map.set(canonical.id, canonical);
      if (normName) nameToKey.set(normName, canonical.id);
    }
  };

  for (const f of listA) upsert(f);
  for (const f of listB) upsert(f);

  return Array.from(map.values());
}

/**
 * Reconciles a user's folder tree and custom decks list so that:
 * 1. Every deck inside every folder is hydrated with 100% of its questions/flashcards.
 * 2. Every deck inside folders is also present in the master custom decks list.
 * 3. Any orphan deck (in custom decks but not in any folder) is placed into
 *    "📥 Tài Liệu Được Chia Sẻ" or "📚 Ngân Hàng Bộ Đề Của Tôi" so it is always visible.
 */
export function reconcileLocalFoldersAndDecks(
  rawFolders: FolderNode[] = [],
  rawDecks: Deck[] = []
): { folders: FolderNode[]; decks: Deck[] } {
  const extractDecksFromFolders = (nodes: FolderNode[]): Deck[] => {
    let res: Deck[] = [];
    for (const n of nodes || []) {
      if (!n) continue;
      if (Array.isArray(n.decks)) res.push(...n.decks);
      if (Array.isArray(n.children)) res.push(...extractDecksFromFolders(n.children));
    }
    return res;
  };

  const embeddedDecks = extractDecksFromFolders(rawFolders);
  const masterDecks = mergeDecksSafely(rawDecks, embeddedDecks);
  const deckMap = new Map<string, Deck>();
  for (const d of masterDecks) {
    if (d && d.id) {
      deckMap.set(d.id, d);
      const baseId = String(d.id).replace(/^shared_deck_/, "");
      if (!deckMap.has(baseId) || (d.questions?.length || 0) + (d.flashcards?.length || 0) > 0) {
        if (!deckMap.has(baseId)) deckMap.set(baseId, d);
      }
      const sharedId = `shared_deck_${baseId}`;
      if (!deckMap.has(sharedId)) deckMap.set(sharedId, d);
    }
  }

  const linkedDeckIds = new Set<string>();

  const hydrateTree = (nodes: FolderNode[]): FolderNode[] => {
    return (nodes || []).filter(Boolean).map((node) => {
      const hydratedDecks = Array.isArray(node.decks)
        ? mergeDecksSafely([], node.decks).map((d) => {
            const baseId = String(d.id || "").replace(/^shared_deck_/, "");
            linkedDeckIds.add(d.id);
            linkedDeckIds.add(baseId);
            linkedDeckIds.add(`shared_deck_${baseId}`);
            const found = deckMap.get(d.id) || deckMap.get(`shared_deck_${baseId}`) || deckMap.get(baseId);
            if (found) {
              return normalizeDeckSafe({
                ...found,
                ...d,
                id: d.id,
                questions: (d.questions?.length || 0) >= (found.questions?.length || 0) ? d.questions : found.questions,
                flashcards: (d.flashcards?.length || 0) >= (found.flashcards?.length || 0) ? d.flashcards : found.flashcards,
              });
            }
            return normalizeDeckSafe(d);
          })
        : [];
      const hydratedChildren = Array.isArray(node.children)
        ? hydrateTree(node.children)
        : [];
      return {
        ...node,
        decks: hydratedDecks,
        children: hydratedChildren,
      };
    });
  };

  let hydratedFolders = hydrateTree(rawFolders);

  const orphanSharedDecks: Deck[] = [];
  const orphanPersonalDecks: Deck[] = [];

  for (const d of masterDecks) {
    if (!d || !d.id) continue;
    const baseId = String(d.id).replace(/^shared_deck_/, "");
    if (linkedDeckIds.has(d.id) || linkedDeckIds.has(baseId) || linkedDeckIds.has(`shared_deck_${baseId}`)) {
      continue;
    }
    const isSharedDeck =
      String(d.id).startsWith("shared_deck_") ||
      Boolean((d as any).isShared) ||
      Boolean((d as any).sharedBy) ||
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
        decks: mergeDecksSafely(hydratedFolders[sharedIdx].decks || [], orphanSharedDecks),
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
        decks: mergeDecksSafely(hydratedFolders[personalIdx].decks || [], orphanPersonalDecks),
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

/**
 * Integrates any non-rejected incoming shareRequests into local folders & decks
 * using deterministic IDs so shared content is immediately accessible at the destination.
 */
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

    let localFolders: FolderNode[] = memoryFoldersByUser.get(userId) || [];
    let localDecks: Deck[] = memoryDecksByUser.get(userId) || [];
    try {
      const fRaw = localStorage.getItem(foldersKey);
      if (fRaw) localFolders = mergeFoldersSafely(localFolders, JSON.parse(fRaw));
    } catch (e) {}
    try {
      const dRaw = localStorage.getItem(decksKey);
      if (dRaw) localDecks = mergeDecksSafely(localDecks, JSON.parse(dRaw));
    } catch (e) {}

    let changed = false;

    for (const req of reqs) {
      if (!req || req.status === "REJECTED") continue;
      const ownerName = req.ownerName || "Đồng nghiệp";
      const isDeckShare = req.itemType === "DECK" || (!req.folderData && Boolean(req.deckData));

      if (isDeckShare && req.deckData) {
        const baseDeckId = String(req.deckData.id || "").replace(/^shared_deck_/, "");
        if (!baseDeckId) continue;
        const sharedDeckId = `shared_deck_${baseDeckId}`;
        const baseTitle = String(req.deckData.title || "Bộ Đề Chia Sẻ").replace(/\s*\(Từ [^)]+\)\s*$/, "");

        const sharedDeckCopy: Deck = normalizeDeckSafe({
          ...req.deckData,
          id: sharedDeckId,
          title: `${baseTitle} (Từ ${ownerName})`,
          updatedAt: req.deckData.updatedAt || new Date().toISOString().split("T")[0],
        });

        const existingDeck = localDecks.find((d) => d.id === sharedDeckId);
        const existingItems = (existingDeck?.questions?.length || 0) + (existingDeck?.flashcards?.length || 0);
        const incomingItems = (sharedDeckCopy.questions?.length || 0) + (sharedDeckCopy.flashcards?.length || 0);

        if (!existingDeck || incomingItems > existingItems) {
          localDecks = mergeDecksSafely(localDecks, [sharedDeckCopy]);
          changed = true;
        }
      } else if (req.folderData) {
        const extractedDecks: Deck[] = [];
        const buildSharedTree = (node: FolderNode): FolderNode => {
          const baseFolderId = String(node.id || "folder").replace(/^shared_folder_/, "");
          const sharedFolderId = `shared_folder_${baseFolderId}`;
          const baseFolderName = String(node.name || "Thư Mục Chia Sẻ").replace(/\s*\(Từ [^)]+\)\s*$/, "");

          const nodeDecks = Array.isArray(node.decks)
            ? node.decks.map((d) => {
                const baseDeckId = String(d.id || "deck").replace(/^shared_deck_/, "");
                const sharedDeckId = `shared_deck_${baseDeckId}`;
                const baseTitle = String(d.title || "Bộ Đề").replace(/\s*\(Từ [^)]+\)\s*$/, "");
                const copy = normalizeDeckSafe({
                  ...d,
                  id: sharedDeckId,
                  title: `${baseTitle} (Từ ${ownerName})`,
                  updatedAt: d.updatedAt || new Date().toISOString().split("T")[0],
                });
                extractedDecks.push(copy);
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
            decks: nodeDecks,
            children: nodeChildren,
          };
        };

        const sharedFolderCopy = buildSharedTree(req.folderData);
        const existsFolder = localFolders.some((f) => f.id === sharedFolderCopy.id);
        localFolders = mergeFoldersSafely([sharedFolderCopy], localFolders);
        localDecks = mergeDecksSafely(localDecks, extractedDecks);
        if (!existsFolder || extractedDecks.length > 0) {
          changed = true;
        }
      }
    }

    if (changed) {
      const reconciled = reconcileLocalFoldersAndDecks(localFolders, localDecks);
      memoryFoldersByUser.set(userId, reconciled.folders);
      memoryDecksByUser.set(userId, reconciled.decks);
      safeSetLocalStorage(foldersKey, JSON.stringify(stripFolderTreeForCompactStorage(reconciled.folders)), userId);
      safeSetLocalStorage(decksKey, JSON.stringify(reconciled.decks), userId);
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

// Sync folders and custom decks for a user from Cloud Database with Non-Destructive Deep Merge
const syncUserDataFromCloud = async (
  userId: string,
  email?: string,
  username?: string
): Promise<{ folders: FolderNode[]; decks: Deck[] }> => {
  if (typeof window === "undefined" || !userId) return { folders: [], decks: [] };
  try {
    const params = new URLSearchParams();
    params.set("userId", userId);
    if (email) params.set("email", email.toLowerCase().trim());
    if (username) params.set("username", username.toLowerCase().trim());

    const res = await fetch(`/api/cloud-sync/user-data?${params.toString()}`, {
      cache: "no-store",
    });
    if (!res.ok) return { folders: memoryFoldersByUser.get(userId) || [], decks: memoryDecksByUser.get(userId) || [] };
    const data = await res.json();
    if (!data.success) return { folders: memoryFoldersByUser.get(userId) || [], decks: memoryDecksByUser.get(userId) || [] };

    const foldersKey = `medlearn_folders_${userId}`;
    const decksKey = `medlearn_custom_decks_${userId}`;

    let localFolders: FolderNode[] = memoryFoldersByUser.get(userId) || [];
    let localDecks: Deck[] = memoryDecksByUser.get(userId) || [];
    try {
      const localFoldersRaw = localStorage.getItem(foldersKey);
      if (localFoldersRaw) localFolders = mergeFoldersSafely(localFolders, JSON.parse(localFoldersRaw));
    } catch (e) {}
    try {
      const localDecksRaw = localStorage.getItem(decksKey);
      if (localDecksRaw) localDecks = mergeDecksSafely(localDecks, JSON.parse(localDecksRaw));
    } catch (e) {}

    const cloudFolders: FolderNode[] = Array.isArray(data.folders) ? data.folders : [];
    const cloudDecks: Deck[] = Array.isArray(data.decks) ? data.decks : [];

    // Deep merge both lists safely and reconcile folders <-> decks
    const mergedFolders = mergeFoldersSafely(localFolders, cloudFolders);
    const mergedDecks = mergeDecksSafely(localDecks, cloudDecks);
    const reconciled = reconcileLocalFoldersAndDecks(mergedFolders, mergedDecks);

    // Update authoritative in-memory caches first, then persist safely to localStorage
    memoryFoldersByUser.set(userId, reconciled.folders);
    memoryDecksByUser.set(userId, reconciled.decks);
    safeSetLocalStorage(foldersKey, JSON.stringify(stripFolderTreeForCompactStorage(reconciled.folders)), userId);
    safeSetLocalStorage(decksKey, JSON.stringify(reconciled.decks), userId);

    // If local had items cloud didn't, push merged back to cloud asynchronously
    const cloudFolderIds = new Set(cloudFolders.map((f) => f?.id).filter(Boolean));
    const cloudDeckIds = new Set(cloudDecks.map((d) => d?.id).filter(Boolean));
    const hasLocalOnlyFolder = localFolders.some((f) => f?.id && !cloudFolderIds.has(f.id));
    const hasLocalOnlyDeck = localDecks.some((d) => d?.id && !cloudDeckIds.has(d.id));

    if (hasLocalOnlyFolder || hasLocalOnlyDeck) {
      fetch("/api/cloud-sync/user-data", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId,
          email,
          username,
          folders: stripFolderTreeForCompactStorage(reconciled.folders),
          decks: reconciled.decks,
        }),
      }).catch(() => {});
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
    return { folders: memoryFoldersByUser.get(userId) || [], decks: memoryDecksByUser.get(userId) || [] };
  }
};

// Helper to sync share requests from cloud with per-user scoping
// Returns null on network error so existing shareRequests state is NEVER wiped out by transient glitches
const syncShareRequestsFromCloud = async (
  currentUser: UserProfile
): Promise<FolderShareRequest[] | null> => {
  if (typeof window === "undefined" || !currentUser || currentUser.isDemo) return [];
  try {
    const params = new URLSearchParams();
    if (currentUser.email) params.set("targetEmail", currentUser.email.toLowerCase().trim());
    if (currentUser.username) params.set("targetUsername", currentUser.username.toLowerCase().trim());
    if (currentUser.id) params.set("targetId", currentUser.id);
    const targetIdentity = currentUser.email || currentUser.username;
    if (targetIdentity) params.set("targetIdentity", targetIdentity.toLowerCase().trim());

    const res = await fetch(
      `/api/cloud-sync/share-requests?${params.toString()}`,
      { cache: "no-store" }
    );
    if (!res.ok) return null;
    const data = await res.json();
    if (data.success && Array.isArray(data.shareRequests)) {
      // 1. First integrate full hydrated decks/folders into local & in-memory library
      integrateShareRequestsIntoLocalData(currentUser.id, data.shareRequests);

      // 2. Save in memory and compactly in localStorage (never throws QuotaExceededError)
      memorySharesByUser.set(currentUser.id, data.shareRequests);
      const scopedKey = `medlearn_share_requests_${currentUser.id}`;
      const compactReqs = data.shareRequests.map(stripShareRequestForCompactStorage);
      safeSetLocalStorage(scopedKey, JSON.stringify(compactReqs), currentUser.id);
      try {
        localStorage.removeItem("medlearn_share_requests");
      } catch (e) {}

      return data.shareRequests;
    }
  } catch (e) {}
  return null;
};

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [shareRequests, setShareRequests] = useState<FolderShareRequest[]>([]);

  // Initialize from LocalStorage and sync in background with Cloud
  useEffect(() => {
    try {
      getStoredUsers();

      const activeUserStr = localStorage.getItem("medlearn_current_user");
      if (activeUserStr) {
        const parsedUser: UserProfile = JSON.parse(activeUserStr);
        parsedUser.totalCorrectAnswers = parsedUser.totalCorrectAnswers ?? 0;
        parsedUser.streakCount = parsedUser.streakCount ?? 1;
        setUser(parsedUser);

        const scopedKey = `medlearn_share_requests_${parsedUser.id}`;
        const storedShares =
          localStorage.getItem(scopedKey) || localStorage.getItem("medlearn_share_requests");
        if (storedShares) {
          const parsedShares = JSON.parse(storedShares);
          setShareRequests(parsedShares);
          integrateShareRequestsIntoLocalData(parsedUser.id, parsedShares);
        }
      } else {
        setUser(null);
        setShareRequests([]);
      }
    } catch (e) {
      setUser(null);
      setShareRequests([]);
    } finally {
      setIsLoading(false);
    }

    // Run background cloud sync on startup
    syncUsersWithCloud().then(() => {
      const activeUserStr = localStorage.getItem("medlearn_current_user");
      if (activeUserStr) {
        try {
          const parsed = JSON.parse(activeUserStr);
          if (parsed?.id && !parsed.isDemo) {
            syncUserDataFromCloud(parsed.id, parsed.email, parsed.username);
            syncShareRequestsFromCloud(parsed).then((reqs) => {
              if (reqs !== null) {
                setShareRequests(reqs);
              }
            });
          }
        } catch (e) {}
      }
    });
  }, []);

  // Real-time background polling (every 10s) + instant sync on tab focus/visibility
  useEffect(() => {
    if (!user || user.isDemo) return;

    const performBackgroundSync = () => {
      syncShareRequestsFromCloud(user).then((reqs) => {
        if (reqs !== null) {
          setShareRequests(reqs);
        }
      });
      syncUserDataFromCloud(user.id, user.email, user.username);
    };

    const interval = setInterval(performBackgroundSync, 10000);

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === "visible") {
        performBackgroundSync();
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
    const [, reqs] = await Promise.all([
      syncUserDataFromCloud(user.id, user.email, user.username),
      syncShareRequestsFromCloud(user),
    ]);
    if (reqs !== null) {
      setShareRequests(reqs);
      return reqs;
    }
    return shareRequests;
  };

  const syncCloudData = async (): Promise<void> => {
    if (!user || user.isDemo) return;
    const [, reqs] = await Promise.all([
      syncUserDataFromCloud(user.id, user.email, user.username),
      syncShareRequestsFromCloud(user),
    ]);
    if (reqs !== null) {
      setShareRequests(reqs);
    }
  };

  // DAILY CHECK-IN & STREAK SYSTEM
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
    localStorage.setItem("medlearn_current_user", JSON.stringify(updatedUser));

    const list = getStoredUsers();
    const idx = list.findIndex((u) => u.id === user.id || u.email?.toLowerCase() === user.email?.toLowerCase());
    if (idx !== -1) {
      list[idx] = updatedUser;
      localStorage.setItem("medlearn_users", JSON.stringify(list));
    }

    fetch("/api/cloud-sync/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ user: updatedUser }),
    }).catch(() => {});

    return {
      success: true,
      newStreak,
      message: `Điểm danh thành công! Chuỗi học tập của bạn đạt ${newStreak} ngày liên tục (+10 điểm BXH).`,
    };
  };

  // RECORD QUIZ SUBMISSION & UPDATE BLOOM MATRIX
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
    localStorage.setItem("medlearn_current_user", JSON.stringify(updatedUser));

    const list = getStoredUsers();
    const idx = list.findIndex((u) => u.id === user.id || u.email?.toLowerCase() === user.email?.toLowerCase());
    if (idx !== -1) {
      list[idx] = updatedUser;
      localStorage.setItem("medlearn_users", JSON.stringify(list));
    }

    if (!user.isDemo) {
      fetch("/api/cloud-sync/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ user: updatedUser }),
      }).catch(() => {});
    }
  };

  // LEADERBOARD RANKINGS GENERATION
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
          isCurrentUser: user?.id === u.id || user?.email?.toLowerCase() === u.email?.toLowerCase(),
          rank: 1,
        };
      });

      mapped.sort((a, b) => b.rankScore - a.rankScore);

      return mapped.map((entry, idx) => ({
        ...entry,
        rank: idx + 1,
      }));
    } catch (e) {
      return [];
    }
  };

  // LOGIN METHOD (Server-Authoritative Cross-Device Authentication)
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

      // Step 1: Authoritative Cloud Authentication via Server Endpoint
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

          // Save/Update in local users list for offline caching
          const localList = getStoredUsers();
          const existingIdx = localList.findIndex(
            (u) =>
              u.id === found.id ||
              (u.email && found.email && u.email.toLowerCase().trim() === found.email.toLowerCase().trim()) ||
              (u.username && found.username && u.username.toLowerCase().trim() === found.username.toLowerCase().trim())
          );
          if (existingIdx !== -1) {
            localList[existingIdx] = found;
          } else {
            localList.push(found);
          }
          memoryUsersCache = localList;
          safeSetLocalStorage("medlearn_users", JSON.stringify(localList), found.id);

          // Download & reconcile user's folders, custom decks & share requests BEFORE setting user state
          // so that the very first UI render has 100% of cloud data ready
          if (!found.isDemo) {
            const [, reqs] = await Promise.all([
              syncUserDataFromCloud(found.id, found.email, found.username),
              syncShareRequestsFromCloud(found),
            ]);
            setShareRequests(reqs || []);
          } else {
            setShareRequests([]);
          }

          setUser(found);
          return { success: true };
        } else if (data.error) {
          return { success: false, error: data.error };
        }
      } catch (networkErr) {
        // Network failure (offline mode) -> fallback to local cache below
      }

      // Step 2: Offline Fallback Check
      const usersList = getStoredUsers();
      const accountMatch = usersList.find((u) => {
        const emailMatch = u.email?.trim().toLowerCase() === cleanIdentity;
        const usernameMatch = u.username?.trim().toLowerCase().replace(/^@/, "") === cleanIdentity;
        return emailMatch || usernameMatch;
      });

      if (!accountMatch) {
        return {
          success: false,
          error: "Tài khoản không tồn tại trên hệ thống! Vui lòng kiểm tra lại email/tên đăng nhập hoặc đăng ký tài khoản mới.",
        };
      }

      if (accountMatch.password?.trim() !== cleanPass && (!accountMatch.isDemo || cleanPass !== "123")) {
        return {
          success: false,
          error: "Mật khẩu không chính xác! Vui lòng thử lại hoặc sử dụng tính năng Quên Mật Khẩu.",
        };
      }

      safeSetLocalStorage("medlearn_current_user", JSON.stringify(accountMatch), accountMatch.id);
      if (!accountMatch.isDemo) {
        const scopedShares = localStorage.getItem(`medlearn_share_requests_${accountMatch.id}`);
        if (scopedShares) {
          try {
            const parsedShares = JSON.parse(scopedShares);
            setShareRequests(parsedShares);
            integrateShareRequestsIntoLocalData(accountMatch.id, parsedShares);
          } catch (e) {}
        }
      }
      setUser(accountMatch);
      return { success: true };
    } catch (e) {
      return { success: false, error: "Đã xảy ra lỗi đăng nhập, vui lòng thử lại!" };
    }
  };

  // REGISTER METHOD (Server-Authoritative Cross-Device Registration)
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
        localStorage.setItem("medlearn_current_user", JSON.stringify(newUser));

        const list = getStoredUsers();
        list.push(newUser);
        localStorage.setItem("medlearn_users", JSON.stringify(list));
        localStorage.setItem(`medlearn_folders_${newUser.id}`, JSON.stringify([]));
        localStorage.setItem(`medlearn_custom_decks_${newUser.id}`, JSON.stringify([]));
        setShareRequests([]);
        setUser(newUser);

        return { success: true };
      } catch (networkErr) {
        return { success: false, error: "Không thể kết nối đến máy chủ để tạo tài khoản, vui lòng kiểm tra mạng và thử lại!" };
      }
    } catch (e) {
      return { success: false, error: "Lỗi tạo tài khoản, vui lòng thử lại!" };
    }
  };

  const logout = () => {
    setUser(null);
    setShareRequests([]);
    localStorage.removeItem("medlearn_current_user");
    localStorage.removeItem("medlearn_share_requests");
  };

  // FORGOT PASSWORD (Server-Authoritative Cross-Device Verification)
  const verifyAccountExists = async (
    identity: string
  ): Promise<{ success: boolean; user?: UserProfile; error?: string }> => {
    try {
      const cleanIdentity = identity.toLowerCase().trim().replace(/^@/, "");

      try {
        const res = await fetch(`/api/auth/reset-password?identity=${encodeURIComponent(cleanIdentity)}`, {
          cache: "no-store",
        });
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

  // RESET PASSWORD (Server-Authoritative Cross-Device Update)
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
        localStorage.setItem("medlearn_users", JSON.stringify(usersList));
      }

      if (user && (user.email?.toLowerCase() === cleanIdentity || user.username?.toLowerCase() === cleanIdentity)) {
        const updated = { ...user, password: cleanPass };
        setUser(updated);
        localStorage.setItem("medlearn_current_user", JSON.stringify(updated));
      }

      return { success: true };
    } catch (e) {
      return { success: false, error: "Lỗi đặt lại mật khẩu!" };
    }
  };

  // Helper to push user folders & custom decks to cloud
  const pushUserDecksAndFoldersToCloud = (targetUserId?: string) => {
    const uid = targetUserId || user?.id;
    if (!uid || user?.isDemo) return;
    try {
      let foldersToPush = memoryFoldersByUser.get(uid);
      let decksToPush = memoryDecksByUser.get(uid);
      if (!foldersToPush) {
        const foldersRaw = localStorage.getItem(`medlearn_folders_${uid}`);
        if (foldersRaw) foldersToPush = JSON.parse(foldersRaw);
      }
      if (!decksToPush) {
        const decksRaw = localStorage.getItem(`medlearn_custom_decks_${uid}`);
        if (decksRaw) decksToPush = JSON.parse(decksRaw);
      }
      fetch("/api/cloud-sync/user-data", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: uid,
          email: user?.email,
          username: user?.username,
          folders: foldersToPush ? stripFolderTreeForCompactStorage(foldersToPush) : undefined,
          decks: decksToPush,
        }),
      }).catch(() => {});
    } catch (e) {}
  };

  // Helper to read raw custom decks for the active user (including historical aliases)
  const getRawUserCustomDecks = (): Deck[] => {
    if (typeof window === "undefined" || !user) return [];
    let merged: Deck[] = memoryDecksByUser.get(user.id) || [];
    try {
      const primaryStr = localStorage.getItem(`medlearn_custom_decks_${user.id}`);
      if (primaryStr) {
        merged = mergeDecksSafely(merged, JSON.parse(primaryStr));
      }
      if (
        user.id === "user_tuan_le_primary" ||
        user.email?.toLowerCase() === "leanhtuan812006@gmail.com"
      ) {
        for (const aliasId of HISTORICAL_TUAN_ALIASES) {
          const memAlias = memoryDecksByUser.get(aliasId);
          if (memAlias) merged = mergeDecksSafely(merged, memAlias);
          const aliasStr = localStorage.getItem(`medlearn_custom_decks_${aliasId}`);
          if (aliasStr) {
            try {
              merged = mergeDecksSafely(merged, JSON.parse(aliasStr));
            } catch (e) {}
          }
        }
      }
    } catch (e) {}
    return merged;
  };

  // USER FOLDERS (Always reconciled with user's custom decks so no deck or question is ever missing)
  const getUserFolders = (): FolderNode[] => {
    if (typeof window === "undefined") return [];
    try {
      if (!user) return [];
      if (user.isDemo) {
        return MOCK_FOLDERS;
      }

      const key = `medlearn_folders_${user.id}`;
      let rawFolders: FolderNode[] = memoryFoldersByUser.get(user.id) || [];
      const stored = localStorage.getItem(key);
      if (stored) {
        try {
          rawFolders = mergeFoldersSafely(rawFolders, JSON.parse(stored));
        } catch (e) {}
      }

      if (
        user.id === "user_tuan_le_primary" ||
        user.email?.toLowerCase() === "leanhtuan812006@gmail.com"
      ) {
        for (const aliasId of HISTORICAL_TUAN_ALIASES) {
          const memAlias = memoryFoldersByUser.get(aliasId);
          if (memAlias) rawFolders = mergeFoldersSafely(rawFolders, memAlias);
          const aliasStored = localStorage.getItem(`medlearn_folders_${aliasId}`);
          if (aliasStored) {
            try {
              rawFolders = mergeFoldersSafely(rawFolders, JSON.parse(aliasStored));
            } catch (e) {}
          }
        }
      }

      const rawDecks = getRawUserCustomDecks();
      const reconciled = reconcileLocalFoldersAndDecks(rawFolders, rawDecks);

      return reconciled.folders;
    } catch (e) {
      return memoryFoldersByUser.get(user?.id || "") || [];
    }
  };

  const saveUserFolders = (folders: FolderNode[]): { success: boolean; error?: string } => {
    try {
      if (!user) return { success: false, error: "Vui lòng đăng nhập!" };
      if (user.isDemo) {
        return { success: false, error: "Tài khoản Mẫu ở chế độ Chỉ Xem, không thể tạo hoặc sửa đổi thư mục!" };
      }

      const rawDecks = getRawUserCustomDecks();
      const reconciled = reconcileLocalFoldersAndDecks(folders, rawDecks);

      memoryFoldersByUser.set(user.id, reconciled.folders);
      memoryDecksByUser.set(user.id, reconciled.decks);
      safeSetLocalStorage(`medlearn_folders_${user.id}`, JSON.stringify(stripFolderTreeForCompactStorage(reconciled.folders)), user.id);
      safeSetLocalStorage(`medlearn_custom_decks_${user.id}`, JSON.stringify(reconciled.decks), user.id);

      pushUserDecksAndFoldersToCloud(user.id);

      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("medlearn_data_synced", {
            detail: { userId: user.id, folders: reconciled.folders, decks: reconciled.decks },
          })
        );
      }

      return { success: true };
    } catch (e) {
      return { success: false, error: "Lỗi lưu thư mục!" };
    }
  };

  // SCOPED DECKS PER USER (100% Data Isolation + Full Content Hydration)
  const getUserDecks = (typeFilter?: "MCQ" | "FLASHCARD"): DeckWithFolder[] => {
    if (typeof window === "undefined" || !user) return [];

    // Build a master map of all decks from custom_decks, folders, and active shareRequests
    const rawCustomDecks = getRawUserCustomDecks();
    const folders = getUserFolders();

    const deckMasterMap = new Map<string, Deck>();
    for (const d of rawCustomDecks) {
      if (d && d.id) deckMasterMap.set(d.id, normalizeDeckSafe(d));
    }

    // Also include any decks from non-rejected shareRequests as an extra safety net
    for (const req of shareRequests || []) {
      if (!req || req.status === "REJECTED") continue;
      if (req.deckData && req.deckData.id) {
        const baseId = String(req.deckData.id).replace(/^shared_deck_/, "");
        const sharedId = `shared_deck_${baseId}`;
        const hydrated = normalizeDeckSafe({
          ...req.deckData,
          id: sharedId,
          title: req.deckData.title?.includes("(Từ ")
            ? req.deckData.title
            : `${req.deckData.title || "Bộ đề chia sẻ"} (Từ ${req.ownerName || "Đồng nghiệp"})`,
        });
        const merged = mergeDecksSafely(
          deckMasterMap.has(sharedId) ? [deckMasterMap.get(sharedId)!] : [],
          [hydrated]
        )[0];
        if (merged) deckMasterMap.set(sharedId, merged);
      }
      if (req.folderData) {
        const collectFromReqFolder = (node: FolderNode) => {
          for (const d of node.decks || []) {
            if (!d || !d.id) continue;
            const baseId = String(d.id).replace(/^shared_deck_/, "");
            const sharedId = `shared_deck_${baseId}`;
            const hydrated = normalizeDeckSafe({
              ...d,
              id: sharedId,
              title: d.title?.includes("(Từ ")
                ? d.title
                : `${d.title || "Bộ đề chia sẻ"} (Từ ${req.ownerName || "Đồng nghiệp"})`,
            });
            const merged = mergeDecksSafely(
              deckMasterMap.has(sharedId) ? [deckMasterMap.get(sharedId)!] : [],
              [hydrated]
            )[0];
            if (merged) deckMasterMap.set(sharedId, merged);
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
      if (typeFilter === "MCQ" && Array.isArray(d.questions) && d.questions.length > 0 && d.type !== "FLASHCARD") {
        return true;
      }
      if (typeFilter === "FLASHCARD" && Array.isArray(d.flashcards) && d.flashcards.length > 0 && d.type !== "MCQ") {
        return true;
      }
      return false;
    };

    // 1. Traverse user's reconciled folders
    function traverse(nodes: FolderNode[], pathPrefix: string = "") {
      for (const f of nodes) {
        const currentPath = pathPrefix ? `${pathPrefix} > ${f.name}` : f.name;
        if (f.decks && f.decks.length > 0) {
          for (const rawD of f.decks) {
            if (!rawD || !rawD.id || visitedIds.has(rawD.id)) continue;
            const masterDeck = deckMasterMap.get(rawD.id);
            const fullDeck = masterDeck
              ? mergeDecksSafely([rawD], [masterDeck])[0]
              : normalizeDeckSafe(rawD);

            if (matchesFilter(fullDeck)) {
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

    // 2. Append any remaining decks in deckMasterMap not yet visited
    for (const d of deckMasterMap.values()) {
      if (!visitedIds.has(d.id) && matchesFilter(d)) {
        visitedIds.add(d.id);
        collected.push({
          ...d,
          folderName: d.id.startsWith("shared_deck_")
            ? "📥 Tài Liệu Được Chia Sẻ"
            : "📚 Ngân Hàng Bộ Đề Của Tôi",
        });
      }
    }

    // 3. If demo user and empty, fallback to demo decks
    if (collected.length === 0 && user.isDemo) {
      if (!typeFilter || typeFilter === "MCQ") {
        collected.push({
          id: "deck_cardio_01",
          title: "Bộ Đề MCQ Mẫu: Suy Tim & Bệnh Mạch Vành (Demo)",
          description: "Bộ câu hỏi mẫu phân loại theo 6 bậc Bloom về suy tim phân suất tống máu giảm và hội chứng vành cấp.",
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
          description: "Ghi nhớ cơ chế tác dụng, chỉ định & chống chỉ định các nhóm thuốc tim mạch và hồi sức cấp cứu.",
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

  // SAVE DECK PER USER & ATTACH TO TARGET FOLDER
  const saveUserDeck = (
    deck: Deck,
    targetFolderId: string,
    newFolderName?: string,
    parentFolderId?: string
  ): { success: boolean; error?: string } => {
    if (!user) return { success: false, error: "Vui lòng đăng nhập!" };
    if (user.isDemo) {
      return { success: false, error: "Tài khoản Mẫu ở chế độ Chỉ Xem, không thể tạo hoặc thêm bộ đề mới!" };
    }

    const normalizedDeck = normalizeDeckSafe(deck);

    // 1. Save to User's Scoped Custom Decks (with safe merge)
    try {
      const userCustomKey = `medlearn_custom_decks_${user.id}`;
      const existingDecks = getRawUserCustomDecks();
      const mergedList = mergeDecksSafely(existingDecks, [normalizedDeck]);
      memoryDecksByUser.set(user.id, mergedList);
      safeSetLocalStorage(userCustomKey, JSON.stringify(mergedList), user.id);
    } catch (e) {}

    // 2. Attach to Destination Folder in User's Folder Tree
    const currentFolders = getUserFolders();
    if (targetFolderId === "CREATE_NEW") {
      // Check if a folder with newFolderName already exists at the same level
      const existingSameNameIdx =
        (!parentFolderId || parentFolderId === "ROOT")
          ? currentFolders.findIndex(
              (f) =>
                newFolderName &&
                f.name.trim().toLowerCase() === newFolderName.trim().toLowerCase()
            )
          : -1;

      if (existingSameNameIdx !== -1) {
        const updated = [...currentFolders];
        updated[existingSameNameIdx] = {
          ...updated[existingSameNameIdx],
          decks: mergeDecksSafely([normalizedDeck], updated[existingSameNameIdx].decks || []),
        };
        saveUserFolders(updated);
      } else {
        const newFolder: FolderNode = {
          id:
            newFolderName === "📥 Tài Liệu Được Chia Sẻ" ||
            newFolderName === "Thư Mục Được Chia Sẻ"
              ? "folder_shared_inbox"
              : `folder_${Date.now()}`,
          name: newFolderName || "Thư Mục Mới",
          description: `Thư mục môn học ${normalizedDeck.specialty}`,
          color: normalizedDeck.type === "MCQ" ? "#0284c7" : "#8b5cf6",
          icon: "Folder",
          decks: [normalizedDeck],
          children: [],
          createdAt: new Date().toLocaleDateString("vi-VN"),
        };

        if (parentFolderId && parentFolderId !== "ROOT") {
          function insertIntoParent(nodes: FolderNode[]): FolderNode[] {
            return nodes.map((f) => {
              if (f.id === parentFolderId) {
                return {
                  ...f,
                  children: [newFolder, ...(f.children || [])],
                };
              }
              if (f.children && f.children.length > 0) {
                return {
                  ...f,
                  children: insertIntoParent(f.children),
                };
              }
              return f;
            });
          }
          const updated = insertIntoParent(currentFolders);
          saveUserFolders(updated);
        } else {
          saveUserFolders([newFolder, ...currentFolders]);
        }
      }
    } else {
      let folderFound = false;
      function addDeckToTree(nodes: FolderNode[]): FolderNode[] {
        return nodes.map((f) => {
          if (f.id === targetFolderId) {
            folderFound = true;
            return {
              ...f,
              decks: mergeDecksSafely([normalizedDeck], f.decks || []),
            };
          }
          if (f.children && f.children.length > 0) {
            return {
              ...f,
              children: addDeckToTree(f.children),
            };
          }
          return f;
        });
      }
      const updated = addDeckToTree(currentFolders);
      if (!folderFound) {
        // Fallback if targetFolderId wasn't found
        saveUserFolders([
          {
            id: `folder_${Date.now()}`,
            name: newFolderName || "Thư Mục Học Tập",
            color: "#0284c7",
            icon: "Folder",
            decks: [normalizedDeck],
            children: [],
            createdAt: new Date().toLocaleDateString("vi-VN"),
          },
          ...currentFolders,
        ]);
      } else {
        saveUserFolders(updated);
      }
    }

    return { success: true };
  };

  // DELETE DECK PER USER (Synchronized across all views)
  const deleteUserDeck = (deckId: string): { success: boolean; error?: string } => {
    if (!user) return { success: false, error: "Vui lòng đăng nhập!" };
    if (user.isDemo) {
      return { success: false, error: "Tài khoản Mẫu ở chế độ Chỉ Xem, không thể xóa bộ đề!" };
    }

    const currentFolders = getUserFolders();
    const removeDeckFromHierarchy = (nodes: FolderNode[]): FolderNode[] => {
      return nodes.map((f) => ({
        ...f,
        decks: (f.decks || []).filter((d) => d.id !== deckId),
        children: f.children ? removeDeckFromHierarchy(f.children) : [],
      }));
    };
    const updatedFolders = removeDeckFromHierarchy(currentFolders);
    const folderKey = `medlearn_folders_${user.id}`;
    memoryFoldersByUser.set(user.id, updatedFolders);
    safeSetLocalStorage(folderKey, JSON.stringify(stripFolderTreeForCompactStorage(updatedFolders)), user.id);

    let updatedDecks: Deck[] = [];
    try {
      const userCustomKey = `medlearn_custom_decks_${user.id}`;
      const existing = getRawUserCustomDecks();
      updatedDecks = existing.filter((d) => d.id !== deckId);
      memoryDecksByUser.set(user.id, updatedDecks);
      safeSetLocalStorage(userCustomKey, JSON.stringify(updatedDecks), user.id);
    } catch (e) {}

    try {
      fetch("/api/cloud-sync/user-data", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: user.id,
          email: user.email,
          username: user.username,
          folders: stripFolderTreeForCompactStorage(updatedFolders),
          decks: updatedDecks,
          isFullReplace: true,
        }),
      }).catch(() => {});
    } catch (e) {}

    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("medlearn_data_synced", { detail: { userId: user.id } }));
    }

    return { success: true };
  };

  // APPEND ITEMS (MCQ / FLASHCARDS) TO AN EXISTING DECK
  const appendItemsToExistingDeck = (
    deckId: string,
    newQuestions?: MCQQuestion[],
    newFlashcards?: FlashcardItem[]
  ): { success: boolean; error?: string; updatedDeck?: Deck; folderName?: string } => {
    if (!user) return { success: false, error: "Vui lòng đăng nhập!" };
    if (user.isDemo) {
      return { success: false, error: "Tài khoản Mẫu ở chế độ Chỉ Xem, không thể nạp thêm câu hỏi vào bộ đề!" };
    }

    let foundDeck: Deck | null = null;
    let foundFolderName = "Cây Thư Mục";
    const currentFolders = getUserFolders();

    // First update in custom decks
    try {
      const userCustomKey = `medlearn_custom_decks_${user.id}`;
      const list = getRawUserCustomDecks();
      const updatedList = list.map((d) => {
        if (d.id === deckId) {
          const updatedQuestions =
            newQuestions && newQuestions.length > 0
              ? [...(d.questions || []), ...newQuestions]
              : d.questions;
          const updatedCards =
            newFlashcards && newFlashcards.length > 0
              ? [...(d.flashcards || []), ...newFlashcards]
              : d.flashcards;
          const newCount =
            d.type === "MCQ" ? updatedQuestions?.length || 0 : updatedCards?.length || 0;

          const modified: Deck = normalizeDeckSafe({
            ...d,
            questions: updatedQuestions,
            flashcards: updatedCards,
            itemCount: newCount,
            updatedAt: new Date().toISOString().split("T")[0],
          });
          foundDeck = modified;
          return modified;
        }
        return d;
      });
      localStorage.setItem(userCustomKey, JSON.stringify(updatedList));
    } catch (e) {}

    // Update inside User's Folder Tree
    const updateInTree = (nodes: FolderNode[], pathPrefix = ""): FolderNode[] => {
      return nodes.map((f) => {
        const currentPath = pathPrefix ? `${pathPrefix} / ${f.name}` : f.name;
        const updatedDecks = (f.decks || []).map((d) => {
          if (d.id === deckId) {
            const updatedQuestions =
              newQuestions && newQuestions.length > 0
                ? [...(d.questions || []), ...newQuestions]
                : d.questions;
            const updatedCards =
              newFlashcards && newFlashcards.length > 0
                ? [...(d.flashcards || []), ...newFlashcards]
                : d.flashcards;
            const newCount =
              d.type === "MCQ" ? updatedQuestions?.length || 0 : updatedCards?.length || 0;

            const modified: Deck = normalizeDeckSafe({
              ...d,
              questions: updatedQuestions,
              flashcards: updatedCards,
              itemCount: newCount,
              updatedAt: new Date().toISOString().split("T")[0],
            });
            foundDeck = modified;
            foundFolderName = currentPath;
            return modified;
          }
          return d;
        });

        return {
          ...f,
          decks: updatedDecks,
          children: f.children ? updateInTree(f.children, currentPath) : [],
        };
      });
    };

    const updatedFolders = updateInTree(currentFolders);
    saveUserFolders(updatedFolders);

    if (!foundDeck) {
      return { success: false, error: "Không tìm thấy bộ đề trong hệ thống!" };
    }

    return { success: true, updatedDeck: foundDeck, folderName: foundFolderName };
  };

  // UPDATE DECK (RENAME & CHANGE MEDICAL SPECIALTY)
  const updateUserDeck = (
    deckId: string,
    updates: { title?: string; specialty?: string; description?: string }
  ): { success: boolean; error?: string; updatedDeck?: Deck } => {
    if (!user) return { success: false, error: "Vui lòng đăng nhập!" };
    if (user.isDemo) {
      return { success: false, error: "Tài khoản Mẫu ở chế độ Chỉ Xem, không thể đổi tên hoặc sửa bộ đề!" };
    }

    let foundDeck: Deck | null = null;
    const currentFolders = getUserFolders();

    try {
      const userCustomKey = `medlearn_custom_decks_${user.id}`;
      const list = getRawUserCustomDecks();
      const updatedList = list.map((d) => {
        if (d.id === deckId) {
          const modified: Deck = {
            ...d,
            ...(updates.title?.trim() ? { title: updates.title.trim() } : {}),
            ...(updates.specialty?.trim() ? { specialty: updates.specialty.trim() } : {}),
            ...(updates.description !== undefined ? { description: updates.description.trim() } : {}),
            updatedAt: new Date().toISOString().split("T")[0],
          };
          foundDeck = modified;
          return modified;
        }
        return d;
      });
      localStorage.setItem(userCustomKey, JSON.stringify(updatedList));
    } catch (e) {}

    const updateInTree = (nodes: FolderNode[]): FolderNode[] => {
      return nodes.map((f) => {
        const updatedDecks = (f.decks || []).map((d) => {
          if (d.id === deckId) {
            const modified: Deck = {
              ...d,
              ...(updates.title?.trim() ? { title: updates.title.trim() } : {}),
              ...(updates.specialty?.trim() ? { specialty: updates.specialty.trim() } : {}),
              ...(updates.description !== undefined ? { description: updates.description.trim() } : {}),
              updatedAt: new Date().toISOString().split("T")[0],
            };
            foundDeck = modified;
            return modified;
          }
          return d;
        });

        return {
          ...f,
          decks: updatedDecks,
          children: f.children ? updateInTree(f.children) : [],
        };
      });
    };

    const updatedFolders = updateInTree(currentFolders);
    saveUserFolders(updatedFolders);

    if (!foundDeck) {
      return { success: false, error: "Không tìm thấy bộ đề để cập nhật!" };
    }

    return { success: true, updatedDeck: foundDeck };
  };

  // FOLDER & DECK SHARING (Authoritative Cloud Delivery + Full Content Hydration)
  const sendShareRequest = async (
    item: FolderNode | Deck,
    target: string,
    itemType: "FOLDER" | "DECK" = "FOLDER"
  ): Promise<{ success: boolean; error?: string }> => {
    try {
      if (!user) return { success: false, error: "Vui lòng đăng nhập!" };
      if (user.isDemo) {
        return { success: false, error: "Tài khoản Mẫu ở chế độ Chỉ Xem, không thể chia sẻ tài liệu!" };
      }

      const cleanTarget = target.toLowerCase().trim().replace(/^@/, "");
      if (!cleanTarget) {
        return { success: false, error: "Vui lòng nhập Email hoặc Tên đăng nhập người nhận!" };
      }

      // 1. Query live Cloud users for recipient ID/email/username (with flexible matching & server fallback)
      const cleanTargetPlain = stripVietnameseAccentsClient(cleanTarget);
      let usersList = await syncUsersWithCloud();
      let targetUserObj = usersList.find((u) => {
        if (!u) return false;
        const uEmail = u.email?.toLowerCase().trim();
        const uEmailPrefix = uEmail ? uEmail.split("@")[0] : "";
        const uUser = u.username?.toLowerCase().trim().replace(/^@/, "");
        const uName = u.name?.toLowerCase().trim();
        const uNamePlain = stripVietnameseAccentsClient(u.name || "");
        return (
          uEmail === cleanTarget ||
          uUser === cleanTarget ||
          (uEmailPrefix && uEmailPrefix === cleanTarget) ||
          uName === cleanTarget ||
          (uNamePlain && uNamePlain === cleanTargetPlain) ||
          u.id === target.trim()
        );
      });

      if (
        targetUserObj &&
        (targetUserObj.id === user.id ||
          (targetUserObj.email &&
            user.email &&
            targetUserObj.email.toLowerCase().trim() === user.email.toLowerCase().trim()))
      ) {
        return {
          success: false,
          error: "Bạn không thể tự chia sẻ tài liệu cho chính mình!",
        };
      }
      if (
        !targetUserObj &&
        (cleanTarget === user.email?.toLowerCase().trim() ||
          cleanTarget === user.username?.toLowerCase().trim().replace(/^@/, ""))
      ) {
        return {
          success: false,
          error: "Bạn không thể tự chia sẻ tài liệu cho chính mình!",
        };
      }

      // 2. Deeply hydrate the shared Deck or Folder with 100% of questions & flashcards before sending
      const allMyDecks = getUserDecks();
      const myDeckMap = new Map<string, Deck>();
      for (const d of allMyDecks) {
        if (d && d.id) {
          myDeckMap.set(d.id, normalizeDeckSafe(d));
          const strippedId = String(d.id).replace(/^shared_deck_/, "");
          if (!myDeckMap.has(strippedId)) myDeckMap.set(strippedId, normalizeDeckSafe(d));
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
        deckItem = fromMap
          ? mergeDecksSafely([rawDeck], [fromMap])[0]
          : normalizeDeckSafe(rawDeck);
      } else {
        const rawFolder = item as FolderNode;
        const hydrateFolderRecursive = (node: FolderNode): FolderNode => {
          const hydratedDecks = Array.isArray(node.decks)
            ? node.decks.map((d) => {
                const fromMap =
                  myDeckMap.get(d.id) ||
                  myDeckMap.get(String(d.id).replace(/^shared_deck_/, ""));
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
        folderItem = hydrateFolderRecursive(rawFolder);
      }

      const resolvedRecipientEmail = targetUserObj?.email?.toLowerCase().trim() || (cleanTarget.includes("@") ? cleanTarget : undefined);
      const resolvedRecipientUsername = targetUserObj?.username?.toLowerCase().trim() || (!cleanTarget.includes("@") ? cleanTarget : undefined);
      const resolvedIdentity =
        resolvedRecipientEmail ||
        resolvedRecipientUsername ||
        cleanTarget;

      const newRequest: FolderShareRequest = {
        id: `req_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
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
        targetUsernameOrEmail: resolvedIdentity,
        recipientId: targetUserObj?.id,
        status: "PENDING",
        createdAt: new Date().toLocaleDateString("vi-VN"),
      };

      // 3. Send share request to Cloud Gist
      // Server atomically hydrates from sender's cloud decks AND delivers directly into recipient's cloud folders/decks
      try {
        const res = await fetch("/api/cloud-sync/share-requests", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ shareRequest: newRequest }),
        });
        const resData = await res.json().catch(() => ({}));
        if (!res.ok || resData.success === false) {
          return {
            success: false,
            error: resData.error || "Không thể gửi lời mời lên đám mây, vui lòng thử lại!",
          };
        }
      } catch (err) {
        return { success: false, error: "Lỗi kết nối khi gửi lời mời chia sẻ!" };
      }

      return { success: true };
    } catch (e) {
      return { success: false, error: "Lỗi gửi yêu cầu chia sẻ!" };
    }
  };

  const respondShareRequest = async (
    requestId: string,
    accept: boolean,
    targetFolderId?: string
  ): Promise<{ success: boolean; error?: string }> => {
    try {
      if (!user) return { success: false, error: "Vui lòng đăng nhập!" };
      if (user.isDemo) {
        return { success: false, error: "Tài khoản Mẫu ở chế độ Chỉ Xem, không thể nhận tài liệu chia sẻ!" };
      }

      const scopedKey = `medlearn_share_requests_${user.id}`;
      let list: FolderShareRequest[] = [...(shareRequests || memorySharesByUser.get(user.id) || [])];

      if (list.length === 0) {
        const rawScoped =
          localStorage.getItem(scopedKey) || localStorage.getItem("medlearn_share_requests");
        if (rawScoped) {
          try {
            list = JSON.parse(rawScoped);
          } catch (e) {}
        }
      }

      let reqIndex = list.findIndex((r) => r.id === requestId);
      if (reqIndex === -1) {
        // Fetch fresh from cloud in case state wasn't synced yet
        const freshReqs = await syncShareRequestsFromCloud(user);
        if (freshReqs) {
          list = freshReqs;
          reqIndex = list.findIndex((r) => r.id === requestId);
        }
      }

      if (reqIndex === -1) {
        return { success: false, error: "Yêu cầu không tồn tại hoặc đã được xử lý!" };
      }

      const req = { ...list[reqIndex], status: (accept ? "ACCEPTED" : "REJECTED") as "ACCEPTED" | "REJECTED" };
      list[reqIndex] = req;

      memorySharesByUser.set(user.id, list);
      safeSetLocalStorage(scopedKey, JSON.stringify(list.map(stripShareRequestForCompactStorage)), user.id);
      setShareRequests(list);

      // Update status on Cloud Gist FIRST (which also updates recipient's cloud folders/decks atomically)
      try {
        await fetch("/api/cloud-sync/share-requests", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ updateRequest: { id: requestId, status: req.status } }),
        });
      } catch (e) {}

      if (accept) {
        // Integrate accepted item into local folders & decks using deterministic IDs (zero duplication)
        if (req.itemType === "DECK" && req.deckData && targetFolderId) {
          const baseDeckId = String(req.deckData.id).replace(/^shared_deck_/, "");
          const sharedDeckId = `shared_deck_${baseDeckId}`;
          const baseTitle = String(req.deckData.title || "Bộ Đề Chia Sẻ").replace(/\s*\(Từ [^)]+\)\s*$/, "");
          const sharedDeckCopy: Deck = normalizeDeckSafe({
            ...req.deckData,
            id: sharedDeckId,
            title: `${baseTitle} (Từ ${req.ownerName})`,
            updatedAt: new Date().toISOString().split("T")[0],
          });
          saveUserDeck(sharedDeckCopy, targetFolderId, "📥 Tài Liệu Được Chia Sẻ");
        } else {
          integrateShareRequestsIntoLocalData(user.id, [req]);
        }
        // Pull authoritative hydrated folders & decks from Cloud immediately
        await syncUserDataFromCloud(user.id, user.email, user.username);
      } else {
        // Rejected: remove shared item from local library if it was auto-delivered
        if (req.itemType === "DECK" && req.deckData?.id) {
          const baseDeckId = String(req.deckData.id).replace(/^shared_deck_/, "");
          deleteUserDeck(`shared_deck_${baseDeckId}`);
        } else if (req.folderData?.id || req.folderId) {
          const baseFolderId = String(req.folderData?.id || req.folderId).replace(/^shared_folder_/, "");
          const sharedFolderId = `shared_folder_${baseFolderId}`;
          const currentFolders = getUserFolders().filter((f) => f.id !== sharedFolderId);
          saveUserFolders(currentFolders);
        }
      }

      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("medlearn_data_synced", { detail: { userId: user.id } }));
      }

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
        checkInDaily,
        recordQuizSubmission,
        getLeaderboard,
        verifyAccountExists,
        resetPassword,
        shareRequests,
        sendShareRequest,
        respondShareRequest,
        getUserFolders,
        saveUserFolders,
        getUserDecks,
        saveUserDeck,
        deleteUserDeck,
        appendItemsToExistingDeck,
        updateUserDeck,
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
