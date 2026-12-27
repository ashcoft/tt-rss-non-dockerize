/* jshint esversion: 6 */
/* global PluginHost */
(function () {
  const FRAME_CLASS = 'card-view-vue';
  const SAFE_URL = /^https?:\/\//i;
  const MIN_POSTER_WIDTH = 100;

  const apply = () => {
    const frame = document.getElementById('headlines-frame');
    if (!frame) return;
    frame.classList.toggle(FRAME_CLASS, frame.classList.contains('cdm'));
  };

  const previewImage = (headline) => String((headline.flavor || {}).image || '');

  // Feeds without a preview image still put the picture in the article body, so
  // borrow that one instead of rendering a text-only card. Icons and tracking
  // pixels are skipped when the width is known.
  const bodyImage = (target) => {
    const inline = [...target.querySelectorAll('img')].find((img) => {
      const src = img.getAttribute('src') || '';
      if (!SAFE_URL.test(src)) return false;
      const width = img.naturalWidth || Number(img.getAttribute('width')) || 0;
      return !width || width >= MIN_POSTER_WIDTH;
    });

    return inline ? inline.getAttribute('src') : '';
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
    if (target.dataset.cardView === '1') return true;
    if (target.querySelector('.card-title, .card-poster')) return true;

    const fragment = document.createDocumentFragment();

    let poster = previewImage(headline);
    if (!SAFE_URL.test(poster)) poster = bodyImage(target);

    if (poster) {
      const img = document.createElement('img');
      img.className = 'headline-image-preview card-poster';
      img.src = poster;
      img.alt = '';
      img.loading = 'lazy';
      fragment.append(img);
    }

    // The row header already shows the title and the feed, so the card body is
    // the poster plus a short teaser.
    const title = String(headline.title || '').trim();
    const preview = String(headline.content_preview || '').replace('&mdash;', '').trim();

    if (preview && preview !== title) {
      const paragraph = document.createElement('p');
      paragraph.className = 'card-excerpt';
      paragraph.textContent = preview;
      fragment.append(paragraph);
    }

    target.dataset.cardView = '1';
    target.replaceChildren(fragment);
    return true;
  };

  if (window.PluginHost && typeof window.PluginHost.register === 'function') {
    PluginHost.register(PluginHost.HOOK_HEADLINES_RENDERED, apply);
    PluginHost.register(PluginHost.HOOK_ARTICLE_RENDERED_CDM, renderCard);
  }
})();
