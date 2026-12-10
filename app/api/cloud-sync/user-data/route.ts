import { NextResponse } from "next/server";
import {
  getGistData,
  updateGistFiles,
  withGistLock,
  resolveCanonicalUserId,
  resolveUserCandidateIds,
  mergeDeckLists,
  mergeFolderLists,
  mergeDeletedIdsMaps,
  filterDecksByTombstones,
  filterFoldersByTombstones,
  reconcileUserFoldersAndDecks,
  hydrateAndDeliverShareRequest,
  stripHeavyFromFolderTree,
  UserCloudBundle,
} from "@/lib/cloud-sync";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// GET user-specific folders, custom decks, tombstones & custom specialties
export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const userId = searchParams.get("userId");
    const email = searchParams.get("email")?.toLowerCase().trim();
    const username = searchParams.get("username")?.toLowerCase().trim().replace(/^@/, "");
    const forceFresh = searchParams.get("fresh") === "1";

    if (!userId && !email && !username) {
      return NextResponse.json(
        { success: false, error: "userId, email or username parameter is required" },
        { status: 400 }
      );
    }

    // Fast targeted read if userId is known, fallback to full snapshot if unmigrated or share needs hydration
    const preCanonicalId = resolveCanonicalUserId([], userId, email, username);
    let gistSnap = await getGistData({
      forceFresh,
      targetUserIds: preCanonicalId ? [preCanonicalId] : undefined,
    });

    const primaryId =
      resolveCanonicalUserId(gistSnap.users, userId, email, username) ||
      userId ||
      resolveUserCandidateIds(gistSnap.users, userId, email, username)[0];

    // If targeted read skipped legacy files because preCanonicalId differed from resolved primaryId, or primaryId has no per-user file yet
    if (primaryId && !gistSnap.perUserLoaded[primaryId] && preCanonicalId && preCanonicalId !== primaryId) {
      gistSnap = await getGistData({ forceFresh: true });
    }

    const { users, folders, decks, shareRequests, userMeta } = gistSnap;
    const candidateIds = resolveUserCandidateIds(users, primaryId, email, username);

    // Gather tombstones across primaryId and aliases so deleted items NEVER resurrect
    let deletedIds: Record<string, number> = {};
    for (const cid of candidateIds) {
      if (userMeta[cid]?.deletedIds) {
        deletedIds = mergeDeletedIdsMaps(deletedIds, userMeta[cid].deletedIds);
      }
    }
    if (primaryId && userMeta[primaryId]?.deletedIds) {
      deletedIds = mergeDeletedIdsMaps(deletedIds, userMeta[primaryId].deletedIds);
    }

    const matchedUserObj = users.find((u: any) => u && candidateIds.includes(u.id));
    const effectiveEmail = email || matchedUserObj?.email?.toLowerCase().trim();
    const effectiveUsername =
      username || matchedUserObj?.username?.toLowerCase().trim().replace(/^@/, "");

    // IMPORTANT: Merge historical aliases FIRST, and merge `primaryId` LAST so `primaryId`'s latest renames/edits ALWAYS win!
    const orderedAliasesFirst = [
      ...candidateIds.filter((cid) => cid !== primaryId),
      ...(primaryId ? [primaryId] : []),
    ];

    let consolidatedFolders: any[] = [];
    let consolidatedDecks: any[] = [];

    for (const cid of orderedAliasesFirst) {
      if (folders[cid] && Array.isArray(folders[cid])) {
        consolidatedFolders = mergeFolderLists(consolidatedFolders, folders[cid], deletedIds);
      }
      if (decks[cid] && Array.isArray(decks[cid])) {
        consolidatedDecks = mergeDeckLists(consolidatedDecks, decks[cid], deletedIds);
      }
    }

    // Check if there are any non-rejected shareRequests addressed to this user that aren't already in consolidatedDecks/Folders
    const matchingShares = (Array.isArray(shareRequests) ? shareRequests : []).filter((sr: any) => {
      if (!sr || sr.status === "REJECTED") return false;
      const srEmail = sr.recipientEmail?.toLowerCase().trim();
      const srUser = sr.recipientUsername?.toLowerCase().trim().replace(/^@/, "");
      const srIdent = sr.recipientIdentity?.toLowerCase().trim().replace(/^@/, "");
      const srTarget = sr.targetUsernameOrEmail?.toLowerCase().trim().replace(/^@/, "");

      return (
        (sr.recipientId && candidateIds.includes(sr.recipientId)) ||
        (effectiveEmail &&
          (srEmail === effectiveEmail || srIdent === effectiveEmail || srTarget === effectiveEmail)) ||
        (effectiveUsername &&
          (srUser === effectiveUsername ||
            srIdent === effectiveUsername ||
            srTarget === effectiveUsername))
      );
    });

    const tempFoldersMap: Record<string, any[]> = { ...folders };
    const tempDecksMap: Record<string, any[]> = { ...decks };
    if (primaryId) {
      tempFoldersMap[primaryId] = consolidatedFolders;
      tempDecksMap[primaryId] = consolidatedDecks;
    }

    if (matchingShares.length > 0 && primaryId) {
      // Check if any share needs sender decks that weren't loaded in targeted read
      const existingDeckIdSet = new Set(consolidatedDecks.map((d: any) => d?.id).filter(Boolean));
      const needsFullSenderSnapshot = matchingShares.some((sr: any) => {
        const isDeck = sr.itemType === "DECK" || (!sr.folderData && Boolean(sr.deckData));
        if (isDeck && sr.deckData?.id) {
          const base = String(sr.deckData.id).replace(/^shared_deck_/, "");
          const sId = `shared_deck_${base}`;
          return !existingDeckIdSet.has(sId) && !deletedIds[sId];
        }
        if (sr.folderData?.id || sr.folderId) {
          const baseF = String(sr.folderData?.id || sr.folderId).replace(/^shared_folder_/, "");
          const sFId = `shared_folder_${baseF}`;
          const hasFolder = consolidatedFolders.some((f: any) => f?.id === sFId);
          return !hasFolder && !deletedIds[sFId];
        }
        return false;
      });

      let fullUsers = users;
      if (needsFullSenderSnapshot) {
        const fullSnap = await getGistData({ forceFresh });
        fullUsers = fullSnap.users;
        Object.assign(tempFoldersMap, fullSnap.folders, { [primaryId]: consolidatedFolders });
        Object.assign(tempDecksMap, fullSnap.decks, { [primaryId]: consolidatedDecks });
      }

      for (const sr of matchingShares) {
        hydrateAndDeliverShareRequest(
          { ...sr, recipientId: primaryId },
          fullUsers,
          tempFoldersMap,
          tempDecksMap,
          { isNewExplicitShare: false, recipientDeletedIds: deletedIds }
        );
      }
    }

    const reconciled = reconcileUserFoldersAndDecks(
      primaryId ? tempFoldersMap[primaryId] || consolidatedFolders : consolidatedFolders,
      primaryId ? tempDecksMap[primaryId] || consolidatedDecks : consolidatedDecks,
      deletedIds
    );

    const primaryMeta = (primaryId && userMeta[primaryId]) || {};

    return NextResponse.json({
      success: true,
      userId: primaryId,
      folders: stripHeavyFromFolderTree(reconciled.folders),
      decks: reconciled.decks,
      deletedIds,
      customSpecialties: primaryMeta.customSpecialties || [],
      hiddenSpecialties: primaryMeta.hiddenSpecialties || [],
      updatedAtMs: primaryMeta.updatedAtMs || 0,
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err.message || "Failed to fetch user data" },
      { status: 500 }
    );
  }
}

// POST: Save user folders, custom decks, tombstones & custom specialties into dedicated per-user Gist file
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const {
      userId,
      email,
      username,
      folders: incomingFolders,
      decks: incomingDecks,
      deletedIds: incomingDeletedIds,
      customSpecialties: incomingCustomSpecialties,
      hiddenSpecialties: incomingHiddenSpecialties,
      isFullReplace,
    } = body;

    if (!userId) {
      return NextResponse.json(
        { success: false, error: "userId is required" },
        { status: 400 }
      );
    }

    return await withGistLock(async () => {
      const preCanonical = resolveCanonicalUserId([], userId, email, username) || userId;
      let snap = await getGistData({
        forceFresh: true,
        targetUserIds: [preCanonical],
      });

      const canonicalId =
        resolveCanonicalUserId(snap.users, userId, email, username) || userId;

      // If this user does not yet have a dedicated per-user Gist file, load full legacy snapshot once so 100% of legacy decks are preserved
      if (!snap.perUserLoaded[canonicalId]) {
        snap = await getGistData({ forceFresh: true });
      }

      const { users, folders, decks, userMeta } = snap;
      const candidateIds = resolveUserCandidateIds(users, canonicalId, email, username);
      const orderedAliasesFirst = [
        ...candidateIds.filter((cid) => cid !== canonicalId),
        canonicalId,
      ];

      let existingDeletedIds: Record<string, number> = {};
      for (const cid of orderedAliasesFirst) {
        if (userMeta[cid]?.deletedIds) {
          existingDeletedIds = mergeDeletedIdsMaps(existingDeletedIds, userMeta[cid].deletedIds);
        }
      }
      const mergedDeletedIds = mergeDeletedIdsMaps(existingDeletedIds, incomingDeletedIds);

      // If client explicitly created/restored an item whose updatedAtMs > deletedAt, lift its tombstone
      if (Array.isArray(incomingDecks)) {
        for (const d of incomingDecks) {
          if (d?.id && d?.updatedAtMs && mergedDeletedIds[d.id] && d.updatedAtMs > mergedDeletedIds[d.id]) {
            delete mergedDeletedIds[d.id];
          }
        }
      }
      if (Array.isArray(incomingFolders)) {
        const liftFolderTombstones = (nodes: any[]) => {
          for (const f of nodes || []) {
            if (!f) continue;
            if (f.id && f.updatedAtMs && mergedDeletedIds[f.id] && f.updatedAtMs > mergedDeletedIds[f.id]) {
              delete mergedDeletedIds[f.id];
            }
            if (Array.isArray(f.children)) liftFolderTombstones(f.children);
          }
        };
        liftFolderTombstones(incomingFolders);
      }

      let baseFolders: any[] = [];
      let baseDecks: any[] = [];
      for (const cid of orderedAliasesFirst) {
        if (folders[cid]) baseFolders = mergeFolderLists(baseFolders, folders[cid], mergedDeletedIds);
        if (decks[cid]) baseDecks = mergeDeckLists(baseDecks, decks[cid], mergedDeletedIds);
      }

      let nextFolders: any[] = baseFolders;
      let nextDecks: any[] = baseDecks;

      if (incomingFolders !== undefined && Array.isArray(incomingFolders)) {
        if (isFullReplace) {
          nextFolders = filterFoldersByTombstones(incomingFolders, mergedDeletedIds);
        } else {
          nextFolders = mergeFolderLists(baseFolders, incomingFolders, mergedDeletedIds);
        }
      }

      if (incomingDecks !== undefined && Array.isArray(incomingDecks)) {
        if (isFullReplace) {
          // Even on full replace, preserve question arrays from baseDecks if client accidentally sent a stub with 0 items while itemCount > 0
          const baseMap = new Map<string, any>();
          for (const bd of baseDecks) {
            if (bd?.id) baseMap.set(bd.id, bd);
          }
          const hydratedIncoming = filterDecksByTombstones(incomingDecks, mergedDeletedIds).map(
            (d: any) => {
              const bd = baseMap.get(d.id);
              const dItems = (d.questions?.length || 0) + (d.flashcards?.length || 0);
              const bItems = (bd?.questions?.length || 0) + (bd?.flashcards?.length || 0);
              if (bd && dItems === 0 && !d._allowEmptyItems && bItems > 0 && (d.itemCount || 0) > 0) {
                return {
                  ...bd,
                  ...d,
                  questions: bd.questions,
                  flashcards: bd.flashcards,
                };
              }
              return d;
            }
          );
          nextDecks = mergeDeckLists([], hydratedIncoming, mergedDeletedIds);
        } else {
          nextDecks = mergeDeckLists(baseDecks, incomingDecks, mergedDeletedIds);
        }
      }

      const reconciled = isFullReplace
        ? {
            folders: filterFoldersByTombstones(nextFolders, mergedDeletedIds),
            decks: filterDecksByTombstones(nextDecks, mergedDeletedIds),
          }
        : reconcileUserFoldersAndDecks(nextFolders, nextDecks, mergedDeletedIds);

      const prevMeta = userMeta[canonicalId] || {};
      const nextCustomSpecialties = Array.isArray(incomingCustomSpecialties)
        ? Array.from(new Set(incomingCustomSpecialties.map((s: any) => String(s || "").trim()).filter(Boolean)))
        : prevMeta.customSpecialties || [];
      const nextHiddenSpecialties = Array.isArray(incomingHiddenSpecialties)
        ? Array.from(new Set(incomingHiddenSpecialties.map((s: any) => String(s || "").trim()).filter(Boolean)))
        : prevMeta.hiddenSpecialties || [];

      const nowMs = Date.now();
      const bundle: UserCloudBundle = {
        version: 2,
        userId: canonicalId,
        updatedAtMs: nowMs,
        deletedIds: mergedDeletedIds,
        customSpecialties: nextCustomSpecialties,
        hiddenSpecialties: nextHiddenSpecialties,
        folders: reconciled.folders,
        decks: reconciled.decks,
      };

      const ok = await updateGistFiles({
        perUserBundles: {
          [canonicalId]: bundle,
        },
      });

      if (!ok) {
        return NextResponse.json(
          { success: false, error: "Failed to persist user data to cloud storage" },
          { status: 500 }
        );
      }

      return NextResponse.json({
        success: true,
        userId: canonicalId,
        message: "User data successfully synced to dedicated per-user cloud bundle",
        folders: stripHeavyFromFolderTree(reconciled.folders),
        decks: reconciled.decks,
        deletedIds: mergedDeletedIds,
        customSpecialties: nextCustomSpecialties,
        hiddenSpecialties: nextHiddenSpecialties,
        updatedAtMs: nowMs,
      });
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err.message || "Failed to update user data" },
      { status: 500 }
    );
  }
}
