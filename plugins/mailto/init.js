/* global PluginHost, App, Article, Headlines, Feeds, Notify, xhr, PluginDialog, __ */
(function () {
  window.Plugins = window.Plugins || {};
  const send = function (id) {
    if (!id) {
      const ids = window.Headlines.getSelected();
      if (ids.length === 0) {
        window.alert(window.__('No articles selected.'));
        return;
      }
      id = ids.toString();
    }
    const dialog = new window.PluginDialog({
      title: window.__('Forward article by email (mailto:)'),
      content: window.__('Loading, please wait...'),
    });
    dialog.show();
    window.xhr.post('backend.php', window.App.getPhArgs('mailto', 'emailArticle', { ids: id }), (reply) => {
      dialog.attr('content', reply);
    });
  };
  window.Plugins.Mailto = { send: send };
  window.Plugins.Mail = window.Plugins.Mail || {};
  window.Plugins.Mail.onHotkey = send;
  if (window.PluginHost) {
    PluginHost.register(PluginHost.HOOK_HEADLINE_TOOLBAR_SELECT_MENU_ITEM2, (action) => {
      const selected = Array.isArray(action) ? action[0] : action;
      if (selected !== 'Plugins.Mailto.send()') return false;
      send();
      return true;
    });
  }
})();
