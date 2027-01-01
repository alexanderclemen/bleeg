// Download the recordings of the gallery.
//
//   node fetch.mjs FOLDER [ageing sedation seizures faces symmetry oddball errors flicker mice looking nonsense]
//
// All eleven need about 33 GB. People are the first ones in each database, not the best ones. Of some long BrainVision
// recordings only the beginning is fetched; bleeg reads such a file as a shorter recording.
import { createWriteStream, existsSync, mkdirSync, renameSync, statSync } from 'node:fs';
import { dirname } from 'node:path';
import { pipeline } from 'node:stream/promises';

const NEURO = 'https://s3.amazonaws.com/openneuro.org/', PHYSIO = 'https://physionet-open.s3.amazonaws.com/';

async function ask(url, headers) {
  const got = await fetch(encodeURI(url).replaceAll('+', '%2B'), { headers });
  if (!got.ok) throw new Error(`${got.status} ${got.statusText}`);
  return got;
}
const text = async url => (await (await ask(url)).text()).replace(/^\ufeff/, '');

/** `most` takes only so many bytes from the start. */
async function get(url, path, most) {
  if (existsSync(path)) return;
  mkdirSync(dirname(path), { recursive: true });
  for (let turn = 1; ; turn++) {
    try {
      // Without "identity" the length would be that of the packed file.
      const got = await ask(url, { 'Accept-Encoding': 'identity', ...most && { Range: `bytes=0-${most - 1}` } });
      await pipeline(got.body, createWriteStream(`${path}.part`));
      if (statSync(`${path}.part`).size !== +got.headers.get('content-length')) throw new Error('cut off');
      return renameSync(`${path}.part`, path);
    } catch (e) { if (turn === 5) throw e; }
  }
}

const vision = (base, most) => ['.vhdr', '.vmrk', '.eeg'].map(e => [base + e, e === '.eeg' ? most : undefined]);
const people = (from, to, width = 3) => Array.from({ length: to - from + 1 }, (_, i) => `sub-${String(from + i).padStart(width, '0')}`);
const table = async name => (await text(NEURO + name)).split(/\r?\n/).slice(1).filter(Boolean).map(l => l.split('\t'));

const ALL = {
  /** 30 people of each decade from 20 to 70. */
  async ageing() {
    const rows = await table('ds005385/participants.tsv');
    return [['ds005385/participants.tsv'], ...[20, 30, 40, 50, 60].flatMap(low => rows.filter(r => +r[2] >= low && +r[2] < low + 10 + (low === 60)).slice(0, 30))
      .map(([s]) => [`ds005385/${s}/ses-1/eeg/${s}_ses-1_task-EyesClosed_acq-pre_eeg.edf`])];
  },
  // Number 1037 was never sedated. 100 MB are about 75 seconds of 65 channels.
  sedation: () => [1010, 1016, 1017, 1022, 1024, 1033, 1036, 1045, 1046, 1054, 1055, 1057, 1060, 1061, 1062, 1064, 1067, 1068, 1071, 1074]
    .flatMap(s => ['awake_acq-EC', 'sed_acq-rest_run-1'].flatMap(t => vision(`ds005620/sub-${s}/eeg/sub-${s}_task-${t}_eeg`, 100_000_000))),
  /** The first recording with a seizure of 20 seconds or more, with 3 minutes before it, of everyone. chb21 is chb01 again. */
  async seizures() {
    const out = [];
    for (let i = 1; i <= 24; i++) {
      if (i === 21) continue;
      const who = `chb${String(i).padStart(2, '0')}`, name = `chbmit/1.0.0/${who}/${who}-summary.txt`;
      out.push([name]);
      for (const part of (await text(PHYSIO + name)).split('File Name: ').slice(1)) {
        const at = [...part.matchAll(/Seizure.*?Time: *(\d+)/g)].map(m => +m[1]);
        if (!at.some((a, k) => k % 2 === 0 && a >= 180 && at[k + 1] - a >= 20)) continue;
        out.push([`chbmit/1.0.0/${who}/${part.trim().split(/\s/)[0]}`]);
        break;
      }
    }
    return out;
  },
  faces: () => people(2, 19).flatMap(s => ['eeg.bdf', 'events.tsv'].map(e => [`ds003645/${s}/eeg/${s}_task-FacePerception_run-1_${e}`])),
  symmetry: () => people(1, 24).map(s => [`ds004347/${s}/eeg/${s}_task-jacobsen_eeg.bdf`]),
  oddball: () => people(1, 30).flatMap(s => vision(`ds006018/${s}/eeg/${s}_task-visualoddball_eeg`)),
  errors: () => people(1, 30).flatMap(s => vision(`ds006018/${s}/eeg/${s}_task-flanker_eeg`)),
  flicker: () => people(1, 12, 2).flatMap(s => [...vision(`ds008081/${s}/eeg/${s}_task-ssvep_eeg`, 240_000_000), [`ds008081/${s}/eeg/${s}_task-ssvep_events.tsv`]]),
  /** The first two of each of the five laboratories. */
  async mice() {
    const rows = await table('ds006366/participants.tsv'), labs = [...new Set(rows.map(r => r[1].trim()))].sort();
    return [['ds006366/participants.tsv'], ...labs.flatMap(lab => rows.filter(r => r[1].trim() === lab).slice(0, 2))
      .flatMap(([s]) => ['eeg.edf', 'events.tsv'].map(e => [`ds006366/${s}/eeg/${s}_task-sleep_run-1_${e}`]))];
  },
  /** Inside the skull: the first two runs of everyone who saw these pictures. */
  looking: () => [[1, 'umcuiemu01'], [2, 'umcuiemu01'], ...[5, 6, 7, 8, 9, 10, 11].map(i => [i, 'nyuecog01'])].flatMap(([i, place]) => [1, 2].flatMap(run => {
    const s = `sub-p${String(i).padStart(2, '0')}`, base = `ds004194/${s}/ses-${place}/ieeg/${s}_ses-${place}_task-spatialpattern_acq-clinical_run-0${run}_`;
    return [...vision(`${base}ieeg`), [`${base}events.tsv`], [`${base}channels.tsv`]];
  })),
  /** Left out are 4, 7 and 12, whose recordings are in two parts with a single table for both. */
  nonsense: () => people(1, 22).filter(s => !/004|007|012/.test(s)).flatMap(s => ['eeg.bdf', 'events.tsv'].map(e => [`ds004940/${s}/eeg/${s}_task-N400Active_${e}`])),
};

const [folder, ...names] = process.argv.slice(2), unknown = names.filter(n => !Object.hasOwn(ALL, n));
if (!folder || unknown.length) {
  console.error(unknown.length ? `There is no example called ${unknown[0]}.` : `Usage: node fetch.mjs FOLDER [${Object.keys(ALL).join(' ')}]`);
  process.exit(2);
}
for (const what of names.length ? names : Object.keys(ALL)) {
  const jobs = await ALL[what](), bad = [];
  await Promise.all(Array.from({ length: 16 }, async () => {
    for (let job; job = jobs.shift();) {
      const [name, most] = job;
      try { await get((name.startsWith('chbmit') ? PHYSIO : NEURO) + name, `${folder}/${name.replace('chbmit/1.0.0', 'chbmit')}`, most); }
      catch (e) { bad.push(`${name}: ${e.message}${e.cause ? ` (${e.cause.message})` : ''}`); process.exitCode = 1; }
    }
  }));
  console.log(what, bad.length ? `\n  missing ${bad.join('\n  missing ')}` : 'done');
}
