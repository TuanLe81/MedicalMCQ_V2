import { NextResponse } from "next/server";
import {
  getGistData,
  updateGistFiles,
  withGistLock,
  resolveUserCandidateIds,
  mergeDeckLists,
  mergeFolderLists,
  reconcileUserFoldersAndDecks,
  hydrateAndDeliverShareRequest,
  stripHeavyFromFolderTree,
} from "@/lib/cloud-sync";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// GET user-specific folders & custom decks with non-destructive Deep Merge, Alias Consolidation & Share Reconciliation
export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const userId = searchParams.get("userId");
    const email = searchParams.get("email")?.toLowerCase().trim();
    const username = searchParams.get("username")?.toLowerCase().trim();

    if (!userId && !email && !username) {
      return NextResponse.json(
        { success: false, error: "userId, email or username parameter is required" },
        { status: 400 }
      );
    }

    const { users, folders, decks, shareRequests } = await getGistData();

    // Resolve all candidate IDs for this user across historical aliases and email/username matches
    const candidateIds = resolveUserCandidateIds(users, userId, email, username);
    const primaryId = userId || candidateIds[0];

    // Also identify user's email & username from `users` for matching incoming shareRequests
    const matchedUserObj = users.find((u: any) => u && candidateIds.includes(u.id));
    const effectiveEmail = email || matchedUserObj?.email?.toLowerCase().trim();
    const effectiveUsername = username || matchedUserObj?.username?.toLowerCase().trim();

    let consolidatedFolders: any[] = [];
    let consolidatedDecks: any[] = [];

    for (const cid of candidateIds) {
      if (folders[cid] && Array.isArray(folders[cid])) {
        consolidatedFolders = mergeFolderLists(consolidatedFolders, folders[cid]);
      }
      if (decks[cid] && Array.isArray(decks[cid])) {
        consolidatedDecks = mergeDeckLists(consolidatedDecks, decks[cid]);
      }
    }

    // Reconcile any PENDING or ACCEPTED shareRequests addressed to this user
    // so that shared folders/decks are 100% guaranteed to appear at the destination with full content
    const tempFoldersMap: Record<string, any[]> = { ...folders, [primaryId]: consolidatedFolders };
    const tempDecksMap: Record<string, any[]> = { ...decks, [primaryId]: consolidatedDecks };

    let shareDeliveredCount = 0;
    if (Array.isArray(shareRequests) && primaryId) {
      for (const sr of shareRequests) {
        if (!sr || sr.status === "REJECTED") continue;
        const srEmail = sr.recipientEmail?.toLowerCase().trim();
        const srUser = sr.recipientUsername?.toLowerCase().trim()?.replace(/^@/, "");
        const srIdent = sr.recipientIdentity?.toLowerCase().trim()?.replace(/^@/, "");
        const srTarget = sr.targetUsernameOrEmail?.toLowerCase().trim()?.replace(/^@/, "");

        const isRecipient =
          (sr.recipientId && candidateIds.includes(sr.recipientId)) ||
          (effectiveEmail &&
            (srEmail === effectiveEmail || srIdent === effectiveEmail || srTarget === effectiveEmail)) ||
          (effectiveUsername &&
            (srUser === effectiveUsername || srIdent === effectiveUsername || srTarget === effectiveUsername));

        if (isRecipient) {
          const res = hydrateAndDeliverShareRequest(
            { ...sr, recipientId: primaryId },
            users,
            tempFoldersMap,
            tempDecksMap
          );
          if (res.delivered) {
            shareDeliveredCount++;
          }
        }
      }
    }

    const reconciled = reconcileUserFoldersAndDecks(
      tempFoldersMap[primaryId] || consolidatedFolders,
      tempDecksMap[primaryId] || consolidatedDecks
    );

    // Asynchronously persist consolidated state back to primaryId ONLY if new folders or decks were actually added
    if (primaryId) {
      const existingFolderIds = new Set(
        (Array.isArray(folders[primaryId]) ? folders[primaryId] : []).map((f: any) => f?.id).filter(Boolean)
      );
      const existingDeckIds = new Set(
        (Array.isArray(decks[primaryId]) ? decks[primaryId] : []).map((d: any) => d?.id).filter(Boolean)
      );
      const hasNewFolder = reconciled.folders.some((f: any) => f?.id && !existingFolderIds.has(f.id));
      const hasNewDeck = reconciled.decks.some((d: any) => d?.id && !existingDeckIds.has(d.id));

      if (hasNewFolder || hasNewDeck) {
        withGistLock(async () => {
          const fresh = await getGistData({ forceFresh: true });
          fresh.folders[primaryId] = mergeFolderLists(fresh.folders[primaryId] || [], reconciled.folders);
          fresh.decks[primaryId] = mergeDeckLists(fresh.decks[primaryId] || [], reconciled.decks);
          await updateGistFiles({ folders: fresh.folders, decks: fresh.decks });
        }).catch(() => {});
      }
    }

    return NextResponse.json({
      success: true,
      folders: stripHeavyFromFolderTree(reconciled.folders),
      decks: reconciled.decks,
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err.message || "Failed to fetch user data" },
      { status: 500 }
    );
  }
}

// POST: Save user folders and/or custom decks with Serialized Lock & Non-Destructive Deep Merge
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { userId, email, username, folders: incomingFolders, decks: incomingDecks, isFullReplace } = body;

    if (!userId) {
      return NextResponse.json(
        { success: false, error: "userId is required" },
        { status: 400 }
      );
    }

    return await withGistLock(async () => {
      const { users, folders, decks } = await getGistData({ forceFresh: true });

      const candidateIds = resolveUserCandidateIds(users, userId, email, username);

      let nextFolders: any[] = folders[userId] || [];
      let nextDecks: any[] = decks[userId] || [];

      if (incomingFolders !== undefined && Array.isArray(incomingFolders)) {
        if (isFullReplace) {
          nextFolders = incomingFolders;
        } else {
          let baseFolders: any[] = folders[userId] || [];
          for (const cid of candidateIds) {
            if (cid !== userId && folders[cid]) {
              baseFolders = mergeFolderLists(baseFolders, folders[cid]);
            }
          }
          nextFolders = mergeFolderLists(baseFolders, incomingFolders);
        }
      }

      if (incomingDecks !== undefined && Array.isArray(incomingDecks)) {
        if (isFullReplace) {
          nextDecks = incomingDecks;
        } else {
          let baseDecks: any[] = decks[userId] || [];
          for (const cid of candidateIds) {
            if (cid !== userId && decks[cid]) {
              baseDecks = mergeDeckLists(baseDecks, decks[cid]);
            }
          }
          nextDecks = mergeDeckLists(baseDecks, incomingDecks);
        }
      }

      const reconciled = isFullReplace
        ? { folders: nextFolders, decks: nextDecks }
        : reconcileUserFoldersAndDecks(nextFolders, nextDecks);

      folders[userId] = reconciled.folders;
      decks[userId] = reconciled.decks;

      const ok = await updateGistFiles({ folders, decks });
      if (!ok) {
        return NextResponse.json(
          { success: false, error: "Failed to persist user data to cloud storage" },
          { status: 500 }
        );
      }

      return NextResponse.json({
        success: true,
        message: "User data successfully synced to cloud with non-destructive merge",
        folders: stripHeavyFromFolderTree(reconciled.folders),
        decks: reconciled.decks,
      });
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err.message || "Failed to update user data" },
      { status: 500 }
    );
  }
}
