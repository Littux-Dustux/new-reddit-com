import type { AwardingTotalFragment2024Fragment } from "../../../../api/types/gql";
import { getState } from '../../../../state/utils';
import type { Award } from "../../types/award";
import type { Post } from "../../types/post";


const awardSizes = [16, 32, 48, 64];

export function processAwards(awardingTotals: AwardingTotalFragment2024Fragment[]): Award[] {
	const data: Award[] = [];

	for (const { total, award } of awardingTotals) {
		const awardData: Award = {
			awardSubType: "GLOBAL",
			awardType: "GLOBAL",
			coinPrice: 0,
			coinReward: 0,
			count: total,
			daysOfDripExtension: 0,
			daysOfPremium: 0,
			description: "",
			iconHeight: award.static_icon_64?.dimensions.height,
			iconUrl: award.static_icon_64?.url,
			iconWidth: award.static_icon_64?.dimensions.width,
			id: award.id,
			isEnabled: true,
			isNew: false,
			name: award.name,
			resizedIcons: [],
			subredditCoinReward: 0,
			subredditId: null
		};
		for (const size of awardSizes) {
			const icon = award[`static_icon_${size}` as keyof typeof award] as AwardingTotalFragment2024Fragment["award"]["static_icon_64"] | undefined;
			if (icon) {
				awardData.resizedIcons.push({
					url: icon.url,
					height: icon.dimensions.height,
					width: icon.dimensions.width
				});
			}
		}
		data.push(awardData);
	}

	return data;
}

export function loadAwardsToPost(post: Post) {
	const awardsState = getState().awards.models;
	post.allAwardings = [];

	for (const [id, count] of Object.entries(post.awardCountsById ?? {})) {
		const award = awardsState[id];
		if (!award) {
			console.warn(`Award with ID ${id} not found in state`);
			continue;
		}
		const awardData: Award = {
			awardSubType: award.awardSubType,
			awardType: award.awardType,
			coinPrice: award.coinPrice,
			coinReward: award.coinReward,
			count: count,
			daysOfDripExtension: award.daysOfDripExtension,
			daysOfPremium: award.daysOfPremium,
			description: award.description,
			iconHeight: 64,
			iconUrl: award.icon?.url ?? "",
			iconWidth: 64,
			id: award.id,
			isEnabled: award.isEnabled,
			isNew: award.isNew,
			name: award.name,
			resizedIcons: [],
			subredditCoinReward: award.subredditCoinReward ?? 0,
			subredditId: null
		}
		for (const size of awardSizes) {
			const icon = award[`staticIcon${size}` as keyof typeof award] as { url?: string | null | undefined } | undefined;
			if (icon && icon.url) {
				awardData.resizedIcons.push({
					url: icon.url,
					height: size,
					width: size
				});
			}
		}
		post.allAwardings.push(awardData);
	}
}