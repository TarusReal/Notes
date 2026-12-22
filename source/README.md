# Notes

A PDF reader you can also write on. Opens PDFs, and lets you add **text**, **equations**, **pasted images**, and
**shapes / x-y axes** that you can move, resize, rotate and recolour. Everything is saved back **into
the PDF**, so any PDF reader shows your additions. Reopen the saved file in Notes and it is all
still editable.

## Run it (Windows)

Unzip `Notes-win32-x64.zip` anywhere and run **Notes.exe**. No installer, nothing written to the
registry. To open PDFs with it from Explorer: right-click a PDF → *Open with* → *Choose another app* →
browse to `Notes.exe`.

Windows SmartScreen will warn about an unknown publisher (the app is not code-signed). Choose
*More info → Run anyway*.

## Using it

| Do this | How |
|---|---|
| Open / Save / Save As | `Ctrl+O` / `Ctrl+S` / `Ctrl+Shift+S` (or the toolbar) |
| Recent files | The *Recent* button next to *Open* lists the last 10 PDFs you opened or saved. A file that has been moved or deleted shows an error and is removed from the list. |
| Add text | `T` and click on the page (or double-click an empty spot), then type. Enter = new line, `Esc` or click away = done. Double-click text to edit again. |
| Paste an image | `Ctrl+V` (screenshots, copied images, image files). Lands under the mouse pointer. Or use the picture button. |
| Shapes | `R` rectangle, `O` ellipse, `L` line, `A` arrow, `X` axes; triangle, right triangle, diamond, pentagon, hexagon from the toolbar. Drag to draw, or just click for a default size. Hold `Shift` for a square / circle / 15° angles. Arrows can have a filled or an *open tip*. |
| Move / resize / rotate | Select an object, drag it, drag a handle, or drag the round handle above it to rotate (`Shift` = 15° steps). Corner handles on text change the font size. |
| Colours, width, dashes, opacity, font, bold/italic | The bar that appears under the toolbar when something is selected. |
| Axes | *Centred* or *From corner*, tick distance (0 = none), and axis labels. |
| Arrange | `Ctrl+]` to front, `Ctrl+[` to back, `Ctrl+D` duplicate, `Del` delete, arrow keys nudge (`Shift` = 10 pt), `V` or `Esc` back to selecting. |
| Equations | While writing in a text box press **Alt and +**: an equation appears at the caret. Type it, then **→** at its end to carry on writing text. Outside a text box, Alt and + (or `E`, then a click) starts a new one with an equation. |
| Updates | Notes looks for them at every start; the button at the right end of the toolbar does it at once. See *Updates* below. |
| Undo / redo | `Ctrl+Z` / `Ctrl+Y` |
| Copy / paste objects | `Ctrl+C` / `Ctrl+V` (pasting plain text from another app makes a text box) |
| Zoom | `Ctrl`+wheel, `Ctrl+=`, `Ctrl+-`, `Ctrl+0` = fit width |

**Saving never silently overwrites your original.** The first time you save a PDF that was not made by
Notes you are asked where to save it. The file's own name is suggested; keeping it replaces the file, and
Windows asks before it does. After that `Ctrl+S` saves into that file.

## Equations

Equations live inside your text, as in OneNote. While writing in a text box press **Alt and +**
(the + key, or + on the number pad): an equation zone appears at the caret. Type the equation,
then press **→** at its end (or **←** at its start) to leave it and keep writing in the same box.
Text and equations can go over as many lines as you like: **Enter** in the text starts a new text
line, **Enter** inside an equation starts a new line of the equation. Click into an equation, or
step into it with the arrow keys, to change it; Backspace in an empty equation removes it.

Inside an equation you type in a line, and pressing **Space** (or an operator such as + or =)
turns what you typed into proper maths. When there is nothing to turn into maths, Space is an
ordinary space. Everything you can type in normal text can be typed in an equation too, any number
of spaces, quotes, brackets, %, $, #, umlauts and so on; only the rules below change what you typed.
(A plain backslash is `\` then Space.)

| Type | You get |
|---|---|
| `x/y` Space | fraction; `(a+b)/(c+d)` drops the brackets |
| `x^2` Space, `x^(n+1)`, `e^-x^2` | superscripts (a second `^` goes inside the first) |
| `x_ij` Space, `x_i^2` | subscripts, or both on one letter |
| `\alpha` Space, `\int`, `\sum`, `\infty`, `\partial`, `\pm`, `\to` … | symbols by name (LaTeX and Office names, e.g. `\doubleR` → ℝ) |
| `\sqrt(x+1)`, `\cbrt 8`, `\qdrt x` | roots (the root takes what comes after it) |
| `\matrix`, `\pmatrix`, `\cases`, `\abs`, `\norm`, `\eqarray` | structures to fill in |
| `<=` `>=` `/=` `+-` `->` `/\in` | ≤ ≥ ≠ ± → ∉ (a slash in front negates) |
| `a*b` Space | a ∗ b |
| `sin`, `cos`, `log`, `lim` … Space | the function with a box for what it applies to; → steps out of it |
| the **Text** button, or `\text` Space | optional: letters that are not slanted |
| Tab, arrow keys | move between the boxes of a fraction, root, matrix …; → goes one step out at a time: out of the exponent, fraction, function (sin, log ...), sum, limit or integral (its content is highlighted while you are in it), and only when nothing is open any more back to the text |

While the caret is in an equation, the bar under the toolbar holds a palette: symbols (everything from
OneNote's list and much more), Greek letters, fractions, scripts, roots, integrals (single to
triple, contour, surface, volume), sums and products, brackets, functions, accents, limits,
stacked operators and matrices (with buttons to add/remove rows and columns). Hover any symbol to
see its `\name`. The **?** button shows the typing rules.

Equations are saved into the PDF as vector outlines, so they look sharp at any zoom in any reader,
and stay editable when the file is opened in Notes again. Equations made with the previous
version (separate equation objects) open as text boxes holding that equation.

## How saving works

* Your additions are drawn onto the PDF pages with real PDF vector graphics, text (embedded DejaVu
  fonts, trimmed to the characters you used, so Greek letters and maths symbols like Σ √ ≤ ² work)
  and images.
* Saving is a PDF *incremental update*: the original file is left byte-for-byte untouched and only
  your additions are appended after it. A saved file is the original plus roughly the size of what
  you added. Re-opening in Notes finds the original at the start of the file and your additions
  as editable objects; pictures are stored once and serve both purposes.
* Files saved by the first version of Notes (which embedded a second copy of the original) still
  open, and shrink the next time you save them.
* Only edit saved files with Notes. If another program rewrites the file, Notes may no longer
  find the editable data (the visible additions stay).
* A slightly damaged PDF (one that opens although its index is broken) is repaired in the saved copy.
* PDFs with restrictions but no password to open them can be read, but not saved into yet. PDFs that ask
  for a password can't be opened yet.

## Updates

What gets updated is the engine inside Notes (Electron, with Chromium), which is where security fixes matter.
It comes from Electron's own releases on GitHub, about 150 MB each, and is checked against the published checksum,
unpacked into `_update` beside the program and tried out there with a test PDF. Only then, once you close Notes (or
choose *Restart now*), are the files in the program's folder replaced; if that fails, the old ones are put back.

* Notes stays on its main version of Electron while that still gets fixes, then moves to a newer one.
* The folder Notes is in must be one you may write to (not `C:\\Program Files`), with about 1.5 GB free for a moment.
* Changes to Notes itself, and the PDF libraries in it, are not part of this; those need a new build.

## Not in version 1

* Equation numbering
* Pen / highlighter, multi-select, moving an object from one page to another
* Automatic text wrapping (text boxes grow with the longest line; use Enter for line breaks)
* Clickable links and fillable form fields inside the PDF (they display, but are not interactive)
* PDFs that need a password, saving into encrypted PDFs
* Searching in the PDF, printing
* A code-signed installer

## Build from source

Needs Node.js 20+.

```
npm install
npm run start          # run it
npm run package-win    # builds dist/Notes-win32-x64/ (works from Linux/macOS too)
```

`npm run vendor` (run automatically) copies the libraries and fonts the app needs into `renderer/vendor`.

Libraries: Electron (MIT), PDF.js (Mozilla, Apache-2.0), pdf-lib (MIT), @pdf-lib/fontkit (MIT), DejaVu fonts (free licence),
MathLive (MIT, equation editing) and MathJax with its New Computer Modern font (Apache-2.0, equation drawing).
Their licence files are in `resources/app/renderer/vendor` and beside the program.

`npm test` runs the automated checks in `test/` (Linux; see `test/run-all.js` for what they need).
