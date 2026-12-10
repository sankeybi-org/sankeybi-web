# Format pane and editing

How the diagram is designed. The pane is on the right, as in Power BI, and is the Power BI visual's
own: the same cards, groups, settings, order, help text and ranges, built from the same settings
classes by the same library. A setting's description is its hover text.

## The pane

General (web only), then **Arrange, Nodes, Flows, Node labels, Flow labels, Values, Legend,
Background image, Tooltips**. A card opens and closes; a card or group with a switch in its header
turns that part on and off; **Reset to default** under a card puts its settings back. A group that
cannot apply says why and is greyed (Per Flow Type, with no Flow type field).

**General** is the one card the visual does not have. **Title** (text, size, bold, colour, alignment) sits
above the diagram; **Background** (colour, transparency) and **Border** (colour, width, rounded corners)
frame it. Plain text only: a title is never read as markup.

Colours take a hex code, the colour picker, or one click on the energy palette (Solar `#FFE066`, Wind
`#A5D8FF`, Water `#005F73`, Biofuel `#B2F2BB`, RFNBO `#2AA7A3`, Nuclear `#7950F2`, Fossil `#343A40`,
Electricity `#FF8579`, Heat `#B5231F`). A flow type named after one of these gets its colour on its own;
others take the next unused one. Fonts: **Inter** is bundled and is the default; the others are system
fonts, which can look different on other devices.

## The diagram has its own size

As in Power BI, the diagram is a page of fixed size (General > Canvas: 16:9 1280 × 720 by default, or 4:3, A4, square or a custom size up to 4000 px). Resizing the window, or hiding and showing the panels, does not redraw it or change its proportions: the page is scaled to fit, and the rest of the area is plain workspace. The zoom box above the diagram chooses Fit (the default) or 50% to 200%; at a fixed zoom the area scrolls. Dragging works at any zoom. The canvas size is also the size of exported images.

## Showing and hiding the panels

The two buttons at the ends of the top bar (and the small button in each panel's header) hide and show the
Data panel on the left and the Format pane on the right, so the diagram can have the whole window. The
diagram redraws to the room it has. The choice is remembered in this browser if it allows it.

## Settings that follow each other

Two header switches are not settings of their own; they summarise the ones under them, exactly as in the
Power BI visual:

- **Show arrows** is on while Arrow heads or Arrow tails is. Turning it on switches both on; turning it off
  switches both off. Switching the last of the two off turns the header off.
- **Show shapes** is on while Shape is anything but None. Turning it off sets Shape to None, which leaves
  only the flows; turning it on puts back the shape that was there (Rectangle if none was remembered).

Moving the **Curvature** slider, or turning the diagram, clears every corner you shaped by hand so all
corners follow the slider together. **Show grid** is never drawn in View mode. A background image holds
the grid, and hides the Lock grid switch while it is set.

## Edit and View

| | Edit | View |
|---|---|---|
| Drag nodes, route handles, corner handles | yes | no |
| Buttons (Arrange nodes, resets, editors, Import image…) | yes | disabled |
| Click to highlight, hover for tooltips | yes | yes |
| Settings | yes | yes |

This is Power BI's edit view against its reading view. In Power BI some settings are toggles that the
visual switches straight back off because the pane has no button; here they are real buttons, with the
same names.

## Arranging and placing by hand

**Arrange nodes** places nodes by where the flows say they belong; nodes you dragged stay put. **Arrange
flows** nudges route handles so flows overlap less; routes you dragged stay put. **Auto layout** in the
toolbar does both. New data is arranged once on its own. **Reset node positions** and **Reset route
handles** put each kind back to automatic. **Lock positions** makes the diagram static. **Lock grid**
holds the grid and visible area so moving a node never rescales the diagram (a background image holds it
too). Arranging while the grid is locked arranges as if unlocked; fitting into the held window is not
ported yet.

Hand placement is stored in the **left-to-right frame**, the same frame the Power BI visual stores, so
changing **Flow direction** turns your layout with the diagram, and a layout moves between this app and
the visual (**Show layout file**).

## The editors

**Show editor** under Nodes opens the node editor (names, labels, icons, colours, faces); under Flows
it opens the flow type editor (colours, textures, borders, labels). **Show layout file** shows the
layout as text to copy, back up or paste. **Import image** takes an SVG, PNG or JPEG up to 500 KB as a
background, held inside the diagram and drawn only as an image, never as part of the page. These are
the Power BI visual's own panels, so they behave and read the same.

## Hover details

Hover a node or route for its details: the name, then a row for each total or connection, as in the Power BI tooltip, in a box that follows the pointer. The Tooltips card switches them on and off and chooses what a node lists (total, by flow type, by source and target). They are in exported SVGs (as the browser's own tooltip, or in the box when the SVG is made interactive) and in the embed script.

## Highlight

Click a node to light it and the routes through it; click a route to light it and its two ends. The rest
dims. Click the empty diagram or press Escape to clear. It replaces Power BI's cross-filtering, which
needs a report to filter.

## Where the pane differs from Power BI

- General is added at the top.
- The hand-set colour pickers open on the energy palette, and the flow colour default is the neutral
  grey the visual uses.
- No localisation: English only.
- Settings that are about a report, not a diagram, are not here.
