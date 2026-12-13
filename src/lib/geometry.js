// =============================================================
// 幾何產生器（純函式，不碰網頁 DOM）
// -------------------------------------------------------------
// 這裡只做「算頂點」：輸入尺寸 → 輸出 { points, faces }。
//   points：頂點座標陣列，例如 [[0,0,0], [1,0,0], ...]
//   faces ：每個面是一串頂點編號，例如 [[0,1,2,3], ...]
// 因為不碰 DOM，之後也能用 Node.js 跑同一份程式，批次輸出 X3D 檔。
//
// 座標約定：Y 軸朝上；單位由呼叫的人決定（本專案用「分°」）。
// 面的頂點順序：從物體「外面」看是逆時針（這樣算出來的法向量朝外，打光才正確）。
//
// 貼圖座標（UV，可有可無）：
//   uvs    ：貼圖座標陣列，例如 [[0,0], [1,0], [1,1], [0,1]]（(0,0) = 圖片左下角）
//   uvFaces：和 faces 一一對應，但編號指向 uvs。
//            例：faces[2] = [4, 7, 6, 5]、uvFaces[2] = [8, 9, 10, 11]
//            → 頂點 4 用 uvs[8]、頂點 7 用 uvs[9]……
//   為什麼不直接「一個頂點一組 UV」？因為同一個頂點在不同面上可能要對到圖的不同位置
//   （例如圓柱的接縫：同一個點，左邊的面要 u=1，右邊的面要 u=0）。
//   分開編號，頂點就能繼續共用，平滑著色不會在接縫斷掉。
// =============================================================

/**
 * 四角台（上下兩個長方形，側面是梯形）。上下一樣大時就是長方體。
 * 底面在 y=0、頂面在 y=h，水平方向置中。
 * @param {number} w0 底面 X 方向長度
 * @param {number} d0 底面 Z 方向長度
 * @param {number} w1 頂面 X 方向長度
 * @param {number} d1 頂面 Z 方向長度
 * @param {number} h  高度
 */
export function frustum(w0, d0, w1, d1, h) {
  const a = w0 / 2, b = d0 / 2, c = w1 / 2, d = d1 / 2;
  const points = [
    // 底面四點（編號 0～3）
    [-a, 0, -b], [a, 0, -b], [a, 0, b], [-a, 0, b],
    // 頂面四點（編號 4～7）
    [-c, h, -d], [c, h, -d], [c, h, d], [-c, h, d],
  ];
  const faces = [
    [0, 1, 2, 3], // 底（朝 -Y）
    [4, 7, 6, 5], // 頂（朝 +Y）
    [0, 4, 5, 1], // 朝 -Z
    [1, 5, 6, 2], // 朝 +X
    [2, 6, 7, 3], // 朝 +Z
    [3, 7, 4, 0], // 朝 -X
  ];
  return { points, faces };
}

/** 長方體：frustum 的特例 */
export function box(w, h, d) {
  return frustum(w, d, w, d, h);
}

/**
 * 旋轉體（lathe）：把「半徑-高度」剖面繞 Y 軸轉一圈。
 * 例：profile = [[20, 0], [16, 300]] → 底半徑 20、頂半徑 16、高 300 的圓台（有收分的柱子）。
 *
 * 會一起產生「圓柱投影」的 UV：
 *   u：繞一圈 0 → 1（像把柱子的表皮剪開、攤平）
 *   v：沿著剖面「走過的長度」0 → 1（不是高度！遇到外擴的櫍、覆盆，斜面也分到該有的長度，圖才不會被壓扁）
 *   uvSize：UV 的 0～1 對應的實際尺寸 [圓周長（取最粗處）, 剖面總長]，產生貼圖時用來決定長寬比
 * @param {Array<[number, number]>} profile 由下往上的 [半徑, 高度] 清單
 * @param {number} segments 圓周切成幾段（越多越圓）
 */
export function lathe(profile, segments = 32) {
  const points = [];
  const faces = [];
  const uvs = [];
  const uvFaces = [];
  const n = segments;

  // 每一圈的 v：沿剖面累加的長度，最後除以總長變成 0～1
  const len = [0];
  for (let i = 1; i < profile.length; i++) {
    const [r0, y0] = profile[i - 1];
    const [r1, y1] = profile[i];
    len.push(len[i - 1] + Math.hypot(r1 - r0, y1 - y0));
  }
  const total = len[len.length - 1];
  // 總長 0 = 所有點疊在同一處，側面面積全是 0。剖面都是程式算出來的，會發生只可能是上游算錯，
  // 直接報錯停下來（快速失敗），不要用假的數字蓋過去
  if (!(total > 0)) throw new Error(`lathe：剖面總長為 ${total}，剖面 = ${JSON.stringify(profile)}`);
  const maxR = Math.max(...profile.map(([r]) => r));

  // 1) 側面：每一圈 n 個點（頂點），但 UV 每圈 n+1 個（多一個 u=1 的接縫）
  profile.forEach(([r, y], i) => {
    for (let s = 0; s < n; s++) {
      const t = (2 * Math.PI * s) / n;
      points.push([r * Math.cos(t), y, r * Math.sin(t)]);
    }
    for (let s = 0; s <= n; s++) uvs.push([1 - s / n, len[i] / total]);
  });
  // 相鄰兩圈之間連成四邊形
  for (let i = 0; i < profile.length - 1; i++) {
    for (let s = 0; s < n; s++) {
      const a = i * n + s;               // 下圈、這一格
      const b = i * n + ((s + 1) % n);   // 下圈、下一格（最後一格會繞回 0 號點）
      const c = (i + 1) * n + ((s + 1) % n);
      const d = (i + 1) * n + s;         // 上圈、這一格
      faces.push([a, d, c, b]);          // 這個順序法向量朝外
      // UV 不繞回：最後一格用第 n 個（u=1），所以圖不會在接縫處整張倒過來
      const ua = i * (n + 1) + s, ub = ua + 1;
      const ud = (i + 1) * (n + 1) + s, uc = ud + 1;
      uvFaces.push([ua, ud, uc, ub]);
    }
  }

  // 2) 上下蓋：另外複製一份頂點，讓蓋子的法向量是平的（不會和側面一起被「抹圓」）
  //    蓋子的 UV：從正上方看下去，圓盤對到圖片中央的圓
  const addCap = (ringIndex, isTop) => {
    const [r, y] = profile[ringIndex];
    const start = points.length;
    const uvStart = uvs.length;
    const idx = [];
    const uvIdx = [];
    for (let s = 0; s < n; s++) {
      const t = (2 * Math.PI * s) / n;
      points.push([r * Math.cos(t), y, r * Math.sin(t)]);
      uvs.push([0.5 + 0.5 * Math.cos(t), 0.5 + 0.5 * Math.sin(t)]);
      idx.push(start + s);
      uvIdx.push(uvStart + s);
    }
    // 底蓋朝 -Y，頂蓋反過來朝 +Y（UV 編號要跟著一起反過來，才會繼續一一對應）
    faces.push(isTop ? idx.reverse() : idx);
    uvFaces.push(isTop ? uvIdx.reverse() : uvIdx);
  };
  addCap(0, false);
  addCap(profile.length - 1, true);

  // smooth = true：告訴畫面層這個形狀要「平滑著色」（圓柱側面才不會一條一條的）
  return { points, faces, uvs, uvFaces, uvSize: [2 * Math.PI * maxR, total], smooth: true };
}

/**
 * 旋轉體上「高度 y」對應的 v（0～1）。和 lathe() 的 v 算法一樣：沿剖面走過的長度 ÷ 總長。
 * 用途：畫貼圖時，知道「柱腳往上 20 分°」要畫在圖上的哪一列。
 * 例：profile = [[20,0],[20,300]]，latheV(profile, 150) → 0.5
 */
export function latheV(profile, y) {
  let walked = 0, total = 0, atY = null;
  for (let i = 1; i < profile.length; i++) {
    const [r0, y0] = profile[i - 1];
    const [r1, y1] = profile[i];
    const seg = Math.hypot(r1 - r0, y1 - y0);
    // y 落在這一段裡：只算到 y 為止的那一部分
    if (atY === null && y <= y1) {
      const t = y1 === y0 ? 0 : Math.max(0, (y - y0) / (y1 - y0));
      atY = walked + seg * t;
    }
    walked += seg;
    total = walked;
  }
  if (atY === null) atY = total;
  return total ? atY / total : 0;
}

/**
 * 平面 UV：每個面各自攤平，填滿整張圖（0～1）。適合方塊、梁、栱這類「每個面都是平的」形狀。
 * 圖片的「上」：側面朝 +Y；頂面朝 -Z（站在 +Z 往下看時，遠端在上）；底面朝 +Z。
 * 從面的外側看，圖都不會左右顛倒。
 * 例：box(300, 30, 20) 的正面（朝 +Z）→ 整張圖貼在 300×30 的面上。
 */
export function faceUV(mesh) {
  const uvs = [];
  const uvFaces = mesh.faces.map((f) => {
    const ps = f.map((i) => mesh.points[i]);
    const nrm = faceNormal(ps);
    // t = 圖片的右方，b = 圖片的上方（b = n × t）
    let t = Math.abs(nrm[1]) > 0.9 ? [1, 0, 0] : normalize(cross([0, 1, 0], nrm));
    const b = cross(nrm, t);
    const raw = ps.map((p) => [dot(p, t), dot(p, b)]);
    const lo = [0, 1].map((k) => Math.min(...raw.map((q) => q[k])));
    const hi = [0, 1].map((k) => Math.max(...raw.map((q) => q[k])));
    return raw.map((q) => {
      uvs.push(q.map((v, k) => (v - lo[k]) / (hi[k] - lo[k] || 1)));
      return uvs.length - 1;
    });
  });
  return { ...mesh, uvs, uvFaces };
}

// ---- 小工具：3D 向量運算 ----
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const normalize = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };
/** 多邊形的法向量（Newell 法：對四邊形、多邊形都穩定） */
function faceNormal(ps) {
  const nrm = [0, 0, 0];
  for (let i = 0; i < ps.length; i++) {
    const [x0, y0, z0] = ps[i];
    const [x1, y1, z1] = ps[(i + 1) % ps.length];
    nrm[0] += (y0 - y1) * (z0 + z1);
    nrm[1] += (z0 - z1) * (x0 + x1);
    nrm[2] += (x0 - x1) * (y0 + y1);
  }
  return normalize(nrm);
}

/**
 * 擠出（extrude）：把 XY 平面上的 2D 輪廓，往 Z 方向擠出厚度，變成 3D 形狀。
 * 像擠牙膏：管口的形狀（輪廓）決定牙膏條的截面。栱、昂、耍頭、替木都是「側面有輪廓、厚度固定」。
 *
 * 例：一個 62×15 的長方形輪廓，厚 10 → 等於 box(62, 15, 10)，但兩端可以換成卷殺的折線。
 *   extrude([[-31,0], [31,0], [31,15], [-31,15]], 10)
 *
 * 位置：輪廓的 x、y 原樣保留；厚度方向置中（z 從 -depth/2 到 +depth/2）。要轉方向就接著用 rotate()。
 * 輪廓可以是凹的（例如有缺口的耍頭）：前後兩面會先切成三角形（耳切法），不會畫錯。
 * 輪廓順時針、逆時針都可以，程式會自己轉成逆時針。
 *
 * UV（貼圖座標）：
 *   前面（+Z）：u = (x - 最左) / 寬，v = (y - 最下) / 高 → 圖片「照輪廓的座標」貼上去
 *   後面（-Z）：和前面用同一組 UV —— 圖片貼在「同一個幾何位置」上。
 *              從後面看，圖會左右相反（像從背面看透明玻璃上的字），
 *              但沿輪廓畫的疊暈、緣道會剛好貼齊形狀；若反過來貼，不對稱的形狀（例如昂）會對不上。
 *   側面一圈 ：u = 沿輪廓走過的長度 / 周長，v = 0（後）～ 1（前）
 *              或用 opts.sideUV 指定一個點，例如 [0.5, 0]：側面全部取圖上那一點的顏色
 *              （側面很窄，常常只要一個顏色，例如最外圈疊暈的顏色）
 *   uvSize = [寬, 高]：前後面對應的實際尺寸，畫貼圖時用來決定長寬比
 *   outline：整理過的輪廓（逆時針），畫貼圖時可以直接拿來裁切（clip），保證和形狀對齊
 * @param {Array<[number, number]>} outline 2D 輪廓 [[x, y], ...]，頭尾不用重複
 * @param {number} depth 厚度（Z 方向）
 * @param {object} [opts]
 * @param {[number, number]} [opts.sideUV] 側面一律用這個 UV（不給就沿輪廓攤平）
 */
export function extrude(outline, depth, opts = {}) {
  // 1) 整理輪廓：去掉「最後一點 = 第一點」的重複，並統一成逆時針
  let pts = outline.slice();
  const [fx, fy] = pts[0], [lx, ly] = pts[pts.length - 1];
  if (fx === lx && fy === ly) pts.pop();
  if (signedArea(pts) < 0) pts.reverse();
  const n = pts.length;
  const zf = depth / 2, zb = -depth / 2;

  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  const minY = Math.min(...ys), maxY = Math.max(...ys);
  const w = maxX - minX || 1, h = maxY - minY || 1;

  // 2) 頂點：前面一圈（編號 0～n-1）、後面一圈（編號 n～2n-1）
  const points = [
    ...pts.map(([x, y]) => [x, y, zf]),
    ...pts.map(([x, y]) => [x, y, zb]),
  ];
  const faces = [];
  const uvs = [];
  const uvFaces = [];

  // 3) 前面、後面：切成三角形
  const tris = triangulate(pts);
  //    前面的 UV（編號 0～n-1）；後面和前面一樣，所以後面直接沿用這些編號
  for (const [x, y] of pts) uvs.push([(x - minX) / w, (y - minY) / h]);
  for (const [a, b, c] of tris) {
    faces.push([a, b, c]);                 // 前面：逆時針 → 法向量朝 +Z
    uvFaces.push([a, b, c]);
    faces.push([n + c, n + b, n + a]);     // 後面：順序反過來 → 法向量朝 -Z
    uvFaces.push([c, b, a]);               // UV 用前面同一點的編號（貼在同一個位置）
  }

  // 4) 側面：每一條邊一個四邊形 [前 i, 後 i, 後 i+1, 前 i+1]（這個順序法向量朝外）
  //    側面的 UV 另外編號：沿輪廓 n+1 個位置 × 後、前兩排（多一個位置是為了接縫 u = 1）
  const along = [0];
  for (let i = 0; i < n; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % n];
    along.push(along[i] + Math.hypot(x1 - x0, y1 - y0));
  }
  const perimeter = along[n] || 1;
  const sideStart = uvs.length;
  const sideFaceStart = faces.length; // 記下側面從第幾個面開始，之後 withSideUV() 要用
  if (opts.sideUV) uvs.push(opts.sideUV);  // 只要一個 UV，所有側面的角都用它
  else for (let i = 0; i <= n; i++) uvs.push([along[i] / perimeter, 0], [along[i] / perimeter, 1]);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    faces.push([i, n + i, n + j, j]);
    if (opts.sideUV) { uvFaces.push([sideStart, sideStart, sideStart, sideStart]); continue; }
    const back = sideStart + 2 * i, front = back + 1;    // 第 i 個位置的後、前
    uvFaces.push([front, back, back + 2, front + 2]);    // 第 i+1 個位置 = 往後挪 2
  }

  // sideFaces = [第一個側面, 最後一個側面 + 1]：哪些面是側面（前後面以外的那一圈）
  return { points, faces, uvs, uvFaces, uvSize: [w, h], outline: pts, sideFaces: [sideFaceStart, faces.length] };
}

/**
 * 事後指定 extrude 形狀的側面顏色：側面全部改用貼圖上的某一點 uv。
 * 為什麼要「事後」？形狀（bracket.js）先做好，彩畫（caihua.js）是之後才決定的；
 * 側面該用哪個顏色，要等知道疊暈的色帶才算得出來。
 * 例：withSideUV(栱, [0.5, 0.1]) → 栱的底面、卷殺面、頂面都取圖上 (0.5, 0.1) 那一點的顏色
 * @param {object} mesh extrude() 產生的網格（要有 sideFaces；rotate、translate 後仍然保留）
 * @param {[number, number]} uv
 */
export function withSideUV(mesh, uv) {
  if (!mesh.sideFaces) return mesh;
  const [start, end] = mesh.sideFaces;
  const uvs = [...mesh.uvs, uv];
  const k = uvs.length - 1;
  const uvFaces = mesh.uvFaces.map((f, i) => (i >= start && i < end ? f.map(() => k) : f));
  return { ...mesh, uvs, uvFaces };
}

/** 2D 多邊形的「有號面積」：正 = 逆時針，負 = 順時針 */
function signedArea(pts) {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % pts.length];
    s += x0 * y1 - x1 * y0;
  }
  return s / 2;
}

/**
 * 耳切法（ear clipping）：把逆時針的簡單多邊形切成三角形，凹多邊形也可以。
 * 想法：找一個「耳朵」—— 相鄰三點 a、b、c 在 b 處往外凸，而且三角形 abc 裡面沒有別的頂點，
 *       就把這個三角形切下來、拿掉 b，重複到只剩一個三角形。
 * @returns {Array<[number, number, number]>} 三角形，每個是三個頂點編號（逆時針）
 */
function triangulate(pts) {
  const cross2 = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const inTri = (p, a, b, c) => cross2(a, b, p) >= 0 && cross2(b, c, p) >= 0 && cross2(c, a, p) >= 0;
  const same = (p, q) => p[0] === q[0] && p[1] === q[1];
  const idx = pts.map((_, i) => i);
  const tris = [];
  while (idx.length > 3) {
    let cut = false;
    for (let k = 0; k < idx.length; k++) {
      const ia = idx[(k + idx.length - 1) % idx.length], ib = idx[k], ic = idx[(k + 1) % idx.length];
      const a = pts[ia], b = pts[ib], c = pts[ic];
      if (cross2(a, b, c) <= 1e-9) continue; // b 處是凹的（或三點共線），不是耳朵
      const blocked = idx.some((j) => {
        if (j === ia || j === ib || j === ic) return false;
        const p = pts[j];
        return !same(p, a) && !same(p, b) && !same(p, c) && inTri(p, a, b, c);
      });
      if (blocked) continue;
      tris.push([ia, ib, ic]);
      idx.splice(k, 1);
      cut = true;
      break;
    }
    if (!cut) {
      // 輪廓有問題（例如自己交叉），找不到耳朵：剩下的用扇形硬切，至少不會少一塊面
      console.warn('extrude：輪廓可能自我交叉，三角化結果可能不正確');
      for (let k = 1; k < idx.length - 1; k++) tris.push([idx[0], idx[k], idx[k + 1]]);
      return tris;
    }
  }
  tris.push(idx);
  return tris;
}

/** 平移：回傳新的網格，不改原本的（UV、smooth 等其他欄位原樣帶著走） */
export function translate(mesh, [dx, dy, dz]) {
  return {
    ...mesh,
    points: mesh.points.map(([x, y, z]) => [x + dx, y + dy, z + dz]),
  };
}

/**
 * 旋轉：繞某個軸轉一個角度，回傳新的網格（不改原本的；UV 等其他欄位原樣帶著走）。
 * 角度用「度」。方向用右手定則：右手大拇指指向軸的正方向，四指彎曲的方向就是正的角度。
 *   例：rotate(mesh, 'z', 90) → 原本朝 +X 的東西，轉到朝 +Y
 *   例：rotate(椽, 'z', -30, [0, 300, 0]) → 繞著 (0, 300, 0) 這點轉，像椽子以檐口為支點斜放
 * @param {object} mesh
 * @param {'x'|'y'|'z'|number[]} axis 軸：'x'、'y'、'z'，或任意方向 [x, y, z]
 * @param {number} degrees 角度（度）
 * @param {number[]} [center=[0,0,0]] 繞哪一點轉
 */
export function rotate(mesh, axis, degrees, center = [0, 0, 0]) {
  const k = typeof axis === 'string'
    ? { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }[axis]
    : normalize(axis);
  if (!k) throw new Error(`rotate：不認得的軸 ${axis}`);
  const t = (degrees * Math.PI) / 180;
  const c = Math.cos(t), s = Math.sin(t);
  // 羅德里格旋轉公式：v' = v·cos + (k × v)·sin + k·(k·v)·(1 − cos)
  // （先把旋轉中心移到原點，轉完再移回去）
  const points = mesh.points.map((p) => {
    const v = [p[0] - center[0], p[1] - center[1], p[2] - center[2]];
    const kv = cross(k, v), d = dot(k, v);
    return [0, 1, 2].map((i) => v[i] * c + kv[i] * s + k[i] * d * (1 - c) + center[i]);
  });
  return { ...mesh, points };
}

/**
 * 合併多個網格成一個（頂點編號要往後挪）。
 * 只要其中一個有 UV，結果就有 UV；沒有 UV 的那幾個，全部對到 (0,0)（圖片左下角的顏色）。
 */
export function merge(...meshes) {
  const points = [];
  const faces = [];
  const hasUV = meshes.some((m) => m.uvs);
  const uvs = [];
  const uvFaces = [];
  for (const m of meshes) {
    const offset = points.length;
    points.push(...m.points);
    for (const f of m.faces) faces.push(f.map((i) => i + offset));
    if (!hasUV) continue;
    // UV 也一樣要往後挪編號
    const uvOffset = uvs.length;
    if (m.uvs) {
      uvs.push(...m.uvs);
      for (const f of m.uvFaces) uvFaces.push(f.map((i) => i + uvOffset));
    } else {
      uvs.push([0, 0]);
      for (const f of m.faces) uvFaces.push(f.map(() => uvOffset));
    }
  }
  return hasUV ? { points, faces, uvs, uvFaces } : { points, faces };
}

/**
 * 拆開共用頂點：每個面都拿到自己的一份頂點。
 * 用途：x3dom 平滑著色時，會把「共用同一個頂點」的面的法向量平均起來。
 * 方塊的角落頂點被三個面共用，平均後面上就會出現漸層。拆開之後，每個面都是平的。
 */
export function unweld(mesh) {
  const points = [];
  const faces = mesh.faces.map((f) => f.map((i) => {
    points.push(mesh.points[i]);
    return points.length - 1;
  }));
  // uvFaces 和 faces 一樣是「每個面、每個角」一個編號，拆開頂點不影響它，直接沿用
  return { ...mesh, points, faces };
}

/** 網格的包圍盒尺寸 [X 長, Y 高, Z 寬] */
export function bboxSize(mesh) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const p of mesh.points) {
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k], p[k]);
      max[k] = Math.max(max[k], p[k]);
    }
  }
  return max.map((v, k) => v - min[k]);
}
