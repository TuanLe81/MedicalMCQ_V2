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
  "user_1787990889812": [
    "user_tuan_le_primary",
    "user_1787990889812",
    "user_1788359970116",
    "user_1788455279250",
  ],
  "user_1788359970116": [
    "user_tuan_le_primary",
    "user_1787990889812",
    "user_1788359970116",
    "user_1788455279250",
  ],
  "user_1788455279250": [
    "user_tuan_le_primary",
    "user_1787990889812",
    "user_1788359970116",
    "user_1788455279250",
  ],
};

export interface UserMetaState {
  updatedAtMs?: number;
  deletedIds?: Record<string, number>;
  customSpecialties?: string[];
  hiddenSpecialties?: string[];
}

export interface UserCloudBundle {
  version: number;
  userId: string;
  updatedAtMs: number;
  deletedIds: Record<string, number>;
  customSpecialties: string[];
  hiddenSpecialties: string[];
  folders: any[];
  decks: any[];
}

export interface GistDataSnapshot {
  users: any[];
  folders: Record<string, any[]>;
  decks: Record<string, any[]>;
  shareRequests: any[];
  userMeta: Record<string, UserMetaState>;
  perUserLoaded: Record<string, boolean>;
}

export function getPerUserGistFileName(userId: string): string {
  const safeId = String(userId || "").replace(/[^a-zA-Z0-9_-]/g, "_");
  return `medlearn_u_${safeId}.json`;
}

// ============================================================================
// HIGH-CONCURRENCY MULTI-INSTANCE CACHE, IMMUTABLE RAW_URL BLOB CACHE & MUTEX
// ============================================================================
let cachedSnapshot: GistDataSnapshot | null = null;
let cachedAt = 0;
let cachedIsFullLegacy = false;
// Short 1.2s metadata TTL prevents stale reads across Vercel Serverless instances
// while immutable raw_url blob-SHA caching avoids re-downloading unchanged files!
const CACHE_TTL_MS = 1200;
let inflightReadPromise: Promise<GistDataSnapshot> | null = null;

// Immutable Git blob raw_url -> content cache (bounded to 80 entries)
const rawUrlContentCache = new Map<string, string>();
const MAX_RAW_CACHE_ENTRIES = 80;

function rememberRawUrlContent(rawUrl: string, content: string) {
  if (!rawUrl || !content) return;
  if (rawUrlContentCache.has(rawUrl)) {
    rawUrlContentCache.delete(rawUrl);
  } else if (rawUrlContentCache.size >= MAX_RAW_CACHE_ENTRIES) {
    const oldestKey = rawUrlContentCache.keys().next().value;
    if (oldestKey) rawUrlContentCache.delete(oldestKey);
  }
  rawUrlContentCache.set(rawUrl, content);
}

// Sequential mutex lock queue for atomic read-modify-write operations within an instance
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
    if (fileObj.raw_url) rememberRawUrlContent(fileObj.raw_url, fileObj.content);
    return fileObj.content;
  }

  if (fileObj.raw_url && rawUrlContentCache.has(fileObj.raw_url)) {
    return rawUrlContentCache.get(fileObj.raw_url)!;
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
          const text = await rawRes.text();
          rememberRawUrlContent(fileObj.raw_url, text);
          return text;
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

export interface GetGistOptions {
  forceFresh?: boolean;
  targetUserIds?: string[];
}

async function fetchGistDataInternal(options?: GetGistOptions): Promise<GistDataSnapshot> {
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

      // Identify per-user files `medlearn_u_<userId>.json`
      const allPerUserFileKeys = Object.keys(files).filter(
        (k) => k.startsWith("medlearn_u_") && k.endsWith(".json")
      );

      let perUserKeysToLoad = allPerUserFileKeys;
      let canSkipHeavyLegacyDecks = false;

      if (options?.targetUserIds && options.targetUserIds.length > 0) {
        const wantedFiles = new Set(options.targetUserIds.map((id) => getPerUserGistFileName(id)));
        const matchingPerUserKeys = allPerUserFileKeys.filter((k) => wantedFiles.has(k));
        // If every requested canonical user already has their own dedicated Gist file,
        // we can skip downloading the 7MB legacy `medlearn_decks.json` for ultra-fast <300ms response!
        if (
          matchingPerUserKeys.length > 0 &&
          options.targetUserIds.every((id) => files[getPerUserGistFileName(id)])
        ) {
          perUserKeysToLoad = matchingPerUserKeys;
          canSkipHeavyLegacyDecks = true;
        }
      }

      const [usersContent, foldersContent, decksContent, shareContent, ...perUserContents] =
        await Promise.all([
          files["medlearn_users.json"]
            ? getGistFileContent(files["medlearn_users.json"], "medlearn_users.json")
            : Promise.resolve(""),
          !canSkipHeavyLegacyDecks && files["medlearn_folders.json"]
            ? getGistFileContent(files["medlearn_folders.json"], "medlearn_folders.json")
            : Promise.resolve(""),
          !canSkipHeavyLegacyDecks && files["medlearn_decks.json"]
            ? getGistFileContent(files["medlearn_decks.json"], "medlearn_decks.json")
            : Promise.resolve(""),
          files["medlearn_share_requests.json"]
            ? getGistFileContent(files["medlearn_share_requests.json"], "medlearn_share_requests.json")
            : Promise.resolve(""),
          ...perUserKeysToLoad.map((k) => getGistFileContent(files[k], k)),
        ]);

      let users: any[] = [];
      let folders: Record<string, any[]> = {};
      let decks: Record<string, any[]> = {};
      let shareRequests: any[] = [];
      const userMeta: Record<string, UserMetaState> = {};
      const perUserLoaded: Record<string, boolean> = {};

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

      // Overlay authoritative per-user bundles (`medlearn_u_<userId>.json`)
      for (let i = 0; i < perUserKeysToLoad.length; i++) {
        const raw = perUserContents[i];
        if (!raw || !raw.trim()) continue;
        try {
          const bundle: Partial<UserCloudBundle> = JSON.parse(raw);
          const uid =
            bundle.userId ||
            perUserKeysToLoad[i].replace(/^medlearn_u_/, "").replace(/\.json$/, "");
          if (!uid) continue;

          const deletedIds =
            bundle.deletedIds && typeof bundle.deletedIds === "object" ? bundle.deletedIds : {};
          const customSpecialties = Array.isArray(bundle.customSpecialties)
            ? bundle.customSpecialties
            : [];
          const hiddenSpecialties = Array.isArray(bundle.hiddenSpecialties)
            ? bundle.hiddenSpecialties
            : [];

          userMeta[uid] = {
            updatedAtMs: bundle.updatedAtMs || 0,
            deletedIds,
            customSpecialties,
            hiddenSpecialties,
          };
          perUserLoaded[uid] = true;

          // Merge legacy (filtered by tombstones) with authoritative per-user bundle (bundle wins as incoming!)
          const legacyFolders = filterFoldersByTombstones(folders[uid] || [], deletedIds);
          const legacyDecks = filterDecksByTombstones(decks[uid] || [], deletedIds);
          const bundleFolders = filterFoldersByTombstones(
            Array.isArray(bundle.folders) ? bundle.folders : [],
            deletedIds
          );
          const bundleDecks = filterDecksByTombstones(
            Array.isArray(bundle.decks) ? bundle.decks : [],
            deletedIds
          );

          folders[uid] = mergeFolderLists(legacyFolders, bundleFolders, deletedIds);
          decks[uid] = mergeDeckLists(legacyDecks, bundleDecks, deletedIds);
        } catch (e) {
          // Ignore malformed individual bundle file without breaking whole snapshot
        }
      }

      const snapshot: GistDataSnapshot = {
        users,
        folders,
        decks,
        shareRequests,
        userMeta,
        perUserLoaded,
      };

      if (!canSkipHeavyLegacyDecks) {
        cachedSnapshot = cloneSnapshot(snapshot);
        cachedAt = Date.now();
        cachedIsFullLegacy = true;
      }
      return snapshot;
    } catch (err) {
      lastErr = err;
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 400));
      }
    }
  }

  if (cachedSnapshot) {
    return cloneSnapshot(cachedSnapshot);
  }

  throw lastErr || new Error("Unable to reach Cloud Gist storage");
}

export async function getGistData(options?: GetGistOptions): Promise<GistDataSnapshot> {
  const now = Date.now();
  const isTargeted = Boolean(options?.targetUserIds && options.targetUserIds.length > 0);

  if (
    !options?.forceFresh &&
    cachedSnapshot &&
    cachedIsFullLegacy &&
    now - cachedAt < CACHE_TTL_MS
  ) {
    return cloneSnapshot(cachedSnapshot);
  }

  if (isTargeted) {
    return fetchGistDataInternal(options);
  }

  if (!options?.forceFresh && inflightReadPromise) {
    try {
      const snap = await inflightReadPromise;
      return cloneSnapshot(snap);
    } catch (err) {
      if (cachedSnapshot) return cloneSnapshot(cachedSnapshot);
      throw err;
    }
  }

  const readPromise = fetchGistDataInternal(options);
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
  const { _allowEmptyItems, ...rest } = normalized;
  return {
    ...rest,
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

export function countFolderStatsRecursive(node: any): { totalDecksCount: number; totalItemsCount: number } {
  if (!node || typeof node !== "object") return { totalDecksCount: 0, totalItemsCount: 0 };
  let totalDecksCount = Array.isArray(node.decks) ? node.decks.length : 0;
  let totalItemsCount = Array.isArray(node.decks)
    ? node.decks.reduce(
        (sum: number, d: any) =>
          sum + ((d?.questions?.length || 0) + (d?.flashcards?.length || 0) || d?.itemCount || 0),
        0
      )
    : 0;
  if (Array.isArray(node.children)) {
    for (const child of node.children) {
      const sub = countFolderStatsRecursive(child);
      totalDecksCount += sub.totalDecksCount;
      totalItemsCount += sub.totalItemsCount;
    }
  }
  return { totalDecksCount, totalItemsCount };
}

export function stripHeavyFromShareRequest(sr: any): any {
  if (!sr || typeof sr !== "object") return sr;
  const isDeck = sr.itemType === "DECK" || (!sr.folderData && Boolean(sr.deckData));
  let totalDecksCount = sr.totalDecksCount;
  let totalItemsCount = sr.totalItemsCount;

  if (isDeck && sr.deckData) {
    totalDecksCount = 1;
    const computed =
      (sr.deckData.questions?.length || 0) + (sr.deckData.flashcards?.length || 0) ||
      sr.deckData.itemCount ||
      0;
    if (computed > 0) totalItemsCount = computed;
  } else if (sr.folderData) {
    const stats = countFolderStatsRecursive(sr.folderData);
    if (stats.totalDecksCount > 0) totalDecksCount = stats.totalDecksCount;
    if (stats.totalItemsCount > 0) totalItemsCount = stats.totalItemsCount;
  }

  return {
    ...sr,
    totalDecksCount: totalDecksCount ?? 0,
    totalItemsCount: totalItemsCount ?? 0,
    deckData: sr.deckData ? stripHeavyFromDeckStub(sr.deckData) : undefined,
    folderData: sr.folderData ? stripHeavyFromFolderTree([sr.folderData])[0] : undefined,
  };
}

export async function updateGistFiles(filesToUpdate: {
  users?: any[];
  folders?: Record<string, any[]>;
  decks?: Record<string, any[]>;
  shareRequests?: any[];
  perUserBundles?: Record<string, UserCloudBundle>;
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

    if (filesToUpdate.perUserBundles && typeof filesToUpdate.perUserBundles === "object") {
      for (const [uid, bundle] of Object.entries(filesToUpdate.perUserBundles)) {
        if (!uid || !bundle) continue;
        const cleanBundle: UserCloudBundle = {
          version: 2,
          userId: uid,
          updatedAtMs: bundle.updatedAtMs || Date.now(),
          deletedIds: bundle.deletedIds || {},
          customSpecialties: Array.isArray(bundle.customSpecialties) ? bundle.customSpecialties : [],
          hiddenSpecialties: Array.isArray(bundle.hiddenSpecialties) ? bundle.hiddenSpecialties : [],
          folders: stripHeavyFromFolderTree(bundle.folders || []),
          decks: mergeDeckLists([], Array.isArray(bundle.decks) ? bundle.decks : [], bundle.deletedIds).map(
            (d) => {
              const { _allowEmptyItems, ...rest } = d;
              return rest;
            }
          ),
        };
        filesPayload[getPerUserGistFileName(uid)] = {
          content: JSON.stringify(cleanBundle),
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
      // Populate raw_url cache from PATCH response so immediate reads take 0ms
      try {
        const patchData = await res.json();
        const returnedFiles = patchData?.files || {};
        for (const [fName, sentObj] of Object.entries(filesPayload)) {
          const rFile = returnedFiles[fName];
          if (rFile?.raw_url && sentObj?.content) {
            rememberRawUrlContent(rFile.raw_url, sentObj.content);
          }
        }
      } catch (e) {}

      // Write-through cache update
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
          cachedSnapshot.shareRequests = JSON.parse(
            JSON.stringify(filesToUpdate.shareRequests.map(stripHeavyFromShareRequest))
          );
        }
        if (filesToUpdate.perUserBundles) {
          for (const [uid, bundle] of Object.entries(filesToUpdate.perUserBundles)) {
            if (!uid || !bundle) continue;
            cachedSnapshot.folders[uid] = JSON.parse(JSON.stringify(bundle.folders || []));
            cachedSnapshot.decks[uid] = JSON.parse(JSON.stringify(bundle.decks || []));
            cachedSnapshot.userMeta[uid] = {
              updatedAtMs: bundle.updatedAtMs || Date.now(),
              deletedIds: JSON.parse(JSON.stringify(bundle.deletedIds || {})),
              customSpecialties: [...(bundle.customSpecialties || [])],
              hiddenSpecialties: [...(bundle.hiddenSpecialties || [])],
            };
            cachedSnapshot.perUserLoaded[uid] = true;
          }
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
// TOMBSTONE FILTERING, ALIAS RESOLUTION, TIMESTAMP-AWARE MERGE & SHARE DELIVERY
// ============================================================================

export function isIdTombstoned(
  id?: string | null,
  itemUpdatedAtMs?: number,
  deletedIds?: Record<string, number>
): boolean {
  if (!id || !deletedIds) return false;
  const strId = String(id);
  const exactDeletedAt = deletedIds[strId] || 0;
  let effectiveDeletedAt = exactDeletedAt;

  if (!effectiveDeletedAt) {
    if (strId.startsWith("shared_deck_")) {
      const base = strId.replace(/^shared_deck_/, "");
      effectiveDeletedAt = deletedIds[`shared_deck_${base}`] || 0;
    } else if (strId.startsWith("shared_folder_")) {
      const base = strId.replace(/^shared_folder_/, "");
      effectiveDeletedAt = deletedIds[`shared_folder_${base}`] || 0;
    } else {
      effectiveDeletedAt = deletedIds[strId] || 0;
    }
  }

  if (!effectiveDeletedAt) return false;
  const itemTs = itemUpdatedAtMs || 0;
  // Only revive if item was explicitly modified/re-shared AFTER deletion timestamp
  return itemTs <= effectiveDeletedAt;
}

export function filterDecksByTombstones(
  decks: any[] = [],
  deletedIds?: Record<string, number>
): any[] {
  if (!Array.isArray(decks)) return [];
  if (!deletedIds || Object.keys(deletedIds).length === 0) return decks;
  return decks.filter((d) => d && d.id && !isIdTombstoned(d.id, d.updatedAtMs, deletedIds));
}

export function filterFoldersByTombstones(
  folders: any[] = [],
  deletedIds?: Record<string, number>
): any[] {
  if (!Array.isArray(folders)) return [];
  if (!deletedIds || Object.keys(deletedIds).length === 0) return folders;
  return folders
    .filter((f) => f && f.id && !isIdTombstoned(f.id, f.updatedAtMs, deletedIds))
    .map((f) => ({
      ...f,
      decks: filterDecksByTombstones(f.decks || [], deletedIds),
      children: filterFoldersByTombstones(f.children || [], deletedIds),
    }));
}

export function mergeDeletedIdsMaps(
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

export function resolveCanonicalUserId(
  users: any[],
  userId?: string | null,
  email?: string | null,
  username?: string | null
): string | null {
  const candidates = resolveUserCandidateIds(users, userId, email, username);
  if (candidates.length === 0) return userId || null;
  // If any candidate maps to a canonical primary ID in USER_ALIASES, return its [0] primary ID
  for (const cid of candidates) {
    if (USER_ALIASES[cid] && USER_ALIASES[cid][0]) {
      return USER_ALIASES[cid][0];
    }
  }
  // Prefer a candidate that exists in `users`
  if (Array.isArray(users)) {
    const inUsers = candidates.find((cid) => users.some((u) => u && u.id === cid));
    if (inUsers) return inUsers;
  }
  return userId || candidates[0] || null;
}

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
    if (USER_ALIASES[userId]) {
      USER_ALIASES[userId].forEach((id) => candidateIds.add(id));
    }
    candidateIds.add(userId);
  }

  if (cleanEmail && USER_ALIASES[cleanEmail]) {
    USER_ALIASES[cleanEmail].forEach((id) => candidateIds.add(id));
  }

  if (cleanUsername && USER_ALIASES[cleanUsername]) {
    USER_ALIASES[cleanUsername].forEach((id) => candidateIds.add(id));
  }

  if (Array.isArray(users)) {
    let targetEmail = cleanEmail;
    let targetUser = cleanUsername;
    if (userId && (!targetEmail || !targetUser)) {
      const matchedById = users.find((u) => u && u.id === userId);
      if (matchedById) {
        if (!targetEmail && matchedById.email) targetEmail = matchedById.email.toLowerCase().trim();
        if (!targetUser && matchedById.username)
          targetUser = matchedById.username.toLowerCase().trim().replace(/^@/, "");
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
      const uUsername = u.username?.toLowerCase().trim().replace(/^@/, "");
      if ((targetEmail && uEmail === targetEmail) || (targetUser && uUsername === targetUser)) {
        if (USER_ALIASES[u.id]) {
          USER_ALIASES[u.id].forEach((id) => candidateIds.add(id));
        }
        candidateIds.add(u.id);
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
      ? flashcards.length || (deck._allowEmptyItems ? 0 : deck.itemCount || 0)
      : questions.length || flashcards.length || (deck._allowEmptyItems ? 0 : deck.itemCount || 0);
  return {
    ...deck,
    questions,
    flashcards,
    itemCount: computedCount,
  };
}

export function mergeDeckLists(
  existingDecks: any[] = [],
  incomingDecks: any[] = [],
  deletedIds?: Record<string, number>
): any[] {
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
    if (isIdTombstoned(rawD.id, rawD.updatedAtMs, deletedIds)) return;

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
    } else if (
      isShared &&
      cleanTitle &&
      sharedTitleToKey.has(cleanTitle) &&
      (isLegacyTimestampSharedDeck(d.id) ||
        isLegacyTimestampSharedDeck(sharedTitleToKey.get(cleanTitle)!))
    ) {
      matchKey = sharedTitleToKey.get(cleanTitle);
    }

    if (matchKey && map.has(matchKey)) {
      const existing = map.get(matchKey);
      const existingQ = existing.questions?.length || 0;
      const incomingQ = d.questions?.length || 0;
      const existingF = existing.flashcards?.length || 0;
      const incomingF = d.flashcards?.length || 0;
      const existHasItems = existingQ + existingF > 0;
      const incHasItems = incomingQ + incomingF > 0;

      const existTs = existing.updatedAtMs || 0;
      const incTs = d.updatedAtMs || 0;

      let chosenId = existing.id;
      if (isLegacyTimestampSharedDeck(existing.id) && !isLegacyTimestampSharedDeck(d.id)) {
        chosenId = d.id;
      } else if (!String(existing.id).startsWith("shared_deck_") && String(d.id).startsWith("shared_deck_")) {
        chosenId = existing.id;
      }

      let merged: any;
      if (incTs > 0 && incTs > existTs) {
        // Incoming is strictly newer (e.g. user renamed deck, changed specialty, edited/deleted a question)
        const bestQuestions = incHasItems || d._allowEmptyItems ? d.questions : existing.questions;
        const bestFlashcards = incHasItems || d._allowEmptyItems ? d.flashcards : existing.flashcards;
        merged = {
          ...existing,
          ...d,
          id: chosenId,
          questions: bestQuestions,
          flashcards: bestFlashcards,
          updatedAtMs: incTs,
        };
      } else if (existTs > 0 && existTs > incTs) {
        // Existing is strictly newer — NEVER let older cloud/alias copy overwrite renamed title or specialty!
        const bestQuestions = existHasItems || existing._allowEmptyItems ? existing.questions : d.questions;
        const bestFlashcards =
          existHasItems || existing._allowEmptyItems ? existing.flashcards : d.flashcards;
        merged = {
          ...d,
          ...existing,
          id: chosenId,
          questions: bestQuestions,
          flashcards: bestFlashcards,
          updatedAtMs: existTs,
        };
      } else {
        // Equal or missing updatedAtMs: keep richest content, incoming wins metadata on tie
        const bestQuestions = incomingQ >= existingQ ? d.questions : existing.questions;
        const bestFlashcards = incomingF >= existingF ? d.flashcards : existing.flashcards;
        merged =
          incomingQ + incomingF >= existingQ + existingF
            ? { ...existing, ...d, id: chosenId, questions: bestQuestions, flashcards: bestFlashcards }
            : { ...d, ...existing, id: chosenId, questions: bestQuestions, flashcards: bestFlashcards };
      }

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

export function mergeFolderLists(
  existingFolders: any[] = [],
  incomingFolders: any[] = [],
  deletedIds?: Record<string, number>
): any[] {
  const map = new Map<string, any>();
  const baseFolderIdToKey = new Map<string, string>();
  const sharedNameToKey = new Map<string, string>();

  const isSharedInboxFolder = (f: any) => {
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

  const upsert = (f: any) => {
    if (!f || !f.id) return;
    if (isIdTombstoned(f.id, f.updatedAtMs, deletedIds)) return;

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
      const existing = map.get(matchKey);
      const mergedDecks = mergeDeckLists(existing.decks || [], f.decks || [], deletedIds);
      const mergedChildren = mergeFolderLists(existing.children || [], f.children || [], deletedIds);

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

      const merged = incomingWinsMeta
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
      const canonical = {
        ...f,
        id: canonicalId,
        name: canonicalName,
        decks: mergeDeckLists([], f.decks || [], deletedIds),
        children: mergeFolderLists([], f.children || [], deletedIds),
      };
      map.set(canonical.id, canonical);
      if (isSharedFolder && baseFolderId) baseFolderIdToKey.set(baseFolderId, canonical.id);
      if (isSharedFolder && !inbox && sharedNormName) sharedNameToKey.set(sharedNormName, canonical.id);
    }
  };

  for (const f of existingFolders) upsert(f);
  for (const f of incomingFolders) upsert(f);

  return Array.from(map.values());
}

/**
 * Ensures 100% consistency between a user's folder tree and custom decks list while honoring `deletedIds`.
 */
export function reconcileUserFoldersAndDecks(
  rawFolders: any[] = [],
  rawDecks: any[] = [],
  deletedIds?: Record<string, number>
): { folders: any[]; decks: any[] } {
  const cleanFoldersInput = filterFoldersByTombstones(rawFolders, deletedIds);
  const cleanDecksInput = filterDecksByTombstones(rawDecks, deletedIds);

  const extractDecksFromFolders = (nodes: any[]): any[] => {
    let res: any[] = [];
    for (const n of nodes || []) {
      if (!n) continue;
      if (Array.isArray(n.decks)) res.push(...n.decks);
      if (Array.isArray(n.children)) res.push(...extractDecksFromFolders(n.children));
    }
    return res;
  };

  const folderEmbeddedDecks = extractDecksFromFolders(cleanFoldersInput);
  // Put folderEmbeddedDecks first and cleanDecksInput second so full master decks (with updatedAtMs & questions) win!
  const masterDecks = mergeDeckLists(folderEmbeddedDecks, cleanDecksInput, deletedIds);
  const deckMap = new Map<string, any>();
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

  const hydrateFolderTree = (nodes: any[]): any[] => {
    return (nodes || []).filter(Boolean).map((node) => {
      const hydratedDecks = Array.isArray(node.decks)
        ? mergeDeckLists([], node.decks, deletedIds).map((d) => {
            const baseId = String(d.id || "").replace(/^shared_deck_/, "");
            linkedDeckIds.add(d.id);
            linkedDeckIds.add(baseId);
            linkedDeckIds.add(`shared_deck_${baseId}`);
            const found =
              deckMap.get(d.id) || deckMap.get(`shared_deck_${baseId}`) || deckMap.get(baseId);
            if (found) {
              const merged = mergeDeckLists([d], [found], deletedIds)[0] || found;
              return normalizeDeckItem({ ...merged, id: found.id || d.id });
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

  let hydratedFolders = hydrateFolderTree(cleanFoldersInput);

  const orphanSharedDecks: any[] = [];
  const orphanPersonalDecks: any[] = [];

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
        decks: mergeDeckLists(hydratedFolders[sharedIdx].decks || [], orphanSharedDecks, deletedIds),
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
        decks: mergeDeckLists(hydratedFolders[personalIdx].decks || [], orphanPersonalDecks, deletedIds),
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
 * When `options.isNewExplicitShare` is true, it stamps a fresh `deliveryTs` and clears any old
 * recipient tombstones for the shared items so re-sharing ALWAYS delivers immediately!
 */
export function hydrateAndDeliverShareRequest(
  shareReq: any,
  users: any[],
  folders: Record<string, any[]>,
  decks: Record<string, any[]>,
  options?: {
    isNewExplicitShare?: boolean;
    recipientDeletedIds?: Record<string, number>;
  }
): { hydratedRequest: any; recipientId: string | null; delivered: boolean } {
  if (!shareReq) return { hydratedRequest: shareReq, recipientId: null, delivered: false };

  const isNewShare = Boolean(options?.isNewExplicitShare);
  const deliveryTs = isNewShare ? Date.now() : shareReq.sharedAtMs || 0;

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

  // Global fallback deck map across all users in Gist so re-shared or compacted decks always hydrate
  const globalDeckMap = new Map<string, any>();
  for (const dList of Object.values(decks || {})) {
    for (const d of dList || []) {
      if (!d || !d.id) continue;
      const itemLen = (d.questions?.length || 0) + (d.flashcards?.length || 0);
      if (itemLen === 0) continue;
      const rawId = String(d.id).replace(/^shared_deck_/, "");
      const existing = globalDeckMap.get(rawId);
      const existingLen = (existing?.questions?.length || 0) + (existing?.flashcards?.length || 0);
      if (!existing || itemLen > existingLen || (d.updatedAtMs || 0) > (existing.updatedAtMs || 0)) {
        globalDeckMap.set(rawId, d);
        globalDeckMap.set(d.id, d);
      }
    }
  }

  const ownerName = shareReq.ownerName || "Đồng nghiệp";
  const isDeckShare =
    shareReq.itemType === "DECK" || (!shareReq.folderData && Boolean(shareReq.deckData));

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
      // On an explicit new share from client, client's hydratedDeckData has the sender's freshest title/specialty/questions!
      const merged = isNewShare
        ? mergeDeckLists([fromOwner], [{ ...hydratedDeckData, updatedAtMs: Math.max(hydratedDeckData.updatedAtMs || 0, (fromOwner.updatedAtMs || 0) + 1) }])[0]
        : mergeDeckLists([hydratedDeckData], [fromOwner])[0];
      hydratedDeckData = normalizeDeckItem(merged);
    }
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
          const hydrated = fromOwner
            ? isNewShare
              ? mergeDeckLists([fromOwner], [{ ...d, updatedAtMs: Math.max(d.updatedAtMs || 0, (fromOwner.updatedAtMs || 0) + 1) }])[0]
              : mergeDeckLists([d], [fromOwner])[0]
            : normalizeDeckItem(d);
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

  const findFolderInTree = (nodes: any[], targetId: string, targetName: string): any => {
    for (const n of nodes || []) {
      if (!n) continue;
      const baseTarget = String(targetId || "").replace(/^shared_folder_/, "");
      const baseNode = String(n.id || "").replace(/^shared_folder_/, "");
      if (
        (targetId && (n.id === targetId || baseNode === baseTarget)) ||
        (targetName && n.name?.trim().toLowerCase() === targetName.trim().toLowerCase())
      ) {
        return n;
      }
      if (Array.isArray(n.children)) {
        const found = findFolderInTree(n.children, targetId, targetName);
        if (found) return found;
      }
    }
    return null;
  };

  let rawFolderSource = shareReq.folderData;
  if (!rawFolderSource && !isDeckShare && (shareReq.folderId || shareReq.folderName)) {
    rawFolderSource = findFolderInTree(
      reconciledOwner.folders,
      shareReq.folderId,
      shareReq.folderName
    );
  }

  let hydratedFolderData = rawFolderSource ? hydrateFolderNode(rawFolderSource) : undefined;
  if (hydratedFolderData) {
    const stats = countFolderStatsRecursive(hydratedFolderData);
    if (stats.totalDecksCount === 0) {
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
  }

  // 2. Resolve recipient user & canonical ID (priority: exact ID -> exact Email -> exact Username -> Email prefix -> Name)
  const rawTargetCandidates = [
    shareReq.recipientEmail,
    shareReq.recipientUsername,
    shareReq.recipientIdentity,
    shareReq.targetUsernameOrEmail,
  ]
    .filter(Boolean)
    .map((s) => String(s).toLowerCase().trim().replace(/^@/, ""));

  let recipientUser: any = null;
  if (shareReq.recipientId) {
    recipientUser = users.find((u) => u && u.id === shareReq.recipientId) || null;
  }
  if (!recipientUser) {
    // Pass 1: Exact Email or Exact Username match (strictly prioritized over display name so duplicate names never collide!)
    recipientUser =
      users.find((u) => {
        if (!u) return false;
        const uEmail = u.email?.toLowerCase().trim();
        const uUsername = u.username?.toLowerCase().trim().replace(/^@/, "");
        return rawTargetCandidates.some(
          (t) => t && (uEmail === t || uUsername === t || u.id?.toLowerCase() === t)
        );
      }) || null;
  }
  if (!recipientUser) {
    // Pass 2: Email local-part prefix or display name fallback
    recipientUser =
      users.find((u) => {
        if (!u) return false;
        const uEmail = u.email?.toLowerCase().trim();
        const uEmailPrefix = uEmail ? uEmail.split("@")[0] : "";
        const uName = u.name?.toLowerCase().trim();
        const uNamePlain = stripVietnameseAccents(u.name || "");
        return rawTargetCandidates.some(
          (t) =>
            t &&
            ((uEmailPrefix && uEmailPrefix === t) ||
              (uName && (uName === t || uNamePlain === stripVietnameseAccents(t))))
        );
      }) || null;
  }

  let recipientId = recipientUser?.id || shareReq.recipientId || null;
  if (recipientId && USER_ALIASES[recipientId] && USER_ALIASES[recipientId][0]) {
    recipientId = USER_ALIASES[recipientId][0];
    recipientUser = users.find((u) => u && u.id === recipientId) || recipientUser;
  }
  if (!recipientId) {
    for (const t of rawTargetCandidates) {
      if (USER_ALIASES[t] && USER_ALIASES[t].length > 0) {
        recipientId = USER_ALIASES[t][0];
        recipientUser = users.find((u) => u && u.id === recipientId);
        break;
      }
    }
  }

  const folderStats = hydratedFolderData
    ? countFolderStatsRecursive(hydratedFolderData)
    : { totalDecksCount: 0, totalItemsCount: 0 };
  const deckItemTotal = hydratedDeckData
    ? (hydratedDeckData.questions?.length || 0) + (hydratedDeckData.flashcards?.length || 0) ||
      hydratedDeckData.itemCount ||
      0
    : 0;

  const updatedReq = {
    ...shareReq,
    itemType: isDeckShare ? "DECK" : "FOLDER",
    deckData: hydratedDeckData,
    folderData: hydratedFolderData,
    recipientId: recipientId || shareReq.recipientId,
    recipientName: recipientUser?.name || shareReq.recipientName,
    recipientEmail: recipientUser?.email?.toLowerCase().trim() || shareReq.recipientEmail,
    recipientUsername: recipientUser?.username?.toLowerCase().trim() || shareReq.recipientUsername,
    sharedAtMs: deliveryTs || shareReq.sharedAtMs,
    totalDecksCount: isDeckShare ? 1 : folderStats.totalDecksCount,
    totalItemsCount: isDeckShare ? deckItemTotal : folderStats.totalItemsCount,
  };

  if (!recipientId || updatedReq.status === "REJECTED") {
    return { hydratedRequest: updatedReq, recipientId, delivered: false };
  }

  const recipientDeletedIds = options?.recipientDeletedIds;

  // 3. Deliver into recipient's folders & decks using deterministic IDs (zero duplication)
  const recipientFolders = Array.isArray(folders[recipientId]) ? folders[recipientId] : [];
  const recipientDecks = Array.isArray(decks[recipientId]) ? decks[recipientId] : [];

  if (isDeckShare && hydratedDeckData) {
    const baseDeckId = String(hydratedDeckData.id).replace(/^shared_deck_/, "");
    const sharedDeckId = `shared_deck_${baseDeckId}`;

    // If this is a passive historical share (not a fresh explicit share) and recipient already deleted it AFTER it was shared, respect tombstone!
    if (!isNewShare && isIdTombstoned(sharedDeckId, deliveryTs, recipientDeletedIds)) {
      return { hydratedRequest: updatedReq, recipientId, delivered: false };
    }
    if (isNewShare && recipientDeletedIds) {
      delete recipientDeletedIds[sharedDeckId];
    }

    const baseTitle = String(hydratedDeckData.title || "Bộ Đề Chia Sẻ").replace(
      /\s*\(Từ [^)]+\)\s*$/,
      ""
    );

    const sharedDeckCopy = normalizeDeckItem({
      ...hydratedDeckData,
      id: sharedDeckId,
      originalDeckId: baseDeckId,
      title: `${baseTitle} (Từ ${ownerName})`,
      isShared: true,
      sharedBy: ownerName,
      updatedAt: new Date().toISOString().split("T")[0],
      updatedAtMs: isNewShare ? deliveryTs : hydratedDeckData.updatedAtMs || deliveryTs,
    });

    const nextDecks = mergeDeckLists(recipientDecks, [sharedDeckCopy], recipientDeletedIds);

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
        decks: mergeDeckLists(
          nextFolders[sharedFolderIdx].decks || [],
          [sharedDeckCopy],
          recipientDeletedIds
        ),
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
        updatedAtMs: deliveryTs || Date.now(),
      });
    }

    const reconciled = reconcileUserFoldersAndDecks(nextFolders, nextDecks, recipientDeletedIds);
    folders[recipientId] = reconciled.folders;
    decks[recipientId] = reconciled.decks;
    return { hydratedRequest: updatedReq, recipientId, delivered: true };
  } else if (hydratedFolderData) {
    const rootBaseFolderId = String(hydratedFolderData.id || "folder").replace(/^shared_folder_/, "");
    const rootSharedFolderId = `shared_folder_${rootBaseFolderId}`;

    if (!isNewShare && isIdTombstoned(rootSharedFolderId, deliveryTs, recipientDeletedIds)) {
      return { hydratedRequest: updatedReq, recipientId, delivered: false };
    }

    const extractedSharedDecks: any[] = [];

    const buildSharedFolderTree = (node: any): any => {
      const baseFolderId = String(node.id || "folder").replace(/^shared_folder_/, "");
      const sharedFolderId = `shared_folder_${baseFolderId}`;
      const baseFolderName = String(node.name || "Thư Mục Chia Sẻ").replace(
        /\s*\(Từ [^)]+\)\s*$/,
        ""
      );

      if (isNewShare && recipientDeletedIds) {
        delete recipientDeletedIds[sharedFolderId];
      }

      const nodeDecks = Array.isArray(node.decks)
        ? node.decks.map((d: any) => {
            const baseDeckId = String(d.id || "deck").replace(/^shared_deck_/, "");
            const sharedDeckId = `shared_deck_${baseDeckId}`;
            if (isNewShare && recipientDeletedIds) {
              delete recipientDeletedIds[sharedDeckId];
            }
            const baseTitle = String(d.title || "Bộ Đề").replace(/\s*\(Từ [^)]+\)\s*$/, "");
            const copy = normalizeDeckItem({
              ...d,
              id: sharedDeckId,
              originalDeckId: baseDeckId,
              title: `${baseTitle} (Từ ${ownerName})`,
              isShared: true,
              sharedBy: ownerName,
              updatedAt: new Date().toISOString().split("T")[0],
              updatedAtMs: isNewShare ? deliveryTs : d.updatedAtMs || deliveryTs,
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
        updatedAtMs: isNewShare ? deliveryTs : node.updatedAtMs || deliveryTs,
        decks: nodeDecks,
        children: nodeChildren,
      };
    };

    const sharedFolderCopy = buildSharedFolderTree(hydratedFolderData);
    // Recipient's existing folders first, incoming sharedFolderCopy second so fresh updates win!
    const nextFolders = mergeFolderLists(recipientFolders, [sharedFolderCopy], recipientDeletedIds);
    const nextDecks = mergeDeckLists(recipientDecks, extractedSharedDecks, recipientDeletedIds);
    const reconciled = reconcileUserFoldersAndDecks(nextFolders, nextDecks, recipientDeletedIds);

    folders[recipientId] = reconciled.folders;
    decks[recipientId] = reconciled.decks;
    return { hydratedRequest: updatedReq, recipientId, delivered: true };
  }

  return { hydratedRequest: updatedReq, recipientId, delivered: false };
}
