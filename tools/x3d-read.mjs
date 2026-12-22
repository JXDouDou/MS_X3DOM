// =============================================================
// 讀教授網站的 X3D 模型（skp2x3d.py 轉出來的），攤平成三角形清單
// -------------------------------------------------------------
// 給 stl-to-x3d-inst.mjs 用：輸入是 .x3d 時改走這裡，後面的步驟和 STL 完全相同。
//
// 這種 X3D 比 STL 多了「元件」的資訊：
//   <Shape DEF="c701">…形狀…</Shape>   第一次出現，寫出形狀
//   <Shape USE="c701"/>                 之後只引用，外面的 <Transform> 決定擺在哪裡
//   （像 C++ 裡很多個指標指向同一個物件）
// 所以每個三角形都知道自己屬於哪個元件；STL 沒有這個資訊。
//
// 只支援這種檔案用到的語法：Transform（平移、旋轉、縮放）、Shape DEF/USE、IndexedFaceSet、Coordinate。
// =============================================================
import fs from 'node:fs';

const nums = (s) => s.trim().split(/[\s,]+/).map(Number);
const attr = (text, name) => text.match(new RegExp(`(?:^|\\s)${name}="([^"]*)"`))?.[1] ?? null;

/** 3×4 矩陣相乘（左邊 3×3 是旋轉和縮放，最右一欄是平移） */
function mul(A, B) {
  return A.map((r) => [0, 1, 2, 3].map((j) => r[0] * B[0][j] + r[1] * B[1][j] + r[2] * B[2][j] + (j === 3 ? r[3] : 0)));
}
/** <Transform> 的屬性 → 矩陣（X3D 規定的順序：先縮放、再旋轉、再平移） */
function toMatrix(text) {
  for (const bad of ['center', 'scaleOrientation']) if (attr(text, bad)) throw new Error(`還不支援 Transform 的 ${bad}`);
  const t = nums(attr(text, 'translation') ?? '0 0 0');
  const k = nums(attr(text, 'scale') ?? '1 1 1');
  let [x, y, z, a] = nums(attr(text, 'rotation') ?? '0 0 1 0');
  const len = Math.hypot(x, y, z) || 1;
  x /= len; y /= len; z /= len;
  const c = Math.cos(a), s = Math.sin(a), v = 1 - c;
  const R = [
    [v * x * x + c, v * x * y - s * z, v * x * z + s * y],
    [v * x * y + s * z, v * y * y + c, v * y * z - s * x],
    [v * x * z - s * y, v * y * z + s * x, v * z * z + c],
  ];
  return R.map((r, i) => [r[0] * k[0], r[1] * k[1], r[2] * k[2], t[i]]);
}

/**
 * 回傳的格式和讀 STL 一樣：raw（頂點座標，公分、Z 朝上）、indices（三角形的頂點編號），
 * 另外多了 triComp（每個三角形屬於哪一份元件）和 comps（每一份元件的 DEF 名稱）。
 */
export function readX3d(file) {
  const text = fs.readFileSync(file, 'utf8');
  const geo = new Map(); // DEF 名稱 → { pts, tris }
  const placed = [];     // 每一份擺放：{ def, M }
  const stack = [[[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]]]; // 目前所在 Transform 的矩陣，巢狀就往上疊
  let cur = null, anon = 0;
  for (const m of text.matchAll(/<(\/?)([A-Za-z]\w*)((?:[^>"]|"[^"]*")*)>/g)) {
    const [, close, tag, body] = m;
    const selfClose = body.endsWith('/');
    if (tag === 'Transform') {
      if (close) stack.pop();
      else if (!selfClose) stack.push(mul(stack.at(-1), toMatrix(body)));
    } else if (tag === 'Shape' && !close) {
      const use = attr(body, 'USE');
      const def = use ?? attr(body, 'DEF') ?? `rest${anon++}`; // 沒有名稱的：不屬於任何元件的零散構件
      if (!use) geo.set(def, cur = { pts: null, tris: null });
      placed.push({ def, M: stack.at(-1) });
    } else if (tag === 'IndexedFaceSet' && !close) {
      // coordIndex：每個面的頂點編號，用 -1 隔開；超過三個頂點的面切成扇形三角形
      const tris = [];
      let face = [];
      for (const i of nums(attr(body, 'coordIndex'))) {
        if (i >= 0) { face.push(i); continue; }
        for (let k = 1; k + 1 < face.length; k++) tris.push(face[0], face[k], face[k + 1]);
        face = [];
      }
      cur.tris = tris;
    } else if (tag === 'Coordinate' && !close) {
      cur.pts = nums(attr(body, 'point'));
    }
  }

  // 每個元件內，位置相同的頂點合併成一個（之後才知道哪些三角形相連）。
  // 不同元件的頂點「不」合併：這樣相鄰的兩組鋪作不會黏成一塊。
  for (const g of geo.values()) {
    const seen = new Map(), remap = [], uniq = [];
    for (let i = 0; i < g.pts.length; i += 3) {
      const key = `${Math.round(g.pts[i] * 100)},${Math.round(g.pts[i + 1] * 100)},${Math.round(g.pts[i + 2] * 100)}`;
      if (!seen.has(key)) { seen.set(key, uniq.length / 3); uniq.push(g.pts[i], g.pts[i + 1], g.pts[i + 2]); }
      remap.push(seen.get(key));
    }
    g.pts = uniq;
    g.tris = g.tris.map((i) => remap[i]);
  }

  // 同一個元件、同樣的位置放了兩份（SketchUp 裡重複貼上）→ 只留一份，不然兩份會重疊
  const used = new Set();
  const unique = placed.filter(({ def, M }) => {
    const key = `${def}|${M.flat().map((v) => v.toFixed(4)).join(',')}`;
    return !used.has(key) && used.add(key);
  });

  const triCount = unique.reduce((s, p) => s + geo.get(p.def).tris.length / 3, 0);
  const vertCount = unique.reduce((s, p) => s + geo.get(p.def).pts.length / 3, 0);
  const raw = new Float64Array(vertCount * 3), indices = new Uint32Array(triCount * 3), triComp = new Uint32Array(triCount);
  let v0 = 0, t0 = 0;
  unique.forEach(({ def, M }, comp) => {
    const { pts, tris } = geo.get(def);
    const n = pts.length / 3;
    for (let i = 0; i < n; i++) {
      const [x, y, z] = M.map((r) => r[0] * pts[i * 3] + r[1] * pts[i * 3 + 1] + r[2] * pts[i * 3 + 2] + r[3]);
      // 檔案外層的 Transform 已經換成公尺、Y 朝上；轉回和 STL 相同的公分、Z 朝上
      raw[(v0 + i) * 3] = x * 100; raw[(v0 + i) * 3 + 1] = -z * 100; raw[(v0 + i) * 3 + 2] = y * 100;
    }
    for (let i = 0; i < tris.length; i++) indices[t0 * 3 + i] = v0 + tris[i];
    triComp.fill(comp, t0, t0 + tris.length / 3);
    v0 += n; t0 += tris.length / 3;
  });
  return { triCount, vertCount, raw, indices, triComp, comps: unique.map((p) => p.def), dropped: placed.length - unique.length };
}
