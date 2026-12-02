/* global PluginHost, App, Article, Headlines, Feeds, Notify, xhr, PluginDialog, __ */
(function () {
  const state = {
    rows: [],
    resizeObserver: new ResizeObserver((entries) => entries.forEach((entry) => fitNextOf(entry.target))),
    mutationObserver: new MutationObserver((mutations) => {
      mutations.forEach((mutation) => {
        if (mutation.type === 'attributes' && mutation.attributeName === 'class') fitRow(mutation.target);
      });
    }),
    intersectionObserver: null,
  };
  const getColumns = () => {
    const frame = document.getElementById('headlines-frame');
    if (!frame) return 1;
    const grid = frame.querySelector('.headlines-grid') ?? frame;
    return window.getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean).length;
  };
  const fitRow = (row) => {
    if (!row || row.hasAttribute('data-content')) return;
    if (window.getComputedStyle(row).gridColumn !== 'auto / auto') { row.style.marginTop = '0px'; return; }
    const index = state.rows.indexOf(row);
    const previous = state.rows[index - getColumns()];
    if (!previous) return;
    if (window.getComputedStyle(previous).gridColumn !== 'auto / auto') { row.style.marginTop = '0px'; return; }
    const content = previous.querySelector('.content');
    const header = previous.querySelector('.header');
    if (!content || !header) return;
    row.style.marginTop = `${-(previous.offsetHeight - content.offsetHeight - header.offsetHeight)}px`;
  };
  const fitNextOf = (row) => {
    const next = state.rows[state.rows.indexOf(row) + getColumns()];
    if (next) fitRow(next);
  };
  const init = () => {
    if (!window.App?.isCombinedMode?.() || !window.App?.getInitParam?.('cdm_expanded') || !window.App?.getInitParam?.('cdm_enable_grid')) return;
    const root = document.getElementById('headlines-frame');
    if (!root) return;

    state.rows = [...document.querySelectorAll('div[id*=RROW]')];
    state.resizeObserver?.disconnect();
    state.mutationObserver?.disconnect();
    state.intersectionObserver?.disconnect();
    state.intersectionObserver = new IntersectionObserver((entries) => {
      entries.forEach((entry) => fitRow(entry.target));
    }, { root });

    state.rows.forEach((row) => {
      state.resizeObserver.observe(row);
      state.intersectionObserver.observe(row);
      state.mutationObserver.observe(row, { attributes: true });
    });
  };
  if (!window.PluginHost) return;
  PluginHost.register(PluginHost.HOOK_HEADLINES_RENDERED, () => { init(); return true; });
})();
