(() => {
  const MIN = 0.75, PADDING = 24, KEY = 'guidebook-theme';
  const root = document.documentElement;
  const dark = () => (root.dataset.theme || (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')) === 'dark';
  // Mermaid shrinks a wide diagram until it fits, text included. Here no diagram goes below 3/4 of its size
  // (16px text stays 12px): a left-to-right flowchart that would is drawn top to bottom, any other scrolls.
  // Each diagram keeps its source to redraw from. One in a closed block has no width: it is drawn when the block opens.
  const diagrams = window.mermaid ? [...document.querySelectorAll('pre.mermaid')].map((pre) => ({ pre, source: pre.textContent, stale: true })) : [];
  const render = async (d) => {
    const { pre, source } = d;
    d.stale = !pre.clientWidth;
    if (d.stale) return;
    const draw = async (text) => {
      pre.removeAttribute('data-processed');
      pre.textContent = text;
      await window.mermaid.run({ nodes: [pre], suppressErrors: true });
      return pre.querySelector('svg');
    };
    const least = (svg) => svg.viewBox.baseVal.width * MIN;
    let svg = await draw(source);
    if (svg && least(svg) > pre.clientWidth - PADDING && /^\s*(flowchart|graph)\s+LR\b/.test(source)) svg = await draw(source.replace('LR', 'TB'));
    if (svg) svg.style.minWidth = least(svg) + 'px';
  };
  let queue = Promise.resolve();
  const refresh = (onlyClosed) => {
    if (onlyClosed && !diagrams.some((d) => d.stale)) return queue;
    queue = queue.then(async () => {
      window.mermaid.initialize({ startOnLoad: false, theme: dark() ? 'dark' : 'default' });
      for (const d of diagrams) if (!onlyClosed || d.stale) await render(d);
    });
    return queue;
  };
  if (diagrams.length) {
    document.addEventListener('toggle', () => refresh(true), true);
    refresh(false);
  }

  const button = document.getElementById('theme');
  const label = () => { button.textContent = dark() ? 'Light' : 'Dark'; };
  button.hidden = false;
  label();
  button.addEventListener('click', () => {
    const next = dark() ? 'light' : 'dark';
    root.dataset.theme = next;
    try { window.localStorage.setItem(KEY, next); } catch (e) { /* storage blocked: the choice lasts for this visit */ }
    label();
    return diagrams.length ? refresh(false) : undefined;
  });

  // A link to a heading inside a closed block opens the blocks around it.
  const reveal = () => {
    const id = window.location.hash.slice(1);
    for (let n = id ? document.getElementById(decodeURIComponent(id)) : null; n; n = n.parentElement) if (n.tagName === 'DETAILS') n.open = true;
  };
  window.addEventListener('hashchange', reveal);
  reveal();
  return queue;
})();
