"""梭柱收殺曲線（matplotlib 互動版）

和 suo-curve.html 同一套公式，用 matplotlib 內建的滑桿做成桌面視窗：
    r = R - (R - topR) * t ** n      （bracket.js 目前 n = 2、steps = 8）

用法：
    pip install numpy matplotlib
    python suo_curve_widgets.py
"""
import math

import matplotlib.pyplot as plt
import numpy as np
from matplotlib.widgets import Button, Slider

# 中文字型：依序找第一個電腦裡有的（Windows / macOS / Linux 常見字型）
plt.rcParams["font.sans-serif"] = [
    "Microsoft JhengHei", "PingFang TC", "Heiti TC", "Noto Sans CJK TC",
    "WenQuanYi Zen Hei", "Arial Unicode MS", "DejaVu Sans",
]
plt.rcParams["axes.unicode_minus"] = False   # 讓負號在中文字型下也能正常顯示

DEFAULTS = {"D": 42, "H": 300, "n": 2.0, "steps": 8}
ACCENT, CMP, SUB = "#9b2c1f", "#4f6b7a", "#7a7064"


# ---------------------------------------------------------------
# 計算：和 bracket.js 的 columnProfile() 相同，只把指數 2 換成 n
# ---------------------------------------------------------------
def model(D, H, n, steps):
    R = D / 2
    topR = min(R, 32 / 2)
    y0 = 2 * H / 3
    L = H / 3

    def f(t):
        return R - (R - topR) * t ** n

    k = np.arange(steps + 1) / steps
    return {
        "R": R, "topR": topR, "y0": y0, "L": L, "f": f,
        "t": k, "y": y0 + L * k, "r": f(k),
    }


def judge(m, n, steps):
    """回傳判讀文字（對應網頁的「判讀」區）"""
    drop = m["R"] - m["topR"]
    if drop <= 0:
        return "柱徑 ≤ 32，柱頭不收：梭柱退化成直柱"
    lines = [f"總共收 {drop:.2f} 分°（半徑）"]
    if n > 1:
        lines.append("接縫斜率 0：和直段相切，沒有折角")
    else:
        lines.append(f"接縫有折角 {math.degrees(math.atan(drop / m['L'])):.2f}°")
    lines.append(f"柱頭處傾斜 {math.degrees(math.atan(drop * n / m['L'])):.2f}°")
    # 折線（lathe 實際用的）和真曲線的最大誤差
    tt = np.linspace(0, 1, 800)
    err = np.max(np.abs(m["f"](tt) - np.interp(tt, m["t"], m["r"])))
    lines.append(f"折線最大誤差 {err:.3f} 分°")
    if n == 2 and steps == 8:
        lines.append("與 bracket.js 目前設定相同")
    return "\n".join(lines)


# ---------------------------------------------------------------
# 版面：左大圖（上段放大）、右上真實比例柱身、右下 f(t)、下方滑桿
# ---------------------------------------------------------------
fig = plt.figure(figsize=(12, 8))
fig.canvas.manager.set_window_title("梭柱收殺曲線")
axB = fig.add_axes([0.07, 0.36, 0.52, 0.58])   # [左, 下, 寬, 高]，單位是整個視窗的比例
axA = fig.add_axes([0.66, 0.55, 0.14, 0.39])
axC = fig.add_axes([0.66, 0.36, 0.30, 0.14])
axText = fig.add_axes([0.82, 0.55, 0.16, 0.39])
axText.axis("off")

sliders = {
    "D": Slider(fig.add_axes([0.15, 0.24, 0.55, 0.03]), "柱徑 D", 30, 45, valinit=DEFAULTS["D"], valstep=1),
    "H": Slider(fig.add_axes([0.15, 0.19, 0.55, 0.03]), "柱高 H", 150, 600, valinit=DEFAULTS["H"], valstep=5),
    "n": Slider(fig.add_axes([0.15, 0.14, 0.55, 0.03]), "指數 n", 1, 4, valinit=DEFAULTS["n"], valstep=0.1),
    "steps": Slider(fig.add_axes([0.15, 0.09, 0.55, 0.03]), "取樣段數", 2, 16, valinit=DEFAULTS["steps"], valstep=1),
}
for s in sliders.values():
    s.poly.set_color(ACCENT)
btnReset = Button(fig.add_axes([0.78, 0.13, 0.16, 0.06]), "回到程式目前的設定")


def draw(_=None):
    D, H, n, steps = (sliders[k].val for k in ("D", "H", "n", "steps"))
    steps = int(steps)
    m = model(D, H, n, steps)
    R, topR, y0, L, f = m["R"], m["topR"], m["y0"], m["L"], m["f"]

    # ---- 圖 B：上段剖面放大 ----
    axB.clear()
    tt = np.linspace(0, 1, 200)
    yLo = y0 - L / 3
    ys = np.concatenate([[yLo, y0], y0 + L * tt])
    rs = np.concatenate([[R, R], f(tt)])
    rLo = math.floor(topR - 0.6)
    axB.fill_betweenx(ys, rLo, rs, color=ACCENT, alpha=0.10)           # 柱身陰影
    axB.plot(rs, ys, color=ACCENT, lw=2.5, label=f"目前曲線 t^{n:g}")
    axB.plot(m["r"], m["y"], "--o", color=ACCENT, lw=1, ms=5, mfc="white", label="lathe 用的折線（取樣點）")
    axB.plot([R, topR], [y0, H], ":", color=CMP, lw=1.5, label="直線收（n = 1）")
    slope0 = 0 if n > 1 else -(R - topR) / L                          # 接縫處切線
    ty = np.array([y0 - L * 0.2, y0 + L * 0.4])                         # 切線通過接縫點 (R, y0)
    axB.plot(R + slope0 * (ty - y0), ty, color=SUB, lw=1, label="接縫處切線")
    axB.axhline(y0, color=SUB, ls=(0, (2, 4)), lw=1)
    axB.text(rLo + 0.1, y0 + 2, f"接縫 y = 2H/3 = {y0:g}", color=SUB)
    axB.set_xlim(rLo, math.ceil(R + 0.6))
    axB.set_ylim(yLo, H)
    axB.set_xlabel("半徑 r（分°）")
    axB.set_ylabel("高度 y（分°）")
    axB.set_title("上段剖面放大（橫向被放大）")
    axB.grid(alpha=0.3)
    axB.legend(loc="lower left", fontsize=9)

    # ---- 圖 A：真實比例柱身 ----
    axA.clear()
    prof_r = np.concatenate([[R, R], m["r"][1:]])
    prof_y = np.concatenate([[0, y0], m["y"][1:]])
    axA.fill_betweenx(prof_y, -prof_r, prof_r, color=ACCENT, alpha=0.85)
    axA.axhspan(y0, H, color=ACCENT, alpha=0.08)
    axA.set_xlim(-60, 60)
    axA.set_ylim(0, 600)
    axA.set_aspect("equal")                                           # 橫縱同比例 = 真實形狀
    axA.set_title("真實比例柱身", fontsize=10)
    axA.tick_params(labelsize=8)

    # ---- 圖 C：形狀函式 ----
    axC.clear()
    for k in (1, 2, 3):
        axC.plot(tt, tt ** k, color=CMP, lw=1, alpha=0.5)
    axC.plot(tt, tt ** n, color=ACCENT, lw=2)
    axC.set_title(f"f(t) = t^{n:g}", fontsize=10)
    axC.tick_params(labelsize=8)
    axC.grid(alpha=0.3)

    # ---- 判讀文字 ----
    axText.clear()
    axText.axis("off")
    axText.text(0, 1, "判讀\n\n" + judge(m, n, steps), va="top", fontsize=10, linespacing=1.8)

    fig.canvas.draw_idle()

    # 終端機印出取樣點，可以和網頁表格對照
    print(f"\nD={D:g} H={H:g} n={n:g} steps={steps}")
    for i, (t, y, r) in enumerate(zip(m["t"], m["y"], m["r"])):
        print(f"  k={i:2d}  t={t:.3f}  y={y:6.1f}  r={r:6.2f}")


def reset(_):
    for k, s in sliders.items():
        s.set_val(DEFAULTS[k])   # set_val 會觸發 on_changed → 自動重畫


for s in sliders.values():
    s.on_changed(draw)           # 滑桿一動就呼叫 draw（等同網頁的 'input' 事件）
btnReset.on_clicked(reset)

draw()
plt.show()
