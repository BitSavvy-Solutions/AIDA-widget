/* src/AidaWidget/utils/fileUtils.js */

export const MAX_PDF_BYTES = 20 * 1024 * 1024;

export const IMAGE_FILE_PATTERN = /\.(png|jpe?g|gif|webp|bmp|svg)$/i;

export const VIDEO_FILE_PATTERN = /\.(mp4|m4v|mov|webm|mkv|avi|mpg|mpeg|3gp|ts|flv|wmv)$/i;

export const AUDIO_FILE_PATTERN = /\.(mp3|wav|m4a|aac|ogg|oga|opus|flac|wma|aif|aiff|amr|caf|webm)$/i;

export const TEXT_MIME_TYPES = /^text\//;

export const TEXT_EXTENSIONS = [
  '.md', '.json', '.yml', '.yaml', '.ini', '.log', '.env', '.py', '.js', '.jsx',
  '.ts', '.tsx', '.html', '.css', '.scss', '.sh', '.bat', '.ps1', '.xml', '.csv',
  '.java', '.c', '.cpp', '.h', '.cs', '.go', '.rb', '.php', '.sql', '.txt',
  // iOS Development Files
  '.swift', '.m', '.mm', '.pch',
  '.xib', '.storyboard',
  '.pbxproj', '.plist', '.entitlements', '.xcconfig',
  '.strings', '.stringsdict',
  '.podspec', '.podfile', '.lock', '.xcscheme',
  // Frontend frameworks
  '.vue',
];

export const TEXT_EXTS = new Set(TEXT_EXTENSIONS);

export const isImageFile = (file) =>
  file?.type.startsWith('image/') || IMAGE_FILE_PATTERN.test(file?.name);

export const isPdfFile = (file) =>
  file?.type === 'application/pdf' || /\.pdf$/i.test(file?.name);

export const isVideoFile = (file) =>
  Boolean(file) && (file.type?.startsWith('video/') || VIDEO_FILE_PATTERN.test(file.name || ''));

export const isAudioFile = (file) =>
  Boolean(file) && (file.type?.startsWith('audio/') || AUDIO_FILE_PATTERN.test(file.name || ''));

/**
 * Formats the transcription endpoint accepts as-is. Anything else that is
 * still an audio file (iOS voice memo AAC, OGG, FLAC, ...) is converted
 * to mp3 on-device with FFmpeg before it is uploaded.
 */
export const SERVER_AUDIO_EXTENSIONS = new Set([
  '.mp3', '.wav', '.m4a', '.mpeg', '.mpga', '.mp4', '.webm',
]);

export const isServerSupportedAudio = (file) => {
  if (!file) return false;
  const match = /\.([A-Za-z0-9]{1,5})$/.exec(file.name || '');
  return SERVER_AUDIO_EXTENSIONS.has(match ? match[0].toLowerCase() : '');
};

export const isKnownTextFile = (file) => {
  if (!file || !file.name) return false;
  if (TEXT_MIME_TYPES.test(file.type)) return true;
  const extensionIndex = file.name.lastIndexOf('.');
  if (extensionIndex === -1) return false;
  const extension = file.name.slice(extensionIndex).toLowerCase();
  return TEXT_EXTS.has(extension);
};

/** Accept string for the hidden text-file input in AttachmentModal. */
export const getTextFileAccept = () =>
  `text/*,${TEXT_EXTENSIONS.join(',')}`;