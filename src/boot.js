import '@fontsource/saira-semi-condensed/latin-400.css';
import '@fontsource/saira-semi-condensed/latin-600.css';
import './ui/style.css';

/** Entry point. Checks that the browser can draw the game before loading any of it. */
function hasWebGL2() {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    gl?.getExtension('WEBGL_lose_context')?.loseContext(); // the game makes its own
    return !!gl;
  } catch {
    return false;
  }
}

function fail(id) {
  document.getElementById(id).hidden = false;
  document.querySelector(`#${id} button`).focus({ focusVisible: false });
}

for (const b of document.querySelectorAll('[data-reload]')) b.addEventListener('click', () => location.reload());

if (hasWebGL2()) {
  import('./main.js').catch((err) => {
    console.error('ASHLAR could not start', err);
    for (const el of document.querySelectorAll('.screen, #hud')) el.hidden = true;
    fail('broken');
  });
} else fail('unsupported');
