// Debug mode's Hardware simulator card: buttons that fake every device event
// the flashing UI reacts to. It uses the model control panel's look (cards,
// key grids, steppers, sliders) and stacks above it.
import { CHIPS } from './sim.js';
import { CONTROL_TYPES, PRESETS } from './presets.js';

const ICON = '<svg viewBox="0 0 24 24"><rect x="5" y="5" width="14" height="14" rx="2"/><rect x="9" y="9" width="6" height="6" rx="1"/><path d="M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3"/></svg>';
const CHEVRON = '<svg class="control-panel-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m8 14 4-4 4 4" /></svg>';

const TARGETS = [['g030', 'G030'], ['g071', 'Wrong chip'], ['', 'None']];
const ON_CHIP = [['blank', 'Blank'], ['unknown', 'Unknown'], ...PRESETS.map((p) => [p.name, `Module ${p.number}`])];
const OUTCOMES = [
  ['success', 'Success'], ['fail-connect', 'Fail connect'], ['fail-erase', 'Fail erase'],
  ['fail-program', 'Fail program'], ['fail-verify', 'Fail verify'], ['timeout', 'Timeout'],
];
const SCENARIOS = [
  ['happy', 'Happy path'], ['wrong-chip', 'Wrong chip'], ['override', 'Override'],
  ['fail-verify', 'Fail verify'], ['flaky', 'Flaky contact'], ['hub-update', 'Hub update'],
];
const TYPE_NAMES = { key: 'Key', encoder: 'Encoder', pot: 'Pot', fader: 'Fader' };

function el(tag, className, html) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (html !== undefined) node.innerHTML = html;
  return node;
}

function keyButton(text, onClick) {
  const button = el('button', 'control-key');
  button.type = 'button';
  button.textContent = text;
  if (onClick) button.addEventListener('click', onClick);
  return button;
}

function plainButton(text, label, onClick) {
  const button = el('button', '', text);
  button.type = 'button';
  if (label) button.setAttribute('aria-label', label);
  if (onClick) button.addEventListener('click', onClick);
  return button;
}

function row(label, control, reading = null) {
  const wrap = el('div', 'control-row');
  const heading = el('div', 'control-row-heading');
  heading.append(el('label', '', label));
  if (reading) heading.append(reading);
  wrap.append(heading, control);
  return wrap;
}

// − value + over a fixed list, like the model panel's encoder stepper
function stepper(options, label, onChange) {
  const box = el('div', 'control-stepper');
  const value = el('span', 'sim-stepper-value');
  let index = 0;
  const show = () => { value.textContent = options[index][1]; };
  const step = (delta) => {
    index = (index + delta + options.length) % options.length;
    show();
    onChange(options[index][0]);
  };
  box.append(plainButton('−', `Previous ${label}`, () => step(-1)), value, plainButton('+', `Next ${label}`, () => step(1)));
  show();
  return {
    el: box,
    set(key) {
      const found = options.findIndex(([option]) => String(option) === String(key));
      if (found >= 0) index = found;
      show();
    },
  };
}

// A row of buttons where one is chosen
function segmented(options, onChange) {
  const box = el('div', 'control-key-grid sim-grid-3');
  const buttons = options.map(([key, text]) => {
    const button = keyButton(text, () => {
      onChange(key);
      set(key);
    });
    button.dataset.key = key;
    return button;
  });
  const set = (key) => buttons.forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.key === String(key))));
  box.append(...buttons);
  return { el: box, set };
}

function toggle(text, onChange) {
  const button = keyButton(text);
  button.setAttribute('aria-pressed', 'false');
  button.addEventListener('click', () => {
    const on = button.getAttribute('aria-pressed') !== 'true';
    button.setAttribute('aria-pressed', String(on));
    onChange(on);
  });
  return { el: button, set: (on) => button.setAttribute('aria-pressed', String(Boolean(on))) };
}

// Press while held, release on let go, like a real switch
function holdable(button, press, release) {
  let down = false;
  const start = () => { if (!down) { down = true; press(); } };
  const end = () => { if (down) { down = false; release(); } };
  button.addEventListener('pointerdown', start);
  ['pointerup', 'pointerleave', 'pointercancel'].forEach((type) => button.addEventListener(type, end));
  button.addEventListener('keydown', (event) => {
    if ((event.key === 'Enter' || event.key === ' ') && !event.repeat) { event.preventDefault(); start(); }
  });
  button.addEventListener('keyup', (event) => {
    if (event.key === 'Enter' || event.key === ' ') end();
  });
}

function section(title) {
  const group = el('section', 'control-module');
  const heading = el('h3', '', title);
  const chip = el('span', 'control-count');
  heading.append(chip);
  group.append(heading);
  return { group, chip };
}

function chipKey(target) {
  return Object.keys(CHIPS).find((key) => CHIPS[key].chipId === target.chipId);
}

export function createSimPanel(sim, { onScenario }) {
  const card = el('details', 'accessible-controls sim-panel');
  card.id = 'sim-panel';
  card.hidden = true;
  card.innerHTML = `
    <summary aria-label="Hardware simulator">
      <span class="control-panel-icon" aria-hidden="true">${ICON}</span>
      <span class="control-panel-title"><span>Hardware simulator</span><small>Boards, Pico &amp; flash results</small></span>
      ${CHEVRON}
    </summary>
    <div class="control-panel-body"></div>`;
  const body = card.querySelector('.control-panel-body');
  // Keep single-key viewer shortcuts out of the panel's buttons
  body.addEventListener('keydown', (event) => event.stopPropagation());

  // What the next plugged board looks like, kept in step with the simulator
  const next = { target: 'g030', dip: 2, onChip: 'blank', noLive: false };
  const probeOptions = () => ({
    chip: next.target || 'g030',
    target: Boolean(next.target),
    dip: next.dip,
    onChip: ['blank', 'unknown'].includes(next.onChip) ? next.onChip : { preset: next.onChip, version: '0.1.0' },
    liveState: !next.noLive,
  });

  // ---- ST-Link
  const probe = section('ST-Link');
  const probeButtons = el('div', 'control-key-grid sim-grid-3');
  probeButtons.append(
    keyButton('Plug', () => { sim.plugProbe(probeOptions()); sync(); }),
    keyButton('Unplug', () => { sim.unplugProbe(); sync(); }),
    keyButton('Flaky', () => { sim.flaky(); sync(); }),
  );
  const targetPick = segmented(TARGETS, (key) => { next.target = key; sim.setTarget(key || null); sync(); });
  const dipOptions = Array.from({ length: 16 }, (_, n) => [n, n >= 1 && n <= PRESETS.length ? `${n} · Module ${n}` : String(n)]);
  const dipStep = stepper(dipOptions, 'DIP', (n) => { next.dip = n; sim.setDip(n); sync(); });
  const chipStep = stepper(ON_CHIP, 'firmware on chip', (key) => { next.onChip = key; sim.setOnChip(probeOptions().onChip); sync(); });
  const extra = toggle('Second probe', (on) => { sim.setExtraProbe(on); sync(); });
  const probeRows = el('div', 'control-value-list');
  probeRows.append(row('Target', targetPick.el), row('DIP switch', dipStep.el), row('On chip', chipStep.el));
  const probeToggles = el('div', 'control-key-grid sim-grid-2');
  probeToggles.append(extra.el);
  probe.group.append(probeButtons, probeRows, probeToggles);

  // ---- Pico
  const pico = section('Pico');
  const picoButtons = el('div', 'control-key-grid sim-grid-3');
  picoButtons.append(
    keyButton('BOOTSEL', () => { sim.plugPico('bootsel'); sync(); }),
    keyButton('Old hub', () => { sim.plugPico('running', '0.0.9'); sync(); }),
    keyButton('Unplug', () => { sim.unplugPico(); sync(); }),
  );
  pico.group.append(picoButtons);

  // ---- Flashing
  const flashing = section('Flashing');
  const outcomeStep = stepper(OUTCOMES, 'outcome', (key) => { sim.options.outcome = key; sync(); });
  const speedOut = el('output', 'control-reading');
  const speed = el('input');
  Object.assign(speed, { type: 'range', min: '0.25', max: '4', step: '0.25', value: '1' });
  speed.setAttribute('aria-label', 'Flash speed');
  speed.addEventListener('input', () => {
    sim.options.speed = Number(speed.value);
    speedOut.textContent = `${sim.options.speed}×`;
  });
  const speedRow = row('Speed', speed, speedOut);
  speedRow.append(el('div', 'control-limits', '<span>0.25×</span><span>4×</span>'));
  const chunky = toggle('Chunky progress', (on) => { sim.options.chunky = on; });
  const flashRows = el('div', 'control-value-list');
  flashRows.append(row('Outcome', outcomeStep.el), speedRow);
  const flashToggles = el('div', 'control-key-grid sim-grid-2');
  flashToggles.append(chunky.el);
  flashing.group.append(flashRows, flashToggles);

  // ---- Live input: the controls of the firmware on the board
  const live = section('Live input');
  const noLiveToggle = toggle('No live input', (on) => { next.noLive = on; sim.setLiveState(!on); sync(); });
  const random = toggle('Random', (on) => { if (on) sim.startRandom(); else sim.stopRandom(); });
  const liveToggles = el('div', 'control-key-grid sim-grid-2');
  liveToggles.append(noLiveToggle.el, random.el);
  const liveControls = el('div', 'sim-live-controls');
  live.group.append(liveToggles, liveControls);
  let liveLayout = null;

  function buildLiveControls() {
    const controls = sim.controls();
    const layout = controls.map((c) => `${c.id}${c.type}`).join();
    if (layout === liveLayout) return;
    liveLayout = layout;
    liveControls.replaceChildren();
    if (!controls.length) {
      liveControls.append(el('p', 'control-panel-hint', 'Flash a module to try its controls.'));
      return;
    }
    const keys = el('div', 'control-key-grid');
    const values = el('div', 'control-value-list');
    controls.forEach((control) => {
      const name = `${TYPE_NAMES[control.type]} ${control.id}`;
      if (control.type === 'key') {
        const button = keyButton(name);
        holdable(button, () => sim.sendLive(control.id, CONTROL_TYPES.KEY, 1), () => sim.sendLive(control.id, CONTROL_TYPES.KEY, 0));
        keys.append(button);
      } else if (control.type === 'encoder') {
        const reading = el('output', 'control-reading', '0');
        let total = 0;
        const turn = (delta) => {
          total += delta;
          reading.textContent = String(total);
          sim.sendLive(control.id, CONTROL_TYPES.ENC, delta);
        };
        const push = plainButton('Push', `Push ${name}`);
        push.className = 'sim-push';
        holdable(push, () => sim.sendLive(control.id, CONTROL_TYPES.ENC_PUSH, 1), () => sim.sendLive(control.id, CONTROL_TYPES.ENC_PUSH, 0));
        const box = el('div', 'control-stepper');
        box.append(plainButton('−', `Turn ${name} anticlockwise`, () => turn(-1)), push, plainButton('+', `Turn ${name} clockwise`, () => turn(1)));
        values.append(row(name, box, reading));
      } else {
        const reading = el('output', 'control-reading', '64');
        const input = el('input');
        Object.assign(input, { type: 'range', min: '0', max: '127', value: '64' });
        input.setAttribute('aria-label', name);
        input.addEventListener('input', () => {
          reading.textContent = input.value;
          sim.sendLive(control.id, control.type === 'pot' ? CONTROL_TYPES.POT : CONTROL_TYPES.FADER, Number(input.value));
        });
        const valueRow = row(name, input, reading);
        valueRow.append(el('div', 'control-limits', '<span>0</span><span>127</span>'));
        values.append(valueRow);
      }
    });
    if (keys.childElementCount) liveControls.append(keys);
    if (values.childElementCount) liveControls.append(values);
  }

  // ---- Scenarios
  const scenarios = section('Scenarios');
  const scenarioButtons = el('div', 'control-key-grid sim-grid-2');
  SCENARIOS.forEach(([id, text]) => scenarioButtons.append(keyButton(text, () => onScenario(id))));
  scenarios.group.append(scenarioButtons);
  scenarios.chip.remove();

  body.append(probe.group, pico.group, flashing.group, live.group, scenarios.group);

  function sync() {
    const { probe: current, pico: picoState, extraProbe, random: randomOn } = sim.state;
    if (current) next.target = current.target ? chipKey(current.target) : '';
    if (current?.target) {
      next.dip = current.target.dip;
      next.onChip = typeof current.target.onChip === 'object' ? current.target.onChip.preset : current.target.onChip;
      next.noLive = !current.target.liveState;
    }
    probe.chip.textContent = !current ? 'Unplugged' : current.target ? CHIPS[next.target].chipName : 'No board';
    targetPick.set(next.target);
    dipStep.set(next.dip);
    chipStep.set(next.onChip);
    extra.set(extraProbe);
    pico.chip.textContent = !picoState ? 'Unplugged' : picoState.mode === 'bootsel' ? 'BOOTSEL' : `v${picoState.version}`;
    outcomeStep.set(sim.options.outcome);
    flashing.chip.textContent = OUTCOMES.find(([key]) => key === sim.options.outcome)[1];
    speed.value = String(sim.options.speed);
    speedOut.textContent = `${sim.options.speed}×`;
    chunky.set(sim.options.chunky);
    noLiveToggle.set(next.noLive);
    random.set(randomOn);
    const running = current?.target?.onChip?.preset;
    live.chip.textContent = running ? `Module ${PRESETS.find((p) => p.name === running).number}` : 'None';
    buildLiveControls();
  }

  sync();
  return { card, sync };
}
