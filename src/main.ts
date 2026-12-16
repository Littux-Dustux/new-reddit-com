import { getLogger } from "./logging";
import { initAPIMigratorInterceptors } from "./apiMigrate";
import { hydrateState, state as initialState } from "./state";
import { patchWebSocket } from "./apiMigrate/liveChat";
import { setupSpaNavigation } from "./state/spaNavigation";
import clientVars, { markClientLoaded } from "./state/clientVars";
import { checkForUpdates } from "./api/github";

const logger = getLogger('init');

const addScript = (url: string): Promise<HTMLScriptElement> => {
	return new Promise((resolve, reject) => {
		const script = document.createElement("script");
		script.src = url;
		script.async = true;

		script.onload = () => {
			resolve(script);
		};

		script.onerror = () => {
			reject(new Error("Error loading script " + url));
		};

		document.body.appendChild(script);
	});
};


async function main() {
	logger.dbg("Waiting for userscript...");
	window.clientLoaded = false;

	const pythonServerActive = await fetch('/api/404').then(r => r.status === 404).catch(() => false);
	if (!pythonServerActive) {
		logger.crt("Python server is not active. Please start the server before running the client.");
		return;
	}

	await clientVars.userscriptLoaded;
	logger.dbg("Userscript loaded, loading client...");
	if (!window.__MODREDDITCOM_REVIVED__.event.detail.accessToken) {
		logger.err("Access token hasn't been fetched by the userscript. Falling back to anonymous token.");
		clientVars.isLoggedIn = false;
	} else {
		clientVars.isLoggedIn = true;
		await hydrateState();
		logger.dbg("State hydrated");
	}

	(window as any).___r = initialState;

	const container: any = document.getElementById("2x-container");
	if (!container) {
		throw new Error("root container not found");
	}

	initAPIMigratorInterceptors();
	patchWebSocket();
	setupSpaNavigation();
	await addScript(location.origin+"/bundles/cached/Reddit.e6908df657b523d36c19.js");

	const timer = setInterval(() => {
		const store = container._reactRootContainer?._internalRoot?.current?.alternate?.memoizedState?.element?.props?.children?.props?.store;
		
		if (store) {
			window.store = store;
			logger.dbg("Redux store captured successfully!");
			clearInterval(timer);
			window.clientLoaded = true;
			markClientLoaded(true);
			document.getElementById("logger-container")?.remove();

			checkForUpdates();

			// Hack to load the required chunks
			const originalPath = location.pathname + location.search + location.hash;

			window.store.dispatch({
				type: "@@router/CALL_HISTORY_METHOD",
				payload: {
					method: "replace",
					args: ["/acknowledgements"],
				}
			});

			setTimeout(() => window.store.dispatch({
				type: "@@router/CALL_HISTORY_METHOD",
				payload: {
					method: "replace",
					args: [originalPath]
				}
			}), 100);
		}
	}, 50);

	setTimeout(() => {
		if (!window.store) throw new Error("Timed out trying to capture redux store. (>5 seconds)");
		clearInterval(timer);
	}, 5000);

};

main();