<?php
class Remember_Previous extends Plugin {
  function about() {
    return [
      1.5, // version
      'Remember your last-viewed category or feed.', // description
      'wn', // author
      false, // is system
      'https://www.github.com/supahgreg/ttrss-remember-previous', // more info URL
    ];
  }


  function api_version() {
    return 2;
  }


  function init($host) {
  }


  function get_js() {
    return <<<'JS'
(function () {
  const COOKIE_NAME = 'remember_previous';

  const readCookie = (name) => {
    const match = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
    return match ? decodeURIComponent(match[1]) : '';
  };

  const writeCookie = (name, value, maxAge) => {
    document.cookie = `${name}=${encodeURIComponent(value)}; path=/; max-age=${maxAge}; SameSite=Lax`;
  };

  if (!window.PluginHost) return;

  PluginHost.register(PluginHost.HOOK_FEED_SET_ACTIVE, ([id, isCategory]) => {
    writeCookie(COOKIE_NAME, `${id},${isCategory ? 1 : 0}`, 604800);
  });

  PluginHost.register(PluginHost.HOOK_PARAMS_LOADED, () => {
    if (window.location.hash) return;

    const previous = readCookie(COOKIE_NAME);
    if (!/^-?\d+,[01]$/.test(previous)) return;

    const [f, c] = previous.split(',');
    // Defer until startup finishes loading the feed tree.
    window.setTimeout(() => window.App.Hash.set({ f, c }), 0);
  });
})();
JS;
  }
}
