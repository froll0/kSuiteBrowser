/** Velo's background page: the Velo button of the dock opens and closes the panel in the sidebar. */
browser.browserAction.onClicked.addListener(() => void browser.sidebarAction.toggle());
