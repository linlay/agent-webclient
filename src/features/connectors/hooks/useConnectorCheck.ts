import { useEffect, useRef, useState } from "react";
import type { ConnectorSummary } from "@/shared/data";
import { runConnectorCheck, type ConnectorCheckResult } from "../lib/connectorCheck";

type CheckState =
  | { status: "running" }
  | { status: "complete"; results: ConnectorCheckResult[] }
  | { status: "failed"; timedOut: boolean };

export function useConnectorCheck(item: ConnectorSummary | undefined) {
  const scope = item && JSON.stringify([item.id, item.version, item.authMode, item.status]);
  const [state, setState] = useState<{ scope: string; value: CheckState }>();
  const active = useRef<AbortController | null>(null);
  useEffect(() => {
    setState(undefined);
    return () => {
      active.current?.abort();
      active.current = null;
    };
  }, [scope]);

  const start = async () => {
    if (!item || !scope || item.status === "invalid" || active.current) return;
    const controller = new AbortController();
    active.current = controller;
    const update = (value: CheckState) => setState({ scope, value });
    update({ status: "running" });
    const timeout = window.setTimeout(() => {
      if (active.current !== controller) return;
      active.current = null;
      controller.abort();
      update({ status: "failed", timedOut: true });
    }, 75_000);
    try {
      const results = await runConnectorCheck(item, controller.signal);
      if (active.current === controller) update({ status: "complete", results });
    } catch {
      if (active.current === controller) update({ status: "failed", timedOut: false });
    } finally {
      window.clearTimeout(timeout);
      if (active.current === controller) active.current = null;
    }
  };

  return { state: state?.scope === scope ? state?.value : undefined, start };
}
