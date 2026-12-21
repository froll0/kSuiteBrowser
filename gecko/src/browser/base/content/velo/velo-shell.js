/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/* Velo: the full-screen shell. A window script of browser.xhtml (see gecko/patches); its look is in
 * velo-shell.css. The page takes the whole window and the commands appear at the edges: tabs, address
 * bar and menu in a dock at the bottom, back on the left, forward on the right, reload and the window
 * buttons at the top. The keyboard works as in Firefox: Ctrl+L opens the dock, Alt+Left/Right go back
 * and forward. */

"use strict";

var VeloShell = {
  // Words of the edge buttons. Italian and English for now; Fluent once Velo has its own locale files.
  STRINGS: {
    it: { back: "Pagina precedente", forward: "Pagina successiva", reload: "Aggiorna la pagina", reloadShort: "Aggiorna", minimize: "Riduci a icona", maximize: "Ingrandisci", close: "Chiudi la finestra" },
    en: { back: "Previous page", forward: "Next page", reload: "Reload the page", reloadShort: "Reload", minimize: "Minimize", maximize: "Maximize", close: "Close the window" },
  },

  init() {
    const doc = document;
    const root = doc.documentElement;
    if (root.getAttribute("windowtype") !== "navigator:browser" || doc.getElementById("velo-edges")) {
      return;
    }
    // The macOS native menu bar ignores CSS: hidden is what removes "Switch to this device" (a mozilla.org page).
    doc.getElementById("helpSwitchDevice")?.setAttribute("hidden", "true");
    // Tests only: keeps one edge open (bottom, left, right, top, search, menu).
    const forced = Services.env.get("VELO_SHOW");
    const lang = Services.locale.appLocaleAsBCP47.split("-")[0];
    const t = this.STRINGS[lang] || this.STRINGS.en;
    const toolbox = doc.getElementById("navigator-toolbox");

    // The address bar stays inside the dock: Firefox's "breakout" (the field lifting over the page)
    // measures its place from the top bar, which is no longer there.
    gURLBar.incrementBreakoutBlockerCount();
    // Firefox's notification bars (the window's and each tab's: updates, DRM, pages that ask something)
    // live in a toolbar of the toolbox: out of the hidden dock, above the page, so they show.
    const notifications = doc.getElementById("notifications-toolbar");
    if (notifications && toolbox.contains(notifications)) {
      doc.getElementById("browser").before(notifications);
    }

    const el = (tag, attrs = {}, ...kids) => {
      const e = doc.createElementNS("http://www.w3.org/1999/xhtml", tag);
      for (const [k, v] of Object.entries(attrs)) {
        e.setAttribute(k, v);
      }
      e.append(...kids);
      return e;
    };
    const icon = () => el("span", { class: "velo-icon", "aria-hidden": "true" });
    const button = (cls, label, onClick, ...kids) => {
      const b = el("button", { class: `velo-btn ${cls}`, title: label, "aria-label": label }, ...kids);
      b.addEventListener("click", onClick);
      return b;
    };

    const back = button("velo-round velo-back", t.back, () => gBrowser.goBack(), icon());
    const forward = button("velo-round velo-forward", t.forward, () => gBrowser.goForward(), icon());
    const reload = button("velo-reload", t.reload, () => gBrowser.reload(), icon(), t.reloadShort);
    const windowButtons = el(
      "div",
      { class: "velo-window" },
      button("", t.minimize, () => window.minimize(), "\u2013"),
      button("", t.maximize, () => (window.windowState === window.STATE_MAXIMIZED ? window.restore() : window.maximize()), "\u25a2"),
      button("", t.close, () => window.close(), "\u2715")
    );

    let edge = null;
    const openPopups = new Set();
    let hideTimer = 0;
    const show = name => {
      // A hide still pending from the edge just left must not close the one opening now.
      clearTimeout(hideTimer);
      edge = name;
      root.setAttribute("velo-show", name);
      back.disabled = !gBrowser.canGoBack;
      forward.disabled = !gBrowser.canGoForward;
    };
    // The dock stays while it is used: the mouse on it, typing in it, or one of its menus open.
    const inUse = () => toolbox.matches(":hover, :focus-within") || openPopups.size > 0;
    const hideLater = () => {
      clearTimeout(hideTimer);
      hideTimer = setTimeout(() => {
        if (forced || !edge) {
          return;
        }
        const current = doc.querySelector(`.velo-edge[data-edge="${edge}"]`);
        if (current.matches(":hover") || (edge === "bottom" && inUse())) {
          return;
        }
        edge = null;
        root.removeAttribute("velo-show");
      }, 200);
    };

    const strip = (name, ...kids) => {
      const s = el("div", { class: "velo-edge", "data-edge": name }, ...kids);
      s.addEventListener("mouseenter", () => show(name));
      s.addEventListener("mouseleave", hideLater);
      return s;
    };
    const left = strip("left", back);
    const right = strip("right", forward);
    const top = strip("top", reload, windowButtons);
    // The round buttons follow the mouse along the edge, the reload button along the top.
    for (const [s, b] of [[left, back], [right, forward]]) {
      s.addEventListener("mousemove", e => {
        b.style.top = `${Math.max(40, Math.min(window.innerHeight - 40, e.clientY))}px`;
      });
    }
    top.addEventListener("mousemove", e => {
      reload.style.left = `${Math.max(90, Math.min(window.innerWidth - 260, e.clientX))}px`;
    });

    const edges = el("div", { id: "velo-edges" }, left, right, top, strip("bottom"));
    edges.style.display = "contents";
    doc.getElementById("browser").append(edges);
    // The edges follow the page area, which shrinks when the sidebar (Velo's panel) opens.
    const area = doc.getElementById("tabbrowser-tabbox");
    const place = () => {
      const r = area.getBoundingClientRect();
      root.style.setProperty("--velo-l", `${Math.round(r.left)}px`);
      root.style.setProperty("--velo-r", `${Math.round(window.innerWidth - r.right)}px`);
    };
    new ResizeObserver(place).observe(area);
    window.addEventListener("resize", place);
    place();

    toolbox.addEventListener("mouseleave", hideLater);
    toolbox.addEventListener("focusout", hideLater);
    toolbox.addEventListener("focusin", () => show("bottom"));
    doc.addEventListener(
      "popupshown",
      e => {
        if (toolbox.contains(e.target) || e.target.closest?.("#PanelUI-menu, panel")) {
          openPopups.add(e.target);
        }
      },
      true
    );
    doc.addEventListener(
      "popuphidden",
      e => {
        openPopups.delete(e.target);
        hideLater();
      },
      true
    );

    if (forced === "search") {
      show("bottom");
      setTimeout(() => {
        gURLBar.focus();
        gURLBar.search("rifugi");
      }, 1500);
    } else if (forced === "menu") {
      show("bottom");
      setTimeout(() => PanelUI.show(), 300);
    } else if (forced) {
      show(forced);
    }
  },
};

// After the window's own startup (the prototype loads this file later: the promise has resolved then).
delayedStartupPromise.then(() => {
  try {
    VeloShell.init();
  } catch (e) {
    console.error("Velo shell", e);
  }
});
