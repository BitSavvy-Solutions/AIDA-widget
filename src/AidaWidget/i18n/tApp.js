/* src/AidaWidget/i18n/tApp.js */
import i18n from './index';
import { resolveApp } from './config';

/**
 * Non-React translation helper for hooks and utility modules.
 *
 * Components use useAppTranslation() so they re-render on language change.
 * Hooks and utilities (alert() strings, error messages) cannot use hooks, so
 * they call tApp() instead. Same namespace + fallback chain as the hook.
 *
 *   import { tApp } from '../i18n/tApp';
 *   alert(tApp('AIDA', 'attachments.couldNotOpenPdf'));
 */
export const tApp = (appName, key, options) => {
  const app = resolveApp(appName);
  return i18n.t(key, { ns: app.namespace, ...options });
};

export default tApp;