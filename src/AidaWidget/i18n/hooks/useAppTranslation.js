/* src/AidaWidget/i18n/hooks/useAppTranslation.js */
import { useTranslation } from 'react-i18next';
import { resolveApp } from '../config';

/**
 * The only translation API components should touch.
 *
 * Returns a t() scoped to the app's namespace with the app's fallback chain:
 *   t('chat.send')  ->  aida:chat.send, then common:chat.send, then the key.
 *
 * Components never import i18next directly, so when the backend service
 * arrives (Phase 4) only this folder changes — not the components.
 */
export const useAppTranslation = (appName = 'AIDA') => {
  const app = resolveApp(appName);
  const namespaces = [app.namespace, ...app.fallbacks];
  const { t, i18n, ready } = useTranslation(namespaces, { useSuspense: false });
  return { t, i18n, ready };
};

export default useAppTranslation;