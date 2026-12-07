"""梭柱收殺曲線（Streamlit 網頁版）

和 suo-curve.html 同一套公式，但整個介面都用 Python 寫：
    r = R - (R - topR) * t ** n      （bracket.js 目前 n = 2、steps = 8）

用法：
    pip install streamlit numpy matplotlib pandas
    streamlit run suo_curve_app.py
執行後瀏覽器會自動打開 http://localhost:8501
"""
import math

import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
import streamlit as st

plt.rcParams["font.sans-serif"] = [
    "Microsoft JhengHei", "PingFang TC", "Heiti TC", "Noto Sans CJK TC",
    "WenQuanYi Zen Hei", "Arial Unicode MS", "DejaVu Sans",
]
plt.rcParams["axes.unicode_minus"] = False
ACCENT, CMP, SUB = "#9b2c1f", "#4f6b7a", "#7a7064"

st.set_page_config(page_title="梭柱收殺曲線", layout="wide")
st.title("梭柱收殺曲線")
st.caption("把 bracket.js 裡 `r = R - (R - topR) * t * t` 畫出來。單位都是分°。")

# ---- 側邊欄：參數 ----
# Streamlit 的運作方式：每動一次滑桿，整支程式從頭到尾重跑一次。
# 所以不用寫事件處理，滑桿的回傳值就是目前的數字。
with st.sidebar:
    st.header("參數")
    if st.button("回到程式目前的設定"):
        for k, v in {"D": 42, "H": 300, "n": 2.0, "steps": 8}.items():
            st.session_state[k] = v
    D = st.slider("柱徑 D", 30, 45, 42, 1, key="D")
    H = st.slider("柱高 H", 150, 600, 300, 5, key="H")
    n = st.slider("指數 n（程式裡是 2）", 1.0, 4.0, 2.0, 0.1, key="n")
    steps = st.slider("取樣段數（程式裡是 8）", 2, 16, 8, 1, key="steps")

# ---- 計算：和 columnProfile() 相同 ----
R = D / 2
topR = min(R, 32 / 2)
y0 = 2 * H / 3
L = H / 3


def f(t):
    return R - (R - topR) * t ** n


k = np.arange(steps + 1) / steps
samples = pd.DataFrame({"k": np.arange(steps + 1), "t": k, "y": y0 + L * k, "r": f(k)})
samples["Δr"] = -samples["r"].diff()      # 每一段比上一段多收多少

# ---- 判讀（用 st.metric 顯示成數字卡片）----
drop = R - topR
c1, c2, c3, c4 = st.columns(4)
if drop <= 0:
    st.warning("柱徑 ≤ 32，柱頭不收：梭柱退化成直柱")
else:
    tt = np.linspace(0, 1, 800)
    err = np.max(np.abs(f(tt) - np.interp(tt, samples["t"], samples["r"])))
    c1.metric("總共收（半徑）", f"{drop:.2f} 分°")
    c2.metric("接縫折角", "0°（相切）" if n > 1 else f"{math.degrees(math.atan(drop / L)):.2f}°")
    c3.metric("柱頭傾斜", f"{math.degrees(math.atan(drop * n / L)):.2f}°")
    c4.metric("折線最大誤差", f"{err:.3f} 分°")
if n == 2 and steps == 8:
    st.success("與 bracket.js 目前設定相同")

# ---- 圖：左大圖、右邊兩張小圖 ----
left, right = st.columns([2, 1])

with left:
    st.subheader("上段剖面放大")
    fig, ax = plt.subplots(figsize=(7, 5))
    tt = np.linspace(0, 1, 200)
    yLo = y0 - L / 3
    ys = np.concatenate([[yLo, y0], y0 + L * tt])
    rs = np.concatenate([[R, R], f(tt)])
    rLo = math.floor(topR - 0.6)
    ax.fill_betweenx(ys, rLo, rs, color=ACCENT, alpha=0.10)
    ax.plot(rs, ys, color=ACCENT, lw=2.5, label=f"目前曲線 t^{n:g}")
    ax.plot(samples["r"], samples["y"], "--o", color=ACCENT, lw=1, ms=5, mfc="white", label="lathe 用的折線")
    ax.plot([R, topR], [y0, H], ":", color=CMP, lw=1.5, label="直線收（n = 1）")
    ax.axhline(y0, color=SUB, ls=(0, (2, 4)), lw=1)
    ax.set_xlim(rLo, math.ceil(R + 0.6))
    ax.set_ylim(yLo, H)
    ax.set_xlabel("半徑 r（分°）")
    ax.set_ylabel("高度 y（分°）")
    ax.grid(alpha=0.3)
    ax.legend(loc="lower left", fontsize=9)
    st.pyplot(fig)
    plt.close(fig)

with right:
    st.subheader("真實比例柱身")
    fig, ax = plt.subplots(figsize=(4, 4))
    prof_r = np.concatenate([[R, R], samples["r"].to_numpy()[1:]])
    prof_y = np.concatenate([[0, y0], samples["y"].to_numpy()[1:]])
    ax.fill_betweenx(prof_y, -prof_r, prof_r, color=ACCENT, alpha=0.85)
    ax.axhspan(y0, H, color=ACCENT, alpha=0.08)
    ax.set_xlim(-150, 150)                 # 寬 300、高 600：圖不會被拉得太長
    ax.set_ylim(0, 600)
    ax.set_aspect("equal")                 # 橫縱同比例 = 真實形狀
    st.pyplot(fig)
    plt.close(fig)                         # Streamlit 每次重跑都會產生新圖，用完要關掉

    st.subheader(f"形狀函式 f(t) = t^{n:g}")
    fig, ax = plt.subplots(figsize=(3, 2.4))
    for p in (1, 2, 3):
        ax.plot(tt, tt ** p, color=CMP, lw=1, alpha=0.5)
    ax.plot(tt, tt ** n, color=ACCENT, lw=2)
    ax.grid(alpha=0.3)
    st.pyplot(fig)
    plt.close(fig)

# ---- 取樣點表與代入數值的程式碼 ----
st.subheader("取樣點：lathe() 實際拿到的剖面")
st.dataframe(samples.round(3), hide_index=True)

st.subheader("代入目前數值的程式碼")
st.code(
    f"""// R = D / 2 = {R:g}，topR = min(R, 16) = {topR:g}
const steps = {steps};
for (let k = 1; k <= steps; k++) {{
  const t = k / steps;
  const y = {y0:g} + {L:g} * t;
  const r = {R:g} - {drop:g} * {"t * t" if n == 2 else f"t ** {n:g}"};
  profile.push([r, y]);
}}""",
    language="javascript",
)
