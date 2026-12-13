import type { Deck, DeckBreakdownItem, FlashcardItem, FolderNode, MCQQuestion } from "../types";

export const COMBINED_SESSION_DECK_ID = "folder-combined";

export interface FolderScopedDeck {
  deck: Deck;
  /** Empty string if direct child of target folder; otherwise relative subfolder path */
  relativeSubfolderPath: string;
  itemCount: number;
}

export interface SelectableFolderOption {
  folder: FolderNode;
  id: string;
  name: string;
  fullPath: string;
  depth: number;
  directMcqDecks: number;
  totalMcqDecks: number;
  directFlashcardDecks: number;
  totalFlashcardDecks: number;
}

function fisherYatesShuffle<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Finds a single FolderNode anywhere in the user's folder hierarchy by exact ID.
 */
export function findFolderNodeById(
  folders: FolderNode[],
  folderId: string | null | undefined
): { folder: FolderNode; fullPath: string } | null {
  if (!folderId || !Array.isArray(folders)) return null;
  const target = String(folderId).trim();
  if (!target) return null;

  const search = (
    nodes: FolderNode[],
    parentPath: string
  ): { folder: FolderNode; fullPath: string } | null => {
    for (const node of nodes) {
      if (!node) continue;
      const currentPath = parentPath ? `${parentPath} / ${node.name}` : node.name;
      if (node.id === target) {
        return { folder: node, fullPath: currentPath };
      }
      if (Array.isArray(node.children) && node.children.length > 0) {
        const found = search(node.children, currentPath);
        if (found) return found;
      }
    }
    return null;
  };

  return search(folders, "");
}

/**
 * Hydrates a folder deck stub against the user's master deck list so full questions/flashcards are always available.
 */
function hydrateDeckFromMaster(stubOrDeck: Deck, masterLookup: Map<string, Deck>): Deck {
  const rawId = String(stubOrDeck.id || "");
  const baseId = rawId.replace(/^shared_deck_/, "");
  const master =
    masterLookup.get(rawId) ||
    masterLookup.get(`shared_deck_${baseId}`) ||
    masterLookup.get(baseId);

  if (!master) return stubOrDeck;

  const stubQ = stubOrDeck.questions?.length || 0;
  const masterQ = master.questions?.length || 0;
  const stubF = stubOrDeck.flashcards?.length || 0;
  const masterF = master.flashcards?.length || 0;

  return {
    ...stubOrDeck,
    ...master,
    id: master.id || stubOrDeck.id,
    questions: masterQ >= stubQ ? master.questions : stubOrDeck.questions,
    flashcards: masterF >= stubF ? master.flashcards : stubOrDeck.flashcards,
  };
}

function buildMasterDeckLookup(masterDecks: Deck[]): Map<string, Deck> {
  const map = new Map<string, Deck>();
  for (const d of masterDecks || []) {
    if (!d || !d.id) continue;
    map.set(d.id, d);
    const baseId = String(d.id).replace(/^shared_deck_/, "");
    if (!map.has(baseId)) map.set(baseId, d);
    const sharedId = `shared_deck_${baseId}`;
    if (!map.has(sharedId)) map.set(sharedId, d);
  }
  return map;
}

/**
 * Strictly collects decks of a single type ('MCQ' | 'FLASHCARD') from ONE target folder.
 * Cross-folder decks are never accessible here.
 */
export function collectSingleFolderDecks(
  targetFolder: FolderNode | null | undefined,
  masterDecks: Deck[],
  type: "MCQ" | "FLASHCARD",
  includeSubfolders: boolean = false
): FolderScopedDeck[] {
  if (!targetFolder) return [];

  const lookup = buildMasterDeckLookup(masterDecks);
  const seenBaseIds = new Set<string>();
  const result: FolderScopedDeck[] = [];

  const traverse = (node: FolderNode, relativePath: string) => {
    for (const rawDeck of node.decks || []) {
      if (!rawDeck || !rawDeck.id) continue;
      const hydrated = hydrateDeckFromMaster(rawDeck, lookup);
      if (hydrated.type !== type) continue;

      const baseId = String(hydrated.id).replace(/^shared_deck_/, "");
      const dedupeKey = `${type}_${baseId}`;
      if (seenBaseIds.has(dedupeKey)) continue;

      const items =
        type === "MCQ"
          ? hydrated.questions?.length || 0
          : hydrated.flashcards?.length || 0;

      seenBaseIds.add(dedupeKey);
      result.push({
        deck: hydrated,
        relativeSubfolderPath: relativePath,
        itemCount: items,
      });
    }

    if (includeSubfolders && Array.isArray(node.children) && node.children.length > 0) {
      for (const child of node.children) {
        if (!child) continue;
        const nextRel = relativePath ? `${relativePath} / ${child.name}` : child.name;
        traverse(child, nextRel);
      }
    }
  };

  traverse(targetFolder, "");
  return result;
}

/**
 * Flattens all folders into selectable single-folder entries with accurate direct & subtree deck counts.
 */
export function flattenFoldersForSelection(
  folders: FolderNode[],
  masterDecks: Deck[]
): SelectableFolderOption[] {
  const list: SelectableFolderOption[] = [];

  const walk = (nodes: FolderNode[], depth: number, parentPath: string) => {
    for (const f of nodes || []) {
      if (!f) continue;
      const fullPath = parentPath ? `${parentPath} / ${f.name}` : f.name;
      const directMcq = collectSingleFolderDecks(f, masterDecks, "MCQ", false).filter(
        (d) => d.itemCount > 0
      ).length;
      const totalMcq = collectSingleFolderDecks(f, masterDecks, "MCQ", true).filter(
        (d) => d.itemCount > 0
      ).length;
      const directFc = collectSingleFolderDecks(f, masterDecks, "FLASHCARD", false).filter(
        (d) => d.itemCount > 0
      ).length;
      const totalFc = collectSingleFolderDecks(f, masterDecks, "FLASHCARD", true).filter(
        (d) => d.itemCount > 0
      ).length;

      list.push({
        folder: f,
        id: f.id,
        name: f.name,
        fullPath,
        depth,
        directMcqDecks: directMcq,
        totalMcqDecks: totalMcq,
        directFlashcardDecks: directFc,
        totalFlashcardDecks: totalFc,
      });

      if (Array.isArray(f.children) && f.children.length > 0) {
        walk(f.children, depth + 1, fullPath);
      }
    }
  };

  walk(folders, 0, "");
  return list;
}

/**
 * Validates that every requested deck ID strictly belongs to the single target folder
 * (and matches the requested type 'MCQ' | 'FLASHCARD'). Any deck outside the target folder
 * or of a different type is strictly rejected.
 */
export function validateAndFilterSingleFolderDecks(
  targetFolder: FolderNode | null | undefined,
  masterDecks: Deck[],
  requestedDeckIds: string[],
  type: "MCQ" | "FLASHCARD",
  includeSubfolders: boolean
): {
  validDecks: FolderScopedDeck[];
  rejectedDeckIds: string[];
} {
  const allowedInFolder = collectSingleFolderDecks(
    targetFolder,
    masterDecks,
    type,
    includeSubfolders
  ).filter((item) => item.itemCount > 0);

  if (!requestedDeckIds || requestedDeckIds.length === 0) {
    return { validDecks: allowedInFolder, rejectedDeckIds: [] };
  }

  const allowedById = new Map<string, FolderScopedDeck>();
  for (const entry of allowedInFolder) {
    allowedById.set(entry.deck.id, entry);
    const baseId = String(entry.deck.id).replace(/^shared_deck_/, "");
    if (!allowedById.has(baseId)) allowedById.set(baseId, entry);
    if (!allowedById.has(`shared_deck_${baseId}`)) {
      allowedById.set(`shared_deck_${baseId}`, entry);
    }
  }

  const chosen: FolderScopedDeck[] = [];
  const chosenIds = new Set<string>();
  const rejectedDeckIds: string[] = [];

  for (const rawReqId of requestedDeckIds) {
    const cleanId = String(rawReqId || "").trim();
    if (!cleanId) continue;
    const baseId = cleanId.replace(/^shared_deck_/, "");
    const match =
      allowedById.get(cleanId) ||
      allowedById.get(`shared_deck_${baseId}`) ||
      allowedById.get(baseId);

    if (!match) {
      rejectedDeckIds.push(cleanId);
      continue;
    }
    if (!chosenIds.has(match.deck.id)) {
      chosenIds.add(match.deck.id);
      chosen.push(match);
    }
  }

  return {
    validDecks: chosen,
    rejectedDeckIds,
  };
}

/**
 * Balanced (Stratified Round-Robin) sampling across multiple MCQ decks in the same folder.
 * Guarantees every selected deck gets fair representation before any deck dominates,
 * attaches `sourceDeckId` & `sourceDeckTitle`, and never mutates original deck objects.
 */
export function buildBalancedCombinedQuestions(
  scopedDecks: FolderScopedDeck[],
  options: {
    limit: number | "ALL";
    shuffleQuestions: boolean;
    shuffleOptions: boolean;
  }
): MCQQuestion[] {
  const pools: MCQQuestion[][] = [];

  for (const entry of scopedDecks) {
    const deck = entry.deck;
    const rawQuestions = Array.isArray(deck.questions) ? deck.questions : [];
    if (rawQuestions.length === 0) continue;

    const tagged = rawQuestions.map((q) => {
      let opts = Array.isArray(q.options) ? [...q.options] : [];
      let correctIdx = typeof q.correctIndex === "number" ? q.correctIndex : 0;

      if (options.shuffleOptions && opts.length > 1) {
        const correctText = opts[correctIdx];
        opts = fisherYatesShuffle(opts);
        const mappedIdx = opts.indexOf(correctText);
        correctIdx = mappedIdx >= 0 ? mappedIdx : 0;
      }

      return {
        ...q,
        options: opts,
        correctIndex: correctIdx,
        sourceDeckId: deck.id,
        sourceDeckTitle: deck.title,
      };
    });

    pools.push(options.shuffleQuestions ? fisherYatesShuffle(tagged) : tagged);
  }

  const totalAvailable = pools.reduce((sum, p) => sum + p.length, 0);
  if (totalAvailable === 0) return [];

  const targetCount =
    options.limit === "ALL" || options.limit <= 0 || options.limit >= totalAvailable
      ? totalAvailable
      : options.limit;

  let combined: MCQQuestion[] = [];

  if (targetCount >= totalAvailable) {
    // Include all questions from all selected decks
    for (const pool of pools) {
      combined.push(...pool);
    }
  } else {
    // Round-robin balanced picking across deck pools
    const cursors = pools.map(() => 0);
    let activeDeckOrder = pools.map((_, idx) => idx);
    while (combined.length < targetCount) {
      let pickedInRound = false;
      const roundOrder = options.shuffleQuestions
        ? fisherYatesShuffle(activeDeckOrder)
        : activeDeckOrder;

      for (const poolIdx of roundOrder) {
        if (combined.length >= targetCount) break;
        const pool = pools[poolIdx];
        const cursor = cursors[poolIdx];
        if (cursor < pool.length) {
          combined.push(pool[cursor]);
          cursors[poolIdx] = cursor + 1;
          pickedInRound = true;
        }
      }
      if (!pickedInRound) break;
      activeDeckOrder = activeDeckOrder.filter((idx) => cursors[idx] < pools[idx].length);
    }
  }

  return options.shuffleQuestions ? fisherYatesShuffle(combined) : combined;
}

/**
 * Balanced (Stratified Round-Robin) sampling across multiple Flashcard decks in the same folder.
 */
export function buildBalancedCombinedFlashcards(
  scopedDecks: FolderScopedDeck[],
  options: {
    limit: number | "ALL";
    shuffleCards: boolean;
  }
): FlashcardItem[] {
  const pools: FlashcardItem[][] = [];

  for (const entry of scopedDecks) {
    const deck = entry.deck;
    const rawCards = Array.isArray(deck.flashcards) ? deck.flashcards : [];
    if (rawCards.length === 0) continue;

    const tagged = rawCards.map((c) => ({
      ...c,
      specialty: c.specialty || deck.specialty,
      sourceDeckId: deck.id,
      sourceDeckTitle: deck.title,
    }));

    pools.push(options.shuffleCards ? fisherYatesShuffle(tagged) : tagged);
  }

  const totalAvailable = pools.reduce((sum, p) => sum + p.length, 0);
  if (totalAvailable === 0) return [];

  const targetCount =
    options.limit === "ALL" || options.limit <= 0 || options.limit >= totalAvailable
      ? totalAvailable
      : options.limit;

  let combined: FlashcardItem[] = [];

  if (targetCount >= totalAvailable) {
    for (const pool of pools) {
      combined.push(...pool);
    }
  } else {
    const cursors = pools.map(() => 0);
    let activeDeckOrder = pools.map((_, idx) => idx);
    while (combined.length < targetCount) {
      let pickedInRound = false;
      const roundOrder = options.shuffleCards
        ? fisherYatesShuffle(activeDeckOrder)
        : activeDeckOrder;

      for (const poolIdx of roundOrder) {
        if (combined.length >= targetCount) break;
        const pool = pools[poolIdx];
        const cursor = cursors[poolIdx];
        if (cursor < pool.length) {
          combined.push(pool[cursor]);
          cursors[poolIdx] = cursor + 1;
          pickedInRound = true;
        }
      }
      if (!pickedInRound) break;
      activeDeckOrder = activeDeckOrder.filter((idx) => cursors[idx] < pools[idx].length);
    }
  }

  return options.shuffleCards ? fisherYatesShuffle(combined) : combined;
}

/**
 * Suggests a reasonable default exam duration (~45 seconds per MCQ, clamped to 5..300 mins).
 */
export function suggestCombinedTimerMinutes(questionCount: number): number {
  if (questionCount <= 0) return 15;
  return Math.max(5, Math.min(300, Math.ceil(questionCount * 0.75)));
}

/**
 * Computes per-deck accuracy breakdown for a combined folder MCQ quiz result.
 */
export function calculateDeckBreakdown(
  questions: MCQQuestion[],
  userAnswers: { [questionIndex: number]: number }
): DeckBreakdownItem[] {
  const statsMap = new Map<
    string,
    { deckId: string; deckTitle: string; correct: number; total: number }
  >();

  questions.forEach((q, idx) => {
    const deckId = q.sourceDeckId || q.deckId || "unknown_deck";
    const deckTitle = q.sourceDeckTitle || "Bộ đề thành phần";
    if (!statsMap.has(deckId)) {
      statsMap.set(deckId, {
        deckId,
        deckTitle,
        correct: 0,
        total: 0,
      });
    }
    const entry = statsMap.get(deckId)!;
    entry.total += 1;
    if (userAnswers[idx] === q.correctIndex) {
      entry.correct += 1;
    }
  });

  return Array.from(statsMap.values()).map((item) => ({
    ...item,
    percentage: item.total > 0 ? Math.round((item.correct / item.total) * 100) : 0,
  }));
}

/**
 * Builds URL query string for launching an ephemeral combined folder quiz or flashcard session.
 */
export function buildCombinedSessionUrl(params: {
  mode: "MCQ" | "FLASHCARD";
  folderId: string;
  deckIds: string[];
  includeSubfolders: boolean;
  limit: number | "ALL";
  shuffle: boolean;
  timerMinutes?: number | "UNLIMITED";
}): string {
  const basePath =
    params.mode === "MCQ"
      ? `/quiz/${COMBINED_SESSION_DECK_ID}`
      : `/flashcards/${COMBINED_SESSION_DECK_ID}`;

  const sp = new URLSearchParams();
  sp.set("folderId", params.folderId);
  sp.set("decks", params.deckIds.join(","));
  sp.set("sub", params.includeSubfolders ? "1" : "0");
  sp.set("limit", params.limit === "ALL" ? "all" : String(params.limit));
  sp.set("shuffle", params.shuffle ? "1" : "0");
  if (params.mode === "MCQ" && params.timerMinutes !== undefined) {
    sp.set(
      "time",
      params.timerMinutes === "UNLIMITED" ? "unlimited" : String(params.timerMinutes)
    );
  }
  return `${basePath}?${sp.toString()}`;
}
