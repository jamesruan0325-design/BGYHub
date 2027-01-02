#!/usr/bin/env python3
"""Makes the font files beside it: the faces index.html names, cut down to the signs the game's texts have.

A page for a site (tools/build.mjs --portal) carries them and asks no other host for a font. The game's own page does not
use them. Run it again when a Chinese text gets a new sign (test/fonts.test.js says so):

  npm install --prefix <dir> @fontsource/barlow-condensed @fontsource/ma-shan-zheng @fontsource/noto-sans-sc
  pip install fonttools brotli
  python3 fonts/make.py <dir>/node_modules/@fontsource
"""
import glob, io, os, re, sys
from fontTools import merge, subset
from fontTools.ttLib import TTFont

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
LATIN = set(range(0x20, 0x7F)) | set(range(0xA0, 0x100)) | {0x2013, 0x2014, 0x2018, 0x2019, 0x201C, 0x201D, 0x2022, 0x2026, 0x2122, 0x2212}
# family, its package, weights, and whether it is cut for the Latin letters, for the Chinese signs, or for both. A face
# needs the Latin part even where only Chinese is written in it: a browser sets the lines by the first font that has a space.
FACES = [
    ('Barlow Condensed', 'barlow-condensed', (500, 600, 700), ('latin',)),
    ('Noto Sans SC', 'noto-sans-sc', (400, 500, 700), ('latin', 'chinese')),
    ('Ma Shan Zheng', 'ma-shan-zheng', (400,), ('latin', 'chinese')),
]


def signs():
    """Every sign outside the Latin range in the page, the texts and the HUD (comments too: a few more do no harm)."""
    text = ''
    for name in sorted(glob.glob(os.path.join(ROOT, 'src/lang/*.js'))) + [os.path.join(ROOT, name) for name in ('index.html', 'src/hud.js', 'src/input.js')]:
        with open(name, encoding='utf8') as f:
            text += f.read()
    return {ord(c) for c in text if ord(c) > 0xFF}


def ranges(text):
    out = set()
    for part in re.findall(r'U\+([0-9A-Fa-f]+)(?:-([0-9A-Fa-f]+))?', text):
        out |= set(range(int(part[0], 16), int(part[1] or part[0], 16) + 1))
    return out


def cut(source, package, weight, wanted):
    """One font with the wanted signs, out of the many slices the package has."""
    with open(os.path.join(source, package, f'{weight}.css'), encoding='utf8') as f:
        css = f.read()
    left = set(wanted)
    parts = []
    for face in re.findall(r'@font-face\s*{(.*?)}', css, re.S):
        file = re.search(r'url\((\./files/[^)]+\.woff2)\)', face).group(1)
        limits = re.search(r'unicode-range:([^;]+);', face)
        font = TTFont(os.path.join(source, package, file))
        have = left & set(font.getBestCmap()) & (ranges(limits.group(1)) if limits else left)
        if not have:
            continue
        left -= have
        options = subset.Options(layout_features=['kern'] if wanted is LATIN else [], hinting=False, notdef_outline=True, name_IDs=['*'])
        cutter = subset.Subsetter(options)
        cutter.populate(unicodes=have)
        cutter.subset(font)
        for table in ('vhea', 'vmtx', 'VORG', 'BASE', 'STAT', 'DSIG', 'gasp') + (() if wanted is LATIN else ('GSUB', 'GPOS', 'GDEF')):
            if table in font:
                del font[table]
        raw = io.BytesIO()
        font.flavor = None
        font.save(raw)
        raw.seek(0)
        parts.append(raw)
    font = TTFont(parts[0]) if len(parts) == 1 else merge.Merger().merge(parts)
    font.flavor = 'woff2'
    return font, left


def span(codes):
    out, run = [], []
    for code in sorted(codes) + [None]:
        if run and code != run[-1] + 1:
            out.append(f'U+{run[0]:X}' + (f'-{run[-1]:X}' if len(run) > 1 else ''))
            run = []
        if code is not None:
            run.append(code)
    return ', '.join(out)


def main(source):
    css = ['/* Made by fonts/make.py: the faces of the page, cut down to what the game writes. SIL Open Font License 1.1: see OFL-*.txt. */']
    chinese = signs() - LATIN
    for family, package, weights, kinds in FACES:
        for weight in weights:
            for kind in kinds:
                wanted = LATIN if kind == 'latin' else chinese
                font, left = cut(source, package, weight, wanted)
                name = f'{package}-{weight}-{kind}.woff2'
                font.save(os.path.join(HERE, name))
                got = set(font.getBestCmap())
                css.append(f"@font-face {{ font-family: '{family}'; font-style: normal; font-weight: {weight}; font-display: swap; src: url({name}) format('woff2'); "
                           f'unicode-range: {span(got)}; }}')
                print(f'{name}: {len(got)} signs, {os.path.getsize(os.path.join(HERE, name))} bytes; not in it: {"".join(map(chr, sorted(left)))[:80]}')
        with open(os.path.join(source, package, 'LICENSE'), encoding='utf8') as f:
            text = f.read()
        with open(os.path.join(HERE, f'OFL-{package}.txt'), 'w', encoding='utf8') as f:
            f.write(text)
    with open(os.path.join(HERE, 'fonts.css'), 'w', encoding='utf8') as f:
        f.write('\n'.join(css) + '\n')


main(sys.argv[1])
