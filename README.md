# PixHaven

Offline AI image upscaler and photo organiser for Windows and Linux (Electron + React + TypeScript + Tailwind).
Upscaling runs on the GPU through [realesrgan-ncnn-vulkan](https://github.com/xinntao/Real-ESRGAN-ncnn-vulkan)
(Intel Arc / Iris Xe, NVIDIA, AMD), or on the CPU through SwiftShader when no GPU works. "Sort by person" finds faces
with YuNet + ArcFace (ONNX Runtime, DirectML on the GPU), groups them into "Person 1", "Person 2"…, and moves each photo
into one folder per person — group photos are tagged for the other people instead of copied — after a review and a dry
run, with full undo.
"Tidy up" finds duplicate and blurry photos and sorts folders by date or place (offline GeoNames data).
The media library browses every drive showing only photos and videos, with thumbnails for phone HEIC, camera RAW
and every common video format (bundled FFmpeg), plays every video, and keeps labels, star ratings and playlists for
photos and videos; watched folders are indexed in the background. There is a command line too. Nothing is uploaded.

Status: **Phases 0–5, v2.0 Phases A (Browse), B (Play), C (Labels and stars) and v2.1 (watched folders and polish) done.** Renamed from ClearUp to **PixHaven** in 0.6.0 (new round icon). Not done: code signing and landing page (skipped by choice); auto-update is on (GitHub Releases); Linux packages must be built on Linux (WSL or the GitHub Actions workflow).

## Setup

```bash
npm install
npm run setup:engine     # downloads the engine, models, face models, places, FFmpeg and ExifTool into resources/
```

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Run the app with hot reload (F12 opens DevTools) |
| `npm test` | Unit tests: size planning, file naming, BMP reader, face grouping (weak faces), labels read back from files, dry run → apply → undo on real files |
| `npm run e2e` | Builds, opens the real app, drives the upscale UI and GPU engine (incl. queue, resume, cancel); screenshots + `results.json` in `e2e-output/` |
| `npm run e2e:tidy` | Phase 5: Home theme switch, duplicates & blurry, sort by date / place, undo |
| `npm run e2e:watch` | v2.1, two launches with their own app data: watch two folders, instant search from the index, keyboard shortcuts, labels and stars on a photo in the viewer, "Family, 4+ stars" over folders never opened, save a playlist and play it (goes on by itself), indexing paused during playback, live changes (new, moved with labels, renamed subfolder, deleted), photos not kept open, writing into MP4/JPG/.xmp and keeping it current; restart: everything kept, a file added while closed is found |
| `npm run test:scale` | Doc's scale test: indexes 100,000 files, cancels at 40,000, resumes, queries (≈ 10 s on the test laptop) |
| `npm run e2e:tags` | v2.0 Phase C, three launches: 5 labels on one video, bulk-label 52, stars from keys and grid, filter "Family AND 2024, 4+ stars", rename in and outside the app, manage labels, export; restart; then a fresh "laptop" with the videos elsewhere imports the export |
| `npm run e2e:player` | v2.0 Phase B: every test video plays (direct / repackaged / converted), 4K HEVC + AV1 on the hardware decoder with no dropped frames, sound tracks, subtitles, seeking, preview, speed, full screen, resume, recently played |
| `npm run e2e:library` | v2.0 Phase A: drives, media-only browsing, a thumbnail for every format, list view, search, viewer, no-permission folder, a drive appearing (subst), a 5,000-file folder |
| `node tests/make-media.mjs <folder>` | Builds the mixed-format test folder (17 photo formats incl. HEIC and 7 RAW, 17 video formats) |
| `npm run e2e:sort` | Same for Sort by person: scan → review → dry run → apply (no copies, people tagged, folders checked against the photos' real names) → re-scan → undo, on ~50 public test photos (`phase0/fetch-test-photos.mjs`, or set `CLEARUP_TESTPHOTOS`) |
| `npm run e2e:combine` | Photos → Combine people on two sorted folders made by the test (the same person in both): match, name, estimate, combine, files/face data/names/shortcuts checked, destination opened; Move to / Rename; Merge into… (by hand and by face); search and sort people in Photos and the Sort review; a second rename while a file in the folder is open; the details card in Photos; then Sort → Estimate time |
| `npm run e2e:churn` | 1.0.9: a watched drive whose AppData changes every 30 ms for 20 s: PixHaven answers within 500 ms, tabs open quickly, nothing from AppData is indexed, no repeated full passes, no crashes; Home's Recently played × and Clear all |
| `npm run e2e:facevideo` | 1.0.8 with real faces: public portraits scanned by the real Sort scanner, a video made from two other photos of one person; he is found (and nobody else), with his folder, photos and the right times; the Theatre panel |
| `npm run e2e:attic` | 1.0.7, against a real Attic server from the attic repo next to this one, reached through this PC's network address: "Move to Attic" grey before set-up, address → 6-digit code → sign in (wrong password refused, password not kept), a device account's empty view, the master's files, thumbnails and details over the network, stars kept in PixHaven, an Attic video playing, Move to Attic (labels follow, original to a test recycle bin), the Videos tab's Attic source, rename and delete on Attic (its trash), Move to this PC |
| `npm run e2e:videos` | 1.0.6: Videos tab (empty state, drives offered, a folder added, sort, search, where), paused middle controls (play, next), Labels & stars in full screen (fades while playing), who made each label (from a photo's keywords vs by you, filter) |
| `npm run e2e:tabs` | Library tabs and the details card: video and photo details (EXIF), several items, I; copy a video in one tab and paste in another, drag a photo onto a tab, cut and paste back, selection and scroll kept, tabs restored after a reload, Ctrl+T / Ctrl+Tab / Ctrl+W, scroll kept, sidebar arrow / Ctrl+B; folder totals, stars and labels for two videos from the card; the watch page (Up next, Theatre without restart, Full screen, pause on tab switch, Esc back); the nightOwl tip and preset |
| `npm run e2e:privacy` | Hidden folders, photos, videos and labels (password, wrong password, unlock, lock, rename, change password); Library Copy / Paste, New folder, Copy to |
| `npm run e2e:wallpaper` | Wallpaper recommended with photos made for this screen: ready, upscale first, blurry and wrong-shape ones left out, Set as wallpaper (faked, the desktop is not changed), Upscale, hidden photos left out |
| `npm run e2e:editor` | Video editor on real files made with the bundled FFmpeg: Convert (→ H.264, copy, fit under 1 MB, MP3, GIF, HEIC → JPG, Stop), Edit (lossless trim, split, cut out + 9:16 + 2× + mute + text + fade, save a frame), Join; player ← / X, full screen without Labels |
| `npm run e2e:scale` | Opens a made-up 70,000-photo, 2,500-person sorted folder in Photos (first time, again, after Explorer renames/moves) and then Settings with 240,000 cache files; fails if the app is held for over 1 s |
| `npm run dist` | Type-check, build and make the Windows installer `dist/PixHaven-Setup-<version>.exe` |
| `PixHaven.exe --selftest out.json` | Installed app: GPU check, one real upscale, a face scan, a video thumbnail, an on-the-fly video conversion, labels export/import, ExifTool writing and reading back (labels, stars, people) and the folder index; JSON report, then exits. Add `--cpu` to test CPU mode, `--with-download` to test the model download |

## Command line

Installed app: `"%LOCALAPPDATA%\Programs\PixHaven\pixhaven.cmd" --help` (add that folder to PATH to type just `pixhaven`).
Development: `scripts\pixhaven-dev.cmd --help` after `npm run build`. Linux: `PixHaven-<version>.AppImage --cli --help`.

```
pixhaven upscale <image|folder>… [--scale 2|4 | --target 1080p] [--model fast|photo|anime] [--format png|jpg|webp] [--out <folder>] [--cpu]
pixhaven sort <folder> [--subfolders] [--apply]
pixhaven duplicates <folder> [--match identical|same|similar] [--move]
pixhaven blurry <folder> [--threshold 150] [--move]
pixhaven organize <folder> --by date|place [--depth year|month|country|city] [--unknown-folder] [--apply]
pixhaven undo <folder>
```

Nothing moves without `--apply` / `--move`; results go to stdout, progress to stderr; exit codes 0 ok, 1 failed, 2 bad usage.
Command-line options never change the app's saved settings.

## Linux

Code paths are platform-aware (engine binary, CPU fallback, GPU detection, unzip, Trash). Build on Linux:
`npm ci && node node_modules/electron/install.js && npm run setup:engine && npx electron-vite build && npx electron-builder --linux`
→ `dist/PixHaven-<version>-x86_64.AppImage` and `.deb` (needs `unzip`; GPU upscaling needs Vulkan drivers, e.g. `mesa-vulkan-drivers`).
`.github/workflows/build.yml` builds and tests Windows + Linux on every push once the project is on GitHub.

## Layout

```
src/main/            Electron main process
  index.ts             window, clearup:// image protocol, IPC, --selftest, --sort <folder> (Explorer menu), first-run test
  queue.ts             one job queue for all heavy work (GEN-01)
  engine.ts            realesrgan-ncnn-vulkan runner (progress, cancel, CPU via SwiftShader)
  upscale-job.ts       prepare → engine → resize/encode with EXIF; single + folder jobs, ETA, resume
  models.ts            quality models download on first use (pinned SHA-256)
  updater.ts           electron-updater (active once a publish target is configured)
  db.ts                face database (node:sqlite, built into Electron)
  sort-service.ts      Sort by person: file listing (skips OneDrive online-only), worker, review/merge/split
  faces/               detect.ts (YuNet + ArcFace, face quality), cluster.ts, pipeline.ts, sort-worker.ts
  sorter/              plan.ts (dry run), apply.ts (apply, people written into photos, log, undo),
                       people-manifest.ts (.clearup/people.json: group photos shown in other people's folders),
                       combine.ts (people across sorted folders: match by face, move into one destination)
  tidy/                inspect.ts (SHA-1, dHash, blur, EXIF date/GPS), dupes.ts, organize.ts, geo.ts (offline places)
  tidy-service.ts      Tidy up: scan, results, previews, apply, Recycle Bin
  cli.ts               command-line mode (--cli)
  library-service.ts   media library: drives, folders, thumbnails, viewer previews, search
  tags-service.ts      labels and stars: library.db location, daily backups, export/import, rename/move in the app,
                       playlists, re-linking moved files, writing into files (TAG-08) and reading them back
  library/file-tags.ts reads stars, labels and people out of files and sidecars (one ExifTool process kept open)
  watch-service.ts     watched folders: background indexing, live changes (one recursive watch per folder), offline drives
  player-service.ts    video player: sessions, clearup://media (byte ranges) and clearup://stream (FFmpeg), resume
  library/             browse.ts (drives, listing, system folders, search), thumbs.ts (cache + queue),
                       ffmpeg.ts (video facts/frames, HEIC), raw.ts (camera RAW previews),
                       player.ts (direct / remux / transcode decision, stream arguments, keyframes, subtitles),
                       tags.ts (labels, stars, positions, playlists, fingerprints, re-linking, export/import, CSV),
                       media-index.ts (watched-folder index: resumable passes, folder re-reads, search),
                       xmp.ts (ExifTool: stars and labels into files or .xmp sidecars)
src/renderer/        React UI: Home (+ ☀️/🌙 theme switch), Library (tree, grid/list, viewer), Upscale, Sort, Tidy up, Settings
build/installer.nsh  adds/removes the folder right-click "Sort by person with PixHaven"
tests/               unit tests (node --test) + e2e scripts
phase0/              proof of concept + PHASE0-RESULTS.md
```

## Behaviour notes

- **Models:** Fast = `realesr-animevideov3` (bundled). General photo (`realesrgan-x4plus`) and Anime download once (45 MB).
- **Low-spec mode** turns on with integrated graphics: tile 192, threads 1:2:2, Fast pre-selected for folders, no 4K.
  GPU out-of-memory halves the tile size and retries. No working Vulkan GPU → CPU mode, with a warning.
- **Upscale output:** `name_upscaled.ext` next to the original (or a chosen folder), never overwriting. EXIF kept.
  Re-running a folder skips images that already have a result (Settings → Upscaling folders).
- **Sort by person (0.7):** fingerprints come from ArcFace ResNet-100 (ONNX Model Zoo, Apache-2.0, 8-bit, 65 MB), each
  face read as is and mirrored. On test faces made darker, brighter, side-lit, smaller or blurred it still matched the
  same person 97–100% of the time at the default strictness 0.34, against 84–97% for the old SFace at its 0.42 default,
  with almost no wrong matches (SFace made 10–70× more at looser settings). Every face gets a quality score (size,
  sharpness, light, head turn): weak faces never start or link groups — they only join a clear match (threshold + 0.05,
  and 0.07 ahead of the next person), otherwise their photo stays put ("Couldn't recognise"). Fingerprints from the old
  model are made again on the next scan; who-is-who the user settled (and sorted folders) is kept by face position.
  People are "Person 1", "Person 2"… — names are no longer read from file names or text, and folders are never renamed.
  A photo with several people moves once, to the person with the biggest face; everyone in it is written into the photo
  (XMP `PersonInImage`, read by Lightroom, digiKam…), and the other people's folders show it from
  `<folder>/.clearup/people.json` (relative paths, so it works on any drive or computer with PixHaven). No copies.
  Every action is logged in `<folder>/.clearup/sort-log.jsonl`; Undo replays it backwards and takes the people out of
  the photos again (photos without metadata of their own come back byte for byte). An interrupted Apply can be finished
  or undone next time. Folders made by a sort — on this computer or listed in `people.json` — are skipped by later scans.
- **Upscale low-resolution photos (0.7.4, optional; opt-in since 0.7.5):** with "Recommend low-resolution photos for
  upscaling" ticked on the folder screen, the review lists photos under 2 megapixels and under 1,600 px on the long side (JPG, PNG, WEBP), all ticked. "Upscale and replace" makes each 2× bigger (4× under 720 px) in
  the same format, with the Photo model when downloaded (else Fast). The result keeps the name, date, EXIF and XMP
  (people, labels); the original goes to the Recycle Bin. Face data and labels are updated, so nothing is scanned again.
- **Reopening a sorted folder (0.7.5):** choosing a folder scanned or sorted before opens straight on its people. Person
  folders (or the sorted folder itself) renamed or moved in Explorer are recognised from the photos inside (name and
  size): face data, the "also shown in" list and the undo log follow, so nothing is sorted twice and Undo still works.
  A renamed person folder renames the person: the name inside their photos (group photos kept elsewhere too) changes
  in the background, and Undo takes the new name out.
- **Group photos, both ways (0.7.6):** the folder keeping a group photo marks it "Also in · Person 4"; the other
  people's folders mark it "Kept in · Person 2" (grid, list and viewer). On Windows each other person's folder also gets
  a shortcut to it (`beach.jpg.lnk`, about 1 KB, description "PixHaven group photo"), so File Explorer shows it there
  too; PixHaven keeps these in step with `people.json` (retargeted on renames, removed by Undo) and never touches other
  shortcuts. Folders sorted on another computer get theirs when opened.
- **Photos tab (0.7.6):** lists folders sorted before (and opens any folder). A sorted folder opens on its people — person
  folders renamed in Explorer are recognised — and a person shows their folder, group photos included. The Folders
  view browses it with New folder (Ctrl+Shift+N), Cut / Copy / Paste (Ctrl+X / C / V, in-app clipboard), Rename (F2,
  files and folders), Move to… and Copy to…. Never overwrites (" (2)"), moves across drives copy-check-delete, RAW
  sidecars travel along; labels, the people list and the shortcuts follow moves, face data on the next open.
- **Combine people (Photos tab, 0.9.2):** each sorted folder has its own people, so the same person sorted in
  several folders had several folders. "Combine people…" takes the sorted folders and a destination, compares their
  people by face (average fingerprint of each person's best 300 faces, plus a face-by-face check on 24; the same name
  given in two folders counts a little; two people of one folder are never joined; a group only grows when every pair
  in it matches) and lists who is in more than one folder, with the name the user gave (else numbered). After ticking
  and naming, a time estimate (files and size counted on disk, same drive or not, names to rewrite) and a confirmation,
  every person folder moves into the destination — renamed in one go on the same drive, copied-checked-deleted across
  drives — and the same person's folders become one. Face data moves with them (the destination opens like any sorted
  folder), the names inside the photos change where needed, labels and stars follow, the group photo list and
  shortcuts move to the destination, and the old folders' sort logs follow the files (their Undo still finds them).
  Every move is listed in `<destination>/.clearup/combine-log.jsonl`; there is no one-click undo. Choosing one of the
  sorted folders as the destination keeps its people where they are. 3,000 people in 40 folders compare in ~7 s.
- **Video editor, phase 1 — Convert (1.0.1):** a new tab (also "Convert…" on a Library selection of videos or
  HEIC photos; files can be dropped in). Targets: MP4 H.264 / HEVC / AV1, WebM VP9, MOV ProRes, MP3, M4A, GIF, and
  JPG / PNG for photos (HEIC through FFmpeg, EXIF copied with ExifTool). The bundled FFmpeg is an LGPL build, so
  encoders are tested once per run and the best one used: Quick Sync / NVENC / AMF / Media Foundation, else
  OpenH264, Kvazaar (HEVC), SVT-AV1, libvpx, prores_ks. Quality Small / Balanced / Best, resolution (only made
  smaller), "Fit under N MB" (bitrate from the length, sound 128k), keep or drop the sound, save next to originals or
  in a folder. Same codec and nothing to change → the video is copied (seconds, lossless). Never overwrites
  ("(converted)"), keeps the original's date, writes to a ".part" file first; Stop removes it. Runs in the job queue
  with progress, speed and time left. Logic in `src/main/convert/plan.ts`. On the test laptop an 8 s 720p HEVC → H.264
  took 2 s (Quick Sync).
- **Video editor, phase 2 — Edit and Join (1.0.1):** Edit opens one video: a preview (the file itself when Chromium plays
  it, still frames otherwise) over a timeline of 10 thumbnails — Start here / End here (trim), "Cut out from here… …to
  here", Split here (each piece its own file) — and cards for rotate / mirror / flip, crop (9:16, 1:1, 4:5, 4:3, 16:9,
  with a position slider), speed (0.25–4×, sound kept in tune with chained atempo), sound (volume 0–200%; music mixed
  under it or instead of it, looped and faded out), look (brightness / colour through hue, contrast through curves —
  the LGPL FFmpeg has no "eq"), steadying (deshake), text (drawtext from a temp file with expansion off, so any
  characters work; Segoe UI), fades in/out, and frames (this one as JPG / PNG, or one every N s into "<name> frames").
  Rotate, look, crop box, text and speed show live on the preview (CSS, approximately). A plain trim / split is saved
  without converting (-c copy) unless a cut would land more than 1 s before its keyframe — then it is cut exactly.
  Outputs: "<name> (edited).mp4", "(part N)", never overwriting; in the job queue with progress. Join puts ticked videos
  one after another (↑ ↓ to order), each made the first one's size (letterboxed), silent ones given silence. Planner:
  `src/main/convert/edit.ts`; shared timeline maths: `src/shared/edit-math.ts`.
- **Player (1.0.1):** ← in the top left goes back (in full screen it leaves full screen first), X in the top right
  closes; in full screen the Labels & stars button and panel are hidden.
- **Hidden items (1.0):** folders, photos, videos (Library, Photos: Hide / Unhide; a person: Hide person) and labels
  (Manage labels: Hide — the label and its files) stay out of every PixHaven screen until unlocked with a password: folder
  listings and the folder tree, search, labels and filters, playlists, watched-folder views, recent videos, Photos'
  folders, people and photo lists, and Wallpaper recommended. All of it passes `src/main/privacy.ts` in the main
  process. Unlocked, hidden items show with a "Hidden" mark; PixHaven starts locked. The password (scrypt, salted) and
  the hidden list live in library.db; hidden paths follow renames and moves made in the app (not ones made in
  Explorer). Wrong passwords slow down after 5 tries. Removing the password shows everything again. Files are never
  changed: File Explorer still shows them. Settings → Hidden items: set, change, remove, lock.
- **Library clipboard (1.0):** Cut / Copy / Paste (Ctrl+X / C / V, also between folders), New folder (Ctrl+Shift+N) and
  Copy to…, as in the Photos tab.
- **Wallpaper recommended (1.0):** photos for this computer's screen (physical pixels; a choice when there are several):
  big enough to fill it, at most 22% cropped to its shape, and sharp (Tidy up's blur threshold). Looks in the watched
  folders (from the index) or any folder; each photo is measured once (header size, sharpness from a 512 px copy) and
  remembered in userData/wallpaper-cache.json. "Ready" (best fit first) → Set as wallpaper (Windows Fill, through
  PowerShell; other formats saved as a JPG copy first); "Upscale first" (needs 2× or 4×) → Upscale. Hidden photos are
  left out.
- **Merge into… (Photos, 1.0):** a person's view has "Merge into…". Each of their photos is compared with everyone else
  in the sorted folder (its 3 nearest faces there, at strictness − 0.04, and 0.05 ahead of the next best; never someone
  already in that photo). All alike one person → "Merge N photos into Person 4"; spread over several → one click sends
  each photo to its person; unclear ones stay. Or "Merge all here" on any person (searchable list). Files kept in the
  person's folder move into the new person's folder (group photos kept elsewhere stay), the face, the name inside the
  photo, labels, the group photo list and shortcuts follow, the old sort log too; an emptied person and folder go.
  Moves are listed in `<folder>/.clearup/merge-log.jsonl`. Runs in the sort worker.
- **Search and sort people (Photos → People and Sort's review, 1.0.2):** a search box finds people by name or number
  (typing "4" puts Person 4 first, then everyone with a 4 in the name); sort by most photos, fewest photos, person
  number or name (A–Z, numbers in order). The order is remembered; in the review, a search also opens "Unsorted".
  `components/PeopleFilter.tsx`.
- **Fixes (1.0.3):**
  - **Settings "Not Responding":** the face data and thumbnail cache sizes were added up one file at a time on the main
    process (logs showed 11–26 s); "files not found" for labels took up to 17 s. Both are now counted in the
    background (`dir-size.ts`, `TagStore.missingRows`), and so is the thumbnail cache trim 30 s after start.
  - **Rename failed with EPERM:** Windows will not rename a folder while a file in it is open, and right after a
    folder opens its thumbnails and labels are being read. A rename now drops the thumbnails waiting inside that
    folder, waits for the ones being made, and tries again for up to ~8 s (`renameRetrying`); if something else
    still holds a file, it says so.
  - **Thumbnails stalled after a rename:** writing the new name into hundreds of photos read the same drive as the
    thumbnails. It now goes in batches of 25 and waits while thumbnails are being made; a file that never answers
    frees its thumbnail slot after a minute; the cache lookups of one request share one transaction.
- **Library tabs (1.0.4):** a tab strip above the Library; each tab is its own Library (folder, back/forward, search,
  scroll position and selection kept). Cut / Copy is shared by all tabs, so copy videos in one tab and Paste (Ctrl+V)
  in another; photos and videos can also be dragged onto a tab (moved there; hold Ctrl to copy). After a move, the
  other tabs show their folder again by themselves. Open tabs are remembered after a restart (`lib.tabs` in the
  window's local storage, at most 12). Ctrl+T new tab (same folder), Ctrl+W close, Ctrl+Tab / Ctrl+Shift+Tab, Ctrl+1–9,
  middle-click closes. A tab in the back does not redraw for thumbnails; searches are cancelled per tab.
  `pages/LibraryTabs.tsx`.
- **Details card (Library and Photos, 1.0.4):** a card on the right of the grid for the selected item: preview, name,
  folder, type, size, modified/created; videos add length, resolution, codec and frame rate, bitrate and audio tracks
  (FFprobe); photos add resolution and megapixels, date taken, camera, lens and exposure (ExifTool, size as shown for
  turned photos), stars, labels and people. Several selected: counts, total size, total length. Open / Show in
  Explorer / Copy path. Read only for the one item selected, 120 ms after the selection settles
  (`library/details.ts`, `components/DetailsCard.tsx`). I (or the ⓘ button) shows or hides it; remembered.
  The grid also keeps its scroll position when its page or tab is hidden and shown again.
- **Hide the Library sidebar (1.0.4):** the arrow at the left of the Library toolbar (or Ctrl+B) hides or shows the left
  column (labels, playlists, watched folders, quick access) in every tab; remembered (`lib.sidebar`).
- **Watch page (Library, 1.0.5):** opening a video (or Play all) plays it large inside the tab, like a video site:
  name, size, resolution, length and folder underneath with its stars and labels (editable), and **Up next** on the
  right with the other videos of the folder, view or playlist (thumbnail, length, stars; the next one plays when a
  video ends). **Theatre** (T) widens the video and moves Up next below it, without restarting it; **Full screen** (F)
  is the player's own. Esc / Backspace / "Back to …" returns to the folder with the last video selected and the scroll
  position kept (the grid stays mounted, hidden). Switching tab or page pauses it. The video has square corners on
  purpose: a rounded, clipped video can't use the graphics card's overlay and dropped ~2.5% of frames at 4K.
  `components/WatchPage.tsx`, `Player` with `embedded`.
- **Details card, 1.0.5:** with nothing selected it shows the totals of what is shown (files, photos, videos, folders,
  size, length, dates); stars and labels can be changed from the card for one item or several at once ("mixed"
  stars, how many carry each label).
- **Live wallpapers for nightOwl (Video editor, 1.0.5):** a tip says which format to use: MP4 (H.264), sound off,
  1080p (WebM VP9 second; HEVC needs Microsoft's HEVC Video Extensions, so a wallpaper may stay blank). "Use live
  wallpaper settings" sets that in one click; H.264 carries a "Best for nightOwl live wallpaper" badge.
- **New look, "Lumen" (1.2.0):** deep indigo dark theme (and a matching light one) with one violet accent, Manrope
  (bundled, `@fontsource-variable/manrope`), quiet scrollbars, no all-caps labels. The sidebar is a narrow rail of icons
  with their names under them, grouped Browse / Create / Organise; Saver mode, background work, the job queue, hidden
  items and the GPU sit at its foot as small items (details in their tooltips). Empty stars under grid tiles show only
  under the mouse or on a selected tile.
- **Home dashboard (1.2.0):** time in PixHaven (today as a ring, the last 7 days, this week, all time), the library
  (photos, videos, people, storage, watched / not watched), what was done (upscaled, videos made, sorted by
  person, tidied up, duplicates removed, wallpapers; counted from 1.2.0 on), Recently played and the most used labels (hidden labels left
  out). Time counts only while the window is in front and the computer in use (2 minutes without input = away);
  everything is kept in `<userData>/stats.json` (`main/stats.ts`, IPC `stats:dashboard`).
- **App background (1.2.0):** any JPG / PNG / WEBP / GIF / BMP as a picture behind the whole app, blurred and darkened
  (Settings → Appearance: Blur, Darken, Remove; Home → Appearance; "Use as background" in the photo viewer). With one
  set the panels turn see-through (`html[data-bg]`). Settings `background { path, blur, dim }`.
- **Saver mode (1.2.0):** "Light mode" is now called Saver mode on screen (it was easy to mix up with the Light theme);
  the setting is still `lite`.
- **Three looks (1.2.1):** Settings → Appearance (and Home → Appearance) picks Lumen, Darkroom or Studio, each in light
  and dark. Darkroom: warm walnut and amber, Bricolage Grotesque + IBM Plex Sans, a text sidebar with icons, Home with
  big counts beside a contact sheet of the newest photos and a ledger of what was done. Studio: graphite and cyan, Geist,
  square corners, a text sidebar with counts, Home with a totals strip, a wall of recent photos and a side column (time
  over 14 days, done, labels). `:root[data-look]` in styles.css; settings `look`; `stats:dashboard` adds `recent`
  and `time.days14`.
- **Small player (1.2.1):** a video playing on a watch page (Videos or Library) keeps playing in a small player in a
  corner when you go to another tab. Drag it to any corner (it snaps), drag its inner corner to resize (320–960 px,
  remembered), double-click or "Back to the video" to return, × to pause and close. Only one video plays at a time.
  The same `<video>` element moves between the page and the box, so nothing reloads. Settings → Playing videos →
  "Small player when you change tabs" (on by default).
- **Small window when minimised (1.2.1):** with it on (Settings → Playing videos, or the watch page's button),
  minimising PixHaven moves the playing video into the browser's picture-in-picture window, always on top; restoring
  brings it back, and its "back to tab" button shows PixHaven again (`renderer/pip.ts`, main `minimize`/`restore`).
  Off by default.
- **Five more looks (1.2.2, PIX-3):** Glass (frosted see-through panels over a colour mesh), Spatial (floating
  panels and rail with depth, Segoe UI Variable), Skeuomorphic (paper and leather, bevelled buttons, serif headings),
  Liquid glass (clear pill buttons with a sheen) and Maximal (dots, thick outlines, hard shadows, Bricolage). All in
  light and dark, with Lumen's rail and Home. `renderer/looks.css`; `ph-btn`/`ph-toggle` hooks in ui.tsx.
- **Crafted interactions (1.2.2, PIX-4):** toggle squash, hold to confirm (Clear in Settings, Clear all on Recently
  played), tap pill glide (theme switch and all segmented choices), skeleton handoff and number odometer (Home counts),
  button to progress (Upscale's Cancel is the job's progress bar), search expand (Videos), origin-aware menus, velocity
  tilt (thumbnails), dark mode wipe (View Transitions from the click), swipe actions (Up next: swipe left to mark
  watched) and delete collapse (Recently played). `components/craft.tsx`, `craft.css`, `craftMotion.ts`,
  `themeWipe.ts`; all still for "reduce motion".
- **Home slideshow (1.2.2, PIX-2):** a slideshow card on Home in every look: random photos from the watched folders,
  a new one every 6 s with a cross fade and a slow drift, paused while the window is hidden and gone on other tabs.
  Its menu narrows it to a label, starred photos (3+) or a folder (remembered); hidden items never show; a click opens
  the photo's folder. `home:slides`, `media-index.randomImages`.
- **People Portfolio (1.2.2, PIX-5):** Settings → People Portfolio → choose the folder People Portfolio's automatic
  backups go to. PixHaven reads the newest `people-backup-*.json` (never writes to it). When a label of the playing
  video is a person's name there (any case), their card (photo, age, nationality, bio, labels, links) shows on the
  watch page, above "People in this video" in Theatre. People Portfolio's local photo folders are matched once to
  folders here (one of the same name in the library is offered); Attic photos come through Attic; Google Drive
  photos show initials. `main/portfolio-service.ts`, settings `portfolio`.
- **Recommended videos (1.2.2, PIX-6):** under the video's details (normal view) or under People Portfolio and "People
  in this video" (Theatre): the other videos of the list ranked by the same people, shared labels, a similar name and
  their star rating (well-rated videos follow the matches). `components/Recommended.tsx`.
- **Marked photos from People Portfolio (1.2.3, PIX-7):** the person's card also shows the photos marked in People
  Portfolio (its "Marked" strip, `marked` in the backup), in the order they were marked, up to 40; click one to see it
  large (← → step through, Esc closes). Google Drive ones and photos in unmatched folders are left out.
- **Why a video will not play (1.2.3, PIX-8):** instead of a one-line error (or silently going on to the next video
  when one stopped early), the player shows a card: what is wrong in words (file gone, its folder gone, drive not
  connected, empty, incomplete — moov missing, damaged, unsupported, no picture, stops at m:ss of m:ss, locked by
  another program), what FFmpeg or the player said (copyable), and fixes: Try again, Show in folder / Open its folder,
  and Repair a copy, which writes "<name> (repaired).mp4" beside the original (re-packaged reading past broken parts,
  else converted with this PC's encoder) and plays it; the original is never changed. `main/play-doctor.ts`,
  `player:diagnose`, `player:repair`.
- **Clear view (1.2.3, PIX-9):** a GPU filter (contrast-adaptive sharpening plus a little contrast) over the playing
  video, on by itself when the picture's short side is 360 px or less; the eye button (or C) turns it on or off for
  the video. Only what is shown changes. It needs the picture readable from WebGL, so `clearup://media|stream`
  answers carry `Access-Control-Allow-Origin` (scheme `corsEnabled`) and the player's `<video>` is `crossOrigin`.
  `components/ClearView.tsx`.
- **Videos per person in People Portfolio (1.2.8, PIX-25):** videos with a person's name as a label are counted into
  `pixhaven-videos.json` in People Portfolio's backup folder (`main/portfolio-videos.ts`): a moment after labels change, and when
  the window loses focus (at most every 10 minutes if no label changed). Copies count once, hidden videos never; only names People
  Portfolio has are written. It shows the count and Watched (`src/lib/videoCounts.ts` there).
- **Check for mix-ups for one person (1.2.8, PIX-26):** the same check from a person's page, in more detail: also groups of 2–4
  photos and single photos that clearly are another person, and everyone who looks like this person (`only` in `findMixups`).
- **Hide renamed folders (1.2.7, PIX-22):** Photos → a sorted folder → Hide / Unhide: person folders that are not "Person N" go out
  of People and Folders, remembered per folder (localStorage). No password; `components/PushButton.tsx`.
- **Add to People Portfolio (1.2.7, PIX-23):** named person folders are written to `pixhaven-people.json` in People Portfolio's
  backup folder (its data is inside the browser). People Portfolio (`src/lib/pixhaven.ts` there) shows them; one click adds new
  people and links the folder of those already there by name. Anyone linked to another folder is left alone.
  `main/portfolio-send.ts`; the photo folder is then matched by itself (`matchSent`).
- **Better matching (1.2.7, PIX-24):** two groups of 8+ faces are also compared as wholes (`alike` in `faces/cluster.ts`), in Sort
  and in Combine. On 52 people named by hand (120 faces each at most, among 900 others) faces in the wrong named person went from
  141 to 29, and grouping takes less than half the time. 2–7 photos that all point to one person, and to nobody else, join them.
- **Check for mix-ups (1.2.7, PIX-24):** Photos → a sorted folder: groups inside a folder that are someone else, and people who look
  like another one. Nothing is ticked by itself; moves go through `mergePerson`; Undo puts the last move back
  (`.clearup/mixup-undo.json`); "Not a mix-up" is remembered (table `mix_ok`). `sorter/mixups.ts`.
- **The window always opens (1.2.6):** `window-guard.ts` shows the window when its page has loaded or painted. A window that
  does neither for 20 s is replaced (then after 40 s), and after three tries PixHaven starts itself again once. Opening
  PixHaven while it runs always brings its window up. Why a page process once never started is not known.
- **Whole and external drives (1.2.6):** a drive's own entry (X:\ is its own parent) counted as a subfolder that was gone, so a
  change at the top of a drive dropped the whole drive from `index.db`. Fixed. A drive that goes away during a pass is
  offline, not empty; folders that can't be read just now keep what is known of them.
- **Lighter folder checks (1.2.6):** `rootOf` no longer counts every file for each folder read, and a folder gone is looked up by
  index range instead of three table scans. Watching starts once the window is open (`watch.start`). "Many changes at
  once" makes one check for all of them, at most a tenth of the time, and none while a full pass is due.
- **People lists without freezes (1.2.5, PIX-14, PIX-15):** the Photos people list and "People in this video" read faces.db on
  the main thread. Counting now runs in `faces/known-worker.ts`; the last answer is kept in `facedata/known.json`, shown
  at once and followed by `photos:known` when the new count differs. Hidden folders are taken out of both.
- **Up next (1.2.5, PIX-16)** draws only the rows in view plus 6 on each side (`useRowsInView` in WatchPage), and asks for
  thumbnails of those only.
- **.ts videos (1.2.5, PIX-17):** their AAC sound carries ADTS headers, which MP4 can't hold: `streamArgs` adds
  `-bsf:a aac_adtstoasc`. Nothing is converted. Also fixed: a jump under way when switching videos was carried over to
  the next one (it stayed black), and quick jumps one after the other left a streamed video paused.
- **Image Generator removed (1.2.5, PIX-19)**, with Make similar and Describe a picture. `retired.ts` deletes only their
  models (`models/generator`, `models/describe`, about 3 GB) and `generator-history.json`; pictures made with it stay.
- **Learn from sorted folders (1.2.5, PIX-20):** Sort by person → "Already have a folder per person?": each subfolder is one
  person, named after it. The faces are read and the person known from then on; a photo with someone else who has a
  folder is linked to them too. No photo is moved or changed. `sorter/learn.ts`, `sort:learnPreview`, `sort:learn`.
- **Duplicate videos (1.2.5, PIX-21):** Stop no longer keeps half-read videos (and those kept before are read again, column
  `whole`); comparing runs in `dupes/match-worker.ts`; the time left is shown; Compare plays two copies side by side,
  lined up; "Not a duplicate" is remembered (table `not_dupes`, "Forget that" undoes it); best quality is suggested,
  then the starred copy; most space first; a list of every move is confirmed before anything happens. Reading only key
  pictures was tried and left out: half the time, but 17–19 of 24 test copies found instead of 24. Decoding on the
  graphics chip was slower.
- **Heat and battery (1.2.4, PIX-10):** since 1.2.2 the watch page loaded the labels of every video over and over (the
  tags store told everyone "changed" after each load, which rebuilt the list, which loaded again). `tags.ts` now only
  tells when something differs. 480p paused went from 124% of a core to about 0. `npm run e2e:124` fails if a paused
  video costs more than 10% of a core.
- **Saver mode (1.2.4, PIX-11)** also keeps the Home slideshow still (play and next still work) and Clear view off until its
  button or C is pressed.
- **Slideshow copies (1.2.4, PIX-12):** the slideshow shows copies of up to 1920 px (`ThumbCache.screen`, kept with the
  previews) instead of the originals: about 550 MB instead of 960 with 24-megapixel photos.
- **Damaged files (1.2.4, PIX-13):** when ExifTool says a file itself is damaged, its labels stay in PixHaven and it is not
  tried again until its size or date changes (table `unwritable` in library.db). Other failures are tried again as before.
- **Customise Home (1.2.4, PIX-18):** Home → Customise: drag a card to move it, its corner to resize it (or Tab, arrows,
  Shift + arrows). Reset layout goes back. Lumen (with the looks built on it), Darkroom and Studio each keep their own
  arrangement (settings `homeLayout`). `shared/dash-layout.ts` (12 columns, no overlaps), `components/DashGrid.tsx`.
- **Build fix (1.1.5):** the FFmpeg builds moved to FFmpeg-Builds/FFmpeg-Builds and went to 9.1 (the pinned 9.0 build
  and the "n9.0-latest" name were gone, so the first 1.1.4 did not build). Pinned to the 3 Dec 2026 9.1 build; if it goes, the
  newest release build is looked up. Their libkvazaar (HEVC) crashes in its AVX2 code, so it always runs with
  `cpuid=0` (`encoderFix`, `qualityArgs`); test media use the ultrafast preset and no fixed intra period.
- **Watched (1.1.4):** a video played to the end is watched (`playback.watched`); played again, it counts as not watched
  once a quarter of it has been seen, until it is finished again. Videos tab: Show All / Unwatched / Watched (with
  Where), "N watched" in the count, a Watched badge on tiles and in Up next; the details card can mark it by hand.
- **More like this: same labels (1.1.4):** the i panel lists videos sharing labels, most in common first.
- **UI polish (1.1.4):** widescreen tiles in Videos, labelled filter rows, one-line sidebar names ("Wallpapers"), Home
  browse card full width, wrapped descriptions in Sort by person and Tidy up, Upscale's subtitle, Light mode's
  choices in two columns. `npm run e2e:tour` takes a screenshot of every screen, dark and light.
- **Code projects left out (1.1.3):** folders with a .git folder (below a watched folder) are not indexed, so test videos
  of programming projects do not show in Videos or Duplicate videos (`inProject`, `purgeProjects` at start). The
  Library still shows them when browsed.
- **Lighter on the laptop (1.1.2):** with a whole drive watched, Windows' "too many changes" made PixHaven walk all of it
  again (up to 10 min of disk and CPU, every 15 min: the fans ran while it was open). Now only the folders holding
  photos or videos are read again (`mediaDirs`, at most every 2 min); a full walk waits for a daily pass, plugged in and
  idle 5 min. Background FFmpeg, ExifTool and face-search frames run below normal priority (`lowPriority`); on battery
  the face search does not start by itself. A sidebar note shows background checking, with Pause / Resume.
- **Light mode (1.1.2):** a switch on Home (and Settings): on, only browsing, playing and the features kept in
  Settings run (`settings.lite`, `liteOff`): tabs not kept are hidden, watching folders stops, Attic is not checked,
  writing into files waits, no update check, no hover preview or face search. `lite.ts`, `applyLite` in main.
- **Duplicate videos (Tidy up, 1.1.0; Attic and altered copies 1.1.1):** every video in the Videos tab gets a fingerprint (a 9×8 picture hash every
  second, read once with FFmpeg and kept until the file changes; ~0.7 s per minute of 480p video, two at a time).
  Each sample is hashed three ways (black bars left out; its middle 75 %, for cropped copies; mirrored), and videos
  are also lined up at 0.5–2× speed. Videos sharing hash bands are lined up in full to find: the same video (exact
  copies by SHA-1, renamed, another size or quality, mirrored, cropped, with bars, faster: the clearly better copy is
  kept; same quality or an altered copy = you choose, notes say how each differs), Attic videos too (read over the
  network; an Attic copy is moved into Removed duplicates on Attic), longer versions (one holds all of
  another), and two parts that overlap (put together as "<first> (combined).mp4", the join refined to ¼ s). Nothing
  happens until Apply: copies are moved to "Removed duplicates" at the top of their drive (folders kept; never
  indexed), stars, labels and the place left go to the copy kept. `dupes/video-match.ts`, `dupes/fingerprint.ts`,
  `video-dupes-service.ts`, `pages/VideoDupes.tsx`. Also: files still being written (".part.mp4") are not indexed,
  and the Video editor tells the index its finished file at once.
- **Code files are not videos (1.0.14):** ".ts" is both a video format (MPEG transport stream) and TypeScript code; with
  a whole drive watched, programs' code showed up in Videos as "No preview". A .ts file now counts as a video only when
  its first bytes are transport-stream packets (sync byte 0x47 every 188 bytes, or 192 for M2TS-style); code files
  already indexed are removed at start. `library/ts-video.ts`.
- **More like this (player, 1.0.13):** the i button beside × (full screen and the Library's player; key I) opens a
  see-through panel: videos of the list with the same people (from "People in this video" answers already worked out,
  and a person's name in the file name), then similar names (shared rare words count most, a shared pair of words
  more). Nothing new is searched, so it opens at once. `components/MoreLikeThis.tsx`, `videoFaces:related`.
- **Theatre keeps the video in view (1.0.13):** when the next video starts, the page goes back up to it (keeping the
  playing one in view in Up next used to scroll the whole page down to Up next).
- **One release per version (1.0.12):** 1.0.11 came out as two drafts (the Windows and Linux builds each made one).
  CI now makes the draft once before the builds and checks afterwards that it holds both systems' files. 1.0.12 is
  1.0.11 in one release.
- **Copies shown once (Videos tab, 1.0.11):** the same video kept in two places (same name and size) shows once, in the
  grid and in Up next, with a "2 copies" badge (hover: where each is); the details card lists the other places with
  Show in Explorer. The first copy in the sort order plays, one on this PC rather than Attic's. Counts and totals count
  it once. Also fixed: searching Attic's videos split the words at every "s" instead of at spaces.
- **Fixes (1.0.9, released as 1.0.10 — the v1.0.9 build failed on an FFmpeg download; FFmpeg is now pinned to a dated build):**
  - **"Not Responding" with a whole drive watched** (Videos tab → Add a drive): Windows reports every change on the
    drive, and AppData (a browser's cache, Temp, PixHaven's own thumbnails) changes all the time. Those changes were
    re-read, the unknown folders below them walked "all the way down", and Windows' "too many changes" made the whole
    drive be indexed again and again. Now changes inside parts the index leaves out (AppData, Program Files,
    `$Recycle.Bin`, dot-folders, node_modules…) are ignored, an unknown folder deep down is not walked, a full pass after
    "too many changes" happens at most every 15 minutes, and what earlier versions indexed from those parts is removed
    at start (`inSkipped`, `purgeSkipped`). Lists are built without `push(...)` (it overflowed the call stack).
  - **Photos tab and Home held for 1–2 s:** whether each sorted folder (and each recently played video) is still there
    was asked on the main thread; an external drive asleep or unplugged held the window. Now asked in the background,
    2 s at most, answers kept 20 s.
- **Recently played (Home, 1.0.9):** × on a video takes it off; "Clear all" empties the row. Where each was left is kept
  (they still carry on where you stopped), and playing one again puts it back (`playback.in_recent`).
- **People in this video (1.0.8):** in Theatre, under the video. FFmpeg hands over a frame every 2 s (wider apart on
  long videos, at most 600), the face engine finds faces and fingerprints them (in a worker), and each face is compared
  with the people of every sorted folder PixHaven knows (their best faces, as Combine does) a little more strictly than
  for photos (strictness + 0.06). A person counts when matched in two frames, or once very clearly. Shown: their face,
  how sure, when they appear, a few of their photos and the folder those come from (click: opens in the Library). Kept
  per video in `video-faces/` and worked out again when the sorted folders change; works for Attic videos too.
  `faces/video-faces.ts`, `faces/video-worker.ts`, `video-faces-service.ts`, `components/VideoPeople.tsx`. Tested with
  real faces: `npm run e2e:facevideo` (public test photos from `phase0/fetch-test-photos.mjs`).
- **Watching (1.0.8):** a video carries on where it was left without asking ("Resumed at 3:12 · Start over" for a few
  seconds); thumbnails show a red line for how much was watched (full when finished — finished videos are now saved as
  watched to the end); resting the mouse on a video thumbnail for about a second plays it there, muted, through the
  player's own pipeline (any format; Attic too). Fix: closing the player lost the last few seconds of the place.
- **Attic tab (1.0.7):** Attic, the home file server (Attic Hub on the HP), inside PixHaven. Set up once: find it on the
  Wi-Fi (Attic's UDP discovery) or type its address → pair with a 6-digit code from Attic Hub (Devices → Pair a device)
  → sign in with an Attic account. The password goes to Attic only; PixHaven keeps the pairing and the 30-day session,
  encrypted with Windows' own protection (`safeStorage`) in `attic.json`. A device account sees only its own and
  shared files (Attic's rule); the master sees everything. Then it works like the Library: folders, thumbnails (FFmpeg
  reads Attic videos over the network with the session cookie; photos are fetched), the details card (EXIF from the
  first 1 MB), the watch page (direct play proxied with byte ranges through `clearup://media/attic…`; remux/convert
  read the URL), the viewer, stars and labels (kept in PixHaven — never written into the files on the HP; an Attic
  file's labels never move to a local copy), rename (F2), Move to another Attic folder, Delete (Attic's 30-day trash),
  New folder, "Send files here", and Copy / Move to this PC. Attic files are `attic://<share>/<path>` everywhere
  inside PixHaven. `attic/client.ts`, `attic-service.ts`, `pages/Attic.tsx`, `components/attic.tsx`.
- **Move to Attic (1.0.7):** in the Library and the Videos tab, for one file or a selection (folders too). Blue when
  Attic is connected, grey with the reason otherwise. Pick an Attic folder (or make one); "Remove from this PC after"
  moves: each original goes to the Recycle Bin only once its copy on Attic is complete and the same size (a folder only
  when everything in it arrived); labels and stars follow. "Move to this PC" in the Attic tab is the reverse (Attic's
  trash). A strip at the top of the window shows progress and the result. Needs Attic Hub 0.14 on the HP (its new move
  and delete routes). The Videos tab lists Attic's videos too ("Where: Attic").
- **Videos tab (1.0.6):** every video of the watched folders and drives in one grid (This PC / external drives /
  network, search, labels and stars filter, sort), with the watch page and the details card. It reads the watched-folder
  index, so it opens instantly; "Add a drive or folder" adds a whole drive (C:, E:…) or a folder to it. `pages/Videos.tsx`.
- **Player (1.0.6):** paused, big previous / −10 / play / +10 / next buttons sit in the middle of the picture (gone while
  playing). The Labels & stars panel is back in full screen (S or ★ Labels), fading with the controls while playing.
  Fix: the controls never faded while playing — the fade timer restarted on every playing-time update.
- **Who made each label (1.0.6):** labels record whether you made them, they were found inside files (keywords put there
  by a phone gallery, Windows Photos, Lightroom… — "first in <file>"), or came from a backup; Labels → Manage shows it,
  with a "Made by" filter, and the sidebar tooltip too. Labels from before 1.0.6 are worked out once in the background
  (`library/label-origin.ts`): in a file's IPTC keywords (PixHaven never adds those) or inside a file older than the
  label → from files; else a guess marked "(probably)": made within seconds of other labels = a folder read, alone = you.
  Labels whose drive isn't connected are checked again later.
- **Fixes (1.0.5):** stars and a label set in quick succession could lose the stars (two changes making the same
  file's row at once, or a background read of the folder pruning a row just made): tag changes now run in order and
  rows being changed are not pruned. A slow folder listing that answered after a newer one replaced it.
- **Big folders (1.0):** opening a 70,000-photo folder with 2,500 people and 6,000 group photo shortcuts held the app
  for 52–134 s ("Not Responding"). Now: folders are listed without blocking and file sizes read only for photos that
  moved; what each shortcut points at is remembered in `.clearup/shortcuts.json` (unchanged ones are not read through
  Windows again), shortcuts are matched through a lookup table and made in the background in 40 ms slices; covering
  indexes on `faces` keep the people list from reading every 2 KB fingerprint; a renamed person folder renames the name
  inside that person's photos only (it read every photo of the folder before); person cards load their thumbnails
  lazily. People show in ~1.5 s and the app is never held for more than ~0.4 s (`npm run e2e:scale`). IPC handlers
  that hold the app over 300 ms are noted in the log.
- **Move to / Rename (0.9.3):** "Move to…" and "Copy to…" (Photos and Library) open PixHaven's own folder chooser:
  browse folders (the one the items are in is marked "(here)" and not offered), "New folder and move" in one step, or
  "Other folder…" for the Windows picker. Windows' picker returned the folder it showed when a new folder was not
  selected, so the move silently did nothing; moving into the same folder now says "It is already in that folder".
  Folders can be renamed and moved in the Library too, and a person's folder renamed from the People view ("Rename
  person"; the name inside their photos follows).
- **Scan time estimate (Sort, 0.9.2):** "Estimate time" counts the photos (only new or changed ones are
  scanned), times face finding on up to 9 of them on this computer (engine load counted, first photo as warm-up), and
  estimates grouping from how fast this computer compares fingerprints. Nothing is saved. Grouping got ~25% faster
  (unrolled dot product, no sorting in the nearest-face checks) with the same results; the OneDrive online-only check
  allows 5 minutes for very large folders.
- **Batch upscale recommendation (0.7.6):** the batch list has a checkbox per image. Images already HD (shorter side
  720 px or more, i.e. 720p) start unticked with "Already HD · skip recommended" and a note saying why; "Include them
  anyway" / "Leave them out", Select all / none — the user decides.
- **Batch upscale replaces the originals (0.7.7):** on by default ("Replace the originals" in the batch options, saved in
  settings as `replaceInBatch`). Each image is upscaled to a hidden temp file beside it, the original goes to the Recycle
  Bin, and the result takes its name and date (EXIF, colour profile, people and labels kept). Each keeps its own format;
  BMP and TIFF become PNG with the same name. Confirmed before starting. Off: "_upscaled" copies as before. Originals are
  read into memory, never opened by path (libvips keeps a JPEG open until GC, and Windows won't recycle an open file).
- **Face detection details (0.7.1–0.7.4):** a photo with no face at 0.85 confidence is read again at 0.72; detections with a
  weak fingerprint (tattoos, jewellery) and small detections inside a bigger face (close-ups seen through a tile) are dropped.
- **Tidy up:** duplicates = same SHA-1, or dHash within 6 bits ("same picture", catches resized/re-saved copies;
  different photos measured 15+ bits apart) or 10 bits ("near-identical"). The suggested keeper has the most pixels, then
  is sharpest. Blurry = sharpest 4×4 tile's Laplacian variance below 150 (sharp photos measured 580+). Dates come from
  EXIF (or the file date, optional); places from EXIF GPS → nearest town of 15,000+ people, preferring the biggest
  within 15 km (Eiffel Tower → Paris). Set-aside photos move into "PixHaven - Duplicates" / "PixHaven - Blurry".
- **Media library:** shows every drive (USB and network drives appear within 3 s) plus Pictures, Videos, Desktop,
  Downloads and Home. Only photos and videos are listed; folders found to hold none are hidden (checked a few levels
  down), as are system folders (Windows, Program Files, AppData, `$…`, `.…`; Settings can show them). Folders you may not
  open show a message. Thumbnails: sharp for JPG/PNG/WEBP/GIF/TIFF/AVIF, our BMP reader, FFmpeg for HEIC (phone tile
  grids and rotation) and videos (frame at 10 %, at most 30 s in), and the camera's own JPEG preview for RAW. On-screen
  files go first, then the rest of the folder, 2 at a time in low-spec mode (3 otherwise). The viewer shows JPG/PNG/WEBP/
  GIF/BMP/AVIF directly and a converted preview (max 4096 px) for HEIC, TIFF and RAW. Search by name filters the folder instantly; Enter searches all subfolders
  (5,000 results max).
- **Video player:** Chromium's player decodes H.264, HEVC, VP9 and AV1 on the GPU (D3D11; measured 0 dropped frames
  on 4K HEVC and AV1 with Intel Arc). MP4/MOV/M4V/3GP, WEBM and MKV with those codecs and AAC/MP3/Opus/Vorbis/FLAC sound
  play directly. The same video in another container (TS/MTS/M2TS, AVI…) or with other sound (AC-3, DTS, WMA) is
  *repackaged* by FFmpeg on the fly (video copied, sound to AAC). Other video (MPEG-2, MPEG-4 Part 2, WMV, FLV, Theora,
  10-bit H.264) is *converted* to H.264, at most 1080p, with Intel Quick Sync (else NVENC, AMF, Media Foundation,
  OpenH264). A direct file that fails steps down automatically. Streams restart on seek (copied streams on the keyframe
  before, then skip to the exact time). Other sound tracks play by repackaging. Subtitles: embedded text tracks, files
  next to the video ("Film.srt", "Film.en.srt", .ass, .vtt) or "Load subtitle file…"; old non-UTF-8 files are read as
  Windows-1252. Picture subtitles (DVD/Blu-ray) are not supported yet. Positions are saved every 5 s and offered on
  reopening; Home shows recently played videos. Keys: Space/K play, ←/→ 5 s (Shift 30 s), J/L 10 s, ↑/↓ volume, M, F,
  N/P next/previous, < > speed, Esc. Thumbnail work pauses while a video plays.
- **Labels and stars (photos and videos):** any number of labels per file (type to create, auto-complete), 0–5 stars; set from
  the grid or list, a selection (Ctrl+A, Ctrl/Shift-click → "Labels & stars", or L), the photo viewer or the player
  (side panel, keys 1–5, 0 clears, S opens the panel). Filters: labels all of / any of, minimum stars, in a folder or across everything ("Labels"
  at the top left lists everything labelled, wherever it is; files on unplugged drives show as offline). Manage labels:
  rename (onto an existing name merges), colour, delete everywhere. Saved instantly in `library.db` (inside the files
  only if TAG-08 is switched on, below), with a fingerprint per file (size + SHA-1 of the first and last MB): rename (F2) or move inside the app keeps
  them; renamed or moved outside the app, the file is found again when its folder is opened (or straight away inside a watched folder,
  or with Settings → "Find moved files"). Daily backup (last 7) in `%APPDATA%\PixHaven\backups`; Settings → Restore, Export (JSON with colours, or
  CSV for Excel), Import (also on another computer: files are matched by content, not by path — in watched folders without
  opening them), and "Change location" for library.db.
- **Playlists:** a filter (labels all of / any of, minimum stars) saved under a name, listed at the left; it stays up to
  date as you label and rate. "Play all" (P) / "Shuffle" play its videos one after another. Exported and imported with
  the labels.
- **Watched folders (Settings, or "Watch this folder" in the Library):** indexed into `library/index.db` (a rebuildable
  cache, ~65 MB per 100,000 files) one folder at a time, paused while a video plays, resumed where it stopped. Every start
  re-checks them in the background (≈ 4 s per 100,000 unchanged files) to catch changes made while PixHaven was closed;
  while it runs, Windows' change notifications (one recursive watch per folder) re-read just the folder that changed. Search
  inside a watched folder answers from the index at once; "All watched folders" filters by name, type, labels and stars
  without browsing; the open folder updates by itself. New files that are a labelled file moved or renamed (also between
  watched folders, or a renamed subfolder) keep their labels. A watched folder on an unplugged drive shows as offline,
  keeps its index and comes back when the drive does (checked every 30 s). Network drives that can't be watched are
  re-checked every 15 minutes.
- **Write into files (TAG-08, Settings, on by default since 0.7):** ExifTool writes stars (XMP Rating) and labels (XMP
  Subject) into JPG/PNG/WEBP/TIFF/HEIC/AVIF/GIF and MP4/MOV (plus Microsoft's rating and category, which Explorer shows as
  Rating and Tags; for JPG/TIFF also Explorer's EXIF Rating and XPKeywords); RAW files and other videos (MKV, AVI, WMV…)
  get `name.xmp` next to them, moved along when the file is renamed or moved in the app. File dates are kept. Changes are
  written 1.5 s after the last edit, in batches; a file open in the player waits; anything still waiting is written
  before PixHaven closes, and anything missed is written at the next start. Turning it off leaves files as they are.
- **Read from files (0.7):** stars, labels and people inside files (and `.xmp` sidecars) — from PixHaven on another
  computer, Explorer, Lightroom, a phone — are read when a folder is opened (in the background; only folders whose files
  changed) and for watched folders after indexing. They are merged into library.db so each label shows once, whichever
  fields or apps hold it: the first read adds them up, later reads apply only what changed in the file since. Storage:
  one line per folder read, no copy of the files' tags. The viewer shows the people in a photo.
- **Keyboard (Library):** arrows move (Shift selects), Enter opens, Space selects, 1–5/0 stars, L labels, F2 rename,
  Ctrl+F or / search, Backspace / Alt+← back, Alt+→, Alt+↑ up, F5 refresh, P play all, ? shows every shortcut (also in
  Settings).
- **Data:** `%APPDATA%\PixHaven` — settings.json, logs/, models/ (downloaded), facedata/ (face DB + thumbnails;
  Settings → Delete face data), library.db (labels, stars, playlists, playback positions), backups/, library/ (index.db for watched folders, thumbs.db and the thumbnail cache, trimmed to ~2 GB, oldest first; Settings → Clear).

## Renamed from ClearUp (0.6.0)

The 0.6.0 installer upgrades an installed ClearUp in place (same app id): the old version is removed, shortcuts and the
Explorer menu become PixHaven, and on first start `%APPDATA%ClearUp` (settings, labels, backups, face data, thumbnails,
watched-folder index) moves to `%APPDATA%PixHaven`. Label exports made by ClearUp still import. Internal names stay
as they were: the `clearup://` scheme, `.clearup` undo logs in sorted folders (so earlier sorts can still be undone).

## Releases and auto-update

Auto-update is on: installed copies (0.6.0 and later) check the GitHub Releases of
[sankethhegde/pixhaven](https://github.com/sankethhegde/pixhaven) 15 s after start, download a newer version in the
background and install it when PixHaven closes (Settings → Updates shows the state; "Restart and update" installs at once).

To release a new version:

1. Raise `"version"` in `package.json` (e.g. 0.6.1), commit and push.
2. Tag it and push the tag: `git tag v0.6.1` then `git push origin v0.6.1`.
3. GitHub Actions builds and tests Windows and Linux and uploads the installers to a **draft** release.
4. On GitHub → Releases, check the draft, write what changed, and press **Publish release**. Installed copies pick it
   up from then on. (Drafts are never offered as updates.)

From this laptop instead of GitHub Actions: `set GH_TOKEN=<a token with "repo" access>` then `npm run release`
(Windows installer only, also as a draft).

The repository is public: update checks need no token. Making it private would stop updates from reaching installed copies.

## Known limits

- Unsigned installer: SmartScreen shows "Unknown publisher" (More info → Run anyway). A certificate fixes it.
- Installer is ~250 MB: Electron (~100 MB), ONNX Runtime + DirectML (~65 MB), FFmpeg (~150 MB unpacked), ExifTool (~35 MB unpacked), face models (~65 MB), image library.
- A group photo moved or renamed outside PixHaven drops out of the other people's folders (its people stay inside the file).
- DNG files from phones often carry only a small preview (e.g. 672×504); RAW files are never developed from sensor data.
- Sort by person: "minimum photos per person" defaults to 2 (changed from the doc's 1 so one-off faces go to "Unsorted").
- "Send to Recycle Bin" can't be undone by PixHaven (restore from the bin); all moves can.
- The Explorer right-click entry appears only after installing with the setup program.
