# Change Log

## Unreleased

### Features

- Add a **mutation** annotation type. Annotations whose values are all mutations of the form `A82V` or `GP:A82V` (ancestral state, site, descendant state, with an optional gene prefix) are detected automatically, as single values or as lists.
  - Mutations are ordered by gene, then site (as a number), then ancestral state, then descendant state, in legends and anywhere else their values are listed.
  - They are marked as branch annotations automatically, and can be shown as Branch Labels and Branch Shapes (one shape per mutation).
  - Branch Shapes gain *Mutations (Rectangle)* and *Mutations (Ellipse)* options when the tree has mutation annotations. A **Mutations** selector then chooses the annotation, which sets the number of shapes and, by default, their colour. Shape rows 2–4 work the same way.
  - The colour settings for a mutation annotation have an **Apply to** option: colour by the whole mutation, the gene, the ancestral state, the descendant state, the state change (each observed ancestral→descendant pair), the site (as discrete categories or on a continuous gradient), or the number of times the mutation occurs in the tree (likewise discrete or continuous). Legends list the chosen part.
  - Clicking a category in the legend of a mutation annotation selects every branch with a matching mutation: internal nodes are highlighted and tips are selected. The category is whatever the legend is showing (whole mutation, gene, state, state change or site).
  - Holding Alt/Option while hovering over a mutation shape shows a pop-up with the mutation's gene, site, state change, the branch it is on and how many times it occurs in the tree, with the palette colour shown against the part being coloured.
  - Holding Alt/Option while hovering over a legend shows a pop-up about the annotation and the entry under the pointer: for a category, its colour and how many tips (and internal nodes) have it; for a mutation legend, the gene, site and state change, or the number of mutations and branches in the category; for a continuous legend, the value and colour at the pointer and the range.
  - Mutation focus: clicking a mutation shape, or a category in a mutation legend, keeps the palette colour on the shapes in that category and draws the rest in the User Colour. Cmd/Ctrl-click adds or removes categories; clicking anywhere else on the tree clears it.
  - Delimited text such as `A82V;T12I` in an imported CSV column is read as a list of mutations.
  - Rerooting reverses the mutations on branches whose direction changes (`A82V` becomes `V82A`), and keeps the mutations on the old root branch.
  - Filters using `=`, `!=`, *in* and *not in* now match individual elements of list annotations.
- Collapsed clades can be drawn as a circle, a square or an equilateral triangle as well as the existing clade triangle (**Shape** in the Collapsed Clades section). The shape is centred at the position of the clade's latest (most divergent) tip, its earliest tip or the midpoint between them (**Position**), and sized by its number of tips: **Max size** sets the width for the largest collapsed clade and **Size by** makes either the area or the radius proportional to the tip count. No node shape is drawn at the root of a clade collapsed to one of these shapes, and the hover and selection markers are drawn on the shape itself. SVG export matches.
- A **Spacing** control for circle, square and triangle collapsed clades sets the vertical space each is given: from a single tip's worth (0%) to enough that neighbouring shapes do not overlap when the tree is fitted to the window (100%).
- Collapsed clade shapes have their own **Halo** width and **Halo col.** colour controls, saved with the theme like the tip and node shape halos; previously they followed the tip shape halo. The halo is now included in SVG export.
- **Collapse by** in the Collapsed Clades section collapses every clade whose tips all share the same value of a chosen discrete annotation. Clades collapsed by hand are kept, and remain when the option is turned off.
- Clicking a collapsed clade selects all the tips hidden inside it, so the clade's node becomes the selected (MRCA) node: the selection count shows the number of tips, the tips are selected in the root-to-tip plot, and node commands such as Highlight apply to the clade. Cmd/Ctrl-click adds or removes its tips from the selection.
- **Embedding API**: `applySettings` now accepts any saved setting, not only a fixed subset.
- Add tree styles, chosen with a new **Style** control in the Tree panel. The first alternative to the rectangular tree is **McCrone-Sigmoid** (after JT McCrone's SARS-CoV-2 tree rendering), for time trees with posterior support: poorly supported nodes are merged into filled clade shapes, with tips and nested supported clades drawn inside on fading branches. The support annotation and threshold are adjustable. Supported in SVG and PNG export.
- The web app now asks for confirmation before the browser window is closed or reloaded while a tree is loaded, since the tree and any changes made to it would be lost. Embedded viewers and the desktop app are unaffected.

### Fixes

- **Reset Settings** now also resets the branch label position, and leaves the branch shape halo colour at the theme's value instead of a fixed dark colour, so a reset matches a fresh session.
- **Reset Settings** now also turns off tip labels 2–4 and resets their layout.
- **Reset Settings** no longer switches off animations (branch sort, reroot, intro) until the page is reloaded.
- **A new session starts from the documented defaults** (`config.js`), so it matches Reset Settings. Previously some controls started at their first option instead: the axis was off (now forward), axis and root-to-tip tick labels were "component" (now partial / off), clade highlight edges were at the root and tips (now outlined), and the root-to-tip plot had grid lines on, the x origin at the data and no residual band (now off, root, shown).
- **Theme selector** now shows the theme in use when the app starts, and keeps the chosen theme after a reload. It used to show "Custom" every time, which also meant the chosen theme was replaced by the default on the next reload.
- **Reset Settings** now also resets the collapsed clade settings (shape, position, size-by, max size, span, spacing, opacity), the branch label decimal places, and turns node bars off.
- **Settings reference** (`settings-object-reference.md`) and the URL-builder page now list every setting and all eight built-in themes; both are generated from the code (`npm run docs:settings`) so they stay in step with it.
- **Branch shape width** is now kept when the page is reloaded and when settings are read from a tree file; it used to jump to the maximum width.
- The value shown beside a slider now always matches the slider's actual setting after a theme or saved settings are applied (the node bar fill opacity showed 0.22 while the slider was at 0.2).
- A user theme's default clade highlight colour is now applied; previously it was ignored.
- Changing the main typeface no longer clears the style chosen for labels, legend or axes that have their own typeface; only those following the main typeface are updated (and branch labels now are too).
- The theme selector now switches to *Custom* whenever a setting that belongs to a theme is changed, and only then. Some theme settings (node bar width and opacities, clade highlight and collapsed clade strokes, most root-to-tip styling) did not, and some non-theme settings did.
- Unquoted annotation values containing a colon (e.g. `[&mutations={GP:A82V}]`) are now read correctly from Newick and NEXUS files.
- Legend selectors now offer categorical list annotations as soon as a tree is loaded.
- The collapsed clade **Span** control is now a percentage: 0% gives every collapsed clade the height of a single tip and 100% gives each the height of the tips it contains. Changing it, or collapsing and expanding clades, no longer refits the view or alters the slider's range. It applies to clade triangles only and is hidden for the other shapes, which use **Spacing** instead.

### Internal / maintenance

- Add unit tests for mutation parsing, ordering, schema inference and rerooting to pearcore (`npm test` in `pearcore/`).
- Branch drawing now goes through pluggable style modules in `peartree/js/tree-styles/`, sharing one draw list between the canvas renderer and SVG export.

## v1.3.3

### Features

- List annotations now carry the type of their elements, shown as e.g. *List(Categorical)* in the annotation details, and get the palettes, colour scales and legends that match that type.
- Branch shapes can take their count from a list annotation, drawing one shape per value. When coloured by the same annotation each shape takes the colour of its own value, and Alt/Opt-hovering a shape shows that value.

### Fixes

- A new clade highlight now takes the colour selected in the toolbar and switches the highlight *Colour by* to *User Colour*, matching the paint tools. Previously it always used the default colour.
- Fix the clade highlight *Right edge* options: *At label left* now ends where the text of the clade's rightmost tip label begins, and *At label right* ends at the right edge of whichever of the clade's tip labels reaches furthest right. Both apply to SVG export as well.

## v1.3.2

### Fixes

- Fix clipping of tip labels and decorations at the top and bottom of trees when labels or branch decorations are visible.
- Improve compatibility for older macOS builds of the Tauri app by removing the runtime dependency on import-map-based frontend bootstrapping.
- Fix time-tree and rooted-state inference so trees only become time trees when supported by the data, while preserving rooted/unrooted state for rerooting and root warnings.
- Imported annotations so values only become numeric when every token is individually coercible, preserving labels such as `123/456` produced by iqtree as categorical strings.
- Fix SVG export so node and tip shapes honour the same annotation-derived palette logic as the on-screen renderer.

### Internal / maintenance

- Update the Tauri bundling and staging flow to use a bundled app entry for legacy WebKit compatibility.

## v1.3.1

### Fixes

- Fix dynamic padding issues in tree layout and rendering.
- Fix SVG export parity with the canvas renderer, including axis lines, padding, and layering issues.
- Fix node-shape filters incorrectly suppressing labels in exported SVG output.
- Fix padding so it accommodates node bars and other decorations without clipping labels.
- Improve the toolbar layout and minor UI polish.
- Fix browser link handling to open external links in the user’s browser.

### Internal / maintenance

- Add a large-tree transition threshold to disable animated transitions for very large tip counts.
- Improve SVG component layering and export behavior.
- Refresh help/manual links and related documentation entry points.

## v1.3.0

### Features

- Add branch line colouring by annotation (**Branches → Colour by**), including palette configuration support.
- Allow stacking multiple node bars / HPD intervals.
- Add KDE curve support for node bars (in addition to HPD intervals).
- Add special filter conditions via **Node** field: `is root`, `is not root`, `is tip`, `is internal`.
- Add support for Newick trees containing `[&R]` markers.
- Add status-bar messaging when tips are hidden.

### Fixes

- Fix loading of secondary/extra tip label selections.
- Fix RTT panel overlap with legend when pinned.
- Fix PNG export cropping.
- Fix time axis to span to limits of node bars.
- Fix axis overflow drawing issues that could clip labels.

### Internal / maintenance

- Unify canvas and SVG rendering paths so exported SVG output more closely matches on-screen visuals.
- Overhaul tree/decoration layout and padding solving, including improved handling of axis-label overhang.
- Clean up and regroup settings definitions for consistency with the side palette.

## v1.2.2

- Fixed issue with not loading secondary tip label choices
- Fixed issue with RTT panel obscuring legend when pinned
- Add per-annotation palette reverse flags, with a Reverse toggle in the Configure Palette dialog.
- Keep RTT selected points visually in sync with Selected Tips styles from Selection & Hover controls.

## v1.2.1

- Fixed an issue with exporting an SVG graphic of the entire tree

## v1.2.0

- Add per-legend spacing controls for stacked and side-by-side legends.
- Add per-legend decimal-place controls and Palette Configure buttons.
- Add a Help panel section-jump dropdown generated from markdown headings.

## v1.1.0

- Add axis range controls, including explicit range overrides.
- Add the RTT x-axis interval-range option.
- Add embed selection, visibility, and hover listener APIs, plus reverse selection linking helpers.
- Improve settings handling and config import/export consistency.
- Support loading filters from tree files and storing filter settings as objects.
- Preserve hidden-node state and add optional embed borders / rounded-corner cropping.
- Copy trees and taxon labels to the clipboard.
- Paste trees into an empty page or window.
- Choose which tip and node labels are used in exports.
- Add multiple fields to tip labels.
- Show branch shapes for events on a branch.

## v1.0.0

- First full release.
