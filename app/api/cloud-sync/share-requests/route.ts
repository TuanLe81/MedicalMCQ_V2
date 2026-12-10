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
  reconcileUserFoldersAndDecks,
  hydrateAndDeliverShareRequest,
  stripHeavyFromShareRequest,
  UserCloudBundle,
} from "@/lib/cloud-sync";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// GET: Fetch share requests relevant to a user (both incoming & outgoing)
export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const targetIdentity = searchParams.get("targetIdentity")?.toLowerCase().trim().replace(/^@/, "");
    const targetEmail = searchParams.get("targetEmail")?.toLowerCase().trim();
    const targetUsername = searchParams.get("targetUsername")?.toLowerCase().trim().replace(/^@/, "");
    const targetId = searchParams.get("targetId");
    const forceFresh = searchParams.get("fresh") === "1";

    const { users, folders, decks, shareRequests, userMeta } = await getGistData({ forceFresh });

    if (!targetIdentity && !targetEmail && !targetId && !targetUsername) {
      return NextResponse.json({
        success: true,
        shareRequests: (shareRequests || []).map(stripHeavyFromShareRequest),
      });
    }

    const candidateIds = resolveUserCandidateIds(users, targetId, targetEmail, targetUsername);
    const canonicalId = resolveCanonicalUserId(users, targetId, targetEmail, targetUsername);
    const matchedUser = users.find((u: any) => u && candidateIds.includes(u.id));
    const effectiveEmail = targetEmail || matchedUser?.email?.toLowerCase().trim();
    const effectiveUsername =
      targetUsername || matchedUser?.username?.toLowerCase().trim().replace(/^@/, "");

    const tempFolders = { ...folders };
    const tempDecks = { ...decks };

    const matchingIncoming = (shareRequests || []).filter((r: any) => {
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
        (rUser === effectiveUsername ||
          rIdent === effectiveUsername ||
          rTarget === effectiveUsername)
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

    // Outgoing share requests sent BY this user
    const matchingSent = (shareRequests || [])
      .filter((r: any) => {
        if (!r) return false;
        const oEmail = r.ownerEmail?.toLowerCase().trim();
        return (
          (r.ownerId && candidateIds.includes(r.ownerId)) ||
          (effectiveEmail && oEmail === effectiveEmail)
        );
      })
      .map(stripHeavyFromShareRequest);

    // Deduplicate repeated incoming share requests of the same item from the same owner (keep newest)
    const dedupedMap = new Map<string, any>();
    for (const r of matchingIncoming) {
      const itemKey =
        r.itemType === "DECK"
          ? `DECK_${String(r.deckData?.id || r.deckTitle || r.id).replace(/^shared_deck_/, "")}`
          : `FOLDER_${String(r.folderId || r.folderData?.id || r.folderName || r.id).replace(/^shared_folder_/, "")}`;
      const dedupeKey = `${r.ownerId || r.ownerEmail || "owner"}__${itemKey}`;
      if (!dedupedMap.has(dedupeKey)) {
        dedupedMap.set(dedupeKey, r);
      } else {
        const existing = dedupedMap.get(dedupeKey);
        const existTs = existing.sharedAtMs || 0;
        const currTs = r.sharedAtMs || 0;
        if (currTs > existTs) {
          dedupedMap.set(dedupeKey, r);
        }
      }
    }

    const recipientDeletedIds =
      (canonicalId && userMeta[canonicalId]?.deletedIds) ||
      (targetId && userMeta[targetId]?.deletedIds) ||
      {};

    const filtered = Array.from(dedupedMap.values()).map((r: any) => {
      if (r.status !== "PENDING") {
        return stripHeavyFromShareRequest(r);
      }
      const { hydratedRequest } = hydrateAndDeliverShareRequest(
        r,
        users,
        tempFolders,
        tempDecks,
        { isNewExplicitShare: false, recipientDeletedIds }
      );
      return hydratedRequest;
    });

    // Keep HTTP response under Vercel's 4.5MB limit
    const serialized = JSON.stringify(filtered);
    const safeFiltered =
      serialized.length > 2200000
        ? filtered.map((r: any) =>
            r.status === "ACCEPTED" ? stripHeavyFromShareRequest(r) : stripHeavyFromShareRequest(r)
          )
        : filtered;

    return NextResponse.json({
      success: true,
      shareRequests: safeFiltered,
      sentShareRequests: matchingSent,
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err.message || "Failed to fetch share requests" },
      { status: 500 }
    );
  }
}

// POST: Add 1 or multiple share requests (with immediate atomic delivery to per-user bundles) or update status
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { shareRequest, shareRequests: batchShareRequests, updateRequest, senderSync } = body;

    return await withGistLock(async () => {
      const snap = await getGistData({ forceFresh: true });
      const { users, folders, decks, shareRequests, userMeta } = snap;
      let updatedList = [...(shareRequests || [])];
      const modifiedUserIds = new Set<string>();

      const buildUserBundle = (uid: string): UserCloudBundle => {
        const meta = userMeta[uid] || {};
        const deletedIds = meta.deletedIds || {};
        const rec = reconcileUserFoldersAndDecks(folders[uid] || [], decks[uid] || [], deletedIds);
        return {
          version: 2,
          userId: uid,
          updatedAtMs: Date.now(),
          deletedIds,
          customSpecialties: meta.customSpecialties || [],
          hiddenSpecialties: meta.hiddenSpecialties || [],
          folders: rec.folders,
          decks: rec.decks,
        };
      };

      // Optional inline sender sync so newly created/edited decks are persisted before hydrating shares
      if (senderSync && senderSync.userId) {
        const senderCanonical =
          resolveCanonicalUserId(users, senderSync.userId, senderSync.email, senderSync.username) ||
          senderSync.userId;
        const senderDeleted = mergeDeletedIdsMaps(
          userMeta[senderCanonical]?.deletedIds,
          senderSync.deletedIds
        );
        userMeta[senderCanonical] = {
          ...(userMeta[senderCanonical] || {}),
          deletedIds: senderDeleted,
          updatedAtMs: Date.now(),
        };
        if (Array.isArray(senderSync.folders)) {
          folders[senderCanonical] = mergeFolderLists(
            folders[senderCanonical] || [],
            senderSync.folders,
            senderDeleted
          );
        }
        if (Array.isArray(senderSync.decks)) {
          decks[senderCanonical] = mergeDeckLists(
            decks[senderCanonical] || [],
            senderSync.decks,
            senderDeleted
          );
        }
        modifiedUserIds.add(senderCanonical);
      }

      const incomingShares: any[] = Array.isArray(batchShareRequests)
        ? batchShareRequests
        : shareRequest
        ? [shareRequest]
        : [];

      const deliveredRecipients: Array<{
        recipientId: string;
        recipientName?: string;
        recipientEmail?: string;
        recipientUsername?: string;
      }> = [];
      const failedTargets: string[] = [];

      if (incomingShares.length > 0) {
        for (const sr of incomingShares) {
          if (!sr) continue;

          // Pre-locate recipient so we can pass their deletedIds map (and lift tombstones on explicit re-share!)
          const preCheck = hydrateAndDeliverShareRequest(
            sr,
            users,
            { ...folders },
            { ...decks },
            { isNewExplicitShare: false }
          );

          if (!preCheck.recipientId) {
            failedTargets.push(
              sr.recipientIdentity || sr.targetUsernameOrEmail || sr.recipientEmail || "Không rõ"
            );
            continue;
          }

          const recCanonical =
            resolveCanonicalUserId(users, preCheck.recipientId, undefined, undefined) ||
            preCheck.recipientId;

          // Consolidate recipient's existing data across any historical aliases first so nothing is lost
          const recCandidates = resolveUserCandidateIds(users, recCanonical, undefined, undefined);
          let recDeleted = userMeta[recCanonical]?.deletedIds || {};
          let recFolders: any[] = [];
          let recDecks: any[] = [];
          for (const cid of [
            ...recCandidates.filter((c) => c !== recCanonical),
            recCanonical,
          ]) {
            if (userMeta[cid]?.deletedIds) {
              recDeleted = mergeDeletedIdsMaps(recDeleted, userMeta[cid].deletedIds);
            }
            if (folders[cid]) recFolders = mergeFolderLists(recFolders, folders[cid], recDeleted);
            if (decks[cid]) recDecks = mergeDeckLists(recDecks, decks[cid], recDeleted);
          }
          folders[recCanonical] = recFolders;
          decks[recCanonical] = recDecks;
          userMeta[recCanonical] = {
            ...(userMeta[recCanonical] || {}),
            deletedIds: recDeleted,
          };

          // Now execute authoritative hydration & delivery (clears tombstones for shared items & stamps fresh deliveryTs)
          const { hydratedRequest, recipientId, delivered } = hydrateAndDeliverShareRequest(
            { ...sr, recipientId: recCanonical, status: "PENDING" },
            users,
            folders,
            decks,
            {
              isNewExplicitShare: true,
              recipientDeletedIds: userMeta[recCanonical].deletedIds,
            }
          );

          if (!recipientId) {
            failedTargets.push(
              sr.recipientIdentity || sr.targetUsernameOrEmail || sr.recipientEmail || "Không rõ"
            );
            continue;
          }

          if (delivered) {
            modifiedUserIds.add(recipientId);
          }
          if (sr.ownerId) {
            const ownerCanonical =
              resolveCanonicalUserId(users, sr.ownerId, sr.ownerEmail, undefined) || sr.ownerId;
            if (decks[ownerCanonical]?.length) {
              modifiedUserIds.add(ownerCanonical);
            }
          }

          deliveredRecipients.push({
            recipientId,
            recipientName: hydratedRequest.recipientName,
            recipientEmail: hydratedRequest.recipientEmail,
            recipientUsername: hydratedRequest.recipientUsername,
          });

          const newItemKey =
            hydratedRequest.itemType === "DECK"
              ? String(hydratedRequest.deckData?.id || hydratedRequest.deckTitle || "").replace(
                  /^shared_deck_/,
                  ""
                )
              : String(
                  hydratedRequest.folderId ||
                    hydratedRequest.folderData?.id ||
                    hydratedRequest.folderName ||
                    ""
                ).replace(/^shared_folder_/, "");

          // Remove older duplicate request for the exact same item + owner + recipient, then unshift fresh PENDING request at top
          updatedList = updatedList.filter((r: any) => {
            if (!r) return false;
            if (r.id === hydratedRequest.id) return false;
            if (
              r.ownerId === hydratedRequest.ownerId &&
              r.recipientId &&
              r.recipientId === hydratedRequest.recipientId &&
              r.itemType === hydratedRequest.itemType
            ) {
              const rItemKey =
                r.itemType === "DECK"
                  ? String(r.deckData?.id || r.deckTitle || "").replace(/^shared_deck_/, "")
                  : String(r.folderId || r.folderData?.id || r.folderName || "").replace(
                      /^shared_folder_/,
                      ""
                    );
              if (newItemKey && rItemKey === newItemKey) return false;
            }
            return true;
          });

          // Store fresh PENDING share request so recipient ALWAYS receives bell notification & inbox alert!
          const requestToStore = stripHeavyFromShareRequest({
            ...hydratedRequest,
            status: "PENDING",
          });
          updatedList.unshift(requestToStore);
        }

        if (deliveredRecipients.length === 0 && failedTargets.length > 0) {
          return NextResponse.json(
            {
              success: false,
              error: `Không tìm thấy người nhận "${failedTargets.join(", ")}" trên hệ thống Cloud! Vui lòng chọn từ danh sách gợi ý hoặc kiểm tra lại Email / Tên đăng nhập.`,
            },
            { status: 404 }
          );
        }
      } else if (updateRequest) {
        const { id, status } = updateRequest;
        const targetReq = updatedList.find((r: any) => r && r.id === id);

        if (targetReq) {
          const updatedReq = { ...targetReq, status };
          updatedList = updatedList.map((r: any) =>
            r && r.id === id ? stripHeavyFromShareRequest(updatedReq) : r
          );

          const rawRid = targetReq.recipientId;
          const rid = rawRid
            ? resolveCanonicalUserId(users, rawRid, targetReq.recipientEmail, targetReq.recipientUsername) ||
              rawRid
            : null;

          if (status === "ACCEPTED" && rid) {
            const recMeta = userMeta[rid] || {};
            const { delivered } = hydrateAndDeliverShareRequest(
              { ...updatedReq, recipientId: rid },
              users,
              folders,
              decks,
              { isNewExplicitShare: true, recipientDeletedIds: recMeta.deletedIds }
            );
            if (delivered) {
              modifiedUserIds.add(rid);
            }
          } else if (status === "REJECTED" && rid) {
            const nowTs = Date.now();
            const nextDeleted = { ...(userMeta[rid]?.deletedIds || {}) };

            if (targetReq.itemType === "DECK" && targetReq.deckData?.id) {
              const baseDeckId = String(targetReq.deckData.id).replace(/^shared_deck_/, "");
              const sharedDeckId = `shared_deck_${baseDeckId}`;
              nextDeleted[sharedDeckId] = nowTs;

              if (Array.isArray(decks[rid])) {
                decks[rid] = decks[rid].filter((d: any) => d.id !== sharedDeckId);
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
              }
              userMeta[rid] = { ...(userMeta[rid] || {}), deletedIds: nextDeleted };
              modifiedUserIds.add(rid);
            } else if (targetReq.folderData?.id || targetReq.folderId) {
              const baseFolderId = String(targetReq.folderData?.id || targetReq.folderId).replace(
                /^shared_folder_/,
                ""
              );
              const sharedFolderId = `shared_folder_${baseFolderId}`;
              nextDeleted[sharedFolderId] = nowTs;

              if (Array.isArray(folders[rid])) {
                // Also tombstone any shared decks inside that rejected folder
                const collectRejectedIds = (nodes: any[]) => {
                  for (const n of nodes || []) {
                    if (!n) continue;
                    if (n.id === sharedFolderId) {
                      const markSub = (sub: any) => {
                        if (sub?.id) nextDeleted[sub.id] = nowTs;
                        for (const dk of sub?.decks || []) {
                          if (dk?.id) nextDeleted[dk.id] = nowTs;
                        }
                        for (const ch of sub?.children || []) markSub(ch);
                      };
                      markSub(n);
                    } else if (Array.isArray(n.children)) {
                      collectRejectedIds(n.children);
                    }
                  }
                };
                collectRejectedIds(folders[rid]);
                folders[rid] = folders[rid].filter((f: any) => f.id !== sharedFolderId);
              }
              if (Array.isArray(decks[rid])) {
                decks[rid] = decks[rid].filter((d: any) => !nextDeleted[d.id]);
              }
              userMeta[rid] = { ...(userMeta[rid] || {}), deletedIds: nextDeleted };
              modifiedUserIds.add(rid);
            }
          }
        }
      }

      const perUserBundles: Record<string, UserCloudBundle> = {};
      for (const uid of modifiedUserIds) {
        perUserBundles[uid] = buildUserBundle(uid);
      }

      const ok = await updateGistFiles({
        shareRequests: updatedList,
        ...(Object.keys(perUserBundles).length > 0 ? { perUserBundles } : {}),
      });

      if (!ok) {
        return NextResponse.json(
          { success: false, error: "Failed to persist share request to cloud" },
          { status: 500 }
        );
      }

      return NextResponse.json({
        success: true,
        deliveredRecipients,
        failedTargets,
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
