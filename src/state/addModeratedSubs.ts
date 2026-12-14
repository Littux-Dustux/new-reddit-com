import { subredditNameToId } from "../apiMigrate/gateway/mappers/subreddit";
import { processModPermissionsGql } from "../apiMigrate/gateway/mappers/gql/subreddit";
import { clientLoaded, getState } from "../main";
import { gqlFetch } from "../api/gql";
import type { GetModeratedSubredditsQuery, GetModeratedSubredditsQueryVariables } from "../api/types/gql";


export async function loadModeratedSubreddits() {
	const state = getState();
	if (!state.user.account?.isMod) return;

	const { redditorInfoById } = await gqlFetch<GetModeratedSubredditsQuery, GetModeratedSubredditsQueryVariables>(
		'GetModeratedSubreddits', '9a109afda292508fcd48c5d2cc3c816c300fcd904b955a306bea65c349570f1a',
		{ moderatorId: state.user.account.id, first: 5000 }
	)

	if (redditorInfoById?.__typename !== 'Redditor') return;

	for (const { node } of redditorInfoById.moderatedSubreddits.edges) {
		const id = node.id;
		subredditNameToId[node.name.toLowerCase()] = id;

		if (node.modPermissions) {
			state.subreddits.moderated.order.push(id);
			(state.moderatingSubreddits as any)[id] = processModPermissionsGql(node);
		}
	}
}