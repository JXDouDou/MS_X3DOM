# 模型轉換工具

把外部模型（X3D、STL）轉成漫遊頁能點選、能上彩畫的版本。一般使用網站**不需要**看這份；要換模型、改構件名稱時才需要。

[← 回到專案首頁](../README.md)

## 公開版大樣（教授網站的 X3D）

網站上的大樣用的是 [Yingzao Fashi 營造法式](https://tjhsieh.github.io/yingzaofashi-x3d/)（國立臺北科技大學）的 `99_001.x3d`「殿七副五（七間）廈兩頭造」，授權 [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/deed.zh-hant)：要標出處、不能商用、改作後用相同授權。`public/open-models/` 是轉換後的版本，沿用同一個授權。

原始檔從[這裡](https://github.com/tjhsieh/yingzaofashi-x3d/blob/main/x3d/model_x3d/99_001.x3d)下載，放到 `raw/prof_99_001/`，再執行：

```bash
node tools/stl-to-x3d-inst.mjs raw/prof_99_001/99_001.x3d public/open-models/dayang-99.x3d --merge --ratio 0.1 --err 0.004 --credit "模型：國立臺北科技大學，https://tjhsieh.github.io/yingzaofashi-x3d/ 的 99_001「殿七副五（七間）廈兩頭造」，CC BY-NC-SA 4.0；本檔經拆件、合併、簡化與加上貼圖座標"
node tools/dayang-groups.mjs public/open-models/dayang-99.json public/open-models/dayang-99-groups.json --labels tools/dayang-99-labels.json
```

打開 `walk.html?source=open`。輸入是 `.x3d` 時，轉換器會多做兩件事：記住每塊屬於哪個 SketchUp 元件；把互相碰到的構件切開（先看共用的「邊」；下昂和墊在它上下的小構件，再從正面沿接觸面切一次，`splitPlate`），所以鋪作可以拆成單一的枓、栱、昂。在正中央（x = 0）斷成兩半的額會接回一根。`--err 0.004` 是簡化時最多偏離原形 4 公釐。彩畫要用的正面輪廓也在這一步找：先看頂點（`extrusionInfo`），找不到再改看剪影（`plateInfo`，給有栱眼的華栱、慢栱和下昂用）；好幾個構件黏成一塊的會跳過，維持單色。

`tools/dayang-99-labels.json` 是**人工標註**：自動比對叫不出名字的構件（椽、飛子、下昂、闌額…），對照教授網站的單件樣本（圖樣 1～25）逐一認出來，每筆都寫了法式條文和判斷依據。要改名稱就改這份再重跑上面第二行，不會被覆蓋。家族編號旁邊的 `size` 是核對用的：模型重新轉換後對不上，會警告並跳過。

## 轉換 SketchUp 匯出的 STL（舊版大樣，只在本機）

原始檔放在 `raw/`（不進 Git），轉出來的檔案放在 `public/models/`：

```bash
node --max-old-space-size=8192 tools/stl-to-x3d.mjs raw/dayang_v8.stl public/models/dayang.x3d --target 900000 --unit 0.01
```

`--unit` 是 STL 的 1 個單位等於幾公尺（公分填 0.01）。轉好後打開 `walk.html?source=ext`。

拆件版（把相連的三角形分成一塊塊構件，形狀相同的只存一次）：

```bash
node --max-old-space-size=8192 tools/stl-to-x3d-inst.mjs raw/dayang_v8.stl public/models/dayang-inst.x3d --unit 0.01
```

加 `--merge` 會把同一種形狀的所有複本合併成一個網格（先各自簡化），畫面順很多，**平常用這個**：

```bash
node --max-old-space-size=8192 tools/stl-to-x3d-inst.mjs raw/dayang_v8.stl public/models/dayang-merged.x3d --unit 0.01 --merge
```

轉好後打開 `walk.html?source=merged`（沒合併的版本是 `?source=inst`，很慢），點構件會顯示尺寸，同一種形狀的構件會一起亮起來。

再把形狀歸成構件類別（瓦、柱、枓…，名稱是程式依尺寸猜的初稿），漫遊頁就能「依類別上色」、切換上色方式：

```bash
node tools/dayang-groups.mjs public/models/dayang-merged.json public/models/dayang-groups.json
```

`dayang-groups.json` 可以手改：改類別名稱、把家族編號搬到別的類別、改 `schemes` 裡每個類別的顏色。重新執行會覆蓋手改的內容。

漫遊頁的「彩畫」選單會替栱、昂、方這類「輪廓擠出厚度」的構件畫疊暈（和彩畫鋪作頁同一套畫法，`caihua.js` 的 `paintOutline`）。哪些類別要畫、用哪種緣道寬度，寫在 `dayang-groups.json` 的 `paint`；模型是「1 分° = 1 公分」建的（`fenPerM: 100`）。枓的四面拼成一張貼圖（左半前後面、右半左右面）。柱子用圓柱攤開的貼圖座標，交給彩畫柱頁的 `paintColumn`，柱子的彩畫跟著選單的等級走（棱間裝 → 青綠疊暈棱間裝的柱，丹粉、碾玉、五彩各對各的），最下面一段是櫍（有蓮華的彩畫就畫蓮華）。額、梁、連檐畫在側面（`plateInfo` 的 `beam`）；椽、槫、蜀柱是圓料（`rodInfo`），貼圖下面 3/4 是身、上面 1/4 是椽頭，交給 `paintRod`。台基、牆不畫。

`dayang-groups.mjs` 也會替枓、栱做**精確命名**：對照《營造法式》卷四的尺寸（枓比長、廣、高；栱比長、廣、厚，再比兩頭卷殺的瓣數和每瓣長），結果寫在 `dayang-groups.json` 的 `names`。漫遊頁「上色方式」選「依構件名稱」可以看分布，點構件會顯示法式條文和實測尺寸。模型裡有兩種材分：殿身 1 公分／分°，最外圈低處約 0.909（推測是副階，「減殿身一等」）。
