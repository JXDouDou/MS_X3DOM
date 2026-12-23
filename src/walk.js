// =============================================================
// 建築漫遊頁：示範殿堂（或外部模型）+ 第一人稱 / 環繞 兩種觀看方式
//   參數 → buildHall（規則）→ createScene（畫到 x3dom）
//   鍵盤滑鼠 → createWalker → 改 <viewpoint>
// =============================================================
import caiData from './data/cai-deng.json';
import { buildHall } from './lib/hall.js';
import { createScene, gridMarkup } from './lib/x3d-scene.js';
import { createWalker } from './lib/walker.js';
import { OUTLINE_STYLES, STYLES, paintOutline, paintColumn, paintRod, paintZhi, solidTexture } from './lib/caihua.js';
import { columnZones } from './lib/column.js';

const $ = (id) => document.getElementById(id);

const state = {
  caiId: 3,
  columnShape: 'suo',
  columnHeight: 300,
  columnDiameter: 42,
  taper: 0.07,
  baysX: 3,      // 面闊三間
  baysZ: 2,      // 進深兩間
  bay: 300,      // 間廣（分°）
  source: 'hall',
};
window.state = state;

let parts = [];
let selectedId = null;
let hall = null;

// ---- 單位 ----
const cai = () => caiData.levels.find((c) => c.id === state.caiId);
const mPerFen = () => ((cai().guangCun / 15) * caiData.cmPerCun) / 100; // 1 分° = 幾公尺
const fenText = (fen) => `${+fen.toFixed(1)} 分°（約 ${(fen * mPerFen()).toFixed(2)} m）`;

// ---- 場景 ----
$('grid').innerHTML = gridMarkup(30);
const scene = createScene({
  root: $('model'),
  onPick: (id) => { if (!walker.dragged) select(id); }, // 拖曳轉頭時不算點選
  onHover: (id) => showTooltip(id),
});
const walker = createWalker({ viewpoint: $('cam'), surface: $('viewport') });

function regenerate() {
  // cunPerFen：1 分° 是幾寸。柱礎的條文用絕對尺寸（尺），規則層需要知道材等
  hall = buildHall({ ...state, cunPerFen: cai().guangCun / 15 });
  parts = hall.parts;
  scene.setParts(parts);
  scene.setScale(mPerFen());
  // 地面格線放在台基底部
  $('gridRoot').setAttribute('translation', `0 ${(-40 * mPerFen()).toFixed(3)} 0`);
  updateLabels();
  renderViewButtons();
  renderInfo();
}

function updateLabels() {
  $('bxVal').textContent = `${state.baysX} 間`;
  $('bzVal').textContent = `${state.baysZ} 間`;
  $('bayVal').textContent = fenText(state.bay);
  $('hVal').textContent = fenText(state.columnHeight);
  $('spVal').textContent = `${walker.state.speed} m/s`;
}

// ---- 預設視點（依建築大小計算，單位公尺）----
/** 站在 pos、看向 target：算出 walker 要的 yaw（左右）和 pitch（上下）*/
function look(pos, target) {
  const [dx, dy, dz] = target.map((v, i) => v - pos[i]);
  return { pos, yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) };
}
function viewpoints() {
  if (isExt(state.source) && extMeta[state.source]) return extViewpoints(extMeta[state.source]);
  const s = mPerFen();
  const W = state.baysX * state.bay * s, D = state.baysZ * state.bay * s;
  const H = state.columnHeight * s;
  const colTop = hall.colTop * s; // 柱頭高度（由 hall.js 依規則算好）
  return {
    正面: look([0, 1.6, D / 2 + Math.max(6, W * 0.9)], [0, H * 0.6, 0]),
    殿內: look([0, 1.6, D / 2 - 0.8], [0, colTop, -D / 2]),
    簷下仰望: look([W / 2 + 2.5, 1.6, D / 2 + 3], [W / 2, colTop, D / 2]), // 角柱的枓栱
    俯瞰: look([W * 0.9, H * 3 + 6, D / 2 + W * 1.2], [0, 0, 0]),
  };
}
function renderViewButtons() {
  const box = $('viewButtons');
  if (box.childElementCount) return; // 只建一次，點的時候才重新計算位置
  for (const name of Object.keys(viewpoints())) {
    const b = document.createElement('button');
    b.textContent = name;
    b.addEventListener('click', () => {
      setMode('walk');
      walker.goTo(viewpoints()[name]);
    });
    box.appendChild(b);
  }
}

// ---- 觀看模式 ----
function setMode(mode) {
  const walk = mode === 'walk';
  walker.setEnabled(walk);
  // 環繞模式交給 x3dom 內建的 EXAMINE（拖曳旋轉、滾輪縮放）
  $('nav').setAttribute('type', walk ? '"NONE"' : '"EXAMINE"');
  $('modeWalk').classList.toggle('primary', walk);
  $('modeOrbit').classList.toggle('primary', !walk);
  $('hud').textContent = walk ? '第一人稱：W A S D 移動・拖曳轉頭' : '環繞：拖曳旋轉・滾輪縮放';
  if (!walk) $('x3d').runtime?.fitObject(isExt(state.source) ? $(EXT[state.source].root) : $('model'), true);
}
$('modeWalk').addEventListener('click', () => setMode('walk'));
$('modeOrbit').addEventListener('click', () => setMode('orbit'));
$('speed').addEventListener('input', (e) => {
  walker.state.speed = Number(e.target.value);
  updateLabels();
});

// ---- 模型來源：示範殿堂 / 外部 X3D ----
// ext ：tools/stl-to-x3d.mjs 轉出的簡化版（一整坨、單色，不能點）
// inst：tools/stl-to-x3d-inst.mjs 轉出的拆件版（原型 + 擺放位置，可以點選，但構件太多很慢）
// merged：同一支工具加 --merge，同款合併成一個網格（可以點選，比較順）
// 都是 .x3d（形狀）+ .json（尺寸、地板高度…）
// ns：inline 的命名空間前綴，DEF 名稱會變成「前綴__名稱」的 id（兩版同時載入時才不會撞名）
// open  ：教授網站公開的大樣（CC BY-NC-SA），同一支工具加 --merge 轉的；放在 open-models/，會跟著網站公開
// 其他三個在 models/（不進 Git、不公開），只有自己電腦上看得到
// groups：類別、名稱、上色方式的檔案（tools/dayang-groups.mjs 產生）
const EXT = {
  open: { root: 'openRoot', json: './open-models/dayang-99.json', x3d: './open-models/dayang-99.x3d', groups: './open-models/dayang-99-groups.json', tool: 'tools/stl-to-x3d-inst.mjs --merge', ns: 'do' },
  ext: { root: 'extRoot', json: './models/dayang.json', x3d: './models/dayang.x3d', tool: 'tools/stl-to-x3d.mjs' },
  inst: { root: 'instRoot', json: './models/dayang-inst.json', x3d: './models/dayang-inst.x3d', groups: './models/dayang-groups.json', tool: 'tools/stl-to-x3d-inst.mjs', ns: 'dy' },
  merged: { root: 'mergedRoot', json: './models/dayang-merged.json', x3d: './models/dayang-merged.x3d', groups: './models/dayang-groups.json', tool: 'tools/stl-to-x3d-inst.mjs --merge', ns: 'dm' },
};
const isExt = (src) => src in EXT;
const isPickable = (src) => !!EXT[src]?.ns; // 拆件版才能點構件
const extMeta = {}; // 已讀到的 .json，依來源存

/** 外部模型的預設視點（單位公尺；模型已置中、地面在 y=0）*/
function extViewpoints(m) {
  const [W, H, D] = m.size;
  const eye = m.floorY + 1.6; // 站在台基上的眼睛高度
  return {
    正面: look([0, 1.6, D / 2 + W * 0.6], [0, H * 0.4, 0]),
    殿內: look([0, eye, D * 0.2], [0, H * 0.45, -D / 2]),
    簷下仰望: look([W * 0.42, eye, D * 0.42], [W * 0.3, H * 0.45, D * 0.3]),
    俯瞰: look([W * 0.9, H * 1.8, D * 1.1], [0, H * 0.3, 0]),
  };
}

async function setSource(src) {
  selectInst(null); // 先用「舊來源」清掉選取（還原舊模型上的顏色）
  state.source = src;
  $('hallParams').hidden = src !== 'hall';
  $('opsSection').hidden = src !== 'hall'; // 外部模型不能拆
  $('model').setAttribute('render', String(src === 'hall'));
  for (const [key, e] of Object.entries(EXT)) $(e.root).setAttribute('render', String(src === key));
  $('sourceMsg').textContent = '';
  $('openCredit').hidden = src !== 'open'; // 公開模型要標出處和授權
  $('colorBox').hidden = true;
  renderInfo();
  // 「重力」：示範殿堂的台基頂面在 y=0；外部模型用轉換時推測的地板高度
  walker.state.floorY = isExt(src) && extMeta[src] ? extMeta[src].floorY : 0;
  if (!isExt(src)) { walker.goTo(viewpoints().正面); return; }

  const e = EXT[src];
  if (!extMeta[src]) {
    // 先讀 .json：檔案不存在時，Vite 會回傳網頁本身，所以要確認真的是 JSON
    const meta = await fetch(e.json).then((r) => r.json()).catch(() => null);
    if (!meta?.size) {
      $('sourceMsg').textContent = `找不到 ${e.json.replace('./', 'public/')}，請先用 ${e.tool} 轉換。`;
      return;
    }
    extMeta[src] = meta;
    if (isPickable(src)) await loadGroups(meta, e.groups);
    walker.state.floorY = meta.floorY;
    const t0 = performance.now();
    $('sourceMsg').textContent = isPickable(src)
      ? `載入中…（${meta.parts.length.toLocaleString()} 塊、${meta.protos.length} 種形狀，第一次會等比較久）`
      : `載入中…（${meta.triangles.toLocaleString()} 個三角形，第一次會等幾秒）`;
    // <inline>：讓 x3dom 自己去下載、解析另一個 X3D 檔
    const inline = document.createElement('inline');
    inline.setAttribute('url', e.x3d);
    if (e.ns) {
      // 讓 inline 裡的 DEF 名稱變成網頁上的 id（加前綴，例如 dm__m12），才找得到每個原型的材質來換色
      inline.setAttribute('nameSpaceName', e.ns);
      inline.setAttribute('mapDEFToID', 'true');
    }
    inline.onload = () => {
      if (isPickable(src) && state.source === src) applyScheme(); // 材質這時才存在，才能上色
      const sec = ((performance.now() - t0) / 1000).toFixed(1);
      console.log(`[${src}] 載入 ${sec} 秒`);
      const size = meta.size.map((v) => v.toFixed(1)).join(' × ');
      $('sourceMsg').textContent = isPickable(src)
        ? `已載入（${sec} 秒）：${size} 公尺，${meta.parts.length.toLocaleString()} 塊、${meta.protos.length} 種形狀，` +
          `畫 ${meta.triangles.toLocaleString()} 個三角形（原始 ${meta.originalTriangles.toLocaleString()}）。點構件看資訊。`
        : `已載入：${size} 公尺，${meta.triangles.toLocaleString()} 個三角形（原始 ${meta.originalTriangles.toLocaleString()}）。單色測試版，不能點構件。`;
    };
    $(e.root).appendChild(inline);
  }
  if (isPickable(src)) useGroups(extMeta[src].groups);
  if (isPickable(src) && groups) { renderLegend(); repaintModel(); }
  walker.goTo(viewpoints().正面, 0);
}

// ---- 拆件版：類別與上色方式 ----
// 類別檔 dayang-groups.json（公開版是 dayang-99-groups.json）由 tools/dayang-groups.mjs 自動產生（名稱是推測），可以手改。
//   家族（family）：形狀完全一樣的原型（程式判斷）
//   類別（category）：應該同名、同色的東西（例如各種斜度的瓦）→ 上色方式只要改每個類別的顏色
let groups = null;
let schemeKey = 'identify';
const hexToX3D = (hex) => hex.match(/[0-9a-f]{2}/gi).map((h) => (parseInt(h, 16) / 255).toFixed(3)).join(' ');
/** 換成某個模型的類別檔（每個模型的家族編號不同，不能共用），並重建上色方式選單 */
function useGroups(g) {
  groups = g;
  $('colorScheme').replaceChildren();
  if (!g) return;
  for (const [key, s] of Object.entries(g.schemes)) $('colorScheme').add(new Option(s.name, key));
  if (!(schemeKey in g.schemes)) schemeKey = Object.keys(g.schemes)[0];
  $('colorScheme').value = schemeKey;
}
async function loadGroups(meta, url) {
  const g = await fetch(url).then((r) => r.json()).catch(() => null);
  meta.groups = g?.categories ? g : null;
  useGroups(meta.groups);
  if (!groups) return;
  // 原型編號 → 類別（每個來源各算一次，存在 meta 上）
  const famCat = new Map();
  for (const c of groups.categories) for (const f of c.families) famCat.set(f, c);
  meta.protoCat = meta.protos.map((p) => famCat.get(p.family) ?? null);
  // 原型編號 → 精確名稱（對照營造法式尺寸，dayang-groups.mjs 算的；沒對上 = null）
  meta.protoName = meta.protos.map((p) => groups.names?.[p.family] ?? null);
}
$('colorScheme').addEventListener('change', (e) => { schemeKey = e.target.value; renderLegend(); applyScheme(); });
/** 某個原型的類別顏色（#rrggbb） */
function protoHex(p) {
  const m = pickMeta();
  const scheme = groups?.schemes[schemeKey];
  // 「依構件名稱」：有精確名稱的用名稱的顏色，其他用類別顏色（淡灰）
  const nm = m?.protoName?.[p];
  if (scheme?.nameColors && nm) return scheme.nameColors[nm.key] ?? '#7f8c8d';
  const cat = m?.protoCat?.[p];
  return (cat && scheme?.colors[cat.key]) || '#94785f';
}
function protoColor(p) {
  return hexToX3D(protoHex(p));
}
/**
 * 讓「共用同一張貼圖的每個 Shape」都會更新貼圖。
 * 為什麼需要：同款太多時，轉換器會切成好幾個 Shape（例如散枓切成 7 個），共用一張 ImageTexture。
 *   換貼圖時 x3dom 會替每個 Shape 立一個「要更新」的旗標（_dirty.texture），
 *   但更新完第一個 Shape，就呼叫 validateGLObject() 把「全部」的旗標清掉，後面的就停在舊貼圖。
 * 作法：把這張貼圖的 validateGLObject 換成「只要求重畫、不清旗標」。
 *   每個 Shape 更新完會自己清自己的旗標，所以不會一直重複更新。
 * ⚠ _x3domNode、validateGLObject 是 x3dom 1.8.3 的內部功能，升級 x3dom 時要再檢查。
 */
function keepSharedTextureDirty(tex) {
  const node = tex._x3domNode;
  if (!node) return;
  node.validateGLObject = function () { this._nameSpace.doc.needRender = true; };
}
/**
 * 依目前的上色方式（和彩畫），替每個原型上色。
 *   沒有貼圖的原型：改材質的 diffuseColor
 *   有貼圖的原型（擠出形狀，轉換時就寫好 ImageTexture）：貼圖會蓋過材質色，
 *     所以單色時換成一張單色小圖（solidTexture），有彩畫時換成畫好的彩畫
 */
function applyScheme() {
  const m = pickMeta();
  if (!m || !groups) return;
  const ns = EXT[state.source].ns;
  m.protos.forEach((pr, p) => {
    const tex = (pr.paint || pr.paint4 || pr.paintCol || pr.paintRod) && document.getElementById(`${ns}__t${p}`);
    if (tex) {
      const url = painted.get(p) ?? solidTexture(protoHex(p));
      if (tex.getAttribute('url') !== `"${url}"`) {
        keepSharedTextureDirty(tex); // 要在換網址之前
        tex.setAttribute('url', `"${url}"`);
      }
    } else {
      setProtoColor(p, protoColor(p));
    }
  });
  if (instSel !== null) setProtoColor(m.parts[instSel][0], HILITE_COLOR); // 選取中的維持亮色
}

// ---- 拆件版：彩畫 ----
// 轉換器找出「輪廓擠出厚度」的原型（栱、昂、方…），在 .json 存了正面輪廓（公尺）。
// 這裡把輪廓換成分°，交給 caihua.js 的 paintOutline（和彩畫鋪作頁同一套畫法）。
const painted = new Map(); // 原型編號 → 彩畫貼圖網址
let paintToken = 0;
for (const [key, s] of Object.entries(OUTLINE_STYLES)) $('paintStyle').add(new Option(s.name ?? key, key));
$('paintStyle').value = 'none';
$('paintStyle').addEventListener('change', () => repaintModel());
/** blob 網址 → 已載入的圖片（要先載入才能畫到 canvas 上） */
const loadImage = (url) => new Promise((ok, fail) => {
  const im = new Image();
  im.onload = () => ok(im);
  im.onerror = fail;
  im.src = url;
});

/**
 * 柱子用哪一種柱彩畫（彩畫柱頁的 STYLES）。選單是枓栱的彩畫，柱子跟著選「同一個等級」的：
 *   棱間裝（兩暈、三暈、三暈帶紅）→ 青綠疊暈棱間裝的柱（柱身素綠、柱頭青疊暈）
 *   ⚠ 這是對應關係的推測，原文是分開寫的
 */
const COLUMN_STYLE = {
  qingLu: 'lengjian', luQing: 'lengjian', sanYun: 'lengjian', sanYunHong: 'lengjian',
  danfen: 'danfen', nianyu: 'nianyu', wucai: 'wucai',
};

/**
 * 柱子：用彩畫柱頁的 paintColumn 畫柱身，再把最下面櫍那一段蓋上蓮華（或櫍的單色）。
 * 轉換器的 UV：u = 繞柱一圈、v = 高度（含櫍），所以貼圖的最下面一段就是櫍。
 * @param {{size:number[], zhi:number}} pc  JSON 的 paintCol（柱身圓周長、柱高、櫍高，公尺）
 */
const columnCache = new Map();
function paintModelColumn(pc, styleId, fenPerM) {
  const [C, H] = pc.size.map((v) => v * fenPerM); // 分°
  const zhi = pc.zhi * fenPerM;
  const key = [styleId, C, H, zhi].join('|');
  if (!columnCache.has(key)) columnCache.set(key, (async () => {
    const r = C / (2 * Math.PI);
    // 假裝成彩畫柱頁的柱構件：直筒輪廓（v 和高度成正比），柱脚從櫍頂往上算一個額廣
    const part = {
      mesh: { uvSize: [C, H] },
      profile: [[r, 0], [r, H]],
      zones: { ...columnZones(H), footTop: zhi + 30 },
    };
    const res = await paintColumn(part, styleId);
    if (!res) return null;
    const canvas = document.createElement('canvas');
    canvas.width = res.w;
    canvas.height = res.h;
    const g = canvas.getContext('2d');
    g.drawImage(await loadImage(res.url), 0, 0);
    // 櫍：貼圖最下面 zhi/H 那一段（有些柱子的櫍是分開的另一塊，櫍高 = 0，就不用畫）
    if (zhi > 0) {
      const zh = Math.max(1, Math.round((zhi / H) * res.h));
      const lotus = await paintZhi({ mesh: { uvSize: [C, zhi] } }, styleId);
      if (lotus) g.drawImage(await loadImage(lotus), 0, res.h - zh, res.w, zh);
      else { g.fillStyle = STYLES[styleId].zhi; g.fillRect(0, res.h - zh, res.w, zh); }
    }
    const blob = await new Promise((ok) => canvas.toBlob(ok));
    return URL.createObjectURL(blob);
  })());
  return columnCache.get(key);
}

/**
 * 枓：前後面、左右面各畫一張，再左右拼成一張貼圖（x3dom 一個材質只能掛一張貼圖）。
 * 轉換器已經把 UV 排好：左半 = 前後面、右半 = 左右面。同樣的輪廓 + 彩畫種類只拼一次。
 */
const atlasCache = new Map();
function paintAtlas(faces, styleId, opts) {
  const key = [styleId, JSON.stringify(opts), JSON.stringify(faces.map((f) => f.outline))].join('|');
  if (!atlasCache.has(key)) atlasCache.set(key, (async () => {
    const rs = await Promise.all(faces.map((f) => paintOutline(f, styleId, opts)));
    if (rs.some((r) => !r)) return null;
    // blob 網址 → 圖片 → 畫到同一張 canvas 的左右兩半
    const imgs = await Promise.all(rs.map((r) => loadImage(r.url)));
    const W = Math.max(...imgs.map((im) => im.width)), H = Math.max(...imgs.map((im) => im.height));
    const canvas = document.createElement('canvas');
    canvas.width = W * 2;
    canvas.height = H;
    const g = canvas.getContext('2d');
    g.drawImage(imgs[0], 0, 0, W, H);
    g.drawImage(imgs[1], W, 0, W, H);
    const blob = await new Promise((ok) => canvas.toBlob(ok));
    return URL.createObjectURL(blob);
  })());
  return atlasCache.get(key);
}
async function repaintModel() {
  const m = pickMeta();
  if (!m || !groups) return;
  const styleId = $('paintStyle').value;
  const token = ++paintToken;
  painted.clear();
  if (styleId === 'none') { $('paintMsg').textContent = ''; applyScheme(); return; }
  const fenPerM = groups.fenPerM ?? 100;
  const cunPerFen = 100 / fenPerM / caiData.cmPerCun; // 1 分° 幾寸（「不得過一寸」之類的條文要用）
  const jobs = [];
  // 輪廓（公尺）→ caihua 要的格式（分°）
  const toMesh = (f) => ({
    outline: f.outline.map(([x, y]) => [x * fenPerM, y * fenPerM]),
    uvSize: f.size.map((v) => v * fenPerM),
  });
  m.protos.forEach((pr, p) => {
    if (pr.paintCol) {
      const cs = COLUMN_STYLE[styleId];
      if (cs) jobs.push(paintModelColumn(pr.paintCol, cs, fenPerM).then((url) => url && [p, url]));
      return;
    }
    const kind = groups.paint?.[m.protoCat[p]?.key];
    if (!kind) return; // 這個類別不上彩畫（台基、牆…）
    const nameKey = m.protoName?.[p]?.key;
    if (pr.paintRod) {
      // 圓料：椽、槫，其他（蜀柱、寶瓶）當短柱
      const role = nameKey === 'chuan' || nameKey === 'tuan' ? nameKey : 'post';
      jobs.push(paintRod(pr.paintRod.size.map((v) => v * fenPerM), styleId, role).then((url) => url && [p, url]));
      return;
    }
    if (!pr.paint && !pr.paint4) return;
    // 五彩遍裝的間裝：枓用青地，其他用紅地（和彩畫鋪作頁一樣交錯）
    const opts = { kind, cunPerFen, variant: m.protoCat[p].key === 'dou' ? 1 : 0 };
    // 闌額：丹粉刷飾要「七朱八白」；每根額剛好一間長。由額原文沒有說，不畫
    if (nameKey === 'lane') Object.assign(opts, { isE: true, oneBay: true });
    if (pr.paint4) jobs.push(paintAtlas(pr.paint4.map(toMesh), styleId, opts).then((url) => url && [p, url]));
    else jobs.push(paintOutline(toMesh(pr.paint), styleId, opts).then((r) => r && [p, r.url]));
  });
  $('paintMsg').textContent = `畫彩畫中…（${jobs.length} 種構件）`;
  // 某一種畫失敗時只跳過它（在主控台留訊息），其他的照常上色
  const results = await Promise.all(jobs.map((j) => j.catch((err) => { console.error('彩畫失敗', err); return null; })));
  if (token !== paintToken) return; // 畫的時候又換了別的，丟掉這次的結果
  for (const r of results) if (r) painted.set(r[0], r[1]);
  $('paintMsg').textContent = `已畫 ${painted.size} 種構件。其他構件維持類別顏色。`;
  applyScheme();
}
function renderLegend() {
  const m = pickMeta();
  if (!m || !groups) return;
  // 每個類別有幾塊
  const count = new Map();
  for (const q of m.parts) { const c = m.protoCat[q[0]]; if (c) count.set(c.key, (count.get(c.key) ?? 0) + 1); }
  const scheme = groups.schemes[schemeKey];
  const colors = scheme.colors;
  if (scheme.nameColors) {
    // 依構件名稱：每個名稱一列，小一等材的另外標數量
    const byName = new Map(); // 名稱 key → { name, n, small }
    for (const q of m.parts) {
      const nm = m.protoName[q[0]];
      if (!nm) continue;
      // 圖例只寫主要名稱，括號裡的補充（例如「推測」）點構件時才看
      const e = byName.get(nm.key) ?? { name: nm.key === 'gong-unsure' ? nm.name : nm.name.replace(/（.*）$/, ''), n: 0, small: 0 };
      e.n++;
      if (nm.scale !== 1) e.small++;
      byName.set(nm.key, e);
    }
    const named = [...byName.values()].reduce((a, e) => a + e.n, 0);
    $('legend').innerHTML = [...byName.entries()].sort((a, b) => b[1].n - a[1].n) // 多的排前面
      .map(([k, e]) => `<li><i style="background:${scheme.nameColors[k]}"></i><span>${e.name}${e.small ? `（含小一等 ${e.small}）` : ''}</span><em>${e.n.toLocaleString()}</em></li>`)
      .join('')
      + `<li><i style="background:${Object.values(colors)[0]}"></i><span>其他（還沒有名稱）</span><em>${(m.parts.length - named).toLocaleString()}</em></li>`;
    $('colorBox').hidden = false;
    return;
  }
  $('legend').innerHTML = groups.categories
    .filter((c) => count.get(c.key))
    .map((c) => `<li><i style="background:${colors[c.key]}"></i><span>${c.name}</span><em>${count.get(c.key).toLocaleString()}</em></li>`)
    .join('');
  $('colorBox').hidden = false;
}

// ---- 拆件版（inst / merged）：點選 ----
// 同一個形狀被 USE 了很多次，x3dom 無法分辨點到的是哪一份。
// 所以改用「點到的座標」（worldX/Y/Z）去 .json 的包圍盒清單查：包含這個點、而且最小的那一塊。
const BASE_COLOR = '0.58 0.47 0.38';
const HILITE_COLOR = '1 0.55 0.1';
let instSel = null; // 選到的塊編號
let lastPickEvent = null;
const pickMeta = () => (isPickable(state.source) ? extMeta[state.source] : null);
for (const src of Object.keys(EXT)) {
  if (!isPickable(src)) continue;
  $(EXT[src].root).onclick = (ev) => {
    // x3dom 會沿著「每一個」父節點往上通知，同一次點擊可能收到很多次，只處理第一次
    if (ev === lastPickEvent) return;
    lastPickEvent = ev;
    if (walker.dragged) return; // 拖曳轉頭時不算點選
    selectInst(findPart([ev.worldX, ev.worldY, ev.worldZ]));
  };
}
function findPart([x, y, z]) {
  const m = pickMeta();
  if (!m) return null;
  const eps = 0.005; // 5 公釐的誤差
  let best = null, bestVol = Infinity;
  m.parts.forEach((q, i) => {
    if (x < q[1] - eps || x > q[4] + eps || y < q[2] - eps || y > q[5] + eps || z < q[3] - eps || z > q[6] + eps) return;
    const vol = (q[4] - q[1] + 0.01) * (q[5] - q[2] + 0.01) * (q[6] - q[3] + 0.01);
    if (vol < bestVol) { bestVol = vol; best = i; }
  });
  return best;
}
/** 換某個原型的顏色：同一種形狀的構件會一起變 */
function setProtoColor(proto, color) {
  const ns = EXT[state.source]?.ns;
  const mat = ns && document.getElementById(`${ns}__m${proto}`);
  if (!mat) return;
  mat.setAttribute('diffuseColor', color);
  // 有貼圖時 diffuseColor 會被貼圖蓋掉，改用自發光（emissive）讓它亮起來
  mat.setAttribute('emissiveColor', color === HILITE_COLOR ? '0.55 0.25 0' : '0 0 0');
}
function selectInst(i) {
  const m = pickMeta();
  if (instSel !== null && m) setProtoColor(m.parts[instSel][0], protoColor(m.parts[instSel][0]));
  instSel = i;
  if (i !== null && m) setProtoColor(m.parts[i][0], HILITE_COLOR);
  drawInstBox(i);
  renderInfo();
}
/** 選到的那一塊畫出外框線（包圍盒的 12 條邊） */
function drawInstBox(i) {
  const box = $('pickBox');
  if (i === null || !pickMeta()) { box.setAttribute('render', 'false'); return; }
  const [, x0, y0, z0, x1, y1, z1] = pickMeta().parts[i];
  const pts = [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]];
  box.innerHTML = `<shape><appearance><material emissiveColor="1 0.3 0" diffuseColor="0 0 0"></material></appearance>
    <indexedlineset coordIndex="0 1 2 3 0 -1 4 5 6 7 4 -1 0 4 -1 1 5 -1 2 6 -1 3 7 -1">
    <coordinate point="${pts.map((p) => p.join(' ')).join(', ')}"></coordinate></indexedlineset></shape>`;
  box.setAttribute('render', 'true');
}
function renderInstInfo() {
  const m = pickMeta();
  if (!m || instSel === null) {
    $('info').innerHTML = '<p class="sub">點選構件（不要拖曳）會顯示資訊；同一種形狀的構件會一起亮起來。</p>';
    return;
  }
  const [p, x0, y0, z0, x1, y1, z1] = m.parts[instSel];
  const pr = m.protos[p];
  const cat = m.protoCat?.[p];
  const nm = m.protoName?.[p];
  const cm = (v) => `${(v * 100).toFixed(1)} cm`;
  // 教授的 X3D 才有：這一塊原本屬於 SketchUp 的哪個元件（例如一整組鋪作）。c701m 的 m 是鏡像的那一份
  const def = m.comps?.[m.parts[instSel][7]];
  const compRow = def && !def.startsWith('rest')
    ? `<tr><th>SketchUp 元件</th><td>${def}，共 ${m.comps.filter((d) => d === def).length} 組</td></tr>` : '';
  // 有精確名稱：多三列（法式條文、實測、材分）
  const nameRows = nm ? `
      <tr><th>法式</th><td>${nm.rule}</td></tr>
      <tr><th>實測</th><td>${nm.measured}</td></tr>
      <tr><th>材分</th><td>${nm.scaleName}（1 分° ≈ ${nm.scale} cm）</td></tr>${nm.basis ? `
      <tr><th>判斷依據</th><td>${nm.basis}</td></tr>` : ''}` : ''; // basis：人工標註（tools/dayang-99-labels.json）才有
  $('info').innerHTML = `
    <h3>${nm ? nm.name : cat ? cat.name : `構件 #${instSel}`}</h3>
    <table>${nameRows}
      <tr><th>編號</th><td>構件 #${instSel}${pr.family !== undefined ? `，家族 F${pr.family}` : ''}</td></tr>
      <tr><th>形狀（原型）</th><td>#${p}，同款 ${pr.count.toLocaleString()} 塊</td></tr>${compRow}
      <tr><th>三角形</th><td>${pr.tris.toLocaleString()}</td></tr>
      <tr><th>寬（X）</th><td>${cm(x1 - x0)}</td></tr>
      <tr><th>高（Y）</th><td>${cm(y1 - y0)}</td></tr>
      <tr><th>深（Z）</th><td>${cm(z1 - z0)}</td></tr>
      <tr><th>底部離地</th><td>${cm(y0 - m.floorY)}</td></tr>
    </table>
    <p class="note">${nm?.basis ? '名稱是看外形、尺寸、位置，對照教授網站的單件樣本標的，不是模型檔裡原本寫的。' : nm ? '名稱是對照《營造法式》卷四的尺寸和卷殺瓣數比出來的。' : cat ? '類別是程式依尺寸猜的，標（推測）的都還要確認。' : '還沒有類別：先跑 tools/dayang-groups.mjs。'}寬高深是外框（包圍盒）。</p>`;
}
$('source').addEventListener('change', (e) => setSource(e.target.value));

// ---- 構件資訊 ----
function select(id) {
  selectedId = id;
  scene.select(id);
  renderInfo();
}
function renderInfo() {
  if (isPickable(state.source)) { renderInstInfo(); return; }
  const part = parts.find((p) => p.id === selectedId);
  if (!part) {
    $('info').innerHTML = '<p class="sub">點選構件（不要拖曳）會顯示資訊。</p>';
    return;
  }
  const [x, y, z] = part.size ?? [0, 0, 0];
  $('info').innerHTML = `
    <h3>${part.name}</h3>
    <table>
      <tr><th>類型</th><td>${part.type}</td></tr>
      <tr><th>材料</th><td>${part.material}</td></tr>
      <tr><th>長（X）</th><td>${fenText(x)}</td></tr>
      <tr><th>高（Y）</th><td>${fenText(y)}</td></tr>
      <tr><th>寬（Z）</th><td>${fenText(z)}</td></tr>
    </table>
    <p class="note">${part.note}</p>`;
}

// ---- 滑鼠提示 ----
$('viewport').addEventListener('mousemove', (e) => {
  const r = $('viewport').getBoundingClientRect();
  $('tooltip').style.transform = `translate(${e.clientX - r.left + 14}px, ${e.clientY - r.top + 14}px)`;
}, true);
$('viewport').addEventListener('mouseleave', () => ($('tooltip').hidden = true));
function showTooltip(id) {
  const part = parts.find((p) => p.id === id);
  $('tooltip').hidden = !part;
  if (part) $('tooltip').textContent = part.name.replace(/（.*）/, ''); // 提示只顯示構件名
}

// ---- 參數 ----
for (const c of caiData.levels) $('caiDeng').add(new Option(`${c.name}（${c.guangCun} 寸）`, c.id));
$('caiDeng').value = state.caiId;
$('caiDeng').addEventListener('change', (e) => { state.caiId = Number(e.target.value); regenerate(); });
for (const key of ['baysX', 'baysZ', 'bay', 'columnHeight']) {
  $(key).addEventListener('input', (e) => { state[key] = Number(e.target.value); regenerate(); });
}

$('btnExplode').addEventListener('click', () => {
  const toExplode = !scene.exploded;
  scene.animateExplode(toExplode ? 1 : 0, 1400);
  $('btnExplode').textContent = toExplode ? '組合' : '拆開';
});

// Esc 取消選取
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (isPickable(state.source)) selectInst(null); else select(null);
});

// ---- 開始 ----
// 線上網站沒有 models/ 裡的檔案（不公開），選項也一起拿掉；npm run dev 時才留著
if (!import.meta.env.DEV) {
  for (const key of Object.keys(EXT)) {
    if (key === 'open') continue;
    delete EXT[key];
    $('source').querySelector(`option[value="${key}"]`).remove();
  }
}
regenerate();
walker.goTo(viewpoints().正面, 0);
// 網址加 ?source=open 就直接開大樣（walk.html?source=open）；ext / merged / inst 只有自己電腦上有
const srcParam = new URLSearchParams(location.search).get('source');
if (isExt(srcParam)) {
  $('source').value = srcParam;
  setSource(srcParam);
}
