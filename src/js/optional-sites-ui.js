/// #if PLATFORM == 'CHROME' || PLATFORM == 'FIREFOX'
import browser from 'webextension-polyfill';
import { sendEvent } from './networking';
import { FEATURES } from './util';
import {
  OPTIONAL_SITES,
  hasPermission,
  requestPermission,
  revokePermission,
} from './permissions';

/**
 * Optional sites block: one toggle per site, applied immediately (no "Save").
 * Can be mounted into any element; `container` must hold a `.optional-sites-list`
 * element and is revealed only when there is at least one site to show.
 * Re-renders when permissions change elsewhere (toolbar icon, extensions menu).
 * @param {HTMLElement} container
 * @param {{source: string}} options - `source` is reported with the
 *   optionalSitePermission event, e.g. 'onboarding' or 'options'
 */
export function mountOptionalSites(container, { source }) {
  const render = () => renderSites(container, source);
  browser.permissions.onAdded.addListener(render);
  browser.permissions.onRemoved.addListener(render);
  return render();
}

/**
 * Optional sites enabled by feature flags
 * @returns {object[]} entries of OPTIONAL_SITES
 */
export function availableOptionalSites() {
  return Object.values(OPTIONAL_SITES).filter(
    (site) => FEATURES[site.featureFlag]
  );
}

async function renderSites(container, source) {
  const sites = availableOptionalSites();
  if (sites.length === 0) return;

  const granted = await Promise.all(
    sites.map((site) => hasPermission(site.id))
  );

  const list = container.querySelector('.optional-sites-list');
  list.innerHTML = '';
  sites.forEach((site, i) => {
    const item = document.createElement('li');
    item.innerHTML = `
      <label class="site-toggle">
        <input type="checkbox" name="site" value="${site.id}" />
        <span class="site-name"></span>
        <span class="site-description"></span>
      </label>`;
    const checkbox = item.querySelector('input');
    checkbox.checked = granted[i];
    item.querySelector('.site-name').textContent = site.name;
    item.querySelector('.site-description').textContent = site.description;
    // `click`, not `change`: Firefox only accepts permissions.request()
    // from a handler of a direct user input event
    checkbox.addEventListener('click', (e) => toggleSite(e.target, source));
    list.appendChild(item);
  });

  container.classList.remove('hidden');
}

function toggleSite(checkbox, source) {
  const siteId = checkbox.value;

  if (checkbox.checked) {
    // Must be called synchronously from the click handler
    requestPermission(siteId).then((granted) => {
      checkbox.checked = granted;
      sendEvent('optionalSitePermission', { siteId, granted, src: source });
    });
  } else {
    revokePermission(siteId).then((removed) => {
      checkbox.checked = !removed;
      sendEvent('optionalSitePermission', {
        siteId,
        granted: !removed,
        src: source,
      });
    });
  }
}
/// #endif
