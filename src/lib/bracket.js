// =============================================================
// 構件規則：用參數「產生」一組柱 + 簡化的枓栱
// -------------------------------------------------------------
// 所有尺寸都用「分°」（《營造法式》的模數單位）。
//   - 1 材 = 15 分°，「材等」只決定 1 分° 是幾公分。
//   - 所以換材等 = 整組等比例放大縮小；改柱高 = 重新產生柱子的形狀。
// 這個檔案也不碰 DOM，只回傳「構件清單」（純資料）。
//
// ⚠ 尺寸是依《營造法式》常見數字「簡化」的示範，並非精確復原：
//   枓沒有做 䫜（凹弧），栱沒有開栱眼，相交處沒有開卯口。
//   栱頭的卷殺有做（見 juanshaOutline），但條文的解讀待核對。
// =============================================================
import { frustum, box, lathe, extrude, rotate, translate, merge, unweld, bboxSize } from './geometry.js';

/**
 * 枓（dou）：由下到上 欹（下窄上寬的台）+ 平（長方塊）+ 耳（開了槽口的上部）。
 * @param {object} o
 * @param {number} o.len  X 方向長
 * @param {number} o.wid  Z 方向寬
 * @param {number} o.qi   欹 的高度
 * @param {number} o.ping 平 的高度
 * @param {number} o.er   耳 的高度
 * @param {number} o.inset 底部每邊內收多少（「底四面各殺 N 分」）
 * @param {'cross'|'x'} o.slot 槽口方向：cross = 十字開口；x = 只沿 X 方向開口
 */
function dou({ len, wid, qi, ping, er, inset, slot }) {
  const SLOT = 10; // 槽口寬 = 材厚 10 分°（栱就卡在這裡）
  const parts = [
    frustum(len - 2 * inset, wid - 2 * inset, len, wid, qi), // 欹
    translate(box(len, ping, wid), [0, qi, 0]),              // 平
  ];
  const y = qi + ping; // 耳 的底部高度
  if (slot === 'cross') {
    // 十字開口 → 四個角落各留一塊
    const bx = (len - SLOT) / 2, bz = (wid - SLOT) / 2;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      parts.push(translate(box(bx, er, bz), [sx * (len - bx) / 2, y, sz * (wid - bz) / 2]));
    }
  } else {
    // 順著 X 方向開口 → 前後各留一長條
    const bz = (wid - SLOT) / 2;
    for (const sz of [-1, 1]) {
      parts.push(translate(box(len, er, bz), [0, y, sz * (wid - bz) / 2]));
    }
  }
  return merge(...parts);
}

/**
 * 各種栱的長度與卷殺，依《營造法式》卷四〈大木作制度・栱〉（⚠ 依記憶整理，待和原文核對）：
 *   華栱  「長七十二分，每頭以四瓣卷殺，每瓣長四分」（足材）
 *   泥道栱「長六十二分，每頭以四瓣卷殺，每瓣長三分半」
 *   瓜子栱「長六十二分，每頭以四瓣卷殺，每瓣長四分」
 *   令栱  「長七十二分，每頭以五瓣卷殺，每瓣長四分」
 *   慢栱  「長九十二分，每頭以四瓣卷殺，每瓣長三分」
 * 目前實驗室只用到華栱、泥道栱；其他三種先放著，之後加構件時直接用。
 */
export const GONG = {
  hua:    { name: '華栱',   len: 72, ban: 4, banLen: 4 },
  nidao:  { name: '泥道栱', len: 62, ban: 4, banLen: 3.5 },
  guazi:  { name: '瓜子栱', len: 62, ban: 4, banLen: 4 },
  ling:   { name: '令栱',   len: 72, ban: 5, banLen: 4 },
  man:    { name: '慢栱',   len: 92, ban: 4, banLen: 3 },
};

/**
 * 栱的側面輪廓（2D），兩端的下角做卷殺。交給 extrude() 擠出厚度就是栱。
 *
 * 條文（造栱之制）：「栱頭上留六分，下殺九分；其九分勻分為四大分；又從栱頭順身量為四瓣，
 *   各以逐分之首（自下而至上）與逐瓣之末（自內而至外），以真尺對斜畫定，然後斫造。」
 *
 * 我的解讀（⚠ 待和老師確認）：以右端為例，栱頭端面在 x = E
 *   - 端面下段 9 分° 勻分 n 份 → 端面上的點 A_k = (E, 9k/n)，k = 1…n（由下往上）
 *   - 從栱頭往內量 n 瓣 → 底面上的點 B_k = (E - n·瓣長 + (k-1)·瓣長, 0)，k = 1…n（由內往外）
 *   - 第 k 條斜線連 B_k → A_k（「以真尺對斜畫定」）
 *   - 相鄰兩條斜線的交點，就是卷殺折線的轉角；共 n 段 = n 瓣
 *   例：四瓣、瓣長 4 → 轉角在 (E-16,0)、(E-9.6,0.9)、(E-4.8,2.7)、(E-1.6,5.4)、(E,9)
 *       越靠近栱頭，每一瓣越短、越陡，連起來像一段圓弧。
 *
 * @param {object} o
 * @param {number} o.len    栱長（分°）
 * @param {number} o.height 栱高：單材 15、足材 21
 * @param {number} o.ban    每頭幾瓣
 * @param {number} o.banLen 每瓣長（分°）
 * @param {number} [o.sha=9] 下殺幾分（端面下段被削掉的高度）
 * @param {boolean|object} [o.yan] 要不要開栱眼（見 gongYanTop）。true = 用預設的坐枓位置
 * @returns {Array<[number, number]>} 逆時針的輪廓點；x 置中、底面在 y = 0（和 box() 一樣）
 */
export function juanshaOutline({ len, height, ban, banLen, sha = 9, yan }) {
  const E = len / 2;
  // 第 k 條斜線（k = 1…n）：通過 B_k、A_k，寫成 y = m·(x - bx)
  const lines = [];
  for (let k = 1; k <= ban; k++) {
    const bx = E - ban * banLen + (k - 1) * banLen; // B_k 的 x
    const ay = (sha * k) / ban;                     // A_k 的 y
    lines.push({ bx, m: ay / (E - bx) });           // 斜率 = 高 / 水平距離
  }
  // 右端的卷殺折線，由內往外：起點 B_1 → 相鄰斜線的交點 → 終點 A_n
  const right = [[lines[0].bx, 0]];
  for (let k = 0; k < ban - 1; k++) {
    const a = lines[k], b = lines[k + 1];
    // 兩條線 y = a.m (x - a.bx) 與 y = b.m (x - b.bx) 的交點
    const x = (a.m * a.bx - b.m * b.bx) / (a.m - b.m);
    right.push([x, a.m * (x - a.bx)]);
  }
  right.push([E, sha]);

  // 整個輪廓（逆時針）：右端卷殺 → 頂面（由右往左，可能有栱眼）→ 左端卷殺（右端的鏡射）
  const left = right.map(([x, y]) => [-x, y]).reverse();
  const top = yan ? gongYanTop(E, height, yan === true ? {} : yan) : [[E, height], [-E, height]];
  return [...right, ...top, ...left];
}

/**
 * 栱眼：栱的頂面，在「坐枓處」之間往下挖。
 * 條文（卷四〈栱〉，⚠ 依記憶，請拿原文核對）：
 *   「凡栱，兩頭及中心各留坐枓處，餘並為栱眼，深三分。
 *     如用足材栱，則更加一栔，隱出心枓及栱眼。」
 * → 單材栱：兩頭的散枓、中心的齊心枓底下留平，其餘挖下 3 分°。
 *   足材栱（例如華栱）不挖，而是在側面「隱出」（淺浮雕），這裡還沒做。
 * @param {number} E 栱長的一半
 * @param {number} H 栱高
 * @param {object} o
 * @param {number[]} [o.seats] 坐枓的中心 x；預設 = 兩頭散枓（離栱頭 8 分°）＋ 中心
 * @param {number} [o.seatHalf=6] 坐枓處的半寬（散枓底寬 16 - 2×2 = 12 的一半）
 * @param {number} [o.depth=3] 栱眼深
 * @param {number} [o.ramp=1.5] 從坐枓處斜下去的水平長度（⚠ 條文未載，暫定）
 * @returns {Array<[number, number]>} 頂面的點，由右往左
 */
export function gongYanTop(E, H, { seats, seatHalf = 6, depth = 3, ramp = 1.5 } = {}) {
  const s = (seats ?? [E - 8, 0, -(E - 8)]).slice().sort((a, b) => b - a); // 由右往左
  const pts = [[E, H]];
  for (let k = 0; k < s.length - 1; k++) {
    const a = s[k] - seatHalf;      // 右邊坐枓處的左緣
    const b = s[k + 1] + seatHalf;  // 左邊坐枓處的右緣
    if (a - b <= 2 * ramp) continue; // 兩個坐枓靠太近，中間不挖
    pts.push([a, H], [a - ramp, H - depth], [b + ramp, H - depth], [b, H]);
  }
  pts.push([-E, H]);
  return pts;
}

/** 一根栱：卷殺輪廓擠出材厚（10 分°）。沿 X 方向放（長度在 X、厚度在 Z）。單材栱開栱眼 */
function gongMesh(spec, height) {
  return extrude(juanshaOutline({ ...spec, height, yan: height === 15 }), 10);
}

/**
 * 柱身剖面（[半徑, 高度] 清單），交給 lathe() 轉成柱子。
 * @param {'straight'|'suo'} shape straight = 直柱加收分；suo = 梭柱
 */
export function columnProfile({ H, D, shape, taper }) {
  const R = D / 2;
  if (shape === 'straight') {
    // 直柱：柱頭直徑 = 柱腳直徑 ×（1 - 收分）
    return [[R, 0], [R * (1 - taper), H]];
  }
  // 梭柱（依《營造法式》「殺梭柱之法」的簡化理解，⚠ 待與老師確認）：
  //   柱身分三份，下面兩份是直的；上面一份逐漸收小，
  //   收到柱頭直徑 = 櫨枓底寬 24 + 四周各出 4 分° = 32 分°。
  //   → 柱頭大小跟櫨枓「綁在一起」，不是跟柱高等比例，這就是「重新產生」而非「縮放」的原因。
  const topR = Math.min(R, 32 / 2);
  const profile = [[R, 0], [R, (2 * H) / 3]];
  const steps = 8; // 上段切 8 段近似曲線
  for (let k = 1; k <= steps; k++) {
    const t = k / steps;
    const y = (2 * H) / 3 + (H / 3) * t;
    const r = R - (R - topR) * t * t; // 一開始收得慢、越上面收得越快
    profile.push([r, y]);
  }
  return profile;
}

/**
 * 柱礎尺寸，依《營造法式》卷三〈石作制度・柱礎〉：
 *   「造柱礎之制：其方倍柱之徑。方一尺四寸以下者，每方一尺厚八寸；
 *     方三尺以上者，厚減方之半；方四尺以上者，以厚三尺為率。
 *     若造覆盆，每方一尺，覆盆高一寸；每覆盆高一寸，盆唇厚一分。」
 * 注意：厚度的分界寫的是「尺」，是絕對尺寸，不是分°。
 *       所以同樣 42 分° 粗的柱子，換材等後柱礎的厚度（換算成分°）會不一樣。
 * @param {number} D 柱徑（分°）
 * @param {number} cunPerFen 1 分° = 幾寸（材廣 ÷ 15，由材等決定）
 * @returns {object} fang/hou/fupenH/chunH 單位是分°；fangChi/houChi 單位是尺；houRule 是套用的條文
 */
export function zhuchuSize(D, cunPerFen) {
  const fang = 2 * D;                        // 其方倍柱之徑
  const fangChi = (fang * cunPerFen) / 10;   // 分° → 寸 → 尺（10 寸 = 1 尺）

  let houChi, houRule;
  if (fangChi <= 1.4) {
    houChi = 0.8 * fangChi;
    houRule = '方一尺四寸以下，每方一尺厚八寸';
  } else if (fangChi >= 4) {
    houChi = 3;
    houRule = '方四尺以上，以厚三尺為率';
  } else if (fangChi >= 3) {
    houChi = fangChi / 2;
    houRule = '方三尺以上，厚減方之半';
  } else {
    // ⚠ 一尺四寸～三尺之間，條文沒有寫。暫定「厚 ÷ 方」從 0.8 線性降到 0.5，待與老師確認
    const t = (fangChi - 1.4) / (3 - 1.4);
    houChi = fangChi * (0.8 - 0.3 * t);
    houRule = '一尺四寸～三尺之間條文未載，暫以內插';
  }

  const hou = (houChi * 10) / cunPerFen;     // 尺 → 寸 → 分°
  const fupenH = fang / 10;                  // 每方一尺，覆盆高一寸 → 覆盆高 = 方的 1/10
  const chunH = fupenH / 10;                 // 每覆盆高一寸，盆唇厚一分 → 盆唇 = 覆盆高的 1/10
  return { fang, hou, fupenH, chunH, fangChi, houChi, houRule };
}

/**
 * 柱礎的形狀：礎石方塊（埋在地下）＋ 覆盆（地面上倒扣的盆）＋ 盆唇（盆頂一圈薄邊）。
 * ⚠ 以下三點條文沒有寫，是暫定的理解，待與老師確認：
 *   1. 礎石頂面和地面齊平（y = 0），覆盆露出地面。
 *   2. 覆盆高「包含」盆唇。
 *   3. 盆底、盆唇的寬度（見下面 r0、r1）。
 */
export function zhuchuMesh(D, z) {
  // 礎石：邊長 = 方，厚 = hou，往下移，讓頂面剛好在 y = 0
  // unweld：每個面用自己的頂點，整塊設成平滑著色時，方塊的面才不會被抹出漸層
  const block = unweld(translate(box(z.fang, z.hou, z.fang), [0, -z.hou, 0]));

  // 覆盆：用 lathe 轉出來。剖面是四分之一橢圓（外凸），像倒扣的盆
  const r0 = 0.8 * D;   // ⚠ 盆底半徑（暫定：直徑 1.6 倍柱徑）
  const r1 = 0.55 * D;  // ⚠ 盆唇半徑（暫定：比柱身半徑 0.5D 略大一點）
  const body = z.fupenH - z.chunH; // 盆身高度（扣掉盆唇）
  const profile = [];
  const steps = 6;
  for (let k = 0; k <= steps; k++) {
    const a = ((k / steps) * Math.PI) / 2;  // 0 → 90°
    // 底部是垂直往上，越往上越往內收，到頂變成水平
    profile.push([r1 + (r0 - r1) * Math.cos(a), body * Math.sin(a)]);
  }
  profile.push([r1, z.fupenH]); // 盆唇：垂直的一圈薄邊
  const basin = lathe(profile);

  // 合併成一個網格，整塊設成平滑著色（覆盆的曲面才會圓）。
  // 方塊已經 unweld 過，所以不會被一起抹圓
  return { ...merge(block, basin), smooth: true };
}

/**
 * 依參數產生整組構件。
 * @param {object} p
 * @param {number} p.columnHeight   柱高（分°）
 * @param {number} p.columnDiameter 柱徑（分°）
 * @param {'straight'|'suo'} p.columnShape 柱形
 * @param {number} p.taper 直柱的收分比例（0～0.2）
 * @param {number} p.cunPerFen 1 分° = 幾寸（材等決定；柱礎的條文用絕對尺寸，所以需要它）
 * @returns {Array<object>} 構件清單，每個構件是一筆純資料
 */
export function buildParts(p) {
  const H = p.columnHeight;
  const D = p.columnDiameter;
  if (!(p.cunPerFen > 0)) {
    throw new Error('buildParts 需要 p.cunPerFen（1 分° 是幾寸，由材等決定）');
  }
  const zc = zhuchuSize(D, p.cunPerFen);

  // ---- 各構件的高度位置（由下往上疊）----
  const yCol = zc.fupenH;              // 柱腳 = 盆唇頂（礎石頂面在地面 y = 0）
  const yLuDou = yCol + H;             // 櫨枓底 = 柱頭
  const yGong = yLuDou + 8 + 4;        // 栱底 = 櫨枓的 欹8 + 平4（栱卡在耳的槽口裡）
  const yOnNiDao = yGong + 15;         // 泥道栱頂（單材 15）
  const yOnHua = yGong + 21;           // 華栱頂（足材 21）

  const sanDou = () => dou({ len: 16, wid: 14, qi: 4, ping: 2, er: 4, inset: 2, slot: 'x' });
  const jiaoHuDou = () => dou({ len: 18, wid: 16, qi: 4, ping: 2, er: 4, inset: 2, slot: 'cross' });

  const parts = [
    {
      id: 'zhuchu', name: '柱礎', type: '基礎', material: '石',
      color: [0.62, 0.62, 0.6],
      mesh: zhuchuMesh(D, zc),
      position: [0, 0, 0], explode: [0, 0, 0],
      note: `「其方倍柱之徑」：方 ${zc.fang} 分°（${zc.fangChi.toFixed(2)} 尺）。`
        + `厚 ${zc.houChi.toFixed(2)} 尺（${zc.houRule}），埋在地面下。`
        + `覆盆高為方的十分之一（${+zc.fupenH.toFixed(1)} 分°），盆唇厚為覆盆高的十分之一。`
        + '⚠ 礎石是否齊地、盆的寬度，條文未載，為暫定。',
    },
    {
      id: 'zhu', name: '柱', type: '柱', material: '木',
      color: [0.6, 0.16, 0.12], // 朱紅
      mesh: lathe(columnProfile({ H, D, shape: p.columnShape, taper: p.taper })),
      position: [0, yCol, 0], explode: [0, 0, 0],
      note: p.columnShape === 'suo'
        ? '梭柱：上三分之一逐漸收小，柱頭直徑對齊櫨枓底（32 分°）。'
        : '直柱：柱頭依收分比例縮小。',
    },
    {
      id: 'ludou', name: '櫨枓', type: '枓', material: '木',
      color: [0.72, 0.52, 0.3],
      mesh: dou({ len: 32, wid: 32, qi: 8, ping: 4, er: 8, inset: 4, slot: 'cross' }),
      position: [0, yLuDou, 0], explode: [0, 50, 0],
      note: '「長廣各三十二分，高二十分」：耳八、平四、欹八，底四面各殺四分。十字開口承栱。',
    },
    {
      id: 'nidaogong', name: '泥道栱', type: '栱', material: '木',
      color: [0.78, 0.62, 0.38],
      mesh: gongMesh(GONG.nidao, 15),
      position: [0, yGong, 0], explode: [0, 100, 0],
      note: '「長六十二分，每頭以四瓣卷殺，每瓣長三分半」，單材（高 15 分°、厚 10 分°），沿面闊方向。'
        + '栱頭「上留六分，下殺九分」；兩頭及中心留坐枓處，其餘開栱眼深三分。⚠ 卷殺畫法、栱眼條文待核對。',
    },
    {
      id: 'huagong', name: '華栱', type: '栱', material: '木',
      color: [0.82, 0.66, 0.42],
      // 先沿 X 做好，再繞 Y 軸轉 90° → 長度改沿 Z（進深方向）
      mesh: rotate(gongMesh(GONG.hua, 21), 'y', 90),
      position: [0, yGong, 0], explode: [0, 150, 0],
      note: '「長七十二分，每頭以四瓣卷殺，每瓣長四分」，足材（高 21 分°），沿進深方向出跳。'
        + '和泥道栱十字相交（實物有卯口，這裡省略）。⚠ 足材的卷殺暫定一樣「下殺九分」，待核對。',
    },
    {
      id: 'sandou-l', name: '散枓（左）', type: '枓', material: '木',
      color: [0.72, 0.52, 0.3],
      mesh: sanDou(),
      position: [-23, yOnNiDao, 0], explode: [-40, 200, 0],
      note: '「長十六分，廣十四分，高十分」，順身開口，放在泥道栱端。',
    },
    {
      id: 'sandou-r', name: '散枓（右）', type: '枓', material: '木',
      color: [0.72, 0.52, 0.3],
      mesh: sanDou(),
      position: [23, yOnNiDao, 0], explode: [40, 200, 0],
      note: '「長十六分，廣十四分，高十分」，順身開口，放在泥道栱端。',
    },
    {
      id: 'jiaohudou-f', name: '交互枓（外）', type: '枓', material: '木',
      color: [0.72, 0.52, 0.3],
      mesh: jiaoHuDou(),
      position: [0, yOnHua, 28], explode: [0, 200, 45],
      note: '「長十八分，廣十六分」，十字開口，放在華栱跳頭。',
    },
    {
      id: 'jiaohudou-b', name: '交互枓（內）', type: '枓', material: '木',
      color: [0.72, 0.52, 0.3],
      mesh: jiaoHuDou(),
      position: [0, yOnHua, -28], explode: [0, 200, -45],
      note: '「長十八分，廣十六分」，十字開口，放在華栱裡跳。',
    },
  ];

  // 幫每個構件算好包圍盒尺寸（屬性面板要用）
  for (const part of parts) part.size = bboxSize(part.mesh);
  return parts;
}
