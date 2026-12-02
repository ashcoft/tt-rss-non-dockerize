(function () {
  window.Plugins = window.Plugins || {};
  window.Plugins.Auth_OIDC = {
    login: function (url) {
      // nosemgrep
      window.location.href = url;
    },
  };
})();
