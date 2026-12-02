/* global PluginHost, App, Article, Headlines, Feeds, Notify, xhr, PluginDialog, __ */
(function () {
  window.App = window.App || {};
  window.App.hotkey_actions = window.App.hotkey_actions || {};
  window.App.hotkey_actions.show_version = () => {
    const dialog = new window.PluginDialog({ title: window.__('Versions'), content: window.__('Loading, please wait...') });
    dialog.show();
    window.xhr.json('backend.php', { op: 'PluginHandler', plugin: 'version_info', method: 'get_version' }, (reply) => {
      if (!reply?.versions) {
        dialog.attr('content', window.__('Could not load version information.'));
        return;
      }
      const versions = reply.versions;
      const escape = window.App.escapeHtml ?? ((value) => String(value ?? ''));
      const ttrss = versions.ttrss ?? {};
      const ttrssText = ttrss.commit
        ? `<a target="_blank" rel="noreferrer noopener" href="https://github.com/tt-rss/tt-rss/commit/${escape(ttrss.commit)}">${escape(ttrss.version)} (${escape(ttrss.friendly_timestamp)})</a>`
        : escape(ttrss.version);
      const phpText = versions.php
        ? `<a target="_blank" rel="noreferrer noopener" href="https://www.php.net/ChangeLog-${escape(versions.php.PHP_MAJOR_VERSION)}.php#${escape(versions.php.PHP_VERSION)}">${escape(versions.php.PHP_VERSION)}</a>`
        : '';
      const alpineText = versions.alpine
        ? `<a target="_blank" rel="noreferrer noopener" href="https://git.alpinelinux.org/aports/log/?h=v${escape(versions.alpine)}">${escape(versions.alpine)}</a>`
        : '';
      const dbText = versions.db
        ? `<a target="_blank" rel="noreferrer noopener" href="https://www.postgresql.org/docs/release/">${escape(versions.db)}</a>`
        : '';
      dialog.attr('content', `
        <div id="version-info">
          <strong>tt-rss:</strong> ${ttrssText}
          ${phpText ? `<br><strong>PHP:</strong> ${phpText}` : ''}
          ${alpineText ? `<br><strong>Alpine Linux:</strong> ${alpineText}` : ''}
          ${dbText ? `<br><strong>Database:</strong> ${dbText}` : ''}
        </div>
        <hr>
        <a href="#" class="version-info-copy">${window.__('Copy to clipboard')}</a>
      `);
      const copy = dialog.node?.querySelector('.version-info-copy');
      if (copy) {
        copy.addEventListener('click', (event) => {
          event.preventDefault();
          const text = dialog.node.querySelector('#version-info')?.innerText ?? '';
          navigator.clipboard?.writeText(text);
        });
      }
    });
  };
})();
