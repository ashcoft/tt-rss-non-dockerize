(function () {
  window.Plugins = window.Plugins || {};
  window.Plugins.Auth_OIDC = {
    login: function (url) {
      window.location.href = url;
    },
  };
})();
