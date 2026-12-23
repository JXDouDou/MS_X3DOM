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
  const assets = style.prepare ? await style.prepare() : {}; // 例如先載入華文 SVG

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
  style.paint(g, c, assets);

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
      const xs = c.outline.map((p) => p[0]), xMin = Math.min(...xs), xMax = Math.max(...xs);
      const bay = c.oneBay ? xMax - xMin : c.bay ?? 300; // 一間的長度（⚠ 300 是示意值，和漫遊頁預設間廣相同）
      const whiteLen = (bay - 7 * gap) / 8;             // 一間裡 8 段白、7 段朱
      const yMid = (c.minY + c.maxY) / 2;
      c.g.fillStyle = FEN;
      // 柱子在 x = 0，往左右各排一間；最靠柱的白段伸進柱裡（「入柱白」）。輪廓只有一間時，從最左邊往右排一次
      const x0Bay = c.oneBay ? xMin : 0;
      for (const s of c.oneBay ? [1] : [1, -1]) {
        for (let k = 0; k < 8; k++) {
          const a = x0Bay + k * (whiteLen + gap), b = a + whiteLen;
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
 * @param {boolean} [opts.oneBay] 額的輪廓剛好是一間（從一根柱到下一根柱）；不給的話是柱子在正中間、左右各一間
 * @param {number} [opts.cunPerFen] 1 分° 幾寸（「不得過一寸」這類絕對尺寸要用）
 * @param {number} [opts.variant] 五彩遍裝的間裝：0 = 紅地青棱、1 = 青地紅棱
 * @returns {Promise<null | {url:string, sideUV:[number, number]}>}
 *   sideUV：側面該用的貼圖位置，交給 geometry.js 的 withSideUV()
 */
export function paintOutline(mesh, styleId, opts = {}) {
  const style = OUTLINE_STYLES[styleId];
  if (!style?.layout || !mesh.outline) return Promise.resolve(null);
  // 解析度：最多 16 px/分°，但長邊不超過 2048 像素（闌額、方很長，固定 16 會變成 5000 多像素）
  // 特別細長的（十幾公尺的連檐）放寬到 4096：它很窄，總像素不多，不放寬的話 2 分° 的緣道會糊掉
  const [long, short] = [Math.max(...mesh.uvSize), Math.min(...mesh.uvSize)];
  const px = Math.min(16, (long > 1000 && long > 12 * short ? 4096 : 2048) / long);
  const o = { kind: 'dougong', ...opts };
  const key = [styleId, px, o.kind, o.isE, o.oneBay, o.cunPerFen, o.variant, JSON.stringify(mesh.outline)].join('|');
  if (!outlineCache.has(key)) outlineCache.set(key, drawOutline(mesh, style, px, o));
  return outlineCache.get(key);
}

async function drawOutline(mesh, style, px, opts) {
  const [w, h] = mesh.uvSize;
  const pts = mesh.outline;
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const minX = Math.min(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const depthIn = inradius(pts);
  const { bands, field, side, pattern } = style.layout({ depth: depthIn, kind: opts.kind, variant: opts.variant });
  const assets = style.prepare ? await style.prepare(opts) : {}; // 例如先載入華文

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
  if (pattern && assets.motif) {                   // 中間鋪華文（碾玉裝、五彩遍裝）
    tileMotif({ g, px, toCanvas }, assets.motif, pattern.tileH, [minX, minX + w], (minY + maxY) / 2);
  } else {
    g.fillStyle = field ?? side;                   // 最中心的顏色
    g.fillRect(0, 0, canvas.width, canvas.height);
  }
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

// =============================================================
// 第三部分：華文（碾玉裝、五彩遍裝「內施五彩諸華」用的花紋）
// -------------------------------------------------------------
// 來源：tools/models 裡的海石榴華 SVG（⚠ 圖片來源與授權未確認，目前只在本機開發時讀得到；
//       build 之後的網站沒有這些檔案，會自動改用程式畫的簡化華文）。
// 步驟：讀 SVG 文字 →（碾玉裝）依亮度換色 → 畫進 canvas → 找出外框色帶的寬度，只裁中間的華文
// =============================================================

const MOTIF_FILES = {
  hong: './motifs/punica1_1920.svg',  // 紅地海石榴華
  qing: './motifs/1-1-3-1_1920.svg',  // 青地（深藍底）
};

/**
 * 碾玉裝的換色：「淡綠地上描華，用深青剔地」—— 華是淡綠、深淺不同的綠，地是深青。
 * 依原本顏色的亮度分四級（⚠ 分級門檻是試出來的）。
 */
function nianyuColor(hex) {
  const [r, g, b] = hexToRgb('#' + hex);
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  if (lum > 0.8) return 'e8f4dc';   // 最亮：粉綠（綠華合粉）
  if (lum > 0.62) return 'a9d98a';  // 三綠
  if (lum > 0.45) return '5fae45';  // 二綠
  return '1d3b8c';                  // 暗的（原本的紅地、深色線）：深青剔地
}

const motifCache = new Map();

/**
 * 載入華文，回傳「只有中間華文」的 canvas（可以直接 drawImage）。
 * @param {'hong'|'qing'} key 哪一張
 * @param {'wucai'|'nianyu'} mode 五彩用原色；碾玉換成青綠
 * @returns {Promise<{img: HTMLCanvasElement, ground: string}>}
 */
export function loadMotif(key, mode) {
  const k = key + '|' + mode;
  if (!motifCache.has(k)) motifCache.set(k, buildMotif(key, mode));
  return motifCache.get(k);
}

async function buildMotif(key, mode) {
  try {
    const res = await fetch(MOTIF_FILES[key]);
    if (!res.ok) throw new Error(res.status);
    let text = await res.text();
    if (mode === 'nianyu') text = text.replace(/fill:#([0-9a-fA-F]{6})/g, (_, h) => 'fill:#' + nianyuColor(h));
    const url = URL.createObjectURL(new Blob([text], { type: 'image/svg+xml' }));
    const img = new Image();
    img.src = url;
    await img.decode();
    URL.revokeObjectURL(url);
    const w = img.naturalWidth, h = img.naturalHeight;
    const full = document.createElement('canvas');
    full.width = w; full.height = h;
    const g = full.getContext('2d');
    g.drawImage(img, 0, 0, w, h);
    // 找外框：沿左邊中線往右讀，第一段寬度 ≥ 25 像素的同色區域就是華文的地（同 spike 的做法）
    const row = g.getImageData(0, Math.floor(h / 2), 200, 1).data;
    let start = 0, runStart = 0, inset = 80;
    for (let x = 1; x < 200; x++) {
      const d = Math.abs(row[4 * x] - row[4 * start]) + Math.abs(row[4 * x + 1] - row[4 * start + 1])
        + Math.abs(row[4 * x + 2] - row[4 * start + 2]);
      if (d > 36) { start = x; runStart = x; }
      else if (x - runStart >= 25) { inset = runStart; break; }
    }
    inset += 8; // 再往內縮一點，避免留到外框最內圈的色線（華文一層層接起來時會變成一條線）
    const crop = document.createElement('canvas');
    crop.width = w - 2 * inset; crop.height = h - 2 * inset;
    crop.getContext('2d').drawImage(full, inset, inset, crop.width, crop.height, 0, 0, crop.width, crop.height);
    const p = g.getImageData(inset + 3, Math.floor(h / 2), 1, 1).data;
    const ground = '#' + [p[0], p[1], p[2]].map((v) => v.toString(16).padStart(2, '0')).join('');
    return { img: crop, ground };
  } catch (e) {
    console.warn('華文 SVG 讀不到，改用簡化華文：', e.message);
    return fallbackMotif(key, mode);
  }
}

/** 讀不到 SVG 時的簡化華文：一條波浪枝條，上下交錯長出四瓣花（程式畫的，不是原圖） */
function fallbackMotif(key, mode) {
  const W = 600, H = 200;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  const pal = mode === 'nianyu'
    ? { ground: '#1d3b8c', stem: '#5fae45', petal: '#a9d98a', heart: '#e8f4dc' }
    : key === 'qing'
      ? { ground: '#14284f', stem: '#4f9a3a', petal: '#e0603c', heart: '#f2c94c' }
      : { ground: '#a84848', stem: '#4f9a3a', petal: '#4f78cc', heart: '#f2c94c' };
  g.fillStyle = pal.ground; g.fillRect(0, 0, W, H);
  g.strokeStyle = pal.stem; g.lineWidth = 10;
  g.beginPath();
  for (let x = 0; x <= W; x += 5) g.lineTo(x, H / 2 + 40 * Math.sin((x / W) * 4 * Math.PI));
  g.stroke();
  for (let k = 0; k < 4; k++) {
    const x = (k + 0.5) * (W / 4), y = H / 2 + (k % 2 ? 40 : -40);
    g.fillStyle = pal.petal;
    for (let a = 0; a < 4; a++) {
      g.beginPath();
      g.ellipse(x + 22 * Math.cos((a * Math.PI) / 2), y + 22 * Math.sin((a * Math.PI) / 2), 20, 13, (a * Math.PI) / 2, 0, 2 * Math.PI);
      g.fill();
    }
    g.fillStyle = pal.heart; g.beginPath(); g.arc(x, y, 10, 0, 2 * Math.PI); g.fill();
  }
  return { img: c, ground: pal.ground };
}

/**
 * 把華文鋪滿目前的 clip 範圍：圖高 = tileH（分°），寬照原圖比例，左右上下重複，垂直置中。
 * @param {object} c drawOutline 給的工具（g、px、toCanvas、minX、minY、maxY…）
 */
function tileMotif(c, motif, tileH, xRange, yMid) {
  const th = tileH * c.px;
  const tw = th * (motif.img.width / motif.img.height);
  c.g.fillStyle = motif.ground;
  c.g.fillRect(0, 0, c.g.canvas.width, c.g.canvas.height);
  const [cx0] = c.toCanvas(xRange[0], 0);
  const [cx1] = c.toCanvas(xRange[1], 0);
  const [, cyMid] = c.toCanvas(0, yMid);
  const rows = Math.ceil(c.g.canvas.height / th / 2) + 1;
  for (let j = -rows; j <= rows; j++) {
    for (let x = cx0 + ((cx1 - cx0) % tw) / 2 - tw; x < cx1; x += tw) {
      c.g.drawImage(motif.img, x, cyMid - th / 2 + j * th, tw, th);
    }
  }
}

/**
 * 碾玉裝、五彩遍裝（構件：枓栱、昂、方、額）。原文：
 *   五彩遍裝：「樑栱之類，外棱四周皆留緣道，用青綠或朱疊暈（樑栿之類緣道，其廣二分。枓栱之類，其廣一分），
 *            內施五彩諸華，間雜用朱或青綠剔地，外留空緣，與外緣道封暈（其空緣之廣，減外緣道三分之一）。」
 *   間裝之法：「青地上華文以赤黃紅綠相間，外棱用紅疊暈。紅地上華文青綠，心內以紅相間，外棱用青或綠疊暈。」
 *   碾玉裝：「樑栱之類外棱四周皆留緣道（緣道之廣並同五彩之製），用青或綠疊暈。
 *            如綠緣內於淡綠地上描華，用深青剔地，外留空緣，與外緣道封暈。」
 *   緣道狹小：「緣道等狹小或在高遠處，即不用三青等及深色壓罩。」→ 緣道只用三色、不壓深
 */
function huaStyle(kind) {
  const isWucai = kind === 'wucai';
  return {
    name: isWucai ? '五彩遍裝' : '碾玉裝',
    source: isWucai
      ? '外棱緣道疊暈（枓栱一分、樑額二分，深色在外），外留空緣（減緣道三分之一），內施海石榴華。'
        + '間裝：紅地華文配青疊暈外棱、青地華文配紅疊暈外棱，構件之間交錯。⚠ 華文借用 tools/models 的 SVG。'
      : '外棱緣道青疊暈（枓栱一分、樑額二分，深色在外），外留空緣，內「淡綠地上描華，用深青剔地」。'
        + '⚠ 華文是把海石榴華 SVG 依亮度改成青綠。',
    async prepare(opts) {
      if (!isWucai) return { motif: await loadMotif('hong', 'nianyu') };
      return { motif: await loadMotif(opts.variant === 1 ? 'qing' : 'hong', 'wucai') };
    },
    layout({ depth, kind: k, variant }) {
      const W = k === 'liang' ? 2 : 1;                 // 緣道之廣：樑栿二分、枓栱一分
      const kong = (W * 2) / 3;                        // 空緣之廣減外緣道三分之一
      const fen = 0.15;                                // 青華之外留粉地一暈（⚠ 寬度未載）
      // 外棱：五彩依地色選（紅地 → 青，青地 → 紅）；碾玉用青。深色在外
      const outer = isWucai && variant === 1 ? [ZHU.shen, ZHU.er, ZHU.hua] : [QING.da, QING.er, QING.hua];
      return {
        bands: [...group(W, outer), [fen, FEN], [kong, isWucai ? FEN : '#e8f4dc']], // 空緣：淺色，和緣道封暈
        field: null,                                   // 中間鋪華文
        pattern: { tileH: Math.max(2 * (depth - W - fen - kong), 3) },
        side: outer[0],
      };
    },
  };
}
OUTLINE_STYLES.nianyu = huaStyle('nianyu');
OUTLINE_STYLES.wucai = huaStyle('wucai');

// =============================================================
// 第四部分：柱子的錦、華文與櫍的蓮華
// =============================================================

/**
 * 細錦（簡化）：菱格地，格線用粉，格心點朱 —— 用來表示「柱頭作細錦或瑣文」。
 * ⚠ 原文的錦文有很多種（瑣子、簟文、羅地龜文、四出……），這裡先用一種最簡單的菱格。
 */
function drawJin(g, c, y0, y1, pal = { ground: '#23409a', line: '#f6f4ec', dot: '#e0603c' }) {
  const top = c.row(y1), bottom = c.row(y0);
  g.save();
  g.beginPath(); g.rect(0, top, c.w, bottom - top); g.clip();
  g.fillStyle = pal.ground; g.fillRect(0, top, c.w, bottom - top);
  const cell = 6 * c.px;                                   // 一格 6 分°
  const n = Math.max(1, Math.round(c.w / cell));           // 圓周上剛好排整數格，接縫才對得上
  const cw = c.w / n;
  g.strokeStyle = pal.line; g.lineWidth = Math.max(1, 0.5 * c.px);
  for (let i = -n; i <= 2 * n; i++) {
    g.beginPath(); g.moveTo(i * cw, bottom); g.lineTo(i * cw + (bottom - top), top); g.stroke();
    g.beginPath(); g.moveTo(i * cw, top); g.lineTo(i * cw + (bottom - top), bottom); g.stroke();
  }
  g.fillStyle = pal.dot;
  for (let i = 0; i < n; i++) {
    for (let y = bottom - cw / 2; y > top; y -= cw) {
      g.beginPath(); g.arc((i + 0.5) * cw, y, 0.8 * c.px, 0, 2 * Math.PI); g.fill();
    }
  }
  g.restore();
}

/** 一道疊暈帶（例如「錦之上下作青紅或綠疊暈一道」）：由 y0 往 y1 排 colors */
function yunBand(g, c, y0, y1, colors) {
  const step = (y1 - y0) / colors.length;
  colors.forEach((col, i) => { g.fillStyle = col; c.band(y0 + i * step, y0 + (i + 1) * step); });
}

/** 華文繞柱一圈：每圈排整數張（接縫對得上），一層一層往上 */
function wrapMotif(g, c, motif, y0, y1, tileH) {
  g.fillStyle = motif.ground;
  c.band(y0, y1);
  const rows = Math.max(1, Math.round((y1 - y0) / tileH));
  const rowH = (y1 - y0) / rows;
  const perRound = Math.max(1, Math.round(c.w / (rowH * c.px * (motif.img.width / motif.img.height))));
  const tw = c.w / perRound;
  for (let r = 0; r < rows; r++) {
    const top = c.row(y0 + (r + 1) * rowH), bottom = c.row(y0 + r * rowH);
    for (let i = 0; i < perRound; i++) g.drawImage(motif.img, i * tw, top, tw, bottom - top);
  }
}

STYLES.wucai = {
  name: '五彩遍裝',
  zhi: '#4f78cc',
  column: '#a84848',
  lotus: { petals: [QING.hua, QING.er, QING.da], press: MO, ground: '#a84848' }, // 「櫍作青瓣……疊暈蓮華」
  source: '「柱頭作細錦或瑣文，柱身自柱櫍上亦作細錦，與柱頭相應，錦之上下作青紅或綠疊暈一道。'
    + '其身內作海石榴等華。」「櫍作青瓣或紅瓣疊暈蓮華。」柱頭、柱脚錦長暫用額廣 30 分°。'
    + '⚠ 錦先用簡化菱格；錦的長度原文未載。',
  prepare: async () => ({ motif: await loadMotif('hong', 'wucai') }),
  paint(g, c, a) {
    const z = c.zones;
    wrapMotif(g, c, a.motif, z.footTop, z.headBottom, 45);   // 身內海石榴華（一層約 45 分°高）
    drawJin(g, c, 0, z.footTop);                              // 柱脚細錦
    drawJin(g, c, z.headBottom, z.H);                         // 柱頭細錦
    const yun = [QING.da, QING.er, QING.hua];                 // 錦之上下作青疊暈一道（每道 2 分°）
    yunBand(g, c, z.footTop, z.footTop + 2, yun);
    yunBand(g, c, z.headBottom - 2, z.headBottom, [...yun].reverse());
  },
};

STYLES.nianyu = {
  name: '碾玉裝',
  zhi: '#4f78cc',
  column: '#4f9a3a',
  lotus: { petals: [QING.hua, QING.er, QING.da], press: MO, ground: '#1d3b8c' }, // 「櫍作紅暈或青暈蓮華」
  source: '「柱碾玉，或間白畫，或素綠。柱頭用五彩錦（或只碾玉）。櫍作紅暈或青暈蓮華。」'
    + '柱頭錦長暫用額廣 30 分°。⚠ 碾玉華文是 SVG 依亮度換色的。',
  prepare: async () => ({ motif: await loadMotif('hong', 'nianyu') }),
  paint(g, c, a) {
    const z = c.zones;
    wrapMotif(g, c, a.motif, 0, z.headBottom, 45);            // 柱身碾玉
    drawJin(g, c, z.headBottom, z.H, { ground: '#b8281e', line: '#f2c94c', dot: '#4f78cc' }); // 柱頭五彩錦
    yunBand(g, c, z.headBottom - 2, z.headBottom, [QING.hua, QING.er, QING.da]);
  },
};

const zhiCache = new Map();

/**
 * 櫍的疊暈蓮華：繞一圈排 16 片蓮瓣，每片「淺色在外，以深色壓心」（原文：華葉等暈，並淺色在外，以深色壓心）。
 * @param {object} part 櫍（lathe 產生，有 uvSize）
 * @param {string} styleId STYLES 的 key（要有 lotus）
 * @returns {Promise<string|null>} 貼圖網址；同樣的尺寸只畫一次
 */
export function paintZhi(part, styleId) {
  const lotus = STYLES[styleId]?.lotus;
  if (!lotus) return Promise.resolve(null);
  const key = styleId + '|' + part.mesh.uvSize.join(',');
  if (!zhiCache.has(key)) zhiCache.set(key, drawLotus(part.mesh.uvSize, lotus));
  return zhiCache.get(key);
}

async function drawLotus([uW, uH], lotus) {
  const px = 12;
  const w = Math.round(uW * px), h = Math.round(uH * px);
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const g = canvas.getContext('2d');
  g.fillStyle = lotus.ground;
  g.fillRect(0, 0, w, h);
  const N = 16, pw = w / N;
  for (let i = 0; i < N; i++) {
    // 一片蓮瓣：底部兩點，往上收成圓頭（仰蓮）。⚠ 仰蓮或覆蓮、瓣數，原文未載
    const x0 = i * pw + pw * 0.06, x1 = (i + 1) * pw - pw * 0.06, xm = (x0 + x1) / 2;
    const petal = new Path2D();
    petal.moveTo(x0, h);
    petal.bezierCurveTo(x0, h * 0.35, xm - pw * 0.25, h * 0.05, xm, h * 0.05);
    petal.bezierCurveTo(xm + pw * 0.25, h * 0.05, x1, h * 0.35, x1, h);
    petal.closePath();
    g.save();
    g.clip(petal);
    g.fillStyle = lotus.press;                         // 中心壓深
    g.fillRect(0, 0, w, h);
    const bw = pw * 0.11;                              // 每暈寬（約瓣寬的 11%）
    for (let k = lotus.petals.length - 1; k >= 0; k--) { // 外淺內深：最外面那暈最後畫
      g.lineWidth = 2 * bw * (k + 1);
      g.strokeStyle = lotus.petals[k];
      g.stroke(petal);
    }
    g.restore();
  }
  const blob = await new Promise((ok) => canvas.toBlob(ok));
  return URL.createObjectURL(blob);
}

// =============================================================
// 第五部分：圓料（椽、槫、蜀柱）
// -------------------------------------------------------------
// 依據卷十四：
//   棱間裝  ：「椽素綠身，其頭作明珠蓮華」
//   五彩遍裝：「如飛子遍地華，即椽用素地錦」—— 這裡的飛子已經鋪滿華文，所以椽用錦（和柱頭一樣先用簡化菱格）
//   碾玉裝  ：椽頭作明珠或蓮華，身內「碾玉或素綠」，這裡用素綠
//   丹粉刷飾：「柱身、椽、檩……皆通刷土朱」，椽頭刷丹
// ⚠ 槫（檩）只有丹粉刷飾寫到，其他幾種暫時和椽身畫得一樣；蜀柱沒有單獨寫，暫時跟著柱身的顏色；
//   寶瓶卷十四沒有提到，暫時當成蜀柱處理。
// 貼圖的排法（和 tools/stl-to-x3d-inst.mjs 的 rodInfo 一致）：下面 3/4 是身（橫 = 繞一圈、直 = 長），上面 1/4 是頭
// =============================================================
const LIANHUA = { ground: '#1d3b8c', petals: [QING.hua, QING.er, QING.da], zhu: FEN };
const SU_LU = { body: LU.er, head: LIANHUA, post: LU.er };
const ROD_STYLES = {
  qingLu: SU_LU, luQing: SU_LU, sanYun: SU_LU, sanYunHong: SU_LU,
  danfen: { body: TU_ZHU, head: HUANG_DAN, post: TU_ZHU },
  nianyu: { body: LU.er, head: LIANHUA, post: LU.er },
  wucai: { body: LU.er, jin: true, head: { ...LIANHUA, ground: ZHU.shen }, post: '#a84848' },
};
const rodCache = new Map();
/**
 * @param {number[]} size 圓周長、長度（分°）
 * @param {string} styleId OUTLINE_STYLES 的 key
 * @param {'chuan'|'tuan'|'post'} role 椽（有椽頭）、槫、蜀柱之類的短柱
 * @returns {Promise<string|null>} 貼圖網址
 */
export function paintRod([C, len], styleId, role) {
  const st = ROD_STYLES[styleId];
  if (!st) return Promise.resolve(null);
  const jin = st.jin && role !== 'post';
  // 單色的身和長短無關，全部共用一張；有錦的才依長度（10 分° 一級）各畫一張
  const L = jin ? Math.max(10, Math.round(len / 10) * 10) : 40;
  const key = [styleId, role, jin && Math.round(C), L].join('|');
  if (!rodCache.has(key)) rodCache.set(key, drawRod(Math.round(C), L, st, role, jin));
  return rodCache.get(key);
}

async function drawRod(C, len, st, role, jin) {
  const canvas = document.createElement('canvas');
  const w = canvas.width = 128;
  const px = w / C;                                   // 身：1 分° 幾像素
  // 一般椽 3 公尺多，1536 夠用；槫有十幾公尺，放寬到 3072，菱格才不會糊成一片
  const bodyH = Math.min(role === 'tuan' ? 3072 : 1536, Math.max(96, Math.round(len * px)));
  const h = canvas.height = Math.round(bodyH / 0.75);
  const headH = h - bodyH;
  const g = canvas.getContext('2d');
  g.fillStyle = role === 'post' ? st.post : st.body;
  g.fillRect(0, 0, w, h);
  if (jin) drawJin(g, { w, px, row: (y) => h - (y / len) * bodyH }, 0, len);
  if (role === 'chuan') {
    // 椽頭：畫在 100×100 的方格裡，再壓成頭那一區的大小
    g.save();
    g.beginPath(); g.rect(0, 0, w, headH); g.clip();
    g.scale(w / 100, headH / 100);
    const hd = st.head;
    g.fillStyle = hd.ground ?? hd;
    g.fillRect(0, 0, 100, 100);
    if (hd.petals) {
      const N = 8;                                    // ⚠ 瓣數原文未載
      for (let i = 0; i < N; i++) {
        g.save();
        g.translate(50, 50); g.rotate((i * 2 * Math.PI) / N);
        hd.petals.forEach((col, k) => {               // 淺色在外、深色壓心
          g.fillStyle = col;
          g.beginPath(); g.ellipse(0, -29, 11 - k * 3, 17 - k * 4.5, 0, 0, 2 * Math.PI); g.fill();
        });
        g.restore();
      }
      g.fillStyle = MO; g.beginPath(); g.arc(50, 50, 15, 0, 2 * Math.PI); g.fill();
      g.fillStyle = hd.zhu; g.beginPath(); g.arc(50, 50, 12, 0, 2 * Math.PI); g.fill(); // 明珠
    }
    g.restore();
  }
  const blob = await new Promise((ok) => canvas.toBlob(ok));
  return URL.createObjectURL(blob);
}
