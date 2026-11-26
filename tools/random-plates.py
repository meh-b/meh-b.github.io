"""Mathematical plates for darbahri.com. Each is a greyscale image, dark ink on white,
2400 x 760, which the site's stylesheet colour-maps.

    python3 tools/random-plates.py OUTDIR [gff membrane levels brownian ising lqg]

The site uses 16-grey PNG versions, which are much smaller:

    magick OUTDIR/gff-surface.png -strip -colors 16 PNG8:src/media/plates/gff-surface.png
"""
import sys, numpy as np
from scipy.fft import idstn
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from mpl_toolkits.mplot3d import Axes3D  # noqa
from PIL import Image, ImageChops

OUT = sys.argv[1]
W, H = 2400, 760
rng = np.random.default_rng(20261126)

def eigen(n, m):
    j = np.arange(1, n + 1)[:, None]; k = np.arange(1, m + 1)[None, :]
    return 4 - 2 * np.cos(np.pi * j / (n + 1)) - 2 * np.cos(np.pi * k / (m + 1))

def gff(n, m):
    """Discrete GFF on an n x m grid, zero outside: covariance (-Laplacian)^-1."""
    return idstn(rng.standard_normal((n, m)) / np.sqrt(eigen(n, m)), type=1, norm="ortho")

def membrane(n, m):
    """Discrete membrane model: covariance (Laplacian^2)^-1, sine basis (h = 0 and Δh = 0 at the edge)."""
    return idstn(rng.standard_normal((n, m)) / eigen(n, m), type=1, norm="ortho")

def save(fig_or_img, name, crop=True):
    if isinstance(fig_or_img, Image.Image):
        im = fig_or_img
    else:
        fig_or_img.savefig(f"{OUT}/{name}.png", dpi=fig_or_img.dpi, facecolor="white")
        plt.close(fig_or_img)
        im = Image.open(f"{OUT}/{name}.png")
    im = im.convert("L")
    if crop:   # trim white margins, then fit into W x H on white
        bbox = ImageChops.invert(im).getbbox()
        im = im.crop(bbox)
        pad = 0.06
        scale = min(W * (1 - pad) / im.width, H * (1 - 2 * pad) / im.height)
        im = im.resize((round(im.width * scale), round(im.height * scale)), Image.LANCZOS)
        canvas = Image.new("L", (W, H), 255)
        canvas.paste(im, ((W - im.width) // 2, (H - im.height) // 2))
        im = canvas
    im.save(f"{OUT}/{name}.png")
    print(name, im.size)

def surface(h, name, elev, azim, zscale, lw):
    n, m = h.shape
    X, Y = np.meshgrid(np.arange(m), np.arange(n))
    fig = plt.figure(figsize=(16, 8), dpi=300)
    ax = fig.add_axes([0, 0, 1, 1], projection="3d")
    ax.plot_surface(X, Y, h, rstride=1, cstride=1, color="white", edgecolor="black",
                    linewidth=lw, shade=False, antialiased=True)
    ax.set_box_aspect((m, n, zscale * n))
    ax.view_init(elev=elev, azim=azim)
    ax.set_axis_off()
    save(fig, name)

which = sys.argv[2:] or ["gff", "levels", "brownian", "membrane", "ising", "lqg"]

if "gff" in which:          # Papers: the Gaussian free field as a surface
    h = gff(54, 128)
    surface(h / h.std(), "gff-surface", elev=34, azim=-72, zscale=0.12, lw=0.3)

if "membrane" in which:     # CV: the membrane model (bending energy)
    h = membrane(54, 128)
    surface(h / h.std(), "membrane", elev=30, azim=-70, zscale=0.30, lw=0.3)

if "levels" in which:       # Teaching: level lines of the GFF
    from scipy.ndimage import gaussian_filter
    h = gaussian_filter(gff(253, 800), 3.0, mode="constant")   # the field averaged over a few lattice spacings
    h /= h.std()
    fig = plt.figure(figsize=(W / 300, H / 300 * 1.0), dpi=300)
    ax = fig.add_axes([0, 0, 1, 1]); ax.set_axis_off()
    levels = np.arange(-3, 3.01, 0.5)
    ax.contour(h, levels=levels[levels != 0], colors="black", linewidths=0.3, negative_linestyles="solid")
    ax.contour(h, levels=[0], colors="black", linewidths=1.0)
    ax.set_xlim(0, 799); ax.set_ylim(0, 252)
    save(fig, "gff-levels", crop=False)

if "brownian" in which:     # Calculus I: graph of Brownian motion
    N = 2 ** 16
    w = np.concatenate([[0], np.cumsum(rng.standard_normal(N))]) / np.sqrt(N)
    t = np.linspace(0, 1, N + 1)
    fig = plt.figure(figsize=(W / 300, H / 300), dpi=300)
    ax = fig.add_axes([0.02, 0.06, 0.96, 0.88]); ax.set_axis_off()
    ax.axhline(0, color="0.6", lw=0.5)
    ax.plot(t, w, color="black", lw=0.35)
    ax.set_xlim(0, 1)
    save(fig, "brownian", crop=False)

if "ising" in which:        # Contact: critical Ising, Swendsen-Wang
    L, M = 254, 800
    beta = 0.5 * np.log(1 + np.sqrt(2))
    p = 1 - np.exp(-2 * beta)
    s = rng.choice([-1, 1], size=(L, M))
    idx = np.arange(L * M).reshape(L, M)
    right, down = np.roll(idx, -1, axis=1), np.roll(idx, -1, axis=0)
    for sweep in range(600):
        bh = (s == np.roll(s, -1, axis=1)) & (rng.random((L, M)) < p)
        bv = (s == np.roll(s, -1, axis=0)) & (rng.random((L, M)) < p)
        rows = np.concatenate([idx[bh], idx[bv]]); cols = np.concatenate([right[bh], down[bv]])
        g = coo_matrix((np.ones(len(rows)), (rows, cols)), shape=(L * M, L * M))
        nc, lab = connected_components(g, directed=False)
        flip = rng.random(nc) < 0.5
        s = np.where(flip[lab].reshape(L, M), -s, s)
    img = Image.fromarray(np.where(s > 0, 255, 30).astype(np.uint8)).resize((M * 3, L * 3), Image.NEAREST)
    canvas = Image.new("L", (W, H), 255); canvas.paste(img, (0, (H - img.height) // 2))
    save(canvas, "ising", crop=False)
    print("magnetisation", s.mean())

if "lqg" in which:          # Poems: points sampled from a discrete LQG measure
    n, m, gamma, npts = 253, 800, 1.0, 220000
    h = np.sqrt(2 * np.pi) * gff(n, m)          # normalised so that E h(x)h(y) ~ -log|x-y|
    rho = np.exp(gamma * h).ravel(); rho /= rho.sum()
    cells = rng.choice(rho.size, size=npts, p=rho)
    y, x = np.divmod(cells, m)
    x = x + rng.random(npts); y = y + rng.random(npts)
    fig = plt.figure(figsize=(W / 300, H / 300), dpi=300)
    ax = fig.add_axes([0, 0, 1, 1]); ax.set_axis_off()
    ax.scatter(x, y, s=0.12, c="black", linewidths=0)
    ax.set_xlim(0, m); ax.set_ylim(0, n); ax.set_aspect("equal")
    save(fig, "lqg", crop=False)
