import { topography } from './places.js';
import { element, several, placesOf, save } from './lab.js';
import { picture } from './average.js';

// Independent components: find them, look at them, and take the blinks and the heartbeat out of what the viewer shows.

function icaView(lab) {
  const { $, now, say, run, halt, clear, lines, sortOf, remove } = lab;
  // What was found, the electrodes it was found in, and which components are ticked.
  let found = null, ticks = new Set(), beat = 0, turn = 0;

  /** The ticked head electrodes, or without any the contacts inside the skull, whatever the montage: components belong to what was recorded. */
  function heads() {
    const sort = lines()[0], some = (...kinds) => now().ticked.filter(c => kinds.includes(c.kind)), all = [sort && sortOf(sort) ? some(sortOf(sort)) : some('scalp', 'bipolar'), some('contact')].find(l => l.length) ?? [];
    return all.filter(c => c.rate === all[0].rate);
  }
  const busy = () => $('lab').hasAttribute('aria-busy');
  function buttons() {
    $('find').textContent = busy() ? 'Stop' : 'Find components';
    $('find').disabled = !busy() && heads().length < 2;
    $('cut').hidden = !found; $('cut').disabled = !ticks.size;
    $('uncut').hidden = !now().without;
    $('keepcleaned').hidden = !now().without || sortOf(found?.channels[0] ?? {}) || busy();
  }
  function about() {
    const { without } = now();
    if (without) return `${several(without.components.length, 'component')} removed. The traces, the spectrum and the average use the cleaned signal.`;
    if (found) {
      const { ica } = found, against = [[ica.blinks, 'Blink'], [ica.heartbeats, 'Heartbeat']].map(([b, name]) => b.against.length ? `${name}: compared with ${b.against.map(l => now().r.signals.find(c => c.label === l)?.name ?? l).join(', ')}.` : `${name}: no channel to compare with.`);
      return [ticks.size ? 'The ticked components go with blinks or heartbeat more than the others do. Look at their maps before you remove them.' : 'No component stands out as blinks or heartbeat. You can still tick some.', ...against, ica.settled ? '' : 'The search ended before it had settled, so take the result with care.'].filter(Boolean).join(' ');
    }
    if (heads().length < 2) return 'This needs at least two head electrodes or MEG sensors, ticked in the list of channels.';
    return `Splits the ${heads().length} ${sortOf(heads()[0]) ? 'sensors' : 'head electrodes'} that are ticked in the viewer into independent sources, so that blinks and heartbeat can be taken out. It uses the whole recording and can take a while.`;
  }

  function find() {
    if (busy()) { halt(); rest(); return say(`Stopped. ${about()}`); }
    const channels = heads(), mine = ++turn, started = performance.now();
    found = null; ticks = new Set(); clear();
    run(ask => ask('ica', { channels, projections: now().montage.projections, notes: now().reading ? undefined : now().notes }), ica => {
      found = { ica, channels }; ticks = new Set([...ica.blinks.found, ...ica.heartbeats.found]);
      rows(); say(about());
    }).finally(() => { if (mine === turn) rest(); });
    // Nobody knows beforehand how many rounds it takes, so this counts the seconds and promises nothing.
    beat = setInterval(() => { $('spent').textContent = `${Math.round((performance.now() - started) / 1000)} s`; }, 1000);
    buttons();
  }
  function rest() { turn++; clearInterval(beat); $('spent').textContent = ''; buttons(); }

  async function rows() {
    const { ica, channels } = found, head = element('tr'), body = element('tbody'), top = element('thead'), n = ica.components, slots = [];
    // Differences of two electrodes have no place, and a map needs three.
    const mapped = placesOf(channels).filter(c => c.place !== undefined ? c.place : c).length > 2;
    head.append(...['Component', ...(mapped ? ['Map'] : []), 'Blink', 'Heartbeat'].map(t => element('th', t, { scope: 'col' }))); top.append(head);
    for (let k = 0; k < n; k++) {
      const tr = element('tr'), th = element('th', undefined, { scope: 'row' }), l = element('label'), c = element('input', undefined, { type: 'checkbox', checked: ticks.has(k) }), slot = element('td');
      c.onchange = () => { c.checked ? ticks.add(k) : ticks.delete(k); buttons(); };
      l.append(c, `Component ${k + 1}`); th.append(l); slots.push(slot);
      tr.append(th, ...(mapped ? [slot] : []), ...[ica.blinks, ica.heartbeats].map(b => {
        const td = element('td', b.against.length ? Math.abs(b.scores[k]).toFixed(2) : '–');
        td.style.setProperty('--much', `${(45 * Math.abs(b.scores[k])).toFixed(1)}%`); return td;
      }));
      body.append(tr);
    }
    $('table').replaceChildren(element('caption', 'Components, with how closely each goes with blinks and heartbeat, from 0 to 1'), top, body);
    // A map takes a moment, so the page gets a turn after each.
    for (const [k, slot] of slots.entries()) {
      await new Promise(go => setTimeout(go));
      if (!slot.isConnected) return;
      try { slot.append(picture(await topography(channels.map((_, i) => ica.mixing[i * n + k]), placesOf(channels), { size: 160 }), `Head map of component ${k + 1}`)); } catch { return; }
    }
  }

  $('find').onclick = find;
  $('cut').onclick = () => { remove({ ica: found.ica, components: [...ticks].sort((a, b) => a - b) }); say(about()); buttons(); };
  $('keepcleaned').onclick = () => {
    const { r, without, notes, reading } = now(), rate = r.channels[without.ica.channels[0]].rate, channels = r.signals.filter(c => c.rate === rate && c.kind !== 'mag' && c.kind !== 'grad');
    clear(); run(ask => ask('keep', { name: 'cleaned', channels, without, notes: reading ? undefined : notes }), files => {
      for (const f of files) save(f.name, f);
      say('Saved as cleaned.vhdr, cleaned.eeg and cleaned.vmrk. Keep the three files together.');
    }).finally(() => { if (found) rows(); buttons(); });
    buttons();
  };
  $('uncut').onclick = () => { remove(undefined); say(about()); buttons(); $('find').focus(); };
  return { show() {}, run() { rest(); if (found) rows(); say(about()); buttons(); }, forget() { found = null; ticks = new Set(); } };
}
export { icaView };
