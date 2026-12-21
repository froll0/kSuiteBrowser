
// ---- Velo (gecko/build/velo-prefs.js, appended to the branding prefs) ----
// Velo is not Firefox: no Firefox welcome, terms or messages from Mozilla.
pref("termsofuse.bypassNotification", true);
pref("termsofuse.acceptedVersion", 4);
pref("termsofuse.acceptedDate", "1766188800000");
pref("browser.aboutwelcome.enabled", false);
pref("datareporting.policy.dataSubmissionPolicyBypassNotification", true);
pref("datareporting.policy.dataSubmissionEnabled", false);
pref("datareporting.healthreport.uploadEnabled", false);
pref("toolkit.telemetry.enabled", false);
pref("app.normandy.enabled", false);
pref("app.shield.optoutstudies.enabled", false);
pref("browser.newtabpage.activity-stream.feeds.section.topstories", false);
pref("browser.newtabpage.activity-stream.showSponsored", false);
pref("browser.newtabpage.activity-stream.showSponsoredTopSites", false);
// Privacy on by default (Velo's settings page says so): Global Privacy Control, HTTPS only (changed in
// Firefox's settings), link cleaning (tracking
// parameters), Firefox's fingerprinting protection, also outside private windows.
pref("privacy.globalprivacycontrol.enabled", true);
pref("dom.security.https_only_mode", true);
pref("privacy.query_stripping.enabled", true);
pref("privacy.query_stripping.enabled.pbmode", true);
pref("privacy.fingerprintingProtection", true);
// No title bar of the system: Velo draws the window buttons on its top edge, which also moves the window.
pref("browser.tabs.inTitlebar", 1);
// Velo's panel (the sidebar) on the right, as in the Electron Velo; back stays alone on the left edge.
pref("sidebar.position_start", false);
// Widevine and the other media components come from Mozilla's server, asked for as the "velo" distribution.
pref("media.gmp-manager.url", "https://aus5.mozilla.org/update/3/GMP/%VERSION%/%BUILD_ID%/%BUILD_TARGET%/%LOCALE%/%CHANNEL%/%OS_VERSION%/velo/1.0/update.xml");
// Update notice (velo-update.js): Velo's releases on GitHub, checked once a day; nothing installs by itself.
pref("velo.update.enabled", true);
pref("velo.update.url", "https://api.github.com/repos/froll0/kSuiteBrowser/releases?per_page=30");
