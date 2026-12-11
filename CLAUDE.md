# Flashcards app — instructions for Claude Code

This folder is a small **offline flashcard web app** (a PWA). It has no build step and no dependencies:
plain HTML/CSS/JS, hosted for free on **GitHub Pages**. Once opened once, it works with no internet
and can be installed on a phone or computer like an app.

The owner is a medical student, not a developer. Explain steps in plain language, do the
technical work yourself, and ask before anything that changes their GitHub account in a way
they might not expect (making a repo public, deleting anything).

## File map

| File | What it does |
|---|---|
| `index.html`, `style.css`, `app.js` | The app (deck list, study screen, add-card form) |
| `sw.js` | Service worker → offline support. **Bump `VERSION` whenever `index.html`, `app.js` or `style.css` change**, or installed copies keep the old version |
| `manifest.webmanifest`, `icon*.png`, `icon.svg` | Makes it installable ("Add to Home Screen") |
| `decks/*.txt` | The flashcards, one file per deck, in Anki's plain-text format (see below) |
| `decks/manifest.json` | List of deck files the app loads. **Every deck file must be listed here** |

## Task 1 — first-time setup on GitHub

1. Check `git` and `gh` are installed (`git --version`, `gh --version`). If `gh` is missing, help
   install it (macOS: `brew install gh`; Windows: `winget install GitHub.cli`).
2. Check login with `gh auth status`; if not logged in, run `gh auth login` and let the user
   finish it in the browser (choose GitHub.com → HTTPS → login with browser).
3. From this folder:
   ```
   git init -b main
   git add .
   git commit -m "Flashcards app"
   gh repo create flashcards --public --source=. --push
   ```
   GitHub Pages on a **free** account only works for **public** repos. Tell the user this before
   creating it (the cards become publicly viewable at the URL). If they have GitHub Pro / Student
   Developer Pack, a private repo works too: use `--private`.
4. Turn on GitHub Pages (serve from the `main` branch root):
   ```
   gh api -X POST repos/{owner}/flashcards/pages -f "source[branch]=main" -f "source[path]=/"
   ```
   (`{owner}` = output of `gh api user -q .login`.) If it says Pages already exists, that's fine.
5. The site will be at `https://<owner>.github.io/flashcards/` after ~1 minute. Check with
   `gh api repos/{owner}/flashcards/pages -q .status` until it says `built`.
6. Tell the user how to install it:
   - **iPhone/iPad:** open the link in Safari → Share → *Add to Home Screen*.
   - **Android:** open in Chrome → ⋮ menu → *Install app* / *Add to Home screen*.
   - **Computer:** open in Chrome/Edge → install icon in the address bar.
   Open it once while online; after that it works offline.

## Task 2 — adding more flashcards (the normal ongoing job)

The user will usually give you new cards in one of these ways: a new Anki `.txt` export file,
lecture PDFs to turn into cards, or cards typed in chat.

Deck file format (`decks/<Name>.txt`) — **fields are separated by a TAB character**, one card per line:
```
#separator:tab
#html:true
#columns:Front	Back	Source	Tags
#tags column:4
#deck:Pharmacology <Deck name>
<question>	<answer>	<Lecture — slide N>	<tags separated by spaces>
```
Rules:
- Use a real tab between fields, never commas/semicolons (the card text contains those).
- No line breaks inside a card: use `<br>` instead. Basic HTML (`<b>`, `<i>`, `<br>`) is fine.
- Write `&lt;` for a "less than" sign followed by a number/space (e.g. `&lt;5 mg`).
- The `#deck:` line sets the deck name shown in the app. Two files with the same `#deck:` name
  are merged into one deck.

To add cards:
1. **New deck** → create `decks/<Name>.txt` with the header above, then add the filename to
   `decks/manifest.json`. **Existing deck** → append lines to its `.txt` file.
2. Validate before committing: every non-`#` line has exactly 4 tab-separated fields, and every
   file in `decks/` is listed in `decks/manifest.json` (and vice versa). E.g.
   `awk -F'\t' '!/^#/ && NF && NF!=4 {print FILENAME": line "FNR" has "NF" fields"}' decks/*.txt`
3. `git add decks && git commit -m "Add <deck> cards" && git push`
4. The site updates in ~1 minute. On each device, open the app once while online to pull the
   new cards (deck files are fetched fresh whenever online).

Notes:
- A card's review progress is keyed by deck name + front text. Editing a card's **front** or
  renaming a deck resets that card's progress; editing the back does not.
- When making cards from lecture PDFs: base every card only on the slides, put the slide number
  in the Source field, and flag (don't silently fix) anything on the slides that looks wrong.

### Cards added inside the app
The app has a "+ Add card" form. Those cards are saved **only on that device**. The user can tap
"Export my added cards" to download `.txt` files. If they give you those files, put them in
`decks/`, add them to `decks/manifest.json`, commit and push (Task 2), then remind them to accept
the "remove the local copies" prompt so cards aren't duplicated.

## Testing locally
`python3 -m http.server 8000` in this folder → open http://localhost:8000. (Opening `index.html`
directly as a file will not work: the browser blocks loading the deck files that way.)

## Limits to be honest about
- Review progress is stored in each browser's local storage: it does **not** sync between
  phone and laptop, and clearing browser data erases it (the cards themselves are safe on GitHub).
- iPhone may clear storage of home-screen apps that go unused for several weeks.
