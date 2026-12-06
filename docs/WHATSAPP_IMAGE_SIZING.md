# WhatsApp chat-image sizing sheet (measured 2026-12-05)

## 1. What is and is not documented
- **Official:** Meta publishes no pixel dimensions or crop rules for images inside a chat bubble. Third-party guides say so themselves ("Meta's documentation gives no pixel dimensions"). The only official limits are file type/size (JPEG/PNG, 5 MB on the Cloud API) and business-template header guidance (about 1.91:1).
- **Reported changes:** WABetaInfo (iOS, mid-2026) describes a bubble redesign: rounder corners and photos/videos without a visible frame. No published change to Android bubble sizing. Third-party notes agree that "WhatsApp keeps a maximum height and fills the box by cropping".
- So the numbers below are **measured from our own screenshots**, not quoted from a spec. Treat them as one phone's behaviour (Android, 1080 x 2408, dark mode, group chat) until a second device confirms.

## 2. Measurements (The Omniverse Community, `.s coll --tier`, collection grid)
| | Screenshot A | Screenshot B |
|---|---|---|
| Native image (Go `collection_grid.go`: 4 cols x 3 rows) | 1010 x 1342 (h/w 1.33) | 1010 x 1342 (h/w 1.33) |
| Bubble / image width on screen | 791 px | 715 px |
| Image height on screen | 948 px | 946 px |
| Displayed h/w | 1.20 | 1.32 |
| Height if shown uncropped | 1051 px | 950 px |
| Result | **about 10% cropped, split top/bottom** (title strip and the last row's name labels gone) | essentially uncropped |

## 3. The rule they imply
1. WhatsApp **stretches the image to the bubble width**. The bubble width follows the **widest caption line** (up to about 0.73 of the screen width, 793 px here). Wide caption, wide image.
2. The displayed **height is capped at about 947 px** (about 0.39 of screen height, 0.88 of screen width on this phone).
3. If `bubble_width x h/w` exceeds the cap, the image is **centre-cropped** to the cap (not scaled down).

`displayed_h = min(bubble_w x (h/w), ~947)`

Therefore the largest ratio that can never crop, whatever the caption: **h/w <= 947 / 793 = 1.19**. Images up to ~1.33 only survive when the caption is narrow (bubble <= ~710 px): this is why other bots' ~1.27 cards look perfect, and why ours cropped only when the caption line was long.

Caveat: if the cap is proportional to screen **height**, shorter 16:9 phones crop sooner. Re-measure on a second phone.

## 4. Our images against the rule
| Image | Native h/w | Crops at a wide caption? |
|---|---|---|
| Collection / deck / tier grids (1010 x 1342, 3 rows) | 1.33 | yes (about 10%) |
| Collection grid, 2 rows (1010 x 947) | 0.94 | no |
| Card art (shoob-style) | ~1.26-1.40 | marginal; yes above 1.19 with a wide caption |
| Combat cards (1024 x 687) | 0.67 | no |
| Squares (profile, shop tiles) | 1.0 | no |

## 5. What the code does now
- Every outgoing image taller than `WA_BUBBLE_MAX_HW` (default **1.18**) gets **solid side bars** in the picture's own edge colour (transparent for transparent art). Nothing is cropped, blurred or shrunk to landscape. A 1010 x 1342 grid becomes 1138 x 1342 and shows whole at any caption width.
- Cards otherwise go out at native size and transparency with the real `image/png` mimetype (`CARD_NATIVE=flat` restores flatten).
- Switches: `WA_BUBBLE_FIT=0` (off), `WA_BUBBLE_MAX_HW=1.25` (looser), `CARD_SEND_LOG=1` and `WA_SEND_DIAG=1` (log sent dimensions).
- The earlier 5:4 landscape pad (`CARD_BUBBLE_MAX_HW=0.8`) was based on a wrong reading of the cap and is opt-in only.

## 6. To make the layouts fully native instead of padded
Render grids at about 1.15 h/w in Go (for example 4 x 3 cards of 240 x 330 with a slimmer header) so no bars are needed.

## 7. Why the collection grid looked right and single cards did not
| | Collection / tier grid | Single card (`.coll N`, `.info`, claim, spawn) |
|---|---|---|
| Who builds the image | Go (`collection_grid.go`): every card is centre-cropped (`imaging.Fill`) into a 240 x 360 cell and laid out on one canvas | Node downloads the raw source art (`axios.get(card.imageUrl)`) and sends it |
| Pixel size | always **1010 px wide** (1010 x 1342 for 3 rows) | whatever the source is, any width and ratio |
| Background | one dark colour (15,16,23), tier-coloured borders | none: transparent PNG art, or white after the old flatten, or blur after the old 5:4 pad |
| Ratio | 1.33 (and now padded to 1.18, never cropped) | ~1.3-1.5, unpredictable, so it crops whenever the caption is wide |
| Old processing | none after Go | flatten to white + JPEG + 5:4 landscape blur pad (card shrank to ~62% of the bubble) |
| Animated / tier 6 / S | grid uses the first frame | sent as an MP4 `gifPlayback` video: a different pipeline and different dimensions |

So the grid always arrived as one big, dark, predictable canvas, and single cards arrived as arbitrary art. Fix: single static cards are now framed on the **same kind of canvas** (`card-canvas` worker op): 1010 px wide, h/w 1.18, the grid's dark background, card centred and scaled to fit (transparent art such as capes sits on the dark canvas). Portrait art only; landscape art is untouched. `CARD_CANVAS=0` sends the raw art instead.
