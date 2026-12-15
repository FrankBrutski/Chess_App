# Piece model

`src/lib/pieceModel.json` is the small network `src/lib/recognize.ts` uses to read pieces off a board screenshot.
It runs on the phone; nothing here ships in the app.

How it was made:

1. Piece sets: the SVGs from lichess-org/lila `public/piece/<set>/` (32 sets: alpha, anarcandy, caliente, california,
   cardinal, cburnett, celtic, chess7, chessnut, companion, cooke, dubrovny, fantasy, firi, fresca, gioco, governor,
   icpieces, kosal, leipzig, maestro, merida, mpchess, papercut, pirouetti, reillycraig, rhosgfx, riohacha, spatial,
   staunty, tatiana, totoy) in `sets/<set>/wK.svg` etc. They are only used to draw training boards.
2. `node gen.cjs out.bin <sets,comma,separated> <boards> <seed> [keepEmpty]` draws random positions in Chromium with
   18 board colour themes, last-move highlights, coordinates, check glows, JPEG compression and a slightly-off crop,
   then runs the app's own `squareFeatures` (bundle `src/lib/recognize.ts` to `rec.js` as an IIFE named `Rec` with esbuild).
   It also paints what video and review screenshots put on a board: arrows (straight and knight-shaped), circles,
   move-quality badges, dimmed video frames with pause/replay buttons and a scrubber bar, moiré and colour casts from
   photos of a screen, and blur.
3. Real squares help most. The current model was trained on 4 × 1600 generated boards (all 32 sets) plus about 11,600
   jittered squares cut from 31 hand-labelled phone screenshots (Chess.com, Lichess, YouTube and Instagram clips).
   The screenshots themselves are private and are not in the repository.
4. `python3 train.py <train.bin,...> <test.bin> <out.json> 256 40` trains the 777→256→13 network (numpy only) and
   stores int8 weights.
5. `node real.cjs model.json` runs the whole thing (find the board, crop, read) on real screenshots.

Accuracy with 4 sets held out (staunty, tatiana, maestro, california never seen in training): 97.4% of squares,
91% of pieces (staunty 91%, tatiana 96%, maestro 94%, california 83%: its white pieces are drawn mostly in black).
Real iPhone screenshots tried: Apiary (start position, flipped) and a Chessable screen (32 pieces, flipped): all squares right.

December 2026 retrain (also trained on the app's own board colours), scored on 24 more phone screenshots kept out of
training and labelled by hand (with the owner's corrections): 98.9% of squares right (old model 96.9%). Squares hidden
under video buttons are not scored. `squareFeatures` ignores any mark that never reaches the middle of the square
(coordinate letters, badge dots, a strip of the board's frame), so the training data must be regenerated after any change
to it. The generator also draws social-video icon columns, captions, and play/pause/replay buttons.

`APIARY=1 node gen.cjs …` draws 70% of the boards on Apiary's own board colours. The model also saw squares cut from
the test fixture `src/lib/__tests__/fixtures/apiary-start-black.rgba.gz` (shifted by up to 3 px), so that test now checks
the app's own board is still read rather than measuring accuracy on unseen pictures.
