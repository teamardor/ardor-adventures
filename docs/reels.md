# Reel maker: how to use it

Drop phone or GoPro clips in a Google Drive folder. A few minutes later a finished vertical reel, a cover image and a caption draft are waiting in **Reels › Ready**. Nothing is ever posted for you.

## Start it

It **starts by itself** when you sign in to Windows on the office computer, as a minimised "Reel maker" window in the taskbar (set up Dec 11, 2026). Close that window to stop it. If it's not running, double-click **`docs/marketing/Start reel maker.cmd`**. It runs at low priority, so the computer stays usable.

To stop it starting with Windows: in PowerShell in the site folder, run `& ".\docs\marketing\Reel maker - start with Windows.ps1" -Remove` (running the script without `-Remove` turns it back on).

## Make a reel

1. In Google Drive, open **Reels** and pick the kind of reel:
   - **Ardor Events**: a race promo in that race's colours, with its date, price and the finisher award.
   - **Team Ardor**: a group run, navy and gold, with the run's day, time and meeting spot.
   - **Rogue Seals**: the Sunday plunge, with the water temperature and tide when you filmed.
   - **Personal**: just your clips and words, no logo.
2. Make a **new folder** inside it for this reel and put the clips in. One folder = one reel.
3. **Name the folder with what you want on screen** (easy from the phone): `Saturday long run, 12 people, pouring`. The first part becomes the opening words, the rest follows a line or two at a time. For **Ardor Events**, put the race name in the folder name (`Super El Niño rain at Wilder`). The words come from the race, and "rain", "pouring" or "storm" picks the rainy set.
4. Wait. When the folder has stopped changing for 3 minutes it starts, and a reel takes about 2 to 4 minutes.

Best results: **5 to 8 clips of 5 to 15 seconds each**, held steady, filmed upright. It takes 1 to 20 clips of 3 seconds to 10 minutes (GoPro). Reels come out 8 to 60 seconds, usually 15 to 30.

## What you get in Ready

A folder named like yours, with:
- the **reel** (`.mp4`, 1080x1920, 30 fps, the clips' own sound, location and phone details removed);
- a **cover** image;
- **caption.txt**: a draft to paste, with true facts from the website's own data;
- **check before posting.txt**: the words on screen, the clips used and skipped, and what to check (anyone under 18, people's OK, price deadlines).

Add music in Instagram. To redo a reel, change the folder (add or swap clips, rename it) and a new version appears as `name (2)`.

## When something's wrong

A note called **`PROBLEM - <folder>.txt`** appears in Ready and says why in plain words. Examples: a clip too short or dark, no race name, kids mentioned. Fix the folder and it tries again; the note goes away when it works. Clips that are blurry, dark, too short or too shaky are skipped, and the check file says which. **Reels › Reel maker log.txt** shows what it did lately.

## Rules it follows

- It only **reads** your clips. It never moves, renames or deletes them.
- If the folder name or note mentions **kids**, it stops: those reels are made by hand.
- Words on screen are only yours, or facts from `data/events/` and `data/community.json`. It never promises weather.
- No AI and no cost: shots are chosen by measuring sharpness, light, shake and sound.

## Optional: a note file

Instead of (or as well as) the folder name, add a `.txt` file. Free text works like the folder name. Lines like these fine-tune it:

```
Words: SATURDAY LONG RUN / 12 PEOPLE | *POURING.     (| = next block, / = new line, * = highlight colour)
Event: Super El Niño
Place: Wilder trails
Open with: GX010042        (the clip to start on)
Turn: IMG_1234 left        (a clip filmed sideways)
Landscape: fit             (show wide clips whole over a soft background instead of filling the screen)
Caption: First look at the loop in the rain.
```

## Moving it to the reel box (the OptiPlex 5060)

The OptiPlex (i7-8700, SSD) makes reels about twice as fast and frees the office computer. It can run with no screen. **Only one computer may run the reel maker**, or every reel gets made twice. Once the OptiPlex works, the office computer's start-with-Windows gets turned off.

On the OptiPlex:
1. Windows 11, up to date, on the network.
2. **Google Drive for desktop**: install, sign in with the Ardor account, and wait until `G:\My Drive\Reels` shows up (with `Setup` inside it).
3. Install **Node.js** (LTS, from nodejs.org) and **Git** (from git-scm.com).
4. Open PowerShell with **Run as administrator** and run:
   ```
   git clone https://github.com/teamardor/ardor-adventures.git C:\ardor
   cd C:\ardor
   powershell -ExecutionPolicy Bypass -File .\build\reels\setup-reel-box.ps1
   ```
   It checks everything, copies ffmpeg and the font from `Reels\Setup`, installs the image library, runs a self-test, turns off sleep, and makes it start with Windows. Re-running it is safe; it stops with a plain message if something is missing.
5. **Automatic sign-in**, so it comes back after a restart. Run `netplwiz` and untick "Users must enter a user name and password" (if the box isn't there: Settings > Accounts > Sign-in options, turn off "only allow Windows Hello"). You type the password yourself.
6. **RustDesk**, to reach it without a screen. In the BIOS, set "AC Recovery" to **Power On**, so it starts again after a power cut.
7. Tell Claude it's running, to turn off the office computer's copy.

To update it later: in `C:\ardor`, run `git pull`, then close and reopen the Reel maker window (or restart).

## For Claude (technical)

Code in `build/reels/` (`reel-maker.js`, `lib/`), settings in `build/reels/settings.json`, on-screen wording per event in `build/reels/words.json`. Work files, state and the full log are in `E:\Reel Maker` (not in git). It uses the ffmpeg inside Soundplant 50 (`FFMPEG_DIR` overrides it), and libx264 on the CPU. One reel: `node build/reels/reel-maker.js --folder "<folder>" [--out <dir>]`. Each reel's `plan.json` in its work folder lists the chosen shots.

**Not on yet: Claude choosing shots and words.** The design: for each clip the measurements above pick the 3 best moments. Claude would then see one small still from each (about 30 stills), with the note and the true facts, and return a plan: the order, the words, and a caption. That plan replaces `plan.json`'s choices and is checked before use. Numbers and dates must match the event file, or the template is used instead. It would run only for folders whose name ends in **(AI)**, which also means "no kids in these clips", because stills go to Anthropic. Cost: about $0.10 to $0.40 a reel with Claude Opus 5.5, so under $5 a month at a reel a day. To turn it on, the owner signs in with `ant auth login` or saves an API key in `.secrets/`, and approves installing `@anthropic-ai/sdk`.
