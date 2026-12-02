/* global PluginHost, App, Headlines, Notify, xhr, PluginDialog, __ */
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
      title: window.__('Forward article by email'),
      content: window.__('Loading, please wait...'),
      executeLabel: window.__('Send email'),
      execute: function () {
        window.xhr.json('backend.php', this.getValues(), (reply) => {
          if (reply?.error) {
            window.alert(`${window.__('Error sending email:')} ${reply.error}`);
            return;
          }
          window.Notify.info('Your message has been sent.');
          this.hide();
        });
      },
    });
    dialog.show();
    window.xhr.post('backend.php', window.App.getPhArgs('mail', 'emailArticle', { ids: id }), (reply) => {
      dialog.attr('content', reply);
    });
  };
  window.Plugins.Mail = {
    init: function () {
      if (!window.PluginHost) return;
      PluginHost.register(PluginHost.HOOK_HEADLINE_TOOLBAR_SELECT_MENU_ITEM2, (action) => {
        const selected = Array.isArray(action) ? action[0] : action;
        if (selected !== 'Plugins.Mail.send()') return false;
        send();
        return true;
      });
    },
    send: send,
    onHotkey: send,
  };
  window.Plugins.Mail.init();
})();
