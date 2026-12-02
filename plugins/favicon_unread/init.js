/* global PluginHost, App, Article, Headlines, Feeds, Notify, xhr, PluginDialog, __ */
(function () {
  const updateFaviconBadge = (unread = 0, fresh = 0) => {
    const canvas = document.createElement('canvas');
    canvas.width = 72;
    canvas.height = 72;
    if (!canvas.getContext) return;
    const link = document.querySelector("link[rel='shortcut icon']");
    if (!link) return;
    const context = canvas.getContext('2d');
    const image = new Image();
    image.src = 'images/favicon.png';
    image.onload = () => {
      if (unread > 0 || fresh > 0) {
        let count = unread;
        let background = '#2a89bc';
        let fontSize = '42px';
        if (fresh > 0) { count = fresh; background = '#3ea447'; }
        if (count > 99) { count = '∞'; fontSize = '52px'; }
        context.fillStyle = background;
        context.fillRect(0, 0, 72, 72);
        context.fillStyle = 'white';
        context.font = `bold ${fontSize} Segoe UI, sans-serif`;
        context.textAlign = 'center';
        context.fillText(count, 36, 50);
      } else {
        context.drawImage(image, 0, 0, 72, 72);
      }
      link.type = 'image/x-icon';
      link.href = canvas.toDataURL('image/x-icon');
    };
  };
  if (!window.PluginHost) return;
  PluginHost.register(PluginHost.HOOK_COUNTERS_PROCESSED, () => {
    updateFaviconBadge(window.App?.global_unread ?? 0, window.Feeds?.getUnread?.(-3, 0) ?? 0);
  });
})();
