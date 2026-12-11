import { getUserSubredditPref } from "../../api/localhost";
import { getREST } from "../../api/rest";
import { RedditAPIError } from "../../api/restErr";
import { getLogger, showToast, ToastType } from "../../logging";
import { errToStr } from "../../utils/misc";
import { postAndCommentsListing } from "./mappers/listing";
import { subredditNameToId } from "./mappers/subreddit";
import { expectStatusCodes } from "./fetchSubredditDetails";
import { fetchSubredditPageExtra } from "./fetchSubredditDetails";
import { fetchArcticShiftListing } from "./listingPage";
import clientVars from "../../state/clientVars";
import { gqlFetch } from "../../api/gql";
import type { GetUnavailableSubredditReasonQuery, GetUnavailableSubredditReasonQueryVariables } from "../../api/types/gql";

const logger = getLogger("subredditPostsPage");
const adhocMultiNames = new Set(["all", "popular", "mod", "friends"]);
export const gatedSubreddits = new Set<string>();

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
		const isSubredditAgeGated = clientVars.isAgeGated && gatedSubreddits.has(subredditOrSubreddits.toLowerCase());
		const srUnvailableData = shouldFetchSubreddit && clientVars.isAgeGated
			? await gqlFetch<GetUnavailableSubredditReasonQuery, GetUnavailableSubredditReasonQueryVariables>(
				'GetUnavailableSubredditReason', 'bc0e5610e309f694443e5822a22e7c0e52180351b488d02bed0a44cf5c6a888f',
				{ subredditName: subredditOrSubreddits }
			) : null;

		let listing: any = sort !== '' && isSubredditAgeGated
			? null
			: getREST(`/r/${subredditOrSubreddits}/${sort}.json?${new URLSearchParams(params)}`, {
				expectStatusCodes,
				cookieAuth: sort !== '',
				anonymous: isSubredditAgeGated
			}).catch(e => { if (!shouldFetchSubreddit) throw e; });

		let subredditPageExtra = shouldFetchSubreddit
			? await fetchSubredditPageExtra(subredditOrSubreddits, includeStructuredStyles)
			: { subredditInfo: null, structuredStyles: null, preferences: prefs };

		if (subredditPageExtra.subredditInfo) {
			subredditPageExtra.preferences = prefs;
			const sr = srUnvailableData?.subredditInfoByName;

			if (clientVars.isAgeGated && sr?.__typename === "UnavailableSubreddit" && sr.forbiddenReason.endsWith('AGE')) {
				gatedSubreddits.add(subredditPageExtra.subredditInfo.display_name.toLowerCase());
				listing = sort === ''
					? getREST(`/r/${subredditOrSubreddits}/.json?${new URLSearchParams(params)}`, {
						expectStatusCodes,
						anonymous: true,
					}).catch(e => { if (!shouldFetchSubreddit) throw e; })
					: null;
			}
		}

		if (!listing) {
			listing = await fetchArcticShiftListing(subredditOrSubreddits, true, params.after, sort === 'top', true)
				.then(data => {
					if (data.error) {
						throw new RedditAPIError(data.error, data.message);
					}
					return { data };
				});
			(subredditPageExtra.preferences ??= {}).sort = sort === 'top' ? 'top_all' : 'new';
			if (sort !== '' && sort !== 'new' && sort !== 'top')
				showToast({
					id: 'ASUnsupportedSort',
					kind: ToastType.SuccessAward,
					text: `Unspported sort '${sort}' Arctic-shift only supports sorting by date.`
				})
		} else {
			listing = await listing;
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