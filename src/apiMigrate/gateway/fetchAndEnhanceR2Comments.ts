import { getGIPHYGifsByIds } from "../../api/giphy";
import { gqlFetch } from "../../api/gql";
import { getREST } from "../../api/rest";
import svcGqlFetch from "../../api/shredditGql";
import type { CommentMediaDetailsQuery, ModQueueTriggerType } from "../../api/types/gql";
import { clientConfig } from "../../features/settings";
import { getLogger } from "../../logging";
import { errToStr } from "../../utils/misc";
import { blockedByUserNames } from "./listingPage";
import { getVideoMediaMetadataGql, getMuxedMP4sDownloadRTJSON } from "./mappers/common";
import type { Comment, CommentMedia } from "./types/comment";
import { type Document, FormattingFlag } from "./types/richtext";

const logger = getLogger('fixR2CommentsMedia');

export async function fixR2CommentsMedia(comments: Record<string, Comment>) {
	// some giphy comments don't have the proper metadata, and have {"status":"invalid"}. So we'll fetch it from GIPHY.
	const brokenGiphyCommentMediaMetadatas: Record<string, { key: string; mediaMetadata: CommentMedia['mediaMetadata']; }[]> = {};
	const giphyIdsToFetch: Set<string> = new Set();

	// reddit doesn't include videos in comments on the old API
	const videoCommentIncompleteMedias: Record<string, CommentMedia> = {};
	const videoCommentIdsToFetch: string[] = [];

	// get blocked user comments
	const blockedIds: string[] = [];

	// get mod queue triggers
	const moderationInfoToFetch: string[] = [];

	for (const comment of Object.values(comments)) {
		if (clientConfig.enhancements.revealBlockedComments && comment.unrepliableReason === "NEAR_BLOCKER" && comment.media.richtextContent.document[0]?.c?.[0]?.t === "[unavailable]") {
			blockedIds.push(comment.id);
			continue;
		}

		const [firstMediaKey, firstMedia]: [string | null, any] = (comment.media.mediaMetadata && Object.entries(comment.media.mediaMetadata)[0]) ?? [null, null];

		if (firstMedia && firstMedia.status === "invalid" && firstMediaKey?.startsWith("giphy|")) {
			const giphyId = firstMediaKey.split("|")[1] as string;
			giphyIdsToFetch.add(giphyId);

			(brokenGiphyCommentMediaMetadatas[giphyId] ??= []).push({
				key: firstMediaKey,
				mediaMetadata: comment.media.mediaMetadata
			});

		} else if (comment.media.richtextContent.document.some(node => node.e === "video")) {
			videoCommentIdsToFetch.push(comment.id);
			videoCommentIncompleteMedias[comment.id] = comment.media;
		}

		if (comment.bannedAtUTC) {
			moderationInfoToFetch.push(comment.id);
		}
	}

	const commentFixerPromises: Promise<void>[] = [];

	if (giphyIdsToFetch.size > 0) {
		logger.log(`Fetching ${giphyIdsToFetch.size} GIFs from GIPHY...`, true);
		commentFixerPromises.push(
			getGIPHYGifsByIds(giphyIdsToFetch).then(redditGiphyGifDatas => {
				for (const giphyId of giphyIdsToFetch) {
					const gifData = redditGiphyGifDatas[giphyId];
					const brokenMediaMetadatas = brokenGiphyCommentMediaMetadatas[giphyId];

					if (gifData && brokenMediaMetadatas) {
						for (const { key, mediaMetadata } of brokenMediaMetadatas) {
							gifData.id ??= key;
							mediaMetadata[key] = gifData;
						}
					}
				}
			}).catch(e => {
				logger.err("Error fetching GIPHY GIF data: " + errToStr(e));
			})
		);
	}

	if (videoCommentIdsToFetch.length > 0) {
		logger.log(`Loading ${videoCommentIdsToFetch.length} comments with videos...`, true);
		commentFixerPromises.push(
			gqlFetch<CommentMediaDetailsQuery>(
				"CommentMediaDetails", "4228949b61fb4a9c17aed04edc4be641a7c48a12fbd506151afde1ce0e335857", { ids: videoCommentIdsToFetch }
			).then(({ commentsByIds }) => {
				for (const comment of commentsByIds) {
					if (!comment) continue;
					const incompleteMedia = videoCommentIncompleteMedias[comment.id];
					const videoAsset = comment.content?.richtextMedia?.[0];

					if (incompleteMedia && videoAsset?.__typename === "VideoAsset" && videoAsset?.status === "VALID") {
						incompleteMedia.mediaMetadata = {
							[videoAsset.id]: getVideoMediaMetadataGql(videoAsset)
						};
						const muxedMp4s = videoAsset.packagedMedia?.muxedMp4s;
						if (clientConfig.enhancements.commentVideoDownloads && muxedMp4s) {
							incompleteMedia.richtextContent.document.push(...getMuxedMP4sDownloadRTJSON(muxedMp4s));
						}
					}
				}
			}).catch(e => {
				logger.err("Error fetching videos in comments: " + errToStr(e));
			})
		);
	}

	if (blockedIds.length > 0) {
		logger.log(`Loading ${blockedIds.length} comments from blocked user`, true);
		commentFixerPromises.push(
			gqlFetch('LiveCommentsByIds', '204ea18ae788f27a86ce0eba13ab51755afb0d1a4d5f10aa2f58096e2b8ad1f7',
				{ ids: blockedIds, includeAwards: false, includeIsGildable: false, commentAnnotationTypes: [], includePremiumAvatarTreatment: false, includeRedditHandleInfo: false, includeVerificationStatus: false },
				{ anonymous: true }
			).then(({ commentsByIds }) => {
					for (const { id, content: { richtext }, authorInfo: { id: authorId, name, iconSmall } } of commentsByIds) {
						const noticeText = `Comment ${name} loaded from logged-out API (why: u/${name} blocked you)`;
						blockedByUserNames.add(name.toLowerCase());

						const comment = comments[id] as Comment;
						const rtjson = JSON.parse(richtext);
						comment.author = name;
						comment.authorId = authorId;
						comment.profileImage = iconSmall?.url;
						comment.media.richtextContent = {
							document: (rtjson.document as Document).concat(
								{ e: "hr" },
								{
									e: "par", c: [
										{ e: "text", t: noticeText, f: [[FormattingFlag.italic, 0, noticeText.length]] }
									]
								}
							)
						};
					}
				}).catch(e => {
					logger.err("Error fetching blocked comments data: " + errToStr(e));
				})
		);
	};

	if (moderationInfoToFetch.length) {
		logger.log(`Fetching moderation info for ${moderationInfoToFetch.length} comments`, true);
		moderationInfoToFetch.forEach(id => commentFixerPromises.push(
			svcGqlFetch("CommentModerationInfo", { id }).then(({ commentById }) => {
				if (commentById?.moderationInfo) {
					const info = commentById?.moderationInfo;
					const comment = comments[id] as Comment;
					comment.bannedBy = info.verdictByRedditorInfo?.displayName ?? null;
					comment.banReason = info.banReason;
					comment.modNote = info.modNote;
					comment.modQueueTriggers = info.modQueueTriggers;
					for (const trigger of comment.modQueueTriggers ?? []) {
						if (trigger && mqTriggerD2xUnsupported.has(trigger?.type)) {
							trigger.message = `(${trigger.type}) ${trigger.message}`;
							trigger.type = "AUTOMOD";
						}
					}
					comment.isRemoved = info.isRemoved;
				}
			}).catch(e => logger.err(`Error fetching moderation info for comment ${id}: ${errToStr(e)}`))
		));
	};

	await Promise.all(commentFixerPromises);
	return comments;
}export const mqTriggerD2xUnsupported = new Set<ModQueueTriggerType>(["COMMENT_GUIDANCE", "DOMAIN_BAN", "POST_GUIDANCE"]);

