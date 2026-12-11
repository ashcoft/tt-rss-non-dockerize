/* global PluginHost */
/* jshint esversion: 6 */
(function () {
  const PLACEHOLDER = 'url(plugins/af_img_placeholders/loading.png)';

  const clearPlaceholder = (img) => {
    img.style.minWidth = '';
    img.style.minHeight = '';
    img.style.backgroundColor = '';
    img.style.backgroundImage = '';
    img.style.backgroundPosition = '';
    img.style.backgroundRepeat = '';
  };

  const setPlaceholder = (img) => {
    img.style.backgroundColor = '#bbb';
    img.style.backgroundImage = PLACEHOLDER;
    img.style.backgroundPosition = 'center center';
    img.style.backgroundRepeat = 'no-repeat';
    img.style.minWidth = '300px';
    img.style.minHeight = '300px';
    // The hook runs after Vue has committed the row, so a cached image can be
    // complete already and never fire load again. Leaving the placeholder
    // dimensions in place kept every image at least 300px.
    if (img.complete) {
      clearPlaceholder(img);
      return;
    }
    img.addEventListener('load', () => clearPlaceholder(img), { once: true });
    img.addEventListener('error', () => clearPlaceholder(img), { once: true });
  };
  const setPlaceholders = (root) => { if (root) root.querySelectorAll('img').forEach(setPlaceholder); };
  if (!window.PluginHost) return;
  PluginHost.register(PluginHost.HOOK_ARTICLE_RENDERED_CDM, (row) => { setPlaceholders(row.querySelector('.content')); return true; });
  PluginHost.register(PluginHost.HOOK_ARTICLE_RENDERED, (row) => { setPlaceholders(row); return true; });
})();
