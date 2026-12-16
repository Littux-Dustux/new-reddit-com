import type { InterceptorHandler } from "../interceptXhr";
import { getLogger } from "../../logging/logger";
import { moreCommentsResponse, postCommentsResponse } from "./postCommentsPage";
import { arcticShiftListing, blockedByUserNames, genericListingR2 } from "./listingPage";
import { conversationsListing } from "./mappers/listing";
import { getState } from '../../state/utils';
import { duplicates, submitPage } from "./submitPage";
import { shouldUseArcticShiftHistory } from "./utils";
import { processUserAbout } from "./mappers/user";
import { getREST } from "../../api/rest";
import { APIError, convertFullnameToNum, upsertUserSubredditPref } from "../../api/localhost";
import type { Subreddit } from "./types/subreddit";
import { subredditPostsPageGql } from "./subredditPostsPageGql";
import { subredditPostsPage } from "./subredditPostsPage";
import { clientConfig, CurationPostsMode } from "../../features/settings";
import { moreCommentsResponseGql, postCommentsResponseGql } from "./postCommentsPageGql";


const logger = getLogger("gatewayAPI");
const emptyResponse = { jsonResponse: "{}", status: 501 };

const subredditPostsPageHandler = clientConfig.api.useGraphQL.subredditPage
	? subredditPostsPageGql : subredditPostsPage;
const postCommentsHandler = clientConfig.api.useGraphQL.postComments
	? postCommentsResponseGql : postCommentsResponse;
const moreCommentsHandler = clientConfig.api.useGraphQL.postComments
	? moreCommentsResponseGql : moreCommentsResponse


export const gatewayMigratorInterceptor: InterceptorHandler = async ({ url: target, method: string }, data) => {
	const url = new URL(target);
	const params = Object.fromEntries(url.searchParams.entries());
	const [operation, onTarget, ...path] = url.pathname.split("/").slice(3) as [string, string, string, string];

	logger.dbg("Intercepted request to gateway API: " + operation + " " + url);
	if (data) console.debug("Payload:", data);

	switch (operation) {
		case "subreddit":
		case "subreddits":
			return subredditPostsPageHandler(onTarget as string, params);
		case "postcomments":
			return postCommentsHandler(onTarget as string, path[0], params);
		case "morecomments":
			// https://gateway.reddit.com/desktopapi/v1/morecomments/t3_1u4d7zb?emotes_as_images=true&rtj=only&redditWebClient=web2x&app=web2x-client-production&profile_img=true&allow_over18=1&include=identity
			// {"token":"orcih9a,orcjb7w,orcod95,orcykh8"}
			return moreCommentsHandler(onTarget as string, JSON.parse(data).token);
		case "mod":
			return params.filtered === "true"
				? genericListingR2(`/me/f/mod/${params.sort}.json`, params)
				: genericListingR2(`/r/mod/${params.sort}.json`, params)
		case "user":
			const [endpoint, postId] = path;
			switch (endpoint) {
				case "conversations":
					const lowerCased = onTarget.toLowerCase();
					/* if (await shouldUseArcticShiftHistory(lowerCased)) {
						showToast({
							kind: ToastType.Error,
							text: `u/${onTarget} likes to keep their posts and comments hidden. Visit the Posts or Comments tab if you don't care about their preferences.`
						}, 15e3);

						return {
							jsonResponse: "{}",
							status: 403,
						};
					} */
					return genericListingR2(`/user/${onTarget}/conversations.json`,
						params, conversationsListing, blockedByUserNames.has(lowerCased),
					)
				case "morecomments":
					return genericListingR2(
						`/user/${onTarget}/more_comments/${postId}.json`,
						{ ...params, limit: '100' },
						conversationsListing,
						blockedByUserNames.has(onTarget.toLowerCase()),
					)
				case "comments":
					return clientConfig.api.curationArcticComments && await shouldUseArcticShiftHistory(onTarget.toLowerCase())
						? params.sort === "top"
							? arcticShiftListing(onTarget, false, params.after, true)
							: arcticShiftListing(onTarget, false, params.after)
						: genericListingR2(
							`/user/${onTarget}/comments.json`,
							{ ...params, limit: '100' },
						)
				case "posts":
					return clientConfig.api.curationPosts !== CurationPostsMode.Unchanged && await shouldUseArcticShiftHistory(onTarget.toLowerCase())
						? (clientConfig.api.curationPosts === CurationPostsMode.ArcticShift
							? arcticShiftListing(onTarget, true, params.after)
							: genericListingR2('/search.json', {
								q: `author:(${onTarget})`,
								sort: params.sort || "new",
								t: params.t || "all",
								include_over_18: params.allow_over18 ?? '0',
								...params
							}, undefined, false, 'user')
						) : genericListingR2(`/user/${onTarget}/submitted.json`, params, undefined, false, 'user')
				case "about":
					return {
						jsonResponse: JSON.stringify(
							processUserAbout(
								(await getREST(`/user/${onTarget}/about.json?raw_json=1`)).data
							)
						),
						status: 200,
					}
				default:
					logger.wrn(`No handler for gateway user API endpoint ${path[0]}`, true);
					return {
						jsonResponse: "{}",
						status: 501
					};
			}

		// https://gateway.reddit.com/desktopapi/v1/submitpage?redditWebClient=web2x&app=web2x-client-production&allow_over18=1&include=identity%2CstructuredStyles%2CprefsSubreddit&subreddit=6TEEN
		case "submitpage":
			return submitPage(params);

		//https://gateway.reddit.com/desktopapi/v1/duplicates/1vn9637?allow_over18=1&include=&crossposts_only=true&sort=new&sr=6TEEN
		case "duplicates":
			return duplicates(onTarget as string, params);

		case "sidebar_insertion":
		case "comments_page_insertion":
		case "me":
			return emptyResponse;

		case "set_preferences":
			const json = JSON.parse(data);
			if (json.type !== "subreddit") return emptyResponse;
			try {
				const sr = getState().subreddits.models[json.subreddit_id] as Subreddit;
				return {
					jsonResponse: JSON.stringify((
						await upsertUserSubredditPref({
							subreddit: {
								id: convertFullnameToNum(sr.id),
								name: sr.name,
								icon: sr.communityIcon ?? sr.icon?.url
							},
							preferences: json.preferences
						})
					).prefs),
					status: 200,
				}
			} catch(e) {
				logger.err(`Error saving subreddit prefs: ${e}`);
				if (e instanceof APIError) {
					return {
						jsonResponse: JSON.stringify({
							error: e.status,
							message: e.message,
						}),
						status: e.status,
					}
				} else throw e;
			}
		default:
			logger.wrn("No handler for gateway API endpoint: " + url, true);
			return emptyResponse;
	}
}