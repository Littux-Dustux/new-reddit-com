import { gqlFetch } from "../../../api/gql";
import { isLoggedIn } from "../../../state";
import type { SubredditForbiddenReason, UserSubredditsQuery, UserSubredditsQueryVariables } from "../../../api/types/gql";
import type { Subreddit } from "../../gateway/types/subreddit";
import { processSubredditGql } from "../../gateway/mappers/gql/subreddit";
import { SUBSCRIBED_SUB_NAMES_KEY } from "../../../constants";
import clientVars from "../../../state/clientVars";


const getIconForForbiddenReason = (reason: SubredditForbiddenReason) => {
	switch (reason) {
		case "BANNED": return "https://www.redditstatic.com/interstitial-image-banned.png"
		case "GATED": return ""
		case "GOLD_ONLY": return "https://www.redditstatic.com/interstitial-image-gold-only.png"
		case "PRIVATE": return "https://www.redditstatic.com/interstitial-image-private.png"
		case "QUARANTINED": return "https://www.redditstatic.com/interstitial-image-quarantine.png"
		case "UNKNOWN": return "https://www.redditstatic.com/interstitial-image-legal.png"
		default: return "https://cdn.withpersona.com/favicons/apple-touch-icon.png"
	}
}

export async function loadSubscriptions() {
	if (!isLoggedIn.value) return;

	const payload = {
		favoriteProfileIds: [] as string[],
		favoriteSubredditIds: [] as string[],
		profiles: {} as Record<string, Subreddit>,
		subreddits: {} as Record<string, Subreddit>
	};
	const { identity } = await gqlFetch<UserSubredditsQuery, UserSubredditsQueryVariables>(
		'UserSubreddits', 'c19bc882d2062ebb7e45850eca7c02de41e4c8eab63366329f7883bd7130d75a',
		{ fetchFollowed: true, fetchSubscribed: true, fetchModerated: false, limit: 5000 }
	);

	for (const { node } of identity?.subscribedSubredditInfos?.edges ?? []) {
		if (!node) continue;
		if (node.__typename === "Subreddit") {
			payload.subreddits[node.id] = processSubredditGql(node);
			if (node.isFavorite) payload.favoriteSubredditIds.push(node.id);

		} else if (node.__typename === "UnavailableSubreddit") {
			const icon = getIconForForbiddenReason(node.forbiddenReason);
			payload.subreddits[node.id] = {
				id: node.id,
				name: node.name,
				communityIcon: icon,
				displayText: `x/${node.forbiddenReason}/${node.name}`,
				icon: {
					url: icon,
					width: 256,
					height: 256
				},
				isNSFW: false,
				isQuarantined: node.forbiddenReason === "QUARANTINED",
				subscribers: 0,
				title: node.name,
				type: 'public',
				url: `/r/${node.name}/`,
			}
		}
	};

	for (const { node } of identity?.followedRedditorsInfo?.edges ?? []) {
		if (node?.profile) {
			payload.profiles[node.profile.id] = processSubredditGql(node.profile);
			if (node.profile.isFavorite) payload.favoriteProfileIds.push(node.profile.id);
		}
	};

	const subredditNames: string[] = [];
	Object.values(payload.subreddits).forEach(({ name }) => subredditNames.push(name));
	Object.values(payload.profiles).forEach(({ name }) => subredditNames.push(name));
	clientVars.subscribedSubredditNames = subredditNames;
	localStorage.setItem(`${clientVars.loggedInUserId}-${SUBSCRIBED_SUB_NAMES_KEY}`, subredditNames.toString());

	window.store.dispatch({
		type: 'SUBSCRIPTION__FETCH_DATA_SUCCESS',
		payload
	});
}

clientVars