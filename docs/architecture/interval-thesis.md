# THE INTERVAL — the live figure owns the counter

> **Superseded in part (2026-12-13) by `docs/design/DESIGN.md` (THE TIMETABLE).**
> This thesis's visual system (its palette, its type ramp, the paper grain, the
> ruled-row Floor) is replaced by that document. Its behavioural laws (the
> two-state logger, ink as state, figures computed when read, budgets you can
> count) still hold and are restated there as the design laws.

> **REVISION 2026-12-12 — THE SETUP MODEL AMENDMENT (owner decision).**
> Per-setup memory (`setup_label` ≤48 chars + `load_basis` `'total' |
> 'per-side'`) replaces tags across every surface. The logger figure is
> digits only with its load-basis caption below (`lb`, `lb per side`,
> `kg`, `kg per side`); figures never truncate and never yield space; a
> setup name wraps on a second line under the movement name
> (`RegisterLine` `sublabel`), never inline before it. **The progression
> copy law:** every progression statement names its axis (`REPS` or
> `WEIGHT` with unit); `EARNED` is retired, and bare `UP`/`DOWN`/`+5`/`-5`
> with no noun is banned (`buildStationCopy` in `services/setupPlan.ts`).
> Settings replaces the promotion-audit line with YOUR SETUPS (rename
> and merge — the sole relabel carve-out to immutable history).

> **REVISION — THE UPCENDING, PASS ONE: THE FRONT PAGE (the
> seventeenth pass).** The owner's mandate: full authority — audit
> everything with fresh eyes, delete what doesn't earn its pixels,
> redraw what's merely fine, and record every departure as a
> decision. Pass one spends it on the most valuable surface, the
> front page, under the three-questions test (what does a lifter
> need in the 3 seconds before a session, the 30 seconds after,
> the 30 seconds of daily browsing?). Three decisions:
>
> 1. **THE PRESCRIPTION.** The day register was half a notebook:
>    weights without reps. The paper system it imitates prints the
>    whole expectation — so the register's rows now carry `62.5 ×
>    8–10` (the top-set prefill joined to the programmed rep
>    range, the Floor's `62.5 × 8` grammar extended to the plan).
>    A lift with no load history carries the range alone in
>    MUTED ink — the load fact is absent and the print says so
>    (the unset figure never impersonates a fact; it also never
>    vanishes — the target is a fact). Above the register's 2px
>    rule, a size line states the session's length before it
>    starts: `4 STATIONS · 9–11 SETS` — the one number that says
>    whether this is a full morning or a half. The split picker's
>    preview register speaks the same grammar (one language,
>    stated twice where the pick needs its feedback).
> 2. **THE WEEK LINE.** Daily browsing's best question — "how's
>    the week going?" — cost a tap it no longer pays: the current
>    week rides the front page as seven printed columns
>    (Sunday-first, the analytics grid's column grammar — the two
>    calendars teach one shape): weekday rail caps, each day's
>    session count as a mono figure, '·' for a past day off,
>    TODAY in red. **A day after today prints NOTHING** — the
>    future is not a rest day, and a '·' there would lie (honesty
>    is the one constraint that outranks the daring clause). One
>    tap opens THE LEDGER. This is a red-job amendment: home was
>    a zero-red screen; it now carries exactly ONE red node, the
>    week line's today — the live pulse's job, spent where the
>    living position is. The walk's red-discipline probe asserts
>    it (one red node, and it belongs to the week line).
> 3. **THE ANALYTICS JUMP ROW DIES.** The week line IS the
>    analytics presence on the front page — the row that said
>    `this week · N` is deleted (a fact stated twice, a tap
>    duplicated). The jump stack is three rows again: Program /
>    Library / Progress.
>
> What did NOT change: the statement grammar (whisper · day title
> · regions), the one verb (START/RESUME), the ticker, the recent
> sessions as Martian lines, the stillness (the week line is
> static type, repainted on read), the ramp (12/18/36 — home
> still carries no counter), the 2px register rule, the hairline
> budget (THE WEEK and RECENT WORK landmarks, two of three
> spent), the 490px law (START stays inside the SE fold,
> probe-verified). The loading posture holds: the week line
> prints when the activity read SUCCEEDS — never a wall of dots
> impersonating a settled week.
>
> **LANDING.** One commit, gated (`lint:structure` +
> `tsc --noEmit` + the vitest suite grown by 13 WeekLine tests:
> the derivation pure and pinned — AM+PM counts 2, future prints
> nothing, exactly one today — and the render honest — seven
> cells, one button, the label sums only through today).
> Verified by `.shots/upend-home-walk.ts` (49 probes green, both
> modes + SE) and the standing suite with the amended red probe.

> **REVISION — THE UPCENDING, PASS TWO: THE RECORD IN THE ROOM (the
> seventeenth pass, continued).** Two decisions, one mend:
>
> 1. **THE RECORD IN THE ROOM (the Floor).** The spec sheet's
>    number-to-beat and the bests register both spoke red — but the
>    moment a set BEAT the record, the Floor printed it in the same
>    ink as every other done set. Now a logged set that beats the
>    all-time top for its exercise name (from settled history only —
>    the draft hasn't saved, so it cannot inflate its own bar) wears
>    the RECORD mark on its ledger figure (redText; the ordinal
>    stays ink — the mark is the figure, never its label). The
>    top-set rule (max weight, ties → the later set) is the SAME
>    derivation that prefillls the bar and ranks the bests — one
>    rule, stated everywhere it matters. A first-ever set beats
>    nothing (the bests register lists it as the current best — a
>    different sentence). Strictly `>`: tying the record is not
>    beating it. The one-field law, the re-weight, and the still
>    system are untouched — the mark is ink, spent at LOG.
> 2. **THE PICKER PAYS ITS SE DEBT.** The archetype description
>    sentence ("Two sessions today (morning + evening).") died — it
>    explained what the segments, the AM/PM measure, and the preview
>    register already say, and its 26px was the difference between
>    GO inside and outside the SE fold. The 490px law pays by
>    deletion, not by squeeze (the sight amendment's precedent).
>    The violation was pre-existing (probe-verified failing on the
>    untouched tree).
> 3. **MEND:** the plate-flip label printed its quotes ('1 · 2' —
>    JSX text children are literal). It prints `1 · 2`.
>
> **LANDING.** One commit (`c3a8f75f8`), gated; the walk grew two
> probes — the record mark on a beating set (figure redText,
> ordinal ink) and the ledger keeps its ranks (an under-record set
> stays ink while the record row holds red). Light + dark + SE
> green; vitest 870/870.

> **REVISION — THE UPCENDING, PASS THREE: THE CHARTS PUSHED
> FURTHER (the seventeenth pass, continued).** The owner's word on
> the charts round: push further. Three decisions on THE LEDGER:
>
> 1. **THE ENGINE, MACRO — the weekly volume line.** The per-lift
>    lines answer the micro question ("is this lift climbing?");
>    the macro question ("am I doing more work?") had no chart.
>    Weekly tonnage — the receipt's own convention (bodyweight
>    load counted at its as-of weight), bucketed Sunday-first —
>    rides one TrendGraph under a ruled row (`first → last · %`),
>    the same block grammar as the lifts. The range pick governs
>    it like every other derivation on the page.
> 2. **THE BODY — the bodyweight line.** Settings logs the
>    weigh-ins; the charts page drew nothing for them. ≥2 points
>    renders one TrendGraph + row (`78 → 80 · +2.5`); fewer
>    renders nothing (one weigh-in has no trend; the loading
>    posture asserts nothing).
> 3. **THE SHARE TABLE DIES.** The donut's legend IS the census —
>    square chips, caps labels, mono % — and the printed bar
>    table below it restated the same distribution a second time
>    (the same numbers, drawn twice). Deleted; the tail beyond the
>    top five still folds into Other, and THE BALANCE still names
>    the neglected group.
>
> **LANDING.** One commit, gated; `charts-probe.ts` re-pinned to
> the new law (the legend is the census — the table's survival
> fails the probe; the volume and body lines assert with their
> figures and re-bucket on the range pick; the walk's mock serves
> deterministic weigh-ins). Light + dark clean, vitest 870/870.

> **REVISION — THE UPCENDING, PASS FOUR: ONE RED, ONE MEANING (the
> seventeenth pass, concluded).** The receipt marked every session's
> heaviest set in record red — a session max in redface, red
> wallpaper on every receipt, and (after pass two) a second meaning
> for the same mark two screens from the Floor. The mend: a set
> wears red iff its loaded weight beats THE PRIOR RECORD — the
> all-time top per exercise name from sessions that started
> strictly before the one being viewed (`derivePriorTopSets`,
> services, pinned by unit tests: strict cutoff, bodyweight
> contributes nothing, empty history). The receipt cannot inflate
> its own bar — the Floor's law, mirrored. A quiet session prints a
> quiet receipt; a PR session shows exactly the beating sets, each
> labeled for screen readers.
>
> Held by choice, not by precedent: THE TIMETABLE and THE SPLIT LAB
> survive the upending untouched — both walk green in both modes
> (the lab walkers re-pinned: the PPL starter grew A/B days), and
> nothing on either surface failed the three-questions test hard
> enough to spend a change. The GATE and the DIRECTORY keep their
> twelfth/thirteenth-pass verdicts — sighted then, unchanged now.

> **REVISION — THE EDITORIAL PASS (the sixteenth pass; the visible
> amendment).** The owner's verdict on the atelier pass: real craft,
> invisible at arm's length — "I can't even tell what changed." This
> pass changes what you SEE. Two levers, both structural:
>
> 1. **THE SERIF VOICE.** Instrument Serif (OFL, one TTF, one weight)
>    speaks the statement rank — every screen's headline, the day
>    titles, the spec-sheet names — and the verb labels (caps in serif
>    on the ink plate read like a book's title page). Statement
>    weights amend 700→400: the face's one true voice; display sizes
>    carry it without bold. Three faces, three jobs — the serif speaks
>    headlines, Space Grotesk keeps the rows, Martian keeps every
>    figure. The ramp, tracking, and LH arithmetic are untouched.
> 2. **THE STATIONER'S PALETTE.** The printed card goes CREAM
>    (#F5F1E9, edge #E9E2D2); the ink goes ESPRESSO (#251F18); the red
>    goes OXBLOOD (#B42B1E / text #9A2318) — deeper, richer, a wine
>    stain instead of a fire alarm. The unlit board goes deeper and
>    warmer (#141110, chalk #F0E9DD, ember #FF7161). Boot plate +
>    theme-colors mirror the new edge; the WCAG matrix recomputes from
>    the new hexes at gate time and HOLDS (muted ≥4.5 on both grounds,
>    oxblood text ≥5).
>
> What did NOT change: the harmonic ramp, the counter's condensed
> mono, ink-is-state, the red ration, the square cut, the still
> system, the re-weight, the budgets. The thesis's arithmetic spine
> carries a new voice and a new paper — the sixteenth skin, the same
> bones.
>
> **LANDING.** One commit, gated (`4baf12568`): the face
> (public/fonts/instrument-serif.ttf + the @font-face/preload pair in
> index.html, mirrored by the injector + runtime block), the tokens
> (statement rank + verb to `fonts.serif` at 400), the palettes (both
> modes, every slot retuned), the boot plate + theme-colors, and the
> repinned tests.

> **REVISION — THE ATELIER PASS (the fifteenth pass; finissage, not a
> succession).** The owner's verdict on the thirteenth-iteration
> system: disciplined, light, minimal — but lacking grace, elegance,
> premiumness. The diagnosis: the movement was finished; the
> finissage was not. Restraint that did not yet feel cared for. Four
> layers landed, every one inside the standing laws (no new hues, no
> shadows, no radii, no motion, nothing drawn — the gate holds):
>
> 1. **THE STOCK.** The paper's tooth: one full-bleed grain layer over
>    the ground (BoardShell + the Floor) — dark tooth on the printed
>    card at 2.5%, chalk tooth on the unlit board at 5% — and the
>    verbs (LOG SET, LOG CARDIO) wear the kit's ink grain. The
>    vignette deepens toward a plate-press edge. The ground stops
>    reading as a screen and starts reading as stock.
> 2. **THE FINISSAGE.** One FACT JOIN — every fact line, tag run, and
>    whisper list joins through `joinFacts()`: middot flanked by HAIR
>    SPACES, not word spaces (the 14 raw joins collapse to one
>    authored breath). Statements and facts print `textWrap: balance`
>    where the platform knows it. The section whisper's air unifies
>    at 8.
> 3. **THE CADENCE.** THE SECTION LANDMARK (`SectionWhisper`): one
>    hairline above each section whisper on the Desk's long pages —
>    the ≤3-hairline budget finally spends as rhythm; walls of rows
>    become pages with paragraph marks. THE FIGURE PLATE:
>    figure-statements get the plate's air — the streak, the tonnage,
>    the count stand alone.
> 4. **THE MOMENTS.** THE FINISH MOMENT: a saved session lands on its
>    receipt — the day's tonnage under the lifted curtain, one
>    success haptic (the reset rides a beat behind the id-keyed
>    navigation; no redirect window). THE HAPTIC GRAMMAR: arm =
>    selection tick, stepper hold = the rigid tap, rest settle = the
>    grammar's one MEDIUM impact — grace you feel with the screen off,
>    still-system-perfect. THE RECORD WHISPER: THE RECORD BOOK · BEST
>    RUN while the live streak holds the all-time best.
> 5. **THE INSTRUMENTS.** THE BORDERLESS STEPPER: the +/− glyphs stand
>    free of their little plates — the panel tier's last hiding place,
>    retired at micro scale. The MAP chip's word states its action
>    (MAP offers the board, HIDE folds it).
>
> **LANDING.** Four commits, each gated before staging and pushed
> separately: `84775208d` (the stock and the finissage), `b736077f3`
> (the cadence), `a21ad0f29` (the moments), `c13fce25f` (the
> instruments). The spine — the live figure, ink-is-state, the red
> ration, the square cut, the still system, the re-weight — is
> untouched; every layer is material, spacing, and finishing.

> **REVISION — PASS 14A, THE LAW-RESTORATION MENDS (the fourteenth
> pass; an amendment, not a succession).** The first pass written from
> the source alone (no eyes): every delta below was found by reading,
> landed one mend per commit, and is asserted by the GATE, not by
> walks. The spine was never in question; what the read found was
> drift at the seams the amendments never re-walked, and laws the
> thesis had already written but the screens had never shipped. Six
> mends, each asserted:
>
> 1. **THE RED COMES HOME.** Seen: the destructive tails (the
>    receipt's delete, the Floor's discard) wearing a SECOND red —
>    `colors.alert` on the verb — while the law says the verb is ink;
>    the dead tag-editor focus register leaking the WIRE's interrupt
>    red onto a stage control (a fourth red job in redface); the
>    timetable spending TWO red nodes per standing substitution (name
>    AND Rx — three swaps wallpapered the ≤3 ration); the record
>    statement on `brand` while every other record mark reads
>    `brandText`; and the waits (spinner, overlay) idling in red —
>    furniture wearing it. Now: destructive tails ARM BY INK (unarmed
>    ghost whisper → the tap-again step reads the full ink plate), the
>    wire register is deleted, one red node per live edit (the Rx), one
>    record token (`brandText`), the waits read ink. The gate grew the
>    RED-RATION SCAN: no `accentColor={colors.alert}` in the authored
>    layer, and `colors.focus.*` is the chit's alone.
> 2. **THE PRESS IS AUTHORED.** Seen: 39 hand-rolled dips in four
>    values (0.6/0.7/0.75/0.85) — the one sanctioned touch feedback
>    with no constant and no gate, the same drift class the eleventh
>    pass killed for type. Now: `PRESS_DIP` (0.6, furniture and rows)
>    and `PRESS_DIP_PLATE` (0.85, filled ink plates) in
>    `constants/interval.ts`; every literal swept; the gate flags any
>    numeric dip in a pressed expression.
> 3. **THE MEASURE WAITS FOR ITS READ.** Seen: the settings rest-days
>    measure deriving its next set from a cache that is `[]` until the
>    profile read lands — a toggle in that window clobbers the stored
>    preference. Now the toggle waits for a successful read (the
>    measure stays silent; loading asserts nothing).
> 4. **ONE FACE FOR WORDS.** Seen: the ticker's station NAME setting
>    in Martian (words never ride the quantity face), and the PR
>    timeline's DATE riding Space Grotesk inside one label string. Now:
>    the station speaks Space Grotesk at the row rank; RegisterLine
>    grows `monoPrefix` — a quantity leading a name renders as its own
>    mono node.
> 5. **ONE VOICE FOR LINKS, ONE ROW FOR EVERY WAY FORWARD.** Seen: the
>    gate speaking three link grammars (red-underlined, ink-underlined,
>    red-inline) and progression's analytics exit reading as a stray
>    cue-less label. Now: the link word inside a muted sentence wears
>    the red underlined read everywhere; NextStation (which grows
>    `label`) is the one way-forward row — `THE LEDGER · Analytics →`
>    off the records.
> 6. **THE FACTS STAY WHOLE.** Seen: the settings promotion-audit line
>    truncating computed facts at one line (a tag list that ellipsizes
>    lies about what was earned), BoardHead's fact line carrying the
>    exact `numberOfLines` ellipsis its own comment calls a lie, the
>    swap bench's last row drawing a hairline to nowhere, and the spec
>    sheet's last sentence-case verb. Now: computed facts wrap, the
>    fact line wraps, the last bench row draws no rule, ADD TO SESSION
>    prints caps — and the trajectory renders from ONE logged session
>    (one rung; the count label says it).
>
> Two survey findings were FALSIFIED by the source and are recorded as
> such: the directory's empty state does not impersonate a load (the
> catalog read is local and synchronous — a zero count is always a true
> miss), and the spec sheet's "Unknown exercise." prints no load window
> (the identity read is a synchronous TS-catalog lookup).
>
> **LANDING.** Six mends, one commit each, every one gated
> (`lint:structure` + `tsc --noEmit`) before staging and pushed
> separately: `8d4954259` (verbs arm by ink; the wire register dies),
> `252692aee` (the ration at the source + the red-ration scan),
> `f898f5d46` (THE PRESS authored + the press scan), `d573a0578` (the
> measure waits; the rung renders), `1e7adfa80` (one face, one link
> voice, one way-forward row), `60318fe3c` (the drift traps marked or
> gone — ScreenScaffold quarantined as non-canonical, the dead
> consistency-grid adapter deleted). Pass 14B (rituals), 14C (printed
> data), and 14D (material) remain proposed, unlanded.

> **REVISION 2027-03 — THE STATES AMENDMENT (the thirteenth pass; an
> amendment, not a succession).** The third pass written with eyes,
> and the first that hunted the cells no walk had ever photographed:
> loading, true-empty, the alert variants in both modes, offline and
> fetch-failure, stress data, the form kit's focus, the dark-only
> moments, every Desk route at 1280, and the boot itself. The
> verdict: the spine survives the states — the alert plate holds all
> four variants in both modes, the receipt and the records survive
> five-figure tonnage, 110-day streaks, and the lb switch at every
> figure, the register grid survives 110 consecutive days against a
> misaligned month, the straddle holds on every Desk route at 1280,
> the curtain and the sheet read as one move mid-flight, and the chit
> reads on the unlit board. What failed is the seam between the
> states — surfaces nobody had designed because nobody had seen them.
> The thesis still governs: every delta below is the thesis applied
> where it had never been applied. Six deltas, each asserted:
>
> 1. **THE UNSET FIGURE NEVER IMPERSONATES A FACT.** Seen: a
>    first-run logger printing `···` at the counter rank, in armed
>    ink, under the 2px rule — three 72px dots standing where the
>    load should be, on the flagship instrument, on the screens no
>    prefill ever reaches (the first session, the added lift). An
>    unset armed field reads the muted ladder: the rule stays, one
>    dash stands at the figure's post, the unarmed demotion applies.
>    Probe: with no prefill value the armed fields print the dash
>    muted; no dot run ever rides the counter.
> 2. **ONE FOCUS GRAMMAR ACROSS THE FORM KIT.** Seen: SearchField,
>    MobileSelect, and DatePickerField still focusing in brand red —
>    a red ring, a red-washed border, a red label, a halo glow on two
>    of them, a 220ms fade — while MobileInput on the same page snaps
>    ink. The touch amendment's law extends to the rest of the kit:
>    the cue is the mode's ink, it snaps, the glow dies, the ring
>    rides the host's shape. And the library's search — the statement
>    itself — showed NO cue at all: focus promotes the page's spent
>    rule to the armed 2px ink rule and the placeholder to ink.
>    Probes: the kit fields' ring, border, and label ride ink with no
>    glow and no fade; the focused search statement's rule reads 2px
>    ink.
> 3. **THE LOADING STATE ASSERTS NOTHING.** Seen: analytics printing
>    `0 sessions · last 30 days` at the counter rank while the query
>    span still spun — a figure asserting a fact before the facts
>    arrive; progression rendering its tail analytics link under a
>    bare spinner; the home skeleton wearing bordered plates the
>    settled list never wears. The loading posture is silence and the
>    skeleton: the count prints when the facts arrive, the tail link
>    waits with the body, and the skeleton rows ride the ruled row.
>    Probes: with the read throttled, no count figure prints, no tail
>    link renders, and skeleton rows carry no box border.
> 4. **THE EMPTY STATE SPEAKS THE VERB ONCE, IN CAPS.** Seen: home's
>    true-empty carrying TWO verbs for one action — START above,
>    "Start workout" below, the same route in two voices; and
>    progression's empty verb printing sentence case — the last
>    sentence-case verbs in the app, living on the surfaces no pass
>    had walked. The duplicate dies on home (START is already the way
>    forward); the survivor prints START WORKOUT. Probes: home's
>    empty state renders one start verb; every empty-state verb label
>    prints caps.
> 5. **THE GATE SEES THE KIT THE APP RENDERS.** Seen: the radius
>    gate's clean list naming ten files by hand — so OfflineBanner
>    (rendered in the shell layout) kept its literal 8px plate, the
>    curtain's stamp printed at fontSize 11 / tracking 2.4, and the
>    trio's 11/14px corners all sat invisible to a law that scans.
>    The clean list becomes the kit the app actually renders;
>    literals ride tokens — shapes where a shape exists, the ramp
>    where type prints, the atmosphere's orb exempted as the mark it
>    is.
> 6. **THE PLATE COVERS THE BOOT.** Seen: the handshake lifting the
>    ink plate on React's first commit — before fonts landed (a serif
>    masthead flash), before the persisted theme hydrated (a light
>    flash in dark mode — the theme's first frame is always the
>    default), before the auth guard bounced (home painting
>    signed-out). The plate is the cover; it lifts when a presentable
>    frame is under it: theme hydrated, fonts ready. Probe: a
>    dark-seeded boot samples no light frame after the plate lifts;
>    the lifted statement rides Space Grotesk.
>
> Held without change, now SEEN: the alert plate's four variants in
> both modes (square, status hue as data, legible on both grounds);
> the receipt under five-figure tonnage (19,200 kg / 42,329 lb at the
> counter, the unit at the whisper) and lb decimals in the ledgers;
> the records under a 110-day streak; the register grid under a
> misaligned month; the straddle on every Desk route at 1280; the
> curtain mid-fall and the sheet mid-slide as single moves; the chit
> on the unlit board; the lb switch reformatting every figure without
> breaking a rank. The press dip and the 404 keep their twelfth-pass
> verdicts — no new evidence.
>
> **LANDING.** All six deltas landed as one-commit-each mends, each
> gated (`lint:structure` + `tsc --noEmit`) before staging and pushed
> separately: the trio's ink focus + the library's armed rule
> (`be455cf8c`), the gate's widened aperture + the kit's tokens with
> the `mark-exempt` excuse (`804a1dc60`, drift rebaselined alongside),
> the boot handshake (`dad2f2ebb`), the loading posture
> (`8b6ec36c2`), the empty verb (`5d09e527c`), the muted dash
> (`0a269bb48`), and the pre-hydration closure the after-gallery
> exposed — a disabled query (auth store still hydrating) reports
> "not loading", so the analytics head, grid, empty note, and
> progression's and home's empty branches all wait for a SUCCESSFUL
> read now (`6af567384`, `e84ac7682`). The probe suite grew 19 state
> assertions (`bun fit-walk.ts states`); every one was verified
> FAILING against the before gallery (`.shots/sight/thirteenth-before/`)
> before its fix landed — including the boot probe's MutationObserver
> sampling the ground at the instant `data-boot-ready` flips, which
> caught the light frame under a dark seed — and the full standing
> suite (21 light + 21 dark + 5 SE heights + 19 states) walks green in
> `.shots/sight/thirteenth/`. The form trio's ink focus ported to the
> shell (arqavellum `c7d4464`, ring riding the shell's OWN shape
> token — each dialect keeps its shapes family); the rest of the
> deltas are consumer surfaces (the logger, the search statement, the
> skeleton, the gate) and stay here.

> **REVISION 2027-03 — THE TOUCH AMENDMENT (the twelfth pass; an
> amendment, not a succession).** The second pass written with eyes,
> and the first that looked at what TOUCH does: the walk now covers
> the auth screens, the empty states, the micro-states (press,
> focus), the finish dialog, the ticker, the desktop straddle, and
> dark mode pixel-sampled — the surfaces the eleventh pass never
> spent its authority on. The verdict: the spine survives touch —
> the live figure, ink-is-state, the red ration, the square cut,
> the still system, and the 490px budget all hold in both modes, at
> SE, and at 1280. What failed is the state between states — FOCUS —
> plus four mends, each asserted:
>
> 1. **FOCUS IS AN INK MOMENT ON THE SQUARE CUT.** Seen: a focused
>    field wears a ROUNDED (14px) brand-red ring, a red halo glow,
>    and flips its label red — on the square-cut app whose red is
>    rationed to record/link/live. Focus-red is indistinguishable
>    from error-red at arm's length; the halo is elevation by
>    another name; the 220ms fade is a fourth motion the still
>    system never sanctioned. The field you are writing in is
>    ARMED — it reads ink, square, instant: the ring's radius rides
>    the shape law (no magic 14), the accent is the mode's ink, the
>    glow dies, the cue snaps. (Shell-portable: the same edits land
>    domain-neutrally in the starter.) Probe: a focused input's
>    ring radius is 0, its ring and label ride ink not brand, no
>    box-shadow, no transition.
> 2. **THE VERB PRINTS CAPS, IN INK — THE ADDER INCLUDED.** Seen:
>    "Add to session" — sentence case in red, on the library's
>    custom adder: the one verb left speaking both sins. It prints
>    ADD TO SESSION in ink. Probe: the adder verb's text and color.
> 3. **ONE FACT, ONE PLACE.** Seen: register's password field
>    carrying the 8-character rule twice — placeholder AND helper
>    line. The helper dies. Probe: register renders no second copy.
> 4. **THE VERB IS THE SENTENCE.** Seen: forgot-password explaining
>    in a helper sentence what SEND RESET LINK already says. The
>    sentence dies. Probe: no helper line on forgot.
> 5. **THE EMPTY STATE SAYS IT ONCE.** Seen: "No exercises found"
>    above `Nothing matches "zzzz".` — the miss stated twice. When
>    a query exists, one line carries it. Probe: one line under a
>    present query.
> 6. **THE EDITION PAIR SPEAKS ONE GRAMMAR.** Seen: the picker's
>    archetype segments reading `1-a-day | AM / PM` — a count
>    paired with a toggle-pair spelling of the windows. The second
>    segment reads `two-a-day`; the windows stay the AM/PM
>    measure's job. Probe: the split segmented's labels carry no
>    slash.
>
> Held without change, now SEEN: the desktop straddle (the dock
> spans exactly the 420px column at 1280×800; the air outside reads
> as authored quiet ground); the ticker's rank beside every Desk
> counter; the finish dialog's stat trio (already folio-disciplined);
> dark mode's warmth (pixel-sampled: the ground keeps its warm bias
> r−b ≈ +3, the vignette even and subtle); the press dip; the 404;
> the auth screens' composition (statement, open field, red links,
> ink verb — generic by prescription, tightened by deltas 3–4).
>
> **LANDING.** Delta 1 grew in the landing, as sight findings do:
> hunting the ring's radius exposed that NO gate could see any
> `borderRadius` literal, and the sweep found the alert plate (12),
> its icon disc (12), and the dev-only error boundary (8) — states
> no walk had ever captured. All square now; the marks stay marks
> (a 7px status dot's circle is information, not corner decoration —
> the gate's threshold is mark scale 4). The square cut is enforced
> at the source: `verify-design.ts` scans `borderRadius` literals in
> the authored layer plus Motion.tsx. Deltas 1–6 landed across
> 0d39fec2c (kit), ddbe908f7 (adder verb), aacf4a1de (auth mends),
> 012acdb1b (empty state + edition pair); the same kit edits landed
> domain-neutrally in the starter. The probe suite grew 15 → 21
> optical assertions (focus ink+square, register one fact, forgot
> verb, no-slash segments, one-line empty state, adder verb), each
> proven failing against the before-gallery (`sight/twelfth-before`)
> before its fix; after-gallery `sight/touch/` walks 21/21 green in
> both modes, SE heights green.

> **REVISION 2027-02 — THE SIGHT AMENDMENT (the eleventh pass; an
> amendment, not a succession).** The first pass written with eyes.
> The verdict after looking at every screen in both modes and at SE:
> the spine survives sight — the live figure owns the counter, ink
> is state, one red ink, the leaderless ruled row, the harmonic
> ramp, the square cut, the still system all re-derive correctly
> from the three facts. What failed was narrower and fixable in
> place, so this is an amendment with named deltas, each asserted:
>
> 1. **THE FIGURE NEVER TRUNCATES.** Seen: `97.5 × …` on the bests,
>    `1…` inside the armed expression, `7 se…` on the receipt's fact
>    line. A figure that reads `…` is a broken figure. Names
>    truncate; figures never do. (RegisterLine's figure claims its
>    width; the logger's fixed boxes re-fit to the counter's true
>    advance; fact lines carry length discipline.) Probe: zero `…`
>    inside any figure node, both modes, all walked screens.
> 2. **THE COUNTER GETS ITS WIDTH BACK.** The truncation's root:
>    Martian Mono's regular cut at 72 is wider than the 350px
>    column — the rank is right, the face's width at that rank is
>    wrong. One more @font-face over the SAME variable file pins the
>    width axis at the condensed cut (`fonts.monoCondensed`); ONLY
>    the counter-rank tokens ride it. The ramp is untouched; tabular
>    holds (a monospace's advance stays uniform at any width); the
>    "no condensed second family" law still refers to the display
>    face and still holds — this is a width instance of the mono
>    face, not a second family. Probe: the counter's face is
>    `monoCondensed`; its advance measurably narrower; the full
>    expression fits 390.
> 3. **INK IS STATE ON THE BOARD.** Seen: the Floor's board rows all
>    read full ink — the current row's 700-vs-600 whisper is
>    invisible at arm's length. The thesis's own pillar, applied
>    where it was skipped: non-current rows read muted; the current
>    row is the only full-ink row. Probe: exactly one ink row.
> 4. **THE REST DOCK LEANS OUT.** Seen: six stacked bands; two
>    stepper pairs whose ownership blurs. The REST word dies (a
>    whisper labeling the loudest red mark on the page is furniture
>    explaining furniture); the kicker becomes the dock's constant
>    folio ABOVE the exchanged figure in both states. 490px
>    re-proven at SE, rest state included.
> 5. **RED IS RATIONED — at most three red marks per screen.** Seen:
>    progression wearing ten red marks; red stopped marking and
>    started wallpapering. The bests and the PR timeline read ink
>    (registers, not the record); red stays on the streak, the
>    number-to-beat, the record week, today, and the live pulse.
>    Probe: red text nodes ≤3 per screen.
> 6. **THE VERB IS PRINTED, ONCE.** Seen: LOG SET / START / GO caps
>    beside "Save session · 1 set" / "Sign Out" sentence case — the
>    heaviest ink speaking two voices. Verbs are furniture with a
>    function; every verb label prints caps.
> 7. **THE SLAB DIES.** Seen: GO and Sign Out inside a cardAlt plate
>    — a panel the material law abolished. The action footer reads
>    the ground and keeps its hairline; the verb sits on air.
> 8. **THE SQUARE CUT COMPLETES.** Seen: 20px top radii on bottom
>    sheets — the app's one rounded corner, on portal machinery —
>    and a drag handle for a drag that does not exist. Radii 0,
>    handle retired at this app's call sites.
> 9. **THE BLUE RING DIES.** Seen: the directory's search field
>    growing WebKit's system focus ring — a color that exists
>    nowhere in the vocabulary. `outline: 0` on the search input
>    (the fix MobileInput already carries); the kit ring stays the
>    cue.
> 10. **THE FRONT SORTS ITS THREE VOICES.** Seen: plan rows, jump
>     rows, and the recents' lead line all reading 18 ink — the
>     answer and the navigation tie. Jump labels demote (400,
>     secondary); the recents' lead line demotes to the whisper; the
>     plan register keeps the ink under its 2px rule. Deleted: the
>     Floor's empty-ledger helper sentence (the logger's own SET 01
>     kicker already says it).
> 11. **MENDS:** the receipt's fact line filters empty segments (the
>     `· ·`); the swap bench's eyebrow fits three words; "+ add
>     exercise" prints caps as furniture; settings' rest-day marks
>     print caps to match the picker rail; the spec sheet's
>     trajectory line never breaks mid-figure.
>
> Unconfirmed-list verdicts, now confirmed by sight: the rest clock
> lands as an ANSWER (the jolt was the furniture — delta 4); the
> armed ladder's idea reads but its demoted grey mass looked broken
> until delta 2; the leaderless ruled rows HOLD (air is enough
> leader); the flanking ±15 steppers are reachable and read as
> buttons — kept; the 404's severity-without-red WORKS — kept; the
> kit retune edges hold except the verb voice (delta 6); the boot
> plate is confident at 18 — kept.
>
> **LANDING CORRECTIONS (the deltas re-seen on their own captures):**
>
> - **Delta 7 is withdrawn — the footer was already the ground.**
>   Pixel-sampling the captures falsified the reading: page and
>   footer sample identical under the atmosphere wash in both
>   generations; the "slab" was the vignette. The token this pass
>   briefly repainted is reverted (`backgroundDeep`, the shell's own
>   ground); the hairline remains the footer's only edge. Lesson
>   kept in the probe: the footer's ground assertion compares
>   against the page scroller's painted ancestor, and the search
>   probe asserts `outline-style`, not `outline-width` — WebKit's
>   UA ring draws from `auto` at any width.
> - **The fact line may wrap, never ellipsize** (extends delta 1 to
>   the ledger rank): a fact that truncates lies about the day.
>   BoardHead's fact carries two lines; truncation is banned.
> - **The register IS the count** (delta 11 addition): the picker's
>   fact drops its lift count — the plan register directly below is
>   the count — which also returned GO above the SE fold (the 490px
>   law paid by deletion, not by squeeze).
> - **The delete verb joins the caps voice** (delta 6 completion):
>   the receipt's DELETE SESSION / TAP AGAIN TO DELETE.
>
> All deltas landed and re-walked: light and dark, 16 optical probes
> each (all green), SE height budget green. The amendment's
> assertions run in `.shots/fit-walk.ts` — board ink, red ration,
> figure truncation, sheet square cut, counter face + re-weight
> (there and back), receipt fact line, footer ground, search focus
> style.

> The tenth upending (2027-02). The compass: the point of view, the
> pillars, the type law with its rank arithmetic, the color law with
> its computed contrast matrix, the material law, the still-motion
> contract with the re-weight event, the rest instrument recomposed,
> and the per-screen map with its budgets and measurement spec.
> `constants/theme.ts`, `constants/interval.ts`, the MobilePremium
> kit, and the routes built to this doc until `docs/design/DESIGN.md`
> (THE TIMETABLE) superseded it. It supersedes
> `scoreboard-thesis.md` (retired with thanks — whatever survives
> below survives on its own argument, not THE SCOREBOARD's
> authority). The succession: logbook → signal → count → broadsheet
> → quiet page → board → gauge → scoreboard → **interval**.

## 1. The point of view

Mid-set, the app answers one question at a time, and the question
changes by the second: while the rest runs it is **"how long"**;
when the bar is racked it is **"what's the load"**; between stations
it is **"what's next."** THE SCOREBOARD printed every quantity at
its rank and let position sort them — but its Floor gives the
biggest mark (72) to the load even while a ninety-second rest runs,
and answers "how long" in an 18px figure on a quiet row. That is a
hierarchy tuned for the wall, not for the bench. THE INTERVAL's
law: **the counter rank belongs to the question you are currently
asking.** At LOG the rest clock takes the counter (72, red — the
live pulse); at settle the armed expression takes it back (72, ink);
the exchange is a repaint at exactly the two moments the question
changes, so THE STILL SYSTEM survives it untouched. Around that one
live figure everything else is furniture that never moves: ink is
state (armed/live carries the full ink; everything settled, past,
or unarmed reads muted), the air is the leader (THE SCOREBOARD's
dotted leaders were texture, not information — deleted), and red is
strictly the record, the link, and the live pulse (furniture never
wears it). What can be a number is never a drawing; what can be air
is never a rule; what can be silence is never a label.

Why this beats THE SCOREBOARD HERE: the scoreboard's own motion law
already licensed re-weighting ("boards re-weight… by repaint") but
never spent it on the one re-weight that matters — the bench
glance. A lifter checks the rest clock three or four times per
interval and the load once; the incumbent answered the frequent
question at the whisper rank. THE INTERVAL answers it at the
counter rank, which is where the succession's three facts (one
user, mid-set, at arm's length) actually point. Everything the
scoreboard proved by arithmetic — the harmonic ramp, the two faces,
the warm grounds, the square cut, the contrast matrix, the still
system — is kept here on the same arithmetic, not on reverence; the
kill list in §9 is what survived only by precedent.

The retention test carries over unchanged and stays law: an element
stays only if it answers the screen's one question or offers its
one action.

## 2. The pillars

1. **THE LIVE FIGURE.** At most ONE figure rides the counter rank
   (72) per screen — the figure that answers the screen's current
   question. On the Floor it is STATE-DEPENDENT: the rest clock
   while rest runs, the armed expression otherwise; the exchange is
   the re-weight (§6). On the Desk it is the screen's own answer
   (the streak, the count, the tonnage). A screen whose question is
   not a quantity carries no counter at all.
2. **INK IS STATE.** The full ink ladder belongs to the live, the
   armed, and the current: the armed logger field (700 + the 2px
   rule) against its demoted partner (400, muted); the current
   board row against the muted done rows; the LIVE ticker against
   its muted neighbors. Settled, past, and unarmed content reads
   muted. Weight and ink are countable state marks — never extra
   chrome.
3. **ONE RED INK, STRICTLY THREE JOBS.** Red marks the RECORD, the
   LINK/selection, and the LIVE pulse — and nothing else. The
   scoreboard let furniture borrow it (home's window whisper, the
   404); THE INTERVAL revokes both loans: furniture is ink or
   muted, never red. A screen with no record, no link state, and no
   live state carries ZERO hue.
4. **THE AIR IS THE LEADER.** The repeating composition is a ruled
   row: name left, figure right-aligned mono, one shared baseline,
   air between. The dotted leader run is DELETED — it carried no
   information (aria-hidden already), it cost a text node per row,
   and it was the incumbent's signature rather than its answer. One
   line = one entry = one fact.
5. **THE ONE-FIELD LAW (unchanged).** The logger arms ONE value at
   a time; one shared stepper pair steps the armed field by its own
   step; tapping a field arms it, tapping again opens the keyboard.
   The armed mark is the 2px ink rule PLUS the demotion of the
   unarmed field (400 muted against 700 ink). LOG commits both
   values; the most common log is still one thumb, one tap.
6. **THE STILL SYSTEM + THE RE-WEIGHT.** No proprietary content
   motion. The only motions: the shell curtain, the press dip, the
   sheet slide. The counter exchange (clock ↔ expression) is a
   REPAINT at LOG and at settle — the two moments the question
   changes — never an animation, and the logger is tappable at
   frame 1, forever, in both states.

## 3. The type law

### 3.1 Faces (carried on argument — two OFL variable files, one job each)

| Face | File | Axes | Jobs |
|---|---|---|---|
| **Space Grotesk** | `space-grotesk-var.woff2` (22 KB) | wght 300–700 | THE STATEMENT, subheads, row names, content, verb labels |
| **Martian Mono** | `martian-mono-var.woff2` (37 KB) | wght 100–800, wdth | EVERY figure at every scale; furniture caps |
| System sans | — | — | long reading text only (instructions, notes) |

Two faces, 59 KB, tabular figures by construction — the scoreboard's
face law survives on its own argument (one file, one family, one
job each; no width tricks, no condensed second family).

### 3.2 THE RAMP — four sizes, rank-assigned (arithmetic unchanged, roles re-derived)

| Token | Face | Size/LH | Weight | Tracking | Job |
|---|---|---|---|---|---|
| `mobileCounter` | Martian | 72/78 | 700 | −1.5 | THE LIVE FIGURE — armed expression (work) · rest clock (rest) · streak · count · tonnage |
| `mobileTitleCondensed` (+`Hero`/`Display`) | Space Grotesk | 36/42 | 700 | −0.5 | THE STATEMENT (one per screen, sentence case); demoted figures while the clock owns the counter |
| `mobileTitle` | Space Grotesk | 18/24 | 600 | 0 | the second voice, row names |
| `mobileEyebrow` | Martian | 12/18 | 500 | +0.8 | printed furniture (CAPS ≤3 words), whisper figures |

The arithmetic (asserted at gate time, not hoped):

- **Every size divides 72**: {72, 36, 18, 12} = 72 × {1, ½, ¼, ⅙} —
  the harmonic ramp carries over; no ad-hoc size exists anywhere,
  including call sites (verify-design scans source for `fontSize:`
  literals outside the ramp — the incumbent's 13px grid character
  was exactly this drift class).
- **LH = size + 6, everywhere** (18, 24, 42, 78).
- **Second voice ≥1.4× quieter than the statement**: 36/18 = **2.0**.
- **Tracking is authored per rank and exact**: counter −1.5,
  statement −0.5, row 0, furniture +0.8 (mono caps), body 0.
- **≤3 distinct text sizes per screen** (+ the counter where pillar
  1 assigns one), counted in DOM.

### 3.3 Tabular by construction

Every figure sets in the mono face — tabular for free, no reflow
when `9→10`, `99→100`. The three figure tokens (`mobileCounter`,
`mobileFigure`, `mobileLedger`) are asserted mono at gate time.
Platform-sans figures are banned except inside long reading text.

## 4. The color law (carried — the matrix recomputes identical)

### 4.1 The two rooms

| Slot | Light (THE PRINTED CARD) | Dark (THE UNLIT BOARD) |
|---|---|---|
| ground | `#F4F2EE` | `#161412` |
| groundDeep | `#EAE7E1` | `#100F0D` |
| card (= ground + rule) | `#F4F2EE` | `#161412` |
| cardAlt (sheets, inputs) | `#ECE9E4` | `#1E1B18` |
| text (ink/chalk) | `#1B1916` | `#EDEAE4` |
| textSecondary | `#4C4841` | `#C6C1B8` |
| textMuted | `#6B665D` | `#978F85` |
| textTertiary (decor only) | `#9B958A` | `#6E675E` |
| red (fill / text / on-fill) | `#BE2B20` / `#A8241B` / `#F9F1EC` | `#FF6B5E` / `#FF8577` / `#1A0E0C` |
| verb fill / label | `#1B1916` / `#F4F2EE` | `#EDEAE4` / `#161412` |

Both palettes stay WARM-neutral — every pair below passes on
computation, and warmth remains the material signature the owner
drifted toward. The wire (`colors.focus.*`, mode-independent
interrupt register for the chit and the curtain) keeps its
near-black plate.

### 4.2 The zone ramp (`colors.*.meter`)

Unchanged — the zone ramp is DATA ENCODING (the gym's geography),
not identity: barbell oxide / dumbbell brass / cable blue / machine
green / bodyweight violet / steel. All pass ≥3:1 graphical on both
grounds. It colors the library's zone lines and the swap bench's
ranks only.

### 4.3 The computed contrast matrix (recomputed from `theme.ts` hexes at gate + probe time)

**Light — text on surfaces (AA ≥4.5):**

| Token | ground `#F4F2EE` | cardAlt `#ECE9E4` |
|---|---|---|
| ink `#1B1916` | 15.69 | 14.49 |
| secondary `#4C4841` | 8.13 | 7.51 |
| muted `#6B665D` | 5.10 | 4.71 |
| redText `#A8241B` | 6.40 | 5.91 |

onRed `#F9F1EC` on red fill `#BE2B20`: **5.29** ✓ · verb label on
ink verb: **15.69** ✓ · status as text on ground: 5.79 / 5.51 /
5.85 / 5.27 ✓ · zones as graphical (≥3:1): 5.88 / 4.43 / 5.89 /
5.73 / 5.97 / 3.35 ✓

**Dark — text on surfaces:**

| Token | ground `#161412` | cardAlt `#1E1B18` |
|---|---|---|
| chalk `#EDEAE4` | 15.30 | 14.28 |
| secondary `#C6C1B8` | 10.26 | 9.57 |
| muted `#978F85` | 5.76 | 5.37 |
| redText `#FF8577` | 7.76 | 7.24 |

onRed on red fill: **6.76** ✓ · verb label on chalk verb: **15.30**
✓ · status on ground: 8.72 / 9.66 / 7.05 / 7.88 ✓ · zones
graphical: 5.32 / 9.46 / 6.83 / 7.41 / 6.91 / 8.09 ✓

The demotion colors are IN the matrix: a demoted figure (muted,
400) still clears 4.5:1 as content — demotion is hierarchy, never
illegibility.

### 4.4 The unit law (unchanged)

`users.weight_unit` is a DISPLAY preference: storage stays kg,
conversion at read via `utils/weight.ts`, steppers step 2.5 kg /
5 lb, the Floor's armed values live in display units and cross into
kg at `addSetToDraft`. Numerals never convert behind the figure.

### 4.5 Red's three appearances (tightened)

(1) The RECORD mark — PR figures, the streak number, the record
week's figure, the bests' figures; (2) links and selection; (3) the
LIVE pulse — the rest clock while it runs, the LIVE ticker, today
in the grid. The armed expression is ink (red is not an edit
state); the verb is ink; furniture is ink or muted. The incumbent's
two furniture-red borrowings (home's window whisper, the 404) die
here.

## 5. The material law — surface, shapes, spacing

- **Shapes: radius 0 everywhere** (the square cut carries over). No
  pills, no machined corners — a corner radius is spent decoration.
- **Elevation: none.** Zero shadows; the logger docks under the
  screen's one 2px rule; portals keep the sheet's dim scrim.
- **Spacing scale:** {4, 8, 12, 16, 24, 32, 48}. Gutter 20. Block
  gap 32 between major sections. Statement halo: 24 clear below.
- **The ruled row** (the register line, re-composed): name left,
  right-aligned mono figure, one shared baseline, air between (figure
  never truncates or yields space; an optional setup name wraps on a
  second line below the movement name via `RegisterLine` `sublabel`,
  never inline before it — amended 2026-12-12, owner decision). The
  leader dots are deleted. Rows rule themselves with hairlines only
  where the budget allows; a list's own air is the default.
- **Element budgets (probe-enforced):** ≤1 statement, ≤3 text sizes
  (+ the counter where assigned), ≤3 text inks, ≤3 hairlines + one
  2px rule, interactives ≤9 per screen (Floor ≤12; a repeated-row
  affordance — ledger removes, board rows — counts once per family,
  not once per row).

## 6. Motion — THE STILL SYSTEM + the re-weight

| Id | Name | What | Trigger | Law |
|---|---|---|---|---|
| S1 | THE CURTAIN | the shell's ink route curtain | navigation | shell machinery, unchanged; reduced-motion → instant |
| S2 | THE PRESS | opacity dips on touch — `PRESS_DIP` (0.6) for furniture and rows, `PRESS_DIP_PLATE` (0.85) for filled ink plates (the verb, the ticker); authored in `constants/interval.ts`, gate-scanned (pass 14A) | press | instant in/out; no scale, no color shift |
| S3 | THE SHEET | portal sheets slide | open/close | transform only; reduced-motion → fade/instant |
| — | **THE RE-WEIGHT** | the counter rank exchanges clock ↔ expression | LOG · settle | a REPAINT, not a motion: no transform, no animation, no transition; both states fully tappable at frame 1 |

That is the whole table. Content never animates: values swap,
ledgers prepend, the clock and rest tick by repaint, and the
re-weight is the same law spent at the two moments the question
changes. Probe: no content node's `transform` differs from `none`
across a log, a settle, and a clock tick; no `Animation` import
outside curtain/sheet machinery.

**Amendment (owner, 2026-12-26): the plate pair loop.** The two-frame
exercise plate (frame A the start, frame B the finish) crossfades
A to B and back: opacity only, the `plateB` keyframes on web and an
Animated opacity on native, one tap holds a frame (shared/exercises/
plateLoop.ts). It runs in the Floor's HOW-TO and on the exercise page's
plate, which previously printed the two frames side by side and made
each too small. This is the one sanctioned content animation; the
transform bar and every other law above still hold.

## 7. The rest instrument (behavior kept, rank corrected)

Hypertrophy lives on rest intervals. The behavior is pinned: starts
at LOG, default 90 s (persisted, the Settings row), ±15 steppers,
tap to dismiss, auto-settle at 0, per-exercise memory (a ±15 tune
becomes that station's default), settle haptic. THE INTERVAL
corrects only its RANK:

- **While rest runs:** the clock reads `1:30` at THE COUNTER (72,
  red — the live pulse), the ±15 steppers flanking it, the figure
  itself the dismiss target. The armed expression demotes to the
  statement rank (36 mono, muted — both fields; the armed field at
  500 keeps its 2px rule against the unarmed 400, so the steppers'
  target is never in doubt). LOG SET stays full-width ink: logging
  early is always one tap.
- **At settle:** the haptic fires, NEXT brightens, the expression
  re-weights to the counter (72, ink, armed 700 / unarmed 400
  muted), and the rest collapses to the quiet row (`REST 0:00`
  muted, tap to clear).
- Nothing joins the schema; the readout never moves — it re-weights.

## 8. The per-screen map

Vocabulary carried over (function names, not taste): the **Floor**
= the live session; the **Desk** = reference pages; the **ticker**
= the Desk's live-session strip. Routes are the contract — every
screen keeps its route, data flow, and test surface; only the
presentation rebuilds.

### `/` home — THE CONCIERGE
Question: "what am I walking into today?" Focal: the day's TITLE
(statement, sentence case) under the window whisper (AM/PM, printed
caps, MUTED — furniture never red). Second: THE PRESCRIPTION — the
day's plan as ruled rows (name left, `prefill × rep-range` figure
right; no load history → the range alone, muted), a size line
(`N STATIONS · N–N SETS`) above the screen's one 2px rule. Quiet:
the START verb (ink, 56), THE WEEK LINE (the current week as seven
printed columns — session counts, '·' for past days off, today in
red, the future blank; one tap → THE LEDGER), three jump rows
(Program / Library / Progress — the streak figure lives on
Progress), recent sessions as mono lines. Session live: the ticker
pins under the folio (mode-following, behavior unchanged).

### `/split-selection` — THE SELECTOR
Question: "which edition?" Focal: the picked day's title restating
with every pick. Second: the seven-day rail (printed day numerals;
the pick inverts to the ink plate — inversion is selection) and the
AM/PM two-way switch (same inversion). Quiet: the archetype
segmented control, the plan preview as ruled rows, GO (ink verb).
490px: GO reachable at SE.

### `/workout-detail` (none) — THE FLOOR (the flagship)
Question mid-set: the CURRENT one — the load or the clock (§7).
Top→bottom: chromeless header (‹ minimize · MAP · elapsed mono
clock · FINISH) → **THE SESSION BOARD** (hairline + rows ONLY — the
title-row toggle is deleted, MAP is the board's one toggle; every
station a ruled row, the done-count figure right-aligned; the
current row is the only bold-ink row; rows with no sets yet carry
no figure) → THE STATION (name statement, `SETUP: <label>` or `+ SETUP`,
`PLAN …` and `LAST …` from `buildStationCopy` — naming `REPS` or
`WEIGHT` + unit, `NEXT TIME …` after a verdict — the count figure,
SWAP/REMOVE furniture) → THE LEDGER (done sets as ruled rows: ordinal
left, `62.5 × 8` right, remove per row) → NEXT-STATION whisper → docked
**THE LOGGER** (pillars 5 + 7): the live figure at 72 (digits only,
load-basis caption `lb` / `lb per side` / `kg` / `kg per side` beneath)
— the armed expression in work, the rest clock in rest — one shared
stepper pair beneath, LOG SET (ink verb 56, full width). Per-setup
defaults (`resolveDefaultSetup` + `derivePlan`), setup switching (in
place at 0 sets, new station block at ≥1 set), carry-forward prefill,
swap bench, add-from-library, notes + FINISH sheet (amended 2026-12-12,
owner decision).

### `/workout-detail?id=` — THE RECEIPT
Question: "what was that?" Focal: tonnage as THE LIVE FIGURE'S Desk
case — mono 72 in ink (a receipt is settled fact, not record — no
red), unit riding at the whisper scale. Second: the fact whisper
(date · D# · window · counts) as one mono line. Quiet:
per-exercise ledgers as ruled rows + setup label and basis caption
(record marks compare `totalLoadKg` per setup), the note, CONTINUE THE
DAY (the day continues as a NEW block SEEDED with this session's
stations — names + setup (`setupLabel` + `loadBasis`) carry, the Rx
recovers, set rows start fresh; the settled block never reopens — its
history stays on its receipt), delete (two-step, arms by ink — pass
14A).

### `/program` — THE TIMETABLE
Question: "what's the program?" Focal: day 1's title (statement;
later chapters subheads, era names as whispers). Chapters
air-separated; slots as ruled rows (name left, Rx figure right, setup
sublabel beneath when authored or pinned); a standing substitution
reads in red Rx (the live edit). Plan-time SWAP, Rx edit, and setup
pin (`SetupPinSheet`, `null` pins plain — 2026-12-12, owner decision)
ride the bench.

### `/exercise-database` — THE DIRECTORY
Question: "find a lift." Focal: the search field (statement scale,
one hairline beneath — the page's spent rule). Second: ZONE LINES —
sticky zone heads in zone-hued furniture caps. Quiet:
recently-logged first when unfiltered; rows as ruled rows (name ·
last figure); muscle filter chips square-cut; the adder one tap
open during a live session.

### `/exercise-detail?slug=` — THE SPEC SHEET
Question: "what is this lift?" Focal: the NAME (statement). Second:
the number to beat — per-setup top set as the ruled row (weight × reps
figures + its date, comparing `totalLoadKg`) under its whisper. Quiet:
the per-setup trajectory's trend line leading, instructions as one
reading block (18), the muscle measure as two text lines, equipment
whisper, ADD TO SESSION (ink verb) when a draft is live.

### `/progression` — THE RECORDS
Question: "how strong, how consistent?" Focal: the streak NUMBER —
mono 72 in red (the record mark IS the live figure here). Second:
THE BESTS — the five best lifts per setup (comparing `totalLoadKg`,
setup label on its own wrapping line under the movement name so the
date-leading facts line never breaks inside a date). Quiet: totals as
one mono line; the per-setup PR timeline as ruled rows; the analytics
link.

### `/analytics` — THE LEDGER
Question: "how regular — and how is it trending?" Focal: the count
(mono 72 — "sessions · last N days" beneath). Second: THE SHARE
(the donut + its legend — the legend IS the census), THE
PROGRESSION (the top lifts' top-set lines, one graph each), THE
ENGINE (weekly volume — the macro line), THE REGISTER GRID (the
lifetime calendar as type: day cells as mono 12 set counts, '·'
rest days, today in red, seven columns). Quiet: weekly rows (the
record week's figure in red), the cardio row, THE BALANCE, THE
BODY (the weigh-in line — ≥2 points or nothing), the range pick.

### `/settings` — THE PANEL
Question: "how is it set?" Focal: the current theme word restating
with each pick (statement). Quiet: theme segmented (ink-invert),
the rest-interval row (mono figures, ±15), rest-day marks, weight
unit, install/version rows, YOUR SETUPS (rename and merge setups —
the sole relabel carve-out, 2026-12-12 owner decision), SIGN OUT (the
one verb; the destructive tail keeps its scroll-as-protection).
Dev showcase link stays.

### `/login` `/register` `/forgot-password` — THE GATE
Question: the action sentence. Focal: "Sign in." / "Create
account." / "Reset." (statement). Plain field on the ground, form
open on it, links in red, verb ink-filled. Same folio masthead as
home.

### `+not-found` — THE DEAD END
Focal: "404" as the live figure's last case — mono 72 in INK (the
incumbent's red 404 broke the red law; a dead end is neither record
nor live). One line of copy, one way back.

### THE MUSIC SURFACE — REMOVED (2027-01, the owner's call; unchanged)

## 9. What this thesis keeps, kills, or reworks

**Kept on its own argument:** the armed-set store model; stack-from-
home + the ticker; one-statement-per-screen + the budget method;
caps-furniture / sentence-case content; the ink dialect; the
harmonic ramp {12,18,36,72} with LH+6; the two faces; the warm
grounds + the full computed matrix; the square cut; zero shadows;
the still system; one-tap pre-armed logging with carry-forward; the
rest countdown BEHAVIOR; the zone ramp; the wire; the 490px law,
the 44px floor, the desktop column.

**Killed:** the leader dots (texture without information); the
Floor board's title-row toggle (two toggles for one action — MAP is
the toggle); the MAP chip's ▲/▼ glyphs (the word + label carry it);
the home whisper's red and the 404's red (furniture never red); the
13px grid character (a ramp violation — the grid re-ranks to 12);
the receipt's 36px tonnage (under-ranked — promoted to the
counter).

**Reworked:** the logger (ONE static expression → a two-state live
figure: clock at the counter while rest runs, expression at settle,
the demotion ladder between); the armed mark (a 2px rule alone →
rule + weight/ink demotion of the unarmed field — three countable
signals); the register line (name · dots · figure → name · air ·
figure); the Floor board (title row + rows → hairline + rows); the
rest readout (a quiet row → the counter while running); analytics'
balance line (computed → rendered); the receipt head (36 → 72).

## 10. The measurement spec — assertions are my eyes

1. **Contrast:** the §4.3 matrix recomputed from `theme.ts` hexes at
   gate time (`scripts/verify-design.ts`) and probe time; any pair
   below its bar fails.
2. **The ramp + the call-site law:** every `typography` token's
   size ∈ {12, 18, 36, 72} and divides 72; LH = size + 6; NO
   `fontSize:` literal outside the ramp anywhere in `app/` or
   `components/` (gate-scanned); tracking per rank exact (counter
   −1.5, statement −0.5, row 0, furniture +0.8); the three figure
   tokens assert the mono face; statement/second = 2.0.
3. **Computed-style probes** (WebKit, per screen, both modes):
   face/size/weight/tracking/color of every named token's key
   nodes — statements Space Grotesk 36/700/−0.5, live figures
   Martian 72/700/−1.5, furniture CAPS 12/+0.8 mono, figures mono
   tabular; `document.fonts.check` proves the faces landed.
4. **THE TWO-STATE PROBE (the flagship):** after LOG, the rest
   readout node's computed fontSize = 72 and its color = redText;
   the expression's figures demote (36, muted); the steppers still
   step; LOG still commits. At settle, the expression re-weights to
   72/700/ink and the readout mutes. Across both exchanges no
   content node's `transform` differs from `none`.
5. **THE ARMED LADDER:** exactly one `armed-field-mark`, and the
   ladder is countable in both logger states — WORK: armed 700 /
   full ink vs unarmed 400 / muted at the counter; REST: the whole
   expression demoted to muted at the statement rank with the armed
   field 500 + the rule against the unarmed 400.
6. **Geometry:** every interactive box ≥44px; the primary verb
   fully visible at 390×667 AND 390×844 (rest state included on
   the Floor); desktop 1280×800 — nothing straddles the centered
   420px column; statement halo ≥24; register figures right-align
   within 1px of the column's figure edge.
7. **The still law:** across a stepper change, a log, a settle, and
   a clock tick, no content node's computed `transform` differs
   from `none`; no `Animation` import outside curtain/sheet
   machinery.
8. **The one-field law + the count law + the rest instrument**
   (carried probes, unchanged bars).
9. **Budgets:** per-route caps (§5) counted in DOM — sizes, inks,
   hairlines, interactives.
10. **Red discipline:** with no record, no link state, and no live
    state on screen, zero pixels of red (cluster probe) — home's
    head and the 404 now pass it; the verb never red.
11. **THE SIGHT AMENDMENT's assertions (revision 2027-02):** no
    figure node reads `…` (scrollWidth ≤ clientWidth on every
    figure/figureTestID node, both modes, all walked screens); the
    counter tokens ride `fonts.monoCondensed` and its advance is
    measurably narrower than `fonts.mono` at 72; exactly one
    full-ink row on the session board; red text nodes ≤3 per screen;
    action-footer background = the page scroller's painted ground;
    sheet panel radii = 0; the focused search input's
    `outline-style` is not `auto` (WebKit's UA ring ignores width
    kills); verb labels print caps; the receipt's fact line joins no
    empty segment; the re-weight runs BOTH directions (clock owns at
    LOG, expression re-owns at settle); the SE height budget stays
    green with the rest dock in its rest state.

## 0. Not design territory (restated)

The data spine (raw-fact tables, immutable history with the 2026-12-12
Settings relabel carve-out, computed-at-read, per-setup memory —
`setup_label` + `load_basis` replacing tags on 2026-12-12 by owner
decision — the program in TS, kg storage), the route
contract, the auth guard, PWA plumbing (the mirror trio), the
accessibility floor, the 13 audits, the 490px law, and the shell
sync (arqavellum keeps its own values; structure ports both ways —
any kit fix lands in the shell domain-neutrally in the same
window).
