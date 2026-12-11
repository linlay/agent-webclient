import { getClientStorage } from "@/shared/utils/clientStorage";
import React, {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import type {
  I18nLocaleMap,
  I18nTerms,
  Locale,
  TranslateParams,
} from "@/shared/i18n/types";
import {
  buildI18nRuntimeConfig,
  configureI18nRuntime,
  resolveI18nTerms,
  translateMessage,
} from "@/shared/i18n/runtime";
import { DEFAULT_LOCALE, I18N_LOCALE_STORAGE_KEY } from "@/shared/i18n/types";

export interface I18nProviderProps {
  children: React.ReactNode;
  locale?: Locale;
  fallbackLocale?: Locale;
  locales?: Partial<I18nLocaleMap>;
  terms?: Partial<I18nTerms>;
  persistLocale?: boolean;
  scope?: "document" | "instance";
}

export interface I18nContextValue {
  locale: Locale;
  fallbackLocale: Locale;
  terms: I18nTerms;
  setLocale: (locale: Locale, options?: { persist?: boolean }) => void;
  t: (key: string, params?: TranslateParams) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export const I18nProvider: React.FC<I18nProviderProps> = ({
  children,
  locale,
  fallbackLocale,
  locales,
  terms,
  persistLocale = true,
  scope = "document",
}) => {
  const documentScope = scope === "document";
  const initialConfig = useMemo(
    () =>
      buildI18nRuntimeConfig({
        locale: locale ?? (documentScope ? undefined : DEFAULT_LOCALE),
        fallbackLocale,
        locales,
        terms,
      }),
    [documentScope, fallbackLocale, locale, locales, terms],
  );
  const [selectedLocale, setCurrentLocale] = useState<Locale>(
    initialConfig.locale,
  );
  const currentLocale = documentScope ? selectedLocale : locale ?? selectedLocale;
  const handleSetLocale = React.useCallback(
    (nextLocale: Locale, options: { persist?: boolean } = {}) => {
      if (
        documentScope && persistLocale &&
        options.persist !== false &&
        typeof window !== "undefined"
      ) {
        getClientStorage("local")?.setItem(I18N_LOCALE_STORAGE_KEY, nextLocale);
      }
      setCurrentLocale(nextLocale);
    },
    [documentScope, persistLocale],
  );

  const value = useMemo<I18nContextValue>(() => {
    const nextTerms = resolveI18nTerms(currentLocale, terms);
    const localConfig = {
      locale: currentLocale,
      fallbackLocale: initialConfig.fallbackLocale,
      locales: initialConfig.locales,
      terms: nextTerms,
    };
    const config = documentScope ? configureI18nRuntime(localConfig) : localConfig;

    return {
      locale: config.locale,
      fallbackLocale: config.fallbackLocale,
      terms: config.terms,
      setLocale: handleSetLocale,
      t: (key, params) => translateMessage(key, params, config),
    };
  }, [
    currentLocale,
    documentScope,
    handleSetLocale,
    initialConfig.fallbackLocale,
    initialConfig.locales,
    terms,
  ]);

  useEffect(() => {
    if (!documentScope) return;
    configureI18nRuntime({
      locale: value.locale,
      fallbackLocale: value.fallbackLocale,
      locales: initialConfig.locales,
      terms: value.terms,
    });
  }, [documentScope, initialConfig.locales, value.fallbackLocale, value.locale, value.terms]);

  useEffect(() => {
    if (!documentScope || typeof document === "undefined") {
      return;
    }
    document.documentElement.lang = value.locale;
  }, [documentScope, value.locale]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
};

export function useI18n(): I18nContextValue {
  const context = useContext(I18nContext);
  if (context) {
    return context;
  }

  const config = configureI18nRuntime(buildI18nRuntimeConfig());
  return {
    locale: config.locale,
    fallbackLocale: config.fallbackLocale,
    terms: config.terms,
    setLocale: (nextLocale, options = {}) => {
      if (options.persist !== false && typeof window !== "undefined") {
        getClientStorage("local")?.setItem(I18N_LOCALE_STORAGE_KEY, nextLocale);
      }
      configureI18nRuntime({
        locale: nextLocale,
        terms: resolveI18nTerms(nextLocale),
      });
    },
    t: (key, params) => translateMessage(key, params, config),
  };
}
