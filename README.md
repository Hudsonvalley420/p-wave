# P-Wave

Sends files and notes from one screen to another device's camera as a moving, encrypted code.
Named after the first wave to arrive in an earthquake, which is a compression wave.

- **No internet permission.** Android itself stops the app from sending anything over a network. The build fails if that permission ever appears.
- **Encryption:** AES-256-GCM. The key comes from a dialectic (a random 256-bit secret a group shares) or a passphrase (PBKDF2, 600,000 rounds).
- **Dialectics** are stored encrypted with a key held in the phone's keystore, and are left out of backups.
- **Works with the web page.** Same code, same dialectics.
- **Languages:** the same code drawn as Squares, Dots, Diamonds or Blobs, or as one of the Abstracts: 1 is a drifting wave of swelling dots, 2 a weave of strokes, 3 a whorl of leaves, and 4 paints the code with a picture, a dusk sky that is built in or one of your own (it stays on your device).

**Fractal** is a tab of its own, with its own writer and reader. Its first language is the Carpet: a Sierpinski carpet whose solid parts carry the message and whose holes carry the marks a reader steers by, with a small QR code at the heart of each block for the first fix. Dialectics lock it the same way. Only the Fractal tab reads a carpet, from version 1.6 on. Abstract is the home for any design that isn't a plain shape; new ones get the next number. A language changes the look, never who can open it, and one reader understands them all. Each puts its ink on the middle of every dark cell, which is the only place a reader looks.
- **Saves codes as GIF, MP4 or WebM** to post or use in art. Two-color ones survive sites that shrink and compress; full-color ones need the original file.

## Flashing

Fast codes flash many times a second with strong contrast, which can trigger seizures in people with photosensitive epilepsy.
The app warns before showing one, and offers **Calm**: 5 changes a second, so no square can flash more than three times in a second, the limit in WCAG 2.3.1.
Previews stay still, and exports are slowed to 5 changes a second unless you turn that off. This lowers the risk. It does not make a code safe for everyone.

## Get the app

Every push builds it: **Actions**, newest run, **Artifacts**, `P-Wave-apk`. Unzip it on the phone and open `P-Wave.apk`. Needs Android 12 or newer.

### Signing key (do this before relying on the app)

Add a repository secret named `PWAVE_SIGNING` under **Settings, Secrets and variables, Actions**. The value has the form `password:base64-of-the-keystore`, with the key alias `pwave`.
Without it each build gets a throwaway key, so updating means uninstalling first, and uninstalling deletes your dialectics. Keep a private copy of the secret: if it's lost, updates can't be signed the same way again.

## Where things are

| Path | What it is |
|---|---|
| `app/src/main/assets/web/` | The app's screens and all the real work: codes, recovery, encryption. Also what the web page runs. |
| `app/src/main/java/io/github/pwave/` | The Android shell: camera, key storage, Downloads, Share. |
| `app/src/main/assets/web/draw.js` | The languages. A new one that keeps to the grid needs only a new shape here. |
| `tools/test.mjs` | Checks run before every build: `node tools/test.mjs` |

## Borrowed parts

- zxing-wasm 3.1.8 (MIT), which contains ZXing-C++ (Apache-2.0): finds codes in camera pictures
- Barlow and Barlow Condensed (SIL Open Font License 1.1)
