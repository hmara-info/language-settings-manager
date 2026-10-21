/**
 * Registry of websites with optional permissions.
 *
 * These sites require explicit user permission before the extension can access them.
 * Permission is requested via browser-native dialogs when the user first visits the site.
 *
 * To add a new optional site:
 * 1. Add an entry here with id, name, patterns, featureFlag, and description
 * 2. Add the URL patterns to optional_host_permissions (Chrome v3) or optional_permissions (Firefox/Safari v2) in manifests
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
  // Future optional sites can be added here, e.g.:
  // bing: {
  //   id: 'bing',
  //   name: 'Bing',
  //   patterns: ['https://www.bing.com/*'],
  //   featureFlag: 'CT_BING',
  //   description: 'Filter search results by language on Bing',
  // },
};
