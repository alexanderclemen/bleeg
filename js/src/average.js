import { topography } from './places.js';
import { element, several, largest, placesOf, distinct } from './lab.js';

// The mean around annotations, for one text or for two to compare.

const TONES = ['--mark', '--other'];
const LIMIT = 0.05;
const WHY = { outside: 'too close to the start or end', 'too-large': 'over the limit', pause: 'across a pause', 'marked-bad': 'marked as bad' };

function averageView(lab) {
  const { $, now, say, run, halt, clear, table, texts, offer, lines, sortOf } = lab;
  let got = null, labels = [], asked = null, test = null, kept = '', drawing = 0;
  /** What was typed, moved into the limits, also where it was typed. */
  const number = (id, least, most) => { const v = $(id).valueAsNumber, into = Math.min(most, Math.max(least, v)); if (into !== v && Number.isFinite(into)) $(id).value = into; return into; };

  function show() {
    const some = texts(), fresh = $('event').value === '';
    offer($('event'), [], some);
    if (fresh) { const again = some.find(([, k]) => k > 1); if (again) $('event').value = `at ${again[0]}`; }
    offer($('versus'), [new Option('Nothing', '')], some);
    for (const id of ['event', 'versus', 'what', 'before', 'after', 'reject']) $(id).disabled = !some.length;
    $('what').options[0].textContent = sortOf(lines()[0] ?? {}) ? 'Magnetic field' : 'Voltage';
    $('rejectunit').textContent = lines()[0]?.unit ?? 'µV';
    $('reject').disabled ||= Boolean($('what').value);
  }

  /** What the controls and the viewer say, for the library. */
  function options() {
    const { montage, notes, look, without } = now(), all = lines(), rates = all.map(c => c.rate);
    // One table of times needs one sample rate: the one that most lines have.
    const often = r => rates.filter(q => q === r).length, rate = rates.reduce((a, b) => often(b) > often(a) ? b : a, rates[0]);
    const before = number('before', 0, 60), after = number('after', 0, 60), limit = $('reject').value === '' ? 0 : number('reject', 0, 1e6);
    const first = $('event').value.slice(3), second = $('versus').value, power = $('what').value ? $('what').value.split(':').map(Number) : undefined;
    // The viewer's cuts would take the band away. Its mains filter also has to catch the multiples inside.
    const { notch } = look, filters = power ? { low: 0, high: 0, notch: notch ? Array.from({ length: Math.max(1, Math.min(8, Math.ceil(power[1] / notch))) }, (_, k) => (k + 1) * notch) : 0, power } : look;
    return {
      skipped: all.length - often(rate),
      ask: { ...montage, ...filters, without, channels: all.filter(c => c.rate === rate), events: second ? [first, second.slice(3)] : [first], notes, before, after, baseline: before > 0 ? [-before, 0] : null, reject: power || !limit ? 0 : { [sortOf(all[0]) || 'eeg']: limit } },
    };
  }
  const drop = () => { drawing++; got = test = null; clear(); $('test').hidden = true; };

  function compute() {
    $('reject').disabled = Boolean($('what').value);
    for (const o of $('versus').options) o.disabled = o.value !== '' && o.value === $('event').value;
    if ($('versus').selectedOptions[0]?.disabled) $('versus').value = '';
    halt(); drop();
    // An average over the part that is read so far would look like one over all.
    if (now().reading) return say('The annotations are still being read …');
    if (!now().notes.length) return say('This file has no annotations, so there is nothing to average around.');
    const o = options(), { before, after, reject, channels } = asked = o.ask;
    if (!channels.length) return say('No voltages are on screen.');
    if (![before, after, ...Object.values(reject)].every(Number.isFinite)) return say('Enter the seconds before and after as numbers.');
    if (before + after <= 0) return say('The epochs need some length: enter seconds before or after.');
    run(ask => ask('average', asked), all => {
      got = all; labels = distinct(all[0].lines.map(l => l.label));
      result(o.skipped);
    }, drop);
  }

  function result(skipped) {
    const { events, low, high, notch, power } = asked, some = got.filter(g => g.count), first = got[0], two = got.length > 1;
    const counts = got.map((g, i) => {
      const why = Object.entries(WHY).map(([k, t]) => [g.dropped.filter(d => d.why === k).length, t]).filter(([n]) => n).map(([n, t]) => `${n} ${t}`);
      return `${events[i] || '(no text)'}: ${several(g.count, 'epoch')} kept, ${g.dropped.length} dropped${why.length ? ` (${why.join(', ')})` : ''}.`;
    });
    const filters = [low && `low cut ${low} Hz`, high && `high cut ${high} Hz`, notch && `mains filter ${[notch].flat().join(', ')} Hz`].filter(Boolean).join(', ');
    kept = counts.join(' ');
    const size = first.times.length, gone = labels.filter((_, k) => some.some(g => g.mean.subarray(k * size, (k + 1) * size).some(Number.isNaN))).length;
    const notes = [...counts, power ? `Power from ${power[0]} to ${power[1]} Hz, ${filters || 'no mains filter'}. The other filters and the limit of the viewer are off for this.` : `Filters of the viewer: ${filters || 'off'}.`, asked.without ? `${several(asked.without.components.length, 'component')} removed.` : '', asked.baseline ? 'The mean before 0 s is subtracted.' : '', 'The band is the standard error.', gone ? `${several(gone, 'channel')} without a mean, because values are missing.` : '', skipped ? `${several(skipped, 'channel')} with another sample rate left out.` : ''];
    if (some.length < got.length) return say(`${kept} Nothing is left to average.`);

    // Only for electrodes there is the custom of drawing negative upwards.
    const up = sortOf(asked.channels[0]) ? 1 : now().up, n = first.times.length, x = first.times, part = (v, k) => v.subarray(k * n, (k + 1) * n);
    lab.plot({
      x0: x[0], x1: x[n - 1], unit: 's', what: power ? 'dB' : `${first.lines[0].unit}, ${up < 0 ? 'negative' : 'positive'} up`, name: 'Time around the annotation', zero: true, up: power ? 1 : up, others: !two, stretches,
      lines: labels.flatMap((label, k) => got.map((g, i) => ({ label, of: events[i] || '(no text)', tone: TONES[i], x, y: part(g.mean, k), error: g.count > 1 ? part(g.error, k) : null }))),
    });
    $('legend').replaceChildren(...got.map((g, i) => { const s = element('span', `${events[i] || '(no text)'}, ${several(g.count, 'epoch')}`); s.style.setProperty('--tone', `var(${TONES[i]})`); return s; }));

    const most = largest(got.map(g => g.mean));
    const ends = (v, sign) => { let k = 0; v.forEach((q, i) => { if (sign * q > sign * v[k]) k = i; }); return sign * v[k] > 0 ? [[v[k].toFixed(1), Math.abs(v[k]) / most], [`${x[k].toFixed(3)} s`]] : [['–'], ['–']]; };
    const four = ['Most negative', 'at', 'Most positive', 'at'];
    table('Largest negative and positive value of the mean, and when', two ? [[['']].concat(events.map(e => [e || '(no text)', 4])), [['Channel'], ...events.flatMap(() => four.map(t => [t]))]] : [[['Channel'], ...four.map(t => [t])]],
      labels.map((label, k) => [label, got.flatMap(g => [...ends(part(g.mean, k), -1), ...ends(part(g.mean, k), 1)])]));
    $('test').hidden = !two; $('test').disabled = got.some(g => g.count < 2); $('test').title = $('test').disabled ? 'This needs at least two epochs of each.' : '';
    say(notes.filter(Boolean).join(' '));
    // Start where the picked channel is furthest from zero, so that the map shows something at once.
    const own = part(first.mean, Math.max(0, labels.indexOf(picked())));
    let peak = 0; own.forEach((v, i) => { if (Math.abs(v) > Math.abs(own[peak])) peak = i; });
    lab.move(x[peak]);
  }
  const picked = () => $('table').querySelector('tr.on')?.dataset.line;

  /** The head at the time that is marked, one for each condition, all in one scale of colours. */
  async function moved(at) {
    const mine = ++drawing;
    if (!got) return;
    const { times, lines } = got[0], n = times.length, k = Math.max(0, Math.min(n - 1, Math.round((at - times[0]) * got[0].rate)));
    // Two gradiometers at one place are shown as one strength without a sign.
    const names = placesOf(asked.channels), strength = asked.channels[0].kind === 'grad';
    await new Promise(requestAnimationFrame);
    if (mine !== drawing) return;
    const most = largest(got.map(g => g.mean));
    try {
      const maps = await Promise.all(got.map(g => topography(Float64Array.from(lines, (_, i) => g.mean[i * n + k]), names, { limit: most, size: 240, ...strength && (asked.power ? { unit: 'dB' } : { kind: 'power' }) })));
      if (mine !== drawing) return;
      $('maps').replaceChildren(...maps.map((svg, i) => picture(svg, `Head map of ${asked.events[i]} at ${times[k].toFixed(3)} s`, got.length > 1 ? asked.events[i] : '')), element('div', `${times[k].toFixed(3)} s, full colour at ${+most.toPrecision(2)} ${lines[0].unit}, ${strength && !asked.power ? 'the two gradiometers at each place joined' : 'red is positive'}`));
    } catch { if (mine === drawing) $('maps').replaceChildren(); }
  }

  function stretches(label) {
    if (!test) return [];
    const n = got[0].times.length, line = labels.indexOf(label), { times, rate } = got[0], out = [];
    for (const c of test.clusters) if (c.p < LIMIT) {
      const own = Array.from(c.members).filter(m => Math.floor(m / n) === line).map(m => m % n).sort((a, b) => a - b);
      for (let i = 0, from = 0; i < own.length; i++) if (own[i + 1] !== own[i] + 1) { out.push([times[own[from]], times[own[i]] + 1 / rate, c]); from = i + 1; }
    }
    return out.sort((a, b) => a[0] - b[0]);
  }
  function verdict(label) {
    if (!test) return;
    const [a, b] = asked.events, many = test.clusters.filter(c => c.p < LIMIT).length, here = stretches(label);
    const chance = p => `p ${p < 0.001 ? '< 0.001' : `= ${p.toFixed(3)}`}`;
    const lead = Math.min(1, ...test.clusters.map(c => c.p));
    if (!many) return say(`${kept} No reliable difference between ${a} and ${b} (smallest ${chance(lead)}). That doesn't show that they are the same: there may be too few epochs.`);
    const parts = [...new Set(here.map(([, , c]) => c))].map(c => {
      const own = here.filter(h => h[2] === c);
      return `${own.length > 1 ? `in ${own.length} stretches ` : ''}between ${own[0][0].toFixed(3)} and ${own.at(-1)[1].toFixed(3)} s (${chance(c.p)})`;
    });
    const where = parts.length ? `${label} takes part ${parts.join(' and ')}, marked by the bar in the plot.` : `${label} takes no part; pick another channel.`;
    say(`${kept} ${a} and ${b} differ: ${several(many, 'group')} of neighbouring ${test.joined ? 'channels and times' : 'times'} with p < 0.05.${test.joined || labels.length < 2 ? '' : ' No two of these channels are known to be neighbours, so each stands alone.'} ${where} p is how often shuffled epochs give a group this strong by chance. It speaks for the whole group, not for its exact start, end or channels.`);
  }
  $('test').onclick = () => {
    test = null; $('test').disabled = true;
    run(ask => ask('difference', asked), t => { test = t; $('test').disabled = false; lab.paint(); verdict(picked()); }, () => { $('test').disabled = false; });
  };

  for (const id of ['event', 'versus', 'what', 'before', 'after', 'reject']) $(id).onchange = compute;
  return { show, run: compute, moved, picked: verdict, heard: () => { if (!got && !$('lab').hasAttribute('aria-busy')) { show(); compute(); } }, forget: () => { $('event').replaceChildren(); $('versus').replaceChildren(); } };
}

/** A map comes on white paper. In the dark its paper goes and its lines turn light; the colours of the map stay. */
const NIGHT = '<style>@media(prefers-color-scheme:dark){svg>rect:first-of-type{display:none}[fill="#1b1e23"]{fill:#f2efe9}[stroke="#1b1e23"]:not([stroke-opacity]){stroke:#f2efe9}g[fill="#fff"],g[stroke="#fff"]{fill:#0a0a0a}}</style><rect ';
/** An SVG as a picture of its own, so that nothing in it can act on the page. */
function picture(svg, alt, caption) {
  const f = element('figure'), i = element('img', undefined, { alt, src: `data:image/svg+xml,${encodeURIComponent(svg.replace('<rect ', NIGHT))}` });
  f.append(i); if (caption) f.append(element('figcaption', caption));
  return f;
}
export { averageView, picture };
