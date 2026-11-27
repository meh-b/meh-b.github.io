# meh-b.github.io

The source of <https://darbahri.com>. Every page is a plain HTML file in
`src/`. One Perl script, `build.pl`, wraps each one in the site's layout and
writes the finished site to `_site/`. Every push to `main` makes GitHub run
the script and publish the result (`.github/workflows/pages.yml`), so you
only ever edit `src/` and push.

## Preview on your computer

    perl build.pl serve

Then open <http://127.0.0.1:8080/>. Saved changes rebuild automatically;
reload the page to see them. Ctrl-C stops it. `perl build.pl` on its own just
builds `_site/`, which git ignores.

## Publish

    git add -A
    git commit -m "What changed"
    git push

The site updates about a minute later. The Actions tab on GitHub shows each
run; a red ✗ means the build stopped, and clicking it shows the reason.

## Where everything is

| Page | File | Address |
|---|---|---|
| Home | `src/index.html` | `/` |
| Papers | `src/papers.html` | `/papers/` |
| Teaching | `src/teaching.html` | `/teaching/` |
| Calculus I slides | `src/math135.html`, PDFs in `src/math135/` | `/math135/` |
| CV | `src/cv.html`, PDF at `src/cv.pdf` | `/cv/`, `/cv.pdf` |
| Mental health | `src/articles/mental-health.html` | `/articles/mental-health/` |
| Each poem | `src/articles/<name>.html` | `/articles/<name>/` |
| Poems | `src/poems.html` | `/poems/` |
| Contact | `src/contact.html` | `/contact/` |
| Colophon, not found | `src/colophon.html`, `src/404.html` | `/colophon/` |

The numbered index at the top of every page, and the footer, are in
`src/_includes/layout.html`. Essays and poems are wrapped in
`src/_includes/article.html`. Your name, the line beside it and the site's
description are in `site.conf`.

## Common changes

**Lecture slides.** Put the PDF in `src/math135/`, then in `src/math135.html`
copy the last line of the list and change the file name, the title and the
line under it. The numbers count themselves.

**A paper.** In `src/papers.html`, copy one `<li class="paper">` block. Its
`id` is its address on the page (`/papers/#its-id`). The home page's Recent
papers list is in `src/index.html`.

**A poem or an essay.** Make a file in `src/articles/`, for example
`src/articles/my-poem.html`:

    ---
    title: My poem
    date: 2026-12-01
    category: Poems
    kind: Poem
    back: /poems/
    back_label: All poems
    ---
    <div class="verse">
      <p>First line of the first stanza<br>
        second line</p>
      <p>The next stanza</p>
    </div>

It appears on the Poems page and in the RSS feed by itself.
For an essay, leave out `kind`, `back` and `back_label` and write ordinary
paragraphs (`<p class="lede">` makes the first one a little larger). Lists
show the newest first; pieces with the same date are in alphabetical order
of their file names. `draft: yes` keeps a piece off the site until you
remove that line.

**A section of its own.** Copy `src/poems.html`, change its `title:` and
its `list:` line to the new category, and add it to the index in
`src/_includes/layout.html`.

## How it looks and moves

- Colours, fonts and widths are the variables at the top of
  `src/css/site.css`, with their dark-mode values just below. This site's
  own additions (papers, slides, poems, quotations) are at the end of that
  file.
- The picture near the top of each page is a "plate": a greyscale file in
  `src/media/plates/`, coloured by a five-colour map, with a second map for
  dark mode. The maps are the SVG filters at the end of
  `src/_includes/layout.html` (each line of colours is written out above its
  filter). `plate--moss`, `plate--rust` or `plate--ochre` on the `<figure>`
  picks the map; without one it's blue. The pictures
  are simulations: the Lee–Yang zeros, the Gaussian free field and its
  level lines, Brownian motion, the membrane model, the critical Ising
  model and Liouville quantum gravity. The Python scripts that made them are
  in `tools/` (they need numpy, scipy, matplotlib and Pillow).
- `src/js/bits.js` makes the plate arrive as a block of symbols that settles
  into the picture, and brings the symbols back under the pointer, drawn in
  the picture's own colours on a darkened patch of it.
  `picture-code: no` in a page's header turns it off there.
- `src/js/fluid.js` draws the slowly moving background on pages whose header
  says `background: fluid` (the home page).
- Both scripts stop for anyone whose system asks for reduced motion. They
  load nothing and send nothing, and the pages work without them.
- The fonts, Archivo and Ioskeley Mono, are served from `src/fonts/` under the
  SIL Open Font License; their licence files are there too. Ioskeley Mono
  is trimmed to the characters a site like this needs (Latin, Greek,
  punctuation, arrows and maths symbols).

## Notes

- `build.pl` is the same script as your other site's. If you change it,
  change it in both places.
- Everything in `src/` is published, whether or not a page links to it.
- The old page addresses (`/papers.html`, `/teaching.html`, `/cv.html`,
  `/health.html`, `/poems.html`) forward to the new ones. That's done in the
  last step of the workflow, which also adds the not-found page.
