import { getREST } from "../../api/rest";
import { RedditAPIError } from "../../api/restErr";
import { getLogger } from "../../logging";
import { errToStr } from "../../utils/misc";
import { postAndCommentsListing } from "./mappers/listing";
import { addPostToState } from "./mappers/posts";
import { addR2SubredditToState } from "./mappers/subreddit";
import { type SubredditState } from "./types/state";
import { fetchSubredditPageExtra } from "./fetchSubredditDetails";

const logger = getLogger('gateway:submitPage');

export async function submitPage({ include, subreddit }: any) {
	const state: SubredditState = {
		subredditAboutInfo: {},
		subreddits: {},
		profiles: {},
		subredditPermissions: {},
		postFlair: {},
		userFlair: {},
		structuredStyles: null,
	};

	if (!subreddit) {
		return {
			jsonResponse: JSON.stringify(state),
			status: 200,
		}
	};

	try {
		const subredditExtra = await fetchSubredditPageExtra(
			subreddit, include.includes("structuredStyles"),
		);
		addR2SubredditToState(
			state, subredditExtra.subredditInfo, subredditExtra.userFlairsV2, subredditExtra.postFlairsV2
		);
		state.structuredStyles = subredditExtra.structuredStyles;
		return {
			jsonResponse: JSON.stringify(state),
			status: 200,
		}
	} catch(e: any) {
		if (e && e.status && e.jsonResponse) {
			return e as { jsonResponse: string, status: number };
		} else {
			logger.crt(`Error fetching subreddit for submit page: ${errToStr(e)}`, e);
			throw e;
		}
	}
}

export async function duplicates(postId: string, params: Record<string, string>) {
	params.raw_json = '1';

	try {
		const [{ data: { children: [post] } }, { data: { children, after }}] = await getREST(
			`/duplicates/${postId}.json?${new URLSearchParams(params)}`
		);
		if (post.data.subreddit === params.sr) {
			children.push(post);
		};

		const state = await postAndCommentsListing(children, after, 'sub');
		addPostToState(post.data, state, undefined);

		return {
			jsonResponse: JSON.stringify(state),
			status: 200,
		}
	} catch(e) {
		if (e instanceof RedditAPIError) {
			return {
				jsonResponse: e.rawPayload,
				status: e.status,
			}
		} else throw e;
	}
}