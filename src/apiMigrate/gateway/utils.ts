import { gqlFetch } from "../../api/gql";
import { COMMENT_REGEX, POST_REGEX, SUBREDDIT_REGEX } from "../../constants";
import { showToast, ToastType } from "../../logging";
import { getState } from "../../main";
import { userPrefs } from "../../state/addIdentity";
import { isUserCurationActive } from "./listingPage";


export const shouldUseArcticShiftHistory = async (username: string) => {
	if (username === getState().user.account?.displayText.toLowerCase()) return false;
	if (isUserCurationActive.has(username)) return isUserCurationActive.get(username);

	const { redditorInfoByName } = await gqlFetch("UserProfile", "27ec8d5c561882fab3f0b1da7a20ca742db928e4f2e5e943ac3a827965d5ff4e", {
		name: username,
		includePremiumAvatarTreatment: false,
	}, { cache: true, maxCacheAge: 60e3 });

	const isFiltered = redditorInfoByName?.isProfileContentFiltered;
	if (isFiltered) {
		showToast({ kind: ToastType.Custom, text: `u/${username} has profile curation active.` }, 10e3);
	};
	return isFiltered;
};


export function convertRedditUrlToEmbed(url: URL) {
	url.hostname = 'embed.reddit.com';
	let isSupported = true;

	const params: Record<string, string> = {
		embed: 'true',
		embed_host_url: location.href,
	}
	if (userPrefs?.nightmode) params.theme = 'dark';

	if (COMMENT_REGEX.test(url.pathname)) {
		url.search = new URLSearchParams({
			utm_name: 'comment_embed',
			showmedia: 'true',
			showmore: 'true',
			showtitle: 'true',
			depth: '2',
			context: '1',
			...params
		}).toString();

	} else if (POST_REGEX.test(url.pathname)) {
		url.search = new URLSearchParams({
			utm_name: 'post_embed',
			style: 'subreddit-first',
			...params
		}).toString();

	} else if (!SUBREDDIT_REGEX.test(url.pathname)) {
		isSupported = false
	}

	const finalUrl = isSupported ? url.href : url.pathname;
	return {
		type: "embed" as 'embed',
		content: finalUrl,
		height: 468,
		width: 640,
		provider: 'reddit'
	}
}

// src="https://embed.reddit.com/r/spezholedesign/?embed=true&theme=dark&ref_source=embed&ref=share&utm_medium=widgets&utm_source=embedv2&utm_term=23&utm_name=post_embed&embed_host_url=https%3A%2F%2Fpublish.reddit.com%2Fembed"

// https://embed.reddit.com/r/spezholedesign/comments/1ye88wg/just_got_permabanned_from_news_what_was_wrong/?embed=true&style=subreddit-first&theme=dark&ref_source=embed&ref=share&utm_medium=widgets&utm_source=embedv2&utm_term=23&utm_name=post_embed&embed_host_url=https%3A%2F%2Fpublish.reddit.com%2Fembed

// src="https://embed.reddit.com/r/spezholedesign/comments/1ye88wg/comment/19tpnnk4vjvk0/?embed=true&theme=dark&ref_source=embed&ref=share&utm_medium=widgets&utm_source=embedv2&utm_term=23&showmedia=false&showmore=false&depth=2&utm_name=comment_embed&context=1&showtitle=true&embed_host_url=https%3A%2F%2Fpublish.reddit.com%2Fembed"