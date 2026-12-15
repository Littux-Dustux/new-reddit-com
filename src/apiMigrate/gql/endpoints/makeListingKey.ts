import type { PostFeedRange } from "../../../api/types/gql";

export const makePostFeedKey = (key: string, params: Record<string, string>) => {
	params.sort && (key += `--[sort:'${ params.sort }']`);
	//params.after && (key += `--[after:'${ params.after }']`);
	params.before && (key += `--[before:'${ params.before }']`);
	params.category && (key += `--[category:'${ params.category }']`);
	params.categoryId && (key += `--[category:'${ params.categoryId }']`);
	params.range && (params.range as PostFeedRange) !== 'DAY' && (key += `--[t:'${ params.range }']`);
	params.geo_filter && (key += `--[geo_filter:'${ params.geo_filter }']`);
	params.isOtherDiscussions && (key += '--[onOtherDiscussions]');
	params.subredditName && (key += `--[subredditName:'${ params.subredditName }']`);
	params.topicSlug && (key += `--[topic:'${ params.topicSlug }']`);

	return key.toLowerCase()
}