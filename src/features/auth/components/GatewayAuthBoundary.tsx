import React, { useCallback, useEffect, useRef, useState } from "react";
import { Button, Modal, Result, Spin } from "antd";
import { usesGatewaySession } from "@/shared/config/authMode";
import { handleFinalUnauthorized, isGatewayLoginRoute } from "@/shared/data/auth/authCoordinator";
import {
	GATEWAY_SESSION_RECHECK_EVENT,
	type GatewaySession,
	getGatewaySession,
	initializeGatewaySession,
	refreshGatewaySession,
} from "@/shared/data/auth/gatewaySession";
import { useI18n } from "@/shared/i18n";
import { GatewayBotBoundary } from "./GatewayBotBoundary";

export const GatewayAuthBoundary: React.FC<{ children: React.ReactNode }> = ({
	children,
}) => {
	const gatewayMode = usesGatewaySession();
	const { t } = useI18n();
	const [ready, setReady] = useState(!gatewayMode);
	const [status, setStatus] = useState<"loading" | "ready" | "error">(
		gatewayMode ? "loading" : "ready",
	);
	const [error, setError] = useState("");
	const revision = useRef(0);
	const accepted = useRef<GatewaySession | null>(null);

	const check = useCallback((refresh = false) => {
		if (!gatewayMode) return;
		const checkRevision = ++revision.current;
		setStatus("loading");
		setError("");
		const request = refresh ? refreshGatewaySession() : initializeGatewaySession();
		void request.then((session) => {
			if (checkRevision !== revision.current) return;
			const previous = accepted.current;
			if (session?.features.officialWebSession) {
				if (!session.authenticated && !isGatewayLoginRoute()) {
					handleFinalUnauthorized("json");
					return;
				}
				if (previous?.authenticated && session.authenticated &&
					(previous.user?.subject !== session.user?.subject || previous.csrfToken !== session.csrfToken)) {
					window.location.reload();
					return;
				}
			}
			accepted.current = session;
			setReady(true);
			setStatus("ready");
		}).catch((reason: unknown) => {
			if (checkRevision !== revision.current) return;
			setError(reason instanceof Error ? reason.message : String(reason));
			setStatus("error");
		});
	}, [gatewayMode]);

	useEffect(() => {
		if (!gatewayMode) return;
		const recheck = () => {
			if (getGatewaySession()?.features.officialWebSession) check(true);
		};
		const onVisible = () => {
			if (document.visibilityState === "visible") recheck();
		};
		const onPageShow = (event: PageTransitionEvent) => {
			if (event.persisted) recheck();
		};
		document.addEventListener("visibilitychange", onVisible);
		window.addEventListener("pageshow", onPageShow);
		window.addEventListener(GATEWAY_SESSION_RECHECK_EVENT, recheck);
		check();
		return () => {
			revision.current++;
			document.removeEventListener("visibilitychange", onVisible);
			window.removeEventListener("pageshow", onPageShow);
			window.removeEventListener(GATEWAY_SESSION_RECHECK_EVENT, recheck);
		};
	}, [check, gatewayMode]);

	const statusContent = status === "error"
		? <Result status="error" title={t("auth.session.failed")} subTitle={error}
			extra={<Button onClick={() => check(true)}>{t("auth.action.retry")}</Button>} />
		: <div role="status"><Spin size="large" /> {t("auth.session.loading")}</div>;

	if (!ready) return statusContent;
	const session = accepted.current;
	const botWorkspace = session?.features.botLifecycle && session.authenticated && !isGatewayLoginRoute();
	return (
		<>
			{botWorkspace
				? <GatewayBotBoundary csrfToken={session.csrfToken}>{children}</GatewayBotBoundary>
				: children}
			{status !== "ready" && (
				<Modal open closable={false} keyboard={false} maskClosable={false} footer={null}>
					{statusContent}
				</Modal>
			)}
		</>
	);
};
