import { getREST } from "../../../api/rest";
import { getState } from '../../../state/utils';
import { postAndCommentsListing } from "../../gateway/mappers/listing";


export async function handlePostFeedAndOtherDiscussions({ postId, includeOtherDiscussions }: any) {
	if (includeOtherDiscussions) {
		loadOtherDiscussionsForPost(postId);
		return '{"data":{"postInfoById":null}}';
	}

	return '{"data":{}}';
}

async function loadOtherDiscussionsForPost(postId: string) {
	const response = await getREST(`/duplicates/${postId.slice(3)}.json?raw_json=1&rtj=only&allow_over18=1&sort=top&limit=100`, { cookieAuth: true });
	const data = response[1].data;
	const listingState = await postAndCommentsListing(data.children, data.after);

	window.store.dispatch({
		type: 'OTHER_DISCUSSIONS_POSTS_LOADED',
		payload: {
			key: `${postId}--[onotherdiscussions]`,
			meta: getState().meta,
			postId,
			count: listingState.dist,
			...listingState,
		}
	});
}
