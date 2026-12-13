// =============================================================
// 彩畫柱頁面的「接線」
//   介面 → buildColumnParts（幾何規則）→ paintColumn（貼圖規則）→ createScene（畫到 x3dom）
//
// 和構件實驗室（lab.js）最大的不同：多了「貼圖」這一層，而且貼圖產生要花時間（非同步）。
//   拖動滑桿時（input）：只重新產生幾何，貼圖沿用舊的 → 你會看到白緣道暫時被拉長
//   放開滑桿時（change）：照新尺寸重畫貼圖 → 白緣道回到固定寬度
// 這個對比剛好示範「縮放」和「重新產生」的差別。
// =============================================================
import caiData from './data/cai-deng.json';
import { buildColumnParts } from './lib/column.js';
import { STYLES, paintColumn, paintZhi, hexToRgb, solidTexture } from './lib/caihua.js';
import { createScene, gridMarkup, releaseTexture } from './lib/x3d-scene.js';

const $ = (id) => document.getElementById(id);

// ---- 目前的參數 ----
const state = {
  caiId: 3,
  style: 'danfen',
  columnShape: 'suo',
  columnHeight: 300,
  columnDiameter: 42,
  taper: 0.07,
};
window.state = state;

let parts = [];
let selectedId = null;

// ---- 貼圖狀態 ----
let texUrl = null;      // 柱身目前用的貼圖網址（null = 沒貼圖）
let texResult = null;   // paintColumn 的結果（寬高、解析度），顯示用
let texStale = false;   // true = 尺寸變了但貼圖還沒重畫（正在被拉伸）
let paintToken = 0;     // 每次要求重畫就 +1；舊的要求畫完時發現號碼過期就丟掉
let zhiTex = null;      // 櫍的蓮華貼圖（五彩、碾玉才有）

// ---- 單位換算（和 lab.js 一樣）----
const cai = () => caiData.levels.find((c) => c.id === state.caiId);
const cmPerFen = () => (cai().guangCun / 15) * caiData.cmPerCun;
const fenText = (fen) => `${+fen.toFixed(1)} 分°（約 ${(fen * cmPerFen()).toFixed(1)} cm）`;

// ---- 建立場景 ----
$('grid').innerHTML = gridMarkup(5);
const scene = createScene({
  root: $('model'),
  onPick: (id) => select(id),
  onHover: (id) => showTooltip(id),
});

/**
 * 重新產生構件。
 * @param {boolean} repaint true = 也要照新尺寸重畫貼圖
 */
function regenerate(repaint) {
  parts = buildColumnParts({ ...state, cunPerFen: cai().guangCun / 15 });

  // 彩畫決定櫍和柱的底色（沒有貼圖時看到的就是這個顏色）
  const style = STYLES[state.style];
  part('zhi').color = hexToRgb(style.zhi);
  part('zhu').color = hexToRgb(style.column);
  // 有彩畫時，櫍也用（單色）貼圖上色，顏色深淺才會和柱身的貼圖一致
  if (zhiTex) part('zhi').texture = zhiTex;                    // 疊暈蓮華（五彩、碾玉）
  else if (style.paint) part('zhi').texture = solidTexture(style.zhi);
  part('zhu').texture = texUrl; // 先沿用舊貼圖；UV 是 0～1，所以舊圖會被拉伸貼滿新形狀
  if (!repaint && texUrl) texStale = true;

  scene.setParts(parts);
  scene.setScale(cmPerFen() / 100);
  updateLabels();
  renderZones();
  renderInfo();
  if (repaint) repaintTexture();
}

const part = (id) => parts.find((p) => p.id === id);

/** 依目前的柱子尺寸重畫貼圖（非同步：canvas 轉檔要一點時間） */
async function repaintTexture() {
  const token = ++paintToken;
  const [result, lotus] = await Promise.all([
    paintColumn(part('zhu'), state.style),
    paintZhi(part('zhi'), state.style), // 櫍：有蓮華的彩畫才畫（同尺寸只畫一次）
  ]);

  // 畫的時候使用者又改了東西 → 這張已經過期，丟掉
  if (token !== paintToken) {
    if (result) URL.revokeObjectURL(result.url);
    return;
  }

  const old = texUrl;
  texUrl = result?.url ?? null;
  zhiTex = lotus;
  texResult = result;
  texStale = false;
  part('zhu').texture = texUrl;
  scene.setParts(parts);
  updateLabels();

  // 舊貼圖已經沒人用了，過一下（等 x3dom 換完畫面）再從顯示卡釋放
  if (old) setTimeout(() => releaseTexture($('x3d'), old), 500);
}

function updateLabels() {
  const style = STYLES[state.style];
  $('styleInfo').textContent = style.source;
  $('texInfo').textContent = !style.paint
    ? '貼圖：無（只用單色）'
    : texStale
      ? '貼圖：尺寸變了，舊貼圖暫時被拉伸；放開滑桿後會照新尺寸重畫。'
      : texResult
        ? `貼圖：${texResult.w} × ${texResult.h} px（1 分° = ${texResult.px.toFixed(1)} px），依目前尺寸重畫。`
        : '貼圖：產生中…';
  $('caiInfo').textContent =
    `材廣 ${cai().guangCun} 寸，1 分° ≈ ${cmPerFen().toFixed(2)} cm。`;
  $('hVal').textContent = fenText(state.columnHeight);
  $('dVal').textContent = fenText(state.columnDiameter);
  $('tVal').textContent = `${Math.round(state.taper * 100)}%`;
  $('taperField').hidden = state.columnShape !== 'straight';
}

/** 分區表：讓使用者看到「哪些尺寸跟柱高有關、哪些固定」 */
function renderZones() {
  const z = part('zhu').zones;
  const zhi = part('zhi').size[1];
  const rows = [
    ['櫍', `厚 ${fenText(zhi)}`],
    ['柱脚', `高 ${fenText(z.footTop)}（長隨額之廣）`],
    ['柱身', `高 ${fenText(z.headBottom - z.footTop)}（只有這段跟著柱高變）`],
    ['柱頭', `高 ${fenText(z.H - z.headBottom)}（長隨額之廣）`],
    ['粉線', `寬 ${fenText(z.line)}（⚠ 原文未載）`],
  ];

  $('zones').innerHTML = `<table>${rows.map(([k, v]) => `<tr><th>${k}</th><td>${v}</td></tr>`).join('')}</table>`;
}

// ---- 屬性面板 ----
function select(id) {
  selectedId = id;
  scene.select(id);
  renderInfo();
}

function renderInfo() {
  const p = part(selectedId);
  if (!p) {
    $('info').innerHTML = '<p class="sub">點選場景中的構件，這裡會顯示它的資訊。</p>';
    return;
  }
  const [x, y] = p.size;
  $('info').innerHTML = `
    <h3>${p.name}</h3>
    <table>
      <tr><th>類型</th><td>${p.type}</td></tr>
      <tr><th>材料</th><td>${p.material}</td></tr>
      <tr><th>寬</th><td>${fenText(x)}</td></tr>
      <tr><th>高</th><td>${fenText(y)}</td></tr>
    </table>
    <p class="note">${p.note}</p>`;
}

// ---- 滑鼠提示（同 lab.js）----
$('viewport').addEventListener('mousemove', (e) => {
  const r = $('viewport').getBoundingClientRect();
  $('tooltip').style.transform = `translate(${e.clientX - r.left + 14}px, ${e.clientY - r.top + 14}px)`;
}, true);
$('viewport').addEventListener('mouseleave', () => ($('tooltip').hidden = true));
function showTooltip(id) {
  const p = part(id);
  $('tooltip').hidden = !p;
  if (p) $('tooltip').textContent = p.name;
}

// ---- 介面事件 ----
for (const [id, s] of Object.entries(STYLES)) $('style').add(new Option(s.name, id));
$('style').value = state.style;
$('style').addEventListener('change', (e) => {
  state.style = e.target.value;
  regenerate(true);
});

for (const c of caiData.levels) $('caiDeng').add(new Option(`${c.name}（${c.guangCun} 寸）`, c.id));
$('caiDeng').value = state.caiId;
$('caiDeng').addEventListener('change', (e) => {
  state.caiId = Number(e.target.value);
  // 換材等只是整體放大縮小，柱子的「分°」尺寸沒變 → 貼圖不用重畫
  regenerate(false);
  texStale = false;
  updateLabels();
});

$('columnShape').addEventListener('change', (e) => {
  state.columnShape = e.target.value;
  regenerate(true);
});

/** 滑桿：拖動中（input）只換幾何；放開（change）才重畫貼圖 */
function bindSlider(id, key, toValue = Number) {
  $(id).addEventListener('input', (e) => { state[key] = toValue(e.target.value); regenerate(false); });
  $(id).addEventListener('change', () => regenerate(true));
}
bindSlider('columnHeight', 'columnHeight');
bindSlider('columnDiameter', 'columnDiameter');
bindSlider('taper', 'taper', (v) => Number(v) / 100);

$('btnExplode').addEventListener('click', () => {
  const toExplode = !scene.exploded;
  scene.animateExplode(toExplode ? 1 : 0);
  $('btnExplode').textContent = toExplode ? '組合' : '拆開';
});

const fit = () => $('x3d').runtime?.fitObject($('model'), true);
$('btnFit').addEventListener('click', fit);

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') select(null);
  if (e.key === 'e') $('btnExplode').click();
});

// ---- 第一次畫面 ----
regenerate(true);
x3dom.runtime.ready = () => fit();
