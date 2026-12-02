(function () {
  window.__ttrss_no_url_hashes = true;

  if (window.location.hash) {
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  if (!window.PluginHost) return;

  PluginHost.register(PluginHost.HOOK_INIT_COMPLETE, () => {
    window.App.Hash = {
      set: function () {},
      get: function () { return {}; },
    };
  });
})();
