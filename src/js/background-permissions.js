/// #if PLATFORM == 'CHROME' || PLATFORM == 'FIREFOX'
import browser from 'webextension-polyfill';
import { OPTIONAL_SITES } from './optional-sites';
import { hasPermission } from './permissions';

// Firefox (Manifest V2): contentScripts.register() handles are not persisted,
// so we keep them here and re-register on every startup.
// Chrome (Manifest V3): scripting.registerContentScripts() persists across
// sessions, so the registry itself is the source of truth. Nothing is kept in
// memory, as the service worker restarts and would forget it anyway.
const registeredScriptHandles = new Map();

// A grant from the toolbar icon triggers registration twice at once (directly
// and via permissions.onAdded); share the in-flight promise instead of racing.
const inflight = new Map();

const scriptId = (siteId) => `optional-${siteId}`;

async function isRegistered(siteId) {
  /// #if PLATFORM == 'CHROME'
  const scripts = await browser.scripting.getRegisteredContentScripts({
    ids: [scriptId(siteId)],
  });
  return scripts.length > 0;
  /// #else
  return registeredScriptHandles.has(siteId);
  /// #endif
}

/**
 * Register the content script for an optional site after its host permission
 * has been granted.
 * @param {string} siteId - key in OPTIONAL_SITES
 */
export function registerOptionalContentScript(siteId) {
  const site = OPTIONAL_SITES[siteId];
  if (!site) {
    console.warn(`Unknown optional site: ${siteId}`);
    return Promise.resolve();
  }

  if (!inflight.has(siteId)) {
    inflight.set(
      siteId,
      doRegister(siteId, site).finally(() => inflight.delete(siteId))
    );
  }
  return inflight.get(siteId);
}

async function doRegister(siteId, site) {
  if (await isRegistered(siteId)) {
    console.log(`Content script for ${siteId} already registered`);
    return;
  }

  /// #if PLATFORM == 'CHROME'
  await browser.scripting.registerContentScripts([
    {
      id: scriptId(siteId),
      matches: site.patterns,
      js: ['content.bundle.js'],
      runAt: 'document_start',
    },
  ]);
  /// #else
  const handle = await browser.contentScripts.register({
    matches: site.patterns,
    js: [{ file: 'content.bundle.js' }],
    runAt: 'document_start',
  });
  registeredScriptHandles.set(siteId, handle);
  /// #endif
  console.log(`Registered content script for ${siteId}`);
}

/**
 * Unregister the content script for an optional site when its permission is
 * revoked.
 * @param {string} siteId - key in OPTIONAL_SITES
 */
export async function unregisterOptionalContentScript(siteId) {
  if (!(await isRegistered(siteId))) {
    return;
  }

  /// #if PLATFORM == 'CHROME'
  await browser.scripting.unregisterContentScripts({
    ids: [scriptId(siteId)],
  });
  /// #else
  await registeredScriptHandles.get(siteId).unregister();
  registeredScriptHandles.delete(siteId);
  /// #endif
  console.log(`Unregistered content script for ${siteId}`);
}

/**
 * Bring content script registrations in line with granted permissions.
 * Runs on startup and after install/update, so a permission that is still
 * granted after an update (e.g. 0.2.3 -> 0.2.4, where DuckDuckGo moved from
 * required to optional) gets its content script back.
 */
export async function syncOptionalSites() {
  for (const siteId of Object.keys(OPTIONAL_SITES)) {
    if (await hasPermission(siteId)) {
      await registerOptionalContentScript(siteId);
    } else {
      await unregisterOptionalContentScript(siteId);
    }
  }
}
/// #endif
