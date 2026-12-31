import { open } from './index.js';
import { clusterTest } from './stats.js';
import { neighbours } from './places.js';
import { perform } from './command.js';

// The library a second time in a worker, so that the page keeps answering while an analysis runs, and so that it can be stopped.

/** What the window asks for. It uses nothing from around it, because the worker gets it as text. */
function answers(EEG, perform) {
  return async ({ kind, source, options }, tell) => {
    if (kind === 'command') return perform({ source, ...options });
    const r = await EEG.open(source);
    if (kind === 'spectrum') return r.spectrum(options);
    if (kind === 'average') { const got = []; for (const events of options.events) got.push(await r.average({ ...options, events })); return got; }
    if (kind === 'ica') { tell('Reading and separating the signal'); return r.ica(options); }
    if (kind === 'keep') return r.toBrainVision(options);
    tell('Cutting out the epochs');
    const [a, b] = [await r.epochs({ ...options, events: options.events[0] }), await r.epochs({ ...options, events: options.events[1] })];
    tell('Shuffling the epochs 1000 times');
    const size = a.lines.length * a.times.length, shape = e => ({ data: e.data, count: e.count, size });
    const near = await EEG.neighbours(options.channels.some(c => c.place) ? options.channels : options.channels.map(c => c.kind === 'scalp' ? c.name : ''));
    // Contacts inside the skull are next to each other along their electrode.
    const place = new Map(options.channels.map((c, i) => [c.index, i]));
    for (const { plus, minus } of r.montages.shafts) if (place.has(plus.index) && place.has(minus.index)) near.push([place.get(plus.index), place.get(minus.index)]);
    return { ...await EEG.clusterTest(shape(a), shape(b), { lines: a.lines.length, neighbours: near }), joined: near.length > 0 };
  };
}

function aside() {
  let worker = null, address = null, ready = false, broken = false, asked = null;

  function stop() {
    if (!asked) return;
    worker?.terminate(); worker = null;
    asked.done(); asked = null;
  }
  function start() {
    // LIBRARY_FOR_WORKER is written by the packer: the code that makes `EEG` in the worker, and which kind of script that is.
    address ??= URL.createObjectURL(new Blob([`${LIBRARY_FOR_WORKER.code}
      const answer = (${answers})(EEG, ${perform});
      onmessage = async ({ data }) => { try { postMessage({ got: await answer(data, step => postMessage({ step })) }); } catch (e) { postMessage({ wrong: e.message }); } };
      postMessage({});`], { type: 'text/javascript' }));
    const w = new Worker(address, { type: LIBRARY_FOR_WORKER.type });
    ready = false;
    w.onmessage = ({ data }) => {
      ready = true;
      if (!asked || w !== worker) return;
      if (data.step) return asked.tell(data.step);
      if (!('got' in data || 'wrong' in data)) return;
      const { done, fail } = asked; asked = null;
      'got' in data ? done(data.got) : fail(new Error(data.wrong));
    };
    w.onerror = e => {
      e.preventDefault();
      if (w !== worker) return;
      worker = null; w.terminate();
      if (!ready) broken = true;
      const was = asked; asked = null;
      if (was) broken ? here(was) : was.fail(new Error('The analysis stopped unexpectedly.'));
    };
    return w;
  }
  /** Some pages forbid workers. Then the work is done here, and the page stands still meanwhile. */
  const here = ({ question, tell, done, fail }) => { setTimeout(() => answers({ open, clusterTest, neighbours }, perform)(question, tell).then(done, fail), 50); };

  /** Ask one thing; a question that is still being worked on is dropped, and its answer is then undefined. */
  function ask(question, tell = () => {}) {
    stop();
    return new Promise((done, fail) => {
      const mine = { question, tell, done, fail };
      if (!broken && !worker) try { worker = start(); } catch { broken = true; }
      if (broken) return here(mine);
      asked = mine; worker.postMessage(question);
    });
  }
  return { ask, stop };
}
export { aside };
