// =============================================================
// 彩畫貼圖產生器：依構件的「實際尺寸」用 Canvas 畫一張貼圖
// -------------------------------------------------------------
// 為什麼不直接貼一張畫好的圖？
//   柱子變高時，整張圖會被拉長，白緣道也跟著變粗。
//   彩畫的規則是「緣道多寬、柱脚多高」，和柱子的總高無關。
//   所以每次尺寸變了，就照規則重新畫一張（和幾何「重新產生、不縮放」是同一個道理）。
//
// 流程：
//   lathe() 給的 uvSize = [圓周長, 剖面長]（分°）
//   → 開一張同比例的 canvas（1 分° = px 像素）
//   → 依各分區的高度填色、畫線
//   → 轉成 blob: 網址，交給 x3dom 的 <imagetexture>
// 這個檔案會碰 DOM（canvas），但不碰 x3dom。
// =============================================================
import { heightToV } from './column.js';

/** '#c4502a' → [0.77, 0.31, 0.16]（x3dom 的顏色是 0～1） */
export const hexToRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

/**
 * 彩畫種類。每一種：
 *   name    ：選單上的名字
 *   zhi     ：櫍的顏色（目前櫍只上單色）
 *   paint   ：在柱身的 canvas 上作畫的函式；null = 不貼圖，只用單色
 *   source  ：依據（讓使用者知道哪些是條文、哪些是目測）
 */
export const STYLES = {
  plain: {
    name: '素色（不上彩畫）',
    zhi: '#9a2a1f',
    column: '#9a2a1f',
    paint: null,
    source: '只有單一顏色，用來和彩畫比較。',
  },
  lengjian: {
    name: '青綠疊暈棱間裝',
    zhi: '#4f78cc',    // 櫍：「櫍作青暈蓮華」——蓮瓣還沒畫，先上二青單色
    column: '#4f9a3a',
    source: '「柱身內筍文，或素綠」：柱身素綠；「柱頭作四合青綠退暈如意頭」：柱頭一段（長隨額之廣）青疊暈；'
      + '「櫍作青暈蓮華」。⚠ 如意頭、蓮瓣的形狀還沒畫，先用色帶代替。',
    paint(g, c) {
      g.fillStyle = '#4f9a3a';                 // 柱身：素綠（二綠）
      g.fillRect(0, 0, c.w, c.h);
      // 柱頭：由上往下 大青 → 二青 → 青華（退暈），下緣一道粉線
      const z = c.zones, len = z.H - z.headBottom;
      [['#23409a', 0], ['#4f78cc', 1 / 3], ['#c9d8f2', 2 / 3]].forEach(([color, t]) => {
        g.fillStyle = color;
        c.band(z.headBottom, z.H - len * t);
      });
      g.fillStyle = '#f6f4ec';
      c.band(z.headBottom - z.line, z.headBottom);
    },
  },
  danfen: {
    name: '丹粉刷飾',
    zhi: '#e2793c',   // 櫍：原文沒有特別寫，暫和柱脚一樣刷丹
    column: '#b4482a',
    source: '「柱頭刷丹（柱腳同），長隨額之廣，上下並解粉線。柱身……通刷土朱。」'
      + '額廣 30 分°（廣加材一倍），所以柱頭、柱脚各 30 分°。⚠ 粉線寬度原文未載，暫定 1 分°。',
    paint(g, c) {
      const TU_ZHU = '#b4482a';   // 土朱（柱身）
      const DAN = '#e2793c';      // 丹（黃丹）：柱頭、柱脚
      const WHITE = '#f6f4ec';    // 粉線
      const z = c.zones;

      g.fillStyle = TU_ZHU;                       // 1) 柱身通刷土朱
      g.fillRect(0, 0, c.w, c.h);
      g.fillStyle = DAN;                          // 2) 柱頭、柱脚刷丹，長隨額之廣
      c.band(0, z.footTop);
      c.band(z.headBottom, z.H);
      g.fillStyle = WHITE;                        // 3) 上下並解粉線
      c.band(0, z.line);
      c.band(z.footTop - z.line, z.footTop);
      c.band(z.headBottom, z.headBottom + z.line);
    },
  },
};

/**
 * 單色小貼圖（4×4 像素）。
 * 為什麼單色還要貼圖？x3dom 打光時，「材質顏色」和「貼圖顏色」的算法不一樣，
 * 同一個色碼，一個用 diffuseColor、一個用貼圖，看起來深淺會差很多。
 * 櫍和柱身相鄰，所以櫍也用貼圖上色，兩者才會一致。
 * 顏色種類很少，所以同一個顏色只產生一次，一直重複使用（不會累積在記憶體）。
 */
const solidCache = new Map();
export function solidTexture(hex) {
  if (!solidCache.has(hex)) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 4;
    const g = canvas.getContext('2d');
    g.fillStyle = hex;
    g.fillRect(0, 0, 4, 4);
    // 這張圖很小，直接用 data: 網址（同步、不用等）
    solidCache.set(hex, canvas.toDataURL());
  }
  return solidCache.get(hex);
}

/**
 * 依柱子的尺寸畫一張貼圖。
 * @param {object} part   column.js 產生的柱構件（要有 mesh.uvSize、profile、zones）
 * @param {string} styleId STYLES 的 key
 * @returns {Promise<null | {url:string, w:number, h:number, px:number}>} 不需要貼圖時回傳 null
 */
export async function paintColumn(part, styleId) {
  const style = STYLES[styleId];
  if (!style?.paint) return null;

  const [uW, uH] = part.mesh.uvSize; // 圓周長、剖面長（分°）
  // 1 分° 幾像素：長邊不超過 2048（太大顯示卡吃不消），也不超過 8（夠清楚了）
  const px = Math.min(8, 2048 / Math.max(uW, uH));
  const w = Math.round(uW * px);
  const h = Math.round(uH * px);

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext('2d');

  // 給作畫函式用的小工具
  const c = {
    w, h, px,
    zones: part.zones,
    /** 柱身高度 y（分°）→ canvas 的第幾列。圖的最上面（row 0）= v 1 = 柱頭 */
    row: (y) => (1 - heightToV(part, y)) * h,
    /** 把高度 y0～y1（分°）之間塗滿目前的 fillStyle（整圈） */
    band(y0, y1) {
      const top = this.row(y1);
      const bottom = this.row(y0);
      g.fillRect(0, top, w, Math.max(1, bottom - top)); // 至少 1 像素，太細也看得到
    },
  };
  style.paint(g, c);

  // canvas → blob（二進位圖檔）→ blob: 網址（很短，適合放進 HTML 屬性）
  const blob = await new Promise((ok) => canvas.toBlob(ok));
  return { url: URL.createObjectURL(blob), w, h, px };
}

// =============================================================
// 第二部分：沿「輪廓」畫疊暈（栱、枓、昂、耍頭、方、額這類 extrude 出來的構件）
// -------------------------------------------------------------
// 依據：《營造法式》卷十四〈彩畫作制度〉
//   疊暈之法：「自淺色起，先以青華，次以三青，次以二青，次以大青；大青之內，用深墨壓心
//             （綠以深色草汁罩心，朱以深色紫礦罩心）；青華之外留粉地一暈。」
//   「凡枓栱、昂及樑、額之類，應外棱緣道並令深色在外，其華內剔地色並淺色在外，
//     與外棱封暈，令淺色相封。」
//   → 外棱緣道：深色貼著邊緣、往內漸淺；身內：淺色在外（和外棱的淺色相接）、往中心漸深。
//
// 作法（和形狀用同一份輪廓 mesh.outline，所以一定對齊）：
//   1. clip：把畫筆限制在輪廓裡面
//   2. 先整片塗上最中心的顏色（field）
//   3. 沿輪廓描邊：線寬的一半在輪廓外（被 clip 掉），一半在裡面 → 剛好是一條貼邊的色帶
//      從最裡面那條（最粗的線）先畫，最外面那條（最細的線）最後畫，蓋在上面
// =============================================================

/**
 * 色票。名稱依原文「取石色之法」：由淺到深 青華 → 三青 → 二青 → 大青（綠、朱同）。
 * ⚠ 色碼是示意值。書中〈原料、單色及色彩統計〉表有孟塞爾色值，之後可以換算得更準。
 */
const QING = { hua: '#c9d8f2', san: '#8eaee6', er: '#4f78cc', da: '#23409a' };
const LU = { hua: '#d6efbf', san: '#7cc35a', er: '#4f9a3a', da: '#2b6e2a' };
const ZHU = { hua: '#f4c2ae', er: '#e0603c', shen: '#b8281e' };  // 朱華粉、二朱、深朱
const MO = '#1d1d26';        // 墨（青的壓深）
const CAOZHI = '#1f4424';    // 深色草汁（綠的壓深）
const ZIKUANG = '#5b1d33';   // 紫礦（朱的壓深）
const FEN = '#f6f4ec';       // 粉（白）
const TU_ZHU = '#b4482a';    // 土朱
const HUANG_DAN = '#e2793c'; // 黃丹

/**
 * 把「一組疊暈」排成色帶：給這組的總寬和顏色（依序由外往內），平均分配寬度。
 * 例：group(1.5, [大青, 二青, 青華]) → [[0.5, 大青], [0.5, 二青], [0.5, 青華]]
 */
const group = (width, colors) => colors.map((c) => [width / colors.length, c]);

/**
 * 兩暈棱間裝：外棱一組疊暈 ＋ 身內一組疊暈（「兩暈」是兩組，不是兩個色階）。
 * 原文：
 *   「凡枓栱之類外棱緣廣二分。外棱用青疊暈者，身內用綠疊暈（外棱用綠者，身內用青）。
 *    其外棱緣道淺色在內，身內淺色在外。道壓粉線。」
 *   「外棱用青華、二青、大青，以墨壓深。身內用綠華、三綠、二綠、大綠，以草汁壓深。
 *    若綠在外緣，不用三綠。如青在身內，更加三青。」
 * 排法（由外往內）：壓深 → 深 … 淺（外棱，共 2 分°）→ 粉線 → 淺 … 深（身內）→ 壓深（中心）
 */
function liangYun(outerIsQing) {
  const outer = outerIsQing
    ? { colors: [QING.da, QING.er, QING.hua], press: MO }        // 外棱青：不用三青
    : { colors: [LU.da, LU.er, LU.hua], press: CAOZHI };         // 外棱綠：不用三綠
  const inner = outerIsQing
    ? { colors: [LU.hua, LU.san, LU.er, LU.da], press: CAOZHI }  // 身內綠：四色
    : { colors: [QING.hua, QING.san, QING.er, QING.da], press: MO }; // 身內青：更加三青
  return {
    name: `兩暈棱間裝（外棱${outerIsQing ? '青' : '綠'}、身內${outerIsQing ? '綠' : '青'}）`,
    source: '外棱緣廣二分，深色在外、淺色在內，以'
      + (outerIsQing ? '墨' : '草汁') + '壓深；道壓粉線；身內淺色在外，往中心漸深，以'
      + (outerIsQing ? '草汁' : '墨') + '壓深。⚠ 壓深線、粉線的寬度原文未載，暫定 0.2、0.3 分°。',
    layout({ depth }) {
      const W = 2;                               // 外棱緣廣二分
      const ink = 0.2, fen = 0.3;                // ⚠ 原文未載寬度
      const rest = Math.max(depth - W, 0.6);     // 身內可用的深度
      const n = inner.colors.length;
      return {
        bands: [
          [ink, outer.press],                    // 以墨（或草汁）壓深：最外一道
          ...group(W - ink - fen, outer.colors), // 外棱：深 → 淺
          [fen, FEN],                            // 道壓粉線
          ...group(rest * n / (n + 1), inner.colors), // 身內：淺 → 深
        ],
        field: inner.press,                      // 中心壓深
        side: outer.colors[0],                   // 側面（底面、卷殺面）用外棱最深的顏色
      };
    },
  };
}

/**
 * 三暈棱間裝 / 三暈帶紅棱間裝：外緣一組、次一組、當心一組。
 * 原文：
 *   「其外棱緣道用綠疊暈（淺色在內），次以青疊暈（淺色在外），當心又用綠疊暈者（深色在內），
 *    謂之三暈棱間裝。（皆不用二綠、三青，其外緣廣與五彩同。其內均作兩暈。）」
 *   五彩遍裝的緣道：「樑栿之類緣道，其廣二分。枓栱之類，其廣一分。」
 *   「若外棱緣道用青疊暈，次以紅疊暈（淺色在外，先用朱華粉，次用二朱，次用深朱，以紫礦壓深），
 *    當心用綠疊暈者，謂之三暈帶紅棱間裝。」
 */
function sanYun(withRed) {
  return {
    name: withRed ? '三暈帶紅棱間裝' : '三暈棱間裝',
    source: withRed
      ? '外緣青疊暈（深色在外），次紅疊暈（淺色在外，以紫礦壓深），當心綠疊暈；外緣廣與五彩同（枓栱一分、樑額二分），其內均作兩暈。'
      : '外緣綠疊暈（淺色在內），次青疊暈（淺色在外），當心綠疊暈（深色在內）；不用二綠、三青；外緣廣與五彩同（枓栱一分、樑額二分），其內均作兩暈。',
    layout({ depth, kind }) {
      const W = kind === 'liang' ? 2 : 1;            // 外緣廣與五彩同
      const fen = 0.2;                               // ⚠ 粉地一暈的寬度原文未載
      const half = Math.max(depth - W - fen, 1) / 2; // 其內均作兩暈
      const outer = withRed ? [QING.da, QING.er, QING.hua] : [LU.da, LU.san, LU.hua]; // 深在外
      const mid = withRed
        ? [...group(half * 0.9, [ZHU.hua, ZHU.er, ZHU.shen]), [half * 0.1, ZIKUANG]]  // 紅：淺在外，紫礦壓深
        : group(half, [QING.hua, QING.er, QING.da]);                                   // 青：淺在外，不用三青
      return {
        bands: [
          ...group(W, outer),
          [fen, FEN],                                // 青華（朱華）之外留粉地一暈
          ...mid,
          ...group(half * 2 / 3, [LU.hua, LU.san]),  // 當心綠：深色在內（不用二綠）
        ],
        field: LU.da,
        side: outer[0],
      };
    },
  };
}

/**
 * 丹粉刷飾。原文：
 *   「應材木之類，面上用土朱通刷，下棱用白粉闌界緣道（兩盡頭斜訛向下），下面用黃丹通刷
 *    （昂栱下面及耍頭正面同）。」
 *   「枓栱之類：隨材之廣分為八分，以一分為白緣道。其廣雖多，不得過一寸，雖狹不得過五分。」
 *   簷額：「若廣一尺以下者，分為五分；一尺五寸以下者，分為六分；二尺以上者分為七分。
 *          各當中以一分為八白……於額身內均之作七隔。其隔之長隨白之廣。（俗謂之七朱八白。）」
 */
const DANFEN = {
  name: '丹粉刷飾',
  source: '面上通刷土朱，下棱用白粉闌界緣道（材廣的八分之一，限五分至一寸），下面刷黃丹；額作七朱八白。'
    + '⚠ 緣道「兩盡頭斜訛向下」、栱頭白燕尾、耍頭望山子尚未畫。',
  layout: () => ({ bands: [], field: TU_ZHU, side: HUANG_DAN }),
  extra(c) {
    // 1) 下棱白緣道：只畫「朝下」的邊（外法向量往下），例如栱底、卷殺面、昂底、枓底
    let wb = 15 / 8;                                    // 材廣 15 分° 的八分之一
    if (c.cunPerFen) {                                  // 「不得過一寸，不得過五分」是絕對尺寸
      wb = Math.min(Math.max(wb, 0.5 / c.cunPerFen), 1 / c.cunPerFen);
    }
    const down = new Path2D();
    const pts = c.outline, n = pts.length;
    for (let i = 0; i < n; i++) {
      const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % n];
      const len = Math.hypot(x1 - x0, y1 - y0) || 1;
      const ny = -(x1 - x0) / len;                      // 逆時針輪廓：外法向量 = (dy, -dx) / 長度
      if (ny < -0.5) {                                  // 朝下（偏離正下方 60° 以內）
        down.moveTo(...c.toCanvas(x0, y0));
        down.lineTo(...c.toCanvas(x1, y1));
      }
    }
    c.g.lineWidth = 2 * wb * c.px;
    c.g.strokeStyle = FEN;
    c.g.lineCap = 'butt';
    c.g.stroke(down);

    // 2) 額：七朱八白
    if (c.isE) {
      const guang = c.maxY - c.minY;                    // 額廣（分°）
      const chi = (guang * (c.cunPerFen ?? 0.5)) / 10;  // 換成尺
      // 一尺五寸～二尺之間原文未載，⚠ 暫用六分
      const parts = chi <= 1 ? 5 : chi < 2 ? 6 : 7;
      const bw = guang / parts;                         // 八白的寬（「各當中以一分為八白」）
      const gap = bw;                                   // 「其隔之長隨白之廣」
      const bay = c.bay ?? 300;                         // 一間的長度（⚠ 示意值，和漫遊頁預設間廣相同）
      const whiteLen = (bay - 7 * gap) / 8;             // 一間裡 8 段白、7 段朱
      const yMid = (c.minY + c.maxY) / 2;
      c.g.fillStyle = FEN;
      // 柱子在 x = 0，往左右各排一間；最靠柱的白段伸進柱裡（「入柱白」）
      for (const s of [1, -1]) {
        for (let k = 0; k < 8; k++) {
          const a = k * (whiteLen + gap), b = a + whiteLen;
          const [x0, x1] = s > 0 ? [a, b] : [-b, -a];
          const [cx0, cy0] = c.toCanvas(x0, yMid + bw / 2);
          const [cx1, cy1] = c.toCanvas(x1, yMid - bw / 2);
          c.g.fillRect(cx0, cy0, cx1 - cx0, cy1 - cy0);
        }
      }
    }
  },
};

export const OUTLINE_STYLES = {
  none: { name: '不上彩畫', source: '構件用原本的木色。' },
  qingLu: liangYun(true),
  luQing: liangYun(false),
  sanYun: sanYun(false),
  sanYunHong: sanYun(true),
  danfen: DANFEN,
};

const outlineCache = new Map(); // 「彩畫種類 + 參數 + 輪廓」→ 畫好的結果。同樣的只畫一次，不會累積

/**
 * 輪廓的「最大內切距離」：形狀裡面離邊緣最遠的那一點，到邊緣有多遠（細長形狀約等於半個厚度）。
 * 用途：決定疊暈往內最多能排多深，剩下的中心才是「壓心」。
 * 作法：在包圍盒裡撒 48×48 個點，只看在輪廓內的點，算它到每一條邊的最短距離，取最大值。
 *       （精確解要用「中軸」演算法，這裡用取樣近似就夠了）
 */
function inradius(pts) {
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const N = 48;
  let best = 0;
  for (let i = 0; i <= N; i++) {
    for (let j = 0; j <= N; j++) {
      const x = x0 + ((x1 - x0) * i) / N, y = y0 + ((y1 - y0) * j) / N;
      let inside = false, dmin = Infinity;
      for (let k = 0; k < pts.length; k++) {
        const [ax, ay] = pts[k], [bx, by] = pts[(k + 1) % pts.length];
        // 射線法判斷點在不在多邊形裡：往右的水平射線穿過幾條邊（奇數 = 在裡面）
        if ((ay > y) !== (by > y) && x < ax + ((y - ay) * (bx - ax)) / (by - ay)) inside = !inside;
        // 點到線段的最短距離
        const dx = bx - ax, dy = by - ay;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
        dmin = Math.min(dmin, Math.hypot(x - ax - t * dx, y - ay - t * dy));
      }
      if (inside) best = Math.max(best, dmin);
    }
  }
  return best;
}

/**
 * 依構件的輪廓畫疊暈貼圖。
 * @param {object} mesh extrude() 產生的網格（要有 outline、uvSize）
 * @param {string} styleId OUTLINE_STYLES 的 key
 * @param {object} [opts]
 * @param {'dougong'|'liang'} [opts.kind='dougong'] 枓栱之類，或樑額之類（緣道寬度不同）
 * @param {boolean} [opts.isE] 是不是額（丹粉刷飾要畫七朱八白）
 * @param {number} [opts.cunPerFen] 1 分° 幾寸（「不得過一寸」這類絕對尺寸要用）
 * @returns {Promise<null | {url:string, sideUV:[number, number]}>}
 *   sideUV：側面該用的貼圖位置，交給 geometry.js 的 withSideUV()
 */
export function paintOutline(mesh, styleId, opts = {}) {
  const style = OUTLINE_STYLES[styleId];
  if (!style?.layout || !mesh.outline) return Promise.resolve(null);
  // 解析度：最多 16 px/分°，但長邊不超過 2048 像素（闌額、方很長，固定 16 會變成 5000 多像素）
  const px = Math.min(16, 2048 / Math.max(...mesh.uvSize));
  const o = { kind: 'dougong', ...opts };
  const key = [styleId, px, o.kind, o.isE, o.cunPerFen, JSON.stringify(mesh.outline)].join('|');
  if (!outlineCache.has(key)) outlineCache.set(key, drawOutline(mesh, style, px, o));
  return outlineCache.get(key);
}

async function drawOutline(mesh, style, px, opts) {
  const [w, h] = mesh.uvSize;
  const pts = mesh.outline;
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const minX = Math.min(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const { bands, field, side } = style.layout({ depth: inradius(pts), kind: opts.kind });

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * px);
  canvas.height = Math.round(h * px);
  const g = canvas.getContext('2d');

  // 輪廓（分°）→ canvas 座標。canvas 的 y 往下，所以用 maxY - y 上下翻過來
  // （和 extrude 的 UV「v = (y - 最下) / 高」對應：v = 1 在圖的最上面）
  const toCanvas = (x, y) => [(x - minX) * px, (maxY - y) * px];
  const path = new Path2D();
  pts.forEach(([x, y], i) => path[i ? 'lineTo' : 'moveTo'](...toCanvas(x, y)));
  path.closePath();

  // 輪廓外面（例如卷殺削掉的角落）先塗側面色，避免貼圖邊緣取樣時滲色
  g.fillStyle = side;
  g.fillRect(0, 0, canvas.width, canvas.height);

  g.save();
  g.clip(path);
  g.fillStyle = field;                             // 最中心的顏色
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.lineJoin = 'miter';                            // 轉角保持尖角（卷殺的瓣是折線，不是圓弧）
  // 每條色帶的「外緣距離」：累加寬度。第 i 條從 depth[i] 到 depth[i] + 寬
  const depth = [];
  let d = 0;
  for (const [bw] of bands) { depth.push(d); d += bw; }
  // 從最裡面那條開始畫：線寬 = 2 × 這條色帶的「內緣距離」
  for (let i = bands.length - 1; i >= 0; i--) {
    g.lineWidth = 2 * (depth[i] + bands[i][0]) * px;
    g.strokeStyle = bands[i][1];
    g.stroke(path);
  }
  // 額外的圖案（例如丹粉刷飾的下棱白緣道、七朱八白）
  style.extra?.({ g, px, toCanvas, outline: pts, minX, minY, maxY, ...opts });
  g.restore();

  // 側面色：在圖的左下角塗一小塊（4×4 像素），側面全部取這一點
  // （不管輪廓是什麼形狀都適用；矩形的話會蓋掉角落幾個像素，肉眼看不出來）
  g.fillStyle = side;
  g.fillRect(0, canvas.height - 4, 4, 4);
  const sideUV = [2 / canvas.width, 2 / canvas.height];

  const blob = await new Promise((ok) => canvas.toBlob(ok));
  return { url: URL.createObjectURL(blob), sideUV };
}
