/* global PluginHost, App, Article, Headlines, Feeds, Notify, xhr, PluginDialog, __ */
(function () {
  window.Plugins = window.Plugins || {};
  window.Plugins.Auth_OIDC = {
    login: function (url) {
      window.location.href = url;
    },
  };
})();
