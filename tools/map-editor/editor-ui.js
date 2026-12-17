(() => {
  const focusButton = document.getElementById('focusMap');
  function toggleFocus() {
    const active = document.body.classList.toggle('mapFocus');
    focusButton.setAttribute('aria-pressed', String(active));
    focusButton.textContent = active ? '恢复面板' : '专注画布';
    // 面板显隐会改变画布矩形，复用各编辑器已有的标尺和坐标缓存刷新。
    window.dispatchEvent(new Event('resize'));
  }
  function handleShortcut(event) {
    if (event.key.toLowerCase() !== 'f' || event.repeat || event.ctrlKey || event.metaKey ||
        event.altKey || event.isComposing || event.defaultPrevented) return;
    if (event.target.closest('input, textarea, select, [contenteditable]') ||
        document.querySelector('[role="dialog"]:not([hidden])')?.getClientRects().length) return;
    event.preventDefault();
    toggleFocus();
  }
  focusButton.addEventListener('click', toggleFocus);
  window.addEventListener('keydown', handleShortcut);
  document.querySelectorAll('#tools button, #segBrush button').forEach((button, index) => {
    if (index >= 9) return;
    button.dataset.shortcut = String(index + 1);
    button.setAttribute('aria-keyshortcuts', button.dataset.shortcut);
  });
})();
