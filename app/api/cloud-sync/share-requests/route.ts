import { NextResponse } from "next/server";
import {
  getGistData,
  updateGistFiles,
  withGistLock,
  resolveUserCandidateIds,
  hydrateAndDeliverShareRequest,
  stripHeavyFromShareRequest,
} from "@/lib/cloud-sync";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// GET: Fetch share requests relevant to a user (as recipient) with full content hydration
export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const targetIdentity = searchParams.get("targetIdentity")?.toLowerCase().trim().replace(/^@/, "");
    const targetEmail = searchParams.get("targetEmail")?.toLowerCase().trim();
    const targetUsername = searchParams.get("targetUsername")?.toLowerCase().trim().replace(/^@/, "");
    const targetId = searchParams.get("targetId");

    const { users, folders, decks, shareRequests } = await getGistData();

    if (!targetIdentity && !targetEmail && !targetId && !targetUsername) {
      return NextResponse.json({
        success: true,
        shareRequests: (shareRequests || []).map(stripHeavyFromShareRequest),
      });
    }

    const candidateIds = resolveUserCandidateIds(users, targetId, targetEmail, targetUsername);
    const matchedUser = users.find((u: any) => u && candidateIds.includes(u.id));
    const effectiveEmail = targetEmail || matchedUser?.email?.toLowerCase().trim();
    const effectiveUsername = targetUsername || matchedUser?.username?.toLowerCase().trim().replace(/^@/, "");

    const tempFolders = { ...folders };
    const tempDecks = { ...decks };

    const matchingReqs = (shareRequests || []).filter((r: any) => {
      if (!r) return false;
      const rEmail = r.recipientEmail?.toLowerCase().trim();
      const rUser = r.recipientUsername?.toLowerCase().trim().replace(/^@/, "");
      const rIdent = r.recipientIdentity?.toLowerCase().trim().replace(/^@/, "");
      const rTarget = r.targetUsernameOrEmail?.toLowerCase().trim().replace(/^@/, "");

      if (r.recipientId && candidateIds.includes(r.recipientId)) return true;
      if (targetId && r.recipientId === targetId) return true;

      if (
        effectiveEmail &&
        (rEmail === effectiveEmail || rIdent === effectiveEmail || rTarget === effectiveEmail)
      ) {
        return true;
      }

      if (
        effectiveUsername &&
        (rUser === effectiveUsername || rIdent === effectiveUsername || rTarget === effectiveUsername)
      ) {
        return true;
      }

      if (
        targetIdentity &&
        (rIdent === targetIdentity ||
          rEmail === targetIdentity ||
          rUser === targetIdentity ||
          rTarget === targetIdentity)
      ) {
        return true;
      }

      return false;
    });

    // Deduplicate repeated share requests of the same item from the same owner
    const dedupedMap = new Map<string, any>();
    for (const r of matchingReqs) {
      const itemKey =
        r.itemType === "DECK"
          ? `DECK_${String(r.deckData?.id || r.deckTitle || r.id).replace(/^shared_deck_/, "")}`
          : `FOLDER_${String(r.folderId || r.folderData?.id || r.folderName || r.id).replace(/^shared_folder_/, "")}`;
      const dedupeKey = `${r.ownerId || r.ownerEmail || "owner"}__${itemKey}`;
      if (!dedupedMap.has(dedupeKey)) {
        dedupedMap.set(dedupeKey, r);
      } else {
        const existing = dedupedMap.get(dedupeKey);
        if (existing.status !== "ACCEPTED" && r.status === "ACCEPTED") {
          dedupedMap.set(dedupeKey, r);
        }
      }
    }

    const filtered = Array.from(dedupedMap.values()).map((r: any) => {
      const { hydratedRequest } = hydrateAndDeliverShareRequest(
        r,
        users,
        tempFolders,
        tempDecks
      );
      return hydratedRequest;
    });

    // Ensure response stays well under Vercel's 4.5MB limit
    const serialized = JSON.stringify(filtered);
    const safeFiltered =
      serialized.length > 2500000
        ? filtered.map((r: any) => (r.status === "ACCEPTED" ? stripHeavyFromShareRequest(r) : r))
        : filtered;

    return NextResponse.json({ success: true, shareRequests: safeFiltered });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err.message || "Failed to fetch share requests" },
      { status: 500 }
    );
  }
}

// POST: Add new share request (with immediate cloud delivery) or update status of existing share request
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { shareRequest, updateRequest } = body;

    return await withGistLock(async () => {
      const { users, folders, decks, shareRequests } = await getGistData({ forceFresh: true });
      let updatedList = [...shareRequests];
      let foldersModified = false;
      let decksModified = false;

      if (shareRequest) {
        // Hydrate content from sender's cloud storage and deliver directly into recipient's cloud library
        const { hydratedRequest, recipientId, delivered } = hydrateAndDeliverShareRequest(
          shareRequest,
          users,
          folders,
          decks
        );

        if (!recipientId) {
          return NextResponse.json(
            {
              success: false,
              error: `Không tìm thấy người nhận "${shareRequest.recipientIdentity || shareRequest.targetUsernameOrEmail || ""}" trên hệ thống Cloud! Vui lòng kiểm tra lại Email hoặc Tên đăng nhập.`,
            },
            { status: 404 }
          );
        }

        if (delivered) {
          foldersModified = true;
          decksModified = true;
        }

        const newItemKey =
          hydratedRequest.itemType === "DECK"
            ? String(hydratedRequest.deckData?.id || hydratedRequest.deckTitle || "").replace(/^shared_deck_/, "")
            : String(hydratedRequest.folderId || hydratedRequest.folderData?.id || hydratedRequest.folderName || "").replace(/^shared_folder_/, "");

        // Deduplicate if same owner already shared the exact same folder/deck to the same recipient
        const existingIdx = updatedList.findIndex((r: any) => {
          if (!r) return false;
          if (r.id === hydratedRequest.id) return true;
          if (
            r.ownerId === hydratedRequest.ownerId &&
            r.recipientId &&
            r.recipientId === hydratedRequest.recipientId &&
            r.itemType === hydratedRequest.itemType
          ) {
            const rItemKey =
              r.itemType === "DECK"
                ? String(r.deckData?.id || r.deckTitle || "").replace(/^shared_deck_/, "")
                : String(r.folderId || r.folderData?.id || r.folderName || "").replace(/^shared_folder_/, "");
            return Boolean(newItemKey && rItemKey === newItemKey);
          }
          return false;
        });

        const requestToStore = stripHeavyFromShareRequest({
          ...hydratedRequest,
          status: existingIdx !== -1 && updatedList[existingIdx].status === "ACCEPTED" ? "ACCEPTED" : hydratedRequest.status,
        });

        if (existingIdx !== -1) {
          updatedList[existingIdx] = requestToStore;
        } else {
          updatedList.unshift(requestToStore);
        }
      } else if (updateRequest) {
        const { id, status } = updateRequest;
        const targetReq = updatedList.find((r: any) => r.id === id);

        if (targetReq) {
          const updatedReq = { ...targetReq, status };
          updatedList = updatedList.map((r: any) => (r.id === id ? stripHeavyFromShareRequest(updatedReq) : r));

          if (status === "ACCEPTED") {
            const { delivered } = hydrateAndDeliverShareRequest(
              updatedReq,
              users,
              folders,
              decks
            );
            if (delivered) {
              foldersModified = true;
              decksModified = true;
            }
          } else if (status === "REJECTED" && targetReq.recipientId) {
            const rid = targetReq.recipientId;
            if (targetReq.itemType === "DECK" && targetReq.deckData?.id) {
              const baseDeckId = String(targetReq.deckData.id).replace(/^shared_deck_/, "");
              const sharedDeckId = `shared_deck_${baseDeckId}`;
              if (Array.isArray(decks[rid])) {
                decks[rid] = decks[rid].filter((d: any) => d.id !== sharedDeckId);
                decksModified = true;
              }
              if (Array.isArray(folders[rid])) {
                const removeDeckFromTree = (nodes: any[]): any[] =>
                  nodes.map((f: any) => ({
                    ...f,
                    decks: Array.isArray(f.decks)
                      ? f.decks.filter((d: any) => d.id !== sharedDeckId)
                      : [],
                    children: Array.isArray(f.children) ? removeDeckFromTree(f.children) : [],
                  }));
                folders[rid] = removeDeckFromTree(folders[rid]);
                foldersModified = true;
              }
            } else if (targetReq.folderData?.id || targetReq.folderId) {
              const baseFolderId = String(targetReq.folderData?.id || targetReq.folderId).replace(/^shared_folder_/, "");
              const sharedFolderId = `shared_folder_${baseFolderId}`;
              if (Array.isArray(folders[rid])) {
                folders[rid] = folders[rid].filter((f: any) => f.id !== sharedFolderId);
                foldersModified = true;
              }
            }
          }
        }
      }

      const payload: {
        shareRequests: any[];
        folders?: Record<string, any[]>;
        decks?: Record<string, any[]>;
      } = {
        shareRequests: updatedList,
      };
      if (foldersModified) payload.folders = folders;
      if (decksModified) payload.decks = decks;

      const ok = await updateGistFiles(payload);

      if (!ok) {
        return NextResponse.json(
          { success: false, error: "Failed to persist share request to cloud" },
          { status: 500 }
        );
      }

      return NextResponse.json({
        success: true,
        shareRequests: updatedList.map(stripHeavyFromShareRequest),
      });
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err.message || "Failed to update share requests" },
      { status: 500 }
    );
  }
}
