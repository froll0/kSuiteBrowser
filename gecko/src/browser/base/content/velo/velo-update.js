/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/* Velo: the update notice. Once a day Velo asks GitHub for its releases (tags gecko-vX.Y.Z); when one is
 * newer than this build (pref velo.version, set by gecko/build/prepare.sh from gecko/VERSION) a bar offers
 * to download it. Nothing is installed by itself. The only data sent is the request to GitHub.
 * Prefs: velo.update.enabled, velo.update.url, velo.update.lastCheck (seconds). */

"use strict";

var VeloUpdate = {
  STRINGS: {
    it: { available: v => `È disponibile Velo ${v}.`, download: "Scarica", later: "Più tardi" },
    en: { available: v => `Velo ${v} is available.`, download: "Download", later: "Later" },
  },
  TAG: /^gecko-v(\d+(?:\.\d+)*)$/,
  DAY: 24 * 60 * 60,

  // -1, 0 or 1 for dotted numeric versions.
  compare(a, b) {
    const x = a.split(".").map(Number);
    const y = b.split(".").map(Number);
    for (let i = 0; i < Math.max(x.length, y.length); i++) {
      const d = (x[i] || 0) - (y[i] || 0);
      if (d) {
        return Math.sign(d);
      }
    }
    return 0;
  },

  // The package of this system among a release's files; on Windows the installer before the zip.
  asset(release) {
    const name = { linux: "velo-linux-", win: "velo-windows-", macosx: "velo-macos-" }[AppConstants.platform];
    const mine = (release.assets || []).filter(a => name && a.name.startsWith(name));
    return (mine.find(a => a.name.endsWith("-setup.exe")) || mine[0])?.browser_download_url;
  },

  // Returns the newer version it offered, or null. `force` skips the once-a-day limit (tests).
  async check(force = false) {
    const prefs = Services.prefs;
    const current = prefs.getStringPref("velo.version", "");
    if (!current || !prefs.getBoolPref("velo.update.enabled", true)) {
      return null;
    }
    const now = Math.floor(Date.now() / 1000);
    if (!force && now - prefs.getIntPref("velo.update.lastCheck", 0) < this.DAY) {
      return null;
    }
    prefs.setIntPref("velo.update.lastCheck", now);

    const response = await fetch(prefs.getStringPref("velo.update.url"), {
      headers: { Accept: "application/vnd.github+json" },
      credentials: "omit",
      cache: "no-store",
    });
    if (!response.ok) {
      throw new Error(`update check: HTTP ${response.status}`);
    }
    let newest = null;
    for (const release of await response.json()) {
      const version = !release.draft && this.TAG.exec(release.tag_name || "")?.[1];
      if (version && this.compare(version, current) > 0 && (!newest || this.compare(version, newest.version) > 0)) {
        newest = { version, url: this.asset(release) || release.html_url };
      }
    }
    if (!newest || window.closed) {
      return null;
    }
    await this.notify(newest);
    return newest.version;
  },

  // Firefox's notification bar above the page.
  notify({ version, url }) {
    const lang = Services.locale.appLocaleAsBCP47.split("-")[0];
    const t = this.STRINGS[lang] || this.STRINGS.en;
    gNotificationBox.getNotificationWithValue("velo-update")?.close();
    return gNotificationBox.appendNotification(
      "velo-update",
      { label: t.available(version), priority: gNotificationBox.PRIORITY_INFO_HIGH },
      [
        {
          label: t.download,
          callback: () => {
            openTrustedLinkIn(url, "tab");
          },
        },
        { label: t.later, callback: () => {} },
      ]
    );
  },
};

// A while after the window's startup, so it never slows the first page.
delayedStartupPromise.then(() => {
  setTimeout(() => VeloUpdate.check().catch(e => console.warn("Velo update", e)), 20000);
});
