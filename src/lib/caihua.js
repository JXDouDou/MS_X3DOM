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
  danfen: {
    name: '丹粉刷飾',
    zhi: '#d4682f',   // 櫍：示意圖上和柱脚同色
    column: '#c4502a',
    source: '柱身通刷土朱；柱頭、柱脚以白緣道分界。'
      + '⚠ 顏色與分區比例依吳梅〈丹粉刷飾示意圖〉目測，非條文數字。',
    paint(g, c) {
      const TU_ZHU = '#c4502a';   // 土朱（柱身）
      const FOOT = '#d4682f';     // 柱脚：比柱身略淺一點（示意圖上看得出差別）
      const WHITE = '#f4efe4';    // 白粉

      // 1) 整根先刷土朱
      g.fillStyle = TU_ZHU;
      g.fillRect(0, 0, c.w, c.h);

      // 2) 柱脚：從柱腳到 footTop
      g.fillStyle = FOOT;
      c.band(0, c.zones.footTop);

      // 3) 白緣道：柱脚上緣一道、柱頭下緣一道，寬度固定（分°），不跟柱高拉長
      g.fillStyle = WHITE;
      c.band(c.zones.footTop, c.zones.footTop + c.zones.line);
      c.band(c.zones.headBottom - c.zones.line, c.zones.headBottom);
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
