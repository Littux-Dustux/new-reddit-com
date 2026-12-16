import { gqlFetch } from "../../../api/gql";
import { HOME_CURSOR_TTL, HOME_LAST_CURSOR_KEY } from "../../../constants";
import { clientConfig, HomeFeedSource } from "../../../features/settings";
import { getState } from '../../../state/utils';
import { makePostsListingStateGql } from "../../gateway/mappers/gql/listing";
import { makePostFeedKey } from "./makeListingKey";
import type { GetModSubredditFeedPostElementsQuery, GetModSubredditFeedPostElementsQueryVariables } from "../../../api/types/gql";
import { getREST } from "../../../api/rest";
import { postAndCommentsListing } from "../../gateway/mappers/listing";
import clientVars from "../../../state/clientVars";


type StoredCursor = { cursor: string, expires: number };

function getStoredLastCursor(api: 'gql' | 'r2'): string | null {
	const storedCursor = localStorage.getItem(`${clientVars.loggedInUserId}-${HOME_LAST_CURSOR_KEY}-${api}`);
	if (!storedCursor) {
		return null;
	}
	const data: StoredCursor = JSON.parse(storedCursor);
	return data.expires > Date.now() ? data.cursor : null;
}

function setLastCursor(cursor: string | null, api: 'gql' | 'r2') {
	const key = `${clientVars.loggedInUserId}-${HOME_LAST_CURSOR_KEY}-${api}`

	if (cursor) {
		const data: StoredCursor = { cursor, expires: Date.now() + HOME_CURSOR_TTL };
		localStorage.setItem(key, JSON.stringify(data));
	} else {
		localStorage.removeItem(key);
	}
}


async function loadHomeElements(variables: Record<string, any>) {
	const lastCursor = variables.sort === 'BEST' ? getStoredLastCursor('gql') : null;

	const { postFeed } = clientConfig.api.homeFeed === HomeFeedSource.HomeElements
		? await gqlFetch('HomeElements', '60f2737fad67382ef010e4e65f9c921f85f767ff8a3426a17157a70ed6a1ee41', {
			...variables,
			advancedConfiguration: {
				eligibleExperienceOverrides: [],
				propertyProviderOverrides: []
			},
			experienceInputs: ["REONBOARDING_IN_FEED", "VIRAL_COMMUNITY_XPROMO", "ANNOUNCEMENT_IN_FEED"]
		})
		: await gqlFetch<GetModSubredditFeedPostElementsQuery, GetModSubredditFeedPostElementsQueryVariables>(
			"GetModSubredditFeedPostElements", "94d567ae71014c1ec21204651e75ec11cc2d3e25a5c080e56c8593c3990b99b5",
			{
				after: lastCursor,
				...variables,
				subredditNames: clientVars.subscribedSubredditNames,
				includeSubredditInPosts: true,
				pageSize: (lastCursor || variables.after) ? 25 : 7,
			}
		);

	if (lastCursor && !postFeed.posts?.pageInfo.hasNextPage) {
		setLastCursor(null, 'gql');
		return loadHomeElements(variables);
	}
	const postFeedState = makePostsListingStateGql(postFeed, undefined, 'home');
	if (variables.sort === "BEST") setLastCursor(postFeed.posts?.pageInfo.endCursor, 'gql');

	window.store.dispatch({
		type: variables.after ? 'FRONTPAGE__MORE_POSTS_LOADED' : 'PAGE__FRONTPAGE_LOADED',
		payload: {
			key: makePostFeedKey('(frontpage)', variables),
			fetchedToken: variables.after ? atob(variables.after) : undefined,
			meta: getState().meta,
			...postFeedState,
		}
	});

	return '';
}


async function loadR2HomeFeed(variables: Record<string, any>) {
	const lastCursor = variables.sort === "BEST" ? getStoredLastCursor('r2') : null;
	const after = variables.after ? atob(variables.after) : lastCursor;
	const params =  new URLSearchParams([
		['raw_json', '1'],
		['rtj', 'only'],
		['limit', after ? '25' : (variables.adContext?.layout === 'CARD' ? '7' : '15')]
	]);

	if (after) params.set('after', after);
	if (variables.range) params.set('t', variables.range.toLowerCase());

	const { data } = await getREST(`/${variables.sort?.toLowerCase() ?? ''}.json?${params}`, { cookieAuth: true });
	if (lastCursor && data.children.length === 0) {
		setLastCursor(null, 'r2');
		return loadR2HomeFeed(variables);
	}

	const postFeedState = await postAndCommentsListing(data.children, data.after, 'home');
	if (variables.sort === 'BEST') setLastCursor(postFeedState.token, 'r2');

	window.store.dispatch({
		type: variables.after ? 'FRONTPAGE__MORE_POSTS_LOADED' : 'PAGE__FRONTPAGE_LOADED',
		payload: {
			key: makePostFeedKey('(frontpage)', variables),
			fetchedToken: after,
			meta: getState().meta,
			...postFeedState,
		}
	});

	return '';
}

export const loadHomeFeed = clientConfig.api.homeFeed === HomeFeedSource.R2Home
	? loadR2HomeFeed
	: loadHomeElements;