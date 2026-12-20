// Loads velo.cfg (next to the Firefox executable) at every start, with access to the browser's own interface.
pref("general.config.filename", "velo.cfg");
pref("general.config.obscure_value", 0);
pref("general.config.sandbox_enabled", false);

// Velo is not Firefox: no Firefox welcome or terms screens.
pref("termsofuse.bypassNotification", true);
pref("termsofuse.acceptedVersion", 4);
pref("termsofuse.acceptedDate", "1766188800000");
pref("datareporting.policy.dataSubmissionPolicyBypassNotification", true);
pref("datareporting.policy.dataSubmissionEnabled", false);
pref("datareporting.healthreport.uploadEnabled", false);
pref("browser.aboutwelcome.enabled", false);
