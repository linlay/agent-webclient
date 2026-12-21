import { WsClient, type WsClientOptions } from "@/features/transport/lib/wsClient";

type WsPushListener = NonNullable<WsClientOptions["onPush"]>;
type WsStatusListener = NonNullable<WsClientOptions["onStatusChange"]>;

let wsClient: WsClient | null = null;
let wsClientAccessToken = "";
const wsPushListeners = new Set<WsPushListener>();
let primaryWsPushListener: WsPushListener | undefined;
const wsStatusListeners = new Set<WsStatusListener>();
let primaryWsStatusListener: WsStatusListener | undefined;

function withAccessTokenSync(options: WsClientOptions): WsClientOptions {
	const onAccessTokenChange = options.onAccessTokenChange;
	if (options.onPush !== undefined) {
		primaryWsPushListener = options.onPush;
	}
	if (options.onStatusChange !== undefined) {
		primaryWsStatusListener = options.onStatusChange;
	}
	return {
		...options,
		onAccessTokenChange: (accessToken) => {
			wsClientAccessToken = String(accessToken || "").trim();
			onAccessTokenChange?.(accessToken);
		},
		onPush: (frame) => {
			primaryWsPushListener?.(frame);
			for (const listener of wsPushListeners) {
				listener(frame);
			}
		},
		onStatusChange: (status) => {
			primaryWsStatusListener?.(status);
			for (const listener of wsStatusListeners) {
				listener(status);
			}
		},
	};
}

export function initWsClient(options: WsClientOptions = {}): WsClient {
	const accessToken = String(options.accessToken || "").trim();
	const syncedOptions = withAccessTokenSync(options);

	if (wsClient && wsClientAccessToken === accessToken) {
		wsClient.updateOptions(syncedOptions);
		return wsClient;
	}

	if (wsClient) {
		wsClient.dispose();
	}

	wsClient = new WsClient(syncedOptions);
	wsClientAccessToken = accessToken;
	return wsClient;
}

export function updateCurrentWsClientOptions(
	options: WsClientOptions = {},
): WsClient | null {
	if (!wsClient) {
		return null;
	}
	const syncedOptions = withAccessTokenSync(options);
	wsClient.updateOptions(syncedOptions);
	if (options.accessToken !== undefined) {
		wsClientAccessToken = String(options.accessToken || "").trim();
	}
	return wsClient;
}

export function getWsClient(): WsClient | null {
	return wsClient;
}

export function subscribeWsPush(listener: WsPushListener): () => void {
	wsPushListeners.add(listener);
	return () => {
		wsPushListeners.delete(listener);
	};
}

export function subscribeWsStatus(listener: WsStatusListener): () => void {
	wsStatusListeners.add(listener);
	if (wsClient) {
		listener(wsClient.getStatus());
	}
	return () => {
		wsStatusListeners.delete(listener);
	};
}

export function destroyWsClient(): void {
	if (wsClient) {
		wsClient.dispose();
	}
	wsClient = null;
	wsClientAccessToken = "";
	primaryWsPushListener = undefined;
	primaryWsStatusListener = undefined;
}
