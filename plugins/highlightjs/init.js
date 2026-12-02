/* global PluginHost, App, Article, Headlines, Feeds, Notify, xhr, PluginDialog, __ */
(function () {
  const highlightAll = (root, hljs) => {
    if (!root || !hljs) return;
    root.querySelectorAll('code').forEach((element) => {
      hljs.highlightBlock(element);
      if (!element.closest('pre')) {
        element.style.display = 'inline';
        element.style.padding = '0';
      }
    });
  };
  const loadScript = (src, onload, onerror) => {
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.addEventListener('load', onload, { once: true });
    script.addEventListener('error', onerror, { once: true });
    document.head.appendChild(script);
  };
  const ensureHljs = (callback) => {
    if (window.hljs) { callback(window.hljs); return; }
    loadScript('plugins/highlightjs/highlight.pack.js', () => callback(window.hljs), () => {
      loadScript('plugins.local/highlightjs/highlight.pack.js', () => callback(window.hljs), () => {});
    });
  };
  ensureHljs((hljs) => {
    if (!hljs || !window.PluginHost) return;
    PluginHost.register(PluginHost.HOOK_ARTICLE_RENDERED_CDM, (row) => highlightAll(row, hljs));
    PluginHost.register(PluginHost.HOOK_ARTICLE_RENDERED, (row) => highlightAll(row, hljs));
  });
})();
