/**
 * Keyboard, swipe and tap input. Actions fire on keydown or as soon as a swipe
 * passes the threshold, not on release, so there is no added latency.
 */
const KEYS = {
  ArrowLeft: 'left', KeyA: 'left',
  ArrowRight: 'right', KeyD: 'right',
  ArrowUp: 'jump', KeyW: 'jump', Space: 'jump',
  ArrowDown: 'slide', KeyS: 'slide',
  KeyE: 'ability', ShiftLeft: 'ability', ShiftRight: 'ability',
  KeyF: 'fps', KeyT: 'studio', KeyB: 'dof', KeyM: 'mute',
  KeyP: 'pause', Escape: 'pause',
};
const SWIPE = 26;

export class Input {
  constructor(surface, onAction) {
    let id = -1;
    let x = 0;
    let y = 0;

    addEventListener('keydown', (e) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = e.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || e.target.isContentEditable) return;
      const action = KEYS[e.code];
      if (!action) return;
      // Space on a focused button should press the button.
      if (tag === 'BUTTON' && e.code === 'Space') return;
      if (onAction(action)) e.preventDefault();
    });

    surface.addEventListener('pointerdown', (e) => {
      id = e.pointerId;
      x = e.clientX;
      y = e.clientY;
    });
    surface.addEventListener('pointermove', (e) => {
      if (e.pointerId !== id) return;
      const dx = e.clientX - x;
      const dy = e.clientY - y;
      if (Math.abs(dx) < SWIPE && Math.abs(dy) < SWIPE) return;
      if (Math.abs(dx) > Math.abs(dy)) onAction(dx > 0 ? 'right' : 'left');
      else onAction(dy > 0 ? 'slide' : 'jump');
      id = -1; // one action per swipe
    });
    const end = (e) => {
      if (e.pointerId === id) id = -1;
    };
    surface.addEventListener('pointerup', end);
    surface.addEventListener('pointercancel', end);
  }
}
