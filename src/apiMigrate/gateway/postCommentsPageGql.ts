import { gqlFetch } from "../../api/gql";
import { getREST } from "../../api/rest";
import { RedditAPIError } from "../../api/restErr";
import { getLogger } from "../../logging";
import { getState } from '../../state/utils';
import { userPrefs } from "../../state/addIdentity";
import { errToStr } from "../../utils/misc";
import { addGqlCommentForestToState } from "./mappers/gql/comment";
import { makePostCommentsStateGql } from "./mappers/gql/listing";
import { postAndCommentsListing } from "./mappers/listing";
import { fetchSubredditPageExtra } from "./fetchSubredditDetails";
import type { PostCommentsQuery, CommentSort, PostCommentsQueryVariables, PostsByIdsQuery, PostsByIdsQuery_postsInfoByIds, PostsByIdsQueryVariables, CommentForestTreesFragmentFragment, GetCommentByIdWithChildrenQuery, GetCommentByIdWithChildrenQueryVariables } from "../../api/types/gql";
import type { Post } from "./types/post";
import type { CommentsPageState } from "./types/state";
import { clientConfig } from "../../features/settings";
import { MAX_COMMENTS_DEPTH } from "../../constants";
import { moreCommentsResponse, postCommentsResponse } from "./postCommentsPage";
import clientVars from "../../state/clientVars";
import { gatedSubreddits } from "./subredditPostsPage";

const logger = getLogger('postCommentsGql');
const fetchedPostIds = new Set<string>();
const ageRestrictedPosts = new Set<string>();


if (clientConfig.ui.commentMaxDepth > MAX_COMMENTS_DEPTH) 
	clientConfig.ui.commentMaxDepth = MAX_COMMENTS_DEPTH;
else if (clientConfig.ui.commentMaxDepth < 0)
	clientConfig.ui.commentMaxDepth = 10;


async function fetchPost(id: string): Promise<PostsByIdsQuery_postsInfoByIds> {
	const data = await gqlFetch<PostsByIdsQuery, PostsByIdsQueryVariables>(
		'PostsByIds', '0e471495bcba33554b6c540b3cf1cae23dd5432a8b741dddc7fd6717dc2520a7',
		{
			ids: [id],
			includeSubredditInPosts: false,
			includeExtendedVideoAsset: true,
			includeDevvitData: true,
			includeCommunityStatus: false,
			includeVideoPlaybackInComments: true,
			includeUnavailablePostReason: true,
			includeIsAuthorBlocked: true,
			includePostContentPostHint: false,
			includePostContentThumbnailEnabled: false,
			includeDeletedPosts: true,
			includeStillMediaAltText: true,
			includePostStats: true
		}
	);
	const post = data.postsInfoByIds[0] as PostsByIdsQuery_postsInfoByIds | null;
	if (!post) {
		if (clientVars.isAgeGated)
			throw new RedditAPIError(451, 'Post likely age restricted or not found');
		throw new RedditAPIError(404, 'Not Found');
	}
	if (post.__typename === "UnavailablePost") {
		logger.err(`${post.unavailableReason}: ${post.unavailableMessage?.message}`);
		throw new RedditAPIError(451, post.unavailableTitle as string, post.unavailableReason);
	};
	fetchedPostIds.add(id);
	return post;
}


let previousFocusedComment = '';

export async function postCommentsResponseGql(postId: string, focusedCommentId: string | undefined, params: Record<string, string>) {
	const postFromState = getState().posts.models[postId];
	const isProfile = postFromState
		? postFromState.belongsTo.type === "profile"
		: location.pathname.startsWith('/user/') || null;
	const subredditName = isProfile ? `u_${params.subredditName}` : params.subredditName;
	const isPostAgeGated = clientVars.isAgeGated && subredditName && gatedSubreddits.has(subredditName.toLowerCase());

	if (ageRestrictedPosts.has(postId) || isPostAgeGated) {
		if (isPostAgeGated) ageRestrictedPosts.add(postId);
		return await postCommentsResponse(postId, focusedCommentId, params);
	}

	try {
		// Crosspost creation page
		if (params.truncate === '0') {
			params.id = postId;
			const listing = await getREST(`/api/info.json?raw_json=1&${new URLSearchParams(params)}`, { cookieAuth: true });
			return {
				jsonResponse: JSON.stringify({
					commentLists: {},
					continueThreads: {},
					moreComments: {},
					postMeta: null,
					...(await postAndCommentsListing(listing.data.children, null))
				} as CommentsPageState),
				status: 200,
			}
		}


		let useCommentsChildrenQuery = false;
		const isPreload = params.truncate === '25' || !subredditName;
		
		const gqlVars = {
			sortType: (params.sort?.toUpperCase() as CommentSort) ?? undefined,
			maxDepth: Math.min(clientConfig.ui.commentMaxDepth, 10),
			count: userPrefs?.num_comments ?? 100,
			includeIsGildable: true,
			includeVideoPlaybackInComments: true,
			includePremiumAvatarTreatment: true,
			focusedCommentContext: focusedCommentId ? { commentId: focusedCommentId } : undefined,
			numParents: 4,
			...(isPreload && {
				count: 25,
				includeAwards: false
			}),
		}
		
		if (postFromState?.discussionType === "CHAT") gqlVars.sortType = "LIVE";
		if (focusedCommentId) {
			const state = getState().features.comments.models;
			const cm = state[focusedCommentId];
			if (cm) {
				if (state[cm.parentId] && previousFocusedComment !== focusedCommentId) gqlVars.numParents = 0;
				useCommentsChildrenQuery = !(
					cm.parentId == null || cm.parentId.startsWith('t3') || (
						clientConfig.ui.commentMaxDepth > 4
						&& cm.depth < (clientConfig.ui.commentMaxDepth-4)
					)
				);
			} else {
				useCommentsChildrenQuery = true;
			}

			previousFocusedComment = focusedCommentId;

			if (params.context) {
				gqlVars.numParents = Math.min(10, Number(params.context));
				const newDepth = gqlVars.maxDepth + gqlVars.numParents;
				if (newDepth < 11)
					gqlVars.maxDepth = newDepth;
			}
		}


		const subredditPageExtra = subredditName && params.include?.includes("structuredStyles")
			? fetchSubredditPageExtra(subredditName, !(isPreload || isProfile), !isPreload)
			: null;
		const post = fetchedPostIds.has(postId) ? null : fetchPost(postId);
		let commentForest: CommentForestTreesFragmentFragment;
		if (useCommentsChildrenQuery) {
			const data = await gqlFetch<GetCommentByIdWithChildrenQuery, GetCommentByIdWithChildrenQueryVariables>(
				'GetCommentByIdWithChildren', '21877473f62d8a98010a2549c810803aef4d6a0f5598715bd78a90218b99df21',
				{ id: focusedCommentId as string, ...gqlVars }
			);
			commentForest = data.commentById?.children as CommentForestTreesFragmentFragment;
		} else {
			const data = await gqlFetch<PostCommentsQuery, PostCommentsQueryVariables>(
				'PostComments', '059182c64536c086b09c79e6aa4da72622a208a8c416a9aa9b61dcf8aada8d0c',
				{ id: postId, ...gqlVars }
			);
			commentForest = data.postInfoById?.commentForest as CommentForestTreesFragmentFragment;
		}

		return {
			jsonResponse: JSON.stringify(
				makePostCommentsStateGql({
					post: await post,
					postId,
					appliedSort: gqlVars.sortType,
					commentForest,
					...(subredditPageExtra
						? await subredditPageExtra
						: { structuredStyles: null, subredditInfo: null }
					),
				})
			),
			status: 200
		}

	} catch(e) {
		if (e instanceof RedditAPIError) {
			if (e.status === 451 && e.reason !== "LEGAL_REQUEST") {
				logger.wrn(`Switching to legacy API due to potential age restrictions`);
				ageRestrictedPosts.add(postId);
				return await postCommentsResponse(postId, focusedCommentId, params);
			}
			return {
				jsonResponse: e.rawPayload,
				status: e.status
			}
		} else if (e && (e as any).status && (e as any).jsonResponse) {
			return e as { jsonResponse: string, status: number };
		} else {
			fetchedPostIds.delete(postId);
			logger.crt(`Error fetching ${params.truncate === '0' ? "crossposted post info" : "GraphQL post comments"}: ${errToStr(e)}`);
			throw e;
		}
	}
}

export const moreCommentsResponseGql = async (postId: string, payload: string) => {
	if (ageRestrictedPosts.has(postId))
		return await moreCommentsResponse(postId, payload);

	try {
		const [depth, cursor, sortType] = JSON.parse(payload) as [number, string, string];
		const data = await gqlFetch<PostCommentsQuery, PostCommentsQueryVariables>(
			'PostComments', '059182c64536c086b09c79e6aa4da72622a208a8c416a9aa9b61dcf8aada8d0c',
			{
				id: postId,
				after: cursor,
				sortType: sortType as CommentSort || undefined,
				// Maximum allowed is 10 with after cursor
				maxDepth: Math.min(clientConfig.ui.commentMaxDepth - depth, 10),
				count: userPrefs?.num_comments ?? 100,
				includeIsGildable: true,
				includeVideoPlaybackInComments: true,
				includePremiumAvatarTreatment: true,
			}
		);
		const commentTrees = ((data.postInfoById as any).commentForest as CommentForestTreesFragmentFragment).trees;

		return {
			jsonResponse: JSON.stringify(
				addGqlCommentForestToState(getState().posts.models[postId] as Post, commentTrees, {
					authorFlair: {},
					commentLists: {},
					comments: {},
					moreComments: {},
					continueThreads: {},
				}, depth)
			),
			status: 200
		};
	} catch(e) {
		if (e instanceof RedditAPIError) {
			return {
				jsonResponse: e.rawPayload,
				status: e.status
			}
		} else throw e;
	}
}