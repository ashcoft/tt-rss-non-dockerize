/* global PluginHost, App, Article, Headlines, Feeds, Notify, xhr, PluginDialog, __ */
(function () {
  const escape = (value) => window.App?.escapeHtml ? window.App.escapeHtml(value) : String(value ?? '');

  const render = (element, reply) => {
    const rows = (reply.params ?? []).map((param) => {
      const values = param.should_redact
        ? `<td class="redacted gray">redacted</td><td class="redacted gray">${escape(param.env_val)}</td><td class="redacted gray">${escape(param.default_val)}</td>`
        : `<td class="${[param.env_val, param.default_val].includes(param.effective_val) ? 'green' : 'red'}">${escape(param.effective_val)}</td>` +
          `<td class="${param.effective_val === param.env_val ? 'green' : 'red'}">${escape(param.env_val)}</td>` +
          `<td class="gray">${escape(param.default_val)}</td>`;
      return `<tr title="${escape(param.doc_comment)}">` +
        `<td><span class="envvar_prefix">${escape(reply.envvar_prefix)}</span>${escape(param.name)}</td>` +
        values +
        `<td>${escape(param.type_hint)}</td></tr>`;
    }).join('');

    element.innerHTML = `
      <style type="text/css">
        #config-items-list { text-align: left; border-spacing: 0; }
        #config-items-list .envvar_prefix { opacity: 0.4; }
        #config-items-list th { border-bottom: 1px solid #000; }
        #config-items-list tbody tr:hover { background: #eee; }
        #config-items-list tbody td { padding: 5px; }
        #config-items-list tbody td.redacted { color: rgba(0, 0, 0, 0.4); }
        #config-items-list tbody td.green { background-color: rgba(0, 255, 0, 0.1); }
        #config-items-list tbody td.red { background-color: rgba(255, 0, 0, 0.1); }
        #config-items-list tbody td.gray { background-color: rgba(128, 128, 128, 0.1); }
        #config-items-list td:not(:last-child) { border-right: 1px solid #ccc; }
      </style>
      <p>${window.__('Configuration item descriptions may be found in %s.').replace('%s', '<a target="_blank" rel="noreferrer noopener" href="https://github.com/tt-rss/tt-rss/blob/main/classes/Config.php">classes/Config.php</a>')}</p>
      <table id="config-items-list">
        <thead><tr>
          <th>${window.__('Name')}</th>
          <th>${window.__('Effective Value')}</th>
          <th>${window.__('Environment Variable Value')}</th>
          <th>${window.__('Default Value')}</th>
          <th>${window.__('Type Hint')}</th>
        </tr></thead>
        <tbody>${rows}</tbody>
      </table>`;
  };

  window.Plugins = window.Plugins || {};
  window.Plugins.Prefs_Effective_Config = {
    load: function (element) {
      window.xhr.json('backend.php', {
        op: 'PluginHandler',
        plugin: 'prefs_effective_config',
        method: 'get_effective_config',
      }, (reply) => {
        if (!reply?.params) {
          element.textContent = window.__('Could not load the effective configuration.');
          return;
        }
        render(element, reply);
      });
    },
  };
})();
