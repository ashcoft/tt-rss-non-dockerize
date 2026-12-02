/* global PluginHost, App, Article, Headlines, Feeds, Notify, xhr, PluginDialog, __ */
(function () {
  window.__ttrss_no_url_hashes = true;

  if (window.location.hash) {
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }

});
