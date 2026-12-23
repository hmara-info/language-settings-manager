/// #if PLATFORM != 'SAFARI-IOS'
import browser from 'webextension-polyfill';
/// #endif

/**
 * Registry of websites with optional permissions.
 *
 * These sites are declared in optional_host_permissions (Chrome) /
 * optional_permissions (Firefox), so adding one never prompts on update.
 * The user enables a site from the options page or by clicking the toolbar
 * icon while on that site; the content script is then registered dynamically.
 *
 * To add a new optional site:
 * 1. Add an entry here with name, patterns, featureFlag, and description
 * 2. Add the URL patterns to optional_host_permissions (Chrome) or
 *    optional_permissions (Firefox) in the manifests
 * 3. Create the content handler in src/js/content/ and add to routing.js
 */
export const OPTIONAL_SITES = {
  duckduckgo: {
    id: 'duckduckgo',
    name: 'DuckDuckGo',
    patterns: ['https://duckduckgo.com/*', 'https://*.duckduckgo.com/*'],
    featureFlag: 'CT_DUCKDUCKGO',
    description: 'Фільтрувати результати пошуку за мовою на DuckDuckGo',
  },
};

/**
 * Which of a site's patterns are currently granted. A site can be partially
 * granted: Chrome's extensions menu ("Allow" on a host access request) grants
 * only the top origin of the tab, e.g. https://duckduckgo.com/* without
 * https://*.duckduckgo.com/*.
 * @param {string} siteId - The site identifier from OPTIONAL_SITES
 * @returns {Promise<string[]>}
 */
async function grantedPatterns(siteId) {
  const site = OPTIONAL_SITES[siteId];
  if (!site) return [];

  const granted = [];
  for (const pattern of site.patterns) {
    try {
      if (await browser.permissions.contains({ origins: [pattern] })) {
        granted.push(pattern);
      }
    } catch (e) {
      console.error(`Error checking permission for ${siteId}:`, e);
    }
  }
  return granted;
}

/**
 * Check if we have permission for an optional site, i.e. any of its patterns
 * @param {string} siteId - The site identifier from OPTIONAL_SITES
 * @returns {Promise<boolean>} - Whether permission is granted
 */
export async function hasPermission(siteId) {
  return (await grantedPatterns(siteId)).length > 0;
}

/**
 * Request permission for an optional site.
 * Must be called synchronously from a user gesture handler (a click on the
 * options page or on the toolbar icon). Do not `await` anything before calling
 * it: Firefox drops the gesture as soon as the handler yields.
 * @param {string} siteId - The site identifier from OPTIONAL_SITES
 * @returns {Promise<boolean>} - Whether permission was granted
 */
export function requestPermission(siteId) {
  const site = OPTIONAL_SITES[siteId];
  if (!site) return Promise.resolve(false);

  return browser.permissions
    .request({
      origins: site.patterns,
    })
    .catch((e) => {
      console.error(`Error requesting permission for ${siteId}:`, e);
      return false;
    });
}

/**
 * Revoke permission for an optional site
 * @param {string} siteId - The site identifier from OPTIONAL_SITES
 * @returns {Promise<boolean>} - Whether permission was successfully removed
 */
export async function revokePermission(siteId) {
  const origins = await grantedPatterns(siteId);
  if (origins.length === 0) return true;

  try {
    return await browser.permissions.remove({ origins });
  } catch (e) {
    console.error(`Error revoking permission for ${siteId}:`, e);
    return false;
  }
}

/**
 * Check if a URL matches any optional site patterns
 * @param {string} url - The URL to check
 * @returns {string|null} - The site ID if matched, null otherwise
 */
export function matchOptionalSite(url) {
  if (!url) return null;
  for (const [siteId, site] of Object.entries(OPTIONAL_SITES)) {
    const matches = site.patterns.some((pattern) => {
      // Convert match pattern to regex: escape regex specials, then `*` -> `.*`
      const regexPattern = pattern
        .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
        .replace(/\*/g, '.*');
      return new RegExp(`^${regexPattern}$`).test(url);
    });
    if (matches) {
      return siteId;
    }
  }
  return null;
}

/**
 * Which optional sites match the granted permissions of an origin set.
 * Used to map permissions.onAdded / onRemoved events back to site ids.
 * @param {string[]} origins
 * @returns {string[]} site ids
 */
export function sitesForOrigins(origins) {
  if (!origins) return [];
  // Origins may be any pattern the browser granted (e.g. only the top origin),
  // so match them against the site patterns instead of comparing strings.
  const sites = origins
    .map((origin) => matchOptionalSite(origin.replace(/\*$/, '')))
    .filter(Boolean);
  return [...new Set(sites)];
}
