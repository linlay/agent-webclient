import { isGatewayBackendMode } from "@/shared/config/backendMode";
import { usesGatewaySession } from "@/shared/config/authMode";

export type GatewayLoginMode = "local" | "sso";

export interface GatewaySessionUser {
	subject: string;
	name: string;
	roles: string[];
	groups: string[];
}

export interface GatewaySession {
	authenticated: boolean;
	user: GatewaySessionUser | null;
	tenant: {
		displayName: string;
		logoUrl?: string;
	};
	csrfToken: string;
	auth: {
		mode: GatewayLoginMode;
		loginUrl: string;
		logoutUrl: string;
	};
	features: Record<string, boolean>;
}

export class GatewaySessionError extends Error {
	status: number | null;
	code: string;

	constructor(message: string, status: number | null = null, code = "") {
		super(message);
		this.name = "GatewaySessionError";
		this.status = status;
		this.code = code;
	}
}

let currentSession: GatewaySession | null = null;
let sessionRequest: Promise<GatewaySession> | null = null;
let validationError: GatewaySessionError | null = null;

export const GATEWAY_SESSION_RECHECK_EVENT = "agent:gateway-session-recheck";

export function requestGatewaySessionRecheck(): void {
	if (currentSession?.features.officialWebSession && typeof window !== "undefined") {
		window.dispatchEvent(new Event(GATEWAY_SESSION_RECHECK_EVENT));
	}
}

export function gatewaySessionPauseError(): GatewaySessionError | null {
	if (!usesGatewaySession() || !currentSession?.features.officialWebSession) return null;
	if (sessionRequest || !currentSession.authenticated) {
		return new GatewaySessionError("Gateway session is being checked", 503, "web_session_unavailable");
	}
	return validationError;
}

function objectValue(value: unknown): Record<string, unknown> {
	return value != null && typeof value === "object" && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: {};
}

function stringList(value: unknown): string[] {
	return Array.isArray(value)
		? value
				.filter((item): item is string => typeof item === "string")
				.map((item) => item.trim())
				.filter(Boolean)
		: [];
}

function normalizeLoginMode(value: unknown): GatewayLoginMode {
	return String(value || "").trim().toLowerCase() === "local"
		? "local"
		: "sso";
}

export function parseGatewaySession(input: unknown): GatewaySession {
	const envelope = objectValue(input);
	const payload = objectValue("data" in envelope ? envelope.data : envelope);
	const tenant = objectValue(payload.tenant);
	const auth = objectValue(payload.auth);
	const user = objectValue(payload.user);
	const features = objectValue(payload.features);
	const authenticated = payload.authenticated === true;
	const loginUrl = String(auth.loginUrl || payload.loginUrl || "/auth/login").trim();
	const logoutUrl = String(auth.logoutUrl || payload.logoutUrl || "/auth/logout").trim();
	const normalizedFeatures: Record<string, boolean> = {};
	for (const [key, value] of Object.entries(features)) {
		if (typeof value === "boolean") {
			normalizedFeatures[key] = value;
		}
	}

	return {
		authenticated,
		user: authenticated
			? {
					subject: String(user.subject || "").trim(),
					name: String(user.name || "").trim(),
					roles: stringList(user.roles),
					groups: stringList(user.groups),
				}
			: null,
		tenant: {
			displayName: String(tenant.displayName || tenant.name || "").trim(),
			...(typeof tenant.logoUrl === "string" && tenant.logoUrl.trim()
				? { logoUrl: tenant.logoUrl.trim() }
				: {}),
		},
		csrfToken: String(payload.csrfToken || "").trim(),
		auth: {
			mode: normalizeLoginMode(auth.mode),
			loginUrl: loginUrl || "/auth/login",
			logoutUrl: logoutUrl || "/auth/logout",
		},
		features: normalizedFeatures,
	};
}

function errorDetails(input: unknown): { code: string; message: string } {
	const envelope = objectValue(input);
	const data = objectValue(envelope.data);
	const error = objectValue(data.error || envelope.error);
	return {
		code: String(error.code || envelope.code ||
			(typeof envelope.error === "string" ? envelope.error : "")).trim(),
		message: String(error.message || envelope.msg || "").trim(),
	};
}

async function readResponse(response: Response): Promise<unknown> {
	const text = await response.text();
	if (!text) return {};
	try {
		return JSON.parse(text) as unknown;
	} catch {
		throw new GatewaySessionError(
			`Gateway returned invalid JSON (HTTP ${response.status})`,
			response.status,
		);
	}
}

async function requestSession(): Promise<GatewaySession> {
	const controller = new AbortController();
	const timeout = setTimeout(() => controller.abort(), 10_000);
	try {
		const response = await fetch("/api/gateway/session", {
			method: "GET",
			cache: "no-store",
			credentials: "same-origin",
			signal: controller.signal,
			headers: { Accept: "application/json" },
		});
		const body = await readResponse(response);
		if (!response.ok) {
			const details = errorDetails(body);
			throw new GatewaySessionError(
				details.message || `Gateway session request failed (HTTP ${response.status})`,
				response.status,
				details.code,
			);
		}
		return parseGatewaySession(body);
	} finally {
		clearTimeout(timeout);
	}
}

function publishSession(session: GatewaySession): GatewaySession {
	const previousIdentity = currentSession?.authenticated
		? currentSession.user?.subject || "authenticated"
		: currentSession
			? "anonymous"
			: "";
	const nextIdentity = session.authenticated
		? session.user?.subject || "authenticated"
		: "anonymous";
	currentSession = session;
	if (
		previousIdentity &&
		previousIdentity !== nextIdentity &&
		typeof window !== "undefined"
	) {
		window.dispatchEvent(
			new CustomEvent("agent:gateway-identity-transition", {
				detail: { previousIdentity, nextIdentity },
			}),
		);
	}
	return session;
}

export function getGatewaySession(): GatewaySession | null {
	return currentSession;
}

export async function initializeGatewaySession(): Promise<GatewaySession | null> {
	if (!isGatewayBackendMode()) {
		return null;
	}
	if (currentSession) {
		return currentSession;
	}
	return refreshGatewaySession();
}

export async function refreshGatewaySession(): Promise<GatewaySession> {
	if (!isGatewayBackendMode()) {
		throw new GatewaySessionError("Gateway session is unavailable in platform mode");
	}
	if (!sessionRequest) {
		sessionRequest = requestSession()
			.then((session) => {
				validationError = null;
				return publishSession(session);
			})
			.catch((reason: unknown) => {
				validationError = reason instanceof GatewaySessionError
					? reason
					: new GatewaySessionError("Gateway session is unavailable", 503, "web_session_unavailable");
				throw validationError;
			})
			.finally(() => {
				sessionRequest = null;
			});
	}
	return sessionRequest;
}

export async function loginWithGatewayCredentials(input: {
	username: string;
	password: string;
}): Promise<GatewaySession> {
	const session = currentSession || (await initializeGatewaySession());
	if (!session) {
		throw new GatewaySessionError("Gateway session is unavailable");
	}
	const response = await fetch("/api/gateway/login", {
		method: "POST",
		credentials: "same-origin",
		headers: {
			Accept: "application/json",
			"Content-Type": "application/json",
			"X-CSRF-Token": session.csrfToken,
		},
		body: JSON.stringify(input),
	});
	const body = await readResponse(response);
	if (!response.ok) {
		const details = errorDetails(body);
		throw new GatewaySessionError(
			details.message || "Invalid username or password",
			response.status,
			details.code,
		);
	}
	return refreshGatewaySession();
}

export function resetGatewaySessionForTests(): void {
	currentSession = null;
	sessionRequest = null;
	validationError = null;
}

const gatewayBotStatuses = [
	"ready", "unassigned", "pending_claim", "preparing", "failed",
	"stopping", "stopped", "deleting", "deleted", "unavailable",
] as const;

export interface GatewayBotState {
	status: typeof gatewayBotStatuses[number];
	code?: string;
}

export type GatewayBotAction = "status" | "open" | "reopen";

export async function requestGatewayBot(
	action: GatewayBotAction,
	csrfToken: string,
	signal: AbortSignal,
): Promise<GatewayBotState> {
	const controller = new AbortController();
	const abort = () => controller.abort();
	if (signal.aborted) abort();
	signal.addEventListener("abort", abort, { once: true });
	const timeout = setTimeout(abort, 6_000);
	try {
		const endpoint = "/api/gateway/v1/bot";
		const response = await fetch(action === "status" ? endpoint : endpoint + "/ensure", {
			method: action === "status" ? "GET" : "POST",
			cache: "no-store",
			credentials: "same-origin",
			signal: controller.signal,
			headers: action === "status" ? { Accept: "application/json" } : {
				Accept: "application/json",
				"Content-Type": "application/json",
				"X-CSRF-Token": csrfToken,
			},
			body: action === "status" ? undefined : JSON.stringify({ reopen: action === "reopen" }),
		});
		const body = await readResponse(response);
		if (!response.ok) {
			const { code } = errorDetails(body);
			if (code === "web_session_unavailable") requestGatewaySessionRecheck();
			throw new GatewaySessionError("Could not read Bot status", response.status, code);
		}
		const payload = objectValue(body);
		const status = gatewayBotStatuses.find((item) => item === payload.status);
		if (!status) throw new GatewaySessionError("Gateway returned an unknown Bot status");
		return { status, code: typeof payload.code === "string" ? payload.code : undefined };
	} finally {
		clearTimeout(timeout);
		signal.removeEventListener("abort", abort);
	}
}
