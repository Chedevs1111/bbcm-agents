// The glint on the glass follows the pointer.
addEventListener('pointermove', (e) => {
  const pane = e.target.closest?.('.pane');
  if (!pane) return;
  const box = pane.getBoundingClientRect();
  pane.style.setProperty('--mx', `${e.clientX - box.left}px`);
  pane.style.setProperty('--my', `${e.clientY - box.top}px`);
}, { passive: true });
