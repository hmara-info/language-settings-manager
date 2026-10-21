# Plan: optional site permissions (0.2.4+)

Written 2026-10-21. Picks up the work stalled since the 31 Jan 2026 commit
`9178331 duckduckgo optional permissions proggress`.

## Where things stand

| Channel | Version | Note |
|---|---|---|
| Chrome prod (`eipobogihmlkhppcgkcgcocccpcjcegj`, ~30k users) | 0.1.9.1 | Same code as v0.1.9. Held back on purpose. |
| Chrome QA (`kbigminlcdmikfhdkfjcmocnjhkikhpp`, ~2k users) | 0.2.3 | Uploaded by hand, so the " - QA version" name suffix is missing. |
| Firefox (AMO) | 0.2.3 | |
| Safari macOS / iOS | unknown | Last macOS archive 2026-01-17. |

**The problem.** 0.2.3 added DuckDuckGo to the *required* host permissions. On update,
Chrome disables the extension and asks the user to approve the new site. QA lost 50-70
of 2300 users; prod was projected to lose ~1200 of 31000, so prod was never promoted.
The 31 Jan fix added `webNavigation` (Chrome warns "Read your browsing history"), which
is a worse prompt than the one it removes. Work stopped there.

**The fix.** Chrome and Firefox only prompt on update for *required* permissions.
Permissions declared as optional never prompt on update; they prompt only at runtime,
from a user click, and only for that one site. So:

- Core sites (Google, YouTube, Wikipedia, hmara.info) stay required. All users have
  already granted them, so they never prompt again.
- Every new target (DuckDuckGo now, Brave Search next, ...) goes into
  `optional_host_permissions` only. Adding entries there is free on update.

Result: prod goes 0.1.9.1 -> 0.2.4 with no prompt and no disable. Every later release
that adds a site is also free. Cost: new sites are opt-in instead of on by default.

## 0.2.4 — make DuckDuckGo optional

Start from `origin/main` (v0.2.3). Rebase `9178331` on top of it, then trim:

### Manifests
- [x] Chrome: move DuckDuckGo from `host_permissions` to `optional_host_permissions`.
      Remove the static DuckDuckGo entry from `content_scripts` (Chrome treats its
      `matches` as required permissions). Add `scripting` and `activeTab`
      to `permissions` (neither carries a warning). Do **not** add `webNavigation`.
- [x] Firefox (MV2): move DuckDuckGo from `permissions` to `optional_permissions`.
      Remove the static DuckDuckGo `content_scripts` entry. Add `activeTab`.
      Do not add `webNavigation`.
- [x] Safari / Safari iOS: left as in 0.2.3. Safari asks per site on first visit
      natively and never disables the extension.
- [x] Dev builds (`npm run dev`) promote optional host permissions to required in
      the generated manifest, because an unpacked extension has no way to grant
      them (Puppeteer cannot click the native prompt). Content scripts still go
      through the dynamic registration path. Production manifests are untouched.

Note: `declarativeContent` was dropped in favour of `activeTab`. `SetIcon` is
unreliable from an MV3 service worker and Firefox has no equivalent; `activeTab`
is warning-free on both browsers and gives the icon-click handler the tab URL,
which is all that flow needs.

### Background
- [x] `optional-sites.js` is the registry (id, name, patterns, featureFlag,
      description). Brave and others get added here later.
- [x] `permissions.js`: `hasPermission`, `requestPermission` (sync up to the
      request, no `await` before it: Firefox drops the gesture), `revokePermission`,
      `matchOptionalSite`, `sitesForOrigins`.
- [x] `background-permissions.js`: Chrome `scripting.registerContentScripts`
      (persists across sessions, `getRegisteredContentScripts()` is the source of
      truth, nothing in memory), Firefox `contentScripts.register` (handles kept,
      re-registered on startup). `syncOptionalSites()` reconciles registrations
      with granted permissions on startup and on update.
- [x] Notification-based prompt, `webNavigation` listener and `pendingPermissions`
      map removed.
- [x] `permissions.onAdded` / `onRemoved` in background (un)register the content
      script, whichever page triggered the change.
- [x] Icon click: with `activeTab`, `tab.url` is visible; if it is an optional site
      (feature flag on), `permissions.request()` is called synchronously from the
      click; on grant the script is registered and the tab reloaded; on deny the
      options page opens. Otherwise the options page opens as before.
- [x] `runtime.onInstalled` with `reason === 'update'`: `syncOptionalSites()`, then
      a badge with the count of optional sites not yet granted and not yet announced
      (`announcedOptionalSites` in storage.local). Badge clears on icon click.
      No notifications, no auto-opened tabs.
- [x] Safety net for QA/Firefox users coming from 0.2.3: covered by the above. If the
      grant is retained, `syncOptionalSites()` registers the script; if not, the
      badge appears.

### Options page
- [x] "Додатково. Сайти" section (Chrome/Firefox only) listing optional sites with a
      checkbox each. On -> `permissions.request()`, off -> `permissions.remove()`.
      Uses the `click` event, since Firefox only accepts requests from direct
      user-input handlers. Shown only after language setup is complete.
- [x] An optional site shows only when its `CT_*` flag is on, so sites can still be
      gated remotely via `updateRuntimeFeatures`.

### Housekeeping in the same release
- [x] Bumped to 0.2.4 with `scripts/new-version.sh 0.2.4` (feature files for all
      platforms, `package.json`, Xcode `MARKETING_VERSION`).
- [x] `.gitignore`: `*.pem`, `*.crx`, `*.zip`, `text-samples.json`,
      `test/e2e/google-session.json`.
- [ ] Back up `build.pem` outside the repo.
- [x] `npm test` fixed: `test` env in the Babel config (Jest runs with
      `NODE_ENV=test`), plus a `webextension-polyfill` stub via `moduleNameMapper`
      (the polyfill throws when loaded outside an extension).
- [ ] Decide whether `docs/` and `content/` (SEO/marketing drafts) belong in this
      repo or in the hmara.info site repo.

### Verify before release
- [x] Unit tests pass.
- [x] DDG e2e: 17/20 pass through the dynamic registration path. The 3 failing
      "prompt backoff" tests fail identically on `origin/main` (v0.2.3), so this is
      pre-existing: either DDG changed something or the backoff is broken on 0.2.3.
      Worth a look before 0.2.5, separately from this release.
- [ ] e2e suite passes for Google and Wikipedia (needs a Google session).
- [ ] Chrome: load 0.1.9.1 build, then reload with 0.2.4 build and confirm the
      extension is not disabled (unpacked reloads do not show prompts, so the real
      check is the QA channel).
- [ ] Chrome: enabling DDG from options and from the icon click both work; the
      content script runs on duckduckgo.com after a reload; toggling off removes it.
- [ ] Firefox desktop: same flow via options page.
- [ ] Firefox for Android: confirm `permissions.request()` works (a user runs DDG
      there).
- [ ] 0.2.3 -> 0.2.4 on Chrome QA: confirm users who already granted DDG keep it.
      Same on Firefox after AMO review.

## Release sequence

1. **0.2.4 -> Chrome QA via CI** (restores the " - QA version" suffix). This tests the
   0.2.3 -> optional transition. Watch uninstalls and DDG toggle rate for ~1 week.
2. **0.2.4 -> Chrome prod.** Tests 0.1.9.1 -> optional. Expect no prompt. Use the
   staged percentage rollout if available (listing has >10k users). Watch weekly
   users for a week. Check the prod dashboard for a stale 0.2.3 draft and discard it.
3. **Firefox** goes out automatically from the same CI run.
4. **Safari desktop** release (promised on Discord 2026-02-24). The 31 Jan commit also
   changed Xcode signing (Mac Developer / "macOS LU dev", macOS target 10.14 -> 15.6);
   review that separately before archiving.
5. Announce on Discord / hmara.info: DuckDuckGo is now opt-in; enable it in settings.

## 0.2.5 — Brave Search

Requested by a user on Discord (2026-02-24). With the model above this is:

- [ ] Entry in `optional-sites.js` for `https://search.brave.com/*`.
- [ ] Add the pattern to `optional_host_permissions` (Chrome) / `optional_permissions`
      (Firefox) / `permissions` (Safari).
- [ ] Content handler in `src/js/content/brave.js` reusing the DDG language-detection
      code; route in `routing.js`; `CT_BRAVE` feature flag.
- [ ] e2e spec `test/e2e/06-brave.spec.js`.
- [ ] Ships without any update prompt.

Same recipe for Bing or any further site.

## Later / parked

- Open issues: #53 (worse English results on Firefox), #7 YouTube, #10 TikTok,
  #21 Android, #23-27 landing/content pages (the `content/` drafts cover these).
- CI workflow uses deprecated actions (`create-release@v1`, `upload-release-asset@v1`,
  `::set-output`); update before they break.
- Google Search: strip Russian autocomplete and video/image snippets (mentioned on
  Discord 2026-01-18 as the next use of the DDG detection code).
