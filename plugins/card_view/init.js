/* global PluginHost, App, Article, Headlines, Feeds, Notify, xhr, PluginDialog, __ */
(function () {
  if (!window.PluginHost) return;
  PluginHost.register(PluginHost.HOOK_ARTICLE_RENDERED_CDM, (article) => {
    const articleId = article.getAttribute('data-article-id');
    const headline = window.Headlines?.headlines?.[articleId];
    if (!headline) return true;
    const target = article.querySelector('.content .content-inner');
    if (!target) return true;
    const escape = window.App?.escapeHtml ?? ((value) => String(value ?? ''));
    const image = headline.flavor?.image ?? '';
    target.innerHTML =
      `<span onclick="return Headlines.click(event, ${headline.id});" data-article-id="${headline.id}" class="hlMenuAttach">` +
      `<a class="card-title" title="${escape(headline.title)}" target="_blank" rel="noopener noreferrer" href="${escape(headline.link)}">` +
      `${escape(headline.title)}</a></span>` +
      `<img src="${escape(image)}">` +
      `<p class="text-muted text-small">${escape(String(headline.content_preview ?? '').replace('&mdash;', ''))}</p>`;
    return true;
  });
})();
