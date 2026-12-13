# Casino props (our own)

Drawn by hand for Casino Night in the PixelLab pixel-art workbench (no AI generation), in the palette of
`art/herdr-bases/` and the chip colours of `css/table.css`.

- `chip-top-<c>.png` 16×16, chip seen from above
- `chip-side-<c>.png` 16×7, chip seen from the side; stack them 3 px apart
- `die-1.png` … `die-6.png` 16×16
- `chips-dice-sheet.png` 96×42, all of the above in one sheet (row 1 top chips, row 2 at y 17 side chips, row 3 at y 26 dice)

Colours: `w` 1 · `r` 5 · `g` 25 · `b` 100 · `p` 500 · `k` 1000, same letters as `DENOMS` in `js/ui.js`.

## Cards, dealer button, crime mask
Same palette, plus the card-back blue of `css/table.css` and gold `#e8b64c`.

- `card-<rank><suit>.png` 23×31, 52 cards. Ranks `A 2–9 T J Q K` (T is ten), suits `s h d c`, as in the game's
  card codes. A bold rank 9 px tall over a big 9×9 suit, the same layout as the CSS cards, so it reads at 2×;
  J Q K have a thin gold frame
- `card-back.png` 23×31, blue diamond weave with a gold seal
- `dealer-button.png` 16×16
- `crime-mask.png` 16×9, a bandit eye mask (for crime / jail)
- `cards-sheet.png` 312×160: one suit per row (s h d c, A…K, 24 px apart, rows 32 px apart), then the back, D
  button and mask on row 5. `cards-sheet@4x.png` is the same sheet enlarged for viewing

## Room pieces (PixelLab, 13 Dec 2026)
Made with PixelLab `create_image_pixflux` (1 generation each) with the palette forced to the herdr props plus the
colours above, so they sit with the herdr art. Fixes were drawn by hand afterwards.

- `table-top.png` 294×136, oval poker table from above (Hold'em and Stud). The rail had two notches with chips
  in them; they were filled by hand
- `dice-table.png` 319×127, Street Dice table with a rail and dice tray. The red FOR / blue AGAINST boxes and
  labels were drawn by hand
- `bar.png` 88×83, bar counter, bottle shelf, glasses and two stools (front view, like the herdr props)
- `bank-window.png` 76×74, teller counter with bars, a round vault door and coins
- `jail-back.png` + `jail-bars.png` 84×76, a stone cell with a bench, and its front bars and padlock (drawn by
  hand) as a separate layer: draw back, then the prisoner, then the bars
- `neon-sign.png` 160×51, "CASINO NIGHT" in yellow neon with pink stars; add the glow in CSS (drop-shadow)

## Moves (PixelLab animate, PixMiniMax)
New animations of the herdr coworkers (MIT, see `art/herdr-bases/`), made from each one's `south.png`:
1 generation per clip, 16 in all. Courier has none: they only walk.

- `moves/<name>/roll/000–008.png` 68×68, shake, wind up and throw two dice. Frame 000 is the standing pose
- `moves/<name>/lose/000–008.png` 68×68, shoulders drop and the head hangs
- 68×68 frames, laid out like the herdr `cheer`/`nap` frames, so they swap in place
- `moves/moves-sheet.png` 720×1280: 80×80 cells (frame at +6,+12), 9 columns, rows berry, biscuit, jazz, kuma,
  mochi, plum, pops, ribbit, each with a roll row and then a lose row
