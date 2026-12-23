import '../css/options.css';
import 'semantic-ui-css/semantic.min.js';
import browser from 'webextension-polyfill';
import { sendEvent, reportError } from './networking';
import { trackAchievement, ACHIEVEMENTS } from './achievements';
import {
  storageGetSync,
  storageSetSync,
  getMessage,
  localizeHtmlPage,
  FEATURES,
  updateRuntimeFeatures,
} from './util';
/// #if PLATFORM == 'CHROME' || PLATFORM == 'FIREFOX'
import { mountOptionalSites } from './optional-sites-ui';
/// #endif

let onboarding = true;

// Getters
const getMoreLanguagesPreference = () =>
  document
    .querySelector('input#moreLanguages')
    .value.split(/,/)
    .filter((lang) => lang.length > 0);

const getLessLanguagesPreference = () =>
  document
    .querySelector('input#lessLanguages')
    .value.split(/,/)
    .filter((lang) => lang.length > 0);

localizeHtmlPage();

$('#selectMoreLanguagesForm .ui.dropdown').dropdown({
  maxSelections: 3,
  direction: 'upward',
  message: {
    addResult: getMessage('semantic_ui_add_term'),
    count: getMessage('semantic_ui_selected_count'),
    maxSelections: getMessage('semantic_ui_no_more_than_tree'),
    noResults: getMessage('semantic_ui_not_found'),
  },
  onChange: function () {
    // document.getElementById('savePrefs').disabled = false;
  },
});

$('#selectLessLanguagesForm .ui.dropdown').dropdown({
  maxSelections: 3,
  direction: 'upward',
  message: {
    addResult: getMessage('semantic_ui_add_term'),
    count: getMessage('semantic_ui_selected_count'),
    maxSelections: getMessage('semantic_ui_no_more_than_tree'),
    noResults: getMessage('semantic_ui_not_found'),
  },
  onChange: function () {
    //    document.getElementById('savePrefs').disabled = false;
  },
});

document.querySelectorAll('#userSpeed .ui.menu > .item').forEach((element) =>
  element.addEventListener('click', (event) => {
    storageGetSync('userSettings').then((data) => {
      const userSettings = data.userSettings;
      userSettings.speed = element.getAttribute('data');
      storageSetSync({ userSettings: userSettings });
    });

    if (element.getAttribute('data') === 'fast') {
      var clicks = element.getAttribute('clicks') || 0;
      if (clicks > 3) {
        clicks = 0;
        element.style.display = 'none';
        element = element.parentElement.querySelector(
          '.item[data="immediately"]'
        );

        element.style.display = 'flex';
      }

      element.style.borderWidth = clicks + 'px';
      clicks++;
      element.setAttribute('clicks', clicks);
    } else {
      const fast = element.parentElement.querySelector(
        '.ui.menu > .item[data="fast"]'
      );
      fast.setAttribute('clicks', 0);
      fast.style.borderWidth = clicks + 'px';
    }

    element.parentElement
      .querySelectorAll('.ui.menu > .item')
      .forEach((item) => item.classList.remove('active'));
    element.classList.add('active');
  })
);

/// #if PLATFORM == 'CHROME'
document.body.style.minWidth = '620px';
/// #endif

storageGetSync('userSettings').then((settings) => {
  let userSettings = settings.userSettings || {};

  if (!userSettings.moreLanguages) {
    // This is user's first pass through the config.
    // Reveal settings step by step
    document
      .querySelectorAll(
        '#saveMoreLangPrefs, #saveLessLangPrefs, #saveUserSpeed'
      )
      .forEach((e) => e.classList.remove('hidden'));

    document.querySelector('.intro').classList.add('hidden');
    document
      .querySelector('#incompleteConfiguration')
      .classList.remove('hidden');

    return;
  }

  // User been here before. Load the config and let them tweak it
  onboarding = false;
  $('#selectMoreLanguagesForm .ui.dropdown').dropdown(
    'set exactly',
    userSettings.moreLanguages
  );

  $('#wantLessLanguages .ui.dropdown').dropdown(
    'set exactly',
    userSettings.lessLanguages
  );

  document
    .querySelectorAll(
      '#grantRightsToCollectStats, #wantLessLanguages, #userSpeed, #saveAllPrefs'
    )
    .forEach((e) => e.classList.remove('hidden'));

  if (userSettings.is_18) {
    document.querySelector(
      '#permissions_form input[name="user_is_18_plus"]'
    ).checked = true;
  }

  if (userSettings.is_18 && userSettings.collectStats) {
    document.querySelector(
      '#permissions_form input[name="collect_stats"]'
    ).checked = true;
  }

  // Set speed menu to the preconfigured value
  const speed = userSettings.speed || 'gentle';
  document
    .querySelectorAll('#userSpeed .ui.menu > .item')
    .forEach((element) => element.classList.remove('active'));
  document
    .querySelector('#userSpeed .ui.menu > .item[data="' + speed + '"]')
    .classList.add('active');

  if (speed === 'immediately') {
    document.querySelector(
      '#userSpeed .ui.menu > .item[data="fast"]'
    ).style.display = 'none';
    document.querySelector(
      '#userSpeed .ui.menu > .item[data="immediately"]'
    ).style.display = 'flex';
  }

  updatePermissionsState();

  showOptionalSites('options');
});

// Bind events
document
  .querySelector('#permissions_form')
  .addEventListener('change', updatePermissionsState);

document
  .getElementById('selectMoreLanguagesForm')
  .addEventListener('submit', saveMoreLangPrefs);

document
  .getElementById('selectLessLanguagesForm')
  .addEventListener('submit', saveLessLangPrefs);

document
  .getElementById('selectUserSpeed')
  .addEventListener('submit', saveUserSpeed);

document
  .getElementById('permissions_form')
  .addEventListener('submit', saveAllLangPrefs);

document.getElementById('learnMore').addEventListener('click', function () {
  window.open('http://hmara.info/', '_blank');
});

// A little extra in development,
// so engineers don't have to reinstall extension every time

if (process.env.NODE_ENV === 'development') {
  // Reset for dev mode
  document.getElementById('reset').classList.remove('hidden');
  const resetSettings = function () {
    browser.storage.sync.clear();
    browser.storage.local.clear();
    location.reload();
  };
  document
    .getElementById('resetSettings')
    .addEventListener('click', resetSettings);
}

// Functions

/**
 * Optional sites (DuckDuckGo, ...) are offered once the language setup is
 * complete: right after the onboarding, and on every later visit.
 * options.html#sites (toolbar icon, update badge) scrolls to the block.
 * @param {string} source - reported with the permission event
 */
let optionalSitesShown = false;
function showOptionalSites(source) {
  /// #if PLATFORM == 'CHROME' || PLATFORM == 'FIREFOX'
  if (optionalSitesShown) return;
  optionalSitesShown = true;
  const container = document.getElementById('optionalSites');
  updateRuntimeFeatures()
    .then(() => mountOptionalSites(container, { source }))
    .then(() => {
      if (location.hash !== '#sites' || container.classList.contains('hidden'))
        return;
      container.scrollIntoView({ block: 'start', behavior: 'smooth' });
      container.classList.add('highlight');
    })
    .catch((e) => reportError('Failed to show optional sites', e));
  /// #endif
}

// Sites where the extension offers to switch the UI language,
// for the onboarding summary
const LANGUAGE_SWITCH_SITES = {
  CT_GOOGLE_SEARCH: 'Google',
  CT_WIKIPEDIA: 'Wikipedia',
  CT_YOUTUBE: 'YouTube',
  CT_FACEBOOK: 'Facebook',
  CT_LINKEDIN: 'LinkedIn',
};

function updateLanguageSwitchSites() {
  const names = Object.keys(LANGUAGE_SWITCH_SITES)
    .filter((flag) => FEATURES[flag])
    .map((flag) => LANGUAGE_SWITCH_SITES[flag]);
  if (names.length === 0) return;
  document.getElementById('languageSwitchSites').textContent = names
    .join(', ')
    .replace(/, ([^,]+)$/, ' та $1');
}

function updatePermissionsState() {
  let is_18 = document.querySelector(
    '#permissions_form input[name="user_is_18_plus"]'
  ).checked;
  document.querySelector(
    '#permissions_form input[name="collect_stats"]'
  ).disabled = is_18 ? false : true;
}

function saveMoreLangPrefs(e) {
  e.preventDefault();
  const moreLanguagesPreference = getMoreLanguagesPreference();

  saveLangChoice().then(() => {
    document.getElementById('wantLessLanguages').classList.remove('hidden');
    document.getElementById('saveMoreLangPrefs').classList.add('hidden');

    document.getElementById('wantLessLanguages').scrollIntoView({
      block: 'start',
      inline: 'nearest',
      behavior: 'smooth',
    });
  });
}

function saveLessLangPrefs(e) {
  e.preventDefault();
  saveLangChoice().then(() => {
    document.getElementById('saveLessLangPrefs').classList.add('hidden');
    document.getElementById('userSpeed').classList.remove('hidden');

    document.getElementById('saveUserSpeed').scrollIntoView({
      block: 'start',
      inline: 'nearest',
      behavior: 'smooth',
    });
  });
}

function saveUserSpeed(e) {
  e.preventDefault();
  saveLangChoice().then(() => {
    document.getElementById('saveUserSpeed').classList.add('hidden');

    document
      .getElementById('grantRightsToCollectStats')
      .classList.remove('hidden');

    document.getElementById('saveAllPrefs').classList.remove('hidden');

    document.getElementById('saveAllPrefs').scrollIntoView({
      block: 'start',
      inline: 'nearest',
      behavior: 'smooth',
    });
  });
}

function saveAllLangPrefs(e) {
  e.preventDefault();

  saveLangChoice().then(() => {
    // First successful save. Congratulate the user
    if (onboarding) {
      const thankYouElement = document.getElementById(
        'onboardingPermissionFormSuccess'
      );
      updateLanguageSwitchSites();
      thankYouElement.classList.remove('hidden');
      showOptionalSites('onboarding');
      thankYouElement.scrollIntoView({
        block: 'start',
        inline: 'nearest',
        behavior: 'smooth',
      });
    } else {
      const btn = document.getElementById('saveAllPrefs');
      btn.value = 'Зміни збережено 👍';
      setTimeout(() => {
        btn.value = 'Зберегти';
      }, 2500);
    }
  });
}

async function saveLangChoice(e) {
  const moreLanguagesPreference = getMoreLanguagesPreference();
  const lessLanguagesPreference = getLessLanguagesPreference();
  const is_18 = document.querySelector(
    '#permissions_form input[name="user_is_18_plus"]'
  ).checked
    ? true
    : false;
  const collect_stats =
    is_18 &&
    document.querySelector('#permissions_form input[name="collect_stats"]')
      .checked
      ? true
      : false;

  if (!moreLanguagesPreference.length) {
    alert(getMessage('no_language_selected_err'));
    return Promise.reject();
  }

  return storageGetSync('userSettings')
    .then((data) => {
      const firstConfigSave = data.userSettings ? false : true;
      let isFullSave = false;
      try {
        isFullSave = document
          .querySelector('#saveUserSpeed')
          .classList.contains('hidden');
      } catch (e) {
        reportError('Could not define isFullSave', e);
      }

      const userSettings = data.userSettings || {};
      userSettings.moreLanguages = moreLanguagesPreference;
      userSettings.lessLanguages = lessLanguagesPreference;
      userSettings.is_18 = is_18;
      userSettings.collectStats = collect_stats;

      storageSetSync({ userSettings: userSettings }).then(() => {
        // The user completed language setup first time
        if (isFullSave) {
          // Always track a full save as an achievement,
          // but only display the badge during the onboarding
          const silent = !onboarding;
          trackAchievement('lng_choice', { silent });
        }
        sendEvent(
          'savedLanguageChoice',
          firstConfigSave ? { firstSave: true } : {}
        );
      });
    })
    .catch((e) => {
      console.log('There was an error saving the languages preference', e);
    });
}
