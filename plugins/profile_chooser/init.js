/* global PluginHost, App, Article, Headlines, Feeds, Notify, xhr, PluginDialog, __ */
(function () {
  window.Plugins = window.Plugins || {};
  window.Plugins.Profile_Chooser = {
    onChange: function (sender) {
      const value = sender.value;
      if (!window.confirm('Activate selected profile? Window will reload.')) {
        window.xhr.json('backend.php', window.App.getPhArgs('profile_chooser', 'getprofile'), (reply) => {
          if (reply && typeof reply.profile !== 'undefined') sender.value = reply.profile;
        });
        return;
      }
      window.xhr.post('backend.php', { op: 'Pref_Prefs', method: 'activateprofile', id: value }, () => {
        window.location.reload();
      });
    },
  };
})();
