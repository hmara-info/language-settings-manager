/// #if PLATFORM != 'SAFARI-IOS'
import browser from 'webextension-polyfill';
/// #endif
import { OPTIONAL_SITES } from './optional-sites';

/**
 * Check if we have permission for an optional site
 * @param {string} siteId - The site identifier from OPTIONAL_SITES
 * @returns {Promise<boolean>} - Whether permission is granted
 */
export async function hasPermission(siteId) {
  const site = OPTIONAL_SITES[siteId];
  if (!site) return false;

  try {
    return await browser.permissions.contains({
      origins: site.patterns,
    });
  } catch (e) {
    console.error(`Error checking permission for ${siteId}:`, e);
    return false;
  }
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
  const site = OPTIONAL_SITES[siteId];
  if (!site) return false;

  try {
    return await browser.permissions.remove({
      origins: site.patterns,
    });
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
  return Object.keys(OPTIONAL_SITES).filter((siteId) =>
    OPTIONAL_SITES[siteId].patterns.some((p) => origins.includes(p))
  );
}
