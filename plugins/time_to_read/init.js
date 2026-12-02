/* global PluginHost, App, Article, Headlines, Feeds, Notify, xhr, PluginDialog, __ */
(function () {
  const WORDS_PER_MINUTE = 200;
  const injectPrompt = (row) => {
    const content = row.querySelector('.content-inner');
    const titleWrap = row.querySelector('.titleWrap');
    if (!content || !titleWrap || titleWrap.querySelector('.time-to-read')) return;
    const words = content.textContent.trim().split(/\s+/).filter(Boolean).length;
    const minutes = Math.round(words / WORDS_PER_MINUTE);
    if (minutes <= 1) return;
    const prompt = document.createElement('span');
    prompt.className = 'time-to-read text-muted';
    prompt.textContent = window.__('Time to read: ~%s minutes.').replace('%s', String(minutes));
    titleWrap.appendChild(prompt);
  };
  if (!window.PluginHost) return;
  PluginHost.register(PluginHost.HOOK_ARTICLE_RENDERED_CDM, (row) => {
    window.setTimeout(() => injectPrompt(row), 100);
    return true;
  });
})();
