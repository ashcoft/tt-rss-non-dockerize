/* global PluginHost */
(function () {
  const FRAME_CLASS = 'card-view-vue';

  const apply = () => {
    const frame = document.getElementById('headlines-frame');
    if (!frame) return;
    frame.classList.toggle(FRAME_CLASS, frame.classList.contains('cdm'));
  };

  const renderCard = (article) => {
    const articleId = article.getAttribute('data-article-id');
    const headline = window.Headlines?.headlines?.[articleId];
    if (!headline) return true;

    const target = article.querySelector('.content .content-inner');
    if (!target) return true;

    // Another card-view plugin may have rendered this row already.
    if (target.querySelector('.card-title')) return true;

    const escape = window.App?.escapeHtml ?? ((value) => String(value ?? ''));
    const image = headline.flavor?.image ?? '';
    const preview = String(headline.content_preview ?? '').replace('&mdash;', '');

    target.innerHTML =
      `<span class="hlMenuAttach">` +
      `<a class="card-title" title="${escape(headline.title)}" target="_blank" rel="noopener noreferrer" href="${escape(headline.link)}">` +
      `${escape(headline.title)}</a></span>` +
      (image ? `<img src="${escape(image)}" alt="">` : '') +
      (preview ? `<p class="text-muted text-small">${escape(preview)}</p>` : '');
    return true;
  };

  if (window.PluginHost && typeof window.PluginHost.register === 'function') {
    PluginHost.register(PluginHost.HOOK_HEADLINES_RENDERED, apply);
    PluginHost.register(PluginHost.HOOK_ARTICLE_RENDERED_CDM, renderCard);
  }
})();
