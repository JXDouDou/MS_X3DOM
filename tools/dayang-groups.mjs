// =============================================================
// 大樣模型：把「家族」歸成構件類別（自動猜的初稿）
// -------------------------------------------------------------
// 用法（先跑過 stl-to-x3d-inst.mjs --merge）：
//   node tools/dayang-groups.mjs public/models/dayang-merged.json public/models/dayang-groups.json
//
// 為什麼要分兩層：
//   家族（family）＝ 形狀完全一樣（不管轉幾度）。由程式判斷，很可靠。
//   類別（category）＝ 應該叫同一個名字、塗同一種顏色的東西，例如各種斜度的瓦都是「瓦」。
//   程式只看得到尺寸和位置，看不到名稱，所以類別是「猜的初稿」，名稱都標（推測）。
//
// 輸出的 dayang-groups.json 可以直接手改：
//   - 改 name：確認後把「（推測）」拿掉
//   - 把某個家族編號從一個類別的 families 搬到另一個
//   - 改 schemes 裡的顏色：漫遊頁的「上色方式」就是讀這裡
// 注意：重新跑這支會覆蓋手改的內容。要留住人工標的名稱，寫在另一個標註檔，用 --labels 套上去：
//   node tools/dayang-groups.mjs public/open-models/dayang-99.json public/open-models/dayang-99-groups.json --labels tools/dayang-99-labels.json
// =============================================================
import fs from 'node:fs';

const [inPath, outPath] = process.argv.slice(2);
if (!inPath || !outPath) {
  console.error('用法：node tools/dayang-groups.mjs <dayang-merged.json> <dayang-groups.json>');
  process.exit(1);
}
const m = JSON.parse(fs.readFileSync(inPath, 'utf8'));
const li = process.argv.indexOf('--labels');
const manual = li >= 0 ? JSON.parse(fs.readFileSync(process.argv[li + 1], 'utf8')) : null; // 人工標註（可省略）

// ---- 每個家族的特徵：主軸長度（由長到短，公分）、三角形數、塊數、離地高度（中位數） ----
const fam = new Map();
m.protos.forEach((p, i) => {
  if (!fam.has(p.family)) fam.set(p.family, { id: p.family, protos: [], count: 0, tris: p.tris, pca: p.pca.map((v) => v * 100), ys: [],
    fill: p.area / (2 * p.pca[0] * p.pca[1]) }); // fill：表面積佔「長 × 中」兩面的幾成；實心板接近 1，彎折的細桿很小
  const f = fam.get(p.family);
  f.protos.push(i);
  f.count += p.count;
  if (p.paintCol) f.col = true; // 轉換器認得出是柱子（中段是圓柱）
});
for (const q of m.parts) fam.get(m.protos[q[0]].family).ys.push(q[2] - m.floorY);
for (const f of fam.values()) {
  f.ys.sort((a, b) => a - b);
  f.y = f.ys[f.ys.length >> 1];
  delete f.ys;
}

// ---- 規則（由上往下，第一個符合的就是它的類別）----
// L、M、S：主軸方向的長、中、短（公分）；y：離地高度（公尺）
// 這些門檻是看資料訂的經驗值，⚠ 都要再確認
const RULES = [
  { key: 'wa', name: '瓦（推測）', test: ({ L, M, S, tris }) => L >= 24 && L <= 36 && M >= 13 && M <= 22 && S <= 9 && tris <= 120 },
  { key: 'thin', name: '細條：窗櫺、欄杆條（推測）', test: ({ M, S }) => M <= 3 && S <= 3 },
  // 柱：又高又「圓」（截面兩邊差不多長），直徑不超過 1 公尺；放在地面上
  //     或轉換器認得出是柱子（col）：有些柱子柱頂黏著櫨枓和栱，整塊外框很寬，只看外框會被當成台基
  { key: 'zhu', name: '柱（推測）', test: ({ L, M, S, y, col }) => col || (L >= 200 && M >= 25 && M <= 100 && S >= M * 0.85 && y < 1.5) },
  // y < 0：在台基頂面以下的小石塊（台基角落 36×36×14 那幾塊，大小剛好像枓）
  { key: 'base', name: '台基、台階、牆體大塊（推測）', test: ({ y, L }) => y < 0 || (y < 0.3 && L >= 50) },
  // 鋪作組：STL 裡一整組枓栱互相黏在一起（共用頂點），拆不開；體積大、三角形多、在枓栱的高度
  { key: 'puzuo', name: '鋪作組：枓栱黏成一整組（推測）', test: ({ L, M, S, tris, y }) => tris >= 300 && L <= 450 && L < M * 4 && M >= 30 && S >= 25 && y >= 2.5 && y <= 12 },
  { key: 'board', name: '板：門窗、牆板、望板（推測）', test: ({ L, M, S, fill }) => S <= 13 && M >= 40 && L >= 80 && fill >= 0.2 },
  // 中間的條件：平盤枓（沒有枓耳，厚只有 5.5～6.3 公分，但接近正方形）
  // 後半的條件：櫨枓（32×32×20，主軸是對角線 45 公分；角櫨枓 36×36×20，51 公分）
  { key: 'dou', name: '枓（推測）', test: ({ L, M, S }) => (L <= 40 && M >= L * 0.5 && S >= 8) || (L <= 40 && M >= L * 0.9 && S >= 5) || (L <= 52 && M >= L * 0.95 && S >= 17 && S <= 24) },
  // 栱厚 10 分°（小一等材約 9）：厚度 6～7 公分的細長條是椽、飛子之類，讓給下面的「長條桿件」
  { key: 'gong', name: '栱、昂、耍頭（推測）', test: ({ L, M, S, tris }) => L > 40 && L <= 180 && M >= 8 && M <= 33 && S >= 8.5 && tris >= 36 },
  // 後半的條件：脊兩側連成人字形的椽，外框很寬但其實是細桿
  { key: 'long', name: '長條桿件：椽、飛子、方、梁（推測）', test: ({ L, M, S, fill }) => L >= 80 && (L >= M * 4 || (S <= 13 && fill < 0.2)) },
  { key: 'roof', name: '屋頂大面（推測）', test: ({ y, L }) => y >= 6 && L >= 300 },
  { key: 'other', name: '未分類', test: () => true },
];
const cats = RULES.map((r) => ({ key: r.key, name: r.name, families: [], count: 0 }));
for (const f of fam.values()) {
  const [L, M, S] = f.pca;
  const i = RULES.findIndex((r) => r.test({ L, M, S, tris: f.tris, y: f.y, count: f.count, col: !!f.col, fill: f.fill }));
  cats[i].families.push(f.id);
  cats[i].count += f.count;
}

// 瓦一定是成千上萬片；只有幾十塊的話，是剛好差不多大的別種構件（例如沒有鋪瓦的模型）
const wa = cats.find((c) => c.key === 'wa');
if (wa.count < 200) {
  const other = cats.find((c) => c.key === 'other');
  other.families.push(...wa.families); other.count += wa.count;
  wa.families = []; wa.count = 0;
}

// =============================================================
// 精確命名：枓、栱對照《營造法式》卷四的尺寸（模型 1 分° = 1 公分）
// -------------------------------------------------------------
// 枓：比 長、廣、高（轉換器量的兩個方向的側面輪廓 paint4）
// 栱：比 長、廣（高）、厚，再比兩頭「卷殺」的瓣數和每瓣長 —— 同樣 62 分°長的泥道栱、瓜子栱
//     只差在每瓣長三分半或四分；同樣 72 分°的華栱、令栱差在四瓣或五瓣（華栱還是足材）
// 材分：模型裡有兩種大小，殿身 1 公分／分°，最外圈低處那一圈 0.909（「副階減殿身一等」？）
//   0.909 是教授的 X3D 檔裡副階元件直接寫的縮放（舊的 STL 實測反推是 0.907），二等→三等材（8.25→7.5 寸）也是 0.909
// =============================================================
const SCALES = [
  { s: 1, name: '殿身材分' },
  { s: 0.909, name: '小一等材分（最外圈，推測是副階）' },
];
const DOU = [
  { key: 'ludou', name: '櫨枓', L: 32, W: 32, H: 20, rule: '「長廣各三十二分……高二十分」' },
  { key: 'jiaoludou', name: '角櫨枓', L: 36, W: 36, H: 20, rule: '「若角內用櫨枓，則長廣各三十六分」' },
  { key: 'jiaohudou', name: '交互枓', L: 18, W: 16, H: 10, rule: '「長十八分，廣十六分」，高十分' },
  { key: 'qixindou', name: '齊心枓', L: 16, W: 16, H: 10, rule: '「長與廣皆十六分」，高十分' },
  { key: 'sandou', name: '散枓', L: 16, W: 14, H: 10, rule: '「長十六分，廣十四分」，高十分' },
];
const GONG = [
  { key: 'huagong', name: '華栱', L: 72, H: 21, ban: 4, banLen: 4, rule: '「長七十二分，每頭以四瓣卷殺，每瓣長四分」，足材（廣二十一分）' },
  { key: 'nidaogong', name: '泥道栱', L: 62, H: 15, ban: 4, banLen: 3.5, rule: '「長六十二分，每頭以四瓣卷殺，每瓣長三分半」' },
  { key: 'guazigong', name: '瓜子栱', L: 62, H: 15, ban: 4, banLen: 4, rule: '「長六十二分，每頭以四瓣卷殺，每瓣長四分」' },
  { key: 'linggong', name: '令栱', L: 72, H: 15, ban: 5, banLen: 4, rule: '「長七十二分，每頭以五瓣卷殺，每瓣長四分」' },
  { key: 'mangong', name: '慢栱', L: 92, H: 15, ban: 4, banLen: 3, rule: '「長九十二分，每頭以四瓣卷殺，每瓣長三分」' },
];
const GONG_T = 10; // 栱厚（分°）
const r1 = (v) => Math.round(v * 10) / 10;

/**
 * 從栱的正面輪廓量兩頭的卷殺：
 *   A = 栱頭（左邊那條直邊）最低的一點（卷殺從這裡開始往下殺）
 *   B = 底邊最左的一點（卷殺到這裡結束）
 *   A、B 之間的轉折點數 + 1 = 瓣數；B 的 x = 卷殺總長 → 每瓣長 = 總長 / 瓣數
 * 右頭把輪廓左右翻過來再量一次。量不到回傳 null。
 * @param {number[][]} outline 正面輪廓（公分）
 */
function juansha(outline) {
  const end = (pts) => {
    const x0 = Math.min(...pts.map((p) => p[0])), y0 = Math.min(...pts.map((p) => p[1]));
    const q = pts.map(([x, y]) => [x - x0, y - y0]);
    const bottom = q.filter(([, y]) => y < 0.3);
    const edge = q.filter(([x]) => x < 0.3);
    if (!bottom.length || !edge.length) return null;
    const Bx = Math.min(...bottom.map((p) => p[0]));
    const Ay = Math.min(...edge.map((p) => p[1]));
    if (Bx < 1 || Ay < 1) return null; // 直角，沒有卷殺
    const mid = q.filter(([x, y]) => x > 0.3 && x < Bx - 0.3 && y > 0.3 && y < Ay - 0.3).length;
    const ban = mid + 1;
    return { ban, len: Bx, banLen: Bx / ban, drop: Ay };
  };
  const left = end(outline);
  const right = end(outline.map(([x, y]) => [-x, y]));
  return left && right ? { left, right } : null;
}

const names = {}; // 家族編號 → { key, name, scale, measured, rule }
const famDims = new Map();
m.protos.forEach((p) => famDims.has(p.family) || famDims.set(p.family, p));
const catOf = new Map();
cats.forEach((c) => c.families.forEach((f) => catOf.set(f, c.key)));
for (const [fid, p] of famDims) {
  const cat = catOf.get(fid);
  if (cat === 'dou' && p.paint4) {
    const [a, b] = p.paint4.map((f) => f.size[0] * 100);
    const h = p.paint4[0].size[1] * 100;
    const [big, small] = a >= b ? [a, b] : [b, a];
    let best = null;
    for (const sc of SCALES) for (const d of DOU) {
      const err = Math.max(Math.abs(big / sc.s - d.L), Math.abs(small / sc.s - d.W), Math.abs(h / sc.s - d.H));
      if (err <= 1.2 && (!best || err < best.err)) best = { err, d, sc };
    }
    if (best) names[fid] = {
      key: best.d.key, name: best.d.name, scale: best.sc.s, scaleName: best.sc.name,
      measured: `${r1(big)} × ${r1(small)} × 高 ${r1(h)} cm`,
      rule: `${best.d.rule}（${best.d.L} × ${best.d.W} × ${best.d.H} 分°）`,
    };
  }
  if (cat === 'gong' && p.paint) {
    const [len, hgt] = p.paint.size.map((v) => v * 100);
    const thk = p.pca[2] * 100;
    const js = juansha(p.paint.outline.map(([x, y]) => [x * 100, y * 100]));
    let best = null;
    for (const sc of SCALES) for (const g of GONG) {
      const err = Math.max(Math.abs(len / sc.s - g.L), Math.abs(hgt / sc.s - g.H), Math.abs(thk / sc.s - GONG_T));
      if (err > 1.5) continue;
      // 卷殺：兩頭的瓣數都要對，每瓣長差 0.3 分°以內
      const ok = js && [js.left, js.right].every((e) => e.ban === g.ban && Math.abs(e.banLen / sc.s - g.banLen) <= 0.3);
      const score = err + (ok ? 0 : 100);
      if (!best || score < best.score) best = { score, err, g, sc, ok };
    }
    if (!best) continue;
    const jsText = js ? `兩頭卷殺 ${js.left.ban}／${js.right.ban} 瓣，每瓣長 ${r1(js.left.banLen)}／${r1(js.right.banLen)} cm` : '卷殺量不到';
    if (best.ok) {
      names[fid] = {
        key: best.g.key, name: best.g.name, scale: best.sc.s, scaleName: best.sc.name,
        measured: `長 ${r1(len)} × 廣 ${r1(hgt)} × 厚 ${r1(thk)} cm；${jsText}`,
        rule: `${best.g.rule}（${best.g.L} × ${best.g.H} × ${GONG_T} 分°）`,
      };
    } else {
      // 尺寸對、卷殺對不上：列出同尺寸的候選
      const cand = GONG.filter((g) => g.L === best.g.L && g.H === best.g.H).map((g) => g.name).join('或');
      names[fid] = {
        key: 'gong-unsure', name: `${cand}（卷殺對不上）`, scale: best.sc.s, scaleName: best.sc.name,
        measured: `長 ${r1(len)} × 廣 ${r1(hgt)} × 厚 ${r1(thk)} cm；${jsText}`,
        rule: GONG.filter((g) => g.L === best.g.L && g.H === best.g.H).map((g) => `${g.name}${g.rule}`).join('；'),
      };
    }
  }
}

// ---- 人工標註：蓋在自動猜的結果上面（名稱、類別） ----
// 家族編號是轉換時依序編的，模型重新轉換後可能會變，所以先核對尺寸，差超過 0.5 公分就不套用
let applied = 0;
for (const l of manual?.labels ?? []) {
  for (const f of l.families) {
    const p = famDims.get(f.id);
    if (!p || p.pca.some((v, i) => Math.abs(v * 100 - f.size[i]) > 0.5)) {
      console.warn(`⚠ 標註「${l.name}」的家族 F${f.id} 尺寸對不上，跳過（模型重新轉換過？）`);
      continue;
    }
    names[f.id] = {
      key: l.key, name: l.name, scale: f.scale, scaleName: SCALES.find((s) => s.s === f.scale).name,
      measured: `主軸 ${f.size.join(' × ')} cm`, rule: l.rule, basis: l.basis,
    };
    for (const c of cats) {
      const i = c.families.indexOf(f.id);
      if (i >= 0) { c.families.splice(i, 1); c.count -= fam.get(f.id).count; }
    }
    const to = cats.find((c) => c.key === l.cat);
    to.families.push(f.id); to.count += fam.get(f.id).count;
    applied++;
  }
}
if (manual) console.log(`套用人工標註：${applied} 個家族`);

// ---- 上色方式：類別 key → 顏色 ----
// identify：辨識用，每類一個差很多的顏色
// danfen：示意的丹粉刷飾風格（柱、方、栱用朱，瓦灰、台基石色）⚠ 只是示意，不是依原文
// 依構件名稱：只替有精確名稱的枓、栱上色，其他構件淡灰（看得出位置就好）
const NAME_COLORS = {
  ludou: '#6c3483', jiaoludou: '#4a235a', jiaohudou: '#e67e22', qixindou: '#f1c40f', sandou: '#3498db',
  huagong: '#c0392b', nidaogong: '#16a085', guazigong: '#2ecc71', linggong: '#e84393', mangong: '#a04000',
  'gong-unsure': '#7f8c8d',
  ...Object.fromEntries((manual?.labels ?? []).map((l) => [l.key, l.color])), // 標註檔自己帶顏色
};
const schemes = {
  plain: { name: '單色', colors: Object.fromEntries(RULES.map((r) => [r.key, '#94785f'])) },
  identify: {
    name: '依類別（辨識用）',
    colors: {
      wa: '#6f7d8c', thin: '#e0c060', zhu: '#c0392b', base: '#bdb6a8', board: '#8e5b3c',
      dou: '#2e86c1', gong: '#27ae60', puzuo: '#8e44ad', long: '#d35400', roof: '#555555', other: '#cccccc',
    },
  },
  danfen: {
    name: '丹粉刷飾風格（示意）',
    colors: {
      wa: '#5d6266', thin: '#b8281e', zhu: '#b8281e', base: '#cfc8b8', board: '#9b2c1f',
      dou: '#b8281e', gong: '#b8281e', puzuo: '#b8281e', long: '#b8281e', roof: '#5d6266', other: '#a08a70',
    },
  },
  byName: {
    name: manual ? '依構件名稱（對照法式尺寸與樣本）' : '依構件名稱（枓栱，對照法式尺寸）',
    colors: Object.fromEntries(RULES.map((r) => [r.key, '#d8d2c8'])),
    nameColors: NAME_COLORS,
  },
};

const out = {
  note: '自動產生的初稿：類別名稱都是推測，請人工確認後修改。families 是 dayang-merged.json 裡 protos[].family 的編號。',
  // 模型的尺寸單位：實測栱長 92／72／62 公分、高 15、厚 10，剛好是慢栱、華栱（令栱）、泥道栱（瓜子栱）的分°數
  // → 這個模型是用「1 分° = 1 公分」建的。彩畫的色帶寬度（分°）就用這個換算
  fenPerM: 100,
  // 哪些類別要畫彩畫，以及用哪一種緣道寬度（caihua.js 的 kind：枓栱類 dougong、樑額類 liang）
  // other：駝峯、鋪作裡還沒分類的小料、寶瓶（卷十四把駝峯列在「枓栱之類」）
  paint: { gong: 'dougong', dou: 'dougong', long: 'liang', other: 'dougong' },
  // 精確名稱（家族編號 → 名稱、材分、實測、法式條文）。漫遊頁的構件資訊和「依構件名稱」上色用
  names,
  categories: cats.map(({ key, name, families }) => ({ key, name, families: families.sort((a, b) => a - b) })),
  schemes,
};
fs.writeFileSync(outPath, JSON.stringify(out, null, 2));

console.log(`家族 ${fam.size} 個 → 類別 ${cats.filter((c) => c.families.length).length} 個`);
for (const c of cats) console.log(`  ${c.name.padEnd(20)} 家族 ${String(c.families.length).padStart(3)}  塊 ${c.count}`);
// 精確名稱統計
const nameCount = new Map();
for (const [fid, n] of Object.entries(names)) {
  const k = `${n.name}${n.scale === 1 ? '' : '（小一等）'}`;
  const f = fam.get(Number(fid));
  const e = nameCount.get(k) ?? { fams: [], count: 0 };
  e.fams.push(fid); e.count += f.count;
  nameCount.set(k, e);
}
console.log('精確命名：');
for (const [k, e] of nameCount) console.log(`  ${k.padEnd(16)} 家族 ${e.fams.join(',').padEnd(24)} 塊 ${e.count}`);
