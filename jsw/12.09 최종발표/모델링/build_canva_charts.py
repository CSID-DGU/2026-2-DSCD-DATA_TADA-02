"""Generate 4 standalone transparent/clean chart PNGs for Canva Page 9 (individually editable layout)."""

from pathlib import Path
import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.patches import FancyArrowPatch

ROOT = Path(r"D:\대학강의\데이터사이언스캡스톤디자인\2026-2-DSCD-DATA_TADA-02")
OUT_DIR = ROOT / "jsw" / "12.09 최종발표" / "모델링" / "canva_charts"
OUT_DIR.mkdir(parents=True, exist_ok=True)

FONT_KR = "Noto Sans KR"
C_NAVY = "#142548"
C_SLATE = "#64748B"
C_BLUE = "#2563EB"
C_SKY = "#0EA5E9"
C_SUB = "#4A5568"
C_GRID = "#E2E8F0"
C_CARD = "#FFFFFF"

plt.rcParams["font.family"] = FONT_KR
plt.rcParams["axes.unicode_minus"] = False

# Canonical curves matching build_verification_flow.py
t_six = np.linspace(0.0, 1.0, 6)
y_past_six = np.array([0.16, 0.62, 0.88, 0.28, 0.72, 0.90])
y_base_eval = y_past_six.copy()
y_actual_eval = np.array([0.34, 0.22, 0.52, 0.50, 0.78, 0.64])
y_model_eval = np.array([0.40, 0.30, 0.46, 0.56, 0.66, 0.69])

offsets = np.array([0.0, 0.13, -0.14, 0.12, -0.12, 0.10])
rolling_rounds = [
    (np.array([t_six[0], t_six[1]]), np.array([y_model_eval[0], y_model_eval[1] + offsets[1]])),
    (np.array([t_six[1], t_six[2]]), np.array([y_model_eval[1] - offsets[1], y_model_eval[2] + offsets[2]])),
    (np.array([t_six[2], t_six[3]]), np.array([y_model_eval[2] - offsets[2], y_model_eval[3] + offsets[3]])),
    (np.array([t_six[3], t_six[4]]), np.array([y_model_eval[3] - offsets[3], y_model_eval[4] + offsets[4]])),
    (np.array([t_six[4], t_six[5]]), np.array([y_model_eval[4] - offsets[4], y_model_eval[5] + offsets[5]])),
]
round6_pt = (t_six[5], y_model_eval[5] - offsets[5])

# Row charts coordinate system: exact 742 x 126 px aspect ratio (at 300 dpi -> 7.42 x 1.26 in)
# Left col x: 0 .. 310, Gap: 310 .. 432, Right col x: 432 .. 742
X_PAST0, X_PAST1 = 10.0, 300.0
X_EVAL0, X_EVAL1 = 442.0, 732.0


def map_xy(t_arr, y_arr, x0, x1, y0, y1):
    return x0 + t_arr * (x1 - x0), y0 + y_arr * (y1 - y0)


def make_row_fig(w_px=742, h_px=126):
    fig = plt.figure(figsize=(w_px / 100.0, h_px / 100.0), dpi=300)
    fig.patch.set_alpha(0.0)
    ax = fig.add_axes([0.0, 0.0, 1.0, 1.0])
    ax.set_facecolor("none")
    ax.set_xlim(0, w_px)
    ax.set_ylim(0, h_px)
    ax.axis("off")
    return fig, ax


def draw_arrow(ax, x1, y1, x2, y2, color, lw=2.8, ms=18):
    arr = FancyArrowPatch(
        (x1, y1), (x2, y2),
        arrowstyle="-|>",
        mutation_scale=ms,
        color=color,
        linewidth=lw,
        zorder=5,
    )
    ax.add_patch(arr)


def build_row1():
    fig, ax = make_row_fig(742, 126)
    # Baselines
    ax.plot([0, 310], [16, 16], color=C_GRID, lw=1.2, zorder=1)
    ax.plot([432, 742], [16, 16], color=C_GRID, lw=1.2, zorder=1)
    xp, yp = map_xy(t_six, y_past_six, X_PAST0, X_PAST1, 24, 110)
    xe, ye = map_xy(t_six, y_actual_eval, X_EVAL0, X_EVAL1, 24, 110)
    ax.plot(xp, yp, color=C_NAVY, lw=3.0, marker="o", ms=5.8, zorder=4)
    ax.plot(xe, ye, color=C_NAVY, lw=3.0, marker="o", ms=5.8, zorder=4)
    ax.plot([xp[-1], xe[0]], [yp[-1], ye[0]], color="#CBD5E1", lw=1.8, ls="--", zorder=3)
    out = OUT_DIR / "chart_row1_actual.png"
    fig.savefig(out, dpi=300, transparent=True)
    plt.close(fig)
    print(f"Saved {out} ({out.stat().st_size} bytes)")


def build_row2():
    fig, ax = make_row_fig(742, 126)
    ax.plot([0, 310], [16, 16], color=C_GRID, lw=1.2, zorder=1)
    ax.plot([432, 742], [16, 16], color=C_GRID, lw=1.2, zorder=1)
    xp, yp = map_xy(t_six, y_past_six, X_PAST0, X_PAST1, 24, 110)
    xe, ye = map_xy(t_six, y_base_eval, X_EVAL0, X_EVAL1, 24, 110)
    ax.plot(xp, yp, color=C_SLATE, lw=2.8, ls="-", marker="^", ms=6.0, zorder=4)
    draw_arrow(ax, 328, 60, 414, 60, C_SLATE, lw=2.8, ms=18)
    ax.plot(xe, ye, color=C_SLATE, lw=2.8, ls=":", marker="^", ms=6.0, zorder=4)
    out = OUT_DIR / "chart_row2_baseline.png"
    fig.savefig(out, dpi=300, transparent=True)
    plt.close(fig)
    print(f"Saved {out} ({out.stat().st_size} bytes)")


def build_row3():
    fig, ax = make_row_fig(742, 134)
    ax.plot([0, 310], [14, 14], color=C_GRID, lw=1.2, zorder=1)
    ax.plot([432, 742], [14, 14], color=C_GRID, lw=1.2, zorder=1)
    tx_grid, _ = map_xy(t_six, np.zeros_like(t_six), X_PAST0 + 4, X_PAST1 - 4, 22, 118)
    for xg in tx_grid:
        ax.plot([xg, xg], [16, 122], color="#E2E8F0", lw=0.9, ls=":", zorder=2)

    round_colors = [C_BLUE, C_SKY, C_BLUE, C_SKY, C_BLUE]
    for (rx, ry), rc in zip(rolling_rounds, round_colors):
        rxs, rys = map_xy(rx, ry, X_PAST0 + 4, X_PAST1 - 4, 22, 118)
        ax.plot(rxs, rys, color=rc, lw=2.6, ls="-", zorder=4)
        ax.plot(rxs[0], rys[0], color=rc, marker="o", ms=5.6, zorder=5)
        ax.plot(rxs[1], rys[1], color=rc, marker="o", ms=5.6, markerfacecolor="#F8FAFC", markeredgewidth=2.0, zorder=5)

    r6x, r6y = map_xy(np.array([round6_pt[0]]), np.array([round6_pt[1]]), X_PAST0 + 4, X_PAST1 - 4, 22, 118)
    ax.plot(r6x, r6y, color=C_SKY, marker="o", ms=5.8, zorder=5)

    draw_arrow(ax, 328, 56, 414, 56, C_BLUE, lw=2.8, ms=18)

    xe, ye = map_xy(t_six, y_model_eval, X_EVAL0, X_EVAL1, 22, 118)
    ax.plot(xe, ye, color=C_BLUE, lw=3.0, ls="--", marker="s", ms=5.6, zorder=4)

    out = OUT_DIR / "chart_row3_model.png"
    fig.savefig(out, dpi=300, transparent=True)
    plt.close(fig)
    print(f"Saved {out} ({out.stat().st_size} bytes)")


def build_merged():
    # Exact 516 x 368 px aspect ratio
    w_px, h_px = 516, 368
    fig = plt.figure(figsize=(w_px / 100.0, h_px / 100.0), dpi=300)
    fig.patch.set_alpha(0.0)
    ax = fig.add_axes([0.0, 0.0, 1.0, 1.0])
    ax.set_facecolor("none")
    ax.set_xlim(0, w_px)
    ax.set_ylim(0, h_px)
    ax.axis("off")

    for gy in np.linspace(68, 332, 4):
        ax.plot([18, w_px - 18], [gy, gy], color="#EEF2F6", lw=1.1, zorder=1)

    mx, m_act = map_xy(t_six, y_actual_eval, 44, w_px - 44, 72, 336)
    _, m_base = map_xy(t_six, y_base_eval, 44, w_px - 44, 72, 336)
    _, m_mod = map_xy(t_six, y_model_eval, 44, w_px - 44, 72, 336)

    ax.plot(mx, m_base, color=C_SLATE, lw=2.8, ls=":", marker="^", ms=7.2, zorder=4)
    ax.plot(mx, m_mod, color=C_BLUE, lw=3.2, ls="--", marker="s", ms=6.8, zorder=5)
    ax.plot(mx, m_act, color=C_NAVY, lw=3.6, ls="-", marker="o", ms=7.6, zorder=6)

    q_labels = ["25 Q1", "25 Q2", "25 Q3", "25 Q4", "26 Q1", "26 Q2"]
    for xq, ql in zip(mx, q_labels):
        ax.text(xq, 34, ql, ha="center", va="center", fontsize=11.5, color=C_SUB, zorder=4)

    out = OUT_DIR / "chart_merged_3lines.png"
    fig.savefig(out, dpi=300, transparent=True)
    plt.close(fig)
    print(f"Saved {out} ({out.stat().st_size} bytes)")


if __name__ == "__main__":
    build_row1()
    build_row2()
    build_row3()
    build_merged()
