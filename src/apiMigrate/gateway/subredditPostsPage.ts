import { getUserSubredditPref } from "../../api/localhost";
import { getREST } from "../../api/rest";
import { RedditAPIError } from "../../api/restErr";
import { getLogger } from "../../logging";
import { errToStr } from "../../utils/misc";
import { postAndCommentsListing } from "./mappers/listing";
import { subredditNameToId } from "./mappers/subreddit";
import { expectStatusCodes } from "./fetchSubredditDetails";
import { fetchSubredditPageExtra } from "./fetchSubredditDetails";

const logger = getLogger("subredditPostsPage");
const adhocMultiNames = new Set(["all", "popular", "mod", "friends"])

export async function subredditPostsPage(subredditOrSubreddits: string, params: Record<string, string>) {
	const isCombinedSr = subredditOrSubreddits.includes("+");
	const isAdhocMulti = isCombinedSr || adhocMultiNames.has(subredditOrSubreddits);
	const shouldFetchSubreddit = !params.after && !isAdhocMulti;
	const includeStructuredStyles = params.include?.includes("structuredStyles") ?? false;

	const prefs = isAdhocMulti ? null : await getUserSubredditPref(subredditOrSubreddits);
	const [sortPref, t] = prefs?.sort ? prefs.sort.split("_", 2) : [];
	const sort = params.sort ?? sortPref ?? '';
	if (prefs) {
		prefs.layout ??= params.layout;
	}

	if (t) params.t ??= t;
	if (isAdhocMulti) {
		if (isCombinedSr) {
			// If all subreddits haven't been loaded already, fetch sr_detail
			if (!subredditOrSubreddits.split("+").some(sr => !subredditNameToId[sr.toLowerCase()])) {
				params.sr_detail = '1';
			}
		} else if (subredditOrSubreddits !== "mod") {
			params.sr_detail = '1';
		}
	};

	params.raw_json = '1';
	params.limit = params.after // speed up initial load
		? params.layout === "card" ? '25' : '50'
		: params.layout === "card" ? '7' : '14';

	delete params.dist;
	delete params.sort;
	delete params.layout;
	delete params.include;

	try {
		const [listing, subredditPageExtra] = await Promise.all([
			getREST(`/r/${subredditOrSubreddits}/${sort}.json?${new URLSearchParams(params)}`,
				{ expectStatusCodes, cookieAuth: true }
			).catch(e => {
				if (!shouldFetchSubreddit) throw e;
			}),
			shouldFetchSubreddit
				? fetchSubredditPageExtra(subredditOrSubreddits, includeStructuredStyles)
				: undefined,
		]);

		if (subredditPageExtra) {
			subredditPageExtra.preferences = prefs;
		}

		return {
			jsonResponse: JSON.stringify(await postAndCommentsListing(
				listing.data.children,
				listing.data.after,
				(subredditOrSubreddits === "all" || subredditOrSubreddits === "popular") ? subredditOrSubreddits : 'sub',
				subredditPageExtra,
				listing.data.geo_filter,
			)),
			status: 200
		}

	} catch(e) {
		if (e instanceof RedditAPIError) {
			return {
				jsonResponse: e.rawPayload,
				status: e.status
			}
		} else if (e && (e as any).status && (e as any).jsonResponse) {
			return e as { jsonResponse: string, status: number };
		} else {
			logger.crt(`Error fetching subreddit page: ${errToStr(e)}`, e);
			throw e;
		}
	}
}