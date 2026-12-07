/* jshint esversion: 6 */
/* global PluginHost */
(function () {
  const FRAME_CLASS = 'card-view-vue';
  const SAFE_URL = /^https?:\/\//i;

  const apply = () => {
    const frame = document.getElementById('headlines-frame');
    if (!frame) return;
    frame.classList.toggle(FRAME_CLASS, frame.classList.contains('cdm'));
  };

  const cardLink = (headline) => {
    const link = document.createElement('a');
    link.className = 'card-title';
    link.title = String(headline.title || '');
    link.textContent = String(headline.title || '');

    const href = String(headline.link || '');
    if (SAFE_URL.test(href)) {
      link.href = href;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
    }

    return link;
  };

  const renderCard = (article) => {
    const articleId = article.getAttribute('data-article-id');
    if (!articleId || !/^\d+$/.test(articleId)) return true;

    const headlinesNamespace = window.Headlines;
    const headlines = headlinesNamespace && headlinesNamespace.byId;
    if (!headlines || typeof headlines.get !== 'function') return true;

    const headline = headlines.get(articleId);
    if (!headline) return true;

    const target = article.querySelector('.content .content-inner');
    if (!target) return true;

    // Another card-view plugin may have rendered this row already.
    if (target.querySelector('.card-title')) return true;

    const wrapper = document.createElement('span');
    wrapper.className = 'hlMenuAttach';
    wrapper.append(cardLink(headline));

    const fragment = document.createDocumentFragment();
    fragment.append(wrapper);

    const image = String((headline.flavor || {}).image || '');
    if (SAFE_URL.test(image)) {
      const img = document.createElement('img');
      img.src = image;
      img.alt = '';
      fragment.append(img);
    }

    const preview = String(headline.content_preview || '').replace('&mdash;', '');
    if (preview) {
      const paragraph = document.createElement('p');
      paragraph.className = 'text-muted text-small';
      paragraph.textContent = preview;
      fragment.append(paragraph);
    }

    target.replaceChildren(fragment);
    return true;
  };

  if (window.PluginHost && typeof window.PluginHost.register === 'function') {
    PluginHost.register(PluginHost.HOOK_HEADLINES_RENDERED, apply);
    PluginHost.register(PluginHost.HOOK_ARTICLE_RENDERED_CDM, renderCard);
  }
})();
