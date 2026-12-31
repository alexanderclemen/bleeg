/*! bleeg, MIT. Not for diagnosis. Contains Blood's standard library (MIT, Anomaly) and lines from 3Bloodicom (MIT, ThreeB) and electrode places from MNE-Python (BSD-3); see NOTICE. */
import { load, open, openSample, Recording, EegError, BANDS, bandPower, place, neighbours, topography, tTest, fdr, clusterTest, effectSize, anova, anovaClusterTest } from './index.js';
// A worker made from text has no place of its own, so it gets the full address.
const LIBRARY_FOR_WORKER = { type: 'module', code: `import * as EEG from '${new URL('./index.js', import.meta.url)}';` };
const PAGE = "<style>:host { --paper: #fdfcfa; --side: #f5f2ed; --ink: #171414; --soft: #655f59; --line: #ddd7cf; --grid: #ebe7e1; --mark: #c2132d; --other: #171414; --blood: #dc1f3a; --on: #ffffff; --mono: ui-monospace, \"JetBrains Mono\", \"SF Mono\", Menlo, Consolas, \"DejaVu Sans Mono\", monospace; color-scheme: light; }\n@media (prefers-color-scheme: dark) { :host { --paper: #0a0a0a; --side: #131211; --ink: #f2efe9; --soft: #a3a19b; --line: #33302d; --grid: #211f1d; --mark: #f5425a; --other: #f2efe9; color-scheme: dark; } }\n* { box-sizing: border-box; }\n[hidden] { display: none !important; }\n:host { display: flex; flex-direction: column; min-height: 320px; container-type: inline-size; overflow: hidden; font: 14px/1.4 system-ui, sans-serif; text-align: left; color: var(--ink); background: var(--paper); }\nbutton, select, input[type=number] { font: inherit; color: inherit; background: var(--paper); border: 1px solid var(--line); border-radius: 4px; padding: 5px 10px; min-height: 32px; }\nselect { appearance: none; padding-right: 25px; background-image: linear-gradient(45deg, #0000 50%, var(--soft) 50%), linear-gradient(-45deg, #0000 50%, var(--soft) 50%); background-position: right 13px center, right 8px center; background-size: 5px 5px; background-repeat: no-repeat; }\ninput { accent-color: var(--blood); }\nbutton { cursor: pointer; }\nbutton:hover:enabled, select:hover:enabled, input[type=number]:hover { border-color: var(--soft); }\nbutton:disabled, select:disabled, input:disabled { opacity: .55; cursor: default; }\nbutton.main { background: var(--blood); color: var(--on); border-color: var(--blood); font-weight: 600; }\n:focus-visible, :host(:focus-visible) { outline: 2px solid var(--mark); outline-offset: 1px; }\nheader { display: flex; flex-wrap: wrap; gap: 8px 14px; align-items: end; padding: 10px 14px; background: var(--side); border-bottom: 1px solid var(--line); }\nheader label { display: grid; gap: 2px; font-size: 12px; color: var(--soft); }\nheader label select { font-size: 14px; color: var(--ink); }\n#file { position: relative; padding-left: 32px; }\n#file::before { content: \"\"; position: absolute; left: 0; top: 2px; width: 20px; height: 34px; background: var(--blood); clip-path: path(\"M10 1C12 7 20 16 20 23.5A10 10 0 0 1 0 23.5C0 16 8 7 10 1Z\"); }\n#name { font-weight: 600; font-size: 15px; overflow-wrap: anywhere; }\n#facts { color: var(--soft); font-size: 12px; font-variant-numeric: tabular-nums; }\n#file { flex: 1 1 180px; min-width: 0; }\n#say { padding: 8px 14px; border-bottom: 1px solid var(--line); color: var(--mark); }\n#cleaned { display: flex; flex-wrap: wrap; gap: 4px 12px; align-items: center; padding: 6px 14px; border-bottom: 1px solid var(--line); background: var(--side); font-weight: 600; }\n#cleaned button { font-weight: 400; }\nmain { flex: 1; display: flex; min-height: 0; }\n#left { flex: 1; min-width: 0; display: flex; flex-direction: column; }\n#body { flex: 1; min-height: 0; overflow-y: auto; overflow-x: hidden; position: relative; }\ncanvas { display: block; }\naside { width: 230px; border-left: 1px solid var(--line); background: var(--side); display: flex; flex-direction: column; min-height: 0; }\naside section { display: flex; flex-direction: column; min-height: 0; flex: 1 1 50%; padding: 10px 0 0 14px; }\naside section + section { border-top: 1px solid var(--line); }\nh2 { font: 700 12px/1.5 var(--mono); margin: 0 0 8px; display: flex; justify-content: space-between; align-items: center; padding-right: 14px; }\nh2 span { background: var(--blood); color: var(--on); border-radius: 2px; padding: 1px 7px; }\nh2 button { font: 12px/1.4 system-ui, sans-serif; min-height: 26px; padding: 2px 8px; }\n.list { overflow-y: auto; min-height: 0; padding: 0 14px 10px 0; }\n#marks button { display: flex; gap: 8px; width: 100%; text-align: left; border: 0; background: none; padding: 4px; min-height: 28px; border-radius: 4px; overflow-wrap: anywhere; }\n#marks button:hover { background: var(--paper); }\n#marks time { color: var(--soft); font: 12px/1.65 var(--mono); flex: none; }\n#channels label { display: flex; gap: 8px; padding: 3px 4px; align-items: baseline; }\n#channels .shaft { display: block; font: 12px/1.4 system-ui, sans-serif; min-height: 26px; padding: 2px 8px; margin: 8px 0 2px; }\n.none { color: var(--soft); font-size: 13px; }\nfooter { display: flex; gap: 8px; align-items: center; padding: 8px 14px; border-top: 1px solid var(--line); background: var(--side); }\n#where { font: 13px/1.4 var(--mono); min-width: 11.5em; }\n#bar { flex: 1; height: 32px; position: relative; border: 1px solid var(--line); border-radius: 4px; background: var(--paper); cursor: pointer; touch-action: none; overflow: hidden; }\n#thumb { position: absolute; top: 0; bottom: 0; background: color-mix(in srgb, var(--soft) 30%, transparent); min-width: 4px; }\n#ticks i { position: absolute; bottom: 0; height: 45%; width: 2px; background: var(--blood); }\n#tip { position: fixed; pointer-events: none; background: var(--ink); color: var(--paper); border-radius: 5px; padding: 3px 8px; font-size: 12px; font-variant-numeric: tabular-nums; white-space: nowrap; z-index: 2; }\n#start { flex: 1; display: grid; place-content: center; justify-items: center; text-align: center; gap: 18px; padding: 24px; overflow: auto; }\n#start svg { display: block; width: min(760px, 88cqw); height: auto; max-height: 38vh; }\n#start h1 { font: 700 24px/1.3 var(--mono); margin: 0; }\n#start p { margin: 0; max-width: 54ch; color: var(--soft); text-wrap: balance; }\n#start p.fine { font: 12px/1.5 var(--mono); }\n#start button { padding: 9px 18px; min-height: 40px; }\n.calm, .alpha { fill: none; stroke: var(--ink); stroke-width: 1.3; stroke-linejoin: round; }\n.alpha { stroke: var(--mark); }\n#start div { display: flex; flex-wrap: wrap; gap: 10px; justify-content: center; }\n:host(.drop) { outline: 3px solid var(--mark); outline-offset: -3px; }\n@container (max-width: 760px) { aside { display: none; } }\ndialog { width: min(860px, 94vw); height: min(760px, 92vh); max-width: none; max-height: none; border: 1px solid var(--line); border-top: 4px solid var(--blood); border-radius: 6px; padding: 16px 18px; background: var(--paper); color: var(--ink); overflow-y: auto; }\ndialog[open] { display: flex; flex-direction: column; gap: 10px; }\ndialog::backdrop { background: rgb(0 0 0 / .45); }\n.labhead, .ask { flex: none; display: flex; flex-wrap: wrap; gap: 8px 14px; align-items: center; }\n.labhead h1 { font: 700 17px/1.4 var(--mono); margin: 0; }\n.ask { align-items: end; min-height: 32px; }\n.ask label { display: grid; gap: 2px; font-size: 12px; color: var(--soft); min-width: 0; }\n.ask select, .ask input { font-size: 14px; color: var(--ink); max-width: 150px; width: 100%; }\n#over { max-width: 300px; }\n.ask input { width: 88px; }\n.views { display: flex; border: 0; padding: 0; margin: 0 auto 0 0; }\n.views legend { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }\n.views input { position: absolute; opacity: 0; }\n.views label { position: relative; }\n.views span { display: block; padding: 5px 12px; border: 1px solid var(--line); margin-left: -1px; cursor: pointer; }\n.views label:first-of-type span { border-radius: 4px 0 0 4px; }\n.views label:last-of-type span { border-radius: 0 4px 4px 0; }\n.views input:checked + span { background: var(--blood); color: var(--on); border-color: var(--blood); font-weight: 600; }\n.views input:focus-visible + span { outline: 2px solid var(--mark); outline-offset: 2px; position: relative; z-index: 1; }\n#spent { align-self: center; color: var(--soft); font-variant-numeric: tabular-nums; }\n#spent:empty { display: none; }\n#graph { flex: none; display: flex; gap: 12px; align-items: center; }\n.labplot { flex: 1; min-width: 0; }\n#plot { touch-action: pan-y; cursor: crosshair; }\n#maps { flex: none; width: 150px; display: grid; gap: 6px; }\n#maps:empty { display: none; }\n#maps:has(figure + figure) { width: 124px; }\nfigure, #maps div { margin: 0; text-align: center; font-size: 12px; color: var(--soft); font-variant-numeric: tabular-nums; }\n/* The scale under a map is too small to read here; the caption says it. */\nfigure img { display: block; width: 100%; aspect-ratio: 1.1; object-fit: cover; object-position: top; border-radius: 6px; }\n.labnote { flex: none; display: grid; gap: 2px; font-size: 12px; color: var(--soft); font-variant-numeric: tabular-nums; }\n#legend { display: flex; flex-wrap: wrap; gap: 2px 16px; font-size: 13px; color: var(--ink); overflow-wrap: anywhere; }\n#legend span::before { content: \"\"; display: inline-block; width: 18px; height: 3px; border-radius: 2px; vertical-align: middle; margin-right: 6px; background: var(--tone); }\n#point { color: var(--mark); font-weight: 600; }\n#point:empty, #legend:empty { display: none; }\n.labtable { flex: 1; overflow: auto; min-height: 150px; }\ncaption { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }\n@media (max-width: 640px) {\n  dialog { width: 100vw; height: 100dvh; margin: 0; border: 0; border-radius: 0; padding: 12px; }\n  .labhead h1 { flex: 1; }\n  .views { order: 1; width: 100%; }\n  #graph { display: block; }\n  #maps, #maps:has(figure + figure) { width: auto; grid-template-columns: repeat(auto-fit, 130px); justify-content: center; margin-top: 6px; }\n  #maps div { grid-column: 1 / -1; }\n}\ntable { border-collapse: separate; border-spacing: 2px; width: 100%; font-variant-numeric: tabular-nums; }\nth { font-size: 12px; font-weight: 400; color: var(--soft); text-align: right; }\nth:first-child { text-align: left; }\nthead { position: sticky; top: 0; z-index: 1; }\nth[colspan] { text-align: center; }\nthead th { background: var(--paper); padding: 4px 8px; }\ntd { text-align: right; white-space: nowrap; padding: 3px 8px; border-radius: 3px; background: color-mix(in srgb, var(--mark) var(--much, 0%), var(--paper)); }\ntbody button { border: 0; background: none; min-height: 26px; padding: 2px 6px; font-size: 14px; color: var(--ink); }\ntbody label { display: flex; gap: 8px; align-items: center; font-size: 14px; color: var(--ink); min-height: 32px; cursor: pointer; }\ntd figure { width: 76px; margin-left: auto; }\ntr.on button { color: var(--mark); font-weight: 600; }\n<\/style><input id=\"pick\" type=\"file\" multiple hidden>\n<header id=\"top\" hidden>\n  <div id=\"file\"><div id=\"name\"><\/div><div id=\"facts\"><\/div><\/div>\n  <label>Seconds shown<select id=\"win\"><option>2<option>5<option selected>10<option>15<option>20<option>30<option>60<\/select><\/label>\n  <label>Sensitivity<select id=\"sens\"><\/select><\/label>\n  <label>Low cut<select id=\"low\"><option value=\"0\">Off<option value=\"0.3\">0.3 Hz<option value=\"0.5\" selected>0.5 Hz<option value=\"1\">1 Hz<option value=\"5\">5 Hz<\/select><\/label>\n  <label>High cut<select id=\"high\"><option value=\"0\">Off<option value=\"15\">15 Hz<option value=\"30\">30 Hz<option value=\"40\">40 Hz<option value=\"70\" selected>70 Hz<option value=\"150\">150 Hz<option value=\"300\">300 Hz<\/select><\/label>\n  <label>Mains filter<select id=\"notch\"><option value=\"0\">Off<option value=\"50\" selected>50 Hz<option value=\"60\">60 Hz<\/select><\/label>\n  <label id=\"noisebox\" hidden>Outside noise<select id=\"noise\"><option value=\"1\" selected>Taken out<option value=\"0\">Left in<\/select><\/label>\n  <label>Montage<select id=\"montage\"><\/select><\/label>\n  <label>Up means<select id=\"up\"><option value=\"-1\" selected>Negative<option value=\"1\">Positive<\/select><\/label>\n  <button id=\"analyse\">Analyse<\/button>\n  <button id=\"again\">Open file<\/button>\n<\/header>\n<div id=\"say\" role=\"status\" hidden><\/div>\n<div id=\"cleaned\" role=\"status\" hidden><span id=\"cleanedsay\"><\/span><button id=\"uncleaned\">Put back<\/button><\/div>\n<div id=\"start\">\n  <svg viewBox=\"0 -30 720 250\" role=\"img\" aria-label=\"Five brain waves run into a drop of blood and come out swinging\"><defs><radialGradient id=\"drop\" cx=\".36\" cy=\".62\" r=\".72\"><stop offset=\"0\" stop-color=\"#ff5c70\"/><stop offset=\".35\" stop-color=\"#dc1f3a\"/><stop offset=\"1\" stop-color=\"#6d0a19\"/><\/radialGradient><\/defs><path class=\"calm\" d=\"M0 30.8l1.7 -1 1.7 -0.1 1.7 0.7 1.8 1.5 1.7 0.7 1.7 -0.3 1.7 -0.2 1.7 0.4 1.7 0.8 1.7 1.2 1.8 0.8 1.7 -0.1 1.7 -0.3 1.7 0 1.7 -0.2 1.7 0.2 1.7 0.9 1.8 1 1.7 0.3 1.7 0.1 1.7 -0.2 1.7 -0.3 1.7 -0.4 1.7 -0.2 1.8 -0.4 1.7 -1 1.7 0 1.7 0.3 1.7 -0.3 1.7 -0.8 1.7 0 1.8 0.8 1.7 0.2 1.7 -1 1.7 -1.1 1.7 1.1 1.7 0.6 1.7 -0.5 1.8 -1.8 1.7 -0.4 1.7 0 1.7 0.4 1.7 0.3 1.7 1 1.7 0.8 1.8 0.1 1.7 1 1.7 1.1 1.7 0.7 1.7 0 1.7 -0.7 1.7 -0.5 1.8 1.2 1.7 0.8 1.7 -0.2 1.7 -0.6 1.7 0 1.7 0.1 1.7 0.2 1.8 -0.3 1.7 -1.2 1.7 -0.8 1.7 -0.7 1.7 0.1 1.7 1.1 1.7 0.9 1.8 0.8 1.7 -0.3 1.7 -0.6 1.7 -0.9 1.7 0.1 1.7 1 1.7 1.5 1.8 0.9 1.7 0.7 1.7 0.1 1.7 -0.5 1.7 -1.4 1.7 -0.4 1.7 1.4 1.8 2 1.7 0.6 1.7 -0.6 1.7 -0.9 1.7 0.7 1.7 1 1.7 0.7 1.8 -1 1.7 -1.4 1.7 -2.4 1.7 -2.1 1.7 -1.8 1.7 -4.5 1.7 -6.6 1.8 -5.5 1.7 -6.9 1.7 -7.1 1.7 -4.8 1.7 -5.3 1.7 -3 1.7 -1.4 1.8 2.5 1.7 4.4 1.7 7.4 1.7 7.9 1.7 5.8 1.7 7.1 1.7 5.7 1.8 3.5 1.7 4.4 1.7 2.1 1.7 0.8 1.7 1.5 1.7 1.1 1.7 0.1 1.8 -0.5 1.7 -0.9 1.7 -0.5 1.7 -0.6 1.7 -1 1.7 -0.4 1.7 0.8 1.8 1.3 1.7 1.1 1.7 1.3 1.7 0.5 1.7 -0.2 1.7 -0.8 1.7 0.2 1.8 0.5 1.7 -0.4 1.7 -0.5 1.7 -0.4 1.7 -0.5 1.7 -0.5 1.7 -0.2 1.8 -0.1 1.7 -0.6 1.7 -0.1 1.7 -1.3 1.7 -1.6 1.7 -0.6 1.7 0.9 1.8 1.1 1.7 1.1 1.7 0.1 1.7 -0.1 1.7 -0.7 1.7 -1.6 1.7 -1.1 1.8 -1.2 1.7 -1.2 1.7 -0.9 1.7 -0.2 1.7 0 1.7 -0.4 1.7 -0.5 1.8 0.3 1.7 0.1 1.7 0.2 1.7 0.4 1.7 -0.4 1.7 -0.5 1.7 -0.1 1.8 0.7 1.7 0.5 1.7 -0.6 1.7 -1.2 1.7 -0.9 1.7 0.1 1.7 1.2 1.8 0.3 1.7 0.8 1.7 0.9 1.7 -0.4 1.7 -0.6 1.7 -0.4 1.7 0.1 1.8 0.8 1.7 1.3 1.7 0.5 1.7 -0.5 1.7 -1.7 1.7 -1.1 1.7 0.4 1.8 0.8 1.7 -0.2 1.7 -0.6 1.7 0.2 1.7 0.4 1.7 0.8 1.7 1.4 1.8 0.7 1.7 0.1 1.7 0.7 1.7 0.3 1.7 -0.5 1.7 -0.1 1.7 -0.2 1.8 -0.2 1.7 -0.8 1.7 -1.3 1.7 -2.3 1.7 -0.8 1.7 0.5 1.7 0.9 1.8 1.3 1.7 1.3 1.7 0.8 1.7 -0.3 1.7 -0.9M0 74l1.7 -0.7 1.7 0.1 1.7 0.5 1.8 -0.7 1.7 -0.1 1.7 0.5 1.7 0 1.7 -0.2 1.7 -0.5 1.7 0 1.8 0 1.7 -0.7 1.7 -1.5 1.7 -0.5 1.7 0 1.7 0.1 1.7 -0.7 1.8 -0.6 1.7 0.2 1.7 -0.8 1.7 -2.6 1.7 -2 1.7 -0.7 1.7 1.3 1.8 1.7 1.7 1.8 1.7 0.9 1.7 0.5 1.7 0.7 1.7 0.9 1.7 0.5 1.8 0 1.7 -0.7 1.7 0.4 1.7 1.3 1.7 1.9 1.7 0.8 1.7 -0.6 1.8 -0.1 1.7 0.2 1.7 0 1.7 -0.1 1.7 0.2 1.7 0.8 1.7 0.6 1.8 -0.3 1.7 -1.4 1.7 -1.1 1.7 0.3 1.7 1.6 1.7 1.1 1.7 -0.4 1.8 -0.8 1.7 -0.1 1.7 -0.5 1.7 -1.5 1.7 -0.8 1.7 0.3 1.7 0.8 1.8 -0.5 1.7 -1.5 1.7 -0.4 1.7 0.2 1.7 0.4 1.7 0.8 1.7 0 1.8 0.6 1.7 0.6 1.7 0.3 1.7 0.8 1.7 0 1.7 -0.5 1.7 -0.2 1.8 -0.8 1.7 0 1.7 0.9 1.7 0.8 1.7 0.6 1.7 -0.3 1.7 -0.6 1.8 -0.8 1.7 -0.4 1.7 -0.6 1.7 -0.6 1.7 0.1 1.7 0.9 1.7 1.8 1.8 0.5 1.7 -0.4 1.7 -0.9 1.7 -1.6 1.7 -0.8 1.7 -0.9 1.7 -0.7 1.8 -0.2 1.7 -0.8 1.7 -1.5 1.7 -0.5 1.7 -0.6 1.7 -0.7 1.7 0.1 1.8 1.1 1.7 0.7 1.7 1.2 1.7 0.1 1.7 0.3 1.7 0.8 1.7 0.4 1.8 0.8 1.7 0.9 1.7 1.1 1.7 0.4 1.7 -0.1 1.7 0.1 1.7 0.1 1.8 -0.2 1.7 -0.5 1.7 0.1 1.7 0.5 1.7 -0.1 1.7 -0.9 1.7 -0.7 1.8 0.5 1.7 0.2 1.7 0.2 1.7 -1.4 1.7 -1 1.7 -0.3 1.7 0.2 1.8 0.2 1.7 0.5 1.7 0.3 1.7 0 1.7 -1.3 1.7 -1.6 1.7 -1.6 1.8 -0.2 1.7 0.5 1.7 0.8 1.7 0.8 1.7 -0.1 1.7 0 1.7 0.4 1.8 0.8 1.7 1.7 1.7 1 1.7 0 1.7 -0.2 1.7 0.9 1.7 1.2 1.8 0.9 1.7 -0.8 1.7 -0.6 1.7 -0.3 1.7 0.8 1.7 0.8 1.7 0 1.8 0 1.7 -1.1 1.7 -1.8 1.7 -0.5 1.7 0.1 1.7 -1 1.7 -1 1.8 -0.5 1.7 0.2 1.7 0.6 1.7 0.7 1.7 -0.1 1.7 0 1.7 1.1 1.8 0.5 1.7 0 1.7 -0.2 1.7 -0.6 1.7 -0.2 1.7 -0.7 1.7 -1.4 1.8 0 1.7 0.7 1.7 1.3 1.7 1 1.7 -0.2 1.7 -0.4 1.7 0.8 1.8 1.6 1.7 1.1 1.7 0.3 1.7 -0.9 1.7 -1 1.7 -0.4 1.7 0 1.8 -0.1 1.7 -0.5 1.7 -0.5 1.7 0 1.7 0 1.7 0.2 1.7 1.5 1.8 1.6 1.7 -0.1 1.7 -1.1 1.7 -1.3 1.7 -0.6 1.7 -0.5 1.7 -1.1 1.8 -0.7 1.7 0.3 1.7 0.3 1.7 -0.7 1.7 -0.7M0 115.5l1.7 -3.1 1.7 -1.6 1.7 1.5 1.8 3.3 1.7 1.3 1.7 -0.9 1.7 -2.1 1.7 -2 1.7 -2.3 1.7 -0.9 1.8 0.1 1.7 0.7 1.7 0.5 1.7 -1 1.7 -2.1 1.7 -0.8 1.7 0.8 1.8 1.5 1.7 0.2 1.7 -1.4 1.7 -2 1.7 -1.9 1.7 -1.9 1.7 0.8 1.8 1.9 1.7 2.7 1.7 1.2 1.7 -0.4 1.7 -1.3 1.7 -0.2 1.7 1.3 1.8 2.9 1.7 2.7 1.7 1 1.7 -1 1.7 -2.3 1.7 -1.3 1.7 0.8 1.8 2.3 1.7 1.4 1.7 1 1.7 -1 1.7 -0.9 1.7 -0.9 1.7 0.5 1.8 1.2 1.7 0.3 1.7 -1 1.7 -1.4 1.7 -2.1 1.7 -1.2 1.7 0.4 1.8 2 1.7 1 1.7 0.3 1.7 -1.2 1.7 -1.5 1.7 -1.4 1.7 0.6 1.8 1.3 1.7 -0.3 1.7 -1.4 1.7 -1.1 1.7 -1.9 1.7 -1 1.7 1.3 1.8 3.4 1.7 2.2 1.7 -0.1 1.7 -1.4 1.7 -1.5 1.7 -1.1 1.7 1 1.8 1.7 1.7 1.7 1.7 0.2 1.7 -0.6 1.7 -1 1.7 0 1.7 0.2 1.8 0.7 1.7 1.4 1.7 0.9 1.7 -0.8 1.7 -2.6 1.7 -1.4 1.7 0.7 1.8 2.9 1.7 1.8 1.7 -0.1 1.7 -1.9 1.7 -1.9 1.7 -2 1.7 0.8 1.8 1.5 1.7 2.2 1.7 0.9 1.7 -1.2 1.7 -2.5 1.7 -1.5 1.7 0.1 1.8 1.4 1.7 1.1 1.7 1.3 1.7 -0.3 1.7 -1.1 1.7 -2.1 1.7 -0.7 1.8 1.7 1.7 2.1 1.7 -0.7 1.7 -1.8 1.7 -3.1 1.7 -2.1 1.7 0.4 1.8 1.4 1.7 1.2 1.7 0.4 1.7 -1.8 1.7 -2.3 1.7 -0.2 1.7 0.8 1.8 3 1.7 2.8 1.7 1.8 1.7 -0.8 1.7 -0.7 1.7 -1.1 1.7 -0.5 1.8 1 1.7 2.5 1.7 1.8 1.7 0.6 1.7 -1.8 1.7 -1.6 1.7 -0.8 1.8 1 1.7 1.6 1.7 0.7 1.7 -1.3 1.7 -1.5 1.7 -1.8 1.7 0.9 1.8 1.8 1.7 2.2 1.7 1 1.7 -0.9 1.7 -3.3 1.7 -2 1.7 0.8 1.8 3.4 1.7 3 1.7 -0.2 1.7 -3 1.7 -2.4 1.7 -1.6 1.7 1 1.8 2.1 1.7 2.2 1.7 -0.1 1.7 -2 1.7 -3.5 1.7 -1.8 1.7 1.2 1.8 4.1 1.7 2.7 1.7 -0.6 1.7 -4 1.7 -4.2 1.7 -0.2 1.7 3.7 1.8 4.1 1.7 1.2 1.7 -0.9 1.7 -3.1 1.7 -3 1.7 -2.6 1.7 0.9 1.8 2.7 1.7 3.5 1.7 0.1 1.7 -2.2 1.7 -3.7 1.7 -0.7 1.7 3.4 1.8 5.3 1.7 2.9 1.7 -0.9 1.7 -5.7 1.7 -3.9 1.7 -0.9 1.7 3.7 1.8 4.4 1.7 4.4 1.7 -0.6 1.7 -2.8 1.7 -3.7 1.7 -3.1 1.7 0.5 1.8 4.9 1.7 3.8 1.7 -0.9 1.7 -4.2 1.7 -4.8 1.7 -1.9 1.7 2.6 1.8 6 1.7 3.1 1.7 -1.6 1.7 -6.2 1.7 -4.1M0 141.9l1.7 -1.1 1.7 0.6 1.7 3.1 1.8 4.4 1.7 1.1 1.7 -2.6 1.7 -4 1.7 -1.3 1.7 0.9 1.7 2 1.8 1.1 1.7 0.4 1.7 -1.5 1.7 -2.1 1.7 -2.7 1.7 0 1.7 3.3 1.8 4.3 1.7 1.3 1.7 -1.9 1.7 -3 1.7 -1.4 1.7 0.5 1.7 3.8 1.8 3.5 1.7 1.8 1.7 -1.6 1.7 -1.7 1.7 -1 1.7 0.6 1.7 1.5 1.8 2.9 1.7 0.3 1.7 -1.6 1.7 -2.4 1.7 -2.4 1.7 0.3 1.7 3.6 1.8 3.8 1.7 1.1 1.7 -1.5 1.7 -3.1 1.7 -1.3 1.7 0.6 1.7 1.9 1.8 2.5 1.7 0.3 1.7 -1.7 1.7 -2.8 1.7 -1.3 1.7 0.8 1.7 3.3 1.8 2.9 1.7 0.3 1.7 -3 1.7 -4.7 1.7 -2.6 1.7 -0.9 1.7 1.7 1.8 1.7 1.7 0.4 1.7 -1.6 1.7 -2.1 1.7 -1.5 1.7 1.2 1.7 2.6 1.8 2.9 1.7 -0.8 1.7 -2.9 1.7 -3.4 1.7 -0.3 1.7 1.2 1.7 2 1.8 2.6 1.7 1.7 1.7 -2.1 1.7 -2.5 1.7 -1.7 1.7 1.5 1.7 2.2 1.8 3.8 1.7 1.5 1.7 -2 1.7 -4.6 1.7 -3.2 1.7 -0.6 1.7 1.7 1.8 2.3 1.7 0 1.7 -2.8 1.7 -4.3 1.7 -1.6 1.7 1.6 1.7 3.6 1.8 1.4 1.7 0.4 1.7 -0.8 1.7 -1.4 1.7 -1 1.7 0.7 1.7 2.9 1.8 2.8 1.7 1.4 1.7 -0.1 1.7 -1.3 1.7 -0.2 1.7 1 1.7 1.1 1.8 0.7 1.7 0.7 1.7 -0.8 1.7 -2 1.7 -2 1.7 0.9 1.7 1.6 1.8 1 1.7 -0.4 1.7 -1.7 1.7 -3.7 1.7 -2.4 1.7 0.7 1.7 3.2 1.8 3.5 1.7 1.8 1.7 -1 1.7 -2.9 1.7 -1.2 1.7 0.1 1.7 2.5 1.8 4.1 1.7 0.2 1.7 -2.2 1.7 -3.8 1.7 -2.7 1.7 -0.4 1.7 2.3 1.8 3.1 1.7 0.5 1.7 -2 1.7 -3.5 1.7 -1.4 1.7 1.3 1.7 4.8 1.8 3.3 1.7 0.7 1.7 -2.8 1.7 -3.4 1.7 -3.9 1.7 0.2 1.7 2.6 1.8 3.7 1.7 1.8 1.7 -1.8 1.7 -4.8 1.7 -2.7 1.7 0.1 1.7 3.9 1.8 3.8 1.7 2.2 1.7 -2.7 1.7 -3.8 1.7 -4.4 1.7 0 1.7 3.1 1.8 5.5 1.7 2.2 1.7 -2.1 1.7 -4.9 1.7 -3.3 1.7 0.4 1.7 5.3 1.8 6.1 1.7 1.9 1.7 -2 1.7 -4.1 1.7 -2.3 1.7 -0.1 1.7 2.8 1.8 2.9 1.7 2.5 1.7 -1.9 1.7 -4.4 1.7 -4.4 1.7 0.5 1.7 4.5 1.8 6.6 1.7 2.6 1.7 -2.5 1.7 -5.6 1.7 -3.5 1.7 -0.5 1.7 5.6 1.8 5.5 1.7 3.4 1.7 -4.1 1.7 -5.7 1.7 -6.4 1.7 -0.4 1.7 3.6 1.8 5 1.7 0.9 1.7 -2.8 1.7 -6.8 1.7 -5.4 1.7 -0.1 1.7 4.4 1.8 7.1 1.7 3.1 1.7 -2.5 1.7 -6.3 1.7 -2.9M0 184.5l1.7 0.2 1.7 2.4 1.7 3.9 1.8 2.3 1.7 0.8 1.7 -1.5 1.7 -3.4 1.7 -1.4 1.7 0.6 1.7 1.7 1.8 1 1.7 -0.7 1.7 -2.7 1.7 -2.9 1.7 -2.4 1.7 0.1 1.7 3.1 1.8 3.5 1.7 -0.3 1.7 -4.1 1.7 -4.7 1.7 -2.2 1.7 0.7 1.7 3 1.8 2.7 1.7 1.2 1.7 -2.2 1.7 -2.8 1.7 -1.4 1.7 2.2 1.7 2.1 1.8 2.9 1.7 0.4 1.7 -1.9 1.7 -3.4 1.7 -0.7 1.7 1.8 1.7 4.4 1.8 3.3 1.7 -0.2 1.7 -3.7 1.7 -3.7 1.7 -0.4 1.7 2.3 1.7 2.7 1.8 2.9 1.7 1.1 1.7 -1.2 1.7 -2.4 1.7 -1.5 1.7 -0.1 1.7 1.7 1.8 2.7 1.7 0.9 1.7 -2 1.7 -4 1.7 -1.4 1.7 1.5 1.7 3.4 1.8 2.4 1.7 0.4 1.7 -3.1 1.7 -3.6 1.7 -3.5 1.7 0.9 1.7 2.5 1.8 2 1.7 -1.5 1.7 -2.4 1.7 -2.4 1.7 -0.3 1.7 1.7 1.7 2.6 1.8 1.5 1.7 0.6 1.7 -1.5 1.7 -1.4 1.7 -0.7 1.7 1.1 1.7 1.9 1.8 2.6 1.7 0.2 1.7 -2.7 1.7 -3.9 1.7 -0.2 1.7 1.8 1.7 2.6 1.8 1.6 1.7 -0.3 1.7 -1.9 1.7 -2.9 1.7 -0.3 1.7 3.4 1.7 4.4 1.8 1.8 1.7 0.1 1.7 -2.9 1.7 -2.7 1.7 -1.3 1.7 1 1.7 4 1.8 3.4 1.7 -0.6 1.7 -3.3 1.7 -2.5 1.7 -1 1.7 0.3 1.7 2.1 1.8 1.4 1.7 -0.3 1.7 -2.5 1.7 -1.8 1.7 -0.5 1.7 2.6 1.7 2.9 1.8 1.8 1.7 -1.9 1.7 -2.6 1.7 -3.5 1.7 -1.2 1.7 1.2 1.7 2.3 1.8 1.6 1.7 0.3 1.7 -2.1 1.7 -2.1 1.7 0.3 1.7 2.1 1.7 1.4 1.8 0.9 1.7 -0.2 1.7 -1.2 1.7 -3 1.7 -2.5 1.7 0.6 1.7 3.3 1.8 3.3 1.7 0.2 1.7 -2.4 1.7 -2.7 1.7 -1.1 1.7 0 1.7 2.1 1.8 2.1 1.7 -0.2 1.7 -3.3 1.7 -3.3 1.7 -3.3 1.7 -0.2 1.7 1.8 1.8 3 1.7 0.2 1.7 -2.5 1.7 -3.4 1.7 -0.7 1.7 1.5 1.7 3.7 1.8 3.2 1.7 0.8 1.7 -2.4 1.7 -2.3 1.7 -1.6 1.7 1.8 1.7 3.4 1.8 4.3 1.7 1.4 1.7 -1.4 1.7 -3.7 1.7 -1.7 1.7 1.5 1.7 4.3 1.8 4.2 1.7 1.2 1.7 -2.2 1.7 -4 1.7 -1.9 1.7 0.9 1.7 4.8 1.8 3.8 1.7 1.6 1.7 -2.6 1.7 -3.8 1.7 -4.9 1.7 -0.4 1.7 3.8 1.8 5.4 1.7 1 1.7 -4.7 1.7 -7.5 1.7 -3.3 1.7 1.4 1.7 5.8 1.8 3.9 1.7 0.3 1.7 -4.5 1.7 -4.3 1.7 -3.3 1.7 1.5 1.7 3.5 1.8 4.4 1.7 1 1.7 -2.4 1.7 -5.6 1.7 -3.9 1.7 0.4 1.7 5.3 1.8 6.3 1.7 2 1.7 -3 1.7 -5.4 1.7 -2.5\"/><path class=\"alpha\" d=\"M358.3 35.7l1.7 -0.3 1.7 -0.9 1.7 -0.5 1.7 0 1.8 0.5 1.7 0.2 1.7 -0.8 1.7 -0.7 1.7 0.3 1.7 -0.2 1.7 -0.7 1.8 0.2 1.7 1.2 1.7 1 1.7 -0.2 1.7 -0.7 1.7 -0.4 1.7 0.4 1.8 -0.1 1.7 -0.8 1.7 0.3 1.7 0.7 1.7 -0.3 1.7 -0.7 1.7 0.5 1.8 1.9 1.7 0.8 1.7 -0.6 1.7 -1.2 1.7 -0.3 1.7 -0.7 1.7 -0.7 1.8 0.4 1.7 -0.1 1.7 -1.7 1.7 -0.6 1.7 0.2 1.7 -0.3 1.7 0.2 1.8 2.1 1.7 1.8 1.7 -0.4 1.7 -0.6 1.7 1 1.7 0.3 1.7 0.5 1.8 1.4 1.7 0.6 1.7 -1.1 1.7 -0.6 1.7 -0.2 1.7 0.1 1.7 -0.5 1.8 -0.3 1.7 -0.4 1.7 -1.4 1.7 -1.2 1.7 -1.3 1.7 -0.4 1.7 0.4 1.8 0 1.7 -0.2 1.7 -0.8 1.7 -0.9 1.7 -0.1 1.7 -0.6 1.7 -0.2 1.8 1.3 1.7 2.7 1.7 2.3 1.7 0.7 1.7 0 1.7 -0.3 1.7 -0.6 1.8 -0.4 1.7 0.3 1.7 -0.5 1.7 -1 1.7 -0.2 1.7 0.6 1.7 1.8 1.8 2.3 1.7 1.6 1.7 0.2 1.7 -1.1 1.7 -1.3 1.7 -1.4 1.7 0.5 1.8 1.5 1.7 1.2 1.7 -0.1 1.7 -2.5 1.7 -2.8 1.7 -0.6 1.7 0.2 1.8 0.6 1.7 0.9 1.7 0.3 1.7 -1.9 1.7 -0.8 1.7 0.6 1.7 0.6 1.8 0.5 1.7 0.1 1.7 -0.9 1.7 -0.9 1.7 -0.3 1.7 0.7 1.7 1.6 1.8 2.6 1.7 0.7 1.7 -0.6 1.7 -0.8 1.7 -0.3 1.7 0.6 1.7 1 1.8 1 1.7 0.5 1.7 -1.5 1.7 -1.7 1.7 -1.7 1.7 -0.2 1.7 1.5 1.8 2.5 1.7 2.1 1.7 0 1.7 -1.1 1.7 -2.5 1.7 -2.3 1.7 -1.4 1.8 0.4 1.7 0.3 1.7 0.4 1.7 0.2 1.7 -0.2 1.7 0.2 1.7 0.8 1.8 0.7 1.7 -0.8 1.7 -1 1.7 -1.3 1.7 -1.6 1.7 0.5 1.7 1.4 1.8 1.7 1.7 1.5 1.7 0.3 1.7 -1.9 1.7 -1.4 1.7 -1.4 1.7 1 1.8 2 1.7 1.2 1.7 -0.8 1.7 -1.4 1.7 -1.5 1.7 -0.1 1.7 0.8 1.8 1.4 1.7 0.8 1.7 0.4 1.7 0.2 1.7 -1.7 1.7 -1.4 1.7 0.6 1.8 1.4 1.7 0.1 1.7 -0.9 1.7 -1.4 1.7 -1 1.7 -1.4 1.7 0.8 1.8 3.3 1.7 1.7 1.7 -0.4 1.7 -0.5 1.7 -0.2 1.7 0.2 1.7 0.3 1.8 0.9 1.7 1.1 1.7 0.8 1.7 -0.5 1.7 -1.1 1.7 -0.8 1.7 -0.3 1.8 0.1 1.7 0.9 1.7 0.4 1.7 -0.6 1.7 -0.7 1.7 0.8 1.7 1.5 1.8 1.1 1.7 -0.3 1.7 -1.3 1.7 -2.6 1.7 -1.2 1.7 -1 1.7 -0.6 1.8 0.7 1.7 1.9 1.7 1.4 1.7 0.1 1.7 -1.4 1.7 -1.5 1.7 -0.6 1.8 0.7 1.7 2.2 1.7 0.8 1.7 -0.7M358.3 70.7l1.7 -0.7 1.7 -0.7 1.7 -0.1 1.7 0.2 1.8 0.5 1.7 1.1 1.7 -0.3 1.7 -0.9 1.7 -0.6 1.7 -0.3 1.7 0.1 1.8 0.6 1.7 1.4 1.7 1.8 1.7 -0.2 1.7 -0.8 1.7 -0.8 1.7 0.8 1.8 1.2 1.7 2 1.7 1.1 1.7 -0.3 1.7 -1.1 1.7 -0.5 1.7 0.9 1.8 1.3 1.7 0.3 1.7 -1.7 1.7 -3 1.7 -1.3 1.7 0.3 1.7 1 1.8 0.6 1.7 -0.5 1.7 -1 1.7 -0.6 1.7 -0.2 1.7 0.4 1.7 0.8 1.8 2.2 1.7 1.2 1.7 -0.8 1.7 -1.1 1.7 -1 1.7 -0.6 1.7 -0.4 1.8 -0.1 1.7 0.2 1.7 0.9 1.7 1 1.7 0 1.7 -1 1.7 -0.7 1.8 0.6 1.7 0.8 1.7 -2.1 1.7 -2.1 1.7 -0.7 1.7 1 1.7 1.6 1.8 2.5 1.7 1.8 1.7 0.5 1.7 -1.8 1.7 -1.7 1.7 -0.1 1.7 1.8 1.8 1.5 1.7 0.8 1.7 0 1.7 -0.9 1.7 -2.4 1.7 -0.8 1.7 1.1 1.8 2.6 1.7 0.8 1.7 -1 1.7 -2 1.7 -1.1 1.7 -0.6 1.7 -0.5 1.8 1.4 1.7 1.2 1.7 -0.3 1.7 -0.8 1.7 -0.4 1.7 -0.4 1.7 0.1 1.8 0.9 1.7 0.8 1.7 -0.5 1.7 -2 1.7 -2.5 1.7 -0.7 1.7 1.3 1.8 2.9 1.7 1.6 1.7 -0.6 1.7 -1.5 1.7 -1 1.7 -1.1 1.7 0.8 1.8 1.5 1.7 1.6 1.7 -0.4 1.7 -1.2 1.7 -3 1.7 -1.8 1.7 1.1 1.8 3.4 1.7 1.6 1.7 -0.9 1.7 -2.2 1.7 -1.3 1.7 0 1.7 2.1 1.8 2.3 1.7 1.8 1.7 -0.4 1.7 -1.3 1.7 -2.1 1.7 -1.2 1.7 1 1.8 2.6 1.7 1.8 1.7 -0.5 1.7 -3.1 1.7 -4.2 1.7 -1.6 1.7 0.9 1.8 1.8 1.7 1 1.7 1.4 1.7 -0.7 1.7 -2 1.7 -1.5 1.7 1.9 1.8 2 1.7 0.9 1.7 -0.5 1.7 -1 1.7 -1.8 1.7 -0.9 1.7 2 1.8 3.6 1.7 1.6 1.7 0.1 1.7 -2.5 1.7 -2.2 1.7 -0.6 1.7 2.6 1.8 2.6 1.7 2.6 1.7 0.5 1.7 -1.5 1.7 -3 1.7 -0.5 1.7 1.9 1.8 2.8 1.7 0.9 1.7 -0.6 1.7 -1.3 1.7 -3 1.7 -1.2 1.7 2.2 1.8 4 1.7 1.3 1.7 -0.7 1.7 -2.3 1.7 -1.7 1.7 -0.1 1.7 1.1 1.8 1 1.7 -0.5 1.7 -0.8 1.7 -2.2 1.7 -3.1 1.7 -1.2 1.7 0.7 1.8 2.8 1.7 2.3 1.7 0.4 1.7 -1.8 1.7 -2.4 1.7 -2.1 1.7 1.4 1.8 2.3 1.7 2.3 1.7 0.3 1.7 -1.2 1.7 -3 1.7 -1.4 1.7 0.3 1.8 1.3 1.7 0 1.7 -1.5 1.7 -2.3 1.7 -1.3 1.7 -0.7 1.7 2.5 1.8 2.4 1.7 1.8 1.7 -0.5 1.7 -0.9 1.7 -1.6 1.7 -1.8 1.7 0.9 1.8 2.2 1.7 1.6 1.7 0.5 1.7 -1.5M358.3 115.3l1.7 -6.2 1.7 -4.1 1.7 -1.6 1.7 2 1.8 4.4 1.7 3 1.7 -0.4 1.7 -3.9 1.7 -4.9 1.7 -1.9 1.7 2.1 1.8 5.1 1.7 3.3 1.7 0.3 1.7 -4.8 1.7 -4.1 1.7 -1.2 1.7 3.6 1.8 4.2 1.7 3.9 1.7 -0.5 1.7 -3.5 1.7 -4.1 1.7 -1.2 1.7 1.4 1.8 4.4 1.7 3.7 1.7 -0.1 1.7 -4 1.7 -3.4 1.7 -2 1.7 2.2 1.8 3.9 1.7 4 1.7 -0.9 1.7 -3.2 1.7 -4.7 1.7 -3.5 1.7 0.8 1.8 5.1 1.7 4.5 1.7 0.7 1.7 -3.7 1.7 -5.2 1.7 -1.3 1.7 3.5 1.8 5.7 1.7 3.3 1.7 0.3 1.7 -4.4 1.7 -3.9 1.7 -3.2 1.7 2 1.8 3.8 1.7 4.6 1.7 0.2 1.7 -2.9 1.7 -5.1 1.7 -1.8 1.7 2.3 1.8 5.9 1.7 2.8 1.7 -1.2 1.7 -5.2 1.7 -3.8 1.7 -1.2 1.7 2.7 1.8 4.4 1.7 5.2 1.7 0.6 1.7 -3.5 1.7 -6.8 1.7 -3.5 1.7 1.4 1.8 6.7 1.7 5.9 1.7 0 1.7 -5.7 1.7 -7.7 1.7 -3.3 1.7 2.7 1.8 7.9 1.7 4.2 1.7 -1.6 1.7 -8.3 1.7 -6.5 1.7 -3.2 1.7 3.8 1.8 9.4 1.7 6.8 1.7 -0.2 1.7 -7.8 1.7 -9.3 1.7 -2.3 1.7 4.9 1.8 9.2 1.7 4.8 1.7 -1.3 1.7 -8.5 1.7 -6.8 1.7 -2.6 1.7 6.1 1.8 7.3 1.7 7.5 1.7 -1.1 1.7 -6.3 1.7 -8.5 1.7 -0.8 1.7 5.5 1.8 11.3 1.7 7.9 1.7 0 1.7 -7.5 1.7 -7.4 1.7 -4.1 1.7 5.2 1.8 7.4 1.7 7.5 1.7 -1.3 1.7 -6.8 1.7 -11.4 1.7 -5.2 1.7 3.2 1.8 9.8 1.7 8.1 1.7 0.5 1.7 -9 1.7 -11.1 1.7 -3.7 1.7 3.9 1.8 10 1.7 5.9 1.7 -1.6 1.7 -10.1 1.7 -7.9 1.7 -3.8 1.7 6.4 1.8 9 1.7 8.9 1.7 -2.3 1.7 -7.4 1.7 -10.6 1.7 -4 1.7 4.9 1.8 12.9 1.7 7.2 1.7 0.1 1.7 -11 1.7 -9.4 1.7 -4.8 1.7 6.4 1.8 8.6 1.7 9.3 1.7 -0.2 1.7 -6.1 1.7 -9.5 1.7 -3.2 1.7 4.3 1.8 9.6 1.7 5.7 1.7 -1.6 1.7 -10.7 1.7 -11.7 1.7 -3.5 1.7 4.9 1.8 10.6 1.7 5.8 1.7 -0.4 1.7 -7.6 1.7 -5.8 1.7 -2.7 1.7 3.9 1.8 9.9 1.7 7.6 1.7 -0.8 1.7 -8.5 1.7 -9.1 1.7 -2.5 1.7 4.9 1.8 10.6 1.7 5.9 1.7 0.1 1.7 -8.4 1.7 -7.8 1.7 -4.6 1.7 5.1 1.8 6.9 1.7 6.7 1.7 -0.6 1.7 -5.4 1.7 -9.1 1.7 -3 1.7 4.3 1.8 8.6 1.7 3.5 1.7 -1.8 1.7 -6.1 1.7 -5.8 1.7 -3.9 1.7 4.8 1.8 6.9 1.7 7 1.7 -0.1 1.7 -4.4 1.7 -8 1.7 -3.6 1.7 2.4 1.8 7.1 1.7 5.7 1.7 -0.3 1.7 -5.2M358.3 151.2l1.7 -6.3 1.7 -2.9 1.7 -0.1 1.7 3.1 1.8 5.6 1.7 1.7 1.7 -2.9 1.7 -6.6 1.7 -5.2 1.7 -0.5 1.7 4.7 1.8 6.4 1.7 1.9 1.7 -4 1.7 -7.3 1.7 -3.8 1.7 -0.3 1.7 5.1 1.8 4.9 1.7 3.8 1.7 -1.7 1.7 -3.5 1.7 -4.5 1.7 0.9 1.7 4.9 1.8 7.6 1.7 3.2 1.7 -2.1 1.7 -6.4 1.7 -4.2 1.7 -2.4 1.7 3.9 1.8 5 1.7 4.3 1.7 -2.3 1.7 -4.8 1.7 -5.4 1.7 -0.6 1.7 3.7 1.8 6.8 1.7 3.3 1.7 -2.2 1.7 -6.1 1.7 -4.9 1.7 0 1.7 5 1.8 7 1.7 2.7 1.7 -2.3 1.7 -6 1.7 -3.5 1.7 0.2 1.7 5.2 1.8 5.1 1.7 3.5 1.7 -3.2 1.7 -5.6 1.7 -6.9 1.7 -1.4 1.7 5.2 1.8 8.4 1.7 3.8 1.7 -2.3 1.7 -8.5 1.7 -5.3 1.7 -0.7 1.7 6.2 1.8 6.7 1.7 6.3 1.7 -1.5 1.7 -5.2 1.7 -6.1 1.7 0 1.7 4.3 1.8 7.4 1.7 2.6 1.7 -3.9 1.7 -10.1 1.7 -8.6 1.7 -1.7 1.7 6.8 1.8 10.9 1.7 4.6 1.7 -3.4 1.7 -11.5 1.7 -6.9 1.7 -0.3 1.7 6.1 1.8 10.7 1.7 5.2 1.7 -3.2 1.7 -11.1 1.7 -11 1.7 -2.6 1.7 7.6 1.8 12.9 1.7 5.2 1.7 -4 1.7 -11.9 1.7 -8.8 1.7 -3.4 1.7 8.7 1.8 10.6 1.7 8.3 1.7 -4.3 1.7 -8.6 1.7 -10.9 1.7 -0.2 1.7 7.8 1.8 13.9 1.7 8.3 1.7 -2.3 1.7 -12.5 1.7 -9.1 1.7 -2.3 1.7 10.1 1.8 10.8 1.7 8.7 1.7 -5.6 1.7 -10.7 1.7 -13.4 1.7 -3 1.7 6.9 1.8 14.5 1.7 9 1.7 -2.5 1.7 -13.1 1.7 -12.9 1.7 -2.2 1.7 9.1 1.8 14.5 1.7 7 1.7 -3.7 1.7 -16.1 1.7 -11 1.7 -2.4 1.7 12.2 1.8 12.4 1.7 9.2 1.7 -4.5 1.7 -10.1 1.7 -12.7 1.7 -2.2 1.7 9.2 1.8 15.6 1.7 6.4 1.7 -3.6 1.7 -11.8 1.7 -9 1.7 -4.4 1.7 7.9 1.8 10 1.7 8.3 1.7 -5 1.7 -10.7 1.7 -13.1 1.7 -1.9 1.7 6.5 1.8 13.8 1.7 7.6 1.7 -3 1.7 -12.1 1.7 -11.4 1.7 -1.2 1.7 9.2 1.8 12.7 1.7 5.1 1.7 -4.2 1.7 -14.1 1.7 -9.7 1.7 -2.5 1.7 6.3 1.8 12.7 1.7 7.7 1.7 -2.1 1.7 -11.4 1.7 -11 1.7 -2.6 1.7 6.7 1.8 12.6 1.7 6 1.7 -2.2 1.7 -11.8 1.7 -8.9 1.7 -2.5 1.7 10.2 1.8 10.3 1.7 7.5 1.7 -3.7 1.7 -8.5 1.7 -11.1 1.7 -1.2 1.7 7.5 1.8 14.5 1.7 8.3 1.7 -2.2 1.7 -10.3 1.7 -6.6 1.7 -2 1.7 6.8 1.8 8.2 1.7 6.5 1.7 -4.2 1.7 -8.4 1.7 -10.2 1.7 -1.8 1.7 4.8 1.8 10 1.7 5.7 1.7 -2.2 1.7 -9.4M358.3 188.6l1.7 -5.4 1.7 -2.5 1.7 -0.4 1.7 2.4 1.8 5 1.7 3.5 1.7 -0.6 1.7 -4.2 1.7 -3.7 1.7 0.2 1.7 4.5 1.8 5.6 1.7 1.2 1.7 -2.9 1.7 -6.2 1.7 -4.2 1.7 -0.7 1.7 5.7 1.8 5 1.7 2.7 1.7 -3.6 1.7 -4.3 1.7 -4.5 1.7 0.3 1.7 3.8 1.8 6.7 1.7 2.9 1.7 -2.6 1.7 -6.4 1.7 -3.3 1.7 0.2 1.7 3.7 1.8 3.3 1.7 1.6 1.7 -2.2 1.7 -3.5 1.7 -3.7 1.7 1.2 1.7 3.9 1.8 5.9 1.7 1.8 1.7 -3.1 1.7 -7.1 1.7 -5.1 1.7 -0.1 1.7 4.8 1.8 5.4 1.7 1.1 1.7 -3.9 1.7 -7.1 1.7 -3.7 1.7 -0.1 1.7 5.6 1.8 5.4 1.7 2.7 1.7 -3.4 1.7 -4.6 1.7 -5 1.7 0.1 1.7 5.4 1.8 6.6 1.7 1.9 1.7 -2.9 1.7 -6.5 1.7 -3.7 1.7 0.8 1.7 5.7 1.8 5.2 1.7 3.7 1.7 -2.6 1.7 -4.8 1.7 -5.8 1.7 -0.1 1.7 4.8 1.8 8.6 1.7 3.6 1.7 -2.3 1.7 -7.3 1.7 -6.4 1.7 -1 1.7 5.9 1.8 9.3 1.7 3.5 1.7 -3.4 1.7 -9.8 1.7 -6.6 1.7 -1.3 1.7 5.3 1.8 10.9 1.7 4.9 1.7 -4 1.7 -11.5 1.7 -8.1 1.7 0.7 1.7 8.2 1.8 10.9 1.7 4.5 1.7 -3.3 1.7 -10.6 1.7 -7.7 1.7 -2 1.7 8.4 1.8 8.5 1.7 7 1.7 -4.2 1.7 -9.2 1.7 -11.2 1.7 -0.6 1.7 6.6 1.8 12.6 1.7 6.5 1.7 -2.7 1.7 -10.7 1.7 -8.1 1.7 -3.3 1.7 7.7 1.8 9.1 1.7 7 1.7 -6.1 1.7 -10.6 1.7 -12.2 1.7 -1.3 1.7 6.9 1.8 14.7 1.7 7.7 1.7 -4.1 1.7 -13.8 1.7 -11.1 1.7 0.1 1.7 11.4 1.8 14.5 1.7 5.2 1.7 -4 1.7 -12.7 1.7 -8.6 1.7 -2 1.7 8.9 1.8 9.3 1.7 6.6 1.7 -5 1.7 -9.8 1.7 -11.6 1.7 -0.9 1.7 10.9 1.8 15.4 1.7 5.8 1.7 -4.1 1.7 -12.7 1.7 -8.9 1.7 -2.5 1.7 10.2 1.8 10.2 1.7 8 1.7 -4.9 1.7 -9.6 1.7 -11.8 1.7 -2.2 1.7 5.8 1.8 13 1.7 6.9 1.7 -4 1.7 -13.5 1.7 -12 1.7 -1.6 1.7 9.5 1.8 14.8 1.7 6.2 1.7 -3.8 1.7 -12 1.7 -7.3 1.7 -1.5 1.7 5.8 1.8 12 1.7 7.1 1.7 -2.1 1.7 -10.7 1.7 -10 1.7 -1.6 1.7 6.2 1.8 9.8 1.7 4.4 1.7 -3.9 1.7 -11.2 1.7 -7 1.7 -1.4 1.7 8.6 1.8 8.3 1.7 6.6 1.7 -2.7 1.7 -7.6 1.7 -8.7 1.7 1.1 1.7 7 1.8 12.2 1.7 6.8 1.7 -2.1 1.7 -11.6 1.7 -8.7 1.7 -3.3 1.7 8 1.8 7.9 1.7 4.7 1.7 -4.8 1.7 -8.1 1.7 -9.6 1.7 -0.1 1.7 6.2 1.8 10.4 1.7 5.1 1.7 -3 1.7 -10.4\"/><path fill=\"url(#drop)\" d=\"M360 6C368 44 424 100 424 150A64 64 0 0 1 296 150C296 100 352 44 360 6Z\"/><ellipse cx=\"331\" cy=\"147\" rx=\"9\" ry=\"19\" fill=\"#fff\" opacity=\".8\" transform=\"rotate(12 331 147)\"/><\/svg>\n  <h1>EEG viewer<\/h1>\n  <p>Open an EDF, EDF+ or BDF recording, or drop one here. A BrainVision recording is three files (.vhdr, .vmrk, .eeg): choose or drop them together, and so with an EEGLAB recording (.set, .fdt). For MEG, open a FIF file, or drop the folder (.ds) of a CTF recording. Everything is read on this computer and sent nowhere.<\/p>\n  <div><button class=\"main\" id=\"open\">Open a recording<\/button><button id=\"try\">Try a made-up example<\/button><\/div>\n  <p class=\"fine\">For looking at data, not for diagnosis.<\/p>\n<\/div>\n<main id=\"view\" hidden>\n  <div id=\"left\"><canvas id=\"axis\"><\/canvas><div id=\"body\" tabindex=\"0\" aria-label=\"EEG traces\"><canvas id=\"traces\"><\/canvas><\/div><\/div>\n  <aside>\n    <section><h2><span>Annotations<\/span><\/h2><div class=\"list\" id=\"marks\"><\/div><\/section>\n    <section><h2><span>Channels<\/span> <button id=\"all\">Show all<\/button><\/h2><div class=\"list\" id=\"channels\"><\/div><\/section>\n  <\/aside>\n<\/main>\n<footer id=\"foot\" hidden>\n  <button id=\"back\" title=\"Page Up\">Back<\/button><button id=\"next\" title=\"Page Down\">Next<\/button>\n  <span id=\"where\"><\/span>\n  <div id=\"bar\" role=\"slider\" tabindex=\"0\" aria-label=\"Position in the recording\"><div id=\"thumb\"><\/div><div id=\"ticks\"><\/div><\/div>\n<\/footer>\n<div id=\"tip\" hidden><\/div>\n<dialog id=\"lab\" aria-labelledby=\"labname\">\n  <div class=\"labhead\">\n    <h1 id=\"labname\">Analyse<\/h1>\n    <fieldset class=\"views\"><legend>What to analyse<\/legend><label><input type=\"radio\" name=\"view\" value=\"spectrum\" checked><span>Spectrum<\/span><\/label><label><input type=\"radio\" name=\"view\" value=\"average\"><span>Average<\/span><\/label><label><input type=\"radio\" name=\"view\" value=\"ica\"><span>ICA<\/span><\/label><\/fieldset>\n    <button id=\"shut\">Close<\/button>\n  <\/div>\n  <div class=\"ask\" id=\"sensorbox\" hidden><label>Sensors<select id=\"sensors\"><\/select><\/label><\/div>\n  <div class=\"ask\" data-view=\"spectrum\"><label>Over<select id=\"over\"><\/select><\/label><\/div>\n  <div class=\"ask\" data-view=\"average\" hidden>\n    <label>Around<select id=\"event\"><\/select><\/label>\n    <label>Compared with<select id=\"versus\"><\/select><\/label>\n    <label>Of<select id=\"what\"><option value=\"\">Voltage<option value=\"70:150\">High gamma, 70 to 150 Hz<option value=\"13:30\">Beta, 13 to 30 Hz<option value=\"8:13\">Alpha, 8 to 13 Hz<option value=\"4:8\">Theta, 4 to 8 Hz<\/select><\/label>\n    <label>Seconds before<input id=\"before\" type=\"number\" min=\"0\" max=\"60\" step=\"0.1\" value=\"0.2\"><\/label>\n    <label>Seconds after<input id=\"after\" type=\"number\" min=\"0\" max=\"60\" step=\"0.1\" value=\"0.8\"><\/label>\n    <label title=\"Peak to peak, in any channel\"><span>Drop above, <span id=\"rejectunit\">µV<\/span><\/span><input id=\"reject\" type=\"number\" min=\"0\" step=\"10\" placeholder=\"Off\"><\/label>\n    <button id=\"test\" hidden>Test the difference<\/button>\n  <\/div>\n  <div class=\"ask\" data-view=\"ica\" hidden><button id=\"find\">Find components<\/button><span id=\"spent\" aria-hidden=\"true\"><\/span><button id=\"cut\" hidden>Remove from the traces<\/button><button id=\"uncut\" hidden>Put back<\/button><\/div>\n  <div id=\"graph\" data-view=\"spectrum average\"><div class=\"labplot\"><canvas id=\"plot\" tabindex=\"0\" role=\"slider\"><\/canvas><\/div><div id=\"maps\"><\/div><\/div>\n  <div class=\"labnote\"><span id=\"legend\"><\/span><span id=\"point\"><\/span><span id=\"labsay\" role=\"status\"><\/span><\/div>\n  <div class=\"labtable\"><table id=\"table\"><\/table><\/div>\n<\/dialog>\n";

// <eeg-viewer>: the page around the engine. Blood decides what the lines are; this only loads, paints and listens.

const GUTTER = 118, AXIS = 42, ROW = 24, MM = 96 / 25.4, MOST = 256;
/** What of a sensor's own unit is drawn as high as a microvolt. The engine's pictures use the same numbers. */
const PER_UV = { mag: 50, grad: 20 };
const isMeg = c => c.kind in PER_UV;
/** Electrodes, on the head or inside the skull, the differences of two, and MEG sensors. */
const isBrain = c => c.kind === 'scalp' || c.kind === 'contact' || c.kind === 'bipolar' || isMeg(c);
/** The kinds of channel in a MEG recording, in the order of their list. */
const GROUPS = [['mag', 'Magnetometer'], ['grad', 'Gradiometer'], ['scalp', 'Electrode'], ['', 'Other channel']];
const groupOf = c => GROUPS.find(([k]) => k === c.kind) ?? GROUPS[3];
const STEPS = [1, 2, 3, 5, 7, 10, 15, 20, 30, 50, 70, 100, 200, 500];
const two = n => String(n).padStart(2, '0');
const clock = (s, digits = 0) => {
  const k = 10 ** digits, r = Math.round(s * k) / k, w = Math.floor(r);
  const t = `${Math.floor(w / 3600)}:${two(Math.floor(w / 60) % 60)}:${two(w % 60)}`;
  return digits ? t + (r - w).toFixed(digits).slice(1) : t;
};
const nice = v => { const p = 10 ** Math.floor(Math.log10(v)); return [5, 2, 1].map(k => k * p).find(k => k <= v) ?? p; };
const amount = (v, unit) => unit === 'µV' && Math.abs(v) >= 1000 ? `${+(v / 1000).toPrecision(3)} mV` : `${+v.toPrecision(3)} ${unit}`;

const pauseText = s => Number.isNaN(s) ? 'Pause of unknown length' : `Pause of ${s < .995 ? `${Math.round(s * 1000)} ms` : clock(s, Number.isInteger(+s.toFixed(2)) ? 0 : 2)}`;

/** Fit a canvas to its place at the screen's own sharpness, and clear it. */
function canvas(c, w, h) {
  // Browsers paint nothing at all on a canvas that is too high.
  const k = Math.min(devicePixelRatio || 1, 32767 / h);
  if (c.width !== Math.round(w * k) || c.height !== Math.round(h * k)) { c.width = Math.round(w * k); c.height = Math.round(h * k); c.style.width = `${w}px`; c.style.height = `${h}px`; }
  const g = c.getContext('2d');
  g.setTransform(k, 0, 0, k, 0, 0); g.clearRect(0, 0, w, h); g.font = '12px system-ui, sans-serif'; g.textBaseline = 'middle';
  return g;
}
/** The files that were dropped, and for a folder, as CTF recordings are, those directly inside. */
async function dropped({ items, files }) {
  // Both lists are empty again after the first wait.
  const plain = [...files], entries = [...items].map(i => i.webkitGetAsEntry?.()).filter(Boolean);
  if (!entries.some(e => e.isDirectory)) return plain;
  const out = [], ask = (o, name) => new Promise((ok, no) => o[name](ok, no));
  for (const e of entries) {
    if (e.isFile) { out.push(await ask(e, 'file')); continue; }
    const reader = e.createReader();
    for (;;) {
      const some = await ask(reader, 'readEntries');
      if (!some.length) break;
      for (const one of some) if (one.isFile) out.push(await ask(one, 'file'));
    }
  }
  return out;
}
/** A file's name from its address, also when that holds a stray %. */
function nameOf(src) { const n = src.split(/[?#]/)[0].split('/').pop(); try { return decodeURIComponent(n); } catch { return n; } }

class EegViewer extends HTMLElement {
  static observedAttributes = ['src'];
  #in = null; #src = null;
  connectedCallback() { this.#start(); if (this.getAttribute('src') !== this.#src) this.attributeChangedCallback(); }
  // An element that a script makes, or that the page's parser meets after the script, gets its src before it is in the page.
  attributeChangedCallback() { if (!this.isConnected) return; this.#src = this.getAttribute('src'); if (this.#src) this.#fetch(this.#src); }
  #start() {
    if (this.#in) return this.#in;
    if (!this.hasAttribute('tabindex')) this.tabIndex = 0;
    this.attachShadow({ mode: 'open' }).innerHTML = PAGE;
    return this.#in = mount(this, this.shadowRoot);
  }
  async #fetch(src) {
    const { show, fail, turns } = this.#start(), was = turns();
    // Another address was given meanwhile, or somebody opened a file, which stays.
    const late = () => src !== this.#src || turns() !== was;
    try {
      const got = await fetch(src);
      if (!got.ok) throw new EegError('not-found', `The recording could not be loaded (${got.status}).`);
      const blob = await got.blob();
      if (!late()) await show(blob, nameOf(src));
    } catch (e) { if (!late()) fail(e instanceof EegError ? e : new EegError('not-found', 'The recording could not be loaded.', e)); }
  }
  /** Show a File, a Blob, bytes or an opened recording. */
  open(source, name) { return this.#start().show(source, name); }
  /** Move the window to start at this many seconds. */
  goTo(seconds) { this.#start().go(seconds); }
}

/** Fill one viewer and wire it up. */
function mount(host, root) {
  const $ = id => root.getElementById(id);
  for (const s of STEPS) $('sens').add(new Option(`${s} µV/mm`, s, s === 10, s === 10));
  /** One choice serves all kinds of sensors, so it says what it means for the first kind that is there. */
  function sensitivities(signals) {
    const kinds = Object.keys(PER_UV).filter(k => signals.some(c => c.kind === k)), unit = { mag: 'fT/mm', grad: 'fT/cm/mm' };
    for (const o of $('sens').options) {
      const all = [...kinds.map(k => `${o.value * PER_UV[k]} ${unit[k]}`), `${o.value} µV/mm`];
      o.textContent = all[0]; o.title = all.length > 1 ? all.join(', ') : '';
    }
  }

  let rec = null;      // the open recording
  let turn = 0;        // counts opened files, so late answers for an old one are dropped
  let last = null;     // what is on screen, for the pointer

  const say = t => { $('say').textContent = t; $('say').hidden = !t; };
  const num = id => Number($(id).value);
  const look = () => ({ low: num('low'), high: num('high'), notch: num('notch') });

  async function show(source, name) {
    const mine = ++turn;
    say('');
    try {
      const r = source instanceof Recording ? source : await open(source);
      if (mine !== turn) return;
      if (!r.signals.length) throw new EegError('no-signals', 'This file holds only annotations, no signals.');
      // The usual channels first; triggers and the like only when there is nothing else.
      const best = r.signals.filter(c => c.kind !== 'other' && !c.bad), meg = ['mag', 'grad'].map(k => best.filter(c => c.kind === k)).find(l => l.length);
      // Of MEG one kind of sensor at first, and all of it: a head map with a hole would mislead.
      const shown = new Set(meg ?? (best.length ? best : r.signals).slice(0, MOST));
      // `without` holds the components that are taken out of everything shown, or nothing.
      rec = { r, without: undefined, reading: true, total: r.seconds, at: 0, shown, notes: [] };
      cleaned(); $('lab').close();
      const [h, m, s] = r.time.split(/[.:]/).map(Number);
      rec.clock = [h, m, s].every(Number.isFinite) ? h * 3600 + m * 60 + s : null;
      for (const id of ['top', 'view', 'foot']) $(id).hidden = false;
      $('start').hidden = true;
      const files = [source].flat(), heads = files.filter(f => /\.(vhdr|res4|set)$/i.test(f.name));
      $('name').textContent = name || r.files?.[0] || (heads[0] ?? files.find(f => !/\.(eeg|vmrk)$/i.test(f.name)) ?? files[0]).name?.replace(/\.res4$/i, '') || 'Recording';
      const rates = [...new Set(r.signals.map(c => +c.rate.toFixed(2)))];
      $('facts').textContent = `${r.format}, ${r.signals.length} channels, ${rates.length > 3 ? `${Math.min(...rates)} to ${Math.max(...rates)}` : rates.join(' / ')} Hz, ${clock(rec.total)}${r.date && `, recorded ${r.date} at ${r.time}`}`;
      if (r.cutShort) say('This file is shorter than its header says. Showing the part that is there.');
      else if (r.missing) say(`There are no annotations and no date, because they are in ${r.missing}. Open that file together with the others.`);
      else if (r.shielded) say('Recorded with MaxShield, which distorts the signals. Run MaxFilter or MNE\'s Maxwell filter on the file before you trust what you see.');
      else if (r.continues) say(`This is only a part: the recording goes on in ${r.continues}. Open all of its files together.`);
      else if (r.files ? files.length > r.files.length : files.length > 1 && heads.length !== 1) say(`Only ${$('name').textContent} is shown. Recordings are opened one at a time.`);
      // Inside the skull the waves are several times as large. A sensitivity that somebody chose stays.
      if (r.signals.some(c => c.kind === 'contact') && num('sens') === 10) $('sens').value = 50;
      sensitivities(r.signals);
      const noise = r.projections.filter(p => !p.done);
      $('noisebox').hidden = !noise.length; $('noise').value = '1'; $('noise').title = noise.map(p => p.name).join(', ');
      montages(); channels(); marks(); draw();
      host.focus({ preventScroll: true });
      host.dispatchEvent(new CustomEvent('eeg-open', { detail: r }));
      // Annotations can sit anywhere, so the file is read once in the background.
      // A bad file opened meanwhile leaves this one on screen, so only another recording ends the reading.
      const own = rec;
      await r.notes(all => { if (rec !== own) return false; rec.notes = all; marks(); draw(); bench.heard(); });
      if (rec === own) { rec.reading = false; bench.heard(); }
      return r;
    } catch (e) {
      if (mine !== turn) return;
      say(e.message);
      host.dispatchEvent(new CustomEvent('eeg-error', { detail: e }));
    }
  }

  /** Pauses and annotations in the order of time. */
  const events = ({ r, notes }) => r.pauses.length ? [...r.pauses.map(p => ({ at: p.at, lasts: 0, text: pauseText(p.lasts), pause: true })), ...notes].sort((a, b) => a.at - b.at) : notes;

  function marks() {
    const all = events(rec), box = $('marks'), some = all.slice(0, 2000);
    box.replaceChildren(...some.map(n => {
      const b = document.createElement('button'), t = document.createElement('time'), s = document.createElement('span');
      t.textContent = clock(Math.floor(n.at)); s.textContent = n.text; b.append(t, s);
      b.onclick = () => go(n.at - num('win') / 4);
      return b;
    }));
    if (!some.length || all.length > some.length) {
      const p = document.createElement('div'); p.className = 'none';
      p.textContent = some.length ? `and ${all.length - some.length} more, shown in the traces` : 'None in this file.';
      box.append(p);
    }
    // The list ends somewhere, but the bar must not look as if the annotations did.
    // The list ends somewhere, but the bar must not look as if the annotations did.
    $('ticks').replaceChildren(...[...new Set(all.map(n => Math.round(2000 * n.at / rec.total)))].map(k => { const i = document.createElement('i'); i.style.left = `${k / 20}%`; return i; }));
  }

  /** Offer the montages that this file has the electrodes for, and keep the last choice when it is still there. */
  function montages() {
    const m = $('montage'), was = m.value, { r } = rec, heads = r.signals.filter(c => c.kind === 'scalp' || c.kind === 'contact');
    m.replaceChildren(new Option('As recorded', ''));
    if (heads.length > 1) m.add(new Option('Average reference', 'average'));
    if (r.ears.length) m.add(new Option('Linked ears', 'ears'));
    if (r.montages.shafts.length) m.add(new Option('Bipolar, along each electrode', 'shafts'));
    if (r.montages.longitudinal.length) m.add(new Option('Bipolar, longitudinal', 'longitudinal'));
    if (r.montages.transverse.length) m.add(new Option('Bipolar, transverse', 'transverse'));
    if (heads.length > 1) {
      const g = document.createElement('optgroup');
      g.label = 'Against one electrode';
      g.append(...heads.map(c => new Option(c.name, `at ${c.name}`)));
      m.append(g);
    }
    m.value = [...m.options].some(o => o.value === was) ? was : '';
  }
  /** What the choice means for the engine. A difference needs both of its electrodes ticked. */
  function montage() { return { ...against(), projections: !$('noisebox').hidden && $('noise').value === '1' }; }
  function against() {
    const { r, shown } = rec, v = $('montage').value, ticked = r.signals.filter(c => shown.has(c));
    const pairs = r.montages[v], away = v === 'shafts' ? 'contact' : 'scalp';
    if (pairs) return { channels: [...pairs.filter(l => shown.has(l.plus) && shown.has(l.minus)), ...ticked.filter(c => c.kind !== away)] };
    // An electrode that isn't ticked may be a bad one, so it stays out of the average.
    if (v === 'average') {
      const enough = ['scalp', 'contact'].some(k => ticked.filter(c => c.kind === k).length > 1);
      return { channels: ticked, reference: enough ? 'average' : undefined, bad: r.signals.filter(c => !shown.has(c)), average: true };
    }
    return { channels: ticked, reference: v.startsWith('at ') ? r.signals.find(c => (c.kind === 'scalp' || c.kind === 'contact') && c.name === v.slice(3)) : v || undefined };
  }

  function channels() {
    const { signals } = rec.r, shafts = new Set(), meg = signals.some(isMeg);
    // MEG recordings mix hundreds of sensors, so each kind stands together and comes and goes as a whole.
    const all = meg ? GROUPS.flatMap(g => signals.filter(c => groupOf(c) === g)) : signals, partOf = c => meg ? groupOf(c)[1] : c.shaft;
    $('channels').replaceChildren(...all.flatMap(one => {
      const l = document.createElement('label'), c = document.createElement('input');
      c.type = 'checkbox'; c.checked = rec.shown.has(one);
      c.onchange = () => { c.checked ? rec.shown.add(one) : rec.shown.delete(one); draw(); };
      l.append(c, `${one.label || `Channel ${one.index + 1}`}${one.bad ? ' (bad)' : ''}`);
      const part = partOf(one);
      if (!part || shafts.has(part)) return [l];
      // A depth electrode or a grid comes and goes as a whole.
      shafts.add(part);
      const own = all.filter(o => partOf(o) === part), b = document.createElement('button');
      b.className = 'shaft'; b.textContent = meg ? several(own.length, part) : `${part}, ${several(own.length, 'contact')}`; b.title = meg ? 'Show or hide all of these but the bad ones' : 'Show or hide this electrode';
      b.onclick = () => { const on = own.some(o => rec.shown.has(o)); own.forEach(o => on ? rec.shown.delete(o) : o.bad || rec.shown.add(o)); const at = $('channels').scrollTop; channels(); $('channels').scrollTop = at; draw(); };
      return [b, l];
    }));
  }

  function go(t) {
    if (!rec) return;
    rec.at = Math.max(0, Math.min(t, rec.total - num('win')));
    draw();
  }

  let busy = false, wanted = false;
  /** Draw the newest state. While one drawing is under way, any number of requests become one more. */
  async function draw() {
    if (busy) { wanted = true; return; }
    busy = true;
    try { do { wanted = false; await paint(); } while (wanted); }
    catch (e) { say(e.message); }
    finally { busy = false; }
  }

  async function paint() {
    const now = rec, win = num('win'), from = now.at, to = from + win, l = look();
    const { channels: chosen, reference, bad, average, projections } = montage();
    const w = $('body').clientWidth, wide = Math.max(50, w - GUTTER), columns = Math.round(wide);
    const got = await now.r.lines({ without: now.without, channels: chosen, reference, bad, projections, from, to, columns, ...l });
    if (now !== rec) return;
    const css = getComputedStyle(host), color = n => css.getPropertyValue(n).trim();
    const row = Math.max(ROW, $('body').clientHeight / Math.max(1, chosen.length)), h = Math.max(row * chosen.length, 1);
    const g = canvas($('traces'), w, h), x = t => GUTTER + (t - from) / win * wide;

    $('tip').hidden = true;
    // Time: a line per second, or per five or ten when they would crowd.
    const every = [0.2, 1, 5, 10].find(s => s * wide / win >= 60) ?? 10;
    const top = canvas($('axis'), w, AXIS);
    top.textAlign = 'center';
    for (let k = Math.ceil(from / every); k * every <= to; k++) {
      const at = x(k * every);
      g.strokeStyle = color('--grid'); g.beginPath(); g.moveTo(at, 0); g.lineTo(at, h); g.stroke();
      if (at < w - 26) { top.fillStyle = color('--soft'); top.fillText(clock(k * every, every < 1 ? 1 : 0), Math.max(at, GUTTER + 22), 32); }
    }
    top.strokeStyle = color('--line'); top.beginPath(); top.moveTo(0, AXIS - .5); top.lineTo(w, AXIS - .5); top.stroke();

    // Annotations: a line through all channels, the text above them.
    top.textAlign = 'left';
    let free = 0;
    for (const n of events(now)) {
      if (n.at + n.lasts < from || n.at > to) continue;
      const at = Math.max(x(n.at), GUTTER);
      if (n.lasts > 0) { g.fillStyle = color('--mark'); g.globalAlpha = .08; g.fillRect(at, 0, x(Math.min(n.at + n.lasts, to)) - at, h); g.globalAlpha = 1; }
      const ink = color(n.pause ? '--ink' : '--mark');
      if (n.pause) { g.lineWidth = 2; g.setLineDash([6, 4]); }
      g.strokeStyle = ink; g.beginPath(); g.moveTo(at, 0); g.lineTo(at, h); g.stroke(); g.lineWidth = 1; g.setLineDash([]);
      if (at >= free) {
        // The text stands on a block of its colour, like a stamp.
        const long = top.measureText(n.text).width + 12;
        top.fillStyle = n.pause ? ink : color('--blood'); top.fillRect(at - .5, 3, long, 18);
        top.fillStyle = color(n.pause ? '--paper' : '--on'); top.fillText(n.text, at + 5.5, 12.5); free = at + long + 4;
      }
    }

    // Traces. Head electrodes share the chosen sensitivity; everything else gets its own scale, written beside it.
    const perUv = MM / num('sens'), up = num('up');
    last = { from, win, wide, row, lines: [], up };
    got.lines.forEach((line, k) => {
      const c = line.channel, v = line.values, mid = (k + .5) * row;
      const eeg = isBrain(c);
      let lo = Infinity, hi = -Infinity, sum = 0, known = 0;
      // BrainVision files can have gaps, whose values are no numbers.
      for (const y of v) if (!Number.isNaN(y)) { lo = Math.min(lo, y); hi = Math.max(hi, y); sum += y; known++; }
      // Without a low cut an electrode's constant offset would push it off the screen.
      const zero = !known ? 0 : eeg ? (l.low ? 0 : sum / known) : (lo + hi) / 2;
      const scale = eeg ? perUv / (PER_UV[c.kind] ?? 1) : hi > lo ? .85 * row / (hi - lo) : 0;
      // Only head electrodes follow the negative-up custom.
      const y = q => mid - (eeg && !isMeg(c) ? up : 1) * (q - zero) * scale;
      last.lines.push({ line, c });
      g.fillStyle = color('--ink'); g.textAlign = 'left';
      g.fillText((c.plus ? c.label : c.label.replace(/^(EEG|POL)\s+/i, '')), 10, eeg || row < 30 ? mid : mid - 7, GUTTER - 20);
      if (!eeg && row >= 30 && known) { g.fillStyle = color('--soft'); g.fillText(`range ${amount(hi - lo, c.unit)}`, 10, mid + 8, GUTTER - 20); }
      if (!v.length) return;
      if (!known) { g.fillStyle = color('--soft'); g.fillText(`Missing values${l.low || l.high || l.notch ? '; the filters spread them over the page' : ''}`, GUTTER + 8, mid); return; }
      g.save(); g.beginPath(); g.rect(GUTTER, 0, wide, h); g.clip();
      g.strokeStyle = color('--ink'); g.lineWidth = 1; g.lineJoin = 'round'; g.beginPath();
      let on = false;
      const to = (at, q) => { if (Number.isNaN(q)) { on = false; return; } on ? g.lineTo(at, y(q)) : g.moveTo(at, y(q)); on = true; };
      if (line.pairs) for (let i = 0; i < v.length; i += 2) { const at = GUTTER + i / 2 * line.step / win * wide; to(at, v[i]); to(at, v[i + 1]); }
      else for (let i = 0; i < v.length; i++) to(GUTTER + (line.start + i * line.step) / win * wide, v[i]);
      g.stroke(); g.restore();
    });

    // A bar of known height, so the size on this screen never has to be guessed.
    const units = new Map(last.lines.filter(o => isBrain(o.c)).map(o => [o.c.unit, PER_UV[o.c.kind] ?? 1]));
    // Only two fit beside the times.
    [...units].slice(0, 2).forEach(([unit, much], k) => {
      const uv = nice(26 * much / perUv), px = uv * perUv / much, left = units.size > 1 ? 6 + 56 * k : 12;
      top.strokeStyle = top.fillStyle = color('--ink'); top.lineWidth = 2;
      top.beginPath(); top.moveTo(left, 21 - px / 2); top.lineTo(left, 21 + px / 2); top.stroke(); top.lineWidth = 1;
      if (units.size === 1) return top.fillText(`${uv} ${unit}`, 20, 21);
      top.fillText(`${uv}`, left + 6, 14); top.fillText(unit, left + 6, 28);
    });
    const lone = 'The average reference needs at least two electrodes on screen, so the traces are as recorded.';
    if (average && !got.electrodes) say(lone); else if ($('say').textContent === lone) say('');
    $('montage').title = average && got.electrodes ? 'Average of the electrodes that are ticked' : '';
    // After a pause of unknown length nobody knows the time of day.
    const real = now.clock === null || Number.isNaN(now.r.pauses.findLast(p => p.at <= from)?.lasts) ? '' : ` (${clock((now.clock + now.r.elapsed(from)) % 86400)})`;
    $('where').textContent = `${clock(from)}${real}`;
    $('where').title = now.r.pauses.length ? 'Recorded time without the pauses (time of day)' : 'Time since the start (time of day)';
    $('thumb').style.left = `${100 * from / now.total}%`; $('thumb').style.width = `${Math.min(100, 100 * win / now.total)}%`;
    for (const [k, v] of [['min', 0], ['max', Math.round(now.total)], ['now', Math.round(from)], ['text', clock(from)]]) $('bar').setAttribute(`aria-value${k}`, v);
  }

  /** Say above the traces when they aren't as recorded. */
  function cleaned() {
    const n = rec.without?.components.length;
    $('cleaned').hidden = !n;
    $('cleanedsay').textContent = n ? `${several(n, 'component')} removed` : '';
  }
  function remove(without) { rec.without = without; cleaned(); draw(); }
  const bench = lab(host, root, () => ({ r: rec.r, without: rec.without, ticked: rec.r.signals.filter(c => rec.shown.has(c)), notes: rec.notes, reading: rec.reading, montage: montage(), look: look(), up: num('up'), from: rec.at, to: Math.min(rec.at + num('win'), rec.total) }), remove);
  $('uncleaned').onclick = () => { remove(undefined); $('analyse').focus(); };
  $('analyse').onclick = () => { if (rec) bench.open(); };
  const again = () => $('pick').click();
  $('open').onclick = $('again').onclick = again;
  $('pick').onchange = e => { const files = [...e.target.files]; e.target.value = ''; if (files.length) show(files); };
  $('try').onclick = async () => show(await openSample(), 'Made-up example');
  for (const id of ['sens', 'low', 'high', 'notch', 'up', 'montage', 'noise']) $(id).onchange = draw;
  $('win').onchange = () => go(rec.at);
  $('all').onclick = () => { rec.shown = new Set(rec.r.signals); channels(); draw(); };
  $('back').onclick = () => go(rec.at - num('win'));
  $('next').onclick = () => go(rec.at + num('win'));

  const jump = e => { const r = $('bar').getBoundingClientRect(); go((e.clientX - r.left) / r.width * rec.total - num('win') / 2); };
  $('bar').onpointerdown = e => { $('bar').setPointerCapture(e.pointerId); jump(e); };
  $('bar').onpointermove = e => { if (e.buttons) jump(e); };

  host.addEventListener('keydown', e => {
    if (!rec || $('lab').open || e.ctrlKey || e.metaKey || e.altKey || e.composedPath()[0].matches('select, input')) return;
    const win = num('win'), s = $('sens');
    const act = {
      ArrowRight: () => go(rec.at + win / 10), ArrowLeft: () => go(rec.at - win / 10),
      PageDown: () => go(rec.at + win), PageUp: () => go(rec.at - win), Home: () => go(0), End: () => go(rec.total),
      ArrowUp: () => { s.selectedIndex = Math.max(0, s.selectedIndex - 1); draw(); },
      ArrowDown: () => { s.selectedIndex = Math.min(STEPS.length - 1, s.selectedIndex + 1); draw(); },
    }[e.key];
    if (act) { e.preventDefault(); act(); }
  });

  $('traces').onpointermove = e => {
    const r = $('traces').getBoundingClientRect(), px = e.clientX - r.left - GUTTER;
    const o = last?.lines[Math.floor((e.clientY - r.top) / last.row)];
    if (!o || px < 0) { $('tip').hidden = true; return; }
    const t = px / last.wide * last.win, { line, c } = o;
    let i = Math.round((t - line.start) / line.step), v;
    if (line.pairs) { i = Math.floor(t / line.step); v = [line.values[2 * i], line.values[2 * i + 1]]; } else v = [line.values[i]];
    if (v[0] === undefined || v.some(Number.isNaN)) { $('tip').hidden = true; return; }
    // Several samples can share one column of pixels: then say from where to where they go.
    const what = v.length > 1 && amount(v[0], c.unit) !== amount(v[1], c.unit) ? `${amount(v[0], c.unit)} to ${amount(v[1], c.unit)}` : amount(v[0], c.unit);
    $('tip').textContent = `${c.label}  ${what}  at ${clock(last.from + t, 2)}`;
    $('tip').hidden = false;
    const tip = $('tip').getBoundingClientRect();
    $('tip').style.left = `${Math.min(e.clientX + 14, innerWidth - tip.width - 8)}px`; $('tip').style.top = `${Math.max(4, e.clientY - 30)}px`;
  };
  $('traces').onpointerleave = () => { $('tip').hidden = true; };

  host.addEventListener('dragover', e => { e.preventDefault(); host.classList.add('drop'); });
  host.addEventListener('dragleave', e => { if (!host.contains(e.relatedTarget)) host.classList.remove('drop'); });
  host.addEventListener('drop', e => { e.preventDefault(); host.classList.remove('drop'); dropped(e.dataTransfer).then(files => { if (files.length) show(files); }); });
  new ResizeObserver(() => { if (rec) draw(); }).observe($('body'));
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (rec && host.isConnected) draw(); });
  return { show, go, turns: () => turn, fail: e => { say(e.message); host.dispatchEvent(new CustomEvent('eeg-error', { detail: e })); } };
}

if (!customElements.get('eeg-viewer')) customElements.define('eeg-viewer', EegViewer);


// The window for analyses: a choice of three, each with a table to pick the channel that stands out, and one plot that they share.

const HEIGHT = 280, LEFT = 46, RIGHT = 12, TOP = 26, BOTTOM = 26;
/** What says where on the head a line was measured: its name, or the channel when the recording knows places. A difference of two electrodes has none. */
const placesOf = channels => channels.some(c => c.place) ? channels : channels.map(c => c.kind === 'scalp' ? c.name : '');
const SENSORS = [['mag', 'Magnetometers'], ['grad', 'Gradiometers'], ['', 'Electrodes']];
/** Each kind of MEG sensor has its own unit, so an analysis takes one kind at a time. Everything else belongs to the electrodes. */
function sortOf(c) { return c.kind === 'mag' || c.kind === 'grad' ? c.kind : ''; }
const element = (tag, text, more) => Object.assign(document.createElement(tag), text === undefined ? {} : { textContent: text }, more);
/** Labels to tell lines apart: some files use one label twice. */
const distinct = labels => labels.map((l, i) => { const n = labels.slice(0, i).filter(q => q === l).length; return n ? `${l} (${n + 1})` : l; });
/** The largest size among numbers that may have gaps, or 1 when there is none. */
const largest = lists => { let most = 0; for (const l of lists) for (const v of l) if (Math.abs(v) > most) most = Math.abs(v); return most || 1; };
const several = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Wire the window up. `now` tells the open recording, the lines on screen and the time that they show; `remove` takes components out of the traces. */
function lab(host, root, now, remove) {
  const $ = id => root.getElementById(id), box = $('lab'), { ask, stop } = aside();
  let plot = null, picked = null, at = null, turn = 0, view = 'spectrum', seen = null;
  const say = t => { $('labsay').textContent = t; };

  /** The annotation texts with how often each occurs. */
  function texts() {
    const some = new Map();
    for (const n of now().notes) some.set(n.text, (some.get(n.text) ?? 0) + 1);
    return [...some];
  }
  /** Fill a list with annotations and keep what was chosen. A list of thousands can't be used, so the end of it is only counted. */
  function offer(select, first, some) {
    const was = select.value, shown = some.slice(0, 500), short = t => t.length > 60 ? `${t.slice(0, 59)}…` : t || '(no text)';
    const options = shown.map(([t, k]) => new Option(k > 1 ? `${short(t)} (${k} times)` : short(t), `at ${t}`));
    if (some.length > shown.length) options.push(Object.assign(new Option(`and ${some.length - shown.length} other texts`, ''), { disabled: true }));
    if (!first.length && !options.length) options.push(new Option('None', ''));
    select.replaceChildren(...first, ...options);
    if ([...select.options].some(o => o.value === was && !o.disabled)) select.value = was;
  }
  /** What can be analysed: the electrodes on screen, or the other voltages when there are none. */
  function lines() {
    const { montage } = now(), heads = montage.channels.filter(c => ['scalp', 'contact', 'bipolar', 'mag', 'grad'].includes(c.kind) && (box.dataset.sorts < 2 || sortOf(c) === $('sensors').value));
    return heads.length ? heads : montage.channels.filter(c => c.kind !== 'other');
  }

  /**
   * Compute something and show it. `work` gets a way to ask the worker; its answer is dropped when something else
   * was asked meanwhile or the window was closed.
   */
  async function run(work, show, failed = () => {}) {
    const mine = ++turn;
    stop(); say('Computing …'); box.setAttribute('aria-busy', 'true');
    const { r } = now();
    try {
      const got = await work((kind, options) => ask({ kind, source: r.source, options }, step => { if (mine === turn) say(`${step} …`); }));
      if (mine === turn) show(got);
    } catch (e) {
      if (mine === turn) { failed(); say(e.message); }
    } finally { if (mine === turn) box.removeAttribute('aria-busy'); }
  }
  const halt = () => { turn++; stop(); box.removeAttribute('aria-busy'); };
  const clear = () => { plot = null; at = null; $('table').replaceChildren(); $('legend').replaceChildren(); $('maps').replaceChildren(); paint(); };

  /** A row per line whose first cell is a button that picks it. `head` is rows of [text, columns]; `rows` are [label, cells]; a cell is [text, shade 0 to 1, title]. */
  function table(caption, head, rows) {
    const top = element('thead'), body = element('tbody');
    for (const cells of head) { const tr = element('tr'); tr.append(...cells.map(([t, n = 1]) => element('th', t, n > 1 ? { colSpan: n, scope: 'colgroup' } : { scope: 'col' }))); top.append(tr); }
    for (const [label, cells] of rows) {
      const tr = element('tr'), th = element('th', undefined, { scope: 'row' });
      th.append(element('button', label, { onclick: () => pick(label) })); tr.dataset.line = label;
      tr.append(th, ...cells.map(([t, much = 0, title = '']) => { const td = element('td', t, { title }); td.style.setProperty('--much', `${(45 * much).toFixed(1)}%`); return td; }));
      body.append(tr);
    }
    $('table').replaceChildren(element('caption', caption), top, body);
    if (!rows.some(([l]) => l === picked)) picked = rows[0]?.[0];
    pick(picked);
  }
  function pick(label) {
    picked = label;
    for (const tr of $('table').querySelectorAll('tbody tr')) { const on = tr.dataset.line === label; tr.classList.toggle('on', on); tr.querySelector('button').setAttribute('aria-pressed', on); }
    views[view].picked?.(label);
    paint();
  }

  const spectrum = {
    show() { offer($('over'), [new Option('This page', 'page'), new Option('Whole recording', 'all')], texts()); },
    run() {
      const { montage, notes, from, to, without } = now(), over = $('over').value, channels = lines();
      if (!channels.length) { halt(); clear(); return say('No voltages are on screen.'); }
      // How long an annotation holds is only known once the next one is.
      if (over.startsWith('at ') && now().reading) { halt(); clear(); return say('The annotations are still being read …'); }
      run(ask => ask('spectrum', { ...montage, without, channels, ...(over === 'page' ? { from, to } : over === 'all' ? {} : { during: over.slice(3), notes }) }), got => {
        const labels = distinct(got.map(s => s.label)), inside = channels.some(c => (c.plus ?? c).kind === 'contact'),
          // Inside the skull there is something to see above the usual bands.
          unit = got[0].unit, top = inside ? Math.min(150, got[0].rate / 2) : BANDS.gamma[1], names = Object.keys(BANDS), dB = v => 10 * Math.log10(Math.max(v, 1e-6)), gone = got.filter(s => s.power.some(Number.isNaN)).length;
        plot = {
          x0: 0, x1: top, unit: 'Hz', what: `dB (1 ${unit} = 0)`, name: 'Frequency', marks: Object.entries(BANDS), up: 1, others: true,
          lines: got.map((s, i) => { const n = s.hz.findIndex(h => h > top), end = n < 0 ? s.hz.length : n; return { label: labels[i], tone: '--mark', x: s.hz.subarray(1, end), y: Array.from(s.power.subarray(1, end), dB) }; }),
        };
        table('Share of each band in the power from 1 to 45 Hz', [['Share of 1 to 45 Hz', ...names].map(t => [t])], got.map((s, i) => {
          const all = names.reduce((t, b) => t + (s.bands[b] || 0), 0);
          return [labels[i], names.map(b => { if (!(all > 0) || Number.isNaN(s.bands[b])) return ['–']; const v = s.bands[b] / all; return [`${(100 * v).toFixed(0)} %`, v, `${s.bands[b].toPrecision(3)} ${unit.replace('/Hz', '')}`]; })];
        }));
        say(`Segments averaged: ${got[0].segments} of ${+(1 / got[0].hz[1]).toFixed(2)} s each, without the filters of the viewer${without ? `, ${several(without.components.length, 'component')} removed` : ''}.${gone ? ` ${several(gone, 'channel')} without a spectrum, because values are missing.` : ''} Delta is mostly eye movement and drift when somebody is awake.`);
      }, clear);
    },
    heard() { if (now().reading) return; spectrum.show(); if ($('over').value.startsWith('at ')) spectrum.run(); },
  };

  /** Offer the kinds of sensors that are on screen. */
  function kinds() {
    const there = SENSORS.filter(([k]) => now().montage.channels.some(c => ['scalp', 'contact', 'bipolar', 'mag', 'grad'].includes(c.kind) && sortOf(c) === k)), s = $('sensors'), was = s.value;
    s.replaceChildren(...there.map(([k, t]) => new Option(t, k)));
    if (there.some(([k]) => k === was)) s.value = was;
    box.dataset.sorts = there.length; $('sensorbox').hidden = there.length < 2;
  }

  const shared = { $, root, now, say, run, halt, clear, table, texts, offer, lines, sortOf, remove, plot: p => { plot = p; }, at: () => at, move, paint };
  const views = { spectrum, average: averageView(shared), ica: icaView(shared) };

  function choose(name) {
    halt(); view = name; at = null;
    for (const part of root.querySelectorAll('[data-view]')) part.hidden = !part.dataset.view.split(' ').includes(name);
    root.querySelector(`input[name=view][value=${name}]`).checked = true;
    clear(); say(''); views[name].show(); views[name].run();
  }
  function open() {
    const { r } = now();
    if (r !== seen) { seen = r; picked = null; for (const v of Object.values(views)) v.forget?.(); }
    kinds(); box.showModal(); choose(view);
  }
  /** More annotations were read while the window is open. */
  function heard() { if (box.open) views[view].heard?.(); }

  /** Every line in grey and the picked one in colour, with `at` marked: a place on the horizontal axis. */
  function paint() {
    const h = HEIGHT, stage = $('plot').parentElement, has = plot?.lines.length > 0;
    $('point').textContent = ''; $('graph').hidden = !has;
    if (!has) return;
    const W = stage.clientWidth, g = canvas($('plot'), W, h);
    const css = getComputedStyle(host), color = n => css.getPropertyValue(n).trim(), { x0, x1, up } = plot, own = plot.lines.filter(l => l.label === picked), drawn = plot.others ? plot.lines : own;
    let lo = plot.zero ? 0 : Infinity, hi = plot.zero ? 0 : -Infinity;
    for (const l of drawn) for (const v of l.y) { if (v < lo) lo = v; if (v > hi) hi = v; }
    for (const l of own) if (l.error) l.y.forEach((v, i) => { if (v - l.error[i] < lo) lo = v - l.error[i]; if (v + l.error[i] > hi) hi = v + l.error[i]; });
    if (lo === Infinity) lo = hi = 0;
    if (!(hi > lo)) { lo -= 1; hi += 1; }
    const x = v => LEFT + (v - x0) / (x1 - x0) * (W - LEFT - RIGHT), y = v => TOP + (up > 0 ? hi - v : v - lo) / (hi - lo) * (h - TOP - BOTTOM), step = nice((hi - lo) / 3), wide = nice((x1 - x0) / 4);
    g.lineWidth = 1; g.fillStyle = color('--soft'); g.strokeStyle = color('--grid');
    g.textAlign = 'right';
    for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) { g.beginPath(); g.moveTo(LEFT, y(v)); g.lineTo(W - RIGHT, y(v)); g.stroke(); g.fillText(`${+v.toFixed(6)}`, LEFT - 6, y(v)); }
    g.textAlign = 'center';
    for (let v = Math.ceil(x0 / wide) * wide; v <= x1 + 1e-9; v += wide) if (x(v) < W - RIGHT - 22) g.fillText(`${+v.toFixed(6)}`, x(v), h - 12);
    g.textAlign = 'right'; g.fillText(plot.unit, W - RIGHT, h - 12); g.textAlign = 'left'; g.fillText(plot.what, 4, 9);
    g.textAlign = 'center';
    for (const [name, [a, b]] of plot.marks ?? []) { g.beginPath(); g.moveTo(x(a), TOP); g.lineTo(x(a), h - BOTTOM); g.stroke(); if (x(b) - x(a) > 34) g.fillText(name, (x(a) + x(b)) / 2, TOP - 6); }
    if (plot.zero && x0 <= 0 && x1 >= 0) { g.strokeStyle = color('--soft'); for (const [a, b, c, d] of [[x(0), TOP, x(0), h - BOTTOM], [LEFT, y(0), W - RIGHT, y(0)]]) { g.beginPath(); g.moveTo(a, b); g.lineTo(c, d); g.stroke(); } }
    const draw = l => { g.beginPath(); l.x.forEach((v, i) => i ? g.lineTo(x(v), y(l.y[i])) : g.moveTo(x(v), y(l.y[i]))); g.stroke(); };
    g.lineJoin = 'round'; g.strokeStyle = color('--soft'); g.globalAlpha = .35;
    if (plot.others) for (const l of plot.lines) if (l.label !== picked) draw(l);
    g.globalAlpha = .2;
    for (const l of own) if (l.error) {
      g.fillStyle = color(l.tone); g.beginPath();
      l.x.forEach((v, i) => g.lineTo(x(v), y(l.y[i] + l.error[i])));
      for (let i = l.x.length - 1; i >= 0; i--) g.lineTo(x(l.x[i]), y(l.y[i] - l.error[i]));
      g.fill();
    }
    g.globalAlpha = 1; g.lineWidth = 2;
    for (const l of own) { g.strokeStyle = color(l.tone); draw(l); }
    g.fillStyle = color('--ink');
    for (const [a, b] of plot.stretches?.(picked) ?? []) g.fillRect(x(a), h - BOTTOM - 5, Math.max(3, x(b) - x(a)), 5);
    $('plot').setAttribute('aria-label', `${plot.name}. The table below has the numbers of every channel`);
    for (const [k, v] of [['min', x0], ['max', x1], ['now', at ?? x0]]) $('plot').setAttribute(`aria-value${k}`, +v.toFixed(3));
    if (own.length) $('point').textContent = picked;
    if (own.length && at !== null) {
      const k = nearest(own[0].x, at), here = own[0].x[k];
      g.lineWidth = 1; g.strokeStyle = color('--soft'); g.globalAlpha = .5; g.beginPath(); g.moveTo(x(here), TOP); g.lineTo(x(here), h - BOTTOM); g.stroke(); g.globalAlpha = 1;
      for (const l of own) { g.fillStyle = color(l.tone); g.beginPath(); g.arc(x(here), y(l.y[k]), 4, 0, 7); g.fill(); }
      const value = l => Number.isNaN(l.y[k]) ? 'no value' : `${l.y[k].toFixed(1)} ${plot.what.split(/[ ,]/)[0]}`;
      $('point').textContent = `${picked}  ${+here.toFixed(3)} ${plot.unit}  ${own.length > 1 ? own.map(l => `${l.of}: ${value(l)}`).join('  ') : value(own[0])}`;
    }
    $('plot').setAttribute('aria-valuetext', $('point').textContent);
  }
  const nearest = (list, v) => { let k = 0; list.forEach((q, i) => { if (Math.abs(q - v) < Math.abs(list[k] - v)) k = i; }); return k; };
  function move(to) { at = to; paint(); if (plot) views[view].moved?.(at); }

  $('plot').onpointermove = $('plot').onpointerdown = e => { if (!plot) return; const r = $('plot').getBoundingClientRect(); move(Math.min(plot.x1, Math.max(plot.x0, plot.x0 + (e.clientX - r.left - LEFT) / (r.width - LEFT - RIGHT) * (plot.x1 - plot.x0)))); };
  $('plot').onkeydown = e => {
    const x = plot?.lines[0]?.x;
    if (!x || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = at === null ? 0 : nearest(x, at), to = { ArrowRight: k + 1, ArrowUp: k + 1, ArrowLeft: k - 1, ArrowDown: k - 1, PageUp: k + 10, PageDown: k - 10, Home: 0, End: x.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault(); move(x[Math.max(0, Math.min(x.length - 1, to))]);
  };
  for (const i of root.querySelectorAll('input[name=view]')) i.onchange = () => choose(i.value);
  $('over').onchange = () => spectrum.run();
  $('sensors').onchange = () => { picked = null; choose(view); };
  $('shut').onclick = () => box.close();
  box.onclose = halt;
  new ResizeObserver(() => { if (box.open) paint(); }).observe($('plot').parentElement);
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (box.open) paint(); });
  return { open, heard };
}


// The mean around annotations, for one text or for two to compare.

const TONES = ['--mark', '--other'];
const LIMIT = 0.05;
const WHY = { outside: 'too close to the start or end', 'too-large': 'over the limit', pause: 'across a pause' };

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
    run(ask => ask('ica', { channels, projections: now().montage.projections }), ica => {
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
  $('uncut').onclick = () => { remove(undefined); say(about()); buttons(); $('find').focus(); };
  return { show() {}, run() { rest(); if (found) rows(); say(about()); buttons(); }, forget() { found = null; ticks = new Set(); } };
}


// The library a second time in a worker, so that the page keeps answering while an analysis runs, and so that it can be stopped.

/** What the window asks for. It uses nothing from around it, because the worker gets it as text. */
function answers(EEG) {
  return async ({ kind, source, options }, tell) => {
    const r = await EEG.open(source);
    if (kind === 'spectrum') return r.spectrum(options);
    if (kind === 'average') { const got = []; for (const events of options.events) got.push(await r.average({ ...options, events })); return got; }
    if (kind === 'ica') { tell('Reading and separating the signal'); return r.ica(options); }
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
      const answer = (${answers})(EEG);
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
  const here = ({ question, tell, done, fail }) => { setTimeout(() => answers({ open, clusterTest, neighbours })(question, tell).then(done, fail), 50); };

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

export { EegViewer };
