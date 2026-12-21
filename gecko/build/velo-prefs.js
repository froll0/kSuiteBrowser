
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
// Help links go to Velo's guide and answers, not to Mozilla's support site.
pref("app.support.baseURL", "https://github.com/froll0/kSuiteBrowser/blob/main/docs/FAQ.md#");
pref("app.feedback.baseURL", "https://github.com/froll0/kSuiteBrowser/issues");
// Velo's panel (the sidebar) on the right, as in the Electron Velo; back stays alone on the left edge.
pref("sidebar.position_start", false);
// Widevine and the other media components come from Mozilla's server, asked for as the "velo" distribution.
pref("media.gmp-manager.url", "https://aus5.mozilla.org/update/3/GMP/%VERSION%/%BUILD_ID%/%BUILD_TARGET%/%LOCALE%/%CHANNEL%/%OS_VERSION%/velo/1.0/update.xml");
// Update notice (velo-update.js): Velo's releases on GitHub, checked once a day; nothing installs by itself.
pref("velo.update.enabled", true);
pref("velo.update.url", "https://api.github.com/repos/froll0/kSuiteBrowser/releases?per_page=30");
// ---- No contact with Google, and only Mozilla's security services (checked by gecko/e2e/net_audit.py) ----
// Safe Browsing asks Google: Velo protects from phishing and malware with its own lists (the extension).
pref("browser.safebrowsing.malware.enabled", false);
pref("browser.safebrowsing.phishing.enabled", false);
pref("browser.safebrowsing.downloads.enabled", false);
pref("browser.safebrowsing.downloads.remote.enabled", false);
pref("browser.safebrowsing.provider.google.updateURL", "");
pref("browser.safebrowsing.provider.google4.updateURL", "");
pref("browser.safebrowsing.provider.google5.updateURL", "");
// Widevine comes from Google's servers: off until a site asks and the person turns DRM on (Firefox's bar).
pref("media.eme.enabled", false);
// And then only from Mozilla's list, never by asking Google's update service for the version.
pref("media.gmp-widevinecdm.allow-chromium-update", false);
// Location from the system (macOS, Windows, Linux's geoclue), never from Google's service.
pref("geo.provider.network.url", "");
// Mozilla's services that are not about security: account and sync, push, region, connectivity probes,
// suggestions and recommendations, the AI chatbot sidebar, Relay, VPN and other promotions.
pref("identity.fxaccounts.enabled", false);
pref("dom.push.connection.enabled", false);
pref("browser.region.update.enabled", false);
pref("browser.region.network.url", "");
pref("network.captive-portal-service.enabled", false);
pref("network.connectivity-service.enabled", false);
pref("browser.search.suggest.enabled", false);
pref("browser.topsites.contile.enabled", false);
pref("browser.ml.chat.enabled", false);
pref("signon.firefoxRelay.feature", "disabled");
pref("browser.vpn_promo.enabled", false);
pref("browser.preferences.moreFromMozilla", false);
pref("browser.discovery.enabled", false);
pref("extensions.htmlaboutaddons.recommendations.enabled", false);
// Descriptions of the installed extensions from Mozilla's catalogue (their security updates stay on).
pref("extensions.getAddons.cache.enabled", false);
pref("browser.newtabpage.activity-stream.asrouter.userprefs.cfr.addons", false);
pref("browser.newtabpage.activity-stream.asrouter.userprefs.cfr.features", false);
// No connections opened ahead to sites the person has not chosen.
pref("network.prefetch-next", false);
pref("browser.places.speculativeConnect.enabled", false);
pref("browser.urlbar.speculativeConnect.enabled", false);

// Firefox-only entry points: "Report broken site" sends to Mozilla's webcompat service, the UI tour
// loads mozilla.org, smart tab groups download Mozilla's AI models.
pref("ui.new-webcompat-reporter.enabled", false);
pref("browser.uitour.enabled", false);
pref("browser.tabs.groups.smart.enabled", false);
