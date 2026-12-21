"""End-to-end check of the move from the Electron Velo (velo-migrate.js): a profile of the Electron Velo
(settings, bookmarks, history and the handoff file with the secrets) is brought into Velo at its first
start, and the handoff file is deleted.

    python -m unittest gecko/e2e/test_migration.py

Environment: VELO_BIN and VELO_BRANDED as for test_shell.py.
"""

import json
import os
import tempfile
import time
import unittest

from marionette_driver import By
from marionette_driver.addons import Addons
from marionette_driver.marionette import Marionette

BIN = os.environ["VELO_BIN"]
BRANDED = os.environ.get("VELO_BRANDED") == "1"
REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
NOW = int(time.time() * 1000)


def wait(check, timeout=60, message="condition"):
    end = time.monotonic() + timeout
    last = None
    while time.monotonic() < end:
        try:
            value = check()
        except Exception as e:  # pages still loading
            value, last = None, e
        if value:
            return value
        time.sleep(0.25)
    raise AssertionError(f"timed out waiting for {message}" + (f" ({last})" if last else ""))


def electron_profile(folder):
    """A profile of the Electron Velo, in its own file formats."""
    files = {
        "settings.json": {
            "settings": {"theme": "dark", "trackingProtection": "strict", "newTabShortcuts": [{"url": "https://example.org/", "title": "Esempio"}]},
            "tokenCipher": "unreadable-without-the-keychain",
        },
        "bookmarks.json": {"bookmarks": [
            {"id": "b1", "title": "Infomaniak", "url": "https://www.infomaniak.com/", "folder": "bar", "createdAt": NOW - 86400000},
            {"id": "b2", "title": "Progetto", "url": "https://example.net/progetto", "folder": "other", "path": ["Lavoro"], "createdAt": NOW},
        ]},
        "history.json": {"visits": [
            {"id": "v1", "url": "https://example.com/articolo", "title": "Un articolo", "visitedAt": NOW - 3600000},
            {"id": "v2", "url": "https://example.com/articolo", "title": "Un articolo", "visitedAt": NOW - 600000},
        ]},
        "gecko-handoff.json": {
            "version": 1,
            "token": "mock-token",
            "logins": [{"id": "l1", "origin": "https://example.com", "username": "giulia", "password": "segreta-123", "createdAt": NOW, "updatedAt": NOW, "lastUsedAt": None, "timesUsed": 3, "totp": "JBSWY3DPEHPK3PXP"}],
            "addresses": [{"id": "a1", "name": "Giulia Bianchi", "organization": "", "street": "Via Roma 1", "postalCode": "20100", "city": "Milano", "region": "MI", "country": "IT", "phone": "+39020000000", "email": "giulia@example.test"}],
            "cards": [],
        },
    }
    for name, data in files.items():
        with open(os.path.join(folder, name), "w", encoding="utf-8") as f:
            json.dump(data, f)


class VeloMigrationTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.folder = tempfile.mkdtemp(prefix="velo-electron-")
        electron_profile(cls.folder)
        os.environ["VELO_ELECTRON_PROFILE"] = cls.folder
        cls.m = Marionette(bin=BIN, prefs={"browser.shell.checkDefaultBrowser": False, "xpinstall.signatures.required": False}, startup_timeout=120, gecko_log=os.path.join(tempfile.gettempdir(), "velo-gecko-migration.log"))
        cls.m.start_session()
        if not BRANDED:
            Addons(cls.m).install(os.path.join(REPO, "gecko", "extension", "dist"), temp=True)
        cls.m.set_context(cls.m.CONTEXT_CHROME)
        wait(lambda: cls.m.execute_script("return Services.prefs.getStringPref('velo.migration.state', '')") == "done", 90, "the move to finish")

    @classmethod
    def tearDownClass(cls):
        del os.environ["VELO_ELECTRON_PROFILE"]
        cls.m.delete_session()
        cls.m.cleanup()

    def chrome_async(self, script):
        self.m.set_context(self.m.CONTEXT_CHROME)
        return self.m.execute_async_script(script)

    def test_bookmarks_and_history(self):
        found = self.chrome_async("""
          const [resolve] = arguments;
          const { PlacesUtils } = ChromeUtils.importESModule("resource://gre/modules/PlacesUtils.sys.mjs");
          (async () => {
            const bar = await PlacesUtils.bookmarks.fetch({ url: "https://www.infomaniak.com/" });
            const work = await PlacesUtils.bookmarks.fetch({ url: "https://example.net/progetto" });
            const folder = work && await PlacesUtils.bookmarks.fetch(work.parentGuid);
            const page = await PlacesUtils.history.fetch("https://example.com/articolo", { includeVisits: true });
            return {
              inBar: bar?.parentGuid === PlacesUtils.bookmarks.toolbarGuid,
              folder: folder?.title,
              folderInOther: folder?.parentGuid === PlacesUtils.bookmarks.unfiledGuid,
              visits: page?.visits.length ?? 0,
              title: page?.title,
            };
          })().then(resolve, e => resolve(String(e)));
        """)
        self.assertEqual(found, {"inBar": True, "folder": "Lavoro", "folderInOther": True, "visits": 2, "title": "Un articolo"})

    def test_passwords_and_addresses_and_the_handoff_file_is_gone(self):
        found = self.chrome_async("""
          const [resolve] = arguments;
          (async () => {
            const logins = await Services.logins.searchLoginsAsync({ origin: "https://example.com" });
            const { formAutofillStorage } = ChromeUtils.importESModule("resource://autofill/FormAutofillStorage.sys.mjs");
            await formAutofillStorage.initialize();
            const addresses = await formAutofillStorage.addresses.getAll();
            return { logins: logins.map(l => [l.username, l.password]), cities: addresses.map(a => a["address-level2"]) };
          })().then(resolve, e => resolve(String(e)));
        """)
        self.assertEqual(found, {"logins": [["giulia", "segreta-123"]], "cities": ["Milano"]})
        self.assertFalse(os.path.exists(os.path.join(self.folder, "gecko-handoff.json")))
        # The Electron Velo's own files stay where they are.
        self.assertTrue(os.path.exists(os.path.join(self.folder, "bookmarks.json")))

    def test_velo_settings_and_account(self):
        self.m.set_context(self.m.CONTEXT_CHROME)
        base = self.m.execute_script("return WebExtensionPolicy.getByID('velo@velo.browser').getURL('')")
        self.m.set_context(self.m.CONTEXT_CONTENT)
        try:
            self.m.navigate(base + "settings.html#appearance")
            wait(lambda: "on" in self.m.find_element(By.CSS_SELECTOR, "#appearance .segmented button:nth-child(3)").get_attribute("class"), 15, "the dark theme")
            self.m.navigate(base + "settings.html#privacy")
            wait(lambda: self.m.find_element(By.CSS_SELECTOR, "input[name=tracking][value=strict]").is_selected(), 15, "the strict protection")
            self.m.navigate(base + "settings.html#account")
            wait(lambda: self.m.find_element(By.ID, "token-remove"), 15, "the Infomaniak account")
            self.m.navigate(base + "newtab.html")
            wait(lambda: "Esempio" in self.m.execute_script("return document.body.innerText"), 15, "the shortcut on the new tab page")
        finally:
            self.m.set_context(self.m.CONTEXT_CHROME)

    def test_summary_bar_and_only_once(self):
        self.m.set_context(self.m.CONTEXT_CHROME)
        label = self.m.execute_script("return gNotificationBox.getNotificationWithValue('velo-migration')?.messageText.textContent")
        self.assertIn("2", str(label))
        # A second run finds the state set and brings nothing again.
        again = self.chrome_async("const [resolve] = arguments; VeloMigration.start(window).then(resolve);")
        self.assertIsNone(again)


if __name__ == "__main__":
    unittest.main()
