import { gqlFetch } from "../api/gql";
import { AGE_VERIFY_URL, SPEZ_LASER_EYES_ICON, SUBSCRIBED_SUB_NAMES_KEY } from "../constants";
import { showToast, ToastType } from "../logging";
import type { AgeCollectionStatus, AgeGatingQuery, AgeGatingQueryVariables } from "../api/types/gql";


export let markClientLoaded: (value: unknown) => void;

const clientVars = {
	isAgeGated: false,
	isLoggedIn: false,
	loggedInUserId: 'loggedOut',
	subscribedSubredditNames: [] as string[],
	userscriptLoaded: ((): Promise<void> => {
		if (window.__MODREDDITCOM_REVIVED__) {
			return Promise.resolve();
		}

		return new Promise((resolve) => {
			window.addEventListener("rAPI-accessToken-ready", () => resolve(), { once: true });
		});
	})(),
	clientLoaded: new Promise(r => markClientLoaded = r)
}

export default clientVars;


async function loadClientVars() {
	clientVars.subscribedSubredditNames = localStorage.getItem(`${clientVars.loggedInUserId}-${SUBSCRIBED_SUB_NAMES_KEY}`)?.split(',') ?? [];

	const { ageInfo, ageCollectionStatus } = await gqlFetch<AgeGatingQuery, AgeGatingQueryVariables>(
		'AgeGating', '906d0ea83c311eb24ecfb596ed4b70a2e8197065f0f223ca6d1c3d6bfad0e960',
		{ fetchDetailedAgeInfo: true }
	);

	if (ageInfo?.ageGateType !== "NONE") {
		clientVars.isAgeGated = true;

		const ageCollectionTextMap: Record<AgeCollectionStatus, string> = {
			'NON_GATED': 'are not affected by age verification',
			'UNAVAILABLE': 'have not provided age verification info but is verified',
			'UNAVAILABLE_UNVERIFIED': 'have not provided age verification info and is unverified',
			'UNDERAGE': 'are detected as underage',
			'UNDER_VERIFIED': 'are underage',
			'UNVERIFIED': 'have provided age verification info but are not age verified',
			'VERIFIED': 'are age verified'
		};
		const ageCollectionText = ageCollectionTextMap[ageCollectionStatus as AgeCollectionStatus] ?? `are "${ageCollectionStatus}"`;
		const restrictionsText = ageInfo?.ageGateType === "PLATFORM"
			? 'access Reddit'
			: 'view NSFW content';

		showToast({
			kind: ToastType.Modal,
			id: 'ageGate',
			customIconAsset: SPEZ_LASER_EYES_ICON,
			text: `You ${ageCollectionText}, and so, are not allowed to ${restrictionsText}. Client functionality may vary.`,
			buttonText: 'Verify Age',
			buttonAction: () => location.href = AGE_VERIFY_URL,
		}, 15_000)
	}
}

clientVars.clientLoaded.then(loadClientVars);