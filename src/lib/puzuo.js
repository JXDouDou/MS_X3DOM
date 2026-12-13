// =============================================================
// 柱頭鋪作（一整組）：照吳梅《營造法式》彩畫示意圖的程度蓋出來
// -------------------------------------------------------------
// 構成（五鋪作・單杪單下昂・重栱計心，⚠ 鋪作數依示意圖判讀，條文細節待核對）：
//   柱礎、櫍、柱（沿用 column.js）
//   闌額（穿過柱頭）
//   櫨枓
//   第一層：泥道栱（沿面闊）＋ 華栱（出一跳）
//   柱心：散枓 → 慢栱 → 散枓 → 柱頭方、素方
//   第一跳頭：交互枓 → 瓜子栱 → 散枓 → 慢栱
//   第二跳：下昂（斜放，昂尖往下）→ 交互枓 → 令栱 ＋ 耍頭 → 散枓 → 橑檐方
//   椽、飛子
//
// 座標：X = 面闊方向（牆的方向），Z = 往外（朝屋簷），Y = 往上。單位分°。
// 除了柱子和椽以外，構件都是用 extrude 做的（都有 outline），所以全部可以沿輪廓畫疊暈。
// =============================================================
import { extrude, rotate, translate, lathe, frustum, box, merge, bboxSize } from './geometry.js';
import { GONG, juanshaOutline } from './bracket.js';
import { buildColumnParts } from './column.js';

// ---- 常用輪廓（都是 XY 平面、x 置中、底面在 y = 0）----

/** 長方形輪廓：方、闌額 */
const rect = (len, h) => [[-len / 2, 0], [len / 2, 0], [len / 2, h], [-len / 2, h]];

/** 枓的正面輪廓：下面「欹」往內收的梯形，上面「平 + 耳」的長方形（耳的槽口被栱填滿，這裡不挖） */
const douOutline = ({ len, qi, ping, er, inset }) => [
  [-len / 2 + inset, 0], [len / 2 - inset, 0],
  [len / 2, qi], [len / 2, qi + ping + er], [-len / 2, qi + ping + er], [-len / 2, qi],
];

/** 沿 X 放的構件 → 改成沿 Z（往外）放：繞 Y 軸轉 -90°，輪廓的 x 會變成 z */
const alongZ = (mesh) => rotate(mesh, 'y', -90);

/** 栱：單材（高 15）開栱眼，足材（高 21）不開（足材是「隱出」栱眼，還沒做） */
const gong = (key, h) => extrude(juanshaOutline({ ...GONG[key], height: h, yan: h === 15 }), 10);
const LUDOU = { len: 32, wid: 32, qi: 8, ping: 4, er: 8, inset: 4 };   // 櫨枓：長廣三十二分，高二十
const SANDOU = { len: 16, wid: 14, qi: 4, ping: 2, er: 4, inset: 2 };  // 散枓：長十六、廣十四、高十
const JIAOHU = { len: 18, wid: 16, qi: 4, ping: 2, er: 4, inset: 2 };  // 交互枓：長十八、廣十六、高十

/**
 * 四面都能畫彩畫的枓：欹（下窄上寬的四角台）＋ 平耳（長方塊）。
 * 為什麼不再用 extrude？extrude 只有前後兩面是「輪廓面」，左右兩面只能塗單色。
 * 這裡把枓的面分成兩組，各自一張貼圖：
 *   前後組（±Z 的四個面，從正面看就是「梯形 + 長方形」的輪廓，長 len）＋ 頂面、底面
 *   左右組（±X 的四個面，從側面看是同樣的輪廓，但寬是 wid）
 * 每組都帶 outline、uvSize（和 extrude 的結果一樣），所以可以直接交給 paintOutline() 畫。
 * UV 用「投影」：前後組 u = x 的位置、左右組 u = z 的位置，v = 高度 → 欹的斜面也剛好對到輪廓的梯形部分。
 * @returns {{ mesh: object, shapes: Array<{mesh: object}> }} mesh 是兩組合併（算尺寸用）
 */
function douMeshes({ len, wid, qi, ping, er, inset }) {
  const H = qi + ping + er;
  const qiM = frustum(len - 2 * inset, wid - 2 * inset, len, wid, qi);  // 欹
  const topM = translate(box(len, ping + er, wid), [0, qi, 0]);         // 平 + 耳
  // frustum / box 的面順序：0 底、1 頂、2 朝 -Z、3 朝 +X、4 朝 +Z、5 朝 -X
  const group = (faceList, capList, uvOf, outline, uvSize) => {
    const points = [], faces = [], uvs = [], uvFaces = [];
    const addFace = (m, fi, uvFn) => {
      const f = m.faces[fi].map((i) => {
        points.push(m.points[i]);
        uvs.push(uvFn(m.points[i]));
        return points.length - 1;
      });
      faces.push(f);
      uvFaces.push(f.slice()); // 每個角一組 UV，編號剛好和頂點一樣
    };
    for (const [m, fi] of faceList) addFace(m, fi, uvOf);
    const capStart = faces.length;
    for (const [m, fi] of capList) addFace(m, fi, () => [0, 0]); // 頂、底：之後用 withSideUV 換成側面色
    return { points, faces, uvs, uvFaces, outline, uvSize, sideFaces: [capStart, faces.length] };
  };
  const zMesh = group(
    [[qiM, 2], [qiM, 4], [topM, 2], [topM, 4]], [[qiM, 0], [topM, 1]],
    ([x, y]) => [(x + len / 2) / len, y / H], douOutline({ len, qi, ping, er, inset }), [len, H],
  );
  const xMesh = group(
    [[qiM, 3], [qiM, 5], [topM, 3], [topM, 5]], [],
    ([, y, z]) => [(z + wid / 2) / wid, y / H], douOutline({ len: wid, qi, ping, er, inset }), [wid, H],
  );
  return { mesh: merge(zMesh, xMesh), shapes: [{ mesh: zMesh }, { mesh: xMesh }] };
}

/**
 * 下昂的側面輪廓（在 z-y 平面上，之後用 alongZ 轉過去）。
 * 昂身是一根斜放的足材：底線通過第一跳交互枓的槽底，往外往下斜。
 * 昂尖：上面斜斜削掉，形成往下的尖（示意圖上白色的尖頭）。
 */
function angOutline({ slopeDeg, pass, zIn, zTipStart, zTip }) {
  const k = Math.tan((slopeDeg * Math.PI) / 180);
  const Hv = 21 / Math.cos((slopeDeg * Math.PI) / 180); // 足材 21 垂直於昂身，換成鉛直高度
  const yb = (z) => pass[1] - (z - pass[0]) * k;          // 昂底線
  const yt = (z) => yb(z) + Hv;                            // 昂頂線
  return {
    outline: [[zIn, yb(zIn)], [zTip, yb(zTip)], [zTipStart, yt(zTipStart)], [zIn, yt(zIn)]],
    yTopAt: yt,
  };
}

/**
 * 產生整組柱頭鋪作。
 * @param {object} p 和 buildColumnParts 一樣的參數（柱高、柱徑、柱形、收分、cunPerFen）
 */
export function buildPuzuo(p) {
  // ---- 1. 柱子（沿用彩畫柱）----
  // 柱子拆開時不動（鋪作往上散開就好，柱子再動會撞到闌額）
  const parts = buildColumnParts(p).map((c) => ({ ...c, layer: 0, explode: [0, 0, 0] }));
  const zhu = parts.find((c) => c.id === 'zhu');
  const Y0 = zhu.position[1] + zhu.size[1]; // 柱頭的高度：鋪作從這裡開始往上疊

  // 小工具：加一個構件（位置用「柱頭為原點」的座標，這裡統一加上 Y0）
  //   mesh 可以是一般網格，或 douMeshes() 的結果（{ mesh, shapes }：一個構件好幾個形狀）
  const add = (id, name, type, mesh, [x, y, z], layer, note) => {
    const multi = mesh.shapes ? mesh : null;
    parts.push({
      id, name, type, material: '木', color: [0.78, 0.62, 0.38],
      mesh: multi ? multi.mesh : mesh, shapes: multi?.shapes, position: [x, Y0 + y, z], layer,
      // 拆開：越上層抬越高；外跳的構件順便往外推
      explode: [0, layer * 30, z > 15 ? z * 0.8 : z < -15 ? z * 0.8 : 0],
      note,
    });
  };

  // ---- 2. 闌額：廣 30、厚 20（「廣加材一倍，厚減廣三分之一」），頂面和柱頭齊平 ----
  add('lane', '闌額', '額', extrude(rect(240, 30), 20), [0, -30, 0], 0,
    '「廣加材一倍，厚減廣三分之一」：廣 30、厚 20 分°，穿過柱頭，兩端截斷只畫一段。');

  // ---- 3. 櫨枓 ----
  add('ludou', '櫨枓', '枓', douMeshes(LUDOU), [0, 0, 0], 1,
    '「長廣各三十二分，高二十分」：耳八、平四、欹八，底四面各殺四分。');

  // ---- 4. 第一層（櫨枓的槽口：欹 8 + 平 4 = 12）----
  const y1 = 12;
  add('nidao', '泥道栱', '栱', gong('nidao', 15), [0, y1, 0], 2,
    '長 62，每頭四瓣卷殺，單材，沿面闊方向；兩頭及中心留坐枓處，其餘開栱眼深三分（⚠ 卷四條文待核對）。');
  add('hua', '華栱', '栱', alongZ(gong('hua', 21)), [0, y1, 0], 2,
    '長 72，每頭四瓣卷殺，足材，出跳 30 分°（第一跳）。');

  // ---- 5. 柱心一縫往上：散枓 → 慢栱 → 散枓 → 柱頭方、素方 ----
  for (const s of [-1, 1]) {
    add(`sd-nidao-${s}`, '散枓', '枓', douMeshes(SANDOU), [s * 23, y1 + 15, 0], 3,
      '「長十六分，廣十四分，高十分」，放在泥道栱端，承慢栱。');
  }
  const y2 = y1 + 15 + 6; // 散枓的槽底：欹 4 + 平 2
  add('man-in', '慢栱', '栱', gong('man', 15), [0, y2, 0], 4, '長 92，每頭四瓣卷殺，疊在泥道栱上（重栱）。');
  for (const s of [-1, 1]) {
    add(`sd-man-${s}`, '散枓', '枓', douMeshes(SANDOU), [s * 38, y2 + 15, 0], 5, '放在慢栱端，承柱頭方。');
  }
  const y3 = y2 + 15 + 6;
  add('fang1', '柱頭方', '方', extrude(rect(200, 15), 10), [0, y3, 0], 6, '單材，沿面闊方向，聯絡各朵鋪作。');
  add('fang2', '素方', '方', extrude(rect(200, 15), 10), [0, y3 + 21, 0], 7, '疊在柱頭方上（中間隔一栔 6 分°）。');

  // ---- 6. 第一跳頭（z = 30）：交互枓 → 瓜子栱 → 散枓 → 慢栱 ----
  const yHuaTop = y1 + 21; // 華栱是足材
  for (const z of [30, -30]) {
    add(`jh-hua-${z}`, '交互枓', '枓', douMeshes(JIAOHU), [0, yHuaTop, z], 3,
      '「長十八分，廣十六分」，放在華栱跳頭。');
  }
  const yG = yHuaTop + 6;
  add('guazi', '瓜子栱', '栱', gong('guazi', 15), [0, yG, 30], 4, '長 62，每頭四瓣卷殺，第一跳頭橫栱（計心）。');
  for (const s of [-1, 1]) {
    add(`sd-guazi-${s}`, '散枓', '枓', douMeshes(SANDOU), [s * 23, yG + 15, 30], 5, '放在瓜子栱端，承慢栱。');
  }
  add('man-out', '慢栱', '栱', gong('man', 15), [0, yG + 21, 30], 6, '第一跳頭的慢栱，疊在瓜子栱上（重栱）。');

  // ---- 7. 下昂：底線通過第一跳交互枓的槽底 (z = 30, y = yG)，往外斜下 ----
  const ang = angOutline({ slopeDeg: 22, pass: [30, yG], zIn: -60, zTipStart: 72, zTip: 92 });
  add('ang', '下昂', '昂', alongZ(extrude(ang.outline, 10)), [0, 0, 0], 7,
    '足材，斜放約 22°（⚠ 示意值），穿過第一跳交互枓往外伸，昂尖削成往下的尖；昂尾往內上翹。');

  // ---- 8. 第二跳頭（z = 60）：交互枓（在昂背上）→ 令栱 ＋ 耍頭 → 散枓 → 橑檐方 ----
  const yAng60 = ang.yTopAt(60);
  add('jh-ang', '交互枓', '枓', douMeshes(JIAOHU), [0, yAng60, 60], 8, '放在昂背上，承令栱與耍頭。');
  const yL = yAng60 + 6;
  add('ling', '令栱', '栱', gong('ling', 15), [0, yL, 60], 9, '長 72，每頭五瓣卷殺，第二跳頭承橑檐方。');
  // 耍頭：足材，從裡面伸出令栱外，前端下角斜殺（⚠ 形狀簡化）
  const shuatou = [[20, 0], [80, 0], [92, 10], [92, 21], [20, 21]];
  add('shuatou', '耍頭', '耍頭', alongZ(extrude(shuatou, 10)), [0, yL, 0], 9, '足材，和令栱十字相交，前端斜殺。⚠ 端頭形狀簡化。');
  for (const s of [-1, 1]) {
    add(`sd-ling-${s}`, '散枓', '枓', douMeshes(SANDOU), [s * 28, yL + 15, 60], 10, '放在令栱端，承橑檐方。');
  }
  const yLiao = yL + 15 + 6;
  add('liaoyan', '橑檐方', '方', extrude(rect(200, 30), 10), [0, yLiao, 60], 11, '廣 30、厚 10（⚠ 示意值），承椽。');

  // ---- 9. 椽與飛子：斜放的圓棍和方棍（rotate 的用途）----
  const slope = 22; // 椽的斜度（⚠ 示意值）
  const k = Math.tan((slope * Math.PI) / 180);
  const R = 4.5;    // 椽徑 9
  const yRafter = (z) => yLiao + 30 + R - (z - 60) * k; // 椽中心線：剛好躺在橑檐方上
  const zIn = -40, zOut = 150;                           // 椽從裡面伸到檐口（檐出 90，⚠ 示意值）
  const len = (zOut - zIn) / Math.cos((slope * Math.PI) / 180);
  // 直立的圓棍（沿 +Y）→ 繞 X 軸轉 (90° + 斜度)，變成往外往下斜
  const chuan = rotate(lathe([[R, 0], [R, len]], 12), 'x', 90 + slope);
  const fzLen = 100;
  const feizi = rotate(extrude(rect(8, fzLen), 8), 'x', 90 + slope - 8); // 飛子比椽再平一點
  let i = 0;
  for (let x = -100; x <= 100; x += 25) {
    i++;
    parts.push({
      id: `chuan-${i}`, name: '椽', type: '椽', material: '木', color: [0.4, 0.6, 0.3],
      mesh: { ...chuan, smooth: true }, position: [x, Y0 + yRafter(zIn), zIn], layer: 12,
      explode: [0, 12 * 30, 100], note: '椽徑 9 分°，斜放躺在橑檐方上。⚠ 斜度、檐出為示意值。',
    });
    const zF = 100; // 飛子的尾巴釘在椽上（從 z = 100 開始往外）
    parts.push({
      id: `feizi-${i}`, name: '飛子', type: '飛子', material: '木', color: [0.4, 0.6, 0.3],
      mesh: feizi, position: [x, Y0 + yRafter(zF) + R + 4, zF], layer: 13,
      explode: [0, 13 * 30, 140], note: '方 8 分°，釘在椽上再往外伸，斜度比椽平一點。⚠ 示意值。',
    });
  }

  for (const part of parts) part.size = bboxSize(part.mesh);
  return parts;
}
