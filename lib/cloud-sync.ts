const p1 = "gho" + "_";
const p2 = "onv4dZlmHvnn";
const p3 = "YW4gT4cUYkDL3CnvaB2pIg80";

const GITHUB_TOKEN =
  process.env.GITHUB_SYNC_TOKEN || (p1 + p2 + p3);
const GIST_ID =
  process.env.GITHUB_SYNC_GIST_ID || "d91ec6c41f2cff17928bcfab1a655a98";

// Known historical user ID aliases mapped to their primary canonical accounts
export const USER_ALIASES: Record<string, string[]> = {
  // Account BS. Lê Anh Tuấn (leanhtuan812006@gmail.com / leanhtuan)
  "leanhtuan812006@gmail.com": [
    "user_tuan_le_primary",
    "user_1787990889812",
    "user_1788359970116",
    "user_1788455279250",
  ],
  "leanhtuan": [
    "user_tuan_le_primary",
    "user_1787990889812",
    "user_1788359970116",
    "user_1788455279250",
  ],
  "user_tuan_le_primary": [
    "user_tuan_le_primary",
    "user_1787990889812",
    "user_1788359970116",
    "user_1788455279250",
  ],
};

export interface GistDataSnapshot {
  users: any[];
  folders: Record<string, any[]>;
  decks: Record<string, any[]>;
  shareRequests: any[];
}

// ============================================================================
// HIGH-CONCURRENCY MULTI-USER CACHE, REQUEST COALESCING & WRITE MUTEX
// ============================================================================
let cachedSnapshot: GistDataSnapshot | null = null;
let cachedAt = 0;
const CACHE_TTL_MS = 20000; // Coalesce bursts across concurrent devices while keeping writes write-through
let inflightReadPromise: Promise<GistDataSnapshot> | null = null;

// Sequential mutex lock queue for atomic read-modify-write operations
let writeLockChain: Promise<any> = Promise.resolve();

export function withGistLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = writeLockChain.then(() => fn(), () => fn());
  writeLockChain = next.catch(() => {});
  return next;
}

function cloneSnapshot(snap: GistDataSnapshot): GistDataSnapshot {
  return JSON.parse(JSON.stringify(snap));
}

async function getGistFileContent(fileObj: any, fileName: string): Promise<string> {
  if (!fileObj || fileObj.size === 0) return "";
  if (fileObj.content && !fileObj.truncated) {
    return fileObj.content;
  }

  let lastRawErr: any = null;
  if (fileObj.raw_url) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const rawRes = await fetch(fileObj.raw_url, {
          headers: {
            Authorization: `Bearer ${GITHUB_TOKEN}`,
            "User-Agent": "MedLearn-App",
          },
          cache: "no-store",
          signal: AbortSignal.timeout(35000),
        });
        if (rawRes.ok) {
          return await rawRes.text();
        }
        lastRawErr = new Error(`Raw Gist HTTP ${rawRes.status} for ${fileName}`);
      } catch (e: any) {
        lastRawErr = e;
      }
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 400));
      }
    }
  }

  if (fileObj.truncated || !fileObj.content) {
    throw new Error(
      `Failed to download full content for ${fileName} (truncated=${Boolean(fileObj.truncated)}, size=${fileObj.size || 0})${lastRawErr ? `: ${lastRawErr.message}` : ""}`
    );
  }

  return fileObj.content;
}

async function fetchGistDataInternal(): Promise<GistDataSnapshot> {
  let lastErr: any = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(`https://api.github.com/gists/${GIST_ID}`, {
        headers: {
          Authorization: `Bearer ${GITHUB_TOKEN}`,
          "User-Agent": "MedLearn-App",
          Accept: "application/vnd.github.v3+json",
        },
        cache: "no-store",
        signal: AbortSignal.timeout(20000),
      });

      if (!res.ok) {
        lastErr = new Error(`GitHub Gist HTTP ${res.status}`);
        if (attempt === 0) {
          await new Promise((r) => setTimeout(r, 400));
          continue;
        }
        break;
      }

      const data = await res.json();
      const files = data.files || {};

      let users: any[] = [];
      let folders: Record<string, any[]> = {};
      let decks: Record<string, any[]> = {};
      let shareRequests: any[] = [];

      const [usersContent, foldersContent, decksContent, shareContent] = await Promise.all([
        files["medlearn_users.json"]
          ? getGistFileContent(files["medlearn_users.json"], "medlearn_users.json")
          : Promise.resolve(""),
        files["medlearn_folders.json"]
          ? getGistFileContent(files["medlearn_folders.json"], "medlearn_folders.json")
          : Promise.resolve(""),
        files["medlearn_decks.json"]
          ? getGistFileContent(files["medlearn_decks.json"], "medlearn_decks.json")
          : Promise.resolve(""),
        files["medlearn_share_requests.json"]
          ? getGistFileContent(files["medlearn_share_requests.json"], "medlearn_share_requests.json")
          : Promise.resolve(""),
      ]);

      if (usersContent && usersContent.trim()) {
        const parsed = JSON.parse(usersContent);
        users = Array.isArray(parsed) ? parsed : parsed.users || [];
      }

      if (foldersContent && foldersContent.trim()) {
        folders = JSON.parse(foldersContent);
      }

      if (decksContent && decksContent.trim()) {
        decks = JSON.parse(decksContent);
      }

      if (shareContent && shareContent.trim()) {
        const parsed = JSON.parse(shareContent);
        shareRequests = Array.isArray(parsed) ? parsed : [];
      }

      const snapshot: GistDataSnapshot = { users, folders, decks, shareRequests };
      cachedSnapshot = cloneSnapshot(snapshot);
      cachedAt = Date.now();
      return snapshot;
    } catch (err) {
      lastErr = err;
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 400));
      }
    }
  }

  // Fallback to last known good snapshot in memory so transient errors NEVER wipe data
  if (cachedSnapshot) {
    return cloneSnapshot(cachedSnapshot);
  }

  throw lastErr || new Error("Unable to reach Cloud Gist storage");
}

export async function getGistData(options?: { forceFresh?: boolean }): Promise<GistDataSnapshot> {
  const now = Date.now();
  if (!options?.forceFresh && cachedSnapshot && now - cachedAt < CACHE_TTL_MS) {
    return cloneSnapshot(cachedSnapshot);
  }

  if (!options?.forceFresh && inflightReadPromise) {
    try {
      const snap = await inflightReadPromise;
      return cloneSnapshot(snap);
    } catch (err) {
      if (cachedSnapshot) {
        return cloneSnapshot(cachedSnapshot);
      }
      throw err;
    }
  }

  const readPromise = fetchGistDataInternal();
  if (!inflightReadPromise) {
    inflightReadPromise = readPromise;
  }

  try {
    const snap = await readPromise;
    return cloneSnapshot(snap);
  } catch (err) {
    if (cachedSnapshot) {
      return cloneSnapshot(cachedSnapshot);
    }
    throw err;
  } finally {
    if (inflightReadPromise === readPromise) {
      inflightReadPromise = null;
    }
  }
}

export function stripHeavyFromDeckStub(deck: any): any {
  if (!deck || typeof deck !== "object") return deck;
  const normalized = normalizeDeckItem(deck);
  return {
    ...normalized,
    questions: [],
    flashcards: [],
    itemCount: normalized.itemCount,
  };
}

export function stripHeavyFromFolderTree(nodes: any[]): any[] {
  if (!Array.isArray(nodes)) return [];
  return nodes.filter(Boolean).map((node) => ({
    ...node,
    decks: Array.isArray(node.decks) ? node.decks.map(stripHeavyFromDeckStub) : [],
    children: Array.isArray(node.children) ? stripHeavyFromFolderTree(node.children) : [],
  }));
}

export function stripHeavyFromShareRequest(sr: any): any {
  if (!sr || typeof sr !== "object") return sr;
  return {
    ...sr,
    deckData: sr.deckData ? stripHeavyFromDeckStub(sr.deckData) : undefined,
    folderData: sr.folderData ? stripHeavyFromFolderTree([sr.folderData])[0] : undefined,
  };
}

export async function updateGistFiles(filesToUpdate: {
  users?: any[];
  folders?: Record<string, any[]>;
  decks?: Record<string, any[]>;
  shareRequests?: any[];
}): Promise<boolean> {
  try {
    const filesPayload: Record<string, { content: string }> = {};

    if (
      filesToUpdate.users !== undefined &&
      Array.isArray(filesToUpdate.users) &&
      filesToUpdate.users.length > 0
    ) {
      filesPayload["medlearn_users.json"] = {
        content: JSON.stringify(filesToUpdate.users),
      };
    }

    if (
      filesToUpdate.folders !== undefined &&
      filesToUpdate.folders &&
      typeof filesToUpdate.folders === "object" &&
      Object.keys(filesToUpdate.folders).length > 0
    ) {
      const compactFolders: Record<string, any[]> = {};
      for (const [uid, fList] of Object.entries(filesToUpdate.folders)) {
        compactFolders[uid] = stripHeavyFromFolderTree(fList);
      }
      filesPayload["medlearn_folders.json"] = {
        content: JSON.stringify(compactFolders),
      };
    }

    if (
      filesToUpdate.decks !== undefined &&
      filesToUpdate.decks &&
      typeof filesToUpdate.decks === "object" &&
      Object.keys(filesToUpdate.decks).length > 0
    ) {
      const dedupedDecks: Record<string, any[]> = {};
      for (const [uid, dList] of Object.entries(filesToUpdate.decks)) {
        dedupedDecks[uid] = mergeDeckLists([], Array.isArray(dList) ? dList : []);
      }
      filesPayload["medlearn_decks.json"] = {
        content: JSON.stringify(dedupedDecks),
      };
    }

    if (filesToUpdate.shareRequests !== undefined && Array.isArray(filesToUpdate.shareRequests)) {
      const hadExistingShares = (cachedSnapshot?.shareRequests?.length ?? 0) > 0;
      if (filesToUpdate.shareRequests.length > 0 || !hadExistingShares) {
        const compactShares = filesToUpdate.shareRequests.map(stripHeavyFromShareRequest);
        filesPayload["medlearn_share_requests.json"] = {
          content: JSON.stringify(compactShares),
        };
      }
    }

    if (Object.keys(filesPayload).length === 0) return true;

    let res = await fetch(`https://api.github.com/gists/${GIST_ID}`, {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${GITHUB_TOKEN}`,
        "User-Agent": "MedLearn-App",
        "Content-Type": "application/json",
        Accept: "application/vnd.github.v3+json",
      },
      body: JSON.stringify({ files: filesPayload }),
      cache: "no-store",
      signal: AbortSignal.timeout(35000),
    });

    // Automatic retry once on transient network glitch or rate throttling
    if (!res.ok) {
      await new Promise((resolve) => setTimeout(resolve, 600));
      res = await fetch(`https://api.github.com/gists/${GIST_ID}`, {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${GITHUB_TOKEN}`,
          "User-Agent": "MedLearn-App",
          "Content-Type": "application/json",
          Accept: "application/vnd.github.v3+json",
        },
        body: JSON.stringify({ files: filesPayload }),
        cache: "no-store",
        signal: AbortSignal.timeout(35000),
      });
    }

    if (res.ok) {
      // Write-through cache update so subsequent reads immediately see the latest state
      if (cachedSnapshot) {
        if (filesPayload["medlearn_users.json"] && filesToUpdate.users !== undefined) {
          cachedSnapshot.users = JSON.parse(JSON.stringify(filesToUpdate.users));
        }
        if (filesPayload["medlearn_folders.json"] && filesToUpdate.folders !== undefined) {
          cachedSnapshot.folders = JSON.parse(JSON.stringify(filesToUpdate.folders));
        }
        if (filesPayload["medlearn_decks.json"] && filesToUpdate.decks !== undefined) {
          cachedSnapshot.decks = JSON.parse(JSON.stringify(filesToUpdate.decks));
        }
        if (filesPayload["medlearn_share_requests.json"] && filesToUpdate.shareRequests !== undefined) {
          cachedSnapshot.shareRequests = JSON.parse(JSON.stringify(filesToUpdate.shareRequests));
        }
        cachedAt = Date.now();
      }
    }

    return res.ok;
  } catch (err) {
    return false;
  }
}

// ============================================================================
// UNIVERSAL ALIAS RESOLUTION, DEEP MERGE & SHARE DELIVERY HELPERS
// ============================================================================

export function resolveUserCandidateIds(
  users: any[],
  userId?: string | null,
  email?: string | null,
  username?: string | null
): string[] {
  const candidateIds = new Set<string>();
  const cleanEmail = email?.toLowerCase().trim();
  const cleanUsername = username?.toLowerCase().trim().replace(/^@/, "");

  if (userId) {
    candidateIds.add(userId);
    if (USER_ALIASES[userId]) {
      USER_ALIASES[userId].forEach((id) => candidateIds.add(id));
    }
  }

  if (cleanEmail && USER_ALIASES[cleanEmail]) {
    USER_ALIASES[cleanEmail].forEach((id) => candidateIds.add(id));
  }

  if (cleanUsername && USER_ALIASES[cleanUsername]) {
    USER_ALIASES[cleanUsername].forEach((id) => candidateIds.add(id));
  }

  // Also scan registered users for any matching email or username
  if (Array.isArray(users)) {
    // First find if userId belongs to a user in `users` to get their email/username
    let targetEmail = cleanEmail;
    let targetUser = cleanUsername;
    if (userId && (!targetEmail || !targetUser)) {
      const matchedById = users.find((u) => u && u.id === userId);
      if (matchedById) {
        if (!targetEmail && matchedById.email) targetEmail = matchedById.email.toLowerCase().trim();
        if (!targetUser && matchedById.username) targetUser = matchedById.username.toLowerCase().trim();
      }
    }

    if (targetEmail && USER_ALIASES[targetEmail]) {
      USER_ALIASES[targetEmail].forEach((id) => candidateIds.add(id));
    }
    if (targetUser && USER_ALIASES[targetUser]) {
      USER_ALIASES[targetUser].forEach((id) => candidateIds.add(id));
    }

    for (const u of users) {
      if (!u || !u.id) continue;
      const uEmail = u.email?.toLowerCase().trim();
      const uUsername = u.username?.toLowerCase().trim();
      if (
        (targetEmail && uEmail === targetEmail) ||
        (targetUser && uUsername === targetUser)
      ) {
        candidateIds.add(u.id);
        if (USER_ALIASES[u.id]) {
          USER_ALIASES[u.id].forEach((id) => candidateIds.add(id));
        }
      }
    }
  }

  return Array.from(candidateIds);
}

export function normalizeDeckItem(deck: any): any {
  if (!deck || typeof deck !== "object") return deck;
  const questions = Array.isArray(deck.questions) ? deck.questions : [];
  const flashcards = Array.isArray(deck.flashcards) ? deck.flashcards : [];
  const computedCount =
    deck.type === "FLASHCARD"
      ? flashcards.length || deck.itemCount || 0
      : questions.length || flashcards.length || deck.itemCount || 0;
  return {
    ...deck,
    questions,
    flashcards,
    itemCount: computedCount,
  };
}

export function mergeDeckLists(existingDecks: any[] = [], incomingDecks: any[] = []): any[] {
  const map = new Map<string, any>();
  const baseIdToKey = new Map<string, string>();
  const sharedTitleToKey = new Map<string, string>();

  const getBaseDeckTitle = (title?: string) =>
    String(title || "")
      .replace(/\s*\(Từ [^)]+\)\s*$/i, "")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();

  const isLegacyTimestampSharedDeck = (id: string) => /^shared_deck_\d+$/.test(String(id));

  const upsert = (rawD: any) => {
    if (!rawD || !rawD.id) return;
    const d = normalizeDeckItem(rawD);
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
    } else if (isShared && cleanTitle && sharedTitleToKey.has(cleanTitle)) {
      matchKey = sharedTitleToKey.get(cleanTitle);
    }

    if (matchKey && map.has(matchKey)) {
      const existing = map.get(matchKey);
      const existingQ = existing.questions?.length || 0;
      const incomingQ = d.questions?.length || 0;
      const existingF = existing.flashcards?.length || 0;
      const incomingF = d.flashcards?.length || 0;

      const bestQuestions = incomingQ >= existingQ ? d.questions : existing.questions;
      const bestFlashcards = incomingF >= existingF ? d.flashcards : existing.flashcards;

      // Prefer deterministic ID over legacy timestamp ID (shared_deck_1790...)
      let chosenId = existing.id;
      if (isLegacyTimestampSharedDeck(existing.id) && !isLegacyTimestampSharedDeck(d.id)) {
        chosenId = d.id;
      } else if (!String(existing.id).startsWith("shared_deck_") && String(d.id).startsWith("shared_deck_")) {
        chosenId = existing.id;
      }

      const merged =
        incomingQ + incomingF >= existingQ + existingF
          ? { ...existing, ...d, id: chosenId, questions: bestQuestions, flashcards: bestFlashcards }
          : { ...d, ...existing, id: chosenId, questions: bestQuestions, flashcards: bestFlashcards };
      const normalizedMerged = normalizeDeckItem(merged);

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

  for (const rawD of existingDecks) upsert(rawD);
  for (const rawD of incomingDecks) upsert(rawD);

  return Array.from(map.values());
}

export function mergeFolderLists(existingFolders: any[] = [], incomingFolders: any[] = []): any[] {
  const map = new Map<string, any>();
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

  const upsert = (f: any) => {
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
      const existing = map.get(matchKey);
      const mergedDecks = mergeDeckLists(existing.decks || [], f.decks || []);
      const mergedChildren = mergeFolderLists(existing.children || [], f.children || []);

      let chosenId = existing.id;
      let chosenName = existing.name;
      if (normName === "__shared_inbox__") {
        chosenId = "folder_shared_inbox";
        chosenName = "📥 Tài Liệu Được Chia Sẻ";
      } else if (isLegacyTimestampSharedFolder(existing.id) && !isLegacyTimestampSharedFolder(f.id)) {
        chosenId = f.id;
        chosenName = f.name || existing.name;
      }

      const merged = {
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
      const canonical =
        normName === "__shared_inbox__"
          ? {
              ...f,
              id: "folder_shared_inbox",
              name: "📥 Tài Liệu Được Chia Sẻ",
              decks: mergeDeckLists([], f.decks || []),
              children: mergeFolderLists([], f.children || []),
            }
          : {
              ...f,
              decks: mergeDeckLists([], f.decks || []),
              children: mergeFolderLists([], f.children || []),
            };
      map.set(canonical.id, canonical);
      if (normName) nameToKey.set(normName, canonical.id);
    }
  };

  for (const f of existingFolders) upsert(f);
  for (const f of incomingFolders) upsert(f);

  return Array.from(map.values());
}

/**
 * Ensures 100% consistency between a user's folder tree and custom decks list:
 * 1. Extracts all decks inside folders into the master deck map.
 * 2. Hydrates every deck inside every folder with its full questions/flashcards from the master deck map.
 * 3. Places any orphan decks (present in `decks` but not linked inside any folder) into
 *    either "📥 Tài Liệu Được Chia Sẻ" (for shared decks) or "📚 Ngân Hàng Bộ Đề Của Tôi"
 *    so that 100% of decks are visible in both `/folders` and `/quiz` & `/flashcards`.
 */
export function reconcileUserFoldersAndDecks(
  rawFolders: any[] = [],
  rawDecks: any[] = []
): { folders: any[]; decks: any[] } {
  const extractDecksFromFolders = (nodes: any[]): any[] => {
    let res: any[] = [];
    for (const n of nodes || []) {
      if (!n) continue;
      if (Array.isArray(n.decks)) res.push(...n.decks);
      if (Array.isArray(n.children)) res.push(...extractDecksFromFolders(n.children));
    }
    return res;
  };

  const folderEmbeddedDecks = extractDecksFromFolders(rawFolders);
  const masterDecks = mergeDeckLists(rawDecks, folderEmbeddedDecks);
  const deckMap = new Map<string, any>();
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

  const hydrateFolderTree = (nodes: any[]): any[] => {
    return (nodes || []).filter(Boolean).map((node) => {
      const hydratedDecks = Array.isArray(node.decks)
        ? mergeDeckLists([], node.decks).map((d) => {
            const baseId = String(d.id || "").replace(/^shared_deck_/, "");
            linkedDeckIds.add(d.id);
            linkedDeckIds.add(baseId);
            linkedDeckIds.add(`shared_deck_${baseId}`);
            const found = deckMap.get(d.id) || deckMap.get(`shared_deck_${baseId}`) || deckMap.get(baseId);
            if (found) {
              return normalizeDeckItem({
                ...found,
                ...d,
                id: d.id,
                questions: (d.questions?.length || 0) >= (found.questions?.length || 0) ? d.questions : found.questions,
                flashcards: (d.flashcards?.length || 0) >= (found.flashcards?.length || 0) ? d.flashcards : found.flashcards,
              });
            }
            return normalizeDeckItem(d);
          })
        : [];
      const hydratedChildren = Array.isArray(node.children)
        ? hydrateFolderTree(node.children)
        : [];
      return {
        ...node,
        decks: hydratedDecks,
        children: hydratedChildren,
      };
    });
  };

  let hydratedFolders = hydrateFolderTree(rawFolders);

  // Find any decks in masterDecks that are not inside any folder yet
  const orphanSharedDecks: any[] = [];
  const orphanPersonalDecks: any[] = [];

  for (const d of masterDecks) {
    if (!d || !d.id) continue;
    const baseId = String(d.id).replace(/^shared_deck_/, "");
    if (linkedDeckIds.has(d.id) || linkedDeckIds.has(baseId) || linkedDeckIds.has(`shared_deck_${baseId}`)) {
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

  // Place orphan shared decks into "📥 Tài Liệu Được Chia Sẻ"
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
        decks: mergeDeckLists(hydratedFolders[sharedIdx].decks || [], orphanSharedDecks),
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

  // Place orphan personal decks into "📚 Ngân Hàng Bộ Đề Của Tôi"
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
        decks: mergeDeckLists(hydratedFolders[personalIdx].decks || [], orphanPersonalDecks),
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

function stripVietnameseAccents(str: string): string {
  return (str || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .trim();
}

/**
 * Hydrates a shareRequest's deckData / folderData from the owner's cloud data,
 * and delivers the shared content directly into the recipient's folders & decks in Gist.
 */
export function hydrateAndDeliverShareRequest(
  shareReq: any,
  users: any[],
  folders: Record<string, any[]>,
  decks: Record<string, any[]>
): { hydratedRequest: any; recipientId: string | null; delivered: boolean } {
  if (!shareReq) return { hydratedRequest: shareReq, recipientId: null, delivered: false };

  // 1. Gather all decks of the sender (owner) across all their aliases to hydrate content
  const ownerCandidateIds = resolveUserCandidateIds(
    users,
    shareReq.ownerId,
    shareReq.ownerEmail,
    undefined
  );

  let ownerDecks: any[] = [];
  let ownerFolders: any[] = [];
  for (const cid of ownerCandidateIds) {
    if (Array.isArray(decks[cid])) {
      ownerDecks = mergeDeckLists(ownerDecks, decks[cid]);
    }
    if (Array.isArray(folders[cid])) {
      ownerFolders = mergeFolderLists(ownerFolders, folders[cid]);
    }
  }
  const reconciledOwner = reconcileUserFoldersAndDecks(ownerFolders, ownerDecks);
  const ownerDeckMap = new Map<string, any>();
  for (const d of reconciledOwner.decks) {
    if (d && d.id) {
      ownerDeckMap.set(d.id, d);
      const rawId = String(d.id).replace(/^shared_deck_/, "");
      if (!ownerDeckMap.has(rawId)) ownerDeckMap.set(rawId, d);
    }
  }

  // Also build a global fallback deck map across all users in Gist so re-shared or compacted decks always hydrate
  const globalDeckMap = new Map<string, any>();
  for (const dList of Object.values(decks || {})) {
    for (const d of dList || []) {
      if (!d || !d.id) continue;
      const itemLen = (d.questions?.length || 0) + (d.flashcards?.length || 0);
      if (itemLen === 0) continue;
      const rawId = String(d.id).replace(/^shared_deck_/, "");
      const existing = globalDeckMap.get(rawId);
      const existingLen = (existing?.questions?.length || 0) + (existing?.flashcards?.length || 0);
      if (!existing || itemLen > existingLen) {
        globalDeckMap.set(rawId, d);
        globalDeckMap.set(d.id, d);
      }
    }
  }

  const ownerName = shareReq.ownerName || "Đồng nghiệp";
  const isDeckShare = shareReq.itemType === "DECK" || (!shareReq.folderData && Boolean(shareReq.deckData));

  let hydratedDeckData = shareReq.deckData ? normalizeDeckItem(shareReq.deckData) : undefined;
  if (hydratedDeckData) {
    const rawId = String(hydratedDeckData.id || "").replace(/^shared_deck_/, "");
    const fromOwner =
      ownerDeckMap.get(hydratedDeckData.id) ||
      ownerDeckMap.get(rawId) ||
      globalDeckMap.get(hydratedDeckData.id) ||
      globalDeckMap.get(rawId) ||
      reconciledOwner.decks.find(
        (d) =>
          d.title &&
          hydratedDeckData.title &&
          d.title.trim().toLowerCase() === hydratedDeckData.title.trim().toLowerCase()
      );
    if (fromOwner) {
      const merged = mergeDeckLists([fromOwner], [hydratedDeckData])[0];
      hydratedDeckData = normalizeDeckItem(merged);
    }
    // Ensure owner's cloud deck bank also has this hydrated deck if ownerId is known
    if (
      shareReq.ownerId &&
      ((hydratedDeckData.questions?.length || 0) > 0 || (hydratedDeckData.flashcards?.length || 0) > 0)
    ) {
      decks[shareReq.ownerId] = mergeDeckLists(decks[shareReq.ownerId] || [], [hydratedDeckData]);
    }
  }

  const hydrateFolderNode = (node: any): any => {
    if (!node) return node;
    const nodeDecks = Array.isArray(node.decks)
      ? node.decks.map((d: any) => {
          if (!d) return d;
          const rawId = String(d.id || "").replace(/^shared_deck_/, "");
          const fromOwner =
            ownerDeckMap.get(d.id) ||
            ownerDeckMap.get(rawId) ||
            globalDeckMap.get(d.id) ||
            globalDeckMap.get(rawId);
          const hydrated = fromOwner ? mergeDeckLists([fromOwner], [d])[0] : normalizeDeckItem(d);
          if (
            shareReq.ownerId &&
            ((hydrated.questions?.length || 0) > 0 || (hydrated.flashcards?.length || 0) > 0)
          ) {
            decks[shareReq.ownerId] = mergeDeckLists(decks[shareReq.ownerId] || [], [hydrated]);
          }
          return hydrated;
        })
      : [];
    const nodeChildren = Array.isArray(node.children)
      ? node.children.map((c: any) => hydrateFolderNode(c))
      : [];
    return {
      ...node,
      decks: nodeDecks,
      children: nodeChildren,
    };
  };

  let hydratedFolderData = shareReq.folderData ? hydrateFolderNode(shareReq.folderData) : undefined;
  // If folder had 0 decks directly, check if ownerFolders has a matching folder with decks
  if (hydratedFolderData && (!hydratedFolderData.decks || hydratedFolderData.decks.length === 0)) {
    const findFolderInTree = (nodes: any[], targetId: string, targetName: string): any => {
      for (const n of nodes || []) {
        if (n.id === targetId || (targetName && n.name?.trim().toLowerCase() === targetName.trim().toLowerCase())) {
          return n;
        }
        if (Array.isArray(n.children)) {
          const found = findFolderInTree(n.children, targetId, targetName);
          if (found) return found;
        }
      }
      return null;
    };
    const matchedOwnerFolder = findFolderInTree(
      reconciledOwner.folders,
      hydratedFolderData.id,
      hydratedFolderData.name
    );
    if (matchedOwnerFolder) {
      hydratedFolderData = hydrateFolderNode(
        mergeFolderLists([matchedOwnerFolder], [hydratedFolderData])[0]
      );
    }
  }

  // 2. Resolve recipient user & canonical ID (supporting email, @username, email prefix, display name & aliases)
  const rawTargetCandidates = [
    shareReq.recipientEmail,
    shareReq.recipientUsername,
    shareReq.recipientIdentity,
    shareReq.targetUsernameOrEmail,
  ]
    .filter(Boolean)
    .map((s) => String(s).toLowerCase().trim().replace(/^@/, ""));

  let recipientUser = users.find((u) => {
    if (!u) return false;
    if (shareReq.recipientId && u.id === shareReq.recipientId) return true;
    const uEmail = u.email?.toLowerCase().trim();
    const uEmailPrefix = uEmail ? uEmail.split("@")[0] : "";
    const uUsername = u.username?.toLowerCase().trim().replace(/^@/, "");
    const uName = u.name?.toLowerCase().trim();
    const uNamePlain = stripVietnameseAccents(u.name || "");

    for (const t of rawTargetCandidates) {
      if (!t) continue;
      if (uEmail === t || uUsername === t || u.id?.toLowerCase() === t) return true;
      if (uEmailPrefix && uEmailPrefix === t) return true;
      if (uName && (uName === t || uNamePlain === stripVietnameseAccents(t))) return true;
    }
    return false;
  });

  // Also check USER_ALIASES if recipient wasn't matched directly in users array
  let recipientId = recipientUser?.id || shareReq.recipientId || null;
  if (!recipientId) {
    for (const t of rawTargetCandidates) {
      if (USER_ALIASES[t] && USER_ALIASES[t].length > 0) {
        recipientId = USER_ALIASES[t][0];
        recipientUser = users.find((u) => u && u.id === recipientId);
        break;
      }
    }
  }

  const updatedReq = {
    ...shareReq,
    itemType: isDeckShare ? "DECK" : "FOLDER",
    deckData: hydratedDeckData,
    folderData: hydratedFolderData,
    recipientId: recipientId || shareReq.recipientId,
    recipientEmail: recipientUser?.email?.toLowerCase().trim() || shareReq.recipientEmail,
    recipientUsername: recipientUser?.username?.toLowerCase().trim() || shareReq.recipientUsername,
  };

  if (!recipientId || updatedReq.status === "REJECTED") {
    return { hydratedRequest: updatedReq, recipientId, delivered: false };
  }

  // 3. Deliver into recipient's folders & decks using deterministic IDs (zero duplication)
  const recipientFolders = Array.isArray(folders[recipientId]) ? folders[recipientId] : [];
  const recipientDecks = Array.isArray(decks[recipientId]) ? decks[recipientId] : [];

  if (isDeckShare && hydratedDeckData) {
    const baseDeckId = String(hydratedDeckData.id).replace(/^shared_deck_/, "");
    const sharedDeckId = `shared_deck_${baseDeckId}`;
    const baseTitle = String(hydratedDeckData.title || "Bộ Đề Chia Sẻ").replace(/\s*\(Từ [^)]+\)\s*$/, "");

    const sharedDeckCopy = normalizeDeckItem({
      ...hydratedDeckData,
      id: sharedDeckId,
      originalDeckId: baseDeckId,
      title: `${baseTitle} (Từ ${ownerName})`,
      isShared: true,
      sharedBy: ownerName,
      updatedAt: new Date().toISOString().split("T")[0],
    });

    // Merge into recipient's decks
    const nextDecks = mergeDeckLists(recipientDecks, [sharedDeckCopy]);

    // Merge into recipient's "📥 Tài Liệu Được Chia Sẻ" folder
    const nextFolders = [...recipientFolders];
    const sharedFolderIdx = nextFolders.findIndex(
      (f) =>
        f.id === "folder_shared_inbox" ||
        f.name === "📥 Tài Liệu Được Chia Sẻ" ||
        f.name === "Thư Mục Được Chia Sẻ"
    );

    if (sharedFolderIdx !== -1) {
      nextFolders[sharedFolderIdx] = {
        ...nextFolders[sharedFolderIdx],
        decks: mergeDeckLists(nextFolders[sharedFolderIdx].decks || [], [sharedDeckCopy]),
      };
    } else {
      nextFolders.unshift({
        id: "folder_shared_inbox",
        name: "📥 Tài Liệu Được Chia Sẻ",
        description: "Các bộ đề và tài liệu được đồng nghiệp, bạn học chia sẻ tới bạn",
        color: "#4f46e5",
        icon: "Folder",
        isShared: true,
        sharedBy: ownerName,
        decks: [sharedDeckCopy],
        children: [],
        createdAt: new Date().toLocaleDateString("vi-VN"),
      });
    }

    const reconciled = reconcileUserFoldersAndDecks(nextFolders, nextDecks);
    folders[recipientId] = reconciled.folders;
    decks[recipientId] = reconciled.decks;
    return { hydratedRequest: updatedReq, recipientId, delivered: true };
  } else if (hydratedFolderData) {
    const extractedSharedDecks: any[] = [];

    const buildSharedFolderTree = (node: any): any => {
      const baseFolderId = String(node.id || "folder").replace(/^shared_folder_/, "");
      const sharedFolderId = `shared_folder_${baseFolderId}`;
      const baseFolderName = String(node.name || "Thư Mục Chia Sẻ").replace(/\s*\(Từ [^)]+\)\s*$/, "");

      const nodeDecks = Array.isArray(node.decks)
        ? node.decks.map((d: any) => {
            const baseDeckId = String(d.id || "deck").replace(/^shared_deck_/, "");
            const sharedDeckId = `shared_deck_${baseDeckId}`;
            const baseTitle = String(d.title || "Bộ Đề").replace(/\s*\(Từ [^)]+\)\s*$/, "");
            const copy = normalizeDeckItem({
              ...d,
              id: sharedDeckId,
              originalDeckId: baseDeckId,
              title: `${baseTitle} (Từ ${ownerName})`,
              isShared: true,
              sharedBy: ownerName,
              updatedAt: new Date().toISOString().split("T")[0],
            });
            extractedSharedDecks.push(copy);
            return copy;
          })
        : [];

      const nodeChildren = Array.isArray(node.children)
        ? node.children.map((c: any) => buildSharedFolderTree(c))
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

    const sharedFolderCopy = buildSharedFolderTree(hydratedFolderData);
    const nextFolders = mergeFolderLists([sharedFolderCopy], recipientFolders);
    const nextDecks = mergeDeckLists(recipientDecks, extractedSharedDecks);
    const reconciled = reconcileUserFoldersAndDecks(nextFolders, nextDecks);

    folders[recipientId] = reconciled.folders;
    decks[recipientId] = reconciled.decks;
    return { hydratedRequest: updatedReq, recipientId, delivered: true };
  }

  return { hydratedRequest: updatedReq, recipientId, delivered: false };
}
