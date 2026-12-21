/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/* Velo: the move from the Electron Velo, once, at the first start. Reads the Electron Velo's profile
 * (its default profile: <app data>/Velo) and brings into this one:
 *   - bookmarks (bookmarks.json) and history (history.json) into Firefox's;
 *   - Velo's settings (settings.json) and the Infomaniak token, into Velo's extension;
 *   - from gecko-handoff.json, written by the last Electron Velo when asked to prepare the move: the
 *     token, passwords, addresses and cards (the secrets the system keychain keeps out of reach).
 *     The file is deleted as soon as it has been read into the profile.
 * State in the pref velo.migration.state: "" (not yet), "running", "done", "none" (nothing to bring).
 * Tests: VELO_ELECTRON_PROFILE gives the folder to read. */

"use strict";

var VeloMigration = {
  EXTENSION_ID: "velo@velo.browser",
  STRINGS: {
    it: {
      done: n => `Velo ha portato qui i tuoi dati della versione precedente: ${n}.`,
      bookmarks: n => `${n} preferiti`,
      history: n => `${n} pagine della cronologia`,
      logins: n => `${n} password`,
      autofill: n => `${n} indirizzi e carte`,
      settings: "le impostazioni",
      token: "l’account Infomaniak",
      folder: "Importati da Velo",
    },
    en: {
      done: n => `Velo brought your data from the previous version: ${n}.`,
      bookmarks: n => `${n} bookmarks`,
      history: n => `${n} history pages`,
      logins: n => `${n} passwords`,
      autofill: n => `${n} addresses and cards`,
      settings: "the settings",
      token: "the Infomaniak account",
      folder: "Imported from Velo",
    },
  },

  /** The Electron Velo's default profile folder. */
  sourceDir() {
    const forced = Services.env.get("VELO_ELECTRON_PROFILE");
    if (forced) {
      return forced;
    }
    if (AppConstants.platform === "win") {
      return PathUtils.join(Services.dirsvc.get("AppData", Ci.nsIFile).path, "Velo");
    }
    const home = Services.dirsvc.get("Home", Ci.nsIFile).path;
    if (AppConstants.platform === "macosx") {
      return PathUtils.join(home, "Library", "Application Support", "Velo");
    }
    return PathUtils.join(Services.env.get("XDG_CONFIG_HOME") || PathUtils.join(home, ".config"), "Velo");
  },

  async readJSON(dir, name) {
    const path = PathUtils.join(dir, name);
    try {
      return (await IOUtils.exists(path)) ? await IOUtils.readJSON(path) : null;
    } catch (e) {
      console.error("Velo migration: unreadable", name, e);
      return null;
    }
  },

  async start(win) {
    const prefs = Services.prefs;
    if (prefs.getStringPref("velo.migration.state", "") !== "") {
      return null;
    }
    prefs.setStringPref("velo.migration.state", "running");
    try {
      const counts = await this.run(this.sourceDir());
      prefs.setStringPref("velo.migration.state", counts ? "done" : "none");
      if (counts) {
        this.notify(win, counts);
      }
      return counts;
    } catch (e) {
      // Tried again at the next start.
      prefs.setStringPref("velo.migration.state", "");
      console.error("Velo migration", e);
      return null;
    }
  },

  /** Brings the data in; returns what was brought, or null when there is no Electron Velo here. */
  async run(dir) {
    const [settingsFile, bookmarksFile, historyFile, handoff] = await Promise.all(
      ["settings.json", "bookmarks.json", "history.json", "gecko-handoff.json"].map(n => this.readJSON(dir, n))
    );
    if (!settingsFile && !bookmarksFile && !historyFile && !handoff) {
      return null;
    }
    const counts = {};
    counts.bookmarks = await this.bookmarks(bookmarksFile?.bookmarks ?? []);
    counts.history = await this.history(historyFile?.visits ?? []);
    if (handoff) {
      counts.logins = await this.logins(handoff.logins ?? []);
      counts.autofill = await this.autofill(handoff.addresses ?? [], handoff.cards ?? []);
    }
    const token = handoff?.token || settingsFile?.tokenPlain || null;
    const extra = {};
    // Two-factor keys have no place in Firefox's passwords: kept for Velo, which will show them.
    const totp = (handoff?.logins ?? []).filter(l => l.totp).map(l => ({ origin: l.origin, username: l.username, totp: l.totp }));
    if (totp.length) {
      extra.legacyTotp = totp;
    }
    await this.extensionData(settingsFile?.settings ?? null, token, extra);
    counts.settings = !!settingsFile?.settings;
    counts.token = !!token;
    if (handoff) {
      await IOUtils.remove(PathUtils.join(dir, "gecko-handoff.json"));
    }
    return counts;
  },

  /** A new profile gets Firefox's first bookmarks at startup (replacing what is there): after them. */
  async placesReady() {
    const { PlacesBrowserStartup } = ChromeUtils.importESModule("moz-src:///browser/components/places/PlacesBrowserStartup.sys.mjs");
    if (PlacesBrowserStartup._placesBrowserInitComplete) {
      return;
    }
    await new Promise(resolve => {
      const done = () => {
        Services.obs.removeObserver(done, "places-browser-init-complete");
        resolve();
      };
      Services.obs.addObserver(done, "places-browser-init-complete");
    });
  },

  async bookmarks(list) {
    const { PlacesUtils } = ChromeUtils.importESModule("resource://gre/modules/PlacesUtils.sys.mjs");
    await this.placesReady();
    const folders = new Map();
    const folderFor = async (root, path) => {
      let parent = root;
      for (const name of path ?? []) {
        const key = `${parent}/${name}`;
        if (!folders.has(key)) {
          const made = await PlacesUtils.bookmarks.insert({ parentGuid: parent, type: PlacesUtils.bookmarks.TYPE_FOLDER, title: String(name) });
          folders.set(key, made.guid);
        }
        parent = folders.get(key);
      }
      return parent;
    };
    let n = 0;
    for (const b of list) {
      try {
        if (!b?.url || !/^(https?|file|ftp):/i.test(b.url) || (await PlacesUtils.bookmarks.fetch({ url: b.url }))) {
          continue;
        }
        const root = b.folder === "bar" ? PlacesUtils.bookmarks.toolbarGuid : PlacesUtils.bookmarks.unfiledGuid;
        await PlacesUtils.bookmarks.insert({
          parentGuid: await folderFor(root, b.path),
          url: b.url,
          title: String(b.title ?? ""),
          dateAdded: b.createdAt ? new Date(Math.min(b.createdAt, Date.now())) : undefined,
        });
        n++;
      } catch (e) {
        console.error("Velo migration: bookmark", b?.url, e);
      }
    }
    return n;
  },

  async history(visits) {
    const { PlacesUtils } = ChromeUtils.importESModule("resource://gre/modules/PlacesUtils.sys.mjs");
    const pages = new Map();
    const now = Date.now();
    for (const v of visits) {
      if (!v?.url || !/^https?:/i.test(v.url)) {
        continue;
      }
      const page = pages.get(v.url) ?? { url: v.url, title: String(v.title ?? ""), visits: [] };
      page.visits.push({ date: new Date(Math.min(Number(v.visitedAt) || now, now)), transition: PlacesUtils.history.TRANSITIONS.LINK });
      pages.set(v.url, page);
    }
    const list = [...pages.values()];
    for (let i = 0; i < list.length; i += 500) {
      await PlacesUtils.history.insertMany(list.slice(i, i + 500)).catch(e => console.error("Velo migration: history", e));
    }
    return list.length;
  },

  async logins(list) {
    const { LoginHelper } = ChromeUtils.importESModule("resource://gre/modules/LoginHelper.sys.mjs");
    const data = list
      .filter(l => l?.origin && typeof l.password === "string" && l.password)
      .map(l => ({
        origin: l.origin,
        formActionOrigin: l.origin,
        httpRealm: null,
        username: String(l.username ?? ""),
        password: l.password,
        usernameElement: "",
        passwordElement: "",
        timeCreated: l.createdAt || Date.now(),
        timePasswordChanged: l.updatedAt || l.createdAt || Date.now(),
        timeLastUsed: l.lastUsedAt || l.updatedAt || Date.now(),
        timesUsed: l.timesUsed || 1,
      }));
    return data.length ? (await LoginHelper.maybeImportLogins(data)).length : 0;
  },

  async autofill(addresses, cards) {
    if (!addresses.length && !cards.length) {
      return 0;
    }
    const { formAutofillStorage } = ChromeUtils.importESModule("resource://autofill/FormAutofillStorage.sys.mjs");
    await formAutofillStorage.initialize();
    let n = 0;
    for (const a of addresses) {
      try {
        await formAutofillStorage.addresses.add({
          name: a.name ?? "",
          organization: a.organization ?? "",
          "street-address": a.street ?? "",
          "postal-code": a.postalCode ?? "",
          "address-level2": a.city ?? "",
          "address-level1": a.region ?? "",
          country: a.country ?? "",
          tel: a.phone ?? "",
          email: a.email ?? "",
        });
        n++;
      } catch (e) {
        console.error("Velo migration: address", e);
      }
    }
    for (const c of cards) {
      try {
        await formAutofillStorage.creditCards.add({
          "cc-name": c.name ?? "",
          "cc-number": String(c.number ?? "").replace(/\s+/g, ""),
          "cc-exp-month": c.expMonth,
          "cc-exp-year": c.expYear,
        });
        n++;
      } catch (e) {
        console.error("Velo migration: card", e);
      }
    }
    return n;
  },

  /** Velo's settings and token in the storage of Velo's extension, as its own pages write them. */
  async extensionData(settings, token, extra) {
    const items = { ...extra };
    if (settings) {
      // Already moved: the Electron Velo's welcome page and its import are not shown again.
      items.settings = { ...settings, onboarded: true };
    }
    if (token) {
      items.token = token;
    }
    if (!Object.keys(items).length) {
      return;
    }
    const { ExtensionStorageIDB } = ChromeUtils.importESModule("resource://gre/modules/ExtensionStorageIDB.sys.mjs");
    // The extension starts with the browser; its storage is ready once it has used it.
    let extension = null;
    for (let i = 0; i < 120 && !extension; i++) {
      const candidate = WebExtensionPolicy.getByID(this.EXTENSION_ID)?.extension;
      if (candidate && ExtensionStorageIDB.isMigratedExtension(candidate)) {
        extension = candidate;
      } else {
        await new Promise(r => setTimeout(r, 500));
      }
    }
    if (!extension) {
      throw new Error("Velo's extension is not running");
    }
    const db = await ExtensionStorageIDB.open(ExtensionStorageIDB.getStoragePrincipal(extension), extension.hasPermission("unlimitedStorage"));
    const changes = await db.set(items);
    if (changes) {
      ExtensionStorageIDB.notifyListeners(extension.id, changes);
    }
  },

  notify(win, counts) {
    const lang = Services.locale.appLocaleAsBCP47.split("-")[0];
    const t = this.STRINGS[lang] || this.STRINGS.en;
    const parts = [];
    if (counts.bookmarks) {
      parts.push(t.bookmarks(counts.bookmarks));
    }
    if (counts.history) {
      parts.push(t.history(counts.history));
    }
    if (counts.logins) {
      parts.push(t.logins(counts.logins));
    }
    if (counts.autofill) {
      parts.push(t.autofill(counts.autofill));
    }
    if (counts.settings) {
      parts.push(t.settings);
    }
    if (counts.token) {
      parts.push(t.token);
    }
    if (!parts.length || win.closed) {
      return;
    }
    win.gNotificationBox.appendNotification("velo-migration", { label: t.done(parts.join(", ")), priority: win.gNotificationBox.PRIORITY_INFO_MEDIUM }, []);
  },
};

// After the window's own startup; only the first window finds the state empty.
delayedStartupPromise.then(() => VeloMigration.start(window));
