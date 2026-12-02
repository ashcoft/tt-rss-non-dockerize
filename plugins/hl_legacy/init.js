/* global PluginHost, App, Article, Headlines, Feeds, Notify, xhr, PluginDialog, __ */
(function () {
  if (!window.PluginHost) return;

  PluginHost.register(PluginHost.HOOK_INIT_COMPLETE, () => {
    window.Headlines = window.Headlines || {};

    window.Headlines.click = function (event, id, inBody) {
      inBody = inBody || false;

      if (window.App.isCombinedMode()) {
        if (!inBody && (event.ctrlKey || id === window.Article.getActive() || window.App.getInitParam('cdm_expanded'))) {
          window.Article.openInNewWindow(id);
          window.Headlines.toggleUnread(id, 0);
          return false;
        }

        if (window.Article.getActive() !== id) {
          window.Article.setActive(id);
          if (!window.App.getInitParam('cdm_expanded')) window.Article.cdmMoveToId(id);
        } else if (inBody) {
          window.Headlines.toggleUnread(id, 0);
        }

        return inBody;
      }

      if (event.ctrlKey) {
        window.Article.openInNewWindow(id);
        window.Headlines.toggleUnread(id, 0);
      } else {
        window.Article.view(id);
      }

      return false;
    };
  });
})();
