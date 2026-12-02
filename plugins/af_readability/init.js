/* global PluginHost, App, Article, Headlines, Feeds, Notify, xhr, PluginDialog, __ */
(function () {
  const originals = new WeakMap();
  const contentFor = (id) => {
    const selector = window.App?.isCombinedMode()
      ? `.cdm[data-article-id="${id}"] .content-inner`
      : `.post[data-article-id="${id}"] .content`;
    return document.querySelector(selector);
  };
  window.Plugins = window.Plugins || {};
  window.Plugins.Af_Readability = {
    embed: function (id) {
      const content = contentFor(id);
      if (!content) return;
      if (originals.has(content)) {
        content.replaceChildren(...originals.get(content));
        originals.delete(content);
        if (window.App.isCombinedMode()) window.Article?.cdmMoveToId?.(id);
        return;
      }
      window.Notify?.progress?.('Loading, please wait...');
      window.xhr.json('backend.php', window.App.getPhArgs('af_readability', 'embed', { id: id }), (reply) => {
        if (content && reply?.content) {
          originals.set(content, [...content.childNodes].map((node) => node.cloneNode(true)));
          content.innerHTML = reply.content;
          window.Notify?.close?.();
          if (window.App.isCombinedMode()) window.Article?.cdmMoveToId?.(id);
        } else {
          window.Notify?.error?.('Unable to fetch full text for this article');
        }
      });
    },
  };
})();
