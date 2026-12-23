import { sendEvent, reportError, updateLocalFeatures } from './networking';
import {
  storageGet,
  storageSet,
  storageGetSync,
  FEATURES,
  updateRuntimeFeatures,
} from './util';
import browser from 'webextension-polyfill';
import setupGoogleRewrite from './google-rewrite';
import {
  getGoogleUILangugagesRequest,
  setGoogleUILangugagesRequest,
} from './content/shared/google-ui-languages';
import { trackAchievement } from './achievements';
/// #if PLATFORM == 'CHROME' || PLATFORM == 'FIREFOX'
import {
  OPTIONAL_SITES,
  hasPermission,
  requestPermission,
  matchOptionalSite,
  sitesForOrigins,
} from './permissions';
import {
  registerOptionalContentScript,
  unregisterOptionalContentScript,
  syncOptionalSites,
} from './background-permissions';

// Sync cache of granted optional sites so the icon-click handler can decide
// without awaiting (Firefox drops the user gesture on yield).
const knownGrantedOptionalSites = new Set();
/// #endif

browser.runtime.onInstalled.addListener(function (details) {
  // This needs to be the same for Chrome, FF and everybody else
  sendEvent(`installed: ${details.reason}`);

  /// #if PLATFORM == 'SAFARI' || PLATFORM == 'SAFARI-IOS'
  // Open options page on first install so user can configure the extension
  if (details.reason === 'install') {
    browser.runtime.openOptionsPage();
  }
  /// #endif

  /// #if PLATFORM == 'CHROME' || PLATFORM == 'FIREFOX'
  // Registration is handled by setupOptionalSites() on every startup; here we
  // only badge the icon for newly introduced optional sites.
  if (details.reason === 'update') {
    announceNewOptionalSites().catch((e) =>
      reportError('Failed to announce optional sites on update', e)
    );
  }
  /// #endif
});

/// #if PLATFORM == 'CHROME'
browser.action.onClicked.addListener((tab) => {
  // Synchronous first: the click is the gesture permissions.request() needs
  const consumed = requestOptionalSiteForTab(tab);
  openOptionsAfterBadge(browser.action, consumed);
});
/// #endif

/// #if PLATFORM == 'CHROME'
// Registered at the top level, so that the navigation waking up the service
// worker is not missed.
browser.tabs.onUpdated.addListener((tabId, changeInfo) => {
  // 'loading' fires several times per navigation, and Chrome rate-limits
  // repeated requests; 'complete' fires once, after the new origin committed.
  if (changeInfo.status === 'complete') {
    addHostAccessRequests(tabId);
  }
});
/// #endif

/// #if PLATFORM == 'FIREFOX'
browser.browserAction.onClicked.addListener((tab) => {
  const consumed = requestOptionalSiteForTab(tab);
  openOptionsAfterBadge(browser.browserAction, consumed);
});
/// #endif

/// #if PLATFORM == 'SAFARI' || PLATFORM == 'SAFARI-IOS'
browser.browserAction.onClicked.addListener(() => {
  browser.runtime.openOptionsPage();
});
/// #endif

if (process.env.NODE_ENV === 'development') {
  // Configuration override in development goes here
  // chrome.storage.local.set({});
  /// #if PLATFORM == 'CHROME'
  if (chrome.declarativeNetRequest.onRuleMatchedDebug) {
    chrome.declarativeNetRequest.onRuleMatchedDebug.addListener((e) => {
      console.log(`Rewriting ${e.request.url} with 'lr'`);
    });
  }
  /// #endif
}

updateLocalFeatures()
  .then(() => updateRuntimeFeatures())
  .catch(() => {
    // On error keep the existing features in tact.
    // This will fall back to the hardcoded feature set on browser restart
  })
  .then(() => {
    setupMessaging();

    /// #if PLATFORM == 'CHROME' || PLATFORM == 'FIREFOX'
    setupOptionalSites();
    /// #endif

    /// #if PLATFORM != 'SAFARI' && PLATFORM != 'SAFARI-IOS'
    // Notifications API is not available on Safari at the moment
    if (FEATURES.NOTIFICATIONS) {
      setupNotifications();
      checkConfigured();
    }
    /// #endif
  })
  .catch((e) => {
    reportError('background.js', e);
  });

function setupMessaging() {
  // Incoming messages
  browser.runtime.onMessage.addListener((request, sender) => {
    try {
      switch (request.type) {
        case 'content':
          return handleContentRequest(request, sender);

        default:
          reportError(
            `-> background messages from '${request.src}' of type '${request.type}' are not supported`
          );
      }
    } catch (e) {
      reportError(
        `-> background message from ${request.src} type '${request.type}': error in handler`,
        e
      );
    }
    return false;
  });
}

function handleContentRequest(request, sender) {
  switch (request.subtype) {
    case 'MsgGetGoogleAccountLanguages':
      return getGoogleUILangugagesRequest();

    case 'MsgSetGoogleAccountLanguages':
      return setGoogleUILangugagesRequest(request.languages);

    case 'MsgReportError':
      return reportError(request.desc, request.errorData);

    case 'MsgAchievementUnlocked':
      return trackAchievement(request.acKey, request.options);

    default:
      reportError(
        `-> background messages from content '${request.type}' of subtype '${request.subtype}' are not supported`
      );
  }
}

function setupNotifications() {
  try {
    browser.notifications.onClicked.addListener(function (notifId) {
      if (notifId === 'PleaseSetUp') {
        browser.runtime.openOptionsPage();
      }
    });

    /// #if PLATFORM != 'FIREFOX'
    // Firefox doesn't support buttons
    browser.notifications.onButtonClicked.addListener(
      function (notifId, btnIdx) {
        if (notifId === 'PleaseSetUp') {
          browser.runtime.openOptionsPage();
        }
      }
    );
    /// #endif
  } catch (e) {
    reportError('Failed to set up notification events', e);
  }
}

function checkConfigured() {
  storageGetSync('userSettings').then(async (data) => {
    if (data.userSettings) {
      return;
    }

    console.log('User settings not found. Setting up notification');

    try {
      browser.notifications.create('PleaseSetUp', {
        title: 'Лагідна Українізація',
        message:
          'Вкажіть, які мови ви хочете бачити більше в Інтернет, будь ласка. Натисніть на це повідомлення',
        iconUrl: '/icon-128.png',
        type: 'basic',
        /// #if PLATFORM != 'FIREFOX'
        // Firefox doesn't support buttons
        buttons: [
          {
            title: 'Перейти до налаштуваннь',
          },
        ],
        /// #endif
      });
    } catch (e) {
      reportError('Failed to create notification', e);
    }
  });
}

/// #if PLATFORM == 'CHROME' || PLATFORM == 'FIREFOX'
/**
 * Optional sites (DuckDuckGo, ...) are declared as optional host permissions,
 * so adding one never prompts on update. The user enables a site either from
 * the options page or by clicking the toolbar icon while on that site.
 * Permission changes from any of these places end up here, where the content
 * script gets (un)registered.
 */
function setupOptionalSites() {
  browser.permissions.onAdded.addListener((permissions) => {
    sitesForOrigins(permissions.origins).forEach((siteId) => {
      knownGrantedOptionalSites.add(siteId);
      registerOptionalContentScript(siteId).catch((e) =>
        reportError(`Failed to register content script for ${siteId}`, e)
      );
    });
  });

  browser.permissions.onRemoved.addListener((permissions) => {
    sitesForOrigins(permissions.origins).forEach(async (siteId) => {
      // Only part of the site's patterns may have been revoked
      if (await hasPermission(siteId)) return;
      knownGrantedOptionalSites.delete(siteId);
      unregisterOptionalContentScript(siteId).catch((e) =>
        reportError(`Failed to unregister content script for ${siteId}`, e)
      );
    });
  });

  syncOptionalSites()
    .then(() => refreshKnownGrantedOptionalSites())
    .catch((e) => {
      reportError('Failed to initialize optional sites', e);
    });
}

async function refreshKnownGrantedOptionalSites() {
  for (const siteId of Object.keys(OPTIONAL_SITES)) {
    if (await hasPermission(siteId)) {
      knownGrantedOptionalSites.add(siteId);
    } else {
      knownGrantedOptionalSites.delete(siteId);
    }
  }
}

/**
 * Toolbar icon clicked while on an optional site: ask for access right away.
 * `activeTab` makes tab.url visible here without any extra permission, and the
 * click is the user gesture permissions.request() needs, so this must stay
 * synchronous up to the request.
 * @returns {boolean} true when the click was consumed by a permission request
 */
function requestOptionalSiteForTab(tab) {
  const siteId = matchOptionalSite(tab && tab.url);
  if (!siteId || !FEATURES[OPTIONAL_SITES[siteId].featureFlag]) {
    return false;
  }
  // Already granted: let the caller open options instead of re-requesting
  // and reloading the tab.
  if (knownGrantedOptionalSites.has(siteId)) {
    return false;
  }

  requestPermission(siteId)
    .then((granted) => {
      sendEvent('optionalSitePermission', { siteId, granted, src: 'icon' });
      if (!granted) {
        return openOptions('#sites');
      }
      knownGrantedOptionalSites.add(siteId);
      // onAdded registers the content script; reload so it runs on this page
      return registerOptionalContentScript(siteId).then(() =>
        browser.tabs.reload(tab.id)
      );
    })
    .catch((e) => reportError(`Permission request for ${siteId} failed`, e));
  return true;
}

/// #if PLATFORM == 'CHROME'
/**
 * Offer optional sites through Chrome's extensions menu (Chrome 133+): an
 * "Allow" entry next to the puzzle piece, shown only while the tab is on a URL
 * matching the pattern. No user gesture and no extra permission needed, as the
 * tab URL is never read here: Chrome does the matching. The request is cleared
 * on cross-origin navigation, hence it is re-added on every page load.
 * On sites the extension already has access to (Google, ...) Chrome rejects
 * the call; that is expected and ignored.
 * A click on "Allow" grants the tab's top origin and fires permissions.onAdded,
 * which registers the content script.
 * Without the new extensions menu Chrome silently ignores the request.
 */
async function addHostAccessRequests(tabId) {
  if (!FEATURES.HOST_ACCESS_REQUEST) return;
  if (!chrome.permissions.addHostAccessRequest) return;

  for (const siteId of Object.keys(OPTIONAL_SITES)) {
    const site = OPTIONAL_SITES[siteId];
    if (!FEATURES[site.featureFlag]) continue;
    if (await hasPermission(siteId)) continue;

    // Wildcard subdomain patterns also match the bare domain
    const pattern =
      site.patterns.find((p) => p.includes('://*.')) || site.patterns[0];
    chrome.permissions
      .addHostAccessRequest({ tabId, pattern })
      .catch((e) =>
        console.warn(`Host access request for ${siteId} failed`, e)
      );
  }
}
/// #endif

/**
 * Toolbar icon click not consumed by a permission request: open options.
 * While the update badge is on, land on the optional sites block it announces.
 * The badge is cleared either way.
 */
function openOptionsAfterBadge(action, consumed) {
  action
    .getBadgeText({})
    .catch(() => '')
    .then((badge) => {
      action.setBadgeText({ text: '' });
      if (!consumed) return openOptions(badge ? '#sites' : '');
    })
    .catch((e) => reportError('Failed to open options from the icon', e));
}

/**
 * openOptionsPage() cannot take a fragment, so a deep link opens a tab.
 * @param {string} hash - e.g. '#sites', or '' for the plain options page
 */
function openOptions(hash = '') {
  /// #if PLATFORM == 'FIREFOX'
  if (navigator.userAgent.toLowerCase().includes('android')) {
    // Firefox Android has a bug in openOptionsPage()
    // create a tab instead
    // https://bugzilla.mozilla.org/show_bug.cgi?id=1795449
    hash = hash || '#';
  }
  /// #endif
  if (!hash) return browser.runtime.openOptionsPage();
  return browser.tabs.create({
    url: browser.runtime.getURL('options.html' + hash),
  });
}

/**
 * After an update that brought new optional sites, put a badge on the icon
 * once per site. No notifications: they are unreliable for this on Firefox,
 * missing on Android and Safari, and far too loud for an opt-in feature.
 */
async function announceNewOptionalSites() {
  const { announcedOptionalSites = [] } = await storageGet(
    'announcedOptionalSites'
  );
  const fresh = [];
  for (const siteId of Object.keys(OPTIONAL_SITES)) {
    if (announcedOptionalSites.includes(siteId)) continue;
    if (!FEATURES[OPTIONAL_SITES[siteId].featureFlag]) continue;
    if (await hasPermission(siteId)) continue;
    fresh.push(siteId);
  }
  if (fresh.length === 0) return;

  const action = browser.action || browser.browserAction;
  await action.setBadgeBackgroundColor({ color: '#009393' });
  await action.setBadgeText({ text: String(fresh.length) });
  await storageSet({
    announcedOptionalSites: [...announcedOptionalSites, ...fresh],
  });
}
/// #endif
