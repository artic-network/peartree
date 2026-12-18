# PearTree Settings Object Reference

Reference for the settings keys accepted in the `settings` object (URL `settings=`, `configUrl.settings`, `PearTreeEmbed.embed({ settings })` and `applySettings()`).

This file is generated from the code by `npm run docs:settings`. Do not edit it by hand.

| Key | Allowed values | Default | Description |
|---|---|---|---|
| `animationTipThreshold` | integer >= 0 (0 = no limit) | `20000` | Intro and reorder animations are skipped above this many visible tips. |
| `axisColor` | CSS colour string | `#4b4b49` | Axis lines and tick label colour |
| `axisDateAnnotation` | '' \| <annotation-key> | `""` | Calibrate the axis to calendar dates using the selected annotation |
| `axisDateFormat` | 'yyyy-MM-dd' \| 'yyyy-MMM-dd' \| 'dd MMM yyyy' \| 'dd MMMM yyyy' \| 'MMM dd, yyyy' \| 'MMMM dd, yyyy' \| 'MMM-dd-yyyy' | `yyyy-MM-dd` | Date format for time-calibrated axis labels |
| `axisFontSize` | number (6..48, step undefined) | `9` | Font size of axis tick labels |
| `axisLineWidth` | number (0.5..4, step 0.5) | `1` | Axis line width in screen pixels |
| `axisMajorInterval` | 'auto' \| 'millennia' \| 'centuries' \| 'decades' \| 'years' \| 'quarters' \| 'months' \| 'weeks' \| 'days' | `auto` | Spacing between major labelled axis ticks |
| `axisMajorLabelFormat` | 'component' \| 'partial' \| 'full' \| 'off' | `partial` | Label format for major axis ticks |
| `axisMinorInterval` | 'off' \| an interval finer than axisMajorInterval | `off` | Spacing between minor unlabelled axis ticks |
| `axisMinorLabelFormat` | 'component' \| 'partial' \| 'full' \| 'off' | `off` | Label format for minor axis ticks |
| `axisShow` | 'off' \| 'forward' \| 'reverse' \| 'time' | `forward` | Show a scale axis; choose direction or time-calibrated mode |
| `axisTypefaceKey` | '' \| 'Monospace' \| 'Sans-serif' \| 'Serif' \| 'Courier New' \| 'Helvetica' \| 'Helvetica Neue' \| 'Georgia' \| 'Times New Roman' \| 'System UI' \| 'Menlo' | `""` | Typeface for axis tick labels |
| `axisTypefaceStyle` | a style of the typeface, or '' for the typeface's default | `""` | Font style for axis tick labels |
| `baseTheme` | Built-in theme name | `Monochrome` | Theme that supplies any setting a sparse theme leaves out. |
| `branchColor` | CSS colour string | `#333231` | Branch line colour |
| `branchColourBy` | '' \| 'user_colour' \| <annotation-key> | `user_colour` | Colour branches by an annotation attribute |
| `branchLabelAnnotation` | '' \| <annotation-key> | `""` | Show labels at the midpoint of each branch; choose which annotation to display |
| `branchLabelColor` | CSS colour string | `#aaaaaa` | Branch label text colour |
| `branchLabelColourBy` | '' \| 'user_colour' \| <annotation-key> | `""` | Colour branch labels by an annotation attribute |
| `branchLabelDecimalPlaces` | '' \| '0' \| '1' \| '2' \| '3' \| '4' \| '5' \| '6' | `""` | Decimal places for numeric branch labels |
| `branchLabelFontSize` | number (6..48, step undefined) | `9` | Font size of branch labels |
| `branchLabelPosition` | 'above' \| 'below' | `above` | Position of branch labels relative to the branch midpoint |
| `branchLabelsFilter` | filter id, or null for none | `null` | Only draw branch labels on nodes that pass this filter |
| `branchLabelSpacing` | number (0..20, step 1) | `4` | Vertical offset of branch labels from the branch midpoint |
| `branchLabelTypefaceKey` | '' \| 'Monospace' \| 'Sans-serif' \| 'Serif' \| 'Courier New' \| 'Helvetica' \| 'Helvetica Neue' \| 'Georgia' \| 'Times New Roman' \| 'System UI' \| 'Menlo' | `""` | Typeface for branch labels |
| `branchLabelTypefaceStyle` | a style of the typeface, or '' for the typeface's default | `""` | Font style for branch labels |
| `branchShape` | 'off' \| 'rectangle' \| 'ellipse' \| 'mutation-rectangle' \| 'mutation-ellipse' | `off` | Shape drawn along each branch |
| `branchShape2Color` | CSS colour string | `#aaaaaa` | Fill colour for branch shape group 2 |
| `branchShape3Color` | CSS colour string | `#aaaaaa` | Fill colour for branch shape group 3 |
| `branchShape4Color` | CSS colour string | `#aaaaaa` | Fill colour for branch shape group 4 |
| `branchShapeAlign` | 'center' \| 'left' \| 'right' | `center` | Horizontal alignment of shape groups along the branch |
| `branchShapeColor` | CSS colour string | `#aaaaaa` | Fill colour of branch shapes |
| `branchShapeColourBy` | '' \| 'user_colour' \| <annotation-key> | `user_colour` | Colour branch shapes by an annotation attribute |
| `branchShapeCountBy` | '' \| <annotation-key> | `""` | Integer annotation or array of discrete values controlling shapes per branch |
| `branchShapeHalo` | number (0..8, step 1) | `0` | Halo width around branch shapes in pixels |
| `branchShapeHaloColor` | CSS colour string | `#02292e` | Halo colour behind branch shapes |
| `branchShapeHeightPct` | number (1..100, step 1) | `50` | Shape height as a percentage of tip spacing |
| `branchShapesExtra` | array of 3: 'off' \| 'rectangle' \| 'ellipse' \| 'mutation-rectangle' \| 'mutation-ellipse' | `["off","off","off"]` | Additional branch shape group 2 (one value per extra set) |
| `branchShapesExtraColors` | array of 3: CSS colour string | `["#aaaaaa","#aaaaaa","#aaaaaa"]` | Fill colour for branch shape group 2 (one value per extra set) |
| `branchShapesExtraColourBys` | array of 3: '' \| 'user_colour' \| <annotation-key> | `["user_colour","user_colour","user_colour"]` | Colour branch shape group 2 by an annotation attribute (one value per extra set) |
| `branchShapesExtraCountBys` | array of 3: '' \| <annotation-key> | `["","",""]` | Integer annotation key controlling number of shapes in group 2 (0–99) (one value per extra set) |
| `branchShapesFilter` | filter id, or null for none | `null` | Only draw branch shapes on branches that pass this filter |
| `branchShapeSpacing` | number (0..30, step 1) | `3` | Gap between shapes and branch-edge padding in pixels |
| `branchShapeWidth` | number (0.05..5) | `1` | Shape width as a multiple of shape height (non-linear scale, 1.0 at midpoint) |
| `branchWidth` | number (0.5..8, step 0.5) | `1.5` | Branch line thickness in screen pixels |
| `canvasBgColor` | CSS colour string | `#ebe8e2` | Canvas background colour |
| `cladeHighlightColour` | CSS colour string | `#ffaa00` | Colour of a clade highlight that has no colour of its own. |
| `cladeHighlightFillOpacity` | number (0..1, step 0.05) | `0.15` | Opacity of the clade highlight fill |
| `cladeHighlightLeftEdge` | 'atRoot' \| 'outlineNodes' | `outlineNodes` | Shape of the left edge of clade highlight boxes |
| `cladeHighlightPadding` | number (0..40, step 1) | `4` | Padding around each highlighted clade in pixels |
| `cladeHighlightRadius` | number (0..24, step 1) | `4` | Corner rounding radius of the highlight rectangle |
| `cladeHighlightRightEdge` | 'atTips' \| 'atLabels' \| 'atLabelsRight' \| 'outlineTips' | `outlineTips` | Extent of the right edge of clade highlight boxes |
| `cladeHighlightStrokeOpacity` | number (0..1, step 0.05) | `0.7` | Opacity of the clade highlight border |
| `cladeHighlightStrokeWidth` | number (0..6, step 0.5) | `1` | Border line width of clade highlights |
| `collapsedCladeBgColor` | CSS colour string | `#4b4b49` | Halo colour behind each collapsed clade shape |
| `collapsedCladeFontSize` | number (6..48, step 1) | `11` | Font size of the collapsed clade label |
| `collapsedCladeHaloSize` | number (0..8, step undefined) | `1` | Background halo width around each collapsed clade shape |
| `collapsedCladeMaxSize` | number (6..120, step 1) | `30` | Width in pixels of the shape for the collapsed clade with the most tips |
| `collapsedCladeOpacity` | number (0..1, step 0.05) | `0.25` | Fill opacity of collapsed clade shapes |
| `collapsedCladePosition` | 'latest' \| 'earliest' \| 'midpoint' | `latest` | Horizontal position of the shape: at the clade's latest (most divergent) tip, its earliest (least divergent) tip, or midway between them |
| `collapsedCladeShape` | 'triangle' \| 'circle' \| 'square' \| 'equilateral' | `triangle` | Shape used to draw collapsed clades. Circles, squares and triangles are centred at the position of the clade's most divergent tip and sized by the number of tips |
| `collapsedCladeSizeBy` | 'area' \| 'radius' | `area` | Whether the area or the radius (width) of the shape is proportional to the number of tips in the clade |
| `collapsedCladeSpacingPct` | number (0..100, step 1) | `0` | Vertical space given to each collapsed clade shape, from the space of a single tip (0%) to enough that neighbouring shapes do not overlap when the tree is fitted to the window (100%) |
| `collapsedCladeSpanPct` | number (0..100, step 1) | `10` | Vertical space each clade triangle takes, from a single tip row (0%) to one row for every tip in the clade (100%) |
| `collapsedCladeStrokeOpacity` | number (0..1, step 0.05) | `0.7` | Stroke opacity of collapsed clade shape outline |
| `collapsedCladeStrokeWidth` | number (0..6, step 0.5) | `1` | Stroke width of collapsed clade shape outline |
| `collapsedCladeTypefaceKey` | '' \| 'Monospace' \| 'Sans-serif' \| 'Serif' \| 'Courier New' \| 'Helvetica' \| 'Helvetica Neue' \| 'Georgia' \| 'Times New Roman' \| 'System UI' \| 'Menlo' | `""` | Typeface for collapsed clade labels |
| `collapsedCladeTypefaceStyle` | a style of the typeface, or '' for the typeface's default | `""` | Font style for collapsed clade labels |
| `dataTableOpen` | true \| false | `false` | Open the Data Table panel on load. |
| `dataTablePinned` | true \| false | `false` | Dock the Data Table panel. |
| `defaultTheme` | Built-in or user theme name | `ARTIC` | Theme applied by Reset Settings. |
| `disableAnimations` | true \| false | `false` | Switch off all animated transitions. |
| `elbowRadius` | number (0..20, step 1) | `2` | Rounded corner radius on branch elbows |
| `introAnimation` | 'x-then-y' \| 'y-then-x' \| 'simultaneous' \| 'from-bottom' \| 'from-top' \| 'none' | `x-then-y` | Animation played when a tree is first drawn. |
| `labelColourBy` | '' \| 'user_colour' \| <annotation-key> | `""` | Colour tip labels by an annotation attribute |
| `legend2Position` | 'right' \| 'below' | `right` | Position of the second legend relative to the first |
| `legend3Position` | 'right' \| 'below' | `right` | Position of the third legend |
| `legend4Position` | 'right' \| 'below' | `right` | Position of the fourth legend |
| `legendAnnotation` | '' \| <annotation-key> | `""` | Choose an annotation to display as a colour legend |
| `legendAnnotation2` | '' \| <annotation-key> | `""` | Choose a second annotation legend |
| `legendAnnotation3` | '' \| <annotation-key> | `""` | Choose a third annotation legend |
| `legendAnnotation4` | '' \| <annotation-key> | `""` | Choose a fourth annotation legend |
| `legendDecimalPlaces` | '' \| '0' \| '1' \| '2' \| '3' \| '4' \| '5' \| '6' | `null` | Decimal places for numeric legend labels |
| `legendDecimalPlaces2` | '' \| '0' \| '1' \| '2' \| '3' \| '4' \| '5' \| '6' | `null` | Decimal places for numeric legend labels |
| `legendDecimalPlaces3` | '' \| '0' \| '1' \| '2' \| '3' \| '4' \| '5' \| '6' | `null` | Decimal places for numeric legend labels |
| `legendDecimalPlaces4` | '' \| '0' \| '1' \| '2' \| '3' \| '4' \| '5' \| '6' | `null` | Decimal places for numeric legend labels |
| `legendFontSize` | number (6..48, step undefined) | `11` | Font size of legend text |
| `legendHeightPct` | number (10..100, step 5) | `100` | Height of the primary legend as a percentage of canvas height |
| `legendHeightPct2` | number (10..100, step 5) | `50` | Height of the second legend as a percentage of canvas height |
| `legendHeightPct3` | number (10..100, step 5) | `50` | Height of the third legend as a percentage of canvas height |
| `legendHeightPct4` | number (10..100, step 5) | `50` | Height of the fourth legend as a percentage of canvas height |
| `legendSpacing` | number (0..50, step 1) | `0` | Spacing between stacked legend rows and between legend columns |
| `legendTextColor` | CSS colour string | `#4b4b49` | Primary legend text colour |
| `legendTypefaceKey` | '' \| 'Monospace' \| 'Sans-serif' \| 'Serif' \| 'Courier New' \| 'Helvetica' \| 'Helvetica Neue' \| 'Georgia' \| 'Times New Roman' \| 'System UI' \| 'Menlo' | `""` | Typeface for legend text |
| `legendTypefaceStyle` | a style of the typeface, or '' for the typeface's default | `""` | Font style for legend text |
| `nodeBarsClipTo` | 'off' \| an interval of the bar's annotation | `off` | Crop curve bars to a specific interval |
| `nodeBarsColor` | CSS colour string | `#333231` | Colour of the confidence bars |
| `nodeBarsEnabled` | 'off' \| <annotation-key> | `off` | Show confidence interval bars (e.g. 95% HPD) on nodes |
| `nodeBarsExtraClipTo` | array of 3: 'off' \| an interval of the bar's annotation | `["off","off","off"]` | Crop curve bar 2 to a specific interval (one value per extra set) |
| `nodeBarsExtraColors` | array of 3: CSS colour string | `["#2aa198","#2aa198","#2aa198"]` | Colour of confidence bar 2 (one value per extra set) |
| `nodeBarsExtraEnabled` | array of 3: 'off' \| <annotation-key> | `["off","off","off"]` | Show node bar set 2 using an additional interval or curve on top of bar 1 (one value per extra set) |
| `nodeBarsExtraFillOpacities` | array of 3: number (0..1, step 0.05) | `["0.22","0.22","0.22"]` | Opacity of confidence bar 2 fill (one value per extra set) |
| `nodeBarsExtraStrokeOpacities` | array of 3: number (0..1, step 0.05) | `["0.55","0.55","0.55"]` | Opacity of confidence bar 2 border (one value per extra set) |
| `nodeBarsExtraWidths` | array of 3: number (2..30, step 1) | `["6","6","6"]` | Bar 2 height in screen pixels (one value per extra set) |
| `nodeBarsFillOpacity` | number (0..1, step 0.05) | `0.22` | Opacity of the confidence bar fill |
| `nodeBarsFilter` | filter id, or null for none | `null` | Only draw bars on nodes that pass this filter |
| `nodeBarsLine` | 'off' \| 'mean' \| 'median' | `off` | Draw a vertical line at the mean or median of each bar |
| `nodeBarsRange` | 'off' \| 'on' | `off` | Show or hide range values as text labels on each bar |
| `nodeBarsStrokeOpacity` | number (0..1, step 0.05) | `0.55` | Opacity of the confidence bar border |
| `nodeBarsWidth` | number (2..30, step 1) | `6` | Bar height in screen pixels |
| `nodeColourBy` | '' \| 'user_colour' \| <annotation-key> | `""` | Colour node circles by an annotation attribute |
| `nodeHoverFillColor` | CSS colour string | `#f5a700` | Fill colour of the node hover circle |
| `nodeHoverFillOpacity` | number (0..1, step 0.05) | `0.5` | Opacity of the node hover fill circle |
| `nodeHoverGrowth` | number (0..20, step 0.5) | `2.5` | Additional size added to the node circle radius after hover growth-factor scaling |
| `nodeHoverGrowthFactor` | number | `1.0` | Size of a hovered node relative to its normal size. |
| `nodeHoverMinSize` | number (0..20, step 0.5) | `5` | Minimum diameter of the node hover circle in pixels |
| `nodeHoverStrokeColor` | CSS colour string | `#ebb642` | Stroke colour of the node hover circle |
| `nodeHoverStrokeOpacity` | number (0..1, step 0.05) | `0.5` | Opacity of the node hover stroke |
| `nodeHoverStrokeWidth` | number (0.5..10, step 0.5) | `3.5` | Stroke width of the node hover circle |
| `nodeLabelAnnotation` | '' \| <annotation-key> | `""` | Show labels at internal nodes; choose which annotation to display |
| `nodeLabelColor` | CSS colour string | `#aaaaaa` | Node label text colour |
| `nodeLabelColourBy` | '' \| 'user_colour' \| <annotation-key> | `""` | Colour node labels by an annotation attribute |
| `nodeLabelDecimalPlaces` | '' \| '0' \| '1' \| '2' \| '3' \| '4' \| '5' \| '6' | `""` | Decimal places for numeric node labels |
| `nodeLabelFontSize` | number (6..48, step undefined) | `9` | Font size of node labels |
| `nodeLabelPosition` | 'right' \| 'above-left' \| 'below-left' | `right` | Position of node labels relative to the node point |
| `nodeLabelsFilter` | filter id, or null for none | `null` | Only draw node labels on nodes that pass this filter |
| `nodeLabelSpacing` | number (0..20, step 1) | `4` | Horizontal offset of node labels from the node point |
| `nodeLabelTypefaceKey` | '' \| 'Monospace' \| 'Sans-serif' \| 'Serif' \| 'Courier New' \| 'Helvetica' \| 'Helvetica Neue' \| 'Georgia' \| 'Times New Roman' \| 'System UI' \| 'Menlo' | `""` | Typeface for node labels |
| `nodeLabelTypefaceStyle` | a style of the typeface, or '' for the typeface's default | `""` | Font style for node labels |
| `nodeShapeBgColor` | CSS colour string | `#ebe8e2` | Halo colour behind each node circle |
| `nodeShapeColor` | CSS colour string | `#4b4b49` | Fill colour of internal node circles |
| `nodeShapeHaloSize` | number (0..8, step undefined) | `1` | Background halo width around each node circle |
| `nodeShapesFilter` | filter id, or null for none | `null` | Only draw node shapes on nodes that pass this filter |
| `nodeShapeSize` | number (0..24, step undefined) | `3` | Radius of the circle drawn at each internal node |
| `paintColour` | CSS colour string | `#ff8800` | Colour of the toolbar colour picker. |
| `paletteOpen` | true \| false | `false` | Open the Settings panel on load. |
| `palettePinned` | true \| false | `false` | Dock the Settings panel. |
| `rootStemPct` | number (0..20, step 1) | `1` | Length of the root stem as a percentage of tree width |
| `rootStubLength` | number or numeric string | `10` | Length in pixels of the stub drawn at the root. |
| `rttAspectRatio` | 'fit' \| '1:1' \| '4:3' \| '3:2' \| '16:9' | `fit` | Aspect ratio of the root-to-tip chart panel |
| `rttAxisColor` | CSS colour string | `#4b4b49` | Root-to-tip chart axis colour |
| `rttAxisFontSize` | number (6..48, step undefined) | `9` | Font size of root-to-tip axis labels |
| `rttAxisLineWidth` | number (0.5..4, step 0.5) | `1` | Root-to-tip axis line width in pixels |
| `rttAxisTypefaceKey` | '' \| 'Monospace' \| 'Sans-serif' \| 'Serif' \| 'Courier New' \| 'Helvetica' \| 'Helvetica Neue' \| 'Georgia' \| 'Times New Roman' \| 'System UI' \| 'Menlo' | `""` | Typeface for root-to-tip axis labels |
| `rttAxisTypefaceStyle` | a style of the typeface, or '' for the typeface's default | `""` | Font style for root-to-tip axis labels |
| `rttDateFormat` | 'yyyy-MM-dd' \| 'yyyy-MMM-dd' \| 'dd MMM yyyy' \| 'dd MMMM yyyy' \| 'MMM dd, yyyy' \| 'MMMM dd, yyyy' \| 'MMM-dd-yyyy' | `yyyy-MM-dd` | Date format for time-calibrated root-to-tip axis |
| `rttGridLines` | 'both' \| 'horizontal' \| 'vertical' \| 'off' | `off` | Grid lines to show on the root-to-tip chart |
| `rttMajorInterval` | 'auto' \| 'millennia' \| 'centuries' \| 'decades' \| 'years' \| 'quarters' \| 'months' \| 'weeks' \| 'days' | `auto` | Spacing between major labelled root-to-tip axis ticks |
| `rttMajorLabelFormat` | 'component' \| 'partial' \| 'full' \| 'off' | `partial` | Label format for major root-to-tip ticks |
| `rttMinorInterval` | 'off' \| an interval finer than rttMajorInterval | `off` | Spacing between minor root-to-tip axis ticks |
| `rttMinorLabelFormat` | 'component' \| 'partial' \| 'full' \| 'off' | `off` | Label format for minor root-to-tip ticks |
| `rttOpen` | true \| false | `false` | Open the Root-to-tip panel on load. |
| `rttPinned` | true \| false | `false` | Dock the Root-to-tip panel. |
| `rttRegressionColor` | CSS colour string | `#807e7c` | Colour of the regression line |
| `rttRegressionStyle` | 'solid' \| 'bigdash' \| 'dash' \| 'dots' | `bigdash` | Line style of the regression line |
| `rttRegressionWidth` | number (0.5..6, step 0.5) | `1.5` | Width of the regression line in pixels |
| `rttResidBandColor` | CSS colour string | `#807e7c` | Colour of the interval band boundary lines |
| `rttResidBandFillColor` | CSS colour string | `#807e7c` | Fill colour of the interval band area |
| `rttResidBandFillOpacity` | number (0..1, step 0.05) | `0.1` | Opacity of the interval band fill |
| `rttResidBandShow` | 'off' \| 'residual' \| 'ci' | `residual` | Show band around regression line: ±2σ residual lines or 95% confidence interval for the mean |
| `rttResidBandStyle` | 'solid' \| 'bigdash' \| 'dash' \| 'dots' | `dash` | Style of the interval band boundary lines |
| `rttResidBandWidth` | number (0..6, step 0.5) | `0.5` | Width of the interval band boundary lines in pixels |
| `rttStatsBgColor` | CSS colour string | `#bfbcb9` | Background colour of the statistics summary box |
| `rttStatsFontSize` | number (6..32, step undefined) | `11` | Font size of the statistics summary box |
| `rttStatsTextColor` | CSS colour string | `#4b4b49` | Text colour of the statistics summary box |
| `rttXOrigin` | 'data' \| 'root' \| 'interval' | `root` | Starting point of the root-to-tip X axis |
| `selectedLabelStyle` | 'bold' \| 'italic' \| 'bold italic' \| 'normal' | `bold` | Font style applied to labels of selected tips |
| `selectedNodeFillColor` | CSS colour string | `#c1615a` | Fill colour of the MRCA node selection circle |
| `selectedNodeFillOpacity` | number (0..1, step 0.05) | `0.5` | Opacity of the MRCA node fill circle |
| `selectedNodeGrowth` | number (0..20, step 0.5) | `2.5` | Additional size added to the MRCA node circle radius after selected-node growth-factor scaling |
| `selectedNodeGrowthFactor` | number | `1.0` | Size of a selected node relative to its normal size. |
| `selectedNodeMinSize` | number (0..20, step 0.5) | `3` | Minimum diameter of the MRCA node selection circle in pixels |
| `selectedNodeStrokeColor` | CSS colour string | `#e06961` | Stroke colour of the MRCA node selection circle |
| `selectedNodeStrokeOpacity` | number (0..1, step 0.05) | `0.5` | Opacity of the MRCA node stroke |
| `selectedNodeStrokeWidth` | number (0.5..10, step 0.5) | `3.5` | Stroke width of the MRCA node selection circle |
| `selectedTheme` | Built-in or user theme name | `ARTIC` | Theme applied on load. |
| `selectedTipFillColor` | CSS colour string | `#40847d` | Fill colour of the selection circle on tips |
| `selectedTipFillOpacity` | number (0..1, step 0.05) | `0.5` | Opacity of the selected tip fill circle |
| `selectedTipGrowth` | number (0..20, step 0.5) | `2.5` | Additional size added to the tip circle radius after selected-tip growth-factor scaling |
| `selectedTipGrowthFactor` | number | `1.0` | Size of a selected tip relative to its normal size. |
| `selectedTipMinSize` | number (0..20, step 0.5) | `3` | Minimum diameter of the selection circle on tips in pixels |
| `selectedTipStrokeColor` | CSS colour string | `#92b5a7` | Stroke colour of the selection circle on tips |
| `selectedTipStrokeOpacity` | number (0..1, step 0.05) | `0.5` | Opacity of the selected tip stroke |
| `selectedTipStrokeWidth` | number (0.5..10, step 0.5) | `3.5` | Stroke width of the selection circle on tips |
| `tipColourBy` | '' \| 'user_colour' \| <annotation-key> | `""` | Colour tip circles by an annotation attribute |
| `tipHoverFillColor` | CSS colour string | `#f5a700` | Fill colour of the tip hover circle |
| `tipHoverFillOpacity` | number (0..1, step 0.05) | `0.5` | Opacity of the tip hover fill circle |
| `tipHoverGrowth` | number (0..20, step 0.5) | `2.5` | Additional size added to the tip circle radius after hover growth-factor scaling |
| `tipHoverGrowthFactor` | number | `1.0` | Size of a hovered tip relative to its normal size. |
| `tipHoverMinSize` | number (0..20, step 0.5) | `5` | Minimum diameter of the tip hover circle in pixels |
| `tipHoverStrokeColor` | CSS colour string | `#ebb642` | Stroke colour of the tip hover circle |
| `tipHoverStrokeOpacity` | number (0..1, step 0.05) | `0.5` | Opacity of the tip hover stroke |
| `tipHoverStrokeWidth` | number (0.5..10, step 0.5) | `3.5` | Stroke width of the tip hover circle |
| `tipLabelAlign` | 'off' \| 'aligned' \| 'dots' \| 'dashed' \| 'solid' | `off` | Align tips to a common margin with optional connecting lines |
| `tipLabelColor` | CSS colour string | `#4b4b49` | Tip label text colour |
| `tipLabelDecimalPlaces` | '' \| '0' \| '1' \| '2' \| '3' \| '4' \| '5' \| '6' | `""` | Decimal places for numeric tip labels |
| `tipLabelFontSize` | number (1..48, step undefined) | `11` | Font size of tip labels |
| `tipLabelsExtra` | array of 3: 'off' \| 'name' \| <annotation-key> | `["off","off","off"]` |  |
| `tipLabelsExtraLayouts` | array of 3: 'append' \| 'align' \| 'join-space' \| 'join-pipe' \| 'join-slash' \| 'join-underscore' \| 'join-dash' | `["append","append","append"]` | Layout of Label 2 relative to Label 1 (one value per extra set) |
| `tipLabelsFilter` | filter id, or null for none | `null` | Only draw tip labels on tips that pass this filter |
| `tipLabelShape` | 'off' \| 'square' \| 'circle' \| 'block' | `off` | Shape drawn alongside each tip label |
| `tipLabelShapeColor` | CSS colour string | `#aaaaaa` | Fill colour of the tip label shape |
| `tipLabelShapeColourBy` | '' \| 'user_colour' \| <annotation-key> | `""` | Colour tip label shapes by an annotation attribute |
| `tipLabelShapeExtraColourBys` | array of 9: '' \| 'user_colour' \| <annotation-key> | `["user_colour","user_colour","user_colour","user_colour","user_colour","user_colour","user_colour","user_colour","user_colour"]` | Colour shape 2 by an annotation attribute (one value per extra set) |
| `tipLabelShapeMarginLeft` | number (0..100, step undefined) | `2` | Left padding between the tip node and the shape |
| `tipLabelShapesExtra` | array of 9: 'off' \| 'square' \| 'circle' \| 'block' | `["off","off","off","off","off","off","off","off","off"]` | Additional shape column 2 for tip labels (one value per extra set) |
| `tipLabelShapeSize` | number (1..100, step 1) | `50` | Size of the label shape as a percentage of tip spacing |
| `tipLabelShapeSpacing` | number (0..50, step undefined) | `3` | Spacing between shapes in block layout mode |
| `tipLabelShow` | 'off' \| 'name' \| <annotation-key> | `name` | Show tip labels; choose which annotation to display |
| `tipLabelSpacing` | number (0..100, step 1) | `3` | Horizontal gap between labels or between tip node and first label |
| `tipLabelTypefaceKey` | '' \| 'Monospace' \| 'Sans-serif' \| 'Serif' \| 'Courier New' \| 'Helvetica' \| 'Helvetica Neue' \| 'Georgia' \| 'Times New Roman' \| 'System UI' \| 'Menlo' | `""` | Typeface for tip labels |
| `tipLabelTypefaceStyle` | a style of the typeface, or '' for the typeface's default | `""` | Font style for tip labels |
| `tipShapeBgColor` | CSS colour string | `#4b4b49` | Halo colour behind each tip circle |
| `tipShapeColor` | CSS colour string | `#ebe8e2` | Fill colour of tip node circles |
| `tipShapeHaloSize` | number (0..8, step undefined) | `1` | Background halo width around each tip circle |
| `tipShapesFilter` | filter id, or null for none | `null` | Only draw tip shapes on tips that pass this filter |
| `tipShapeSize` | number (0..24, step undefined) | `3` | Radius of the circle drawn at each tip node |
| `treeStyle` | 'rectangular' \| 'mccrone-sigmoid' | `rectangular` | How the tree is drawn. McCrone-Sigmoid needs a time tree with posterior support values. |
| `treeStyleSupportAnnotation` | '' \| <annotation-key> | `""` | Annotation holding the posterior support of each node |
| `treeStyleSupportThreshold` | number (0..1, step 0.01) | `0.5` | Nodes with support below this value are merged into their supported ancestor |
| `typeface` | 'Monospace' \| 'Sans-serif' \| 'Serif' \| 'Courier New' \| 'Helvetica' \| 'Helvetica Neue' \| 'Georgia' \| 'Times New Roman' \| 'System UI' \| 'Menlo' | `Monospace` | Default typeface used throughout the tree (overridable per section) |
| `typefaceStyle` | a style of the typeface (e.g. 'Regular') | `Regular` | Default font style used throughout the tree |

## Notes

- Defaults come from `DEFAULT_SETTINGS` (config.js) and, for theme settings, the base theme (themes.js).
- `<annotation-key>` is the name of an annotation in the loaded tree.
- Typeface settings other than `typeface` accept `''` to follow the main typeface.
- Array settings hold one value per extra set (tip labels 2–4, tip-label shapes 2–10, branch shapes 2–4, node bars 2–4).
