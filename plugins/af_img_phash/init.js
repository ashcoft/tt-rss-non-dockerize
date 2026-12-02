/* global PluginHost, App, Article, Headlines, Feeds, Notify, xhr, PluginDialog, __ */
(function () {
  window.Plugins = window.Plugins || {};
  window.Plugins.Af_Img_Phash = {
    showSimilar: function (elem) {
      const url = elem.getAttribute('data-check-url');
      const dialog = new window.PluginDialog({ title: window.__('Similar images'), content: window.__('Loading, please wait...') });
      dialog.show();
      window.xhr.post('backend.php', window.App.getPhArgs('af_img_phash', 'showsimilar', { url: url }), (reply) => {
        dialog.attr('content', reply);
      });
    },
  };
})();
