/* global PluginHost */
(function () {
  const FRAME_CLASS = 'card-view-vue';

  const apply = () => {
    const frame = document.getElementById('headlines-frame');
    if (!frame) return;

    const combined = frame.classList.contains('cdm');
    frame.classList.toggle(FRAME_CLASS, combined);
    if (!combined) return;

    for (const row of frame.querySelectorAll('.cdm')) {
      row.classList.add(FRAME_CLASS + '-item');
    }
  };

  if (window.PluginHost && typeof window.PluginHost.register === 'function') {
    PluginHost.register(PluginHost.HOOK_ARTICLE_RENDERED_CDM, apply);
    PluginHost.register(PluginHost.HOOK_HEADLINES_RENDERED, apply);
  }
})();
