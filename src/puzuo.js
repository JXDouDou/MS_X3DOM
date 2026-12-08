// =============================================================
// 彩畫鋪作頁面的「接線」
//   介面 → buildPuzuo（整組柱頭鋪作的幾何）→ 彩畫（栱枓方額沿輪廓疊暈、柱子分區）→ createScene
//
// 「彩畫種類」一次決定整組的配色：
//   outline：栱、枓、昂、耍頭、方、闌額（都是 extrude，有輪廓）用哪一種疊暈
//   column ：柱子用哪一種分區貼圖（caihua.js 的 STYLES）
//   rafter ：椽、飛子的顏色（目前只上單色）
// =============================================================
import caiData from './data/cai-deng.json';
import { buildPuzuo } from './lib/puzuo.js';
import { OUTLINE_STYLES, STYLES, paintOutline, paintColumn, paintZhi, solidTexture, hexToRgb } from './lib/caihua.js';
import { withSideUV } from './lib/geometry.js';
import { createScene, gridMarkup, releaseTexture } from './lib/x3d-scene.js';

const $ = (id) => document.getElementById(id);

/** 整組配色 */
const SCHEMES = {
  // 椽：棱間裝「椽素綠」；丹粉刷飾「椽檁……皆通刷土朱」
  qingLu:     { outline: 'qingLu',     column: 'lengjian', rafter: '#4f9a3a' },
  luQing:     { outline: 'luQing',     column: 'lengjian', rafter: '#4f9a3a' },
  sanYun:     { outline: 'sanYun',     column: 'lengjian', rafter: '#4f9a3a' },
  sanYunHong: { outline: 'sanYunHong', column: 'lengjian', rafter: '#4f9a3a' },
  danfen:     { outline: 'danfen',     column: 'danfen',   rafter: '#b4482a' },
  // 碾玉裝「椽……身內碾玉或素綠」；五彩遍裝的椽身原文寫作華文或錦，這裡先上單色
  nianyu:     { outline: 'nianyu',     column: 'nianyu',   rafter: '#4f9a3a' },
  wucai:      { outline: 'wucai',      column: 'wucai',    rafter: '#4f78cc' },
  none:       { outline: 'none',       column: 'plain',    rafter: '#b08a5a' },
};

const state = {
  caiId: 3,
  scheme: 'qingLu',
  columnShape: 'suo',
  columnHeight: 300,
  columnDiameter: 42,
  taper: 0.07,
};
window.state = state;

let parts = [];
let selectedId = null;
const painted = new Map();  // 構件 id → { url, sideUV }（栱枓方額的尺寸固定，換配色時才重畫）
let colTex = null;          // 柱身貼圖網址
let zhiTex = null;          // 櫍的蓮華貼圖（有 lotus 的彩畫才有）
let colToken = 0;

const cai = () => caiData.levels.find((c) => c.id === state.caiId);
const cmPerFen = () => (cai().guangCun / 15) * caiData.cmPerCun;
const fenText = (fen) => `${+fen.toFixed(1)} 分°（約 ${(fen * cmPerFen()).toFixed(1)} cm）`;
const part = (id) => parts.find((p) => p.id === id);
const scheme = () => SCHEMES[state.scheme];

$('grid').innerHTML = gridMarkup(5);
const scene = createScene({
  root: $('model'),
  onPick: (id) => select(id),
  onHover: (id) => showTooltip(id),
});

/** 重新產生幾何，並套上目前已經畫好的彩畫 */
function regenerate() {
  parts = buildPuzuo({ ...state, cunPerFen: cai().guangCun / 15 });
  const sch = scheme();
  const colStyle = STYLES[sch.column];
  for (const p of parts) {
    if (p.shapes) {                           // 枓：前後、左右兩組面各一張貼圖
      p.shapes = p.shapes.map((sh, k) => {
        const r = painted.get(`${p.id}#${k}`);
        return r ? { ...sh, texture: r.url, mesh: withSideUV(sh.mesh, r.sideUV) } : sh;
      });
      continue;
    }
    const r = painted.get(p.id);
    if (r) {                                  // 有輪廓的構件：疊暈貼圖
      p.texture = r.url;
      p.mesh = withSideUV(p.mesh, r.sideUV);
    } else if (p.type === '椽' || p.type === '飛子') {
      p.color = hexToRgb(sch.rafter);
    }
  }
  // 柱子
  part('zhu').color = hexToRgb(colStyle.column);
  part('zhu').texture = colTex;
  part('zhi').color = hexToRgb(colStyle.zhi);
  if (zhiTex) part('zhi').texture = zhiTex;                       // 疊暈蓮華
  else if (colStyle.paint) part('zhi').texture = solidTexture(colStyle.zhi);

  scene.setParts(parts);
  scene.setScale(cmPerFen() / 100);
  updateLabels();
  renderInfo();
}

/** 換配色：所有有輪廓的構件重畫疊暈（同一種輪廓只畫一次，例如 6 個散枓共用一張） */
async function repaintOutlines() {
  const id = state.scheme;
  const styleId = scheme().outline;
  // 飛子只有 8 分° 寬，畫疊暈會整根變成深色，先只上單色（和椽一樣）
  const targets = parts.filter((p) => p.type !== '飛子');
  const cunPerFen = cai().guangCun / 15;
  const optsOf = (p) => ({
    kind: p.type === '額' || p.type === '方' ? 'liang' : 'dougong', // 樑額之類的緣道比枓栱寬
    isE: p.type === '額',                                           // 額：丹粉刷飾畫七朱八白
    cunPerFen,                                                      // 「不得過一寸」等絕對尺寸
    // 五彩遍裝的間裝：栱昂耍頭與額用紅地（青棱），枓與方用青地（紅棱），讓相鄰構件顏色交錯
    variant: p.type === '枓' || p.type === '方' ? 1 : 0,
  });
  // 要畫的「面」：一般構件一個；枓有兩組（前後、左右），用 id#0、id#1 分開記
  const jobs = targets.flatMap((p) => (p.shapes
    ? p.shapes.map((sh, k) => [`${p.id}#${k}`, sh.mesh, optsOf(p)])
    : [[p.id, p.mesh, optsOf(p)]]));
  const results = await Promise.all(jobs.map(async ([key, mesh, o]) => [key, await paintOutline(mesh, styleId, o)]));
  if (id !== state.scheme) return;
  painted.clear();
  for (const [pid, r] of results) if (r) painted.set(pid, r);
  regenerate();
}

/** 柱子的貼圖：柱高變了才重畫（和彩畫柱頁一樣） */
async function repaintColumn() {
  const token = ++colToken;
  const [result, lotus] = await Promise.all([
    paintColumn(part('zhu'), scheme().column),
    paintZhi(part('zhi'), scheme().column),   // 櫍的蓮華（同樣尺寸只畫一次，快取在 caihua.js）
  ]);
  if (token !== colToken) { if (result) URL.revokeObjectURL(result.url); return; }
  const old = colTex;
  colTex = result?.url ?? null;
  zhiTex = lotus;
  regenerate();
  if (old) setTimeout(() => releaseTexture($('x3d'), old), 500);
}

function updateLabels() {
  const sch = scheme();
  $('schemeInfo').textContent = `栱枓：${OUTLINE_STYLES[sch.outline].source}　柱：${STYLES[sch.column].source}`;
  $('caiInfo').textContent = `材廣 ${cai().guangCun} 寸，1 分° ≈ ${cmPerFen().toFixed(2)} cm。`;
  $('hVal').textContent = fenText(state.columnHeight);
}

// ---- 屬性面板、提示 ----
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
  const [x, y, z] = p.size;
  $('info').innerHTML = `
    <h3>${p.name}</h3>
    <table>
      <tr><th>類型</th><td>${p.type}</td></tr>
      <tr><th>長（X）</th><td>${fenText(x)}</td></tr>
      <tr><th>高（Y）</th><td>${fenText(y)}</td></tr>
      <tr><th>寬（Z）</th><td>${fenText(z)}</td></tr>
    </table>
    <p class="note">${p.note}</p>`;
}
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

// ---- 視角 ----
/**
 * 讓相機站在 eye、看向 target（單位公尺）。
 * x3dom 的 viewpoint 用「旋轉軸 + 角度」表示方向：先左右轉（yaw，繞 Y），再抬頭低頭（pitch，繞 X），
 * 兩個旋轉合成一個四元數，再換成軸 + 角度。
 */
function lookAt(eye, target) {
  const [dx, dy, dz] = target.map((v, i) => v - eye[i]);
  const yaw = Math.atan2(-dx, -dz);
  const pitch = Math.atan2(dy, Math.hypot(dx, dz));
  const cy = Math.cos(yaw / 2), sy = Math.sin(yaw / 2), cp = Math.cos(pitch / 2), sp = Math.sin(pitch / 2);
  const w = cy * cp, v = [cy * sp, sy * cp, -sy * sp];
  const len = Math.hypot(...v) || 1;
  const vp = $('vp');
  vp.setAttribute('position', eye.join(' '));
  vp.setAttribute('orientation', `${v.map((a) => a / len).join(' ')} ${2 * Math.acos(Math.min(1, w))}`);
  vp.setAttribute('centerOfRotation', target.join(' '));
  vp.setAttribute('set_bind', 'false');
  vp.setAttribute('set_bind', 'true');
}
/** 仿吳梅示意圖：站在屋簷外側偏一邊、低處，仰看柱頭鋪作 */
function exampleView() {
  const m = cmPerFen() / 100;
  const top = (part('ludou').position[1]) * m; // 櫨枓底（柱頭）的高度
  lookAt([-3.4, top - 2.3, 4.6], [0, top + 0.3, 0.3]);
}
const fit = () => $('x3d').runtime?.fitObject($('model'), true);

// ---- 介面事件 ----
for (const [id, s] of Object.entries(SCHEMES)) $('scheme').add(new Option(OUTLINE_STYLES[s.outline].name, id));
$('scheme').value = state.scheme;
$('scheme').addEventListener('change', (e) => {
  state.scheme = e.target.value;
  repaintOutlines();
  repaintColumn();
});

for (const c of caiData.levels) $('caiDeng').add(new Option(`${c.name}（${c.guangCun} 寸）`, c.id));
$('caiDeng').value = state.caiId;
$('caiDeng').addEventListener('change', (e) => {
  state.caiId = Number(e.target.value);
  regenerate();
  // 丹粉刷飾的白緣道「不得過一寸，雖狹不得過五分」、額的八白「依額廣幾尺」都是絕對尺寸，
  // 換材等後換算成分°會變，所以要重畫（其他彩畫畫出來一樣，會直接用快取）
  repaintOutlines();
});

$('columnHeight').addEventListener('input', (e) => { state.columnHeight = Number(e.target.value); regenerate(); });
$('columnHeight').addEventListener('change', () => repaintColumn());

$('btnExplode').addEventListener('click', () => {
  const toExplode = !scene.exploded;
  scene.animateExplode(toExplode ? 1 : 0, 1200);
  $('btnExplode').textContent = toExplode ? '組合' : '拆開';
});
$('btnView').addEventListener('click', exampleView);
$('btnFit').addEventListener('click', fit);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') select(null);
  if (e.key === 'e') $('btnExplode').click();
});

// ---- 第一次畫面 ----
regenerate();
repaintOutlines();
repaintColumn();
x3dom.runtime.ready = () => exampleView();
