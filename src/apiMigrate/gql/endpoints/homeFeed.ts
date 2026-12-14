import { gqlFetch } from "../../../api/gql";
import { clientConfig, HomeFeedSource } from "../../../features/settings";
import { getState } from "../../../main";
import { makePostsListingStateGql } from "../../gateway/mappers/gql/listing";
import { makePostFeedKey } from "./makeListingKey";


const subscribedSubreddits = localStorage.getItem('subscribedSubredditNames')?.split(',') ?? [];

async function loadHomeElements(variables: Record<string, any>) {
	const { postFeed } = clientConfig.api.homeFeed === HomeFeedSource.HomeElements
		? await gqlFetch('HomeElements', '60f2737fad67382ef010e4e65f9c921f85f767ff8a3426a17157a70ed6a1ee41', {
			...variables,
			advancedConfiguration: {
				eligibleExperienceOverrides: [],
				propertyProviderOverrides: []
			},
			experienceInputs: ["REONBOARDING_IN_FEED", "VIRAL_COMMUNITY_XPROMO", "ANNOUNCEMENT_IN_FEED"]
		})
		: await gqlFetch("GetModSubredditFeedPostElements", "94d567ae71014c1ec21204651e75ec11cc2d3e25a5c080e56c8593c3990b99b5", {
			...variables,
			subredditNames: subscribedSubreddits
		});

	const postFeedState = makePostsListingStateGql(postFeed, undefined, 'home');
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

export const loadHomeFeed = loadHomeElements;