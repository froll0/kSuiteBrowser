"""End-to-end checks of Velo's built-in extension (gecko/extension): the settings page saves the Infomaniak
token, the cloud panel shows the account, mail, agenda and kDrive, and the Velo button of the dock opens
the panel in the sidebar. Against the mock Infomaniak server of the Electron Velo (e2e/mock-infomaniak.cjs).

    python -m unittest gecko/e2e/test_panel.py

Environment: VELO_BIN as for test_shell.py. In a Velo build the extension is built in; with official
Firefox it is installed for the test from gecko/extension/dist (node gecko/extension/build.mjs first).
"""

import base64
import http.server
import json
import os
import subprocess
import threading
import tempfile
import time
import unittest

from marionette_driver import By
from marionette_driver.addons import Addons
from marionette_driver.marionette import Marionette

BIN = os.environ["VELO_BIN"]
BRANDED = os.environ.get("VELO_BRANDED") == "1"
REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
EXTENSION_ID = "velo@velo.browser"


def wait(check, timeout=15, message="condition"):
    end = time.monotonic() + timeout
    last = None
    while time.monotonic() < end:
        try:
            value = check()
        except Exception as e:  # the page may still be loading
            value, last = None, e
        if value:
            return value
        time.sleep(0.25)
    raise AssertionError(f"timed out waiting for {message}" + (f" ({last})" if last else ""))


PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==")


class Site(http.server.BaseHTTPRequestHandler):
    """A page with an "ad" image and an ordinary one; remembers what the browser asked for."""

    asked = []

    def do_GET(self):
        Site.asked.append(self.path)
        if self.path == "/lists/phishing.txt":
            body, kind = b"! a test list\n127.0.0.1/trappola\n", "text/plain"
        elif self.path == "/trappola.html":
            body, kind = b"<title>Trappola</title><h1>Accedi alla tua banca</h1>", "text/html"
        elif self.path == "/page.html":
            body, kind = b'<title>Pagina</title><img id="ad" src="/velo-ad-test.png"><img id="ok" src="/ok.png">', "text/html"
        else:
            body, kind = PNG, "image/png"
        self.send_response(200)
        self.send_header("Content-Type", kind)
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


class VeloPanelTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        # The mock: a Node process that prints its addresses and serves until it is stopped.
        cls.mock = subprocess.Popen(
            ["node", "-e", "require('./e2e/mock-infomaniak.cjs').startMockInfomaniak().then(m => console.log(JSON.stringify(m.env)))"],
            cwd=REPO, stdout=subprocess.PIPE, text=True,
        )
        cls.env = json.loads(cls.mock.stdout.readline())
        cls.m = Marionette(
            bin=BIN,
            prefs={"browser.shell.checkDefaultBrowser": False, "xpinstall.signatures.required": False, "intl.locale.requested": "it"},
            startup_timeout=120,
            gecko_log=os.path.join(tempfile.gettempdir(), "velo-gecko-panel.log"),
        )
        cls.m.start_session()
        if not BRANDED:
            Addons(cls.m).install(os.path.join(REPO, "gecko", "extension", "dist"), temp=True)
        cls.m.set_context(cls.m.CONTEXT_CHROME)
        cls.base = wait(lambda: cls.m.execute_script(
            "return WebExtensionPolicy.getByID(arguments[0])?.getURL('')", script_args=[EXTENSION_ID]), 30, "the Velo extension")

    @classmethod
    def tearDownClass(cls):
        cls.m.delete_session()
        cls.m.cleanup()
        cls.mock.terminate()

    def content(self, url):
        self.m.set_context(self.m.CONTEXT_CONTENT)
        self.m.navigate(url)

    def text(self):
        return self.m.execute_script("return document.body.innerText")

    def test_1_settings_save_the_token_and_the_panel_shows_the_account(self):
        self.content(self.base + "settings.html#account")
        # The extension's pages talk to the mock instead of Infomaniak (read by gecko/extension/src/env.ts).
        self.m.execute_script(
            "localStorage.setItem('veloEnv', JSON.stringify({VELO_API_BASE: arguments[0], VELO_MAIL_API_BASE: arguments[1]}))",
            script_args=[self.env["VELO_API_BASE"], self.env["VELO_MAIL_API_BASE"]],
        )
        self.m.refresh()
        token = wait(lambda: self.m.find_element(By.ID, "token"), message="the settings page")
        token.send_keys("mock-token")
        self.m.find_element(By.ID, "token-save").click()
        wait(lambda: "Giulia Bianchi" in self.m.find_element(By.ID, "token-message").text, message="the account to be checked")
        wait(lambda: self.m.find_element(By.ID, "token-remove").is_displayed(), message="the account to be connected")

        self.content(self.base + "panel.html")
        wait(lambda: "Giulia Bianchi" in self.text(), message="the profile in the panel")
        wait(lambda: "Preventivo per il sito nuovo" in self.text(), message="the mail in the panel")
        self.assertIn("Dentista", self.text())

        kdrive = [b for b in self.m.find_elements(By.CSS_SELECTOR, "#panel-tabs button") if "kDrive" in b.text]
        kdrive[0].click()
        wait(lambda: "Preventivo sito.pdf" in self.text(), message="the kDrive files")
        self.m.set_context(self.m.CONTEXT_CHROME)

    def test_2_dock_button_opens_the_panel_in_the_sidebar(self):
        self.m.set_context(self.m.CONTEXT_CHROME)
        widget = wait(lambda: self.m.execute_script("""
          return document.querySelector('#nav-bar [data-extensionid="velo@velo.browser"]')?.id;
        """), message="the Velo button in the dock")
        # A real click (the sidebar opens only on a person's action), with the dock shown.
        self.m.execute_script("document.documentElement.setAttribute('velo-show', 'bottom')")
        button = self.m.find_element(By.CSS_SELECTOR, f"#{widget} .unified-extensions-item-action-button")
        wait(lambda: button.is_displayed(), message="the dock")
        button.click()
        wait(lambda: self.m.execute_script(
            "return SidebarController.isOpen && SidebarController.currentID === 'velo_velo_browser-sidebar-action'"),
            message="the panel in the sidebar")
        self.m.execute_script("document.documentElement.removeAttribute('velo-show')")
        shots = os.environ.get("VELO_SHOTS")
        if shots:
            time.sleep(2)
            os.makedirs(shots, exist_ok=True)
            with open(os.path.join(shots, "panel.png"), "wb") as f:
                f.write(base64.b64decode(self.m.screenshot()))
            # The forward button stays on the page's edge, next to the panel.
            self.m.execute_script("document.documentElement.setAttribute('velo-show', 'right')")
            time.sleep(0.5)
            with open(os.path.join(shots, "panel-forward.png"), "wb") as f:
                f.write(base64.b64decode(self.m.screenshot()))
        self.m.execute_script("document.documentElement.setAttribute('velo-show', 'bottom')")
        button.click()
        wait(lambda: self.m.execute_script("return !SidebarController.isOpen"), message="the sidebar to close")
        self.m.execute_script("document.documentElement.removeAttribute('velo-show')")


    def test_3_blocks_what_the_filter_lists_name(self):
        site = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Site)
        threading.Thread(target=site.serve_forever, daemon=True).start()
        try:
            self.content(self.base + "settings.html#privacy")
            # A one-line filter list instead of Ghostery's (read by the background page), then the level
            # changed in the settings, as a person would: off, then standard.
            self.m.execute_script("""
              const env = JSON.parse(localStorage.getItem('veloEnv') || '{}');
              env.VELO_FILTER_LIST = '/velo-ad-test.png';
              localStorage.setItem('veloEnv', JSON.stringify(env));
            """)
            self.m.refresh()
            for level in ("off", "standard"):
                wait(lambda: self.m.find_element(By.CSS_SELECTOR, f"input[name=tracking][value={level}]"), message="the privacy settings").click()
                time.sleep(1)
            page = f"http://127.0.0.1:{site.server_address[1]}/page.html"

            def blocked():
                Site.asked.clear()
                self.m.navigate(page)
                return self.m.execute_script(
                    "const ad = document.getElementById('ad'), ok = document.getElementById('ok');"
                    "return ok.naturalWidth === 1 && ad.complete && ad.naturalWidth === 0;")
            wait(blocked, 20, "the ad to be blocked")
            self.assertIn("/ok.png", Site.asked)
            self.assertNotIn("/velo-ad-test.png", Site.asked)
        finally:
            site.shutdown()
            self.m.set_context(self.m.CONTEXT_CHROME)


    def test_4_new_tab_page(self):
        self.m.set_context(self.m.CONTEXT_CHROME)
        # The new tab command, as Ctrl+T (it opens the page that replaces Firefox's).
        before = set(self.m.window_handles)
        self.m.execute_script("BrowserCommands.openTab()")
        tab = wait(lambda: (set(self.m.window_handles) - before) and (set(self.m.window_handles) - before).pop(), message="the new tab")
        self.m.switch_to_window(tab)
        self.m.set_context(self.m.CONTEXT_CONTENT)
        try:
            # Velo's page (from the extension), with the day at a glance from the account of test 1.
            wait(lambda: "newtab.html" in self.m.get_url(), message="Velo's new tab page")
            # Firefox prepares a new tab at startup, before test 1 pointed Velo's pages to the mock: load it again.
            self.m.refresh()
            # In the language of the build (Velo's pages follow the browser's): checked by structure.
            today = lambda: self.m.execute_script("const t = document.getElementById('today'); return t && !t.hidden ? t.innerText : ''")
            wait(lambda: "3" in today(), message="the unread mail on the new tab page")
            self.assertEqual(self.m.execute_script("return document.querySelectorAll('#apps .app').length"), 9)
            self.assertTrue(self.m.find_element(By.ID, "greeting").text)
            search = self.m.find_element(By.ID, "search")
            search.send_keys("gatti")
            wait(lambda: self.m.find_element(By.ID, "suggestions").is_displayed(), message="the suggestions")
            self.assertIn("gatti —", self.m.find_element(By.ID, "suggestions").text)
            shots = os.environ.get("VELO_SHOTS")
            if shots:
                with open(os.path.join(shots, "newtab.png"), "wb") as f:
                    f.write(base64.b64decode(self.m.screenshot()))
            # Enter: the first suggestion, the unified search (Velo's own page).
            search.send_keys("\ue007")
            wait(lambda: "search.html?q=gatti" in self.m.get_url(), message="the unified search from the new tab page")
        finally:
            self.m.close()
            self.m.switch_to_window(self.m.window_handles[0])
            self.m.set_context(self.m.CONTEXT_CHROME)


    def test_5_privacy_settings_reach_firefox(self):
        self.content(self.base + "settings.html#privacy")
        try:
            pref = lambda name: self.chrome_pref(name)
            # Velo's defaults: third-party cookies blocked, WebRTC on the main connection only.
            wait(lambda: pref("network.cookie.cookieBehavior") == 1, message="third-party cookies blocked")
            self.assertTrue(pref("media.peerconnection.ice.default_address_only"))
            self.assertFalse(pref("privacy.resistFingerprinting"))
            # The page shows the state of HTTPS-only mode, which is changed in Firefox's settings.
            wait(lambda: self.m.find_element(By.ID, "https-state").text, message="the HTTPS-only state")
            # Changed on the page: they follow.
            self.m.find_element(By.XPATH, "//input[@id='set-blockThirdPartyCookies']/..").click()
            wait(lambda: pref("network.cookie.cookieBehavior") == 5, message="cookies partitioned instead of blocked")
            self.m.find_element(By.CSS_SELECTOR, "input[name=fingerprint][value=strict]").click()
            wait(lambda: pref("privacy.resistFingerprinting") is True, message="the strict fingerprinting protection")
            self.m.find_element(By.XPATH, "//input[@id='set-blockThirdPartyCookies']/..").click()
            self.m.find_element(By.CSS_SELECTOR, "input[name=fingerprint][value=standard]").click()
            wait(lambda: pref("privacy.resistFingerprinting") is False and pref("network.cookie.cookieBehavior") == 1, message="the defaults back")
        finally:
            self.m.set_context(self.m.CONTEXT_CHROME)

    def test_6_duckduckgo_is_the_address_bar_engine(self):
        self.m.set_context(self.m.CONTEXT_CHROME)
        name = self.m.execute_async_script("""
          const [resolve] = arguments;
          const { SearchService } = ChromeUtils.importESModule("moz-src:///toolkit/components/search/SearchService.sys.mjs");
          SearchService.promiseInitialized.then(() => resolve(SearchService.defaultEngine.name), e => resolve(String(e)));
        """)
        self.assertEqual(name, "DuckDuckGo")

    def test_7_unified_search(self):
        # From the address bar: "v", a space and the words.
        self.m.set_context(self.m.CONTEXT_CHROME)
        self.m.execute_script("gURLBar.focus(); gURLBar.select();")
        urlbar = self.m.find_element(By.ID, "urlbar-input")
        urlbar.send_keys("v preventivo")
        wait(lambda: self.m.execute_script("return gURLBar.view.isOpen"), message="the address bar results")
        urlbar.send_keys("\ue007")
        wait(lambda: "search.html?q=preventivo" in self.m.execute_script("return gBrowser.currentURI.spec"), message="the unified search page")
        self.m.set_context(self.m.CONTEXT_CONTENT)
        try:
            # kDrive files and mail from the account of test 1 (the mock), with the way on to the web.
            wait(lambda: "Preventivo sito.pdf" in self.text(), message="the kDrive file in the results")
            wait(lambda: "Preventivo per il sito nuovo" in self.text(), message="the mail in the results")
            self.assertIn("DuckDuckGo", self.text())
            shots = os.environ.get("VELO_SHOTS")
            if shots:
                with open(os.path.join(shots, "search.png"), "wb") as f:
                    f.write(base64.b64decode(self.m.screenshot()))
        finally:
            self.m.set_context(self.m.CONTEXT_CHROME)

    def test_8_phishing_warning_and_continue(self):
        site = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Site)
        threading.Thread(target=site.serve_forever, daemon=True).start()
        base = f"http://127.0.0.1:{site.server_address[1]}"
        try:
            self.content(self.base + "settings.html#privacy")
            # A one-line list instead of malware-filter's; the protection turned off and on again reads it.
            self.m.execute_script("""
              const env = JSON.parse(localStorage.getItem('veloEnv') || '{}');
              env.VELO_THREAT_LISTS = 'phishing=' + arguments[0] + '/lists/phishing.txt';
              localStorage.setItem('veloEnv', JSON.stringify(env));
            """, script_args=[base])
            self.m.refresh()
            switch = lambda: self.m.find_element(By.XPATH, "//input[@id='set-threatProtection']/..")
            wait(switch, message="the setting").click()
            time.sleep(0.5)
            switch().click()
            time.sleep(1)

            def warned():
                self.m.navigate(base + "/trappola.html")
                return "blocked.html" in self.m.get_url()
            wait(warned, 20, "Velo's warning before the listed page")
            self.assertIn("127.0.0.1", self.text())
            self.m.find_element(By.ID, "details-btn").click()
            self.m.find_element(By.ID, "continue").click()
            wait(lambda: self.m.get_url() == base + "/trappola.html", message="the page after 'continue anyway'")
        finally:
            site.shutdown()
            self.m.set_context(self.m.CONTEXT_CHROME)

    def chrome_pref(self, name):
        context = self.m._send_message("Marionette:GetContext").get("value")
        self.m.set_context(self.m.CONTEXT_CHROME)
        try:
            return self.m.execute_script("""
              const [n] = arguments, P = Services.prefs;
              const t = P.getPrefType(n);
              return t === P.PREF_BOOL ? P.getBoolPref(n) : t === P.PREF_INT ? P.getIntPref(n) : t === P.PREF_STRING ? P.getStringPref(n) : null;
            """, script_args=[name])
        finally:
            self.m.set_context(context)


if __name__ == "__main__":
    unittest.main()
