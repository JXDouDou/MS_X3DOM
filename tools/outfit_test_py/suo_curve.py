"""梭柱收殺曲線：用 matplotlib 畫出 src/lib/bracket.js 的 columnProfile() 梭柱公式

    r = R - (R - topR) * t ** n      （程式目前 n = 2）

用法：
    pip install numpy matplotlib
    python tools/suo_curve.py              # 開視窗顯示
    python tools/suo_curve.py out.png      # 存成圖片

改下面「參數」區的數字，就能比較不同柱徑、柱高、指數的效果。
"""
import sys

import matplotlib
if len(sys.argv) > 1:
    matplotlib.use("Agg")           # 存檔模式不需要開視窗
import matplotlib.pyplot as plt
import numpy as np

# ---- 參數（單位：分°，預設值和構件實驗室相同）----
H = 300                             # 柱高
D = 42                              # 柱徑
STEPS = 8                           # bracket.js 的取樣段數
EXPONENTS = (1, 2, 3)               # 要比較的指數 n

# ---- 和 columnProfile() 相同的算法 ----
R = D / 2                           # 柱腳半徑
topR = min(R, 32 / 2)               # 柱頭半徑：櫨枓底 24 + 四周各 4 = 32，取一半
y0 = 2 * H / 3                      # 接縫高度（下 2/3 是直的）
L = H / 3                           # 收殺段的長度


def radius(t, n=2):
    """t = 0 在接縫、t = 1 在柱頭；回傳該處的半徑"""
    return R - (R - topR) * t ** n


# 平滑曲線：0～1 取 200 個點（numpy 會一次算整個陣列，不用寫迴圈）
t = np.linspace(0, 1, 200)
y = y0 + L * t
for n in EXPONENTS:
    plt.plot(radius(t, n), y, label=f"t^{n}")

# bracket.js 實際交給 lathe() 的取樣點（n = 2）
k = np.arange(STEPS + 1) / STEPS
samples_r = radius(k, 2)
samples_y = y0 + L * k
plt.plot(samples_r, samples_y, "o", label=f"samples (steps={STEPS})")

# 下方直段：用來檢查接縫處有沒有折角
plt.plot([R, R], [y0 - L / 2, y0], "k-", label="straight part")

# 印出取樣點，可以和實驗室頁面的數值對照
print(" k      t       y        r")
for i, (tv, yv, rv) in enumerate(zip(k, samples_y, samples_r)):
    print(f"{i:2d}  {tv:.3f}  {yv:6.1f}  {rv:6.2f}")

# 中文標籤需要系統有中文字型；沒有的話會顯示方框，所以這裡用英文
plt.xlabel("r (fen)")
plt.ylabel("y (fen)")
plt.title(f"Suo column top section  H={H}  D={D}")
plt.legend()
plt.grid(alpha=0.3)

if len(sys.argv) > 1:
    plt.savefig(sys.argv[1], dpi=120)
    print(f"saved: {sys.argv[1]}")
else:
    plt.show()
