/* src/AidaWidget/i18n/config.js */

/**
 * App registry for the Universal Language Service.
 *
 * Each product that reuses this translation layer registers itself here with:
 *   - namespace: the i18next namespace holding this product's strings
 *   - fallbacks: namespaces to try (in order) when a key is missing here
 *
 * Adding a new product = one line here + one JSON file per language under
 * locales/<lang>/<namespace>.json. Nothing else changes.
 */
export const APPS = {
    AIDA: { namespace: 'aida', fallbacks: ['common'] },
    // Future products register here, e.g.:
    // AIDA_DEEPMASK: { namespace: 'aida-deepmask', fallbacks: ['aida', 'common'] },
  };
  
  export const DEFAULT_APP = 'AIDA';
  
  export const resolveApp = (appName) => APPS[appName] || APPS[DEFAULT_APP];