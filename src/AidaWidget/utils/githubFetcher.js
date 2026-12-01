/* src/AidaWidget/utils/githubFetcher.js */
// Client-side fetching of public GitHub directories. api.github.com and
// raw.githubusercontent.com both send permissive CORS headers, so public
// repos need no backend. Unauthenticated API calls are capped at 60/hour
// per IP; file bytes come from the raw CDN and do not count against it.

const API_BASE = 'https://api.github.com';
const encPath = (p) => p.split('/').map(encodeURIComponent).join('/');
const SKIP_DIRS = /(^|\/)(node_modules|\.git|dist|build|vendor|__pycache__|\.next|coverage)(\/|$)/i;

export const GITHUB_MAX_FILES = 100;
export const GITHUB_MAX_TOTAL_BYTES = 20 * 1024 * 1024;
export const GITHUB_MAX_FILE_BYTES = 2 * 1024 * 1024;
export const GITHUB_MAX_API_CALLS = 50;

/** Recognizes github.com repo, /tree/ and /blob/ URLs; null for anything else. */
export const parseGitHubUrl = (url) => {
    let u; try { u = new URL(url); } catch { return null; }
    if (!/^(www\.)?github\.com$/.test(u.hostname.toLowerCase())) return null;
    const s = u.pathname.split('/').filter(Boolean);
    if (s.length < 2 || (s[2] && s[2] !== 'tree' && s[2] !== 'blob')) return null;
    return { owner: s[0], repo: s[1].replace(/\.git$/, ''), rest: s.slice(3) };
};

/**
 * Fetches every file under a public GitHub directory (or one file for
 * /blob/ URLs) as { file, path } pairs shaped like the folder-upload flow,
 * so existing attachment handlers can be reused unchanged. Slashed branch
 * names are disambiguated by trying ref/path splits; the ref travels as a
 * query param so paths stay unambiguous.
 */
export const fetchGitHubFiles = async (target, { signal, onProgress } = {}) => {
    const { owner, repo, rest } = target;
    const repoBase = `/repos/${owner}/${repo}`;
    let apiCalls = 0;
    const apiGet = async (path) => {
        if (++apiCalls > GITHUB_MAX_API_CALLS) throw new Error('Directory too large to list within the GitHub API budget.');
        const res = await fetch(`${API_BASE}${path}`, { signal, headers: { Accept: 'application/vnd.github+json' } });
        if (!res.ok) {
            const error = new Error(
                res.status === 404 ? 'Not found on GitHub. Check the URL; private repositories cannot be read without a token.'
                    : res.status === 403 ? 'GitHub API rate limit reached (60 requests/hour without a token). Try again later.'
                        : `GitHub API error (HTTP ${res.status}).`);
            error.status = res.status;
            throw error;
        }
        return res.json();
    };

    // Resolve the git ref and in-repo path from the URL.
    const splits = rest.length
        ? rest.map((_, i) => ({ ref: rest.slice(0, i + 1).join('/'), path: rest.slice(i + 1).join('/') }))
        : [{ ref: null, path: '' }];
    let listing = null, resolved = null, lastError = null;
    for (const split of splits) {
        try {
            if (!split.ref) split.ref = (await apiGet(`${repoBase}`)).default_branch || 'main';
            const contentsPath = split.path ? `${repoBase}/contents/${encPath(split.path)}` : `${repoBase}/contents`;
            listing = await apiGet(`${contentsPath}?ref=${encodeURIComponent(split.ref)}`);
            resolved = split;
            break;
        } catch (err) {
            lastError = err;
            if (err.status === 403) throw err; // rate limited: other splits cannot help
        }
    }
    if (!resolved) throw lastError || new Error('Could not resolve that GitHub URL.');

    // Collect file entries with bounded recursion.
    const fileEntries = [], dirQueue = [];
    let totalBytes = 0, skipped = 0, truncated = false;
    const consider = (entry) => {
        if (entry.type === 'dir') { if (!SKIP_DIRS.test(entry.path)) dirQueue.push(entry.path); return; }
        if (entry.type !== 'file') return;
        if (fileEntries.length >= GITHUB_MAX_FILES || (entry.size || 0) > GITHUB_MAX_FILE_BYTES
            || totalBytes + (entry.size || 0) > GITHUB_MAX_TOTAL_BYTES) { skipped += 1; truncated = true; return; }
        totalBytes += entry.size || 0;
        fileEntries.push(entry);
    };
    if (Array.isArray(listing)) {
        listing.forEach(consider);
        while (dirQueue.length && fileEntries.length < GITHUB_MAX_FILES && totalBytes < GITHUB_MAX_TOTAL_BYTES && apiCalls < GITHUB_MAX_API_CALLS - 2) {
            const sub = await apiGet(`${repoBase}/contents/${encPath(dirQueue.shift())}?ref=${encodeURIComponent(resolved.ref)}`);
            if (Array.isArray(sub)) sub.forEach(consider);
        }
        if (dirQueue.length) truncated = true;
    } else {
        consider(listing);
    }

    // Download bytes from the raw CDN (not rate-limited, any file size).
    const files = [];
    for (let i = 0; i < fileEntries.length; i++) {
        onProgress?.(`Fetching file ${i + 1} of ${fileEntries.length}...`);
        const entry = fileEntries[i];
        try {
            const res = await fetch(entry.download_url
                || `https://raw.githubusercontent.com/${owner}/${repo}/${encodeURIComponent(resolved.ref)}/${encPath(entry.path)}`, { signal });
            if (!res.ok) { skipped += 1; continue; }
            const blob = await res.blob();
            // Paths are prefixed with owner/repo so attachments read as
            // "BitSavvy-Solutions/AIDA-widget/src/index.js"; the File's own
            // name stays the bare basename for images, PDFs and downloads.
            files.push({
                path: `${owner}/${repo}/${entry.path}`,
                file: new File([blob], entry.path.split('/').pop(), { type: blob.type || 'application/octet-stream' }),
            });
        } catch (err) {
            if (err?.name === 'AbortError') throw err;
            skipped += 1;
        }
    }
    return { files, ref: resolved.ref, stats: { fetched: files.length, skipped, truncated } };
};