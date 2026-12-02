/* global PluginHost, App, Article, Headlines, Feeds, Notify, xhr, PluginDialog, __ */
(function () {
  const PLACEHOLDER = 'url(plugins/af_img_placeholders/loading.png)';
  const setPlaceholder = (img) => {
    img.style.backgroundColor = '#bbb';
    img.style.backgroundImage = PLACEHOLDER;
    img.style.backgroundPosition = 'center center';
    img.style.backgroundRepeat = 'no-repeat';
    img.style.minWidth = '300px';
    img.style.minHeight = '300px';
    img.addEventListener('load', () => { img.style.minWidth = ''; img.style.minHeight = ''; }, { once: true });
    img.addEventListener('error', () => { img.style.backgroundColor = ''; img.style.backgroundImage = ''; img.style.minWidth = ''; img.style.minHeight = ''; }, { once: true });
  };
  const setPlaceholders = (root) => { if (root) root.querySelectorAll('img').forEach(setPlaceholder); };
  if (!window.PluginHost) return;
  PluginHost.register(PluginHost.HOOK_ARTICLE_RENDERED_CDM, (row) => { setPlaceholders(row.querySelector('.content')); return true; });
  PluginHost.register(PluginHost.HOOK_ARTICLE_RENDERED, (row) => { setPlaceholders(row); return true; });
})();
