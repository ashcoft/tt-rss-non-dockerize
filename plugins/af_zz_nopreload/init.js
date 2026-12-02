/* global PluginHost, App, Article, Headlines, Feeds, Notify, xhr, PluginDialog, __ */
(function () {
  const unpreload = (video) => video.setAttribute('preload', 'none');
  const unpreloadAll = (root) => { if (root) root.querySelectorAll('video').forEach(unpreload); };
  if (!window.PluginHost) return;
  PluginHost.register(PluginHost.HOOK_ARTICLE_RENDERED_CDM, (row) => { unpreloadAll(row); return true; });
  PluginHost.register(PluginHost.HOOK_ARTICLE_RENDERED, (row) => { unpreloadAll(row); return true; });
})();
