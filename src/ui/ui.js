import { ABILITIES, MAX_LEVEL } from '../config.js';
import { wordmark } from './wordmark.js';

const ICONS = [
  '<path d="M5 4v8a7 7 0 0 0 14 0V4h-4.5v8a2.5 2.5 0 0 1-5 0V4z"/><path d="M5 8h4.5M14.5 8H19" class="cut"/>',
  '<path d="M12 2.5 20 6v6c0 5-3.5 8-8 9.700C7.5 20 4 17 4 12V6z"/><path d="M12 6.5v10.5" class="cut"/>',
  '<path d="M4 20 12 13l8 7v-5l-8-7-8 7zM4 11l8-7 8 7V8.5L12 1.5 4 8.5z"/>',
  '<path d="M8 2h8l5 5v8l-5 5H8l-5-5V7z"/><path d="m8.5 7.5 7 7m0-7-7 7" class="cut"/>',
];
const icon = (i) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[i]}</svg>`;
const fmt = new Intl.NumberFormat('en-US');
const $ = (id) => document.getElementById(id);

const ENDINGS = {
  caught: ['Caught', 'Two stumbles close together and the Warden had you.'],
  crash: ['Struck down', 'You hit the stone. The Warden did the rest.'],
  wall: ['Missed the turn', 'Turn when the lit gateway comes level with you.'],
  fall: ['Lost to the clouds', 'The causeway ended before your jump did.'],
};

export class UI {
  constructor(save, on) {
    this.save = save;
    this.on = on;
    this.shown = {};
    this.from = 'menu';
    $('title').innerHTML = wordmark('ASHLAR');
    $('bars').innerHTML = ABILITIES.map((a, i) => `<li style="--c:${a.color}" hidden>${icon(i)}<span>${a.name}</span><i><b></b></i></li>`).join('');
    this.bars = [...$('bars').children].map((li) => ({ li, fill: li.querySelector('b'), on: false }));
    $('shop-list').innerHTML = ABILITIES.map(
      (a, i) => `<li style="--c:${a.color}">
        <span class="glyph">${icon(i)}</span>
        <div><h3>${a.name}</h3><p></p><div class="courses" role="img">${'<i></i>'.repeat(MAX_LEVEL)}</div></div>
        <button type="button" data-buy="${i}"></button></li>`,
    ).join('');

    const click = (id, fn) => $(id).addEventListener('click', (e) => { e.currentTarget.blur(); fn(); });
    click('play', on.play);
    click('again', on.restart);
    click('home', on.home);
    click('resume', on.pause);
    click('quit', on.home);
    click('pause-btn', on.pause);
    for (const id of ['open-shop', 'open-shop-2']) click(id, () => this.openShop());
    click('close-shop', () => this.show(this.from));
    $('slot').addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); on.ability(); });
    $('shop-list').addEventListener('click', (e) => {
      const b = e.target.closest('[data-buy]');
      if (b) { on.buy(+b.dataset.buy); this.drawShop(); }
    });
    $('reset').addEventListener('click', () => this.confirmReset());
    for (const el of document.querySelectorAll('[data-setting]')) {
      el.addEventListener('click', () => on.setting(el.dataset.setting));
    }
    this.refresh();
  }

  /** screen: menu, shop, over, pause or play */
  show(screen) {
    this.screen = screen;
    for (const s of ['menu', 'shop', 'over', 'pause']) $(s).hidden = s !== screen;
    $('hud').hidden = screen !== 'play' && screen !== 'pause';
    document.body.dataset.screen = screen;
    this.disarm();
    const focus = { menu: 'play', over: 'again', pause: 'resume', shop: 'close-shop' }[screen];
    if (focus) $(focus).focus({ preventScroll: true, focusVisible: false });
    if (screen === 'menu') this.refresh();
  }

  openShop() {
    this.from = this.screen;
    this.drawShop();
    this.show('shop');
  }

  refresh() {
    const d = this.save.data;
    $('best').textContent = d.bestDistance ? `${fmt.format(d.bestDistance)} m` : 'No runs yet';
    $('high').textContent = fmt.format(d.highScore);
    $('bank').textContent = fmt.format(d.banked);
    $('over-bank').textContent = fmt.format(d.banked);
    for (const el of document.querySelectorAll('[data-setting]')) {
      const k = el.dataset.setting;
      const v = d.settings[k];
      el.querySelector('b').textContent = k === 'quality' ? { auto: 'Auto', high: 'High', low: 'Low' }[v] : (k === 'muted' ? !v : v) ? 'On' : 'Off';
    }
  }

  drawShop() {
    this.refresh();
    $('shop-bank').textContent = fmt.format(this.save.data.banked);
    [...$('shop-list').children].forEach((li, i) => {
      const l = this.save.level(i);
      const cost = this.save.cost(i);
      const a = ABILITIES[i];
      li.querySelector('p').textContent = a.describe(l) + (cost === null ? '' : `. Next: ${this.next(i, l)}`);
      const c = li.querySelector('.courses');
      c.setAttribute('aria-label', `Level ${l + 1} of ${MAX_LEVEL}`);
      [...c.children].forEach((b, n) => b.classList.toggle('on', n <= l));
      const btn = li.querySelector('button');
      btn.disabled = cost === null || this.save.data.banked < cost;
      btn.innerHTML = cost === null ? 'Complete' : `Upgrade <b>${fmt.format(cost)}</b>`;
    });
  }

  next(i, l) {
    const a = ABILITIES[i];
    const parts = [`${a.duration[l + 1]} s`];
    if (a.radius) parts.unshift(`${a.radius[l + 1]} m`);
    if (a.speed) parts.unshift(`${a.speed[l + 1]}x`);
    if (a.tier && a.tier[l + 1] !== a.tier[l]) parts.unshift(`${a.tier[l + 1]}x`);
    return parts.join(', ');
  }

  confirmReset() {
    const b = $('reset');
    if (!b.classList.contains('armed')) {
      b.classList.add('armed');
      b.textContent = 'Erase coins, upgrades and records?';
      this.armT = setTimeout(() => this.disarm(), 4000);
      return;
    }
    this.on.reset();
    this.drawShop();
    this.disarm();
    b.textContent = 'Save reset';
  }

  disarm() {
    clearTimeout(this.armT);
    $('reset').classList.remove('armed');
    $('reset').textContent = 'Reset save';
  }

  text(id, v) {
    if (this.shown[id] === v) return;
    this.shown[id] = v;
    $(id).textContent = typeof v === 'number' ? fmt.format(v) : v;
  }

  /** Called ten times a second. Touches the DOM only where a value changed. */
  hud(g, abilities) {
    this.text('dist', Math.floor(g.distance));
    this.text('score', g.score);
    this.text('coins', g.coins);
    this.text('banked', this.save.data.banked);
    const held = abilities.held;
    const cooling = held >= 0 && abilities.cool[held] > 0;
    const label = held < 0 ? 'No relic' : cooling ? `Ready in ${Math.ceil(abilities.cool[held])} s` : ABILITIES[held].name;
    this.text('slot-name', label);
    if (this.shown.held !== held || this.shown.cooling !== cooling) {
      this.shown.held = held;
      this.shown.cooling = cooling;
      const slot = $('slot');
      slot.classList.toggle('full', held >= 0);
      slot.classList.toggle('cooling', cooling);
      slot.style.setProperty('--c', held >= 0 ? ABILITIES[held].color : 'transparent');
      $('slot-icon').innerHTML = held >= 0 ? icon(held) : '';
    }
    for (let i = 0; i < 4; i++) {
      const bar = this.bars[i];
      const left = abilities.time[i];
      if (left > 0 !== bar.on) {
        bar.on = left > 0;
        bar.li.hidden = !bar.on;
      }
      if (bar.on) bar.fill.style.transform = `scaleX(${(left / abilities.value(i, 'duration')).toFixed(3)})`;
    }
    const s = g.section;
    const window = s.len - g.d < Math.max(8.5, g.speed * 0.62) && !g.queuedTurn && g.state === 'run';
    this.text('turn', window ? (s.turn < 0 ? '‹' : '›') : '');
    document.body.classList.toggle('hunted', g.threat > 0);
  }

  toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.remove('go');
    void t.offsetWidth; // restart the animation
    t.classList.add('go');
  }

  stats(visible, text) {
    $('stats').hidden = !visible;
    if (visible) this.text('stats', text);
  }

  gameOver(kind, g) {
    $('over-title').textContent = ENDINGS[kind][0];
    $('over-why').textContent = ENDINGS[kind][1];
    $('over-dist').textContent = `${fmt.format(Math.floor(g.distance))} m`;
    $('over-score').textContent = fmt.format(g.score);
    $('over-coins').textContent = `+${fmt.format(g.coins)}`;
    $('over-dist').classList.toggle('record', g.best.distance);
    $('over-score').classList.toggle('record', g.best.score);
    this.refresh();
    this.show('over');
  }
}
