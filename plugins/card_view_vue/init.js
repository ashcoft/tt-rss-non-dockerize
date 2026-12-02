/* global PluginHost */
(function () {
  const FRAME_CLASS = 'card-view-vue';

  const apply = () => {
    const frame = document.getElementById('headlines-frame');
    if (!frame) return;
    frame.classList.toggle(FRAME_CLASS, frame.classList.contains('cdm'));
  };

  if (window.PluginHost && typeof window.PluginHost.register === 'function') {
    PluginHost.register(PluginHost.HOOK_HEADLINES_RENDERED, apply);
  }
})();
