import { gqlFetch } from "../../../api/gql";
import { getREST } from "../../../api/rest";
import { checkGqlPostFiltered } from "../../../features/filterReddit/checkPost";
import type { SubredditFilterVars } from "../../../features/filterReddit/checkSubreddit";
import { flushAndLogFilterHits } from "../../../features/filterReddit/filterLog";
import type { PostPage } from "../../../features/filterReddit/types";
import { getState } from "../../../main";
import { postAndCommentsListing } from "../../gateway/mappers/listing";
import { fixAwardings } from "./award";
import { fixFlair } from "./flair";
import { convertShredditMediaRes } from "./media";

const validPostTypenames = new Set(['SubredditPost', 'ProfilePost', 'AdPost']);

export function fixGqlPost(node: any, currPage: PostPage = null, flattenRecs: boolean = false) {
	if (flattenRecs && node.__typename === "PostRecommendation") node = node.postInfo;
	if (!validPostTypenames.has(node.__typename)) return node;

	if (node.crosspostRoot?.post) {
		node.crosspostRoot.postInfo = fixGqlPost(node.crosspostRoot.post, currPage, false);
		delete node.crosspostRoot.post;
	}
	if (node.awardings) fixAwardings(node.awardings);
	if (node.flair?.template) fixFlair(node.flair);
	if (node.authorFlair?.template) fixFlair(node.authorFlair);
	if (node.media?.streaming) {
		const s = node.media.streaming;
		s.hlsUrl = s.hlsUrl.replace('cf.v', 'v');
		s.dashUrl = s.dashUrl.replace('cf.v', 'v');
	}

	const sub = node.__typename === "Subreddit" ? node.subreddit : node.profile;
	const subVars: SubredditFilterVars = {
		name: sub?.name ?? '',
		description: sub?.publicDescriptionText,
		isNsfw: sub?.isNsfw,
	}
	const isFiltered = checkGqlPostFiltered(node, subVars, currPage);
	if (isFiltered) {
		node.isHidden = true;
	}
	return node;
}


export function fixSvcGqlPost(node: any, currPage: PostPage) {
	if (node.recommendationContext?.isContextHidden)
		node.recommendationContext.isContextHidden = false;

	if (node.postInfo) node = node.postInfo;
	if (!validPostTypenames.has(node.__typename)) return node;
	if (node.crosspostRoot?.postInfo) fixSvcGqlPost(node.crosspostRoot.postInfo, currPage);

	if (node.media) {
		const media = node.media;
		if (media.still) convertShredditMediaRes(media.still);
		if (media.animated) media.animated = {
			mp4_source: media.animated.variant
		}
		if (media.obfuscated) {
			media.obfuscatedStill = media.obfuscated;
			delete media.obfuscated;
			convertShredditMediaRes(media.obfuscatedStill);
		}
		if (media.streaming) {
			media.streaming.hlsUrl = media.streaming.url.replace('cf.v', 'v');
		}
	}
	if (node.gallery?.items) {
		node.gallery.items.forEach((it: any) => convertShredditMediaRes(it.media))
	}

	const sub = node.__typename === "Subreddit" ? node.subreddit : node.profile;
	if (sub) {
		sub.path = `/${sub.prefixedName}`;
	}
	const subVars: SubredditFilterVars = {
		name: sub?.name ?? '',
		description: sub?.publicDescriptionText,
		isNsfw: sub?.isNsfw,
	}
	const isFiltered = checkGqlPostFiltered(node, subVars, currPage);
	if (isFiltered) {
		node.isHidden = true;
	}
	return node;
}


export function fixGqlListing(connection: any, currPage: PostPage, fn = fixGqlPost, ...params: any[]) {
	for (const { node } of connection.edges) {
		if (node) fn(node, currPage, ...params);
	}
	flushAndLogFilterHits();
	return connection;
}


export async function handlePostFeedAndOtherDiscussions({ postId, includeOtherDiscussions }: any) {
	if (includeOtherDiscussions) {
		loadOtherDiscussionsForPost(postId);
		return '{"data":{"postInfoById":null}}';
	}

	return '{"data":{}}';
}

async function loadOtherDiscussionsForPost(postId: string) {
	const response = await getREST(`/duplicates/${postId.slice(3)}.json?raw_json=1&rtj=only&allow_over18=1&sort=top&limit=100`, { cookieAuth: true });
	const data = response[1].data;
	const listingState = await postAndCommentsListing(data.children, data.after);

	window.store.dispatch({
		type: 'OTHER_DISCUSSIONS_POSTS_LOADED',
		payload: {
			key: `${postId}--[onotherdiscussions]`,
			meta: getState().meta,
			postId,
			count: listingState.dist,
			...listingState,
		}
	})
}

(window as any).fixSvcGqlPost = fixSvcGqlPost;