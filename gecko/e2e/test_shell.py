"""End-to-end checks of Velo on Gecko: the full-screen shell, navigation from the edges, the address bar
in the dock, and Velo's identity. Runs the browser through Marionette (Firefox's own automation).

    python -m unittest gecko/e2e/test_shell.py

Environment: VELO_BIN = the velo (or firefox) executable to test; VELO_BRANDED=1 when it is a Velo build
(checks name and defaults, which the prototype on official Firefox does not have).
"""

import os
import tempfile
import time
import unittest

from marionette_driver.marionette import Marionette

BIN = os.environ["VELO_BIN"]
BRANDED = os.environ.get("VELO_BRANDED") == "1"
PAGE_A = "data:text/html;charset=utf-8,<title>Pagina A</title><h1>A</h1>"
PAGE_B = "data:text/html;charset=utf-8,<title>Pagina B</title><h1>B</h1>"


def wait(check, timeout=10, message="condition"):
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        value = check()
        if value:
            return value
        time.sleep(0.2)
    raise AssertionError(f"timed out waiting for {message}")


class VeloShellTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.m = Marionette(
            bin=BIN,
            prefs={"ui.prefersReducedMotion": 1, "browser.shell.checkDefaultBrowser": False},
            startup_timeout=120,
            gecko_log=os.path.join(tempfile.gettempdir(), "velo-gecko-shell.log"),
        )
        cls.m.start_session()
        cls.m.set_context(cls.m.CONTEXT_CHROME)
        wait(lambda: cls.chrome("return !!document.getElementById('velo-edges')"), 30, "the Velo shell")

    @classmethod
    def tearDownClass(cls):
        cls.m.delete_session()
        cls.m.cleanup()

    @classmethod
    def chrome(cls, script, args=None):
        return cls.m.execute_script(script, script_args=args or [])

    def edge(self):
        return self.chrome("return document.documentElement.getAttribute('velo-show')")

    def hide(self):
        self.chrome("""
          document.activeElement?.blur?.();
          document.documentElement.removeAttribute('velo-show');
          for (const e of document.querySelectorAll('.velo-edge')) e.dispatchEvent(new MouseEvent('mouseleave'));
        """)

    def navigate(self, url):
        self.m.set_context(self.m.CONTEXT_CONTENT)
        try:
            self.m.navigate(url)
        finally:
            self.m.set_context(self.m.CONTEXT_CHROME)

    def test_page_fills_the_window(self):
        box = self.chrome("""
          const r = gBrowser.selectedBrowser.getBoundingClientRect();
          return [r.top, r.left, r.width, r.height, window.innerWidth, window.innerHeight];
        """)
        top, left, width, height, inner_w, inner_h = box
        self.assertEqual((top, left), (0, 0))
        self.assertGreaterEqual(width, inner_w - 1)
        self.assertGreaterEqual(height, inner_h - 1)

    def test_bars_are_hidden_until_the_bottom_edge(self):
        self.hide()
        self.assertEqual(self.chrome("return getComputedStyle(document.getElementById('navigator-toolbox')).position"), "fixed")
        self.assertEqual(self.chrome("return getComputedStyle(document.getElementById('navigator-toolbox')).opacity"), "0")
        self.chrome("document.querySelector('.velo-edge[data-edge=bottom]').dispatchEvent(new MouseEvent('mouseenter'))")
        self.assertEqual(self.edge(), "bottom")
        # Shown with a short transition (Windows may still run it despite the reduced motion pref).
        wait(lambda: self.chrome("return getComputedStyle(document.getElementById('navigator-toolbox')).opacity") == "1", 5, "the dock shown")
        self.hide()

    def test_address_bar_focus_opens_the_dock_and_keeps_it(self):
        self.hide()
        self.chrome("gURLBar.focus()")
        wait(lambda: self.edge() == "bottom", message="the dock on focus")
        # Leaving with the mouse does not close it while typing.
        self.chrome("document.getElementById('navigator-toolbox').dispatchEvent(new MouseEvent('mouseleave'))")
        time.sleep(0.5)
        self.assertEqual(self.edge(), "bottom")
        self.hide()

    def test_back_and_forward_from_the_edges(self):
        self.navigate(PAGE_A)
        self.navigate(PAGE_B)
        self.chrome("document.querySelector('.velo-edge[data-edge=left]').dispatchEvent(new MouseEvent('mouseenter'))")
        self.assertEqual(self.edge(), "left")
        self.assertFalse(self.chrome("return document.querySelector('.velo-back').disabled"))
        self.chrome("document.querySelector('.velo-back').click()")
        wait(lambda: self.chrome("return gBrowser.selectedBrowser.contentTitle") == "Pagina A", message="page A after Back")
        self.hide()
        self.chrome("document.querySelector('.velo-edge[data-edge=right]').dispatchEvent(new MouseEvent('mouseenter'))")
        self.chrome("document.querySelector('.velo-forward').click()")
        wait(lambda: self.chrome("return gBrowser.selectedBrowser.contentTitle") == "Pagina B", message="page B after Forward")
        self.hide()

    def test_top_edge_has_reload_and_window_buttons(self):
        self.chrome("document.querySelector('.velo-edge[data-edge=top]').dispatchEvent(new MouseEvent('mouseenter'))")
        self.assertEqual(self.edge(), "top")
        labels = self.chrome("return [...document.querySelectorAll('.velo-edge[data-edge=top] button')].map(b => b.getAttribute('aria-label'))")
        self.assertEqual(len(labels), 4)
        self.assertTrue(all(labels))
        self.hide()

    def test_update_notice_offers_a_newer_release(self):
        # A fake list of releases, as GitHub's API gives it: only gecko-v tags newer than this build count.
        releases = [
            {"tag_name": "v9.9.9", "draft": False, "html_url": "https://example.org/electron", "assets": []},
            {"tag_name": "gecko-v50.0.0", "draft": True, "html_url": "https://example.org/draft", "assets": []},
            {"tag_name": "gecko-v40.1.0", "draft": False, "html_url": "https://example.org/page", "assets": []},
            {"tag_name": "gecko-v40.0.2", "draft": False, "html_url": "https://example.org/older", "assets": []},
        ]
        offered = self.m.execute_async_script(
            """
            const [releases, resolve] = arguments;
            Services.prefs.setStringPref('velo.version', '40.0.10');
            Services.prefs.setStringPref('velo.update.url', 'data:application/json,' + encodeURIComponent(JSON.stringify(releases)));
            VeloUpdate.check(true).then(resolve, e => resolve('error: ' + e));
            """,
            script_args=[releases],
        )
        self.assertEqual(offered, "40.1.0")
        label = self.chrome("return gNotificationBox.getNotificationWithValue('velo-update')?.messageText.textContent")
        self.assertIn("40.1.0", str(label))
        # Out of the hidden dock: on screen above the page.
        self.assertTrue(self.chrome("""
          const n = gNotificationBox.getNotificationWithValue('velo-update');
          const r = n.getBoundingClientRect();
          return !gNavToolbox.contains(n) && n.checkVisibility({ opacityProperty: true, visibilityProperty: true })
            && r.height > 10 && r.top >= 0 && r.bottom < innerHeight / 2;
        """))
        self.chrome("gNotificationBox.getNotificationWithValue('velo-update').close()")
        # Nothing newer: no bar.
        offered = self.m.execute_async_script(
            """
            const [resolve] = arguments;
            Services.prefs.setStringPref('velo.version', '40.1.0');
            VeloUpdate.check(true).then(resolve, e => resolve('error: ' + e));
            """
        )
        self.assertIsNone(offered)
        self.assertFalse(self.chrome("return !!gNotificationBox.getNotificationWithValue('velo-update')"))

    def test_widevine_is_asked_for_as_velo(self):
        if not BRANDED:
            self.skipTest("the prototype uses distribution.ini instead")
        self.assertIn("/velo/1.0/", self.chrome("return Services.prefs.getStringPref('media.gmp-manager.url')"))

    def test_velo_name_and_no_mozilla_onboarding(self):
        if not BRANDED:
            self.skipTest("official Firefox")
        self.assertEqual(self.chrome("return Services.appinfo.name"), "Velo")
        # Profiles in Velo/Gecko, next to the Electron Velo's data in the Velo folder (patch 0003). Read from
        # application.ini: Marionette moves the app data folder elsewhere, so the real path can't be seen.
        ini = self.m.execute_async_script("""
          const [resolve] = arguments;
          IOUtils.readUTF8(PathUtils.join(Services.dirsvc.get('GreD', Ci.nsIFile).path, 'application.ini')).then(resolve, e => resolve(String(e)));
        """)
        self.assertIn("Profile=Velo/Gecko", ini)
        self.assertRegex(self.chrome("return Services.prefs.getDefaultBranch('').getStringPref('velo.version')"), r"^\d+\.\d+\.\d+$")
        self.assertFalse(self.chrome("return Services.prefs.getBoolPref('browser.aboutwelcome.enabled')"))
        self.assertFalse(self.chrome("return Services.prefs.getBoolPref('datareporting.healthreport.uploadEnabled')"))
        # Velo's defaults: no Safe Browsing (Google), DRM off until a site asks and the person turns it on.
        defaults = "Services.prefs.getDefaultBranch('')"
        self.assertFalse(self.chrome(f"return {defaults}.getBoolPref('browser.safebrowsing.phishing.enabled')"))
        self.assertFalse(self.chrome(f"return {defaults}.getBoolPref('media.eme.enabled')"))


if __name__ == "__main__":
    unittest.main()
