import type { CommentForestTreesFragmentFragment, GetModSubredditFeedPostElementsQuery, PostsByIdsQuery_postsInfoByIds, SubredditFeedElementsQuery, SubredditFeedElementsQuery_postFeed_Subreddit_elements_SearchPostsConnection } from "../../../../api/types/gql";
import { getState } from '../../../../state/utils';
import { flushAndLogFilterHits } from "../../../../features/filterReddit/filterLog";
import type { Post } from "../../types/post";
import type { SubredditListingStateBase, PostListingPageState, CommentListingPageState, CommentsPageState } from "../../types/state";
import { addR2SubredditToState } from "../subreddit";
import { addGqlCommentForestToState } from "./comment";
import { addGqlPostToState } from "./posts";
import { processModPermissionsGql } from "./subreddit";
import type { PostPage } from "../../../../features/filterReddit/types";
import { loadAwardsToPost } from "./award";

export function makePostsListingStateGql(
	data: SubredditFeedElementsQuery['postFeed'] | GetModSubredditFeedPostElementsQuery['postFeed'],
	{ subredditInfo, structuredStyles, preferences, userFlairsV2, postFlairsV2 }: {
		subredditInfo?: any,
		structuredStyles?: any,
		preferences?: any,
		userFlairsV2?: any,
		postFlairsV2?: any
	} = {},
	currPage: PostPage
) {
	const state: SubredditListingStateBase & PostListingPageState & CommentListingPageState = {
		account: null,
		authorFlair: {},
		commentIds: [],
		comments: {},
		dist: 0,
		features: {},
		pinned: [],
		postFlair: {},
		postIds: [],
		postInstances: {},
		posts: {},
		preferences: preferences ?? null,
		profiles: {},
		structuredStyles: structuredStyles,
		subredditAboutInfo: {},
		subredditPermissions: null,
		subreddits: {},
		token: null,
		userFlair: {},
	};

	if (!data) return state;

	const feed: SubredditFeedElementsQuery_postFeed_Subreddit_elements_SearchPostsConnection =
		(data as any).elements ?? (data as any).posts;
	if (!feed) return state;

	state.dist = feed.dist ?? feed.edges.length;
	state.token = feed.pageInfo.endCursor ? atob(feed.pageInfo.endCursor) : null;

	addR2SubredditToState(state, subredditInfo, userFlairsV2, postFlairsV2);

	let subId: string | null = null;

	if (data.__typename === "Subreddit" && data.name) {
		state.subredditPermissions = processModPermissionsGql(data);
		subId = data.id;
	}

	for (let { node } of feed.edges) {
		if (!node) continue;

		let postRecContext = null;

		if ((node as any).__typename === "PostRecommendation") {
			postRecContext = (node as any).recommendationContext;
			node = (node as any).postInfo;
		}
		if (node && (node.__typename === "SubredditPost" || node.__typename === "ProfilePost" || node.__typename === "AdPost")) {
			state.postIds.push(node.id);
			if (node.isStickied) state.pinned.push(node.id);
			addGqlPostToState(node, subId, state, currPage, postRecContext);
		}
	};

	flushAndLogFilterHits();
	return state;
}


export function makePostCommentsStateGql(
	{ post, postId, appliedSort, commentForest, structuredStyles, subredditInfo, preferences, postFlairsV2, userFlairsV2 }: {
		post: PostsByIdsQuery_postsInfoByIds | null,
		postId: string,
		appliedSort: string,
		commentForest: CommentForestTreesFragmentFragment,
		structuredStyles: AnyRecord | null,
		subredditInfo: AnyRecord | null,
		preferences?: any,
		postFlairsV2?: any[] | null,
		userFlairsV2?: any[] | null,
	},
) {
	const state: CommentsPageState = {
		account: null,
		authorFlair: {},
		commentLists: {},
		comments: {},
		features: null,
		moreComments: {},
		postFlair: {},
		postMeta: null,
		posts: {},
		profiles: {},
		subreddits: {},
		preferences,
		continueThreads: {},
		subredditAboutInfo: {},
		structuredStyles,
		userFlair: {},
		subredditPermissions: preferences,
	};

	addR2SubredditToState(state, subredditInfo, userFlairsV2, postFlairsV2);

	if (post) {
		addGqlPostToState(post, subredditInfo?.name, state, null);
	} else {
		const postFromState = getState().posts.models[postId] as Post;
		state.posts[postId] = postFromState;
		loadAwardsToPost(postFromState);
	}

	addGqlCommentForestToState(state.posts[postId] as Post, commentForest.trees, state, 0, appliedSort);

	return state;
}