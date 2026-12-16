import type { PostsByIdsQuery_postsInfoByIds as GqlPost, SubredditFeedElementsQuery_postFeed_Subreddit_elements_SearchPostsConnection_edges_PostInfoEdge_node_AdPost, SubredditFeedElementsQuery_postFeed_Subreddit_elements_SearchPostsConnection_edges_PostInfoEdge_node_AdPost_crosspostRoot_CrosspostRoot_post_Post_poll_PostPoll as GqlPoll, SubredditFeedElementsQuery_postFeed_Subreddit_elements_SearchPostsConnection_edges_PostInfoEdge_node_ProfilePost, SubredditFeedElementsQuery_postFeed_Subreddit_elements_SearchPostsConnection_edges_PostInfoEdge_node_SubredditPost, DevvitPostFragmentFragment, RemovedByCategory } from "../../../../api/types/gql"
import { getLogger } from "../../../../logging";
import { getState } from '../../../../state/utils';
import { checkGqlPostFiltered } from "../../../../features/filterReddit/checkPost";
import type { SubredditFilterVars } from "../../../../features/filterReddit/checkSubreddit";
import type { PostPage } from "../../../../features/filterReddit/types";
import type { CommentSort } from "../../types/common";
import type { PostFlair } from "../../types/flair";
import type { Media, MediaGallery, MediaRichtext, MediaText, PollData, Post } from "../../types/post";
import type { StateBase } from "../../types/state";
import type { Subreddit } from "../../types/subreddit";
import { processSubredditPostFlairGql, processSubredditUserFlairGql } from "../flair";
import { convertDevvitDataToIFrame } from "../posts";
import { mapAdEvents } from "./ads";
import { processAwards } from "./award";
import { convertGqlMediaAssets, convertGqlResolutions, convertSingleGqlMediaAsset, getLargestImage } from "./common";
import { getAuthorFlairFromGqlThing } from "./flair";
import { mapModerationInfoCommon } from "./moderationInfo";
import { processSubredditAboutInfoGql, processSubredditGql } from "./subreddit";
import { REDDIT_DOMAINS } from "../../../../constants";
import { convertRedditUrlToEmbed } from "../../utils";

const logger = getLogger('mapPostGql');
export type GqlPostNonDeleted = SubredditFeedElementsQuery_postFeed_Subreddit_elements_SearchPostsConnection_edges_PostInfoEdge_node_AdPost | SubredditFeedElementsQuery_postFeed_Subreddit_elements_SearchPostsConnection_edges_PostInfoEdge_node_ProfilePost | SubredditFeedElementsQuery_postFeed_Subreddit_elements_SearchPostsConnection_edges_PostInfoEdge_node_SubredditPost;

const vq = {
	low: 360,
	medium: 480,
	high: 720,
	highest: 1080
}

const getMedia = (data: GqlPostNonDeleted, devvitData?: DevvitPostFragmentFragment): Media | null => {
	const postFromState = getState().posts.models[data.id];
	if (postFromState) {
		if (data.content && postFromState.media) {
			postFromState.media.isRichtextPreview = false;
			postFromState.media.richtextContent = JSON.parse(data.content.richtext);
			return postFromState.media;
		}
	}

	const media = data.media;
	const obfuscatedUrl = (data.isNsfw || data.isSpoiler) && media?.obfuscated_still
		? getLargestImage(media.obfuscated_still, '', 3)?.url
		: null;
	const baseMedia = {
		obfuscated: obfuscatedUrl,
		...(data.content && {
			markdownContent: data.content.markdown,
			richtextContent: JSON.parse(data.content.richtext),
			mediaMetadata: convertGqlMediaAssets(data.content.richtextMedia, true),
		})
	} as MediaText | MediaRichtext;


	if (devvitData?.__typename === "DevvitPost") {
		return {
			...baseMedia,
			content: `devvit:${location.origin}/embed.html?${encodeURIComponent(convertDevvitDataToIFrame(devvitData).outerHTML)}`,
			type: "embed",
			width: 640,
			height: 512,
			provider: "reddit",
		};
	};

	if (data.gallery) {
		const galleryImages = data.gallery.items || [];
		const mappedItems: MediaGallery['gallery']['items'] = [];
		baseMedia.mediaMetadata ??= {};

		for (const it of galleryImages) {
			baseMedia.mediaMetadata[it.media.id] = convertSingleGqlMediaAsset(it.media, true);
			mappedItems.push({
				adEvents: it.adEvents ? mapAdEvents(it.adEvents) : [],
				caption: it.caption || undefined,
				callToAction: it.callToAction,
				displayAddress: it.displayAddress,
				id: Number(it.id),
				mediaId: it.media.id,
			})
		}

		return {
			...baseMedia,
			type: "gallery",
			gallery: {
				items: mappedItems
			},
		}
	};
	
	switch (media?.typeHint) {
		case "IMAGE":
			const still = media.still;
			if (still) {
				return {
					...baseMedia,
					...still.source.dimensions,
					type: "image",
					content: still.source.url,
					resolutions: convertGqlResolutions(still),
					altText: still.altText
				};
			};
			break;

		case "VIDEO":
			const str = media.streaming;
			const pkg = media.packagedMedia;
			if (str) {
				return {
					...baseMedia,
					...str.dimensions,
					type: "video",
					hlsUrl: str.hlsUrl.replace('cf.v', 'v'),
					dashUrl: str.dashUrl.replace('cf.v', 'v'),
					isGif: str.isGif,
					scrubberThumbSource: str.scrubberMediaUrl,
					posterUrl: media.still?.source.url as string,
					packagedMedia: {
						playbackMp4s: {
							duration: 0,
							permutations: pkg?.muxedMp4s ? Object.entries(pkg.muxedMp4s)
								.filter(([k, v]) => v && k !== "recommended")
								.map(([k, v]) => ({
									source: {
										url: v?.url,
										videoCodec: 'H264',
										dimensions: {
											width: 1080,
											height: vq[k],
										}
									},
								})) : []
						}
					}
				}
			};
			break;

		case "GIFVIDEO":
			const anim = media.animated;
			if (anim?.mp4_source && media.still) {
				return {
					...baseMedia,
					...anim.mp4_source.dimensions as { width: number, height: number },
					type: "gifvideo",
					content: anim.mp4_source.url,
					gifBackgroundImage: media.still?.source.url as string,
					resolutions: convertGqlResolutions(anim, 'mp4_'),
				};
			};
			break;

		case "EMBED":
			if (media.video) {
				return {
					...baseMedia,
					...media.video.dimensions,
					type: "embed",
					content: `https://www.redditmedia.com/mediaembed/${data.id.slice(3)}?responsive=true&is_nightmode=true`,
					provider: media.video.attribution.providerName as string,
				}
			};
			break;
	};

	if (data.isSelfPost) {
		baseMedia.type = "rtjson";
		baseMedia.richtextContent ??= { document: [] };
		return baseMedia;
	};

	if (data.url) {
		const url = new URL(data.url);
		if (REDDIT_DOMAINS.has(url.hostname)) {
			return {
				...baseMedia,
				...convertRedditUrlToEmbed(url)
			}
		}
	}
	if (baseMedia.richtextContent) return baseMedia;

	return null;
};

const getFlair = (post: GqlPostNonDeleted): PostFlair[] => {
	const flairIndicators: PostFlair[] = [];
	const flair = post.flair;

	if (flair) {
		if (flair.richtext) {
			flairIndicators.push({
				type: "richtext",
				richtext: JSON.parse(flair.richtext),
				textColor: flair.textColor?.toLowerCase() as "light" | "dark" || "dark",
				backgroundColor: flair.template.backgroundColor || "",
				cssClass: null,
				templateId: flair.template.id,
			});
		}
		if (typeof flair.text === 'string') {
			flairIndicators.push({
				type: "text",
				text: flair.text,
				textColor: flair.textColor?.toLowerCase() as "light" | "dark" || "dark",
				backgroundColor: flair.template.backgroundColor || "",
				cssClass: null,
				templateId: flair.template.id,
			});
		}
	}
	if (post.isSpoiler) flairIndicators.push({ text: "spoiler", type: "spoiler" });
	if (post.isNsfw) flairIndicators.push({ text: "nsfw", type: "nsfw" });
	return flairIndicators;
};

const processGqlPoll = (poll: GqlPoll): PollData => ({
	options: poll.options,
	resolvedOptionId: poll.resolvedOptionId,
	totalVoteCount: poll.totalVoteCount ?? poll.options.reduce((acc, opt) => acc + opt.voteCount, 0),
	userSelection: poll.selectedOptionId,
	voteUpdatesRemained: null,
	votingEndTimestamp: Date.parse(poll.votingEndsAt),
});

// Based on new reddit's own code
const redditMediaDomains = /i\.redd\.it|v\.redd\.it|i\.reddituploads\.com|preview\.redd\.it|cf\.preview\.redd\.it/;
function getSource(post: GqlPostNonDeleted) {
	if (post.__typename === "AdPost" || (!post.isSelfPost && !redditMediaDomains.test(post.domain || ""))) {
		const expirationTimestamp = post.outboundLink?.expiresAt ? Date.parse(post.outboundLink.expiresAt) : null;

		return {
			displayText: post.domain || "",
			url: post.url || "",
			...(post.outboundLink && {
				outboundUrl: post.outboundLink.url || undefined,
				outboundUrlCreated: expirationTimestamp ? expirationTimestamp - 3600000 : undefined,
				outboundUrlExpiration: expirationTimestamp || undefined,
			}),
		};
	};
	return null;
}


export function processGqlPost(post: GqlPost, devvit?: any, currPage?: PostPage, subVars?: SubredditFilterVars & { id: string | null }
): Post {
	if (post.__typename === "UnavailablePost") {
		throw new Error(`Unexpected '${post.__typename}' node`);
	}

	if (post.__typename === "DeletedSubredditPost") {
		return {
			author: '[deleted]',
			authorId: null,
			belongsTo: {
				type: post.subreddit ? 'subreddit' : 'profile',
				id: post.subreddit?.id,
			},
			created: Date.parse(post.createdAt),
			events: [],
			flair: [],
			id: post.id,
			isScoreHidden: true,
			numComments: post.commentCount,
			postId: post.id,
			permalink: `https://www.reddit.com/${post.subreddit?.prefixedName}/comments/${post.id.slice(3)}/deleted_by_user`,
			removedByCategory: "deleted",
			score: 0,
			thumbnail: {
				url: 'default',
				width: 0,
				height: 0
			},
			title: post.title,
			upvoteRatio: 1,
			voteState: 0,
		}
	}

	const author = post.authorInfo?.__typename === "Redditor" ? post.authorInfo : null;
	const subreddit = post.__typename === "SubredditPost" ? post.subreddit : post.profile;
	const isFiltered = checkGqlPostFiltered(post, subVars, currPage);

	return {
		...mapModerationInfoCommon(post.moderationInfo),
		allAwardings: post.awardings && processAwards(post.awardings),
		author: author?.name ?? "[deleted]",
		authorId: author?.id ?? null,
		authorIsBlocked: (post as any).isAuthorBlocked,
		belongsTo: {
			type: post.__typename === "SubredditPost" ? 'subreddit' : 'profile',
			id: subreddit?.id ?? subVars?.id ?? ''
		},
		contestMode: post.isContestMode,
		created: Date.parse(post.createdAt),
		crosspostParentId: post.crosspostRoot?.post.id,
		crosspostRootId: post.crosspostRoot?.post.id,
		distinguishType: post.distinguishedAs?.toLowerCase(),
		domain: post.domain,
		domainOverride: null,
		editedAt: post.editedAt ? Date.parse(post.editedAt) : null,
		eventInfo: post.postEventInfo ? {
			eventIsLive: post.postEventInfo.isLive,
			eventStart: Date.parse(post.postEventInfo.startsAt) / 1000,
			eventEnd: Date.parse(post.postEventInfo.endsAt) / 1000,
		} : undefined,
		flair: getFlair(post),
		hidden: isFiltered || post.isHidden,
		id: post.id,
		isArchived: post.isArchived,
		isAuthorCakeday: author?.isCakeDayNow,
		isCrosspostable: post.isCrosspostable,
		isFollowed: post.isFollowed,
		isGildable: post.isGildable,
		isLocked: post.isLocked,
		isNSFW: post.isNsfw,
		isPinned: post.isStickied,
		isScoreHidden: post.isScoreHidden,
		isSpoiler: post.isSpoiler,
		isStickied: post.isStickied,
		media: getMedia(post, devvit),
		numComments: post.commentCount,
		numCrossposts: 0,
		numDuplicates: 0,
		permalink: post.permalink,
		pollData: post.poll ? processGqlPoll(post.poll) : null,
		postId: post.id,
		preview: post.media?.still
			? {
				url: post.media.still.source.url,
				...post.media.still.source.dimensions
			} : null,
		removedByCategory: (post.removedByCategory?.toLowerCase() as Lowercase<RemovedByCategory>),
		saved: post.isSaved,
		score: post.score,
		source: getSource(post),
		suggestedSort: post.suggestedCommentSort === "BLANK"
			? undefined
			: post.suggestedCommentSort?.toLowerCase() as CommentSort | undefined,
		thumbnail: post.thumbnail
			? { url: post.thumbnail.url, ...post.thumbnail.dimensions }
			: { url: 'default', width: 0, height: 0 },
		// @ts-ignore
		title: post.title ?? post.postTitle,
		upvoteRatio: post.upvoteRatio,
		viewCount: (post as any).postStats?.viewCountTotal ?? 0,
		voteState: post.voteState === "NONE" ? 0 : post.voteState === "UP" ? 1 : -1,
		...(post.__typename === "AdPost"
			? {
				adPromotedUserPostIds: post.promotedUserPosts?.map(p => (p as any).id),
				adSupplementaryText: post.adSupplementaryTextRichtext,
				callToAction: post.callToAction,
				events: mapAdEvents(post.adEvents),
				impressionId: post.impressionId,
				isCreatedFromAdsUi: post.isCreatedFromAdsUi,
				isSponsored: true,
				isSurveyAd: post.isSurveyAd,
			}
			: {
				events: [],
			}
		)
	}
}


export function addGqlPostToState(post: GqlPostNonDeleted, subId: string | null, state: StateBase, currPage: PostPage, postRecContext?: any) {
	const crossPost = post.crosspostRoot?.post;
	if (crossPost) {
		// @ts-ignore
		addGqlPostToState(crossPost, null, state, currPage);
	}

	const appState = getState();
	const sub = (post as SubredditFeedElementsQuery_postFeed_Subreddit_elements_SearchPostsConnection_edges_PostInfoEdge_node_SubredditPost).subreddit
		?? (post as SubredditFeedElementsQuery_postFeed_Subreddit_elements_SearchPostsConnection_edges_PostInfoEdge_node_ProfilePost).profile;
	subId ??= (sub as any).id as string;
	state.authorFlair[subId] ??= { '[deleted]': null };
	if (post.authorInfo?.name)
		(state.authorFlair[subId] as any)[post.authorInfo.name] = getAuthorFlairFromGqlThing(post.authorFlair);

	if (!appState.subreddits.models[subId]) {
		const key = post.__typename.endsWith('SubredditPost') ? 'subreddits' : 'profiles';
		if (sub) {
			if (!appState.postFlair[subId])
				state.postFlair[subId] ??= processSubredditPostFlairGql(sub);
			if (!appState.features.userFlair[subId])
				state.userFlair[subId] ??= processSubredditUserFlairGql(sub);

			state.subredditAboutInfo[subId] ??= processSubredditAboutInfoGql(sub);
			state[key][subId] ??= processSubredditGql(sub);

		} else if (!state[key][subId]) {
			//logger.err(`Missing subreddit data for ${subId}!`);
			if (!appState[key].models[subId])
				// @ts-ignore
				state[key][subId] ??= {
					displayText: 'r/unknown',
					id: subId,
					name: '',
					icon: {
						width: 256,
						height: 256,
						url: "",
					},
					isQuarantined: false,
					subscribers: NaN,
					type: key === 'profiles' ? 'user' : 'public',
					url: '/r/unknown/'
				};
			if (!appState.postFlair[subId])
				state.postFlair[subId] ??= {
					displaySettings: {
						isEnabled: true,
						position: "right"
					}
				};
			if (!appState.features.userFlair[subId])
				state.userFlair[subId] ??= {
					displaySettings: {
						isEnabled: true,
						isUserEnabled: false,
						position: "right"
					}
				};
		}
	}

	const abt = state.subredditAboutInfo[subId] ?? appState.subreddits.about[subId];
	const s = (
		state.subreddits[subId] ?? appState.subreddits.models[subId]
		?? state.profiles[subId] ?? appState.profiles.models[subId]
	) as Subreddit;
	const subVars: SubredditFilterVars & { id: string | null } = {
		id: subId,
		name: s.name,
		description: abt?.publicDescription,
		isNsfw: s.isNSFW
	}

	// @ts-ignore
	const mappedPost = processGqlPost(post, post.devvit, currPage, subVars);

	if (postRecContext?.content?.richtext) {
		const { content, subreddit, typeIdentifier } = postRecContext;
		mappedPost.recommendationContext = {
			content: JSON.parse(content.richtext),
			isContextHidden: false,
			source: {
				source: typeIdentifier?.toLowerCase(),
				subredditId: subreddit?.id,
				subredditName: subreddit?.prefixedName
			}
		}
	}

	state.posts[post.id] = mappedPost;

	return state;
}

(window as any).addGqlPostToState = addGqlPostToState;