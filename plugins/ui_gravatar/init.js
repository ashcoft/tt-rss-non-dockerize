/* global PluginHost, App, Article, Headlines, Feeds, Notify, xhr, PluginDialog, __ */
(function () {
  if (!window.PluginHost) return;
  PluginHost.register(PluginHost.HOOK_INIT_COMPLETE, () => {
    const button = document.querySelector('.toolbar-menu-button');
    if (!button) return true;
    button.innerHTML = "<img referrerpolicy='no-referrer' class='userpic-gravatar' src=\"https://secure.gravatar.com/avatar/%GRAVATAR_HASH%?s=96\" alt=\"\">";
    return true;
  });
})();
