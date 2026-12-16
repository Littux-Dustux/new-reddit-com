import { gqlFetch } from "../api/gql";
import { getREST } from "../api/rest";
import { type State } from ".";
import { getState } from './utils';


export default async function() {
	const { data: { children: blockedRels }} = await getREST("/prefs/blocked.json?raw_json=1&include_icon_img=1")
		.catch(() => ({ data: { children: [] }}));

	getState().user.blocked.data = blockedRels;
	/*
	state.user.whitelist.data = identity.allowlistedRedditorsInfo.edges.map(({ node }: any) => ({
		date: 0,
		icon_img: node.profile?.styles?.icon,
		id: node.id,
		name: node.displayName?.slice(2) ?? '[deleted]'
	})); */
}