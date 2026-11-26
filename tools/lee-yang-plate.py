"""Lee–Yang zeros of the Ising model on a ring of N sites.

Transfer matrix with K = beta*J, H = beta*h; Z = lambda_+^N + lambda_-^N.
With z = exp(-2H) = exp(i*theta) the zeros are at
    cos(theta/2) = sqrt(1 - exp(-4K)) * cos(pi*(2k+1)/(2N)),  k = 0..N-1,
all on the unit circle, avoiding the arc |theta| < 2*arccos(sqrt(1 - exp(-4K))).

    python3 tools/lee-yang-plate.py zeros.png src/media/plates/lee-yang-zeros.jpg
"""
import sys
import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from PIL import Image

N = 40
KS = [0.2, 0.5, 0.9, 1.6]
out_png, out_jpg = sys.argv[1], sys.argv[2]

def zeros(K, N):
    a = np.sqrt(1 - np.exp(-4 * K))
    phi = np.pi * (2 * np.arange(N) + 1) / (2 * N)
    half = np.arccos(a * np.cos(phi))           # theta/2 in (0, pi)
    theta = 2 * half                              # theta in (theta0, 2pi - theta0)
    z = np.exp(1j * theta)
    return z, 2 * np.arccos(a)

# check against the characteristic equation directly: Z(z) = 0
for K in KS:
    z, th0 = zeros(K, N)
    H = -np.log(z) / 2
    disc = np.sqrt(np.exp(2*K) * np.sinh(H)**2 + np.exp(-2*K) + 0j)
    lp = np.exp(K) * np.cosh(H) + disc
    lm = np.exp(K) * np.cosh(H) - disc
    Z = lp**N + lm**N
    scale = np.abs(lp)**N
    print(f"K={K}: gap edge {np.degrees(th0):.1f} deg, max |Z|/|lambda|^N = {np.max(np.abs(Z)/scale):.2e}, |z|-1 max {np.max(np.abs(np.abs(z)-1)):.1e}")

plt.rcParams["mathtext.fontset"] = "cm"
W, Hpx, dpi = 2400, 760, 200
fig = plt.figure(figsize=(W / dpi, Hpx / dpi), dpi=dpi)
ax = fig.add_axes([0, 0, 1, 1])
ax.set_axis_off()
ax.set_aspect("equal")

step = 3.1
xs = [i * step for i in range(len(KS))]
width = (len(KS) - 1) * step + 2 * 1.55
height = width * Hpx / W
cy = 0.18                                  # lift the circles a little to make room for labels
ax.set_xlim(-1.55, xs[-1] + 1.55)
ax.set_ylim(cy - height / 2 - 0.0, cy + height / 2)
ax.set_ylim(-0.23 - height / 2, -0.23 + height / 2)

t = np.linspace(0, 2 * np.pi, 1200)
for x0, K in zip(xs, KS):
    z, th0 = zeros(K, N)
    ax.plot([x0 - 1.28, x0 + 1.28], [0, 0], color="0.62", lw=0.75, solid_capstyle="butt")
    ax.plot([x0, x0], [-1.28, 1.28], color="0.62", lw=0.75, solid_capstyle="butt")
    ax.plot(x0 + np.cos(t), np.sin(t), color="0.30", lw=1.0)
    ax.scatter(x0 + z.real, z.imag, s=15, color="0", linewidths=0, zorder=3)
    ax.scatter([x0 + 1], [0], s=34, facecolors="white", edgecolors="0", linewidths=1.0, zorder=4)
    ax.text(x0, -1.62, rf"$\beta J = {K}$", ha="center", va="center", fontsize=11, color="0.1")

fig.savefig(out_png, dpi=dpi, facecolor="white")
im = Image.open(out_png).convert("L")
print("image", im.size)
im.save(out_jpg, quality=86, optimize=True, progressive=True)
