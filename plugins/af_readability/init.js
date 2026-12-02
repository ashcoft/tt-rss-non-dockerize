(function () {
  const ORIG_ATTR = 'data-readability-orig-content';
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
      if (content.hasAttribute(ORIG_ATTR)) {
        content.innerHTML = content.getAttribute(ORIG_ATTR);
        content.removeAttribute(ORIG_ATTR);
        if (window.App.isCombinedMode()) window.Article?.cdmMoveToId?.(id);
        return;
      }
      window.Notify?.progress?.('Loading, please wait...');
      window.xhr.json('backend.php', window.App.getPhArgs('af_readability', 'embed', { id: id }), (reply) => {
        if (content && reply?.content) {
          content.setAttribute(ORIG_ATTR, content.innerHTML);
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
