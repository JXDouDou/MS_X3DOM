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
  const total = len[len.length - 1] || 1;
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

/** 平移：回傳新的網格，不改原本的（UV、smooth 等其他欄位原樣帶著走） */
export function translate(mesh, [dx, dy, dz]) {
  return {
    ...mesh,
    points: mesh.points.map(([x, y, z]) => [x + dx, y + dy, z + dz]),
  };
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
