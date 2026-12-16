import { gqlFetch } from "../../api/gql";
import { getUserSubredditPref } from "../../api/localhost";
import { getREST } from "../../api/rest";
import { RedditAPIError } from "../../api/restErr";
import { getLogger } from "../../logging";
import { getState } from '../../state/utils';
import { errToStr } from "../../utils/misc";
import { convertUnavailableGqlSubredditToGatewayError } from "./mappers/gql/subreddit";
import { subredditNameToId } from "./mappers/subreddit";
import clientVars from "../../state/clientVars";

const logger = getLogger('fetchSubredditDetails');
export const expectStatusCodes = new Set([403, 404]);

export async function fetchSubredditPageExtra(
	subredditName: string | null | undefined,
	includeStructuredStyles: boolean = true,
	isNotPreload: boolean = true
): Promise<{ structuredStyles: any; subredditInfo: any; postFlairsV2?: any; userFlairsV2?: any; preferences?: any; }> {

	if (!subredditName) return {
		structuredStyles: null,
		subredditInfo: null,
		postFlairsV2: null,
		userFlairsV2: null,
	};

	if (!includeStructuredStyles) {
		const id = subredditNameToId[subredditName.toLowerCase()];
		if (id) {
			return {
				structuredStyles: null,
				subredditInfo: { __typename: "__USE_CACHE__", name: id },
				userFlairsV2: null,
				postFlairsV2: null,
			};
		}
	}

	const includeFlairs = isNotPreload && clientVars.isLoggedIn;

	let includeUserFlairs = includeFlairs, includePostFlairs = includeFlairs;
	if (includeFlairs) {
		const id = subredditNameToId[subredditName.toLowerCase()];
		if (id) {
			includeUserFlairs = (getState().features.userFlair as any)[id]?.permissions?.canAssignOwn;
			includePostFlairs = (getState().postFlair as any)[id]?.displaySettings?.isEnabled;
		}
	}

	const [structuredStyles, postFlairsV2, userFlairsV2, gqlOrR2SubredditInfo, prefs] = await Promise.all([
		includeStructuredStyles && getREST(`/api/v1/structured_styles/${subredditName}.json?raw_json=1`)
			.catch(e => logger.err(`Error fetching structuredStyles for r/${subredditName}: ${errToStr(e)}`, true, e)),

		includePostFlairs && getREST(`/r/${subredditName}/api/link_flair_v2.json?raw_json=1`,
			{ expectStatusCodes }
		).catch(e => logger.err(`Error fetching post flairs for r/${subredditName}: ${errToStr(e)}`, true, e)),

		includeUserFlairs && getREST(`/r/${subredditName}/api/user_flair_v2.json?raw_json=1`,
			{ expectStatusCodes }
		).catch(e => logger.err(`Error fetching user flairs for r/${subredditName}: ${errToStr(e)}`, true, e)),

		isNotPreload && getREST(`/r/${subredditName}/about.json?raw_json=1`).catch(e => {
			if (e instanceof RedditAPIError) {
				if (subredditName.startsWith("u_") || (e.status === 404 && e.reason !== 'banned'))
					return e;
				return gqlFetch("SubredditInfoByName", "6b9c1679e69097e1c6df364adc11183afe6e2b6545dd1c0c1cc8f7490448c3e5", {
					subredditName,
					loggedOutIsOptedIn: true,
					filterGated: true,
					includeRecapFields: false,
					includeWelcomePage: false,
					includeDevvitData: false,
				}).catch(e => logger.err(
					`Error fetching gql subreddit info for r/${subredditName}: ${errToStr(e)}`, true, e
				));
			};
			logger.err(`Error fetching r2 subreddit info for r/${subredditName}: ${errToStr(e)}`, true, e);
		}),

		isNotPreload && getUserSubredditPref(subredditName),
	]);


	if (isNotPreload) {
		if (gqlOrR2SubredditInfo instanceof RedditAPIError) {
			throw {
				jsonResponse: JSON.stringify({
					reason: gqlOrR2SubredditInfo.status === 404
						? "NOT_FOUND"
						: gqlOrR2SubredditInfo.reason.toUpperCase(),
					data: {},
				}),
				status: gqlOrR2SubredditInfo.status,
			};
		} else if (gqlOrR2SubredditInfo.kind === "t5") {
			subredditNameToId[gqlOrR2SubredditInfo.data.display_name.toLowerCase()] = gqlOrR2SubredditInfo.data.name;

		} else if (typeof gqlOrR2SubredditInfo?.subredditInfoByName !== 'undefined') {
			const subredditInfoByName = gqlOrR2SubredditInfo.subredditInfoByName;

			if (!subredditInfoByName || subredditInfoByName.__typename !== "Subreddit") {
				const gatewayError = await convertUnavailableGqlSubredditToGatewayError(subredditInfoByName);
				logger.dbg("Unavailable gql subreddit", { subredditInfoByName, gatewayError });
				throw gatewayError;
			}

			subredditNameToId[subredditName.toLowerCase()] = subredditInfoByName.id;

		} else throw gqlOrR2SubredditInfo;
	}

	return {
		structuredStyles,
		postFlairsV2,
		userFlairsV2,
		subredditInfo: gqlOrR2SubredditInfo?.data,
		preferences: prefs,
	};
}
