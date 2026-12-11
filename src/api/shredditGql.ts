import { SHREDDIT_GQL_URL } from "../constants";
import { getLogger } from "../logging";
import { multiErrorToast } from "../logging/toast";
import { clientConfig } from "../features/settings";
import { RedditAPIError } from "./restErr";

const logger = getLogger("api:gql-shreddit");

export default async function svcGqlFetch(operation: string, variables: any, options: { parseJSON?: boolean } = {}, _previouslyInvalidCSRF?: boolean) {
	options.parseJSON ??= true;

	logger.log(`${operation}: ${(JSON.stringify(variables)).slice(0, 160)}`);

	const resp = await window.gmFetch({
		method: "POST",
		url: `${SHREDDIT_GQL_URL}?${operation}`,
		headers: {
			"Accept": "application/json",
			"Content-Type": "application/json",
			"Origin": "https://www.reddit.com",
			"Referer": "https://www.reddit.com/r/ReturnNewReddit/",
		},
		data: JSON.stringify({
			operation,
			variables,
			csrf_token: window.csrfToken,
		}),
		anonymous: false,
		timeout: clientConfig.debug.shredditGqlTimeout,
	});

	if (resp.status === 200) {
		if (!options.parseJSON) return resp.responseText;

		const data = JSON.parse(resp.responseText);
		if (data.errors?.length) {
			logger.err(data.errors.length + " errors for " + operation, true, data.errors);
			multiErrorToast(data.errors);
			return data.data;
		} else {
			return data.data;
		}

	} else if (resp.status === 400) {
		if (_previouslyInvalidCSRF) throw new RedditAPIError(resp.status, `Error fetching shreddit gql operation ${operation}: invalid CSRF token (status: ${resp.status})`, "INVALID_CSRF_TOKEN", resp.responseText);
		window.csrfToken = await window.getRedditCookie('csrf_token');
		return await svcGqlFetch(operation, variables, options, true);

	} else if (resp.status === 500) {
		throw new Error(
			"Upstream server returned error status code and proxy returned 500. Most likely the variables are invalid. Response text: "+resp.responseText
		);
	} else {
		throw new RedditAPIError(resp.status, `Error fetching shreddit gql operation ${operation} (status: ${resp.status})`, "GQL_ERROR", resp.responseText);
	}
}

(window as any).svcGqlFetch = svcGqlFetch;