# 營造法式數位平台

**繁體中文** | [English](README.en.md)

在瀏覽器裡看宋代《營造法式》的木構建築：走進殿堂、點構件看名稱、替整棟換彩畫。不用安裝任何軟體。

**線上版：<https://jxdoudou.github.io/MS_X3DOM/>**

![大樣模型，丹粉刷飾](.github/images/hall-danfen.jpg)

## 可以做什麼

| 頁面 | 內容 |
|---|---|
| [建築漫遊](https://jxdoudou.github.io/MS_X3DOM/walk.html?source=open) | 第一人稱走進殿堂，或環繞觀看。點構件會顯示名稱、尺寸和相關條文，也能替木構件換彩畫 |
| [彩畫鋪作](https://jxdoudou.github.io/MS_X3DOM/puzuo.html) | 一整組柱頭鋪作（栱、昂、耍頭、方、椽、飛子），可以換彩畫、拆開 |
| [彩畫柱](https://jxdoudou.github.io/MS_X3DOM/column.html) | 柱礎、櫍、柱身；貼圖依柱子尺寸重新畫 |
| [構件實驗室](https://jxdoudou.github.io/MS_X3DOM/lab.html) | 用滑桿調材等、柱高、柱徑，即時重新產生柱與枓栱 |

漫遊頁的大樣是「殿七副五（七間）廈兩頭造」，拆成 15,134 塊構件，其中 13,144 塊有名稱。

## 展示圖

| 青綠疊暈棱間裝 | 丹粉刷飾的簷下 |
|---|---|
| ![整棟換成青綠疊暈棱間裝](.github/images/hall-qinglu.jpg) | ![丹粉刷飾的枓栱、椽和闌額](.github/images/eaves-danfen.jpg) |
| **依構件名稱上色** | **彩畫鋪作** |
| ![枓、栱、額、梁各用一種顏色](.github/images/names.jpg) | ![單獨一組柱頭鋪作](.github/images/puzuo.jpg) |

## 漫遊頁怎麼操作

- **移動**：先點一下畫面，再用 `W` `A` `S` `D`；`Shift` 加速，`Q` / `E` 降低／升高視線。
- **轉頭**：拖曳滑鼠。
- **看構件**：點一下構件，同一種的會一起亮起來，右側顯示資訊。
- **換模型**：右側「來源」可以選示範殿堂（能調面闊、進深、柱高）或北科大大樣。
- **換彩畫**：選了大樣之後，在「彩畫」選單切換；整棟重畫要等幾秒。

## 在自己的電腦執行

需要 [Node.js](https://nodejs.org/) 22.12 以上。3D 引擎 x3dom 從網路載入，所以執行時要連網。

```bash
git clone https://github.com/JXDouDou/MS_X3DOM.git
cd MS_X3DOM
npm install
npm run dev
```

打開 <http://localhost:5173>。改程式後，頁面會自動重新整理。

要產生正式版網站，執行 `npm run build`，結果在 `dist/`。推送到 `main` 分支時，GitHub Actions 會自動更新線上版。

## 檔案結構

| 位置 | 作用 |
|---|---|
| `index.html` | 首頁 |
| `walk.html`、`src/walk.js` | 建築漫遊 |
| `puzuo.html`、`src/puzuo.js` | 彩畫鋪作 |
| `column.html`、`src/column.js` | 彩畫柱 |
| `lab.html`、`src/lab.js` | 構件實驗室 |
| `src/lib/geometry.js` | 幾何產生器：尺寸 → 頂點、面、貼圖座標 |
| `src/lib/bracket.js`、`column.js`、`puzuo.js`、`hall.js` | 構件規則：枓栱、柱、整組鋪作、示範殿堂（單位：分°） |
| `src/lib/caihua.js` | 彩畫規則：依卷十四畫出貼圖 |
| `src/lib/x3d-scene.js`、`walker.js` | 3D 場景、第一人稱控制 |
| `src/data/cai-deng.json` | 材等表 |
| `public/open-models/` | 大樣模型，以及構件名稱與分類 |
| `tools/` | 模型轉換工具，說明見 [tools/README.md](tools/README.md) |

`tools/outfit_test_py/` 是另外的梭柱曲線小工具，要用 Python 3.11，網站本身不需要：

```powershell
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
streamlit run tools/outfit_test_py/suo_curve_app.py
```

## 考據說明

- 彩畫依《營造法式》卷十四，枓、栱的命名依卷四的尺寸比對。
- 條文沒寫清楚的地方是推測，在程式註解和頁面上標「⚠」或「推測」。例如槫和蜀柱的彩畫顏色，是比照椽和柱。
- 構件名稱還沒有經過專家逐一確認，引用前請自行核對。

## 模型來源與授權

大樣模型來自國立臺北科技大學的 [Yingzao Fashi 營造法式](https://tjhsieh.github.io/yingzaofashi-x3d/)（`99_001`「殿七副五（七間）廈兩頭造」），以 [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/deed.zh-hant) 授權：要標示出處、不能商用、改作後沿用相同授權。

本專案把它拆成單一構件、合併同款、略為簡化，並加上貼圖座標。`public/open-models/` 的檔案和上面的大樣截圖沿用同一個授權。

程式碼還沒有指定授權。`public/motifs/` 的花紋圖樣來源與授權尚待確認，請勿另外取用。
