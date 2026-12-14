type AwardType = 'GLOBAL' | 'MODERATOR' | 'COMMUNITY';
type AwardSubType = 'GLOBAL' | 'MODERATOR' | 'COMMUNITY' | 'APPRECIATION' | 'PREMIUM' | 'GROUP' | 'CHAT_REACTION';
type MediaUrl = { url?: string | null | undefined };

export interface AwardFromState {
	awardType: AwardType,
	awardSubType: AwardSubType,
	coinPrice: number,
	coinReward: number,
	daysOfDripExtension: number,
	daysOfPremium: number,
	description: string,
	id: string,
	isEnabled: boolean,
	isNew: boolean,
	name: string,
	icon: MediaUrl,
	icon32?: MediaUrl,
	icon64?: MediaUrl,
	icon128?: MediaUrl,
	staticIcon: MediaUrl,
	staticIcon32?: MediaUrl,
	staticIcon64?: MediaUrl,
	staticIcon128?: MediaUrl,
	subredditCoinReward?: number,
	tags?: string[],
	tiers: null
}

export interface Award {
	awardSubType: AwardSubType;
	awardType: AwardType;
	coinPrice: number;
	coinReward: number;
	count: number;
	daysOfDripExtension: number;
	daysOfPremium: number;
	description: string;
	iconHeight: number;
	iconUrl: string;
	iconWidth: number;
	id: string;
	isEnabled: boolean;
	isNew: boolean;
	name: string;
	resizedIcons: { height: number, width: number, url: string }[];
	subredditCoinReward: number;
	subredditId: string | null;
}