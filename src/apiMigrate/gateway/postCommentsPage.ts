import { gqlFetch } from "../../api/gql";
import { getUserSubredditPref } from "../../api/localhost";
import { getREST, postREST } from "../../api/rest";
import { RedditAPIError } from "../../api/restErr";
import type { GetDevvitPostDataQuery } from "../../api/types/gql";
import { getLogger } from "../../logging";
import { getState } from '../../state/utils';
import { clientConfig } from "../../features/settings";
import { errToStr } from "../../utils/misc";
import { moreComments, postAndCommentsListing, postComments } from "./mappers/listing";
import { type CommentsPageState } from "./types/state";
import { fetchSubredditPageExtra } from "./fetchSubredditDetails";


const logger = getLogger('postComments');
const devvitDataCacheOptions = { cache: true, maxCacheAge: 300e3 };
const needContextComments = new Set<string>();

export async function postCommentsResponse(postID: string, commentID: string | undefined, params: Record<string, string>) {
	const postFromState = getState().posts.models[postID];
	const isProfile = postFromState
		? postFromState.belongsTo.type === "profile"
		: location.pathname.startsWith('/user/') || null;

	const subredditPrefix = (isProfile === null || !params.subredditName) ? '' : (
		isProfile ? `/user/${params.subredditName}` : `/r/${params.subredditName}`
	);
	const subredditName = isProfile ? `u_${params.subredditName}` : params.subredditName;


	try {
		// Crosspost creation page
		if (params.truncate === '0') {
			params.id = postID;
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

		let postWithDevvit: Promise<GetDevvitPostDataQuery> | undefined = undefined;

		if (clientConfig.api.fetchDevvitPostInfo && (
			!postFromState || postFromState.crosspostParentId || postFromState.thumbnail.url === "self" || postFromState.thumbnail.url === "default"
		)) {
			if (postFromState) {
				postWithDevvit = gqlFetch("GetDevvitPostData", "c1b617abd8eec6232ae0c97893316d44a2f09cb7cef56c646680b2d9de0d8802", {
					postId: postID,
					getCrossPost: Boolean(postFromState.crosspostParentId),
				}, devvitDataCacheOptions);
			} else {
				postWithDevvit = (async () => {
					const [post, postWithCrosspost] = await Promise.all([
						gqlFetch<GetDevvitPostDataQuery>("GetDevvitPostData", "c1b617abd8eec6232ae0c97893316d44a2f09cb7cef56c646680b2d9de0d8802", {
							postId: postID,
							getCrossPost: false,
						}, devvitDataCacheOptions),
						gqlFetch<GetDevvitPostDataQuery>("GetDevvitPostData", "c1b617abd8eec6232ae0c97893316d44a2f09cb7cef56c646680b2d9de0d8802", {
							postId: postID,
							getCrossPost: true,
						}, devvitDataCacheOptions)
					]);
					// @ts-ignore
					if (post.postInfoById?.devvit?.__typename === "DevvitPost") {
						return post;
					} else {
						return postWithCrosspost;
					}
				})();
			}
		}

		const isPreload = params.truncate === '25' || !subredditName;
		if (isPreload) {
			if (postFromState) {
				params.truncate = '10';
			} else {
				// Speed up loading of redd.it shortlinks
				params.limit = '1',
				params.truncate = '0';
				params.depth = '0';
			}
		}

		const subredditPageExtra = subredditName && params.include?.includes("structuredStyles")
			? fetchSubredditPageExtra(subredditName, !(isPreload || isProfile), !isPreload)
			: null;

		delete params.include;
		delete params.subredditName;
		delete params.hasSortParam;
		delete params.instanceId;
		delete params.onOtherDiscussions;
		delete params.comment_awardings_by_current_user;

		if (postFromState?.discussionType === "CHAT") params.sort = "live";

		if (
			commentID &&
			!params.context &&
			(!getState().features.comments.models[commentID] || needContextComments.has(commentID))
		) {
			params.context = '4';
			params.depth = '10';
			if (needContextComments.has(commentID)) {
				needContextComments.delete(commentID);
			} else {
				needContextComments.add(commentID);
			}
		}

		const listing = await getREST(
			`${subredditPrefix}/comments/${postID.slice(3)}/_/${(commentID?.slice(3)) ?? ''}.json?${
				new URLSearchParams({
					...params,
					always_include_media: "1",
					feature: "link_preview",
					threaded: "false",
					raw_json: "1",
					raw_media_syntax: "1",
				})
		}`, { cookieAuth: true });


		return {
			jsonResponse: JSON.stringify(
				await postComments(
					listing[0].data.children[0].data,
					listing[1].data.children,
					{
						postWithDevvit:	(await postWithDevvit)?.postInfoById,
						...(subredditPageExtra
							? await subredditPageExtra
							: { structuredStyles: null, subredditInfo: null }
						),
					},
					!isPreload,
				)
			),
			status: 200
		};
	} catch(e) {
		if (e instanceof RedditAPIError) {
			return {
				jsonResponse: e.rawPayload,
				status: e.status
			}
		} else if (e && (e as any).status && (e as any).jsonResponse) {
			return e as { jsonResponse: string, status: number };
		} else {
			logger.crt(`Error fetching ${params.truncate === '0' ? "crossposted post" : "post comments"}: ${errToStr(e)}`);
			throw e;
		}
	}
}

export const moreCommentsResponse = async (postID: string, childrenIDs: string) => {
	try {
		const data = await postREST(
			"/api/morechildren.json?raw_json=1&raw_media_syntax=1&profile_img=1&emotes_as_images=true&rtj=only&threaded=false&redditWebClient=web2x&app=web2x-client-production", 
			new URLSearchParams({
				link_id: postID,
				children: childrenIDs,
				api_type: "json",
			}),
			{ cookieAuth: true }
		);
		return {
			jsonResponse: JSON.stringify(await moreComments(data.json.data.things, postID)),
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