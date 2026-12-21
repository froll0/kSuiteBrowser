"""End-to-end checks of Velo's built-in extension (gecko/extension): the settings page saves the Infomaniak
token, the cloud panel shows the account, mail, agenda and kDrive, and the Velo button of the dock opens
the panel in the sidebar. Against the mock Infomaniak server of the Electron Velo (e2e/mock-infomaniak.cjs).

    python -m unittest gecko/e2e/test_panel.py

Environment: VELO_BIN as for test_shell.py. In a Velo build the extension is built in; with official
Firefox it is installed for the test from gecko/extension/dist (node gecko/extension/build.mjs first).
"""

import base64
import json
import os
import subprocess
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
        self.content(self.base + "options.html")
        # The extension's pages talk to the mock instead of Infomaniak (read by gecko/extension/src/env.ts).
        self.m.execute_script(
            "localStorage.setItem('veloEnv', JSON.stringify({VELO_API_BASE: arguments[0], VELO_MAIL_API_BASE: arguments[1]}))",
            script_args=[self.env["VELO_API_BASE"], self.env["VELO_MAIL_API_BASE"]],
        )
        self.m.refresh()
        wait(lambda: self.m.find_element(By.ID, "token"), message="the settings page")
        self.m.find_element(By.ID, "token").send_keys("mock-token")
        self.m.find_element(By.ID, "save").click()
        wait(lambda: "Giulia Bianchi" in self.m.find_element(By.ID, "status").text, message="the account to be checked")
        self.assertTrue(self.m.find_element(By.ID, "remove").is_displayed())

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


if __name__ == "__main__":
    unittest.main()
