// =============================================================
// 彩畫柱的構件規則：柱礎 + 櫍 + 柱身
// -------------------------------------------------------------
// 和 bracket.js 的分工：
//   bracket.js：構件實驗室用，柱 + 枓栱，重點是「尺寸規則」。
//   column.js ：彩畫柱頁用，只有一根柱子，但多了「櫍」，並且每個構件都帶 UV，
//               還會算出柱子上各分區（柱頭／柱身／柱脚）的高度，交給 caihua.js 畫貼圖。
// 單位一律是分°。這個檔案不碰 DOM。
// =============================================================
import { lathe, latheV, bboxSize } from './geometry.js';
import { columnProfile, zhuchuSize, zhuchuMesh } from './bracket.js';

/**
 * 櫍（zhì）的尺寸，依《營造法式》卷五〈大木作制度・柱〉：
 *   「凡造柱下櫍，徑周各出柱三分；厚十分，下三分為平，其上並為欹；
 *     上徑四周各殺三分，令與柱身通上勻平。」
 * 白話：櫍是墊在柱子底下的一圈圓墩。
 *   - 比柱子每邊寬出 3 分°
 *   - 總厚 10 分°：下面 3 分° 是直的（平），上面 7 分° 往內收成弧面（欹）
 *   - 頂面每邊收 3 分°，剛好和柱腳一樣粗，看起來和柱身連成一體
 * ⚠ 條文是依記憶整理的，請和原文再對一次。
 * @param {number} D 柱腳直徑（分°）
 */
export function zhiSize(D) {
  const R = D / 2;
  return { rBottom: R + 3, rTop: R, h: 10, ping: 3, qi: 7 };
}

/** 櫍的剖面：[半徑, 高度]，由下往上 */
function zhiProfile(z) {
  const profile = [[z.rBottom, 0], [z.rBottom, z.ping]]; // 下三分為平
  // 其上並為欹：用四分之一圓弧往內收，弧面「往內凹」（和枓的欹一樣是凹弧）
  //   a = 0 → (rBottom, 3)；a = 90° → (rTop, 10)
  const steps = 6;
  for (let k = 1; k <= steps; k++) {
    const a = ((k / steps) * Math.PI) / 2;
    profile.push([
      z.rTop + (z.rBottom - z.rTop) * (1 - Math.sin(a)),
      z.ping + z.qi * (1 - Math.cos(a)),
    ]);
  }
  return profile;
}

/**
 * 柱身上的彩畫分區（高度，從柱腳往上量，分°）。
 * 依《營造法式》卷十四〈丹粉刷飾屋舍〉：「柱頭刷丹（柱腳同），長隨額之廣，上下並解粉線。」
 *   → 柱頭、柱脚的長度 = 闌額的廣。闌額「廣加材一倍」= 30 分°。
 *   這個長度和柱高、柱徑都無關，柱子拉高時只有中間的柱身變長。
 * @param {number} H 柱高
 * @param {number} [eGuang=30] 額廣（分°）
 * @returns {{footTop:number, headBottom:number, line:number, H:number, eGuang:number}}
 */
export function columnZones(H, D, eGuang = 30) {
  return {
    H,
    eGuang,
    footTop: eGuang,         // 柱脚的頂
    headBottom: H - eGuang,  // 柱頭的底
    line: 1,                 // 粉線寬（⚠ 原文未載，暫定 1 分°）
  };
}

/**
 * 依參數產生彩畫柱的構件清單。
 * @param {object} p
 * @param {number} p.columnHeight   柱身高（分°，不含櫍）
 * @param {number} p.columnDiameter 柱徑（分°）
 * @param {'straight'|'suo'} p.columnShape
 * @param {number} p.taper
 * @param {number} p.cunPerFen 1 分° = 幾寸
 */
export function buildColumnParts(p) {
  const H = p.columnHeight;
  const D = p.columnDiameter;
  const zc = zhuchuSize(D, p.cunPerFen);
  const zz = zhiSize(D);

  // ---- 由下往上疊 ----
  const yZhi = zc.fupenH;     // 櫍放在盆唇頂
  const yCol = yZhi + zz.h;   // 柱身放在櫍頂

  const colProfile = columnProfile({ H, D, shape: p.columnShape, taper: p.taper });
  const zhiProf = zhiProfile(zz);
  const zones = columnZones(H, D);

  const parts = [
    {
      id: 'zhuchu', name: '柱礎', type: '基礎', material: '石',
      color: [0.62, 0.62, 0.6],
      mesh: zhuchuMesh(D, zc),
      position: [0, 0, 0], explode: [0, 0, 0],
      note: `方 ${zc.fang} 分°（倍柱之徑），覆盆高 ${+zc.fupenH.toFixed(1)} 分°。規則同構件實驗室。`,
    },
    {
      id: 'zhi', name: '櫍', type: '柱下墊座', material: '木',
      color: [0.6, 0.16, 0.12],
      mesh: lathe(zhiProf, 48),
      profile: zhiProf,
      position: [0, yZhi, 0], explode: [0, 25, 0],
      note: `「徑周各出柱三分；厚十分，下三分為平，其上並為欹」：底徑 ${2 * zz.rBottom} 分°，`
        + `厚 ${zz.h} 分°（平 ${zz.ping}、欹 ${zz.qi}），頂徑收回 ${2 * zz.rTop} 分°，和柱腳同粗。`
        + '⚠ 櫍底比盆唇略寬，兩者的接法條文未載。',
    },
    {
      id: 'zhu', name: '柱', type: '柱', material: '木',
      color: [0.6, 0.16, 0.12],
      mesh: lathe(colProfile, 48),
      profile: colProfile,
      zones,
      position: [0, yCol, 0], explode: [0, 60, 0],
      note: (p.columnShape === 'suo'
        ? '梭柱：上三分之一逐漸收小。'
        : '直柱：柱頭依收分比例縮小。')
        + '彩畫分區：柱頭、柱脚「長隨額之廣」（30 分°），中間是柱身。',
    },
  ];

  for (const part of parts) part.size = bboxSize(part.mesh);
  return parts;
}

/** 方便畫貼圖：柱身上高度 y（分°）→ 貼圖的 v（0～1） */
export const heightToV = (part, y) => latheV(part.profile, y);
