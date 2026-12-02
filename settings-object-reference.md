# PearTree Settings Object Reference

Canonical reference for settings keys accepted in the `settings` object (URL `settings=`, `configUrl.settings`, and `PearTreeEmbed.embed({ settings })`).

| Key | Allowed values | Default |
|---|---|---|
| `axisColor` | CSS colour string | `#4b4b49` |
| `axisDateAnnotation` | string | `n/a` |
| `axisDateFormat` | string | `yyyy-MM-dd` |
| `axisFontSize` | number or numeric string | `9` |
| `axisLineWidth` | number or numeric string | `1` |
| `axisMajorInterval` | 'auto' \| 'millennia' \| 'centuries' \| 'decades' \| 'years' \| 'quarters' \| 'months' \| 'weeks' \| 'days' | `auto` |
| `axisMajorLabelFormat` | 'off' \| 'partial' \| 'component' \| 'full' | `partial` |
| `axisMinorInterval` | 'off' \| same options as axisMajorInterval | `off` |
| `axisMinorLabelFormat` | 'off' \| 'partial' \| 'component' \| 'full' | `off` |
| `axisPaddingTop` | number or numeric string | `3` |
| `axisShow` | 'off' \| 'forward' \| 'reverse' \| 'time' | `forward` |
| `axisTypefaceKey` | string | `n/a` |
| `axisTypefaceStyle` | string | `n/a` |
| `baseTheme` | Built-in theme name | `Monochrome` |
| `branchColor` | CSS colour string | `#333231` |
| `branchColourBy` | string or null | `user_colour` |
| `branchLabelAnnotation` | string | `n/a` |
| `branchLabelColor` | CSS colour string | `#aaaaaa` |
| `branchLabelColourBy` | string or null | `user_colour` |
| `branchLabelDecimalPlaces` | integer >= 0, or null/omitted for auto | `null (auto)` |
| `branchLabelFontSize` | number (6..48, step 1) | `9` |
| `branchLabelPosition` | 'above' \| 'below' | `above` |
| `branchLabelSpacing` | number or numeric string | `4` |
| `branchLabelTypefaceKey` | string | `n/a` |
| `branchLabelTypefaceStyle` | string | `n/a` |
| `branchShape` | 'off' \| 'rectangle' \| 'ellipse' | `off` |
| `branchShape2Color` | CSS colour string | `#aaaaaa` |
| `branchShape3Color` | CSS colour string | `#aaaaaa` |
| `branchShape4Color` | CSS colour string | `#aaaaaa` |
| `branchShapeAlign` | 'left' \| 'center' \| 'right' | `center` |
| `branchShapeColor` | CSS colour string | `#aaaaaa` |
| `branchShapeColourBy` | string or null | `user_colour` |
| `branchShapeCountBy` | string or null | `""` |
| `branchShapeHalo` | number or numeric string | `0` |
| `branchShapeHaloColor` | CSS colour string | `#02292e` |
| `branchShapeHeightPct` | number (0..100, step 1) | `50` |
| `branchShapeSpacing` | number or numeric string | `3` |
| `branchShapesFilter` | string or null | `null` |
| `branchShapesExtra` | array | `["off","off","off"]` |
| `branchShapeWidth` | number or numeric string (height factor, 0.05..5.0) | `1.0` |
| `branchWidth` | number or numeric string | `1.5` |
| `canvasBgColor` | CSS colour string | `#ebe8e2` |
| `cladeHighlightColour` | CSS colour string | `#ffaa00` |
| `cladeHighlightFillOpacity` | number or numeric string (typically 0..1) | `0.15` |
| `cladeHighlightLeftEdge` | 'atRoot' \| 'outlineNodes' | `outlineNodes` |
| `cladeHighlightPadding` | number or numeric string | `4` |
| `cladeHighlightRadius` | number or numeric string | `4` |
| `cladeHighlightRightEdge` | 'atTips' \| 'atLabels' \| 'atLabelsRight' \| 'outlineTips' | `outlineTips` |
| `cladeHighlightStrokeOpacity` | number or numeric string (typically 0..1) | `0.7` |
| `cladeHighlightStrokeWidth` | number or numeric string | `1` |
| `collapsedCladeFontSize` | number or numeric string | `11` |
| `collapsedCladeStrokeOpacity` | number or numeric string (typically 0..1) | `0.7` |
| `collapsedCladeStrokeWidth` | number or numeric string | `1` |
| `collapsedCladeTypefaceKey` | string | `n/a` |
| `collapsedCladeTypefaceStyle` | string | `n/a` |
| `dataTableOpen` | true \| false | `false` |
| `dataTablePinned` | true \| false | `false` |
| `defaultTheme` | Built-in or user theme name | `Artic` |
| `elbowRadius` | number or numeric string | `2` |
| `tipLabelFontSize` | number (6..48, step 1) | `11` |
| `introAnimation` | 'x-then-y' \| 'y-then-x' \| 'simultaneous' \| 'from-bottom' \| 'from-top' \| 'none' | `x-then-y` |
| `tipLabelColor` | CSS colour string | `#4b4b49` |
| `legend2Position` | 'right' \| 'below' | `right` |
| `legend3Position` | 'right' \| 'below' | `right` |
| `legend4Position` | 'right' \| 'below' | `right` |
| `legendAnnotation2` | string | `n/a` |
| `legendAnnotation3` | string | `n/a` |
| `legendAnnotation4` | string | `n/a` |
| `legendFontSize` | number or numeric string | `11` |
| `legendSpacing` | number (0..50, step 1) or numeric string | `0` |
| `legendHeightPct` | number or numeric string | `100` |
| `legendHeightPct2` | number or numeric string | `50` |
| `legendHeightPct3` | number or numeric string | `50` |
| `legendHeightPct4` | number or numeric string | `50` |
| `legendDecimalPlaces` | integer >= 0, or null/omitted for auto | `null (auto)` |
| `legendDecimalPlaces2` | integer >= 0, or null/omitted for auto | `null (auto)` |
| `legendDecimalPlaces3` | integer >= 0, or null/omitted for auto | `null (auto)` |
| `legendDecimalPlaces4` | integer >= 0, or null/omitted for auto | `null (auto)` |
| `legendPadding` | number or numeric string | `12` |
| `legendTextColor` | CSS colour string | `#4b4b49` |
| `legendTypefaceKey` | string | `n/a` |
| `legendTypefaceStyle` | string | `n/a` |
| `labelColourBy` | string or null | `user_colour` |
| `nodeBarsColor` | CSS colour string | `#333231` |
| `nodeBarsEnabled` | 'off' \| 'on' | `off` |
| `nodeBarsFillOpacity` | number or numeric string (typically 0..1) | `0.22` |
| `nodeBarsLine` | 'off' \| 'mean' \| 'median' | `off` |
| `nodeBarsRange` | 'off' \| 'on' | `off` |
| `nodeBarsStrokeOpacity` | number or numeric string (typically 0..1) | `0.55` |
| `nodeBarsWidth` | number or numeric string | `6` |
| `nodeShapeHaloSize` | number or numeric string | `1` |
| `nodeHoverFillColor` | CSS colour string | `#f5a700` |
| `nodeHoverFillOpacity` | number or numeric string (typically 0..1) | `0.5` |
| `nodeHoverGrowthFactor` | number or numeric string | `2.5` |
| `nodeHoverMinSize` | number or numeric string | `6` |
| `nodeHoverStrokeColor` | CSS colour string | `#f5a700` |
| `nodeHoverStrokeOpacity` | number or numeric string (typically 0..1) | `0` |
| `nodeHoverStrokeWidth` | number or numeric string | `0.5` |
| `nodeColourBy` | string or null | `user_colour` |
| `nodeLabelAnnotation` | string | `n/a` |
| `nodeLabelColor` | CSS colour string | `#aaaaaa` |
| `nodeLabelColourBy` | string or null | `user_colour` |
| `nodeLabelDecimalPlaces` | integer >= 0, or null/omitted for auto | `null (auto)` |
| `nodeLabelFontSize` | number (6..48, step 1) | `9` |
| `nodeLabelPosition` | 'right' \| 'above-left' \| 'below-left' | `right` |
| `nodeLabelSpacing` | number or numeric string | `4` |
| `nodeLabelTypefaceKey` | string | `n/a` |
| `nodeLabelTypefaceStyle` | string | `n/a` |
| `nodeShapeBgColor` | CSS colour string | `#ebe8e2` |
| `nodeShapeColor` | CSS colour string | `#4b4b49` |
| `nodeShapeSize` | number (0..30, step 1) | `3` |
| `paddingBottom` | number (0..100, step 1) | `20` |
| `paddingLeft` | number (0..100, step 1) | `20` |
| `paddingRight` | number (0..100, step 1) | `20` |
| `paddingTop` | number (0..100, step 1) | `20` |
| `paintColour` | CSS colour string | `#ff8800` |
| `paletteOpen` | true \| false | `false` |
| `palettePinned` | true \| false | `false` |
| `rootStemPct` | number (0..20, step 1) | `1` |
| `rootStubLength` | number or numeric string | `10` |
| `rttAspectRatio` | 'fit' \| '1:1' \| '4:3' \| '3:2' \| '16:9' | `fit` |
| `rttAxisColor` | CSS colour string | `#4b4b49` |
| `rttAxisFontSize` | number or numeric string | `9` |
| `rttAxisLineWidth` | number or numeric string | `1` |
| `rttAxisTypefaceKey` | string | `n/a` |
| `rttAxisTypefaceStyle` | string | `n/a` |
| `rttDateFormat` | string | `yyyy-MM-dd` |
| `rttGridLines` | 'both' \| 'horizontal' \| 'vertical' \| 'off' | `off` |
| `rttMajorInterval` | 'auto' \| 'millennia' \| 'centuries' \| 'decades' \| 'years' \| 'quarters' \| 'months' \| 'weeks' \| 'days' | `auto` |
| `rttMajorLabelFormat` | 'off' \| 'partial' \| 'component' \| 'full' | `partial` |
| `rttMinorInterval` | 'off' \| same options as rttMajorInterval | `off` |
| `rttMinorLabelFormat` | 'off' \| 'partial' \| 'component' \| 'full' | `off` |
| `rttOpen` | true \| false | `false` |
| `rttPinned` | true \| false | `false` |
| `rttRegressionColor` | CSS colour string | `#807e7c` |
| `rttRegressionStyle` | 'dash' \| 'bigdash' \| 'solid' | `bigdash` |
| `rttRegressionWidth` | number or numeric string | `1.5` |
| `rttResidBandColor` | CSS colour string | `#807e7c` |
| `rttResidBandFillColor` | CSS colour string | `#807e7c` |
| `rttResidBandFillOpacity` | number or numeric string (typically 0..1) | `0.1` |
| `rttResidBandShow` | 'off' \| 'residual' \| 'ci' | `residual` |
| `rttResidBandStyle` | 'dash' \| 'dot' \| 'solid' | `dash` |
| `rttResidBandWidth` | number or numeric string | `0.5` |
| `rttStatsBgColor` | CSS colour string | `#bfbcb9` |
| `rttStatsFontSize` | number or numeric string | `11` |
| `rttStatsTextColor` | CSS colour string | `#4b4b49` |
| `rttXOrigin` | 'data' \| 'root' \| 'interval' | `root` |
| `selectedLabelStyle` | 'normal' \| 'bold' \| 'italic' \| 'bold italic' | `bold` |
| `selectedNodeFillColor` | CSS colour string | `#831100` |
| `selectedNodeFillOpacity` | number or numeric string (typically 0..1) | `0.5` |
| `selectedNodeGrowthFactor` | number or numeric string | `1` |
| `selectedNodeMinSize` | number or numeric string | `5` |
| `selectedNodeStrokeColor` | CSS colour string | `#5c0700` |
| `selectedNodeStrokeOpacity` | number or numeric string (typically 0..1) | `0.5` |
| `selectedNodeStrokeWidth` | number or numeric string | `0.5` |
| `selectedTheme` | Built-in or user theme name | `Artic` |
| `selectedTipFillColor` | CSS colour string | `#004d65` |
| `selectedTipFillOpacity` | number or numeric string (typically 0..1) | `0.5` |
| `selectedTipGrowthFactor` | number or numeric string | `1` |
| `selectedTipMinSize` | number or numeric string | `5` |
| `selectedTipStrokeColor` | CSS colour string | `#00364a` |
| `selectedTipStrokeOpacity` | number or numeric string (typically 0..1) | `0.5` |
| `selectedTipStrokeWidth` | number or numeric string | `1` |
| `tipShapeHaloSize` | number or numeric string | `1` |
| `tipHoverFillColor` | CSS colour string | `#f5a700` |
| `tipHoverFillOpacity` | number or numeric string (typically 0..1) | `0.5` |
| `tipHoverGrowthFactor` | number or numeric string | `2.5` |
| `tipHoverMinSize` | number or numeric string | `6` |
| `tipHoverStrokeColor` | CSS colour string | `#f5a700` |
| `tipHoverStrokeOpacity` | number or numeric string (typically 0..1) | `0` |
| `tipHoverStrokeWidth` | number or numeric string | `0.5` |
| `tipLabelAlign` | 'off' \| 'aligned' \| 'dots' \| 'dashed' \| 'solid' | `off` |
| `tipLabelDecimalPlaces` | integer >= 0, or null/omitted for auto | `null (auto)` |
| `tipLabelShape` | 'off' \| 'square' \| 'circle' \| 'block' | `off` |
| `tipLabelShapeColor` | CSS colour string | `#aaaaaa` |
| `tipLabelShapeColourBy` | string or null | `user_colour` |
| `tipLabelShapeExtraColourBys` | array | `["user_colour","user_colour","user_colour","user_colour","user_colour","user_colour","user_colour","user_colour","user_colour"]` |
| `tipLabelShapeMarginLeft` | string | `2` |
| `tipLabelShapesExtra` | array | `["off","off","off","off","off","off","off","off","off"]` |
| `tipLabelShapeSize` | number or numeric string | `50` |
| `tipLabelShapeSpacing` | number or numeric string | `3` |
| `tipLabelShow` | 'off' \| 'name' \| <annotation-key> | `name` |
| `tipLabelSpacing` | number (0..20, step 1) | `3` |
| `tipLabelsExtra` | array of 3 values ('off' \| 'name' \| <annotation-key>) | `['off','off','off']` |
| `tipLabelsExtraLayouts` | array of 3 values ('append' \| 'align' \| 'join-space' \| 'join-pipe' \| 'join-slash' \| 'join-underscore' \| 'join-dash') | `['append','append','append']` |
| `tipShapeBgColor` | CSS colour string | `#4b4b49` |
| `tipShapeColor` | CSS colour string | `#ebe8e2` |
| `tipColourBy` | string or null | `user_colour` |
| `tipShapeSize` | number (0..30, step 1) | `3` |
| `treeStyle` | 'rectangular' \| 'mccrone-swooshy' | `rectangular` |
| `treeStyleSupportAnnotation` | <annotation-key> or '' (auto: `posterior` if present) | `''` |
| `treeStyleSupportThreshold` | number (0..1, step 0.01) | `0.5` |
| `typeface` | string | `Monospace` |
| `typefaceStyle` | 'Regular' \| 'Bold' \| 'Italic' \| 'Bold Italic' | `Regular` |

## Notes

- Defaults come from `DEFAULT_SETTINGS` and `DEFAULT_THEME` in code.
- Decimal-place keys (`tipLabelDecimalPlaces`, `nodeLabelDecimalPlaces`, `branchLabelDecimalPlaces`) default to auto when null/omitted.
- Some keys accept annotation names from loaded tree metadata (for example `tipLabelShow`, `nodeLabelAnnotation`, `branchLabelAnnotation`).
