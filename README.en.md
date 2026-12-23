# Yingzao Fashi Digital Platform

[繁體中文](README.md) | **English**

Explore the timber architecture of the *Yingzao Fashi* (營造法式), the Song dynasty building manual, in your browser. Walk through a hall, click a component to see its name, and repaint the whole building in different traditional styles. There is nothing to install.

**Live site: <https://jxdoudou.github.io/MS_X3DOM/>** (the interface is in Traditional Chinese)

![The hall model painted in the danfen style](.github/images/hall-danfen.jpg)

## What you can do

| Page | What it offers |
|---|---|
| [Walkthrough](https://jxdoudou.github.io/MS_X3DOM/walk.html?source=open) (建築漫遊) | Walk through the hall in first person, or orbit around it. Click a component for its name, size and the related passage, and change the painting on the timber parts |
| [Painted bracket set](https://jxdoudou.github.io/MS_X3DOM/puzuo.html) (彩畫鋪作) | One complete column-top bracket set, with switchable painting and an exploded view |
| [Painted column](https://jxdoudou.github.io/MS_X3DOM/column.html) (彩畫柱) | Plinth, base and shaft. The texture is redrawn to fit the column's size |
| [Component lab](https://jxdoudou.github.io/MS_X3DOM/lab.html) (構件實驗室) | Use sliders to set the timber grade, column height and diameter, and see the column and brackets rebuilt at once |

The hall in the walkthrough is a seven-bay hall with a surrounding lower roof and a hip-and-gable roof (殿七副五廈兩頭造). It is split into 15,134 components, 13,144 of which are named.

## Screenshots

| Blue-green gradation (青綠疊暈棱間裝) | Eaves in red and white (丹粉刷飾) |
|---|---|
| ![The hall in blue-green gradation](.github/images/hall-qinglu.jpg) | ![Brackets, rafters and beams in the danfen style](.github/images/eaves-danfen.jpg) |
| **Coloured by component name** | **Painted bracket set** |
| ![Blocks, arms, architraves and beams each in their own colour](.github/images/names.jpg) | ![A single column-top bracket set](.github/images/puzuo.jpg) |

## Walkthrough controls

- **Move:** click the view first, then use `W` `A` `S` `D`. Hold `Shift` to go faster; `Q` / `E` lower and raise your eye level.
- **Look around:** drag the mouse.
- **Inspect a component:** click it. All components of the same kind light up, and details appear in the right-hand panel.
- **Switch models:** the 來源 (source) menu offers a generated demo hall with adjustable bays and column height, or the full hall model (北科大大樣).
- **Change the painting:** with the full hall model selected, use the 彩畫 (painting) menu. Repainting the whole building takes a few seconds.

## Run it locally

You need [Node.js](https://nodejs.org/) 22.12 or later. The 3D engine, x3dom, is loaded from a CDN, so you also need an internet connection.

```bash
git clone https://github.com/JXDouDou/MS_X3DOM.git
cd MS_X3DOM
npm install
npm run dev
```

Open <http://localhost:5173>. The page reloads when you change the code.

To build the production site, run `npm run build`; the output goes to `dist/`. Pushing to the `main` branch updates the live site through GitHub Actions.

## Project structure

| Location | Purpose |
|---|---|
| `index.html` | Home page |
| `walk.html`, `src/walk.js` | Walkthrough |
| `puzuo.html`, `src/puzuo.js` | Painted bracket set |
| `column.html`, `src/column.js` | Painted column |
| `lab.html`, `src/lab.js` | Component lab |
| `src/lib/geometry.js` | Geometry generators: dimensions → vertices, faces and texture coordinates |
| `src/lib/bracket.js`, `column.js`, `puzuo.js`, `hall.js` | Component rules for brackets, columns, bracket sets and the demo hall (unit: *fen*, 分°) |
| `src/lib/caihua.js` | Painting rules: draws textures following chapter 14 |
| `src/lib/x3d-scene.js`, `walker.js` | 3D scene and first-person controls |
| `src/data/cai-deng.json` | Table of timber grades |
| `public/open-models/` | The hall model, with component names and categories |
| `tools/` | Model conversion tools; see [tools/README.md](tools/README.md) (in Chinese) |

`tools/outfit_test_py/` is a separate tool for column entasis curves. It needs Python 3.11; the website does not:

```powershell
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
streamlit run tools/outfit_test_py/suo_curve_app.py
```

## Notes on historical accuracy

- The painting follows chapter 14 of the *Yingzao Fashi*. Blocks and bracket arms are named by comparing their sizes with chapter 4.
- Where the text is unclear, the result is a guess, marked "⚠" or "推測" (inferred) in the code comments and on the pages. For example, the colours of purlins and short posts are borrowed from rafters and columns.
- The component names have not been checked one by one by an expert. Please verify them before citing.

## Model credit and licence

The hall model comes from [Yingzao Fashi 營造法式](https://tjhsieh.github.io/yingzaofashi-x3d/) by National Taipei University of Technology (model `99_001`, 殿七副五（七間）廈兩頭造). It is licensed under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/): give credit, no commercial use, and share adaptations under the same licence.

This project split the model into single components, merged identical ones, simplified it slightly and added texture coordinates. The files in `public/open-models/` and the hall screenshots above are under the same licence.

No licence has been chosen for the code yet. The source and licence of the patterns in `public/motifs/` are still unconfirmed, so please do not reuse them.
