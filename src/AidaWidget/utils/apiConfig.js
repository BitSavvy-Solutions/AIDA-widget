/* src/AidaWidget/utils/apiConfig.js */
// Centralizes API configuration; endpoints switch on deployment environment.

const isProdEnvironment =
  window.location.hostname === 'beta-aitut.iverse.space' ||
  window.location.hostname === 'aida.iverse.space';

const agentHost = isProdEnvironment
  ? 'https://aida-agentbackend-prod.graydune-dda4d1ba.canadaeast.azurecontainerapps.io/api'
  : 'https://aida-agentbackend-dev.graydune-dda4d1ba.canadaeast.azurecontainerapps.io/api';

export const CHAT_URL = `${agentHost}/iverse_agent`;
export const TRANSCRIPTION_URL = `${agentHost}/transcribe_audio`;
export const SCRAPE_URL = `${agentHost}/scrape_url_to_markdown`;
export const MODELS_URL = `${agentHost}/models`;

// Beta credits host/key are placeholders until the beta Functions app exists.
export const CREDITS_API_HOST = 'https://aitutfunc.azurewebsites.net';
export const CREDITS_API_KEY = 'dlkgVHOPghXdpOeE9SgyYe0r6nN3AjuEowskmJsDDhrBAzFuSlPb7g==';