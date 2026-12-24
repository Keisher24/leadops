# 0009 · Landing page video

**Decision.** Serve the owner's sales video from the app (`apps/web/public/vsl/`), not from YouTube or Vimeo. The landing page promises no tracking pixels, and an embedded player would let a third party see visitors. It also works offline for demos.

**File.** The 66-second, 14.7 MB original was re-encoded to 7 MB at 1080p, 60 fps (`libx264 -crf 25`, fast start). Only the poster loads until a visitor presses play. Captions and the transcript come from the narration script, and a browser test keeps them identical. Captions start off because the video already shows most words on screen.

**When it ends** the page shows the real **Claim your free PDF** button, because the closing scene contains a picture of a button that cannot be clicked.

**Limits.** Every campaign shows the same video, like the rest of the page copy. Before heavy ad traffic, move the file to a CDN or object storage. The narration is a synthetic voice. The music is CC0 ("The Lucky Ticket" by Antenalosmusic). The owner confirmed the sound effects are fine to use.

**Guide name.** The PDF is now "Right fit, right time, right person", the title shown on the cover in the video.

**Rollback.** No migrations. Revert the commit.
