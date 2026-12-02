/* global PluginHost, App, Article, Headlines, Feeds, Notify, xhr, PluginDialog, __ */
(function () {
  const pause = (video) => { video.removeAttribute('autoplay'); video.pause(); };
  const pauseAll = (root) => { if (root) root.querySelectorAll('video').forEach(pause); };
  if (!window.PluginHost) return;
  PluginHost.register(PluginHost.HOOK_ARTICLE_RENDERED_CDM, (row) => { pauseAll(row); return true; });
  PluginHost.register(PluginHost.HOOK_ARTICLE_RENDERED, (row) => { pauseAll(row); return true; });
})();
