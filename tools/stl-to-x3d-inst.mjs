// =============================================================
// STL → 拆件 + 實例化的 X3D（第 0 層：把構件結構找回來）
// -------------------------------------------------------------
// 用法：
//   node --max-old-space-size=8192 tools/stl-to-x3d-inst.mjs raw/dayang_v8.stl public/models/dayang-inst.x3d --unit 0.01
//
//   --unit   STL 的 1 單位 = 幾公尺（公分 = 0.01）
//   --merge  合併模式：同一個原型的所有複本烘成同一個網格（畫面上只剩約一千個 Shape，比較順）
//   --ratio  合併模式下，每個原型先簡化成原本的幾成（預設 0.2）
//
// 合併模式的用法：
//   node --max-old-space-size=8192 tools/stl-to-x3d-inst.mjs raw/dayang_v8.stl public/models/dayang-merged.x3d --unit 0.01 --merge
//
// 輸入也可以是 .x3d（教授網站的 99_001.x3d，由 x3d-read.mjs 讀取）：
//   node tools/stl-to-x3d-inst.mjs raw/prof_99_001/99_001.x3d public/open-models/dayang-99.x3d --merge --ratio 1 --credit "出處與授權"
//   --err    簡化時最多偏離原形幾公尺，例如 0.002 = 2 公釐（原本就精簡的模型用這個，外形才不會變）
//   --credit 寫進輸出檔的 <meta name="license">（公開的模型要標出處）
//
// 和 stl-to-x3d.mjs 的差別：
//   舊版把 887 萬個三角形「簡化」成一整坨；這支不簡化，而是找出重複的構件。
//   SketchUp 的元件被複製很多次，匯出 STL 後雖然沒有名稱，但每一份的形狀、頂點順序都一樣，
//   只差一個「旋轉 + 平移」。所以可以：
//     1. 把相連的三角形分成一塊一塊（一塊 ≈ 一個構件）
//     2. 形狀相同的塊歸成同一個「原型」（prototype）
//     3. 原型的形狀只寫一次（DEF），其他塊只記擺放位置（USE + Transform）
//
// 輸出：
//   dayang-inst.x3d   原型 + 擺放位置
//   dayang-inst.json  每個原型、每一塊的資料（點選時查表用）
// =============================================================
import fs from 'node:fs';
import path from 'node:path';
import { MeshoptSimplifier } from 'meshoptimizer';
import { readX3d } from './x3d-read.mjs';

// ---------- 讀參數 ----------
const args = process.argv.slice(2);
const [inPath, outPath] = args;
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? Number(args[i + 1]) : def;
};
const UNIT = opt('unit', 0.01);
const MERGE = args.includes('--merge');
const RATIO = opt('ratio', 0.2);
const ERR = opt('err', 0); // 簡化時最多偏離原形幾公尺（0 = 用下面依大小決定的規則）
const CREDIT = args.includes('--credit') ? args[args.indexOf('--credit') + 1] : '';
// 彩畫（合併模式）用：側面的貼圖位置＝貼圖左下角（caihua 會把輪廓外塗成側面色）
const SIDE_UV = '0.002 0.002'; // 側面用的貼圖位置：貼圖左下角（caihua 會把輪廓外塗成側面色）
// 初始貼圖：4×4 的單色 SVG（之後漫遊頁會依上色方式換掉）
const BASE_TEX = 'data:image/svg+xml;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"><rect width="4" height="4" fill="#94785f"/></svg>').toString('base64');
if (!inPath || !outPath) {
  console.error('用法：node tools/stl-to-x3d-inst.mjs <輸入.stl 或 .x3d> <輸出.x3d> [--unit 0.01]');
  process.exit(1);
}
const t0 = Date.now();
const log = (...m) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s]`, ...m);

// ---------- 1. 讀 STL + 合併重複頂點（和 stl-to-x3d.mjs 相同） ----------
/** 讀二進位 STL，回傳頂點座標（STL 單位、Z 朝上）和三角形的頂點編號 */
function readStl(file) {
  const buf = fs.readFileSync(file);
  const triCount = buf.readUInt32LE(80);
  if (84 + triCount * 50 !== buf.length) throw new Error('看起來不是二進位 STL（大小對不上）');

  const Q = 100; // 座標四捨五入到 0.01 單位，相同就視為同一點
  const cap = 1 << 26, mask = cap - 1;
  const table = new Int32Array(cap).fill(-1);
  const qpos = new Int32Array(triCount * 9);
  const raw = new Float64Array(triCount * 9); // 原始座標（STL 單位、Z 朝上）
  let vertCount = 0;
  const indices = new Uint32Array(triCount * 3);
  for (let t = 0; t < triCount; t++) {
    const base = 84 + t * 50 + 12;
    for (let j = 0; j < 3; j++) {
      const x = buf.readFloatLE(base + j * 12), y = buf.readFloatLE(base + j * 12 + 4), z = buf.readFloatLE(base + j * 12 + 8);
      const qx = Math.round(x * Q), qy = Math.round(y * Q), qz = Math.round(z * Q);
      let h = (Math.imul(qx, 73856093) ^ Math.imul(qy, 19349663) ^ Math.imul(qz, 83492791)) & mask;
      let id;
      for (;;) {
        id = table[h];
        if (id === -1) {
          id = vertCount++;
          table[h] = id;
          qpos[id * 3] = qx; qpos[id * 3 + 1] = qy; qpos[id * 3 + 2] = qz;
          raw[id * 3] = x; raw[id * 3 + 1] = y; raw[id * 3 + 2] = z;
          break;
        }
        if (qpos[id * 3] === qx && qpos[id * 3 + 1] === qy && qpos[id * 3 + 2] === qz) break;
        h = (h + 1) & mask;
      }
      indices[t * 3 + j] = id;
    }
  }
  return { triCount, vertCount, raw, indices };
}
const input = /\.x3d$/i.test(inPath) ? readX3d(inPath) : readStl(inPath);
const { triCount, vertCount, raw, indices } = input;
log(`讀入 ${triCount.toLocaleString()} 個三角形` + (input.comps ? `、${input.comps.length} 份元件（去掉重疊的 ${input.dropped} 份）` : ''));
log(`合併後 ${vertCount.toLocaleString()} 個頂點`);

// ---------- 2. 換成 X3D 座標：公尺、Y 朝上、水平置中、最低點 y = 0 ----------
// STL（SketchUp）是 Z 朝上；X3D 是 Y 朝上 → (x, y, z) 變成 (x, z, -y)
const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
for (let v = 0; v < vertCount; v++) {
  for (let a = 0; a < 3; a++) {
    const c = raw[v * 3 + a];
    if (c < min[a]) min[a] = c;
    if (c > max[a]) max[a] = c;
  }
}
const cx = (min[0] + max[0]) / 2, cy = (min[1] + max[1]) / 2, z0 = min[2];
const P = new Float64Array(vertCount * 3); // X3D 座標（公尺）
for (let v = 0; v < vertCount; v++) {
  P[v * 3] = (raw[v * 3] - cx) * UNIT;
  P[v * 3 + 1] = (raw[v * 3 + 2] - z0) * UNIT;
  P[v * 3 + 2] = -(raw[v * 3 + 1] - cy) * UNIT;
}
const sizeM = [(max[0] - min[0]) * UNIT, (max[2] - min[2]) * UNIT, (max[1] - min[1]) * UNIT];
log(`尺寸（公尺）：寬 ${sizeM[0].toFixed(2)}、高 ${sizeM[1].toFixed(2)}、深 ${sizeM[2].toFixed(2)}`);

// ---------- 3. 相連的三角形分成一塊一塊（union-find） ----------
// union-find（併查集）：每個頂點記一個「老大」，同一個三角形的三個頂點合併成同一組
const parent = new Int32Array(vertCount);
for (let i = 0; i < vertCount; i++) parent[i] = i;
const find = (a) => {
  while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; }
  return a;
};
for (let t = 0; t < triCount; t++) {
  const a = indices[t * 3], b = indices[t * 3 + 1], c = indices[t * 3 + 2];
  if (a === b || b === c || a === c) continue; // 退化三角形（面積 0）跳過
  const ra = find(a);
  parent[find(b)] = ra;
  parent[find(c)] = ra;
}
// 每一塊：三角形清單
const pieceOf = new Map(); // 老大頂點 → 塊編號
const pieces = [];
for (let t = 0; t < triCount; t++) {
  const a = indices[t * 3], b = indices[t * 3 + 1], c = indices[t * 3 + 2];
  if (a === b || b === c || a === c) continue;
  const r = find(a);
  let id = pieceOf.get(r);
  if (id === undefined) { id = pieces.length; pieceOf.set(r, id); pieces.push({ tris: [], comp: input.triComp?.[t] }); }
  pieces[id].tris.push(t);
}
// ---- 再切一次：互相「碰到」但其實是兩個構件的，切開（只用在 .x3d 輸入，或加 --split） ----
// 上面只要共用一個頂點就算相連，所以枓放在栱上、栱和栱交叉，會黏成一整組鋪作。
// 這裡改看「邊」：一個封閉的形狀，每條邊剛好被 2 個三角形共用。
//   如果一條邊被 3 個以上的三角形共用，代表有兩個構件在這條邊碰在一起 → 不從這種邊連過去。
// 切完會有一些碎片（兩個構件的接觸面，只有一兩個三角形），併回共用邊最多的那一塊。
if (input.comps || args.includes('--split')) {
  const before = pieces.length;
  const out2 = [];
  for (const pc of pieces) out2.push(...splitByEdges(pc));
  pieces.length = 0;
  // 薄長板排到最後面，其他構件的編號才不會跟著移動
  for (const pc of [...out2.filter((q) => !q.late), ...out2.filter((q) => q.late)]) pieces.push(pc);
  log(`切開黏在一起的構件：${before.toLocaleString()} → ${pieces.length.toLocaleString()} 塊`);
}
function splitByEdges(pc) {
  if (pc.tris.length < 60) return [pc]; // 小構件本來就是單獨一塊
  const n = pc.tris.length;
  const edges = new Map(); // 邊 "a,b" → 用到它的三角形（pc.tris 裡的第幾個）
  pc.tris.forEach((t, i) => {
    for (let j = 0; j < 3; j++) {
      const a = indices[t * 3 + j], b = indices[t * 3 + (j + 1) % 3];
      const k = a < b ? `${a},${b}` : `${b},${a}`;
      (edges.get(k) ?? edges.set(k, []).get(k)).push(i);
    }
  });
  const par = Array.from({ length: n }, (_, i) => i);
  const root = (a) => { while (par[a] !== a) { par[a] = par[par[a]]; a = par[a]; } return a; };
  for (const l of edges.values()) if (l.length === 2) par[root(l[0])] = root(l[1]);
  const chunks = new Map(); // 老大 → 三角形
  for (let i = 0; i < n; i++) (chunks.get(root(i)) ?? chunks.set(root(i), []).get(root(i))).push(i);
  // 夠格當構件的：至少 12 個三角形，而且三邊都有 5 公分
  const big = new Set(), box = new Map();
  for (const [r, l] of chunks) {
    const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    for (const i of l) for (let j = 0; j < 3; j++) for (let a = 0; a < 3; a++) {
      const c = P[indices[pc.tris[i] * 3 + j] * 3 + a];
      if (c < mn[a]) mn[a] = c;
      if (c > mx[a]) mx[a] = c;
    }
    box.set(r, [mn, mx]);
    if (l.length >= 12 && mx.every((v, a) => v - mn[a] >= 0.05)) big.add(r);
  }
  if (big.size < 2) return [pc];
  // 碎片併回：每一輪把「碰得到大塊」的碎片，交給併進去之後外框長大最少的大塊（一樣就比共用邊數）；
  // 做到沒有變化為止。比外框是因為接觸面同時碰到兩個構件，光看共用邊會併錯邊。
  /** 把 b 併進 a，外框三邊總共會長大多少（公尺） */
  const grow = ([amn, amx], [bmn, bmx]) => [0, 1, 2].reduce((s, a) => s + Math.max(0, amn[a] - bmn[a]) + Math.max(0, bmx[a] - amx[a]), 0);
  // 薄長板（厚 1.5～5 公分、長 50 公分以上）：不到 5 公分厚，上面沒算成構件。
  // 但它如果從碰到的每個大塊都伸出去 30 公分以上，就是另一片板（例如插在交互枓口裡的那片），不能當碎片併回
  const late = new Set();
  for (const [r, l] of chunks) {
    const [mn, mx] = box.get(r), d = mx.map((v, a) => v - mn[a]);
    if (big.has(r) || l.length < 6 || Math.min(...d) < 0.015 || Math.min(...d) >= 0.05 || Math.max(...d) < 0.5) continue;
    const touch = new Set();
    for (const e of edges.values()) { const rs = e.map(root); if (rs.includes(r)) for (const g of rs) if (big.has(g)) touch.add(g); }
    if ([...touch].every((g) => grow(box.get(g), box.get(r)) > 0.3)) late.add(r);
  }
  for (const r of late) big.add(r);
  const owner = new Map([...big].map((r) => [r, r]));
  // 板子的側面在原檔有時和板子沒有共用邊，下面看邊會找不到：落在板子外框裡、長 30 公分以上的碎片直接歸板子
  for (const r of late) for (const f of chunks.keys()) {
    const [mn, mx] = box.get(f);
    if (!owner.has(f) && Math.max(...mx.map((v, a) => v - mn[a])) > 0.3 && grow(box.get(r), box.get(f)) < 0.002) owner.set(f, r);
  }
  for (let changed = true; changed;) {
    changed = false;
    const votes = new Map(); // 碎片 → { 大塊: 票數 }
    for (const l of edges.values()) {
      const rs = [...new Set(l.map(root))];
      for (const f of rs) if (!owner.has(f)) for (const g of rs) if (owner.has(g)) {
        const v = votes.get(f) ?? votes.set(f, new Map()).get(f);
        v.set(owner.get(g), (v.get(owner.get(g)) ?? 0) + 1);
      }
    }
    for (const [f, v] of votes) {
      const [g] = [...v].map(([r, n]) => [r, Math.round(grow(box.get(r), box.get(f)) * 200), n]).sort((a, b) => a[1] - b[1] || b[2] - a[2])[0];
      // 有 12 個以上三角形、併進去會讓外框長大 2 公分以上：它自己就是一個小構件，不併
      if (chunks.get(f).length >= 12 && grow(box.get(g), box.get(f)) > 0.02) { big.add(f); owner.set(f, f); } else owner.set(f, g);
      changed = true;
    }
  }
  const first = [...big][0]; // 只靠一個點碰到、沒有共用邊的碎片：給第一塊
  const res = new Map([...big].map((r) => [r, { tris: [], comp: pc.comp, late: late.has(r) }]));
  for (let i = 0; i < n; i++) res.get(owner.get(root(i)) ?? first).tris.push(pc.tris[i]);
  return [...res.values()];
}
// ---- 第三次切：下昂和墊在它上下的小構件（斜面相貼） ----
// 它們的接觸面旁邊有 1 公分的凹階，表面從凹階繞過去就連在一起，所以上面「看邊」的方法切不開。
// 這裡改成從正面看：
//   1. 投影到正面，畫成 2 公釐一格的圖
//   2. 側面的兩邊都是實心 → 這是兩個構件貼在一起的接觸面，在圖上畫成「牆」
//   3. 被牆隔開的區域，各是一個構件；三角形看它落在哪一區就歸哪一塊
// 切出來最大的留在原位，其他的排到清單最後面 → 原有構件的編號盡量不變，人工標註的名稱才對得上。
if (input.comps || args.includes('--split')) {
  const extra = [];
  let cut = 0;
  for (let i = 0; i < pieces.length; i++) {
    const parts = splitPlate(pieces[i]);
    if (parts.length < 2) continue;
    cut++;
    pieces[i] = parts[0];
    extra.push(...parts.slice(1));
  }
  for (const pc of extra) pieces.push(pc);
  log(`沿接觸面切開相貼的板形構件：${cut} 塊 → ${cut + extra.length} 塊`);
}
// ---- 接回去：在正中央斷成兩半的額 ----
// 原始檔是做好半邊再左右鏡像，正中央那一間的額在 x = 0 斷成兩根。
// 外框左右對稱、都貼著 x = 0 的兩塊就接成一根，並拿掉斷面上的三角形（接起來後藏在裡面）。
// 只接一間以內的（半根 2 公尺以下）：槫、方有二十幾公尺，接起來彩畫貼圖會不夠清楚。
if (input.comps || args.includes('--split')) {
  const EPS = 0.002; // 2 公釐
  const box = (pc) => {
    const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    for (const t of pc.tris) for (let j = 0; j < 3; j++) for (let a = 0; a < 3; a++) {
      const c = P[indices[t * 3 + j] * 3 + a];
      if (c < mn[a]) mn[a] = c;
      if (c > mx[a]) mx[a] = c;
    }
    return { pc, mn, mx };
  };
  const all = pieces.map(box);
  const okLen = (b) => { const l = b.mx[0] - b.mn[0]; return l > 0.5 && l < 2 && l > 2 * Math.max(b.mx[1] - b.mn[1], b.mx[2] - b.mn[2]); };
  const left = all.filter((b) => Math.abs(b.mx[0]) < EPS && okLen(b)), right = all.filter((b) => Math.abs(b.mn[0]) < EPS && okLen(b));
  const onSeam = (t) => [0, 1, 2].every((j) => Math.abs(P[indices[t * 3 + j] * 3]) < EPS);
  const gone = new Set();
  for (const a of left) {
    const b = right.find((r) => !gone.has(r.pc) && Math.abs(a.mn[0] + r.mx[0]) < EPS
      && [1, 2].every((k) => Math.abs(a.mn[k] - r.mn[k]) < EPS && Math.abs(a.mx[k] - r.mx[k]) < EPS));
    if (!b) continue;
    a.pc.tris = [...a.pc.tris, ...b.pc.tris].filter((t) => !onSeam(t));
    gone.add(b.pc);
  }
  const kept = pieces.filter((pc) => !gone.has(pc));
  pieces.length = 0;
  for (const pc of kept) pieces.push(pc);
  log(`接回在正中央斷成兩半的構件：${gone.size} 根`);
}
/** 沿接觸面切開一塊板形的構件；傳回切好的塊（面積大的在前），不用切就傳回 [pc] */
function splitPlate(pc) {
  if (pc.tris.length < 200) return [pc]; // 黏在一起的都有 300 個以上三角形
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (u, w) => [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
  const unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };
  let total = 0;
  const F = pc.tris.map((t) => {
    const v = [0, 1, 2].map((j) => { const i = indices[t * 3 + j] * 3; return [P[i], P[i + 1], P[i + 2]]; });
    const n = cross(v[1].map((x, k) => x - v[0][k]), v[2].map((x, k) => x - v[0][k]));
    const l = Math.hypot(...n);
    total += l / 2;
    return { v, n: l ? n.map((x) => x / l) : [0, 0, 0], area: l / 2 };
  });
  // 厚度方向 e3：朝這個方向的面積最多（從最大的幾個三角形裡挑）
  let e3 = null, capArea = 0;
  for (const f of [...F].sort((a, b) => b.area - a.area).slice(0, 12)) {
    const d = [0, 0, 0];
    let s = 0;
    for (const g of F) {
      const q = dot(g.n, f.n);
      if (Math.abs(q) < 0.9995) continue;
      s += g.area;
      for (let k = 0; k < 3; k++) d[k] += Math.sign(q) * g.n[k] * g.area;
    }
    if (s > capArea) { capArea = s; e3 = unit(d); }
  }
  if (!e3 || capArea < 0.45 * total) return [pc]; // 不是板形
  // 正面的長邊方向 e1：頂點分布最長的方向（2D 主軸，用三角形面積加權）
  const h1 = unit(cross(Math.abs(e3[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], e3)), h2 = cross(e3, h1);
  let sx = 0, sy = 0, sw = 0, xx = 0, yy = 0, xy = 0;
  for (const f of F) for (const p of f.v) {
    const x = dot(p, h1), y = dot(p, h2), w = f.area;
    sx += x * w; sy += y * w; sw += w; xx += x * x * w; yy += y * y * w; xy += x * y * w;
  }
  const mxx = xx / sw - (sx / sw) ** 2, myy = yy / sw - (sy / sw) ** 2, mxy = xy / sw - sx * sy / sw / sw;
  const th = Math.atan2(2 * mxy, mxx - myy) / 2;
  let e1 = h1.map((v, k) => v * Math.cos(th) + h2[k] * Math.sin(th)), e2 = cross(e3, e1);
  // 軸的正負向由形狀決定（往面積拖得比較長的那一頭），這樣左右鏡像的兩塊會切得一模一樣
  const lean = (e) => {
    const c = F.reduce((s, f) => s + f.area * f.v.reduce((a, p) => a + dot(p, e), 0) / 3, 0) / total;
    return F.reduce((s, f) => s + f.area * f.v.reduce((a, p) => a + (dot(p, e) - c) ** 3, 0), 0) < 0 ? e.map((v) => -v) : e;
  };
  e1 = lean(e1); e2 = lean(e2);
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (const f of F) {
    f.q = f.v.map((p) => [dot(p, e1), dot(p, e2), dot(p, e3)]); // 換成 (長, 高, 厚) 座標
    f.nz = dot(f.n, e3);
    for (const q of f.q) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], q[k]); mx[k] = Math.max(mx[k], q[k]); }
  }
  const thick = mx[2] - mn[2];
  // 單一構件大多填滿外框；幾個斜著疊在一起的才會空一大半
  if (thick > 0.2 || capArea / 2 > 0.6 * (mx[0] - mn[0]) * (mx[1] - mn[1])) return [pc];

  // 1. 畫成圖：每格記正面、反面的深度
  const C = 0.002, x0 = mn[0] - 4.37 * C, y0 = mn[1] - 4.37 * C, mid = (mn[2] + mx[2]) / 2;
  const W = Math.ceil((mx[0] - x0) / C) + 5, H = Math.ceil((mx[1] - y0) / C) + 5;
  const hi = new Float32Array(W * H).fill(-1e9), lo = new Float32Array(W * H).fill(1e9);
  const at = (x, y) => Math.floor((y - y0) / C) * W + Math.floor((x - x0) / C);
  /** 對三角形蓋到的每一格做 fn(格子編號) */
  const eachCell = (f, fn) => {
    const t = f.q.map((q) => [(q[0] - x0) / C, (q[1] - y0) / C]), ys = t.map((q) => q[1]);
    for (let y = Math.ceil(Math.min(...ys) - 0.5); y <= Math.max(...ys) - 0.5; y++) {
      const xs = [];
      for (let j = 0; j < 3; j++) {
        const [ax, ay] = t[j], [bx, by] = t[(j + 1) % 3];
        if ((ay > y + 0.5) !== (by > y + 0.5)) xs.push(ax + (y + 0.5 - ay) * (bx - ax) / (by - ay));
      }
      if (xs.length < 2) continue;
      for (let x = Math.ceil(Math.min(...xs) - 0.5); x <= Math.max(...xs) - 0.5; x++) fn(y * W + x);
    }
  };
  const depth = (f) => (f.q[0][2] + f.q[1][2] + f.q[2][2]) / 3;
  for (const f of F) if (Math.abs(f.nz) >= 0.95) {
    const z = depth(f);
    eachCell(f, (i) => { if (z > mid) hi[i] = Math.max(hi[i], z); else lo[i] = Math.min(lo[i], z); });
  }
  const isSolid = (i) => hi[i] > -1e8 && lo[i] < 1e8;
  const solidAt = (x, y, z) => { const i = at(x, y); return hi[i] > z + 1e-4 && lo[i] < z - 1e-4; };
  /** 在側面上均勻取點：fn(x, y, z, 往外 5 公釐的位移) */
  const eachSample = (f, step, fn) => {
    const m = unit([dot(f.n, e1), dot(f.n, e2)]).map((v) => v * 0.005), [a, b, c] = f.q;
    const len = Math.max(...[0, 1, 2].map((j) => Math.hypot(...f.q[j].map((v, k) => v - f.q[(j + 1) % 3][k]))));
    const n = Math.max(3, Math.ceil(len / step));
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n - i; j++) {
      const u = i / n, v = j / n, w = 1 - u - v;
      fn(w * a[0] + u * b[0] + v * c[0], w * a[1] + u * b[1] + v * c[1], w * a[2] + u * b[2] + v * c[2], m);
    }
  };

  // 2. 牆：側面的兩邊都是實心。厚度分 10 格，蓋住一半以上才算（只有淺淺的凹階不算）
  const bins = new Uint16Array(W * H);
  for (const f of F) if (Math.abs(f.nz) < 0.3 && f.area) eachSample(f, C / 1.2, (x, y, z, m) => {
    if (solidAt(x + m[0], y + m[1], z) && solidAt(x - m[0], y - m[1], z)) bins[at(x, y)] |= 1 << Math.min(9, Math.floor((z - mn[2]) / thick * 10));
  });
  const near = [0, 1, -1, W, -W]; // 自己和上下左右
  const wall = new Uint8Array(W * H);
  for (let i = W; i < W * H - W; i++) {
    let b = 0, n = 0;
    for (const d of near) b |= bins[i + d];
    for (; b; b >>= 1) n += b & 1;
    if (n >= 5) for (const d of near) wall[i + d] = 1;
  }

  // 3. 牆隔出來的區域（flood fill，像小畫家的油漆桶）
  const lab = new Int32Array(W * H), regions = [];
  for (let i = 0; i < W * H; i++) {
    if (!isSolid(i) || wall[i] || lab[i]) continue;
    const id = regions.length + 1, stack = [i];
    let size = 0;
    lab[i] = id;
    while (stack.length) {
      const c = stack.pop();
      size++;
      for (const d of near) if (isSolid(c + d) && !wall[c + d] && !lab[c + d]) { lab[c + d] = id; stack.push(c + d); }
    }
    regions.push({ id, size });
  }
  const cells = regions.reduce((s, r) => s + r.size, 0);
  const big = regions.filter((r) => r.size > 0.08 * cells).sort((a, b) => b.size - a.size);
  if (big.length < 2) return [pc];
  // 太小的區域、牆、還有外面的空白：交給最近的大區域（從大區域一圈一圈往外長）
  const keep = new Set(big.map((r) => r.id));
  let ring = [];
  for (let i = 0; i < W * H; i++) if (keep.has(lab[i])) ring.push(i); else lab[i] = 0;
  while (ring.length) {
    const next = [];
    for (const c of ring) for (const d of near) if (lab[c + d] === 0) { lab[c + d] = lab[c]; next.push(c + d); }
    ring = next;
  }

  // 每個三角形投票：正反面看蓋到的格子；側面看「實心的那一邊」是哪一區
  const res = new Map(big.map((r) => [r.id, { tris: [], comp: pc.comp }]));
  const order = new Map(big.map((r, i) => [r.id, i])); // 大區域的名次（0 = 最大）
  const contact = new Set(); // 已經分出去的接觸面
  F.forEach((f, i) => {
    const votes = new Map();
    const vote = (id, w) => votes.set(id, (votes.get(id) ?? 0) + w);
    let both = 0, all = 0;
    if (Math.abs(f.nz) >= 0.95) eachCell(f, (c) => vote(lab[c], 1));
    else if (f.area) eachSample(f, 0.01, (x, y, z, m) => {
      const p = solidAt(x + m[0], y + m[1], z), q = solidAt(x - m[0], y - m[1], z);
      const P1 = lab[at(x + m[0], y + m[1])], Q1 = lab[at(x - m[0], y - m[1])];
      all++;
      if (p && q && P1 !== Q1) { both++; vote(P1, 0.01); vote(Q1, 0.01); }
      else { if (p) vote(P1, 1); if (q) vote(Q1, 1); }
    });
    if (!votes.size) vote(lab[at((f.q[0][0] + f.q[1][0] + f.q[2][0]) / 3, (f.q[0][1] + f.q[1][1] + f.q[2][1]) / 3)], 1); // 太小、取不到點：看重心那一格
    const rank = [...votes].sort((a, b) => b[1] - a[1] || order.get(a[0]) - order.get(b[0])).map(([id]) => id);
    let id = rank[0];
    if (both > all / 2 && rank.length > 1) {
      // 接觸面在原檔常有重疊的兩片：第一片給比較大的那塊，第二片給比較小的
      const pair = rank.slice(0, 2).sort((a, b) => order.get(a) - order.get(b));
      const key = [0, 1, 2].map((j) => indices[pc.tris[i] * 3 + j]).sort((a, b) => a - b).join();
      id = contact.has(key) ? pair[1] : pair[0];
      contact.add(key);
    }
    res.get(id).tris.push(pc.tris[i]);
  });
  return big.map((r) => res.get(r.id));
}
// 每一塊：頂點（依第一次出現的順序）、包圍盒
for (const pc of pieces) {
  const seen = new Map();
  for (const t of pc.tris) for (let j = 0; j < 3; j++) {
    const v = indices[t * 3 + j];
    if (!seen.has(v)) seen.set(v, seen.size);
  }
  pc.verts = [...seen.keys()];
  pc.local = seen; // 全域頂點 → 塊內編號
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (const v of pc.verts) for (let a = 0; a < 3; a++) {
    const c = P[v * 3 + a];
    if (c < mn[a]) mn[a] = c;
    if (c > mx[a]) mx[a] = c;
  }
  pc.min = mn; pc.max = mx;
}
log(`分成 ${pieces.length.toLocaleString()} 塊`);

// ---------- 4. 形狀相同的塊歸成同一個原型 ----------
// 先用「三角形數 + 頂點數 + 包圍盒三邊（排序後，公分）」粗分；轉了方向的同一種構件，簽名也一樣
const groups = new Map();
for (const pc of pieces) {
  const d = pc.max.map((v, a) => Math.round((v - pc.min[a]) * 100)).sort((a, b) => a - b);
  const key = `${pc.tris.length}:${pc.verts.length}:${d.join('x')}`;
  if (!groups.has(key)) groups.set(key, []);
  groups.get(key).push(pc);
}

const TOL = 0.001; // 1 公釐：對得上就算同一個原型

/** 塊的對應點：頂點依順序排好，再加一個「法向量點」（讓扁平的塊也解得出旋轉） */
function samplePoints(pc) {
  const pts = pc.verts.map((v) => [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]]);
  // 用第一個三角形算法向量，從第一個頂點往法向量方向走 1 公尺，當作多一個對應點
  const t = pc.tris[0];
  const A = pts[pc.local.get(indices[t * 3])], B = pts[pc.local.get(indices[t * 3 + 1])], C = pts[pc.local.get(indices[t * 3 + 2])];
  const u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], w = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
  const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
  const len = Math.hypot(...n) || 1;
  pts.push([A[0] + n[0] / len, A[1] + n[1] / len, A[2] + n[2] / len]);
  return pts;
}

/**
 * 找一個剛體變換（旋轉 R + 平移 t）讓 R·A + t ≈ B。
 * 做法：最小平方解 3×4 仿射矩陣，再檢查它是不是「純旋轉」（沒有縮放）。
 * 建築左右對稱，很多構件是另一邊的鏡像：行列式 -1 時記成 mirror，
 * X3D 用 scale="-1 1 1" 先鏡射、再旋轉（R 的第一欄要反號）。
 * 回傳 { R, t, mirror } 或 null（對不上）。
 */
function rigidFit(A, B) {
  // 先試純平移（最常見，也最快）
  const d = [B[0][0] - A[0][0], B[0][1] - A[0][1], B[0][2] - A[0][2]];
  let ok = true;
  for (let i = 0; i < A.length && ok; i++) {
    for (let k = 0; k < 3; k++) if (Math.abs(B[i][k] - A[i][k] - d[k]) > TOL) { ok = false; break; }
  }
  if (ok) return { R: null, t: d, mirror: false };

  // 正規方程式：N（4×4）· m = rhs，對 x、y、z 各解一次
  const N = Array.from({ length: 4 }, () => [0, 0, 0, 0]);
  const rhs = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
  for (let i = 0; i < A.length; i++) {
    const h = [A[i][0], A[i][1], A[i][2], 1];
    for (let r = 0; r < 4; r++) {
      for (let s = 0; s < 4; s++) N[r][s] += h[r] * h[s];
      for (let k = 0; k < 3; k++) rhs[k][r] += B[i][k] * h[r];
    }
  }
  const M = [];
  for (let k = 0; k < 3; k++) {
    const m = N.map((row, i) => [...row, rhs[k][i]]);
    for (let i = 0; i < 4; i++) { // 高斯消去（選最大主元）
      let p = i;
      for (let r = i + 1; r < 4; r++) if (Math.abs(m[r][i]) > Math.abs(m[p][i])) p = r;
      [m[i], m[p]] = [m[p], m[i]];
      if (Math.abs(m[i][i]) < 1e-12) return null; // 解不出來（退化）
      for (let r = 0; r < 4; r++) if (r !== i) {
        const f = m[r][i] / m[i][i];
        for (let s = i; s < 5; s++) m[r][s] -= f * m[i][s];
      }
    }
    M.push(m.map((row, i) => row[4] / row[i]));
  }
  const R = M.map((row) => row.slice(0, 3)), t = M.map((row) => row[3]);
  // 是不是純旋轉：每一欄長度 1、互相垂直（行列式 -1 = 鏡射）
  const col = (j) => [R[0][j], R[1][j], R[2][j]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const c0 = col(0), c1 = col(1), c2 = col(2);
  if ([c0, c1, c2].some((c) => Math.abs(Math.hypot(...c) - 1) > 0.002)) return null;
  if (Math.abs(dot(c0, c1)) > 0.002 || Math.abs(dot(c0, c2)) > 0.002 || Math.abs(dot(c1, c2)) > 0.002) return null;
  const det = dot(c0, [c1[1] * c2[2] - c1[2] * c2[1], c1[2] * c2[0] - c1[0] * c2[2], c1[0] * c2[1] - c1[1] * c2[0]]);
  // 確認每個點都對得上
  for (let i = 0; i < A.length; i++) {
    for (let k = 0; k < 3; k++) {
      const v = R[k][0] * A[i][0] + R[k][1] * A[i][1] + R[k][2] * A[i][2] + t[k];
      if (Math.abs(v - B[i][k]) > TOL) return null;
    }
  }
  // 鏡射：M = R'·diag(-1,1,1) → R' = M 的第一欄反號
  const mirror = det < 0;
  let Rp = mirror ? R.map((row) => [-row[0], row[1], row[2]]) : R;
  // Gram-Schmidt：把三欄修成互相垂直、長度 1（最小平方解會有一點點誤差）
  const cols = [0, 1, 2].map((j) => [Rp[0][j], Rp[1][j], Rp[2][j]]);
  const norm = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
  const e0 = norm(cols[0]);
  const e1 = norm(cols[1].map((x, i) => x - dot(cols[1], e0) * e0[i]));
  const e2 = [e0[1] * e1[2] - e0[2] * e1[1], e0[2] * e1[0] - e0[0] * e1[2], e0[0] * e1[1] - e0[1] * e1[0]];
  Rp = [0, 1, 2].map((r) => [e0[r], e1[r], e2[r]]);
  // 平移跟著重算：用全部點的平均，讓誤差平均分散
  const S = mirror ? (p) => [-p[0], p[1], p[2]] : (p) => p;
  const tt = [0, 0, 0];
  for (let i = 0; i < A.length; i++) {
    const a = S(A[i]);
    for (let k = 0; k < 3; k++) tt[k] += (B[i][k] - (Rp[k][0] * a[0] + Rp[k][1] * a[1] + Rp[k][2] * a[2])) / A.length;
  }
  return { R: Rp, t: tt, mirror };
}

/** 旋轉矩陣 → X3D 的 rotation（軸 x y z + 角度） */
function toAxisAngle(R) {
  const tr = R[0][0] + R[1][1] + R[2][2];
  // 角度用 atan2(sin, cos) 算：只用 acos 在接近 0° 或 180° 時很不準
  const anti0 = [R[2][1] - R[1][2], R[0][2] - R[2][0], R[1][0] - R[0][1]];
  const angle = Math.atan2(Math.hypot(...anti0) / 2, (tr - 1) / 2);
  if (angle < 1e-6) return null;
  let ax;
  if (Math.PI - angle < 0.05) {
    // 接近 180° 時 sin 很小，一般公式會不準：改從對稱部分 (R + Rᵀ)/2 = cosθ·I + (1-cosθ)·a·aᵀ 求軸
    const c = Math.cos(angle);
    const k = [0, 1, 2].reduce((a, b) => (R[b][b] > R[a][a] ? b : a));
    ax = [0, 0, 0];
    ax[k] = Math.sqrt(Math.max(0, (R[k][k] - c) / (1 - c)));
    for (let j = 0; j < 3; j++) if (j !== k) ax[j] = (R[k][j] + R[j][k]) / (2 * (1 - c) * ax[k]);
    // 軸的方向（正負號）用反對稱部分決定，讓旋轉方向正確
    const anti = [R[2][1] - R[1][2], R[0][2] - R[2][0], R[1][0] - R[0][1]];
    if (anti[0] * ax[0] + anti[1] * ax[1] + anti[2] * ax[2] < 0) ax = ax.map((v) => -v);
  } else {
    ax = [R[2][1] - R[1][2], R[0][2] - R[2][0], R[1][0] - R[0][1]];
  }
  const len = Math.hypot(...ax) || 1; // 一律正規化成長度 1
  return [ax[0] / len, ax[1] / len, ax[2] / len, angle];
}

// ---- 第二種比對：不看頂點順序 ----
// 有些複本的頂點存放順序不同，上面「照順序對應」的方法會失敗。
// 這時改成：把原型繞軸轉 90° 的倍數（含翻面＝鏡射），共 48 種擺法，
// 逐一檢查「轉過去的每個頂點，在另一塊裡都找得到」（以 1 公釐為格子比對）。
// 建築構件大多只差 90°、180° 或左右鏡像，這樣就夠用。
const SIGNED_PERMS = [];
for (const perm of [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]) {
  for (let sgn = 0; sgn < 8; sgn++) {
    const M = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    for (let r = 0; r < 3; r++) M[r][perm[r]] = (sgn >> r) & 1 ? -1 : 1;
    SIGNED_PERMS.push(M);
  }
}
const mmKey = (x, y, z) => `${Math.round(x * 1000)},${Math.round(y * 1000)},${Math.round(z * 1000)}`;
/** 塊的頂點（減掉包圍盒中心）→ 1 公釐格子的集合 */
function vertexSet(pc) {
  const c = pc.min.map((v, a) => (v + pc.max[a]) / 2);
  const set = new Set();
  for (const v of pc.verts) set.add(mmKey(P[v * 3] - c[0], P[v * 3 + 1] - c[1], P[v * 3 + 2] - c[2]));
  return { set, c };
}
/** 找「原型局部頂點 L」經過哪個 M 之後，落在塊 B 的頂點集合裡；回傳和 rigidFit 相同格式 */
function setFit(pr, pc) {
  const { set, c: cB } = pc.vset ?? (pc.vset = vertexSet(pc));
  if (set.size !== pr.localPts.length) return null;
  const near = (x, y, z) => {
    if (set.has(mmKey(x, y, z))) return true;
    // 剛好落在格子邊界時，往四周再找一次
    for (const dx of [-0.0005, 0.0005]) for (const dy of [-0.0005, 0.0005]) for (const dz of [-0.0005, 0.0005]) {
      if (set.has(mmKey(x + dx, y + dy, z + dz))) return true;
    }
    return false;
  };
  for (const M of SIGNED_PERMS) {
    let ok = true;
    for (const L of pr.localPts) {
      const x = M[0][0] * L[0] + M[0][1] * L[1] + M[0][2] * L[2];
      const y = M[1][0] * L[0] + M[1][1] * L[1] + M[1][2] * L[2];
      const z = M[2][0] * L[0] + M[2][1] * L[1] + M[2][2] * L[2];
      if (!near(x, y, z)) { ok = false; break; }
    }
    if (!ok) continue;
    // B = M·L + cB，而 L = A - center。換成 B = R·S·A + t 的形式（S = 鏡射）
    const det = M[0][0] * (M[1][1] * M[2][2] - M[1][2] * M[2][1]) - M[0][1] * (M[1][0] * M[2][2] - M[1][2] * M[2][0]) + M[0][2] * (M[1][0] * M[2][1] - M[1][1] * M[2][0]);
    const mirror = det < 0;
    const Rp = mirror ? M.map((row) => [-row[0], row[1], row[2]]) : M;
    const c = pr.center, Sc = mirror ? [-c[0], c[1], c[2]] : c;
    const RSc = Rp.map((row) => row[0] * Sc[0] + row[1] * Sc[1] + row[2] * Sc[2]);
    return { R: Rp, t: [cB[0] - RSc[0], cB[1] - RSc[1], cB[2] - RSc[2]], mirror };
  }
  return null;
}

const protos = []; // { ref: 代表塊, pts, center, localPts, count }
for (const list of groups.values()) {
  const local = []; // 這一組裡的原型
  for (const pc of list) {
    const B = samplePoints(pc);
    let hit = null;
    for (const pr of local) {
      const fit = rigidFit(pr.pts, B);
      if (fit) { hit = { pr, fit }; break; }
    }
    if (!hit) for (const pr of local) {
      const fit = setFit(pr, pc);
      if (fit) { hit = { pr, fit }; break; }
    }
    if (!hit) {
      // 新原型：自己就是代表
      const pr = { id: protos.length, ref: pc, pts: B, count: 0 };
      pr.center = pc.min.map((v, a) => (v + pc.max[a]) / 2);
      pr.localPts = pc.verts.map((v) => [0, 1, 2].map((a) => P[v * 3 + a] - pr.center[a]));
      protos.push(pr); local.push(pr);
      hit = { pr, fit: { R: null, t: [0, 0, 0], mirror: false } };
    }
    // 擺放位置：B = R·S·A + t（S = 鏡射或不變），A = 原型局部座標 + center → 平移 = R·S·center + t
    const { R, t, mirror } = hit.fit;
    const c = hit.pr.center;
    const Sc = mirror ? [-c[0], c[1], c[2]] : c;
    const Rc = R ? R.map((row) => row[0] * Sc[0] + row[1] * Sc[1] + row[2] * Sc[2]) : Sc;
    pc.mirror = mirror;
    pc.proto = hit.pr.id;
    pc.translation = [Rc[0] + t[0], Rc[1] + t[1], Rc[2] + t[2]];
    pc.rotation = R ? toAxisAngle(R) : null;
    hit.pr.count++;
  }
}
// ---- 自我檢查：照 X3D 的算法（先 scale、再 rotation、再 translation）擺放原型，外框要和原本那塊一樣 ----
function axisAngleToMatrix([x, y, z, a]) {
  const c = Math.cos(a), s = Math.sin(a), t = 1 - c;
  return [
    [t * x * x + c, t * x * y - s * z, t * x * z + s * y],
    [t * x * y + s * z, t * y * y + c, t * y * z - s * x],
    [t * x * z - s * y, t * y * z + s * x, t * z * z + c],
  ];
}
let badPlace = 0;
for (const pc of pieces) {
  const pr = protos[pc.proto];
  const Rm = pc.rotation ? axisAngleToMatrix(pc.rotation) : [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (const L0 of pr.localPts) {
    const L = pc.mirror ? [-L0[0], L0[1], L0[2]] : L0;
    for (let k = 0; k < 3; k++) {
      const v = Rm[k][0] * L[0] + Rm[k][1] * L[1] + Rm[k][2] * L[2] + pc.translation[k];
      if (v < mn[k]) mn[k] = v;
      if (v > mx[k]) mx[k] = v;
    }
  }
  const err = Math.max(...[0, 1, 2].map((k) => Math.max(Math.abs(mn[k] - pc.min[k]), Math.abs(mx[k] - pc.max[k]))));
  if (err > 0.01) {
    if (badPlace < 5) log(`⚠ 擺放不對：塊 ${pieces.indexOf(pc)}，原型 ${pc.proto}，誤差 ${err.toFixed(3)} m，rotation=${pc.rotation?.map((v) => v.toFixed(4))}，mirror=${pc.mirror}`);
    badPlace++;
  }
}
log(`自我檢查：${badPlace} 塊擺放和原本的外框對不上`);

// ---- 家族：不管轉幾度，形狀一樣就是同一家 ----
// 上面的比對只認得 90° 的旋轉；屋頂各處斜度不同，同一種瓦會被分成好幾十個原型。
// 這裡用「主軸分析」（PCA）：找出形狀最長、次長、最短的三個方向，量這三個方向的長度，
// 再加上三角形數、表面積。這些數字不受旋轉、鏡射影響，一樣就歸成同一個家族。
/** 3×3 對稱矩陣的特徵向量（Jacobi 旋轉法） */
function eigenSym(A) {
  const a = A.map((r) => r.slice());
  const V = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let sweep = 0; sweep < 50; sweep++) {
    let off = 0;
    for (let p = 0; p < 3; p++) for (let q = p + 1; q < 3; q++) off += a[p][q] ** 2;
    if (off < 1e-20) break;
    for (let p = 0; p < 3; p++) for (let q = p + 1; q < 3; q++) {
      if (Math.abs(a[p][q]) < 1e-30) continue;
      const th = (a[q][q] - a[p][p]) / (2 * a[p][q]);
      const t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1));
      const c = 1 / Math.sqrt(t * t + 1), sn = t * c;
      for (let k = 0; k < 3; k++) { // 旋轉欄
        const akp = a[k][p], akq = a[k][q];
        a[k][p] = c * akp - sn * akq; a[k][q] = sn * akp + c * akq;
      }
      for (let k = 0; k < 3; k++) { // 旋轉列
        const apk = a[p][k], aqk = a[q][k];
        a[p][k] = c * apk - sn * aqk; a[q][k] = sn * apk + c * aqk;
      }
      for (let k = 0; k < 3; k++) {
        const vkp = V[k][p], vkq = V[k][q];
        V[k][p] = c * vkp - sn * vkq; V[k][q] = sn * vkp + c * vkq;
      }
    }
  }
  return [0, 1, 2].map((j) => [V[0][j], V[1][j], V[2][j]]); // 三個特徵向量
}
const families = new Map();
for (const pr of protos) {
  const L = pr.localPts;
  const m = [0, 1, 2].map((a) => L.reduce((s, p) => s + p[a], 0) / L.length);
  const C = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (const p of L) for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) C[i][j] += (p[i] - m[i]) * (p[j] - m[j]);
  const axes = eigenSym(C);
  const extOf = (e) => {
    let lo = Infinity, hi = -Infinity;
    for (const p of L) { const d = p[0] * e[0] + p[1] * e[1] + p[2] * e[2]; lo = Math.min(lo, d); hi = Math.max(hi, d); }
    return hi - lo;
  };
  const order = [0, 1, 2].map((i) => [extOf(axes[i]), axes[i]]).sort((x, y) => y[0] - x[0]);
  const ext = order.map((o) => o[0]);
  pr.axes = order.map((o) => o[1]); // 由長到短的三個方向（單位向量）
  // 表面積
  let area = 0;
  for (const t of pr.ref.tris) {
    const [a, b, c] = [0, 1, 2].map((j) => L[pr.ref.local.get(indices[t * 3 + j])]);
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    area += Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]) / 2;
  }
  pr.pca = ext; pr.area = area;
  // 2 公分、20 平方公分為一格（太細的話，浮點誤差會讓同一種被分開）
  const key = `${pr.ref.tris.length}|${ext.map((v) => Math.round(v * 50)).join(',')}|${Math.round(area * 500)}`;
  if (!families.has(key)) families.set(key, families.size);
  pr.family = families.get(key);
}
log(`家族：${protos.length} 個原型歸成 ${families.size} 個家族（不管旋轉角度，形狀一樣就同一家）`);

const uniqueTris = protos.reduce((s, p) => s + p.ref.tris.length, 0);
log(`原型 ${protos.length.toLocaleString()} 個；原型的三角形合計 ${uniqueTris.toLocaleString()} 個（全部攤開是 ${triCount.toLocaleString()} 個）`);

// ---------- 5. 推測地板高度（和 stl-to-x3d.mjs 相同的想法） ----------
// 朝上的水平面面積最大的高度（只看下面 30%）
const floorBins = new Map();
for (const pc of pieces) for (const t of pc.tris) {
  const [a, b, c] = [indices[t * 3], indices[t * 3 + 1], indices[t * 3 + 2]];
  const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2];
  const wx = P[c * 3] - P[a * 3], wy = P[c * 3 + 1] - P[a * 3 + 1], wz = P[c * 3 + 2] - P[a * 3 + 2];
  const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
  const len = Math.hypot(nx, ny, nz);
  if (!len) continue;
  const y = (P[a * 3 + 1] + P[b * 3 + 1] + P[c * 3 + 1]) / 3;
  // y > 0.02：模型最底面（台基底、地面板）不是地板
  if (Math.abs(ny / len) > 0.98 && y > 0.02 && y < sizeM[1] * 0.3) {
    const bin = Math.round(y / 0.05);
    floorBins.set(bin, (floorBins.get(bin) ?? 0) + len / 2);
  }
}
let floorY = 0, best = 0;
for (const [bin, area] of floorBins) if (area > best) { best = area; floorY = bin * 0.05; }

// ---------- 6. 寫出 X3D ----------
const fmt = (n, d = 4) => {
  const s = n.toFixed(d);
  return /^-?0\.?0*$/.test(s) ? '0' : s.replace(/\.?0+$/, '');
};
const out = fs.createWriteStream(outPath);
out.write(`<?xml version="1.0" encoding="UTF-8"?>
<X3D profile="Immersive" version="3.3">
<head>
  <meta name="title" content="北科大大樣（拆件${MERGE ? '，同款合併' : ' + 實例化'}）"/>
  <meta name="source" content="${path.basename(inPath)}，${triCount} 個三角形，${pieces.length} 塊，${protos.length} 個原型"/>${CREDIT ? `
  <meta name="license" content="${CREDIT.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')}"/>` : ''}
</head>
<Scene>
<Group DEF="dayang">
`);
let bakedTris = 0, shapeCount = 0;
if (MERGE) await writeMerged(); else writeInstanced();
out.write('</Group>\n</Scene>\n</X3D>\n');
await new Promise((r) => out.end(r));

/**
 * 「輪廓擠出厚度」的形狀（栱、昂、方…）：找出正面的 2D 輪廓，給彩畫用。
 * 判斷方法：沿最短的方向（厚度）看，幾乎所有頂點都落在「前、後」兩個平面上。
 * 輪廓：後面那個平面上的三角形，只被用到一次的邊就是外框，串成一圈。
 * 座標：x = 最長方向、y = 次長方向（翻成朝上），單位公尺。回傳 null 代表不是擠出形狀。
 */
function extrusionInfo(pr) {
  const L = pr.localPts, ref = pr.ref;
  let [e1, e2, e3] = pr.axes;
  if (e2[1] < 0) e2 = e2.map((v) => -v); // 次長方向朝上（構件的「高」），華文才不會上下顛倒
  const dot = (p, e) => p[0] * e[0] + p[1] * e[1] + p[2] * e[2];
  const sv = L.map((p) => dot(p, e3));
  const smin = Math.min(...sv), smax = Math.max(...sv);
  const tol = Math.max(0.002, 0.03 * (smax - smin));
  const onMax = sv.map((v) => Math.abs(v - smax) < tol);
  const onMin = sv.map((v) => Math.abs(v - smin) < tol);
  const inPlanes = sv.filter((_, i) => onMax[i] || onMin[i]).length;
  const why = (r) => { if (process.env.DEBUG_PAINT && Math.round(pr.pca[0] * 100) === Number(process.env.DEBUG_PAINT)) console.log('  原型', pr.id, r); return null; };
  // 栱的側面可能刻了栱眼（凹進去），所以只要求 60% 的頂點在前後兩面
  if (inPlanes < L.length * 0.6) return why(`只有 ${(inPlanes / L.length * 100).toFixed(0)}% 頂點在前後兩面`);
  // 後面平面上的三角形 → 只出現一次的邊
  const edgeCount = new Map();
  for (const t of ref.tris) {
    const v = [0, 1, 2].map((j) => ref.local.get(indices[t * 3 + j]));
    if (!v.every((i) => onMax[i])) continue;
    for (let j = 0; j < 3; j++) {
      const a = v[j], b = v[(j + 1) % 3];
      const k = a < b ? `${a},${b}` : `${b},${a}`;
      edgeCount.set(k, (edgeCount.get(k) ?? 0) + 1);
    }
  }
  const adj = new Map();
  for (const [k, n] of edgeCount) {
    if (n !== 1) continue;
    const [a, b] = k.split(',').map(Number);
    (adj.get(a) ?? adj.set(a, []).get(a)).push(b);
    (adj.get(b) ?? adj.set(b, []).get(b)).push(a);
  }
  // 串成一圈一圈，取面積最大的那圈
  const seen = new Set();
  let best = null, bestArea = 0;
  for (const start of adj.keys()) {
    if (seen.has(start)) continue;
    const loop = [start];
    seen.add(start);
    let prev = -1, cur = start;
    for (;;) {
      const next = (adj.get(cur) ?? []).find((n) => n !== prev && !seen.has(n));
      if (next === undefined) break;
      loop.push(next); seen.add(next); prev = cur; cur = next;
    }
    if (loop.length < 3) continue;
    const pts = loop.map((i) => [dot(L[i], e1), dot(L[i], e2)]);
    let a = 0;
    for (let i = 0; i < pts.length; i++) { const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % pts.length]; a += x0 * y1 - x1 * y0; }
    if (Math.abs(a) > bestArea) { bestArea = Math.abs(a); best = a < 0 ? pts.reverse() : pts; } // 統一成逆時針
  }
  if (!best) return why('找不到外框');
  const xs = best.map((p) => p[0]), ys = best.map((p) => p[1]);
  const minX = Math.min(...xs), minY = Math.min(...ys);
  const w = Math.max(...xs) - minX, h = Math.max(...ys) - minY;
  // 輪廓面積要接近外框（太小代表抓錯圈，例如只抓到一個洞）
  if (bestArea < 0.3 * w * h) return why(`輪廓面積只有外框的 ${(bestArea / (w * h) * 100).toFixed(0)}%`);
  return { e1, e2, e3, minX, minY, w, h, outline: best.map(([x, y]) => [+x.toFixed(4), +y.toFixed(4)]) };
}

/**
 * 第二種找輪廓的方法：extrusionInfo 找不到時才用（有栱眼的華栱、慢栱，和下昂）。
 * extrusionInfo 看「頂點」有沒有落在正反兩面，遇到兩種情況會失敗：
 *   1. 側面刻了栱眼：凹下去 1 公分的那一面也有很多頂點，正反面的頂點就不到 60%
 *   2. 形狀不對稱：主軸分析算出的厚度方向會歪幾度，正面對不齊
 * 這裡改看「面積」和「剪影」：
 *   1. 厚度方向 = 最多面積朝向的方向（不受頂點分布影響）
 *   2. 輪廓 = 正反面投影成剪影，再描外框（凹下去的面也在剪影裡，栱眼不會變成缺口）
 * 回傳格式和 extrusionInfo 相同；不是單純的平板就回傳 null。
 */
function plateInfo(pr, beam = false) {
  const L = pr.localPts, ref = pr.ref;
  const dot = (p, e) => p[0] * e[0] + p[1] * e[1] + p[2] * e[2];
  const unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };
  const cross = (u, w) => [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
  // 每個三角形的頂點、法向量（朝哪裡）、面積
  const faces = [];
  for (const t of ref.tris) {
    const v = [0, 1, 2].map((j) => ref.local.get(indices[t * 3 + j]));
    const [a, b, c] = v.map((i) => L[i]);
    const n = cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]);
    const len = Math.hypot(...n);
    if (len) faces.push({ v, n: n.map((x) => x / len), area: len / 2 });
  }
  /** 在 guess 附近（25° 內），找「最多面積朝向它」的方向 */
  const dominant = (guess, list) => {
    let best = null, area = 0;
    for (const f of list) {
      if (Math.abs(dot(f.n, guess)) < 0.9) continue;
      let sum = 0;
      const dir = [0, 0, 0];
      for (const g of list) {
        const d = dot(g.n, f.n);
        if (Math.abs(d) < 0.9995) continue; // 差不到 2° 的才算同一個方向（正面、反面都算）
        sum += g.area;
        for (let k = 0; k < 3; k++) dir[k] += Math.sign(d) * g.n[k] * g.area;
      }
      if (sum > area) { area = sum; best = unit(dir); }
    }
    return { dir: best, area };
  };
  // ---- 1. 方向：e3 = 厚度，e2 = 構件的「高」，e1 = 長 ----
  const total = faces.reduce((s, f) => s + f.area, 0);
  let cap = dominant(pr.axes[2], faces);
  // 截面接近正方形時，主軸會歪到對角線上（差 45°），附近一個面都沒有：改用整塊面積最多的方向
  const tilted = !cap.dir;
  if (tilted) cap = faces.reduce((m, f) => { const d = dominant(f.n, faces); return d.area > m.area ? d : m; }, cap);
  if (beam) {
    // 方料（額、梁、連檐…）：正面 = 和長向垂直、比較「直立」的那一面。上面那些看面積的門檻都不用
    const long = pr.axes[0];
    cap = { dir: null, area: 0 };
    const tried = []; // 同一個方向只算一次
    for (const f of faces) {
      if (tried.some((n) => Math.abs(dot(n, f.n)) > 0.9999)) continue;
      tried.push(f.n);
      if (Math.abs(dot(f.n, long)) > 0.2 || Math.abs(f.n[1]) > 0.6) continue;
      const d = dominant(f.n, faces);
      if (d.area > cap.area) cap = d;
    }
    if (!cap.dir || cap.area < 0.12 * total) return null;
  }
  const e3 = cap.dir;
  if (!e3) return null;
  // 正反面不到總面積的 43%：不是平板（椽、額、月梁…）。飛子是 0.439，所以訂在這裡
  // 例外是小方料（8 × 7 公分）：四面差不多大，正反面只有四成；「正反面 + 上下面」佔九成以上就算（椽、額都不到八成）
  if (!beam && cap.area < 0.43 * total) {
    const upDown = dominant(pr.axes[1], faces.filter((f) => Math.abs(dot(f.n, e3)) < 0.05)).area;
    if (cap.area < 0.37 * total || cap.area + upDown < 0.9 * total) return null;
  }
  let e2 = tilted || beam ? cross(e3, pr.axes[0]) : dominant(pr.axes[1], faces.filter((f) => Math.abs(dot(f.n, e3)) < 0.1)).dir ?? pr.axes[1];
  const lean = dot(e2, e3);
  e2 = unit(e2.map((x, k) => x - lean * e3[k])); // 修成和 e3 垂直
  if (e2[1] < 0) e2 = e2.map((x) => -x);          // 朝上，華文才不會上下顛倒
  const e1 = cross(e2, e3);

  // ---- 2. 剪影：正反面的三角形投影到平面，塗在 1 公釐的格子上 ----
  const Q = L.map((p) => [dot(p, e1), dot(p, e2)]);
  const CELL = 0.001, PAD = 4;
  const range = (k) => Q.reduce(([lo, hi], q) => [Math.min(lo, q[k]), Math.max(hi, q[k])], [Infinity, -Infinity]);
  const [x0, x1] = range(0), [y0, y1] = range(1);
  const ox = x0 - PAD * CELL, oy = y0 - PAD * CELL;
  const W = Math.ceil((x1 - ox) / CELL) + PAD, H = Math.ceil((y1 - oy) / CELL) + PAD;
  let grid = new Uint8Array(W * H);
  for (const f of faces) {
    if (Math.abs(dot(f.n, e3)) < (beam ? 0.8 : 0.95)) continue;
    const t = f.v.map((i) => [(Q[i][0] - ox) / CELL, (Q[i][1] - oy) / CELL]);
    const ys = t.map((p) => p[1]);
    // 一列一列塗：找這一列和三角形三邊的交點，中間塗滿
    for (let y = Math.ceil(Math.min(...ys) - 0.5); y <= Math.max(...ys) - 0.5; y++) {
      const xs = [];
      for (let j = 0; j < 3; j++) {
        const [ax, ay] = t[j], [bx, by] = t[(j + 1) % 3];
        if ((ay > y + 0.5) !== (by > y + 0.5)) xs.push(ax + ((y + 0.5 - ay) * (bx - ax)) / (by - ay));
      }
      if (xs.length < 2) continue;
      for (let x = Math.ceil(Math.min(...xs) - 0.5); x <= Math.max(...xs) - 0.5; x++) grid[y * W + x] = 1;
    }
  }
  // 補 2 公釐以內的細縫：先往外長一格，再縮回一格
  const spread = (src, val) => {
    const d = src.slice();
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      const i = y * W + x;
      if (src[i] !== val && (src[i - 1] === val || src[i + 1] === val || src[i - W] === val || src[i + W] === val)) d[i] = val;
    }
    return d;
  };
  grid = spread(spread(grid, 1), 0);

  // ---- 3. 描外框：每個塗滿的格子，旁邊是空的那一側就是邊界；接成一圈一圈，取最大圈 ----
  const next = new Map(); // 格點 → 下一個格點（逆時針）
  const link = (xa, ya, xb, yb) => {
    const a = ya * (W + 1) + xa, b = yb * (W + 1) + xb;
    (next.get(a) ?? next.set(a, []).get(a)).push(b);
  };
  let filled = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!grid[y * W + x]) continue;
    filled++;
    if (!grid[(y - 1) * W + x]) link(x, y, x + 1, y);
    if (!grid[y * W + x + 1]) link(x + 1, y, x + 1, y + 1);
    if (!grid[(y + 1) * W + x]) link(x + 1, y + 1, x, y + 1);
    if (!grid[y * W + x - 1]) link(x, y + 1, x, y);
  }
  const silhouette = filled * CELL * CELL; // 剪影面積（平方公尺）
  // 正反面加起來應該剛好是剪影的兩倍；差很多代表面是破的，或好幾層疊在一起
  const cover = cap.area / 2 / silhouette;
  if (!beam && (cover < 0.85 || cover > 1.2)) return null;
  const areaOf = (pts) => pts.reduce((a, [x, y], i) => { const [u, v] = pts[(i + 1) % pts.length]; return a + x * v - u * y; }, 0) / 2;
  let ring = null, ringArea = 0;
  for (const start of next.keys()) while (next.get(start).length) {
    const loop = [];
    let cur = start;
    do {
      loop.push([ox + (cur % (W + 1)) * CELL, oy + Math.floor(cur / (W + 1)) * CELL]);
      cur = next.get(cur).pop();
    } while (cur !== start);
    const a = areaOf(loop);
    if (a > ringArea) { ringArea = a; ring = loop; }
  }
  if (!ring) return null;

  // ---- 4. 格子邊界是鋸齒狀的，簡化成少數幾個轉角（Douglas-Peucker：離直線不到 1.5 公釐的點拿掉） ----
  const simplify = (p) => {
    const a = p[0], b = p.at(-1), dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
    let worst = 0, k = 0;
    for (let i = 1; i < p.length - 1; i++) {
      const d = len ? Math.abs((p[i][0] - a[0]) * dy - (p[i][1] - a[1]) * dx) / len : Math.hypot(p[i][0] - a[0], p[i][1] - a[1]);
      if (d > worst) { worst = d; k = i; }
    }
    return worst > 0.0015 ? [...simplify(p.slice(0, k + 1)).slice(0, -1), ...simplify(p.slice(k))] : [a, b];
  };
  // 一圈沒有頭尾，先從離起點最遠的地方切成兩段再簡化
  const away = (p) => Math.hypot(p[0] - ring[0][0], p[1] - ring[0][1]);
  const far = ring.reduce((m, p, i) => (away(p) > away(ring[m]) ? i : m), 0);
  let pts = [...simplify(ring.slice(0, far + 1)).slice(0, -1), ...simplify([...ring.slice(far), ring[0]]).slice(0, -1)];
  // 吸附到 4 公釐內最近的真正頂點，去掉格子造成的誤差
  pts = pts.map((p) => {
    let hit = p, near = 0.004;
    for (const q of Q) { const d = Math.hypot(q[0] - p[0], q[1] - p[1]); if (d < near) { near = d; hit = q; } }
    return hit;
  });
  pts = pts.filter((p, i) => { const q = pts[(i + 1) % pts.length]; return Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-4; });
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const minX = Math.min(...xs), minY = Math.min(...ys);
  const w = Math.max(...xs) - minX, h = Math.max(...ys) - minY;
  // 輪廓不到外框的四成：不是單一構件的樣子（楔形大約四成五，所以門檻放在這裡），畫了緣道會繞錯，不畫
  if (areaOf(pts) < (beam ? 0.2 : 0.4) * w * h) return null; // 連檐到轉角會翹起來，填不滿外框
  return { capMin: beam ? 0.8 : 0.9, e1, e2, e3, minX, minY, w, h, outline: pts.map(([x, y]) => [+x.toFixed(4), +y.toFixed(4)]) };
}

/**
 * 枓之類的小方塊（尺寸門檻和 tools/dayang-groups.mjs 的「枓」規則相同，改的話兩邊一起改）。
 * 枓不是擠出形狀（下半部「欹」斜收），改成像彩畫鋪作頁一樣：前後面一張、左右面一張。
 *   1. 方向：直立面的法向量角度，用「4 倍角」平均（90° 一圈的方向才平均得起來），得到枓的方正方向 a、b
 *      （不用主軸分析：正方形的齊心枓主軸會算成斜的）
 *   2. 側面輪廓：從 a 方向看、從 b 方向看，每個高度量最寬的地方；往上取「到目前為止最寬」，
 *      這樣上面的槽口不會在輪廓上挖洞，下面的欹會留下斜收
 * 回傳 { a, b, faces: [從 a 看的輪廓, 從 b 看的輪廓] } 或 null
 */
function blockInfo(pr) {
  const [L0, M0, S0] = pr.pca;
  const ludou = L0 <= 0.52 && M0 >= L0 * 0.95 && S0 >= 0.17 && S0 <= 0.24; // 櫨枓：正方形，主軸是對角線
  // 平盤枓：沒有枓耳，比一般的枓薄（5.5～6.3 公分），但一定接近正方形；不限正方形的話，合㭼、小方塊也會混進來
  const pingpan = L0 <= 0.40 && M0 >= L0 * 0.9 && S0 >= 0.05 && S0 < 0.08;
  if (!ludou && !pingpan && !(L0 <= 0.40 && M0 >= L0 * 0.5 && S0 >= 0.08)) return null;
  const Lp = pr.localPts, ref = pr.ref;
  let c4 = 0, s4 = 0;
  for (const t of ref.tris) {
    const [A, B, C] = [0, 1, 2].map((j) => Lp[ref.local.get(indices[t * 3 + j])]);
    const u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], w = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const len = Math.hypot(...n);
    if (!len || Math.hypot(n[0], n[2]) / len < 0.7) continue; // 只看直立的面
    const th = Math.atan2(n[2], n[0]);
    c4 += (len / 2) * Math.cos(4 * th);
    s4 += (len / 2) * Math.sin(4 * th);
  }
  const th0 = Math.atan2(s4, c4) / 4;
  const a = [Math.cos(th0), 0, Math.sin(th0)], b = [-Math.sin(th0), 0, Math.cos(th0)];
  const dot = (p, e) => p[0] * e[0] + p[1] * e[1] + p[2] * e[2];
  // 從某個方向看過去的輪廓：橫軸 = axis，縱軸 = 高度（y）
  const profile = (axis) => {
    const xs = Lp.map((p) => dot(p, axis));
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
    const level = new Map(); // 高度（公釐）→ 這個高度最寬的半寬
    Lp.forEach((p, i) => {
      const k = Math.round(p[1] * 1000);
      level.set(k, Math.max(level.get(k) ?? 0, Math.abs(xs[i] - cx)));
    });
    let env = 0;
    const rows = [...level.keys()].sort((x, y) => x - y).map((k) => { env = Math.max(env, level.get(k)); return [k / 1000, env]; });
    const right = rows.map(([y, hw]) => [cx + hw, y]);
    const left = rows.slice().reverse().map(([y, hw]) => [cx - hw, y]);
    const outline = [...right, ...left].filter((p, i, arr) => i === 0 || p[0] !== arr[i - 1][0] || p[1] !== arr[i - 1][1]);
    const ox = outline.map((p) => p[0]), oy = outline.map((p) => p[1]);
    const minX = Math.min(...ox), minY = Math.min(...oy);
    return { minX, minY, w: Math.max(...ox) - minX, h: Math.max(...oy) - minY, outline: outline.map(([x, y]) => [+x.toFixed(4), +y.toFixed(4)]) };
  };
  // 面朝 a 的面（前後）：從 a 方向看，橫軸是 b；面朝 b 的面（左右）：橫軸是 a
  return { a, b, faces: [profile(b), profile(a)] };
}

/**
 * 圓料（椽、槫、蜀柱、寶瓶）：八角柱或圓柱。
 * 怎麼和方料分開：看繞著長軸一圈的面朝哪些方向。方料只有兩組互相垂直的方向；八角、圓的各方向平均。
 *   把每個面的角度乘 4 再平均：方料的四面乘 4 之後是同一個角度（加起來很大），八角的會互相抵銷（接近 0）。
 * 貼圖座標：u = 繞一圈的角度；v 的下面 3/4 = 身（從一頭到另一頭），上面 1/4 = 兩端的「頭」（椽頭要畫蓮華、明珠）。
 * 回傳 { e1, s0, len, r, off: 頂點 → 離軸座標, th0 } 或 null
 */
function rodInfo(pr) {
  const L = pr.localPts, ref = pr.ref, e1 = pr.axes[0];
  const dot = (p, e) => p[0] * e[0] + p[1] * e[1] + p[2] * e[2];
  const cross = (u, w) => [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
  const [l, m, s] = pr.pca;
  if (l < 2 * m || m > 0.4) return null; // 要細長
  if (m > 1.7 * s && l > 5) return null; // 十幾公尺、三角形截面的連檐，不是圓料
  let a = cross(Math.abs(e1[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], e1);
  const al = Math.hypot(...a);
  a = a.map((v) => v / al);
  const b = cross(e1, a);
  let c4 = 0, s4 = 0, side = 0;
  for (const t of ref.tris) {
    const [A, B, C] = [0, 1, 2].map((j) => L[ref.local.get(indices[t * 3 + j])]);
    const n = cross(B.map((v, k) => v - A[k]), C.map((v, k) => v - A[k])), len = Math.hypot(...n);
    if (!len || Math.abs(dot(n, e1)) / len > 0.6) continue; // 兩端的面不看
    const th = Math.atan2(dot(n, b), dot(n, a));
    c4 += len * Math.cos(4 * th); s4 += len * Math.sin(4 * th); side += len;
  }
  if (!side || Math.hypot(c4, s4) / side > 0.35) return null; // 方料
  const S = L.map((p) => dot(p, e1)), s0 = Math.min(...S), len = Math.max(...S) - s0;
  /** 一群頂點的截面：中心、寬 */
  const section = (ps) => {
    const [x, y] = [a, b].map((e) => { const v = ps.map((p) => dot(p, e)); return [Math.min(...v), Math.max(...v)]; });
    return { c: [(x[0] + x[1]) / 2, (y[0] + y[1]) / 2], w: x[1] - x[0], h: y[1] - y[0] };
  };
  const round = (q) => Math.max(q.w, q.h) <= 1.7 * Math.min(q.w, q.h);
  let secs = [section(L)];
  if (!round(secs[0])) {
    // 屋脊兩側的一對椽連成「人字形」，中間折了一次，整根的外框就變寬：
    // 頂點只會在頭、中、尾三處，三處各量一次中心
    const part = [0, 1, 2].map((q) => L.filter((_, i) => Math.round(2 * (S[i] - s0) / len) === q));
    if (part.some((ps) => ps.length < 6)) return null;
    secs = part.map(section);
    if (!secs.every(round)) return null;
  }
  const r = Math.max(...secs.flatMap((q) => [q.w, q.h])) / 2;
  /** 離軸的 (a, b) 座標；折的那種用最近一段的中心 */
  const off = (p) => {
    const { c } = secs[secs.length === 1 ? 0 : Math.round(2 * (dot(p, e1) - s0) / len)];
    return [dot(p, a) - c[0], dot(p, b) - c[1]];
  };
  // 接縫放在離軸最遠的那個頂點的角度（八角柱的稜上），才不會切在面的中間
  const far = L.map(off).reduce((x, q) => (Math.hypot(...q) > Math.hypot(...x) ? q : x));
  return { e1, s0, len, r, off, th0: Math.atan2(far[1], far[0]) };
}

/**
 * 柱子（尺寸門檻和 tools/dayang-groups.mjs 的「柱」規則相近，改的話兩邊一起看）：
 *   直立、很長、柱身的橫剖面接近圓（每個高度，側面頂點到中心的距離都差不多）。
 * 大樣的柱子底下黏著櫍（往外張開的柱脚座），有些柱頂還黏著別的構件，所以：
 *   柱身半徑 rb：取中段（20%～80% 高）每層最大半徑的中位數
 *   圓度只檢查櫍以上、90% 高以下這段
 *   櫍高 zhiH：由下往上，半徑第一次縮到 rb 的 1.08 倍以內的高度
 * 貼圖座標用「圓柱攤開」：u = 繞中心的角度（一圈 0～1），v = 高度（柱脚 0、柱頂 1）。
 *   像把一張紙捲成筒包住柱子，紙的寬 = 圓周長、高 = 柱高。
 * 接縫（u 從 1 跳回 0 的地方）放在某一排頂點的角度上，跨接縫的三角形把 u≈0 的頂點改用 u=1。
 * 回傳 { cx, cz, ymin, h, rb, zhiH, th0 } 或 null
 */
function columnInfo(pr) {
  const Lp = pr.localPts;
  const ys = Lp.map((p) => p[1]);
  const ymin = Math.min(...ys), ymax = Math.max(...ys), h = ymax - ymin;
  if (h < 2.0) return null;
  // 只看中段（30%～70% 高）找柱軸：有些柱子柱頂黏著櫨枓和往內伸的栱（整塊外框很寬），
  // 但中段只有柱身，用中段的外框中心當柱軸才不會偏
  const midPts = Lp.filter((p) => p[1] - ymin >= 0.3 * h && p[1] - ymin <= 0.7 * h);
  if (midPts.length < 8) return null;
  const xs = midPts.map((p) => p[0]), zs = midPts.map((p) => p[2]);
  const wx = Math.max(...xs) - Math.min(...xs), wz = Math.max(...zs) - Math.min(...zs);
  if (Math.max(wx, wz) > 1.0 || Math.min(wx, wz) < 0.2 || Math.min(wx, wz) < 0.85 * Math.max(wx, wz)) return null;
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cz = (Math.min(...zs) + Math.max(...zs)) / 2;
  const rr = Lp.map((p) => Math.hypot(p[0] - cx, p[2] - cz));
  // 每層（1 公分一層）的最大半徑
  const hiAt = new Map();
  Lp.forEach((p, i) => { const k = Math.round((p[1] - ymin) * 100); hiAt.set(k, Math.max(hiAt.get(k) ?? 0, rr[i])); });
  const rows = [...hiAt.entries()].sort((x, y) => x[0] - y[0]); // [高度 cm, 最大半徑]
  const mid = rows.filter(([k]) => k >= 20 * h && k <= 75 * h).map(([, v]) => v).sort((x, y) => x - y);
  if (!mid.length) return null;
  const rb = mid[mid.length >> 1];
  const zhiRow = rows.find(([k, v]) => k < 50 * h && v <= rb * 1.08);
  const zhiH = zhiRow ? zhiRow[0] / 100 : 0;
  // 柱頂：從半高往上，半徑一直沒超過柱身 1.15 倍的最後一層（再上去就是黏在柱頂的構件）
  let top = 0;
  for (const [k, v] of rows) {
    if (k < 50 * h) continue;
    if (v > rb * 1.15) break;
    top = k / 100;
  }
  // 圓度：櫍以上、90% 高以下，每層 最近 / 最遠（只看離軸夠遠的側面頂點，不看柱頂柱底的中心點）
  const level = new Map();
  Lp.forEach((p, i) => {
    const y = p[1] - ymin;
    if (rr[i] < 0.5 * rb || y < zhiH || y > 0.9 * top) return;
    const k = Math.round(y * 100);
    const [lo, hi] = level.get(k) ?? [Infinity, 0];
    level.set(k, [Math.min(lo, rr[i]), Math.max(hi, rr[i])]);
  });
  let worst = 1;
  for (const [lo, hi] of level.values()) worst = Math.min(worst, lo / hi);
  if (process.env.DEBUG_COL) {
    console.log(`  柱? 原型 ${pr.id}：高 ${(h * 100).toFixed(1)} cm（柱頂 ${(top * 100).toFixed(1)}）、柱身半徑 ${(rb * 100).toFixed(1)} cm、`
      + `櫍高 ${(zhiH * 100).toFixed(0)} cm、柱身最差圓度 ${worst.toFixed(3)}`);
  }
  if (worst < 0.85) return null; // 不夠圓（可能是方柱）
  // 接縫：放在柱身某個頂點的角度
  let iSeam = -1;
  Lp.forEach((p, i) => { const y = p[1] - ymin; if (y > zhiH && y < 0.9 * top && rr[i] <= 1.15 * rb && (iSeam < 0 || rr[i] > rr[iSeam])) iSeam = i; });
  const th0 = Math.atan2(Lp[iSeam][2] - cz, Lp[iSeam][0] - cx);
  // h 回傳「柱頂」高度：貼圖只畫到柱頂，柱頂以上黏著的構件整塊用柱頭色
  return { cx, cz, ymin, h: top, rb, zhiH, th0 };
}

/**
 * 合併模式：
 *   1. 每個原型先各自簡化（同款的簡化結果一樣，不會這塊瓦和那塊瓦長得不同）
 *   2. 把它的每一份複本照擺放位置算出世界座標，烘進同一個網格
 *   3. 網格超過 65000 個頂點就切成下一個 Shape（x3dom 用 16 位元索引比較穩）
 * 同一個原型的各個 Shape 共用 Appearance（DEF a編號），材質 DEF m編號 → 點選時一樣能「同款一起換色」。
 */
async function writeMerged() {
  await MeshoptSimplifier.ready;
  const byProto = protos.map(() => []);
  for (const pc of pieces) byProto[pc.proto].push(pc);
  const MAXV = 65000;
  const MAX_TEX_TRIS = 16000;
  for (const pr of protos) {
    // 原型的局部網格
    const ref = pr.ref;
    const pos = new Float32Array(pr.localPts.flat());
    let idx = new Uint32Array(ref.tris.length * 3);
    ref.tris.forEach((t, i) => { for (let j = 0; j < 3; j++) idx[i * 3 + j] = ref.local.get(indices[t * 3 + j]); });
    // 簡化：目標 = 原本的 RATIO 成，但至少留 12 個三角形。
    // 誤差上限（meshoptimizer 用「佔這塊大小的比例」表示）：
    //   小零件（瓦、小枓）數量多、離遠了也看不出差別 → 放寬到 15%
    //   大構件 → 固定 1 公分（用比例的話，5 公尺的台階 3% 就是 15 公分，階梯會被壓成斜坡）
    const target = Math.max(36, Math.round((idx.length / 3) * RATIO) * 3);
    const extent = Math.max(...pr.ref.max.map((v, a) => v - pr.ref.min[a]));
    const maxErr = ERR ? ERR / extent : idx.length / 3 <= 100 ? 0.15 : Math.min(0.03, 0.01 / extent);
    if (target < idx.length) {
      const [simp] = MeshoptSimplifier.simplify(idx, pos, 3, target, maxErr, []);
      if (simp.length >= 3) idx = simp;
    }
    // 拿掉沒用到的頂點
    const remap = new Map();
    const used = [];
    for (const v of idx) if (!remap.has(v)) { remap.set(v, used.length); used.push(v); }
    const L = used.map((v) => [pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]]);
    const T = Array.from(idx, (v) => remap.get(v));

    // 彩畫用的貼圖座標（UV），兩種形狀：
    //   枓之類的方塊（blk）：貼圖左半給前後面、右半給左右面，頂面底面用側面色
    //   擠出形狀（ex）：每個頂點投影到正面；正面、背面用投影 UV，側面全部指向 SIDE_UV
    const dot = (p, e) => p[0] * e[0] + p[1] * e[1] + p[2] * e[2];
    const col = columnInfo(pr);
    const blk = col ? null : blockInfo(pr);
    let ex = col || blk ? null : extrusionInfo(pr) ?? plateInfo(pr); // 第一種方法找不到，才用第二種
    const rod = col || blk || ex ? null : rodInfo(pr);                 // 再來看是不是圓料（椽、槫、蜀柱）
    // 最後是方料（額、梁、連檐）。太短、太大片的（台基、牆）不試
    if (!col && !blk && !ex && !rod && pr.pca[0] > 3 * pr.pca[1] && pr.pca[1] < 0.8) ex = plateInfo(pr, true);
    pr.paintRod = rod;
    pr.paint = ex;
    pr.paint4 = blk;
    pr.paintCol = col;
    let uvPoints = null, triUV = null;
    if (col) {
      // 圓柱攤開：u = 角度（從接縫起算，一圈 0～1）、v = 高度
      const n0 = L.length;
      const us = L.map((p) => {
        const a = Math.atan2(p[2] - col.cz, p[0] - col.cx) - col.th0;
        return (((a % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) / (2 * Math.PI);
      });
      const vOf = (p) => fmt((p[1] - col.ymin) / col.h, 4);
      uvPoints = [
        ...L.map((p, i) => `${fmt(us[i], 4)} ${vOf(p)}`),
        // 第二份：給跨接縫的三角形用，u 小的那一側改成 +1（貼圖不重複，超過 1 會停在最右邊那一欄）
        ...L.map((p, i) => `${fmt(us[i] < 0.5 ? us[i] + 1 : us[i], 4)} ${vOf(p)}`),
        SIDE_UV,
        '0.5 0.998', // 柱頭色：柱頂黏著的其他構件整塊用這一點的顏色
      ];
      // 柱頂黏著的構件：上半段、離軸超過柱身半徑 1.3 倍的頂點
      //   柱頂以上，或上半段離軸超過柱身半徑 1.3 倍的頂點
      const stub = L.map((p) => p[1] - col.ymin > col.h + 0.005
        || (p[1] - col.ymin > col.h / 2 && Math.hypot(p[0] - col.cx, p[2] - col.cz) > 1.3 * col.rb));
      triUV = [];
      for (let i = 0; i < T.length; i += 3) {
        const [p0, p1, p2] = [L[T[i]], L[T[i + 1]], L[T[i + 2]]];
        const u = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]], w = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]];
        const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
        const len = Math.hypot(...n) || 1;
        const tu = [us[T[i]], us[T[i + 1]], us[T[i + 2]]];
        if (stub[T[i]] || stub[T[i + 1]] || stub[T[i + 2]]) triUV.push([2 * n0 + 1, 2 * n0 + 1, 2 * n0 + 1]);
        else if (Math.abs(n[1]) / len > 0.9) triUV.push([2 * n0, 2 * n0, 2 * n0]);                  // 柱頂、柱底（看不到）
        else if (Math.max(...tu) - Math.min(...tu) > 0.5) triUV.push([n0 + T[i], n0 + T[i + 1], n0 + T[i + 2]]); // 跨接縫
        else triUV.push([T[i], T[i + 1], T[i + 2]]);
      }
    }
    if (blk) {
      const [fa, fb] = blk.faces;
      const n0 = L.length;
      uvPoints = [
        ...L.map((p) => `${fmt(0.5 * (dot(p, blk.b) - fa.minX) / fa.w, 4)} ${fmt((p[1] - fa.minY) / fa.h, 4)}`),
        ...L.map((p) => `${fmt(0.5 + 0.5 * (dot(p, blk.a) - fb.minX) / fb.w, 4)} ${fmt((p[1] - fb.minY) / fb.h, 4)}`),
        SIDE_UV,
      ];
      triUV = [];
      for (let i = 0; i < T.length; i += 3) {
        const [p0, p1, p2] = [L[T[i]], L[T[i + 1]], L[T[i + 2]]];
        const u = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]], w = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]];
        const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
        const len = Math.hypot(...n) || 1;
        if (Math.abs(n[1]) / len > 0.9) triUV.push([2 * n0, 2 * n0, 2 * n0]);              // 頂面、底面
        else if (Math.abs(dot(n, blk.a)) >= Math.abs(dot(n, blk.b))) triUV.push([T[i], T[i + 1], T[i + 2]]); // 前後面
        else triUV.push([n0 + T[i], n0 + T[i + 1], n0 + T[i + 2]]);                        // 左右面
      }
    }
    if (rod) {
      const n0 = L.length, TAU = 2 * Math.PI;
      const ab = L.map(rod.off);
      const us = ab.map(([x, y]) => { const u = (((Math.atan2(y, x) - rod.th0) % TAU) + TAU) % TAU / TAU; return u > 0.9999 ? 0 : u; });
      const vs = L.map((p) => 0.002 + 0.746 * (dot(p, rod.e1) - rod.s0) / rod.len);
      uvPoints = [
        ...us.map((u, i) => `${fmt(u, 4)} ${fmt(vs[i], 4)}`),                    // 身
        ...us.map((u, i) => `${fmt(u < 0.5 ? u + 1 : u, 4)} ${fmt(vs[i], 4)}`),  // 身，跨接縫的三角形用
        ...ab.map(([x, y]) => `${fmt(0.5 + 0.49 * x / rod.r, 4)} ${fmt(0.875 + 0.12 * y / rod.r, 4)}`), // 頭
      ];
      triUV = [];
      for (let i = 0; i < T.length; i += 3) {
        const v = [T[i], T[i + 1], T[i + 2]], [p0, p1, p2] = v.map((k) => L[k]);
        const u = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]], w = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]];
        const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
        const tu = v.map((k) => us[k]);
        if (Math.abs(dot(n, rod.e1)) / (Math.hypot(...n) || 1) > 0.6) triUV.push(v.map((k) => 2 * n0 + k));
        else if (Math.max(...tu) - Math.min(...tu) > 0.5) triUV.push(v.map((k) => n0 + k));
        else triUV.push(v);
      }
    }
    if (ex) {
      uvPoints = L.map((p) => `${fmt((dot(p, ex.e1) - ex.minX) / ex.w, 4)} ${fmt((dot(p, ex.e2) - ex.minY) / ex.h, 4)}`);
      uvPoints.push(SIDE_UV);
      const side = L.length;
      triUV = [];
      for (let i = 0; i < T.length; i += 3) {
        const [a, b, c] = [L[T[i]], L[T[i + 1]], L[T[i + 2]]];
        const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
        const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
        const len = Math.hypot(...n) || 1;
        const cap = Math.abs(dot(n, ex.e3)) / len > (ex.capMin ?? 0.9); // 法向量和厚度方向平行 = 正面或背面
        triUV.push(cap ? [T[i], T[i + 1], T[i + 2]] : [side, side, side]);
      }
    }

    // 烘進世界座標
    let first = true;
    let pts = [], tri = [], tuv = [];
    const flush = () => {
      if (!tri.length) return;
      const tex = triUV ? `<ImageTexture DEF="t${pr.id}" repeatS="false" repeatT="false" url='"${BASE_TEX}"'/>` : '';
      const app = first
        ? `<Appearance DEF="a${pr.id}"><Material DEF="m${pr.id}" diffuseColor="0.58 0.47 0.38" specularColor="0.08 0.08 0.08"/>${tex}</Appearance>`
        : `<Appearance USE="a${pr.id}"/>`;
      // 貼圖座標：同一個原型的每個 Shape 共用一份（DEF/USE），只有原型那麼小
      const uv = triUV
        ? ` texCoordIndex="${tuv.join(' ')}"`
        : '';
      const uvNode = triUV ? (first ? `<TextureCoordinate DEF="uv${pr.id}" point="${uvPoints.join(' ')}"/>` : `<TextureCoordinate USE="uv${pr.id}"/>`) : '';
      out.write(`<Shape>${app}<IndexedFaceSet solid="false" creaseAngle="0" coordIndex="${tri.join(' ')}"${uv}><Coordinate point="${pts.join(' ')}"/>${uvNode}</IndexedFaceSet></Shape>\n`);
      first = false; shapeCount++;
      pts = []; tri = []; tuv = [];
    };
    for (const pc of byProto[pr.id]) {
      // 有貼圖的 Shape 也限制三角形數：texCoordIndex 太長時 x3dom 會「呼叫堆疊溢位」（實測一個 Shape 十幾萬個索引就壞）
      if (pts.length + L.length > MAXV || (triUV && (tri.length + T.length / 3) > MAX_TEX_TRIS)) flush();
      const base = pts.length;
      const Rm = pc.rotation ? axisAngleToMatrix(pc.rotation) : [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
      for (const p0 of L) {
        const q = pc.mirror ? [-p0[0], p0[1], p0[2]] : p0;
        pts.push([0, 1, 2].map((k) => fmt(Rm[k][0] * q[0] + Rm[k][1] * q[1] + Rm[k][2] * q[2] + pc.translation[k], 3)).join(' '));
      }
      for (let i = 0; i < T.length; i += 3) {
        // 鏡射會讓三角形的繞行方向反過來，交換兩個頂點改回來（法向量才會朝外）；貼圖座標跟著交換
        if (pc.mirror) tri.push(`${base + T[i]} ${base + T[i + 2]} ${base + T[i + 1]} -1`);
        else tri.push(`${base + T[i]} ${base + T[i + 1]} ${base + T[i + 2]} -1`);
        if (triUV) {
          const [a, b, c] = triUV[i / 3];
          tuv.push(pc.mirror ? `${a} ${c} ${b} -1` : `${a} ${b} ${c} -1`);
        }
      }
      bakedTris += T.length / 3;
    }
    flush();
  }
  log(`合併模式：簡化比例 ${RATIO}，畫出 ${bakedTris.toLocaleString()} 個三角形、${shapeCount} 個 Shape；` +
    `可上彩畫：擠出形狀 ${protos.filter((p) => p.paint).length} 個原型、枓之類的方塊 ${protos.filter((p) => p.paint4).length} 個原型、柱 ${protos.filter((p) => p.paintCol).length} 個原型、圓料 ${protos.filter((p) => p.paintRod).length} 個原型`);
}

function writeInstanced() {
const written = new Set();
for (const pc of pieces) {
  const tr = `translation="${pc.translation.map((v) => fmt(v)).join(' ')}"`;
  const rot = (pc.rotation ? ` rotation="${pc.rotation.map((v) => fmt(v, 6)).join(' ')}"` : '') +
    (pc.mirror ? ' scale="-1 1 1"' : '');
  let shape;
  if (written.has(pc.proto)) {
    shape = `<Shape USE="s${pc.proto}"/>`;
  } else {
    // 第一次出現：寫出原型的形狀（局部座標 = 代表塊的座標 - 中心）
    written.add(pc.proto);
    const pr = protos[pc.proto], ref = pr.ref, c = pr.center;
    const pts = ref.verts.map((v) => [0, 1, 2].map((a) => fmt(P[v * 3 + a] - c[a])).join(' '));
    const idx = ref.tris.map((t) => `${ref.local.get(indices[t * 3])} ${ref.local.get(indices[t * 3 + 1])} ${ref.local.get(indices[t * 3 + 2])} -1`);
    // 每個原型有自己的材質（DEF m編號），之後可以「同款一起換色」
    shape = `<Shape DEF="s${pc.proto}"><Appearance><Material DEF="m${pc.proto}" diffuseColor="0.58 0.47 0.38" specularColor="0.08 0.08 0.08"/></Appearance>` +
      `<IndexedFaceSet solid="false" creaseAngle="0" coordIndex="${idx.join(' ')}"><Coordinate point="${pts.join(' ')}"/></IndexedFaceSet></Shape>`;
  }
  out.write(`<Transform ${tr}${rot}>${shape}</Transform>\n`);
  bakedTris += protos[pc.proto].ref.tris.length;
  shapeCount++;
}
}

// ---------- 7. 寫出 JSON：點選時用包圍盒查是哪一塊 ----------
const r3 = (v) => +v.toFixed(3);
const meta = {
  source: path.basename(inPath),
  originalTriangles: triCount,
  uniqueTriangles: uniqueTris,
  mode: MERGE ? 'merged' : 'instanced',
  triangles: bakedTris, // 畫面上實際畫的三角形數
  shapes: shapeCount,
  size: sizeM.map(r3),
  floorY: r3(floorY),
  // 原型：三角形數、包圍盒三邊（公尺，排序後）、出現次數
  protos: protos.map((p) => ({
    tris: p.ref.tris.length,
    size: p.ref.max.map((v, a) => v - p.ref.min[a]).sort((a, b) => a - b).map(r3),
    count: p.count,
    family: p.family,
    pca: p.pca.map(r3), // 主軸方向的三個長度（公尺，由長到短）
    // 擠出形狀才有：正面輪廓（公尺，x = 長、y = 高），漫遊頁用它畫彩畫
    ...(p.paint ? { paint: { outline: p.paint.outline, size: [r3(p.paint.w), r3(p.paint.h)] } } : {}),
    // 枓之類的方塊才有：前後面、左右面的側面輪廓（貼圖左半、右半）
    ...(p.paint4 ? { paint4: p.paint4.faces.map((f) => ({ outline: f.outline, size: [r3(f.w), r3(f.h)] })) } : {}),
    // 圓料：圓周長、長度（公尺），walk.js 換成分°交給 paintRod
    ...(p.paintRod ? { paintRod: { size: [r3(2 * Math.PI * p.paintRod.r), r3(p.paintRod.len)] } } : {}),
    // 柱：柱身圓周長、柱高、櫍高（公尺），walk.js 換成分°交給 paintColumn
    ...(p.paintCol ? { paintCol: { size: [r3(2 * Math.PI * p.paintCol.rb), r3(p.paintCol.h)], zhi: r3(p.paintCol.zhiH) } } : {}),
    area: +p.area.toFixed(4),
  })),
  // 每一塊：[原型編號, minX, minY, minZ, maxX, maxY, maxZ]（公尺，X3D 座標）
  // 輸入是 .x3d 時，最後多一個數字：屬於哪一份元件（comps 的索引）
  parts: pieces.map((pc) => [pc.proto, ...pc.min.map(r3), ...pc.max.map(r3), ...(input.comps ? [pc.comp] : [])]),
  ...(input.comps ? { comps: input.comps } : {}),
  ...(CREDIT ? { credit: CREDIT } : {}),
  note: MERGE ? '第 0 層：拆件，同款合併成一個網格（已簡化），還沒有構件名稱' : '第 0 層：拆件 + 實例化，還沒有構件名稱',
};
fs.writeFileSync(outPath.replace(/\.x3d$/, '.json'), JSON.stringify(meta));
log(`完成：${outPath}（${(fs.statSync(outPath).size / 1e6).toFixed(1)} MB），` +
  `JSON ${(fs.statSync(outPath.replace(/\.x3d$/, '.json')).size / 1e6).toFixed(1)} MB`);
