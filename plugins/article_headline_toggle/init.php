<?php
class Article_Headline_Toggle extends Plugin {
  function about() {
    return [
      1.6, // version
      'Toggle article visibility by clicking on the headline', // description
      'wn', // author
      false, // is system
      'https://www.github.com/supahgreg/ttrss-article-headline-toggle', // more info URL
    ];
  }


  function api_version() {
    return 2;
  }


  function init($host) {
  }


  function get_css() {
    return '#headlines-frame > div span.titleWrap { cursor: pointer; }';
  }


  function get_js() {
    return <<<'JS'
(function () {
  if (!window.PluginHost) return;

  PluginHost.register(PluginHost.HOOK_INIT_COMPLETE, () => {
    // Do nothing if the user is forcing the expanded view.
    if (window.App.getInitParam('cdm_expanded')) return;

    window.Headlines.click = (event, _id, inBody) => {
      if (inBody) return true;

      const row = event.target.closest('[data-article-id]');
      const id = row?.dataset.articleId;

      if (!id || event.ctrlKey) return true;

      const element = document.getElementById(`RROW-${id}`);
      if (element?.classList.contains('active')) {
        if (event.target.tagName === 'A') {
          window.Article.openInNewWindow(id);
          return false;
        }
        window.Article.cdmUnsetActive(event);
      } else {
        window.Article.setActive(id);
        window.Article.cdmMoveToId(id);
      }

      return false;
    };
  });
})();
JS;
  }
}
