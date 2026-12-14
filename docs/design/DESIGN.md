---
name: armandotfit
description: The logbook as a Swiss timetable. One grotesk, two inks and one red, with the session drawn as a grid of stations by sets.
colors:
  # Light theme, the default. Source of truth: src/style.css, the .phone rule.
  paper: "#F6F5F2"
  tint: "#ECEBE6"
  tint-2: "#E1E0DA"
  ink: "#0A0A0A"
  ink-2: "#4A4A48"
  ink-3: "#666660"
  hairline: "#D8D7D2"
  red: "#D42319"
  on-red: "#FFFFFF"
  on-ink: "#F6F5F2"
  scrim: "rgba(10,10,10,0.30)"
  density-1: "#C9C8C2"
  density-2: "#9A9994"
  density-3: "#5E5D59"
  # Dark theme, the second theme. Source of truth: src/style.css, the .phone.dark rule.
  paper-dark: "#0C0C0C"
  tint-dark: "#191918"
  tint-2-dark: "#262625"
  ink-dark: "#F2F1EC"
  ink-2-dark: "#B9B8B2"
  ink-3-dark: "#8E8E88"
  hairline-dark: "#2A2A28"
  red-dark: "#FF3B2A"
  density-1-dark: "#232322"
  density-2-dark: "#3C3C3A"
  density-3-dark: "#77766F"
typography:
  display:
    fontFamily: "Archivo, system-ui, -apple-system, sans-serif"
    fontSize: "112px"
    fontWeight: 700
    lineHeight: 0.9
    letterSpacing: "-0.045em"
    fontFeature: '"tnum" 1, "lnum" 1'
  display-small:
    fontFamily: "Archivo, system-ui, -apple-system, sans-serif"
    fontSize: "64px"
    fontWeight: 700
    lineHeight: 0.95
    letterSpacing: "-0.04em"
    fontFeature: '"tnum" 1, "lnum" 1'
  headline:
    fontFamily: "Archivo, system-ui, -apple-system, sans-serif"
    fontSize: "40px"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "-0.035em"
    fontFeature: '"tnum" 1, "lnum" 1'
  title:
    fontFamily: "Archivo, system-ui, -apple-system, sans-serif"
    fontSize: "28px"
    fontWeight: 700
    lineHeight: 1.08
    letterSpacing: "-0.03em"
    fontFeature: '"tnum" 1, "lnum" 1'
  subhead:
    fontFamily: "Archivo, system-ui, -apple-system, sans-serif"
    fontSize: "22px"
    fontWeight: 700
    lineHeight: 1.15
    letterSpacing: "-0.02em"
    fontFeature: '"tnum" 1, "lnum" 1'
  body:
    fontFamily: "Archivo, system-ui, -apple-system, sans-serif"
    fontSize: "17px"
    fontWeight: 500
    lineHeight: 1.4
    letterSpacing: "-0.01em"
    fontFeature: '"tnum" 1, "lnum" 1'
  body-small:
    fontFamily: "Archivo, system-ui, -apple-system, sans-serif"
    fontSize: "14px"
    fontWeight: 500
    lineHeight: 1.35
    fontFeature: '"tnum" 1, "lnum" 1'
  label:
    fontFamily: "Archivo, system-ui, -apple-system, sans-serif"
    fontSize: "12px"
    fontWeight: 600
    lineHeight: "18px"
    letterSpacing: "0.09em"
    fontVariation: "wdth 88"
    fontFeature: '"tnum" 1, "lnum" 1'
  control:
    fontFamily: "Archivo, system-ui, -apple-system, sans-serif"
    fontSize: "14px"
    fontWeight: 600
    fontFeature: '"tnum" 1, "lnum" 1'
  button:
    fontFamily: "Archivo, system-ui, -apple-system, sans-serif"
    fontSize: "15px"
    fontWeight: 600
    letterSpacing: "0.12em"
    fontVariation: "wdth 92"
    fontFeature: '"tnum" 1, "lnum" 1'
  text-button:
    fontFamily: "Archivo, system-ui, -apple-system, sans-serif"
    fontSize: "13px"
    fontWeight: 600
    letterSpacing: "0.1em"
    fontVariation: "wdth 90"
    fontFeature: '"tnum" 1, "lnum" 1'
  field:
    fontFamily: "Archivo, system-ui, -apple-system, sans-serif"
    fontSize: "20px"
    fontWeight: 500
    fontFeature: '"tnum" 1, "lnum" 1'
  tag:
    fontFamily: "Archivo, system-ui, -apple-system, sans-serif"
    fontSize: "11px"
    fontWeight: 700
    letterSpacing: "0.08em"
    fontFeature: '"tnum" 1, "lnum" 1'
  cell-figure:
    fontFamily: "Archivo, system-ui, -apple-system, sans-serif"
    fontSize: "16px"
    fontWeight: 700
    lineHeight: "18px"
    letterSpacing: "-0.3px"
    fontFeature: '"tnum" 1, "lnum" 1'
  display-compact:
    fontFamily: "Archivo, system-ui, -apple-system, sans-serif"
    fontSize: "96px"
    fontWeight: 700
    lineHeight: 0.9
    letterSpacing: "-0.045em"
    fontFeature: '"tnum" 1, "lnum" 1'
  clock-compact:
    fontFamily: "Archivo, system-ui, -apple-system, sans-serif"
    fontSize: "84px"
    fontWeight: 700
    lineHeight: 0.94
    letterSpacing: "-0.045em"
    fontFeature: '"tnum" 1, "lnum" 1'
  headline-compact:
    fontFamily: "Archivo, system-ui, -apple-system, sans-serif"
    fontSize: "34px"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "-0.035em"
    fontFeature: '"tnum" 1, "lnum" 1'
  title-compact:
    fontFamily: "Archivo, system-ui, -apple-system, sans-serif"
    fontSize: "26px"
    fontWeight: 700
    lineHeight: 1.08
    letterSpacing: "-0.03em"
    fontFeature: '"tnum" 1, "lnum" 1'
rounded:
  square: "0px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "20px"
  xxl: "24px"
  rule: "2px"
components:
  button-primary:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.on-ink}"
    typography: "{typography.button}"
    rounded: "{rounded.square}"
    padding: "0 16px"
    height: "56px"
  button-text:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    typography: "{typography.text-button}"
    rounded: "{rounded.square}"
    padding: "0 8px"
    height: "44px"
  icon-button:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    rounded: "{rounded.square}"
    size: "44px"
  segment:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    typography: "{typography.control}"
    rounded: "{rounded.square}"
    padding: "0 6px"
    height: "48px"
  segment-selected:
    backgroundColor: "{colors.red}"
    textColor: "{colors.on-red}"
    typography: "{typography.control}"
    rounded: "{rounded.square}"
    padding: "0 6px"
    height: "48px"
  stepper:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    rounded: "{rounded.square}"
    height: "56px"
    width: "100%"
  field:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    typography: "{typography.field}"
    rounded: "{rounded.square}"
    padding: "10px 0"
    width: "100%"
  list-row:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.square}"
    padding: "0"
    height: "56px"
  cell-done:
    backgroundColor: "{colors.tint}"
    textColor: "{colors.ink}"
    rounded: "{rounded.square}"
    padding: "6px 8px"
    height: "64px"
  cell-live:
    backgroundColor: "transparent"
    textColor: "{colors.red}"
    rounded: "{rounded.square}"
    padding: "6px 8px"
    height: "64px"
  tag-record:
    backgroundColor: "{colors.red}"
    textColor: "{colors.on-red}"
    typography: "{typography.tag}"
    rounded: "{rounded.square}"
    padding: "4px 6px"
  rest-band:
    backgroundColor: "{colors.red}"
    textColor: "{colors.on-red}"
    rounded: "{rounded.square}"
    padding: "10px 20px 14px"
    width: "100%"
  dock:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.square}"
    padding: "10px 20px 30px"
    width: "100%"
  sheet:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.square}"
    padding: "14px 20px 22px"
    width: "100%"
---

# Design System: armandotfit

## Overview

**Creative North Star: "The logbook as a Swiss timetable"**

A session is a grid: stations down, sets across, the work inked in. Everything else on the phone is set like a printed timetable, with one typeface, black on paper, and a single red that marks what is happening now. The page is built to be read from the rack and across the room during rest, so the important figure is large, the labels are short, and nothing decorative stands between the lifter and the next set.

It is an Operate surface. Expression lives in three places only: the type (one grotesk, tightly tracked, tabular numerals), the palette (paper, ink, red), and one signature move (the timetable grid). Every other decision favours the real usage scene: scanability, native controls, a still page.

**Key Characteristics:**
- One typeface, Archivo, from an 11px tag to a 112px figure. Hierarchy is size and weight, never a second face.
- Flat ink on paper. No shadows, no gradients, no texture, no rounded corners.
- Ink is state. Black is the thing you press and the fact that is true. Grey is what is not yet.
- Red is live. It marks a selection, the rest, a record, a change, or an error, and nothing else.
- Every figure is a whole figure. Names wrap, numbers never truncate, an unset figure says so.
- The session is a grid. Stations are rows, sets are columns, done cells are tinted, the live cell is outlined in red.

## Colors

Two inks and one red on paper, in two themes. Light is the default. Dark is the second theme, not a device preference.

### Primary

- **Red** (`red`, #D42319 light; `red-dark`, #FF3B2A dark): the live colour. It is the selected segment, the full-bleed rest band, the PR tag, a plan that moved today, a gain, and an error message with its field's rule. On paper it measures 4.75:1 (light) and 5.51:1 (dark), enough for text at 14px semibold and above.

### Neutral

- **Ink** (`ink`, #0A0A0A light; `ink-dark`, #F2F1EC dark): text, the 2px rules that open a section, and the black plate of the primary button. On paper it measures 18.16:1 (light) and 17.30:1 (dark).
- **Ink 2** (`ink-2`, #4A4A48; `ink-2-dark`, #B9B8B2): secondary text that is still a fact: a zone, a date, the consequence of a verdict. 8.15:1 and 9.84:1.
- **Ink 3** (`ink-3`, #666660; `ink-3-dark`, #8E8E88): labels, the unarmed figure, placeholders, a future set. 5.30:1 and 5.94:1 on paper; 4.84:1 and 5.34:1 on tint. It falls to 4.37:1 and 4.60:1 on tint 2, so it never sits there.
- **Paper** (`paper`, #F6F5F2; `paper-dark`, #0C0C0C): the ground of every screen, and the text colour on ink.
- **Tint** (`tint`, #ECEBE6; `tint-dark`, #191918): a done cell in the timetable, a quiet well.
- **Tint 2** (`tint-2`, #E1E0DA; `tint-2-dark`, #262625): the empty track of a share bar and the empty square of a calendar day.
- **Hairline** (`hairline`, #D8D7D2; `hairline-dark`, #2A2A28): 1px rules: a row's bottom border, the border of a segment control or a stepper, the grid lines of the timetable.
- **On red** (`on-red`, #FFFFFF light; `paper-dark`, #0C0C0C dark): text on the rest band. 5.18:1 and 5.51:1 on red.
- **On ink** (`on-ink`, #F6F5F2 light; `paper-dark`, #0C0C0C dark): text on the primary button.
- **Scrim** (`scrim`, rgba(10,10,10,0.30) light; rgba(0,0,0,0.55) dark): the dimming behind a sheet.
- **Density 1 to 3** (`density-1` #C9C8C2, `density-2` #9A9994, `density-3` #5E5D59 light; `density-1-dark` #232322, `density-2-dark` #3C3C3A, `density-3-dark` #77766F dark): the three lighter steps of the calendar. The fourth step is ink.

### Named Rules

**The Red Is Live Rule.** Red marks only what is happening now: a selection, the rest, a record, a change, an error. It is never a decoration and never the colour of a settled thing.

**The Ink Is State Rule.** Black is what you press and what is true. Grey is what is not yet. A figure changes from grey to black when it becomes a fact.

**The Contrast Floor Rule.** Text is at least 4.5:1 on its ground in both themes. Ink 3 stays off tint 2, and small red text is semibold or heavier.

## Typography

**Display Font:** Archivo (variable, weight 100 to 900, width 62 to 125 percent), with system-ui as the fallback
**Body Font:** Archivo, with system-ui as the fallback
**Label Font:** Archivo at 88 percent width (the labels are the only condensed cut)

**Character:** One neutral grotesk with tight tracking at the large sizes and slightly condensed capitals at the small ones. The build sets the heavy weights at 700, where this file first wrote 750: React Native's fontWeight type has hundreds only, and the variable face reads the same at display sizes. The ramp is closed: sixteen sizes in the frontmatter, and nothing else is set in the product. Numerals are tabular and lining everywhere, so figures align down a timetable column and do not shift as a clock runs.

### Hierarchy

- **Display** (700, 112px on the 844 tall phone and 96px on the 667 tall phone, line-height 0.9, tracking -0.045em): the one live figure on the Floor (the armed weight or reps) and the rest clock. One per screen, never two.
- **Display small** (700, 64px, line-height 0.95): the session count on the picker and the streak on Progress.
- **Headline** (700, 40px, line-height 1; 34px on the small phone): a screen's own heading, such as Analytics or Settings.
- **Title** (700, 28px, line-height 1.08; 26px on the small phone): the station name on the Floor and the title of a sheet. It wraps, balanced, to two lines when it must.
- **Subhead** (700, 22px, line-height 1.15): a row's figure pair (last time, today), a section's heading on a long page.
- **Body** (500, 17px, line-height 1.4): the default. List rows, a sentence under a heading, a plan line.
- **Body small** (500, 14px, line-height 1.35): the line under a figure, a table's figures, a note.
- **Label** (600, 12px on an 18px line, uppercase, tracking 0.09em, width 88 percent): the words above a figure. One to three words, a fact, never a sentence: LAST TIME, TODAY, SETS, NEXT SET.
- **Control** (600, 14px): the words inside a segment, a stepper's value, a button in the band.
- **Button** (600, 15px, uppercase, tracking 0.12em, width 92 percent): the words on the black plate.
- **Text button** (600, 13px, uppercase, tracking 0.1em, width 90 percent): a secondary action in a chrome bar or a row. A text link is the same in ink, underlined.
- **Field** (500, 20px): text typed into a rule field.
- **Cell figure** (700, 16px, line-height 18px, tracking -0.3): the weight in a timetable cell.
- **Tag** (700, 11px, uppercase, tracking 0.08em): the PR tag on a set cell.
- **Compact steps** (the small phone, 375 by 667): the same ranks one step down: display 96, rest clock 84, headline 34, title 26.

### Named Rules

**The One Voice Rule.** One typeface at every size, and only the sizes in the ramp. A second face, a mono, or a serif is never added to make something look different; size and weight do that work.

**The Whole Name Rule.** A name or a figure is never truncated. Wrap it (balanced), give it its own line, or shorten the label above it.

**The Date Goes Below Rule.** No kicker or eyebrow above a heading. The date, the day, or the unit sits on the line under the heading it belongs to.

## Layout

The phone is a single column (390 wide by 844 tall in the default size; 375 by 667 on the small phone) with a fixed frame and one scrolling region.

- **Frame:** a status bar (44px), a chrome bar (52px) with a back or close control at the left and the screen's overflow at the right, a scrolling region with 20px side padding, and a dock when the screen has a primary action. The dock is separated from the content by a 2px ink rule and keeps 30px below its last control on the tall phone and 16px on the small one.
- **Rhythm:** 20px is the gutter. Inside the content, a section opens with a 2px ink rule; a row ends with a 1px hairline; steps of 4, 8, 12, 16 and 24 separate everything else.
- **Rows:** a list row is 56px tall (60px for a plan row), a timetable row and cell are 64px, a segment and a stepper are 48px and 56px.
- **Grids:** the session timetable is a station column (116px) and set columns that share the rest of the width equally (69px floor — the narrowest cell that still carries "112.5" over "× 12" and the longest range line whole); past the floor the columns wrap onto further lines at the same width, the station cell spanning every line. The Floor's set row shares its width the same way. Nothing in the session scrolls sideways (the sideways law, d21; `scripts/audit-sideways.ts`); the week chart is seven columns; the calendar is 17 week columns by 7 weekday rows and is the one written exception.
- **Small phone (375 by 667):** the display figure scales to 78 percent and the rest clock to 84px, the headline to 34px, the title to 26px. On the Floor, once a set is logged, the setup line folds into the overflow menu, the Last time and Today block folds to one line, the station title sets smaller and slightly condensed, and the Next-station row sits just below the fold. The helper sentence is not shown.
- **Scrolling content is still content:** a pane ends on a gap. In every default state the last visible line is whole.

### Named Rules

**The Still Page Rule.** Between the armed and the rest state nothing above the band moves. The exchange is a repaint, never a reflow.

**The Whole Line Rule.** A pane ends on a gap, never inside a line of text. Lay each stack out against the fold before it is built: on the 844 tall phone the content region ends at 525 in the armed state and 494 during rest; on the small phone at 386 and 372.

**The Reach Rule.** A touch target is 44px or taller, and the primary action is fully visible at 375 by 667 without scrolling.

**The Session Thread Rule.** While a session runs, every page other than the Floor carries the ticker under its chrome bar, so the session is one tap away from anywhere and the rest clock follows the lifter across the app.

## Elevation & Depth

There are no shadows, no gradients and no textures. Depth is stated three ways: a 2px ink rule opens a section or closes the dock; a 1px hairline separates rows and frames a control; a tint marks a cell that is done or a track that is empty. A sheet is paper over a scrim (rgba(10,10,10,0.30) light, rgba(0,0,0,0.55) dark) with a 2px ink rule along its top edge. Selection is a red field or a red inset outline (2px). Focus is a 2px ink ring.

### Named Rules

**The Flat Rule.** Nothing floats. A surface is paper, a rule, or a tint, and it never casts a shadow or fades.

## Shapes

Everything is square (radius 0px). A control is a rectangle drawn with 1px hairlines (segment control, stepper, timetable cell) or with no border at all (the black plate button, a list row). The primary shape on the screen is the rule: 2px ink for a section, 1px hairline for a row, 4px red under the armed figure. The only non-rectangular marks are the drawn icons (24px, 2px stroke: chevron, plus, minus, check, close, arrows) and the calendar's squares.

## Components

### Buttons

- **Shape:** a full-width rectangle, square (0px).
- **Primary (the black plate):** ink ground, paper text, 56px tall, 16px side padding, set in the button style (15px, 600, uppercase). One per screen, docked, always fully visible.
- **Text button:** no ground, ink text, 44px tall, 8px side padding, set in the text button style. Used for a secondary action in a chrome bar, a row, or under the primary plate. A link is a text button in sentence case, underlined.
- **Icon button:** 44px square, a 24px drawn icon, no ground.
- **Focus:** the kit's ink ring, 2px ink, square, kept from the incumbent. The prototype relies on the platform ring. Red is not used for focus: it would read as an error.
- **Pressed:** the control dims to 82 percent (plate) or 60 to 70 percent (text and icon).

### Chips (segments and tabs)

- **Segment:** a row of equal cells, 48px tall, 1px hairline border and dividers, set in the control style (14px, 600). The selected cell is a red field with on-red text. Selection is the state; the segment is never used to decorate.
- **Verdict segment:** the same at 60px (44px on the small phone), each cell a drawn glyph over a word: Too heavy, Just right, Too light.
- **Tabs:** 44px tall, 13px caps in ink 3, a 3px red underline on the active tab, wrapping onto a second row rather than scrolling.

### Cards / Containers

- **Corner Style:** square (0px).
- **Background:** paper. A done cell or a quiet well is tint.
- **Shadow Strategy:** none. A container is closed by a 2px ink rule or a 1px hairline (see Elevation & Depth).
- **Border:** 1px hairline for a timetable cell, a segment and a stepper; 2px ink for the dock and the top of a sheet.
- **Internal Padding:** 20px gutter; a cell keeps 6px by 8px; a sheet keeps 14px, 20px, 22px.
- **List row:** 56px tall, 17px body text at the left, a 600 figure at the right, a hairline below. The current row in a setup list is a red-outlined row (2px inset, 12px inner padding). A side stripe is never used.

### Inputs / Fields

- **Style:** no box. Text is typed on a 1px hairline rule, 20px, with 10px above and below.
- **Focus:** the rule becomes 2px ink.
- **Error:** the rule becomes 2px red and a 14px semibold red message sits under the field, naming the problem and the way out.
- **Placeholder:** ink 2, never lighter.
- **Stepper:** 64px minus and plus cells around a value cell, 56px tall, 1px hairline border. The value is a fact with its unit (5 LB, 1 REP), never a bare number.

### Navigation

- **Chrome bar:** 52px tall. A back arrow or a close cross at the left (44px), the screen's overflow dots at the right. Screen titles are never repeated in the bar; the heading sits in the content.
- **Live ticker (the session thread):** while a session runs, every page other than the Floor pins it under the chrome bar: a full-bleed red plate, at least 58px tall, two lines. The first line is the state in the label style: LIVE with the elapsed time and the set, or REST with the countdown and the next set. The second is the station name. Resume sits at the right. One tap returns to the Floor. The ticker never scrolls away and never hides, and a long station name wraps rather than truncating.
- **Home:** the index. The ticker when a session runs, otherwise a black Start session plate, then the week, then an index row per destination, then the recent sessions. While a session runs the plate reads Resume session.
- **Dock:** the bottom frame of a screen with a primary action: paper, a 2px ink rule above, the black plate flush at the bottom.

### The Floor logger (signature)

The armed figure is the display size (112px, 700, tracking -0.045em) with a 4px red rule under it. The other field of the pair is 40px in ink 3. Tapping the small one swaps the sizes (a repaint). The caption under the armed weight is a fact in the label style: lb per side, lb total, or reps. One stepper sits under the pair and adjusts the armed field. Above it, the station's Last time sits beside Today with the reason for today's figure in words; the set row is a strip of timetable cells (done cells tinted, the live cell outlined in red, a set beyond the plan offered as a live cell that says add).

### The session timetable (signature)

Stations are rows and sets are columns on one measured grid: a 116px station column with a two-digit index, then one column per set with the figure at the left under its column head (SET 1, SET 2). A logged cell is tint; the current station's index is red; an unplanned slot is blank, never a zero. The same grid is the Board during the session and the receipt after it, and the receipt total foots with it.

### The rest band (signature)

A full-bleed red band takes the counter whole: the word Rest with Skip at the right, the clock at the display size (84px on the small phone), and two 48px outlined buttons, minus 15 s and plus 15 s. Below it the next set stays editable and Log set stays in place.

### The PR tag

A small red plate (11px, 700, uppercase, 4px by 6px) on the set cell that earned a personal best. It stamps in over 0.22 seconds (opacity only). It is the only motion in the system.

## Do's and Don'ts

### Do:

- **Do** put one live figure on a screen, at the display size, over its red rule.
- **Do** draw a session as a grid: stations down, sets across, one figure per cell.
- **Do** state the reason for today's figure in words beside the figure (Reps climb from 10).
- **Do** compute every figure when it is read, and show the unit with the figure.
- **Do** keep the session one tap away: the ticker on every Desk page while a session runs.
- **Do** put the date or the unit on the line under its heading.
- **Do** end a pane on a gap, in every state and at both phone sizes.
- **Do** use the label style for one to three words and the body style for anything longer.

### Don't:

- **Don't** use red for anything that is not live: not a streak, not a link, not a heading, not a stripe on a row.
- **Don't** truncate a name or a figure, and don't print a zero that means no data; say No history yet or leave the cell blank.
- **Don't** add a second typeface, a mono, or a serif.
- **Don't** use a shadow, a gradient, a texture, a rounded corner, or a card that floats.
- **Don't** put a kicker or an eyebrow above a heading.
- **Don't** move anything above the band when rest starts.
- **Don't** put ink 3 on tint 2 (4.37:1 in light, 4.60:1 in dark).
- **Don't** invent a label the lifter did not ask for (TGT, EARNED, a P or U prefix); write the words.
