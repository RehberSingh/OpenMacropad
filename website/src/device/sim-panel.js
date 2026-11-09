// Debug mode's Hardware simulator card: buttons that fake every device event
// the flashing UI reacts to. It stacks above the model control panel.
import { CONTROL_TYPES, PRESETS } from './presets.js';

const SCENARIOS = [
  ['happy', 'Happy path'],
  ['wrong-chip', 'Wrong chip'],
  ['override', 'Override → preset 6'],
  ['fail-verify', 'Fail at verify'],
  ['flaky', 'Flaky contact'],
  ['hub-update', 'Hub update'],
];

function field(label, control) {
  return `<label class="sim-field"><span>${label}</span>${control}</label>`;
}

function select(name, options, value) {
  return `<select data-sim="${name}">${options.map(([v, text]) => `<option value="${v}"${String(v) === String(value) ? ' selected' : ''}>${text}</option>`).join('')}</select>`;
}

export function createSimPanel(sim, { onScenario }) {
  const card = document.createElement('details');
  card.className = 'sim-panel';
  card.id = 'sim-panel';
  card.hidden = true;
  const dipOptions = Array.from({ length: 16 }, (_, dip) => [dip, `${dip}${PRESETS.find((p) => p.number === dip) ? ` · ${PRESETS.find((p) => p.number === dip).name}` : ''}`]);
  const onChipOptions = [['blank', 'Blank chip'], ['unknown', 'Unknown firmware'], ...PRESETS.map((p) => [p.name, `${p.name} v0.1.0`])];
  card.innerHTML = `
    <summary>
      <span class="control-panel-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="2"/><path d="M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3"/></svg></span>
      <span class="control-panel-title">Hardware simulator<small>Fake boards for testing</small></span>
      <span class="sim-badge">SIM</span>
      <svg class="control-panel-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
    </summary>
    <div class="sim-body">
      <section class="sim-group">
        <h3>ST-Link</h3>
        <div class="sim-row">
          <button type="button" data-act="plug">Plug probe</button>
          <button type="button" data-act="unplug">Unplug</button>
          <button type="button" data-act="flaky">Flaky contact</button>
        </div>
        <div class="sim-grid">
          ${field('Target', select('target', [['g030', 'STM32G030'], ['g071', 'STM32G071 (wrong)'], ['', 'None']], 'g030'))}
          ${field('DIP', select('dip', dipOptions, 2))}
          ${field('On chip', select('onChip', onChipOptions, 'blank'))}
          <label class="sim-check"><input type="checkbox" data-sim="extra"> Second probe</label>
        </div>
      </section>
      <section class="sim-group">
        <h3>Pico</h3>
        <div class="sim-row">
          <button type="button" data-act="bootsel">BOOTSEL</button>
          <button type="button" data-act="hub-old">Hub v0.0.9</button>
          <button type="button" data-act="unplug-pico">Unplug</button>
        </div>
      </section>
      <section class="sim-group">
        <h3>Flash</h3>
        <div class="sim-grid">
          ${field('Outcome', select('outcome', [['success', 'Success'], ['fail-connect', 'Fail at connect'], ['fail-erase', 'Fail at erase'], ['fail-program', 'Fail at program'], ['fail-verify', 'Fail at verify'], ['timeout', 'Timeout']], 'success'))}
          ${field('Speed', '<input type="range" data-sim="speed" min="0.25" max="4" step="0.25" value="1"><output data-sim-out="speed">1×</output>')}
          <label class="sim-check"><input type="checkbox" data-sim="chunky"> Chunky progress</label>
        </div>
      </section>
      <section class="sim-group">
        <h3>Live input</h3>
        <label class="sim-check"><input type="checkbox" data-sim="noLive"> Firmware without live input</label>
        <div class="sim-row">
          ${select('key', [], '')}
          <button type="button" data-act="tap">Press</button>
          <button type="button" data-act="hold" aria-pressed="false">Hold</button>
        </div>
        <div class="sim-row">
          ${select('enc', [], '')}
          <button type="button" data-act="enc-down" aria-label="Turn anticlockwise">−</button>
          <button type="button" data-act="enc-up" aria-label="Turn clockwise">+</button>
          <button type="button" data-act="spin">Spin</button>
        </div>
        <div class="sim-row">
          ${select('analog', [], '')}
          <input type="range" data-sim="analogValue" min="0" max="127" value="64" aria-label="Value">
          <output data-sim-out="analogValue">64</output>
        </div>
        <label class="sim-check"><input type="checkbox" data-sim="random"> Random activity</label>
      </section>
      <section class="sim-group">
        <h3>Scenarios</h3>
        <div class="sim-scenarios">${SCENARIOS.map(([id, text]) => `<button type="button" data-scenario="${id}">${text}</button>`).join('')}</div>
      </section>
    </div>`;

  const q = (selector) => card.querySelector(selector);
  const value = (name) => q(`[data-sim="${name}"]`);
  let holding = null;

  const probeOptions = () => ({
    chip: value('target').value || 'g030',
    target: Boolean(value('target').value),
    dip: Number(value('dip').value),
    onChip: ['blank', 'unknown'].includes(value('onChip').value) ? value('onChip').value : { preset: value('onChip').value, version: '0.1.0' },
    liveState: !value('noLive').checked,
  });

  // Control pickers follow the firmware the simulated board is running
  function refreshControls() {
    const controls = sim.controls();
    const fill = (name, list) => {
      const el = value(name);
      const previous = el.value;
      el.replaceChildren(...list.map((control) => new Option(`${control.type} ${control.id}`, String(control.id))));
      if (list.some((control) => String(control.id) === previous)) el.value = previous;
      el.disabled = !list.length;
    };
    fill('key', controls.filter((c) => c.type === 'key' || c.type === 'encoder'));
    fill('enc', controls.filter((c) => c.type === 'encoder'));
    fill('analog', controls.filter((c) => c.type === 'pot' || c.type === 'fader'));
  }

  function sync() {
    const { probe, extraProbe, random } = sim.state;
    q('[data-act="plug"]').textContent = probe ? 'Replug probe' : 'Plug probe';
    value('extra').checked = extraProbe;
    value('random').checked = random;
    if (probe?.target) {
      value('dip').value = String(probe.target.dip);
      const onChip = probe.target.onChip;
      value('onChip').value = typeof onChip === 'object' ? onChip.preset : onChip;
      value('noLive').checked = !probe.target.liveState;
    }
    value('outcome').value = sim.options.outcome;
    value('speed').value = String(sim.options.speed);
    q('[data-sim-out="speed"]').textContent = `${sim.options.speed}×`;
    value('chunky').checked = sim.options.chunky;
    refreshControls();
  }

  card.addEventListener('click', (event) => {
    const act = event.target.closest('[data-act]')?.dataset.act;
    const scenario = event.target.closest('[data-scenario]')?.dataset.scenario;
    if (scenario) onScenario(scenario);
    if (!act) return;
    const keyId = Number(value('key').value);
    const encId = Number(value('enc').value);
    if (act === 'plug') sim.plugProbe(probeOptions());
    else if (act === 'unplug') sim.unplugProbe();
    else if (act === 'flaky') sim.flaky();
    else if (act === 'bootsel') sim.plugPico('bootsel');
    else if (act === 'hub-old') sim.plugPico('running', '0.0.9');
    else if (act === 'unplug-pico') sim.unplugPico();
    else if (act === 'tap') sim.tapKey(keyId);
    else if (act === 'hold') {
      const button = event.target.closest('button');
      const type = sim.controlType(keyId) === 'encoder' ? CONTROL_TYPES.ENC_PUSH : CONTROL_TYPES.KEY;
      if (holding === null) {
        holding = { id: keyId, type };
        sim.sendLive(keyId, type, 1);
        button.setAttribute('aria-pressed', 'true');
      } else {
        sim.sendLive(holding.id, holding.type, 0);
        holding = null;
        button.setAttribute('aria-pressed', 'false');
      }
    } else if (act === 'enc-down') sim.sendLive(encId, CONTROL_TYPES.ENC, -1);
    else if (act === 'enc-up') sim.sendLive(encId, CONTROL_TYPES.ENC, 1);
    else if (act === 'spin') sim.sendLive(encId, CONTROL_TYPES.ENC, 36);
    sync();
  });

  card.addEventListener('change', (event) => {
    const name = event.target.dataset.sim;
    if (!name) return;
    if (name === 'target') sim.setTarget(event.target.value || null);
    else if (name === 'dip') sim.setDip(Number(event.target.value));
    else if (name === 'onChip') sim.setOnChip(probeOptions().onChip);
    else if (name === 'noLive') sim.setLiveState(!event.target.checked);
    else if (name === 'extra') sim.setExtraProbe(event.target.checked);
    else if (name === 'outcome') sim.options.outcome = event.target.value;
    else if (name === 'chunky') sim.options.chunky = event.target.checked;
    else if (name === 'random') {
      if (event.target.checked) sim.startRandom();
      else sim.stopRandom();
    }
    sync();
  });

  card.addEventListener('input', (event) => {
    const name = event.target.dataset.sim;
    if (name === 'speed') {
      sim.options.speed = Number(event.target.value);
      q('[data-sim-out="speed"]').textContent = `${sim.options.speed}×`;
    } else if (name === 'analogValue') {
      const id = Number(value('analog').value);
      const type = sim.controlType(id) === 'pot' ? CONTROL_TYPES.POT : CONTROL_TYPES.FADER;
      q('[data-sim-out="analogValue"]').textContent = event.target.value;
      sim.sendLive(id, type, Number(event.target.value));
    }
  });

  sync();
  return { card, sync };
}
