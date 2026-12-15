import { bindCssModuleClasses } from "@/shared/utils/cssModuleClasses";
import sharedPresentation from "@/shared/ui/Presentation.module.css";
import React from "react";
import { useI18n } from "@/shared/i18n";
import styles from "./IndependentSurfaceFrame.module.css";
const presentationClasses = bindCssModuleClasses({ ...sharedPresentation });


function withModuleClasses(...classNames: string[]): string {
  return [
    ...classNames,
    ...classNames.map((className) => styles[className]).filter(Boolean),
  ].filter(Boolean).join(" ");
}

export const IndependentSurfaceFrame: React.FC<{
  kind: string;
  loading?: boolean;
  error?: string;
  retainContentOnError?: boolean;
  notFound?: string;
  onRetry?: () => void;
  flushContent?: boolean;
  embedded?: boolean;
  children?: React.ReactNode;
}> = ({
  kind,
  loading = false,
  error = "",
  retainContentOnError = false,
  notFound = "",
  onRetry,
  flushContent = false,
  embedded = false,
  children,
}) => {
  const { t } = useI18n();
  return (
    <main className={withModuleClasses("readonly-run-surface", `readonly-run-surface-${kind}`, embedded ? "is-embedded" : "")}>
      {loading ? <div className={presentationClasses("status-line")}>{t("surface.loading")}</div> : null}
      {error ? (
        <div className={presentationClasses(`system-alert ${withModuleClasses("readonly-run-surface-error")}`)} role="alert">
          <span>{error}</span>
          {onRetry ? (
            <button type="button" onClick={onRetry}>{t("surface.retry")}</button>
          ) : null}
        </div>
      ) : null}
      {!error && notFound ? (
        <div className={presentationClasses("status-line")} role="status">{notFound}</div>
      ) : null}
      <section className={withModuleClasses(
        "readonly-run-surface-content",
        flushContent ? "is-flush" : "",
      )}>
        {!loading && (!error || retainContentOnError) && !notFound ? children : null}
      </section>
    </main>
  );
};
