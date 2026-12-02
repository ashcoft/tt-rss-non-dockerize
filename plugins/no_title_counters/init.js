/* global PluginHost, App, Article, Headlines, Feeds, Notify, xhr, PluginDialog, __ */
(function () {
  const resetTitle = () => { if (document.title !== 'Tiny Tiny RSS') document.title = 'Tiny Tiny RSS'; };
  if (!window.PluginHost) return;
  PluginHost.register(PluginHost.HOOK_INIT_COMPLETE, () => {
    window.App.updateTitle = resetTitle;
    resetTitle();
    const title = document.querySelector('title');
    if (title) new MutationObserver(resetTitle).observe(title, { childList: true, subtree: true, characterData: true });
  });
})();
