#!/usr/bin/env python3
"""Packs the pixel art in art/ into the sprite sheets the game loads from img/.

Run from the repo root after changing anything in art/:  python3 tools/sprites.py
Needs Pillow. Writes img/*.png and js/art-data.js (the intern names in sheet order, and the looks).
"""
import glob
import json
import os
import shutil

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ART = os.path.join(ROOT, 'art')
OUT = os.path.join(ROOT, 'img')
HERDR = os.path.join(ART, 'herdr-bases')
CASINO = os.path.join(ART, 'casino')

# The coworkers you can play as (Courier only walks, so it's left out).
PEOPLE = ['berry', 'biscuit', 'jazz', 'kuma', 'mochi', 'plum', 'pops', 'ribbit']
# One row per move, in this order; `still` is the standing pose. Keep in step with ANIMS in js/sprites.js.
MOVES = ['still', 'cheer', 'drink', 'help', 'nap', 'type', 'walk', 'roll', 'lose']
CELL = 68
COLS = 10

# Props used as decor and icons.
PROPS = ['bunting', 'monstera', 'palm', 'snakeplant', 'piggybank', 'door', 'lantern', 'floorlamp', 'pennant',
         't-boba', 't-trophy', 't-hourglass', 't-tissue', 't-piggy', 't-siren', 't-coffee', 't-gift', 't-stool']
ROOM = ['table-top', 'dice-table', 'bar', 'bank-window', 'jail-back', 'jail-bars', 'neon-sign', 'dealer-button',
        'crime-mask']


def frames(folder):
    return [Image.open(f).convert('RGBA') for f in sorted(glob.glob(os.path.join(folder, '*.png')))]


def fit(img, size):
    """Puts a frame in a size×size cell: bigger frames are cropped around the middle, smaller ones
    are centred with their feet on the same line as the 68 px frames."""
    w, h = img.size
    if w > size:
        d = (w - size) // 2
        return img.crop((d, d, d + size, d + size))
    cell = Image.new('RGBA', (size, size))
    cell.paste(img, ((size - w) // 2, (size - h) // 2))
    return cell


def people():
    os.makedirs(os.path.join(OUT, 'people'), exist_ok=True)
    for name in PEOPLE:
        sheet = Image.new('RGBA', (CELL * COLS, CELL * len(MOVES)))
        for row, move in enumerate(MOVES):
            if move == 'still':
                clip = [Image.open(os.path.join(HERDR, 'people', name, 'south.png')).convert('RGBA')]
            elif move in ('roll', 'lose'):
                clip = frames(os.path.join(CASINO, 'moves', name, move))
            else:
                clip = frames(os.path.join(HERDR, 'people', name, move))
            for col, f in enumerate(clip[:COLS]):
                sheet.paste(fit(f, CELL), (col * CELL, row * CELL))
        sheet.save(os.path.join(OUT, 'people', name + '.png'), optimize=True)


def interns():
    files = sorted(glob.glob(os.path.join(HERDR, 'interns', '*.png')))
    names = [os.path.basename(f)[:-4] for f in files]
    sheet = Image.new('RGBA', (32 * 8, 32 * ((len(files) + 7) // 8)))
    for k, f in enumerate(files):
        sheet.paste(Image.open(f).convert('RGBA'), ((k % 8) * 32, (k // 8) * 32))
    sheet.save(os.path.join(OUT, 'interns.png'), optimize=True)
    return names


def cat():
    rows = [frames(os.path.join(HERDR, 'cat', m)) for m in ('sit', 'sleep', 'walk')]
    sheet = Image.new('RGBA', (64 * 10, 64 * 3))
    for r, clip in enumerate(rows):
        for c, f in enumerate(clip[:10]):
            cell = Image.new('RGBA', (64, 64))
            cell.paste(f, ((64 - f.width) // 2, 64 - f.height))
            sheet.paste(cell, (c * 64, r * 64))
    sheet.save(os.path.join(OUT, 'cat.png'), optimize=True)


def cards():
    # Columns follow RANKS in js/poker.js (2 … A), rows the suit bits of a card code (c d h s).
    # Row 4 holds the back. Cells are 24×32, cards 23×31.
    sheet = Image.new('RGBA', (24 * 13, 32 * 5))
    for r, suit in enumerate('cdhs'):
        for c, rank in enumerate('23456789TJQKA'):
            sheet.paste(Image.open(os.path.join(CASINO, f'card-{rank}{suit}.png')).convert('RGBA'), (c * 24, r * 32))
    sheet.paste(Image.open(os.path.join(CASINO, 'card-back.png')).convert('RGBA'), (0, 4 * 32))
    sheet.save(os.path.join(OUT, 'cards.png'), optimize=True)


def chips_and_dice():
    # Side chips 16×7 in the order w r g b p k, then dice 1–6 at y 8 (16×16).
    sheet = Image.new('RGBA', (16 * 6, 8 + 16))
    for k, c in enumerate('wrgbpk'):
        sheet.paste(Image.open(os.path.join(CASINO, f'chip-side-{c}.png')).convert('RGBA'), (k * 16, 0))
    for n in range(1, 7):
        sheet.paste(Image.open(os.path.join(CASINO, f'die-{n}.png')).convert('RGBA'), ((n - 1) * 16, 8))
    sheet.save(os.path.join(OUT, 'chips-dice.png'), optimize=True)


def copies():
    os.makedirs(os.path.join(OUT, 'props'), exist_ok=True)
    for p in PROPS:
        shutil.copy(os.path.join(HERDR, 'props', p + '.png'), os.path.join(OUT, 'props', p + '.png'))
    for p in ROOM:
        shutil.copy(os.path.join(CASINO, p + '.png'), os.path.join(OUT, p + '.png'))
    shutil.copy(os.path.join(HERDR, 'LICENSE'), os.path.join(OUT, 'LICENSE-herdr-office'))


def main():
    os.makedirs(OUT, exist_ok=True)
    people()
    names = interns()
    cat()
    cards()
    chips_and_dice()
    copies()
    with open(os.path.join(ROOT, 'js', 'art-data.js'), 'w') as f:
        f.write('// Written by tools/sprites.py: the interns in the order of img/interns.png (8 a row).\n')
        f.write('export const INTERNS = ' + json.dumps(names) + ';\n')
        f.write('// The coworkers a player can pick, in the order the lobby shows them.\n')
        f.write('export const LOOKS = ' + json.dumps(PEOPLE) + ';\n')
    print('img/ written:', len(PEOPLE), 'people,', len(names), 'interns')


if __name__ == '__main__':
    main()
