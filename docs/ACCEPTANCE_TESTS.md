# House Studio: Acceptance Tests

Status: **approved 2026-12-27**. Phases 0 to 2 are built and passing. The cases for Phases 3 to 13 were added on 2026-12-28 and are not built yet; each phase may add detail before it starts, but may not weaken a case.

Level: **U** unit or property test, **B** browser test on the production build, **M** manual check recorded in the roadmap log.

Unless stated otherwise, lengths must match within 0.01 mm and areas within 0.0001 m². Walls are 200 mm thick and 2700 mm high.

## Reference shapes

Expected values are worked out by hand, not copied from program output.

| Ref | Shape (centreline) | Net area | Net perimeter | Centreline area |
| --- | --- | --- | --- | --- |
| R1 | Rectangle 5000 × 4000 | 4800 × 3800 = **18.24 m²** | 17.2 m | 20 m² |
| R2 | R1 with a 100 mm partition at x = 3000 | 2850 × 3800 = **10.83 m²** and 1850 × 3800 = **7.03 m²** | 13.3 m and 11.3 m | 12 and 8 m² |
| R3 | L-shape: 6000 × 5000 less a 3000 × 2000 corner | 5800 × 2800 + 2800 × 2000 = **21.84 m²** | 21.2 m | 24 m² |
| R4 | 8000 square with a freestanding 2000 square room inside | 7800² − 2200² = **56.00 m²**; inner 1800² = **3.24 m²** | 40.0 m; inner 7.2 m | 60 and 4 m² |
| R5 | R1 with a 100 mm thick, 1000 mm long wall projecting inward from the middle of one side | 18.24 − 0.9 × 0.1 = **18.15 m²** | 19.0 m | 20 m² |
| R6 | Right triangle 3000 / 4000 / 5000 | 6 × 0.9² = **4.86 m²** | 10.8 m | 6 m² |

## Phase 0

The image parts of AT-003 and AT-004 are checked in the browser with AT-163.

| ID | Case | Expected | Level |
| --- | --- | --- | --- |
| AT-001 | Create a project, reload the browser | Project is listed and opens | B |
| AT-002 | Rename, then reload | New name everywhere | B |
| AT-003 | Duplicate, then edit the copy | Original unchanged; copied images still load after the original is deleted | U, B |
| AT-004 | Delete, then cancel; delete, then confirm | Kept; then removed with its images | B |
| AT-005 | Make a change and wait for "Saved", then reload | Change is present | B |
| AT-006 | Storage write fails or quota is exceeded | Status shows failure, work stays in memory, retry works | U, B |
| AT-007 | Same project changed in two tabs | Second save reports a conflict; neither version is lost silently | B |
| AT-008 | Load a corrupt document, and one from a newer version | Clear message for each; stored data untouched; download offered | U, B |
| AT-009 | Run any command, then undo, then redo | Undo restores the exact prior state; redo restores the exact later state | U |
| AT-010 | Rejected command | Project unchanged, no undo step added | U |
| AT-011 | Repository contract suite | Passes for in-memory and IndexedDB versions | U |
| AT-012 | Add a React import to `packages/geometry` | `npm run check` fails | U |
| AT-013 | Switch theme, reload | Theme kept; text contrast meets AA in both | B |
| AT-014 | Use the dashboard by keyboard only | All actions reachable with visible focus | B |

## Phase 1

### Walls and dimensions

| ID | Case | Expected | Level |
| --- | --- | --- | --- |
| AT-101 | Draw a wall and type 3000 at 30° | Length 3000; end at (2598.076, 1500.000) | U, B |
| AT-102 | Draw a closed four-wall chain | 4 walls, 4 shared vertices, 1 room | B |
| AT-103 | Rectangle tool, typed clear size 4800 × 3800 | Exactly R1 | U, B |
| AT-104 | R1: set the 5000 wall to 6000 centreline, start fixed | Still a rectangle; net area 5800 × 3800 = 22.04 m² | U, B |
| AT-105 | R1: set the same wall's clear length to 5000 | Centreline 5200; net area 19.00 m² | U, B |
| AT-106 | R2: lengthen the left part of the split wall by 500, start fixed | Partition moves 500 and stays square; the right part shortens by 500; overall size unchanged; rooms become 3350 × 3800 = 12.73 m² and 1350 × 3800 = 5.13 m² | U |
| AT-107 | R6: change a side's length | Only one vertex moves, and the interface says angles will change | U, B |
| AT-108 | Draw from the middle of one R1 wall to the opposite wall | Both hosts split; 7 walls; 2 rooms | U, B |
| AT-109 | Draw one wall across another | 4 walls meeting at one vertex | U |
| AT-110 | Draw a room sharing one wall with R1 | Shared wall is not duplicated; 7 walls | U, B |
| AT-111 | Move a wall so that walls would cross | Refused with a reason; nothing changes | U, B |
| AT-112 | Change thickness to 300 on all R1 walls | Net area 4700 × 3700 = 17.39 m²; centrelines unchanged | U |
| AT-113 | Delete an R1 wall | Its openings go, unused vertices go, room becomes inactive | U, B |
| AT-114 | Wall outlines at L, T, X and acute corners | No gaps or overlaps beyond tolerance; long points are cut flat | U |

### Doors and windows

| ID | Case | Expected | Level |
| --- | --- | --- | --- |
| AT-120 | On a 5000 R1 wall, place a 900 door at offset 100, then 99 | Accepted; refused, because the usable range starts at 100 | U |
| AT-121 | Same door at offset 4000, then 4001 | Accepted; refused | U |
| AT-122 | Overlapping openings | Refused, naming the other opening | U, B |
| AT-123 | Window with sill 1000 and height 1800 in a 2700 wall | Refused | U |
| AT-124 | Door at offset 3000, width 900: shorten the wall to 4000, then 3999 | Accepted; refused, naming the door | U |
| AT-125 | Move and rotate a wall holding a door | Door's stored values unchanged; it is drawn in the right place | U, B |
| AT-126 | Partition through a door | Refused, naming the door | U, B |
| AT-127 | Split a wall beside a door | Door keeps its ID and position on the plan | U |
| AT-128 | Change hinge and swing side | Plan symbol updates and survives reload | B |

### Rooms

| ID | Case | Expected | Level |
| --- | --- | --- | --- |
| AT-130 | Reference shapes R1 to R6 | Values in the table above | U |
| AT-131 | Same shapes with walls drawn in random order and direction, rotated and moved | Same areas | U |
| AT-132 | Name a room, then move a wall | Name kept | U, B |
| AT-133 | Split a named room | One part keeps the name; the other is new | U, B |
| AT-134 | Delete a wall and redraw it | Room name returns | U, B |
| AT-135 | Remove the partition in R2 | One room, 18.24 m² | U |

### Canvas and snapping

| ID | Case | Expected | Level |
| --- | --- | --- | --- |
| AT-140 | Zoom at the cursor | Plan point under the cursor stays put within 0.5 pixel | U, B |
| AT-141 | Vertex and grid point both in range | Vertex wins | U |
| AT-142 | Turn a snap type off | That type no longer affects the pointer | U, B |
| AT-143 | Type a length while a snap is active | Typed value is used exactly | B |
| AT-144 | Drag a vertex, then undo once | Whole drag is undone | B |
| AT-145 | Press Escape during drawing or dragging | Nothing is changed | B |

### Image import

| ID | Case | Expected | Level |
| --- | --- | --- | --- |
| AT-150 | Points 400 px apart, distance 3200 mm | 8 mm per pixel | U |
| AT-151 | Points 300 px across and 400 px down, distance 4000 mm | 8 mm per pixel | U |
| AT-152 | Calibrate and trace a known wall, then reload | Length is right; image, scale and position kept | B |
| AT-153 | Recalibrate with walls present | Walls do not change | U |
| AT-154 | Import an unsupported, damaged or oversized file | Refused with a reason; project unchanged | B |

### Whole system

| ID | Case | Expected | Level |
| --- | --- | --- | --- |
| AT-160 | 1,000 random sequences of up to 100 commands | Invariants always hold; undoing everything restores the start exactly | U |
| AT-161 | After each kind of geometry edit | Canvas, inspector, room labels and saved data agree | B |
| AT-162 | Edit the sample project | It behaves like any project, and opening the sample again gives a fresh copy | B |
| AT-163 | Export a backup, delete the project, import it | Same geometry, names and image | U, B |
| AT-164 | 300 walls and 100 openings | Performance targets in the PRD measured and recorded | M |
| AT-165 | Turn off the network after loading | All Phase 1 features work | B |
| AT-166 | Look through the interface for controls that do nothing | None | M |

## Phase 2

| ID | Case | Expected | Level |
| --- | --- | --- | --- |
| AT-200 | Add floors above and below | Listed lowest first; undo restores the start exactly | U, B |
| AT-201 | Give two floors one level; move a floor past another | Refused, naming both floors; order follows level | U, B |
| AT-202 | Copy the outer walls of R2 | 4 walls, 4 corners, one room of 18.24 m² and no openings | U, B |
| AT-203 | Copy everything on R2 | Rooms of 10.83 and 7.03 m² with the same names, no shared IDs; editing one floor leaves the other alone | U |
| AT-204 | Delete a floor; delete the only floor | Removed with its image and undoable; refused | U, B |
| AT-205 | Edit one floor, show another, undo | The other floor is unchanged; the view goes to the floor that undo changed | U, B |
| AT-206 | Draw above the floor below | Snaps to its corners while it is shown, not while it is hidden | U, B |
| AT-210 | Save versions, then change the project | Versions are unchanged, listed newest first, and removed with the project | U, B |
| AT-211 | Preview, restore, undo | Preview changes nothing; restore is exact and keeps the project name; undo is exact | U, B |
| AT-212 | Restore a damaged or newer version | Refused with a reason; nothing changes | U |
| AT-213 | Remove an image that a version still uses | Image data is kept until the version is deleted | U |
| AT-214 | Back up and import a project with versions | Floors, versions and their images return; Phase 1 files still import | U, B |
| AT-215 | Open a Phase 1 database | Projects and images are kept, and versions can be saved | U |

## Cases every later phase repeats

Run for every element type the phase adds, in every view that exists and applies.

| ID | Case | Expected | Level |
| --- | --- | --- | --- |
| AT-X1 | Create and edit it by typing only, without dragging | Stored values equal the typed values | U, B |
| AT-X2 | Make the same edit by typing and by dragging | Identical project data | U |
| AT-X3 | Select, multi-select, group, lock, duplicate, copy and delete it | Shared suite passes | U, B |
| AT-X4 | Edit it in one view | Every other view and the inspector show the new values, from the same derived geometry | B |
| AT-X5 | Undo all, redo all, reload, save a version and restore it, back up and import | Exact same project data each time | U, B |
| AT-X6 | Open a project saved by the previous phase | Upgraded with nothing lost; the original is kept until the upgrade is saved | U |

## Phase 3

| ID | Case | Expected | Level |
| --- | --- | --- | --- |
| AT-300 | Enter `14 ft`, `14' 6 1/2"`, `174.5 in`, `4.2 m` | 4267.2, 4432.3, 4432.3 and 4200 mm | U |
| AT-301 | Create a 14 ft × 12 ft room by typing, with 200 mm walls | Clear size 4267.2 × 3657.6; centrelines 4467.2 × 3857.6; 15.6077 m²; the canvas was never touched | U, B |
| AT-302 | Switch the display unit back and forth, visiting every field | Project data unchanged | U, B |
| AT-303 | Enter R3 as lengths 6000, 3000, 3000, 2000, 3000, 5000 with its angles | R3 exactly, 21.84 m² | U, B |
| AT-304 | Same list with the last length 4980 | Not created; reports a closing gap of 20 mm | U, B |
| AT-305 | Edit a dimension on the plan by clicking its number | Same result as AT-105 | B |
| AT-306 | Place a window centred on R1's 5000 wall, then 600 from a corner | 1200 window: offset 1900; then its near edge is 600 from the inside corner, offset 700 | U, B |
| AT-310 | Click, Shift-click, double-click, Escape | Select one; add and remove; detailed editing opens and nothing is deleted; mode closes, then selection clears | B |
| AT-311 | Selection box, left to right, then right to left | Only items fully inside; then everything touched | U, B |
| AT-312 | Ctrl/Cmd+A with the filter set to windows | All windows on the floor and nothing else | U, B |
| AT-313 | Click repeatedly where items overlap | Each is selected in turn, then the first again | U, B |
| AT-314 | Press on an item and move 3 pixels, then release | Selected, not moved | U, B |
| AT-320 | Rotate all of R1 with a door by 90° about its centre | 18.24 m²; the door's stored values unchanged | U |
| AT-321 | Duplicate R1 6000 mm to the right | 8 walls, 2 rooms of 18.24 m², no shared IDs, one undo step | U, B |
| AT-322 | Three 600 windows at offsets 100, 900 and 3000: distribute | Middle window at 1550, with gaps of 850 | U, B |
| AT-323 | Group, move, ungroup | Relative positions exact; members keep their IDs | U |
| AT-324 | Change thickness for walls with different heights | Thickness equal; heights unchanged | U, B |
| AT-325 | Move a wall connected to a locked wall so that the locked one would change | Refused, naming the locked wall | U, B |
| AT-326 | A set edit where one item would be invalid | Whole edit refused, naming that item; nothing changes | U |
| AT-330 | Delete by key, menu, toolbar and bin | Same result each way; message with working Undo | B |
| AT-331 | Delete a window; delete a wall that bounds a room; delete 11 items | No question; asks; asks | B |
| AT-332 | Drop an item near the bin but outside it | Moved, not deleted | B |
| AT-333 | Copy a door onto a wall too short for it | Refused with the wall's usable length | U, B |
| AT-334 | Compare the menu, toolbar, shortcuts and shortcut list | All come from one list; every listed shortcut works | U, B |
| AT-335 | Move 500 selected items | PRD target measured and recorded | M |

## Phase 4

| ID | Case | Expected | Level |
| --- | --- | --- | --- |
| AT-400 | Volume of R1's walls | 3.6 m² × 2.7 m = 9.72 m³ | U |
| AT-401 | Same, with one 900 × 2100 door | 9.72 − 0.378 = 9.342 m³ | U |
| AT-402 | Every solid from the reference shapes and 1,000 random plans | Closed, with no gaps or inside-out faces | U |
| AT-403 | Type a new room size with 3D open | 2D and 3D change in the same frame | B |
| AT-404 | Select in 2D, then in 3D | One selection, shown in both | B |
| AT-405 | Drag a wall in 3D | Camera does not move; one undo step; same data as the same move in 2D | B |
| AT-406 | Walk into a wall; walk through a door | Stopped; passes | U, B |
| AT-407 | 312-wall plan in 3D | PRD target measured and recorded | M |

## Phase 5

| ID | Case | Expected | Level |
| --- | --- | --- | --- |
| AT-500 | Choose Edit Wall in 3D for each wall of a rotated R1 | View is at right angles to the wall; a 5000 wall shows clear length 4800 | U, B |
| AT-501 | Elevation of R2's divided 5000 wall from outside | One continuous face | U, B |
| AT-502 | Type a window's height and distance in elevation | Exact values; 2D and 3D match | B |
| AT-503 | View the same window from the other side | Mirrored; stored values unchanged | U |
| AT-504 | Return to 3D | Same camera position, with changes shown | B |

## Phase 6

| ID | Case | Expected | Level |
| --- | --- | --- | --- |
| AT-600 | 600 × 400 niche, 200 deep, in a 300 wall | 0.048 m³ removed; not visible from the other side | U |
| AT-601 | Same niche 300 deep | Refused; it must be a through opening | U |
| AT-602 | Arch, ellipse and polygon cut-outs | Same outline in elevation and 3D; polygon areas exact; curves within 0.5 mm | U |
| AT-603 | 1200 high partition across R1 that does not divide the room | One room; its footprint is subtracted from net area | U, B |
| AT-604 | Glass partition: change tint, thickness and frame | Shown in 3D; kept after reload | B |
| AT-605 | Each door type and direction | Plan symbol, 3D and clear opening width agree | U, B |
| AT-606 | Pocket door without enough wall beside it | Refused with the length needed | U |
| AT-607 | Raise a 2000 × 1800 area by 450 with 3 risers | Risers of 150; 3.6 m² raised; the rest of the floor unchanged | U, B |
| AT-608 | Lower an area by 400 | Sunken floor with side faces; no gaps | U |
| AT-609 | Stair rising 2700 with 15 risers and a 250 going | Risers of 180; 14 goings; 3500 long; hole in the floor above | U |
| AT-610 | False ceiling with a 200 drop in a 2700 room | Clear height 2500 beneath it | U, B |

## Phase 7

| ID | Case | Expected | Level |
| --- | --- | --- | --- |
| AT-700 | Paint one side of a wall | Other side and neighbouring walls unchanged, in every view | U, B |
| AT-701 | R1 long inside face with a 1200 × 1000 window | 12.96 − 1.20 = 11.76 m² | U |
| AT-702 | Split a painted wall; rename and resize a room with a floor finish | Finish kept | U |
| AT-703 | HEX `#1560CC` | RGB 21, 96, 204, and back | U |
| AT-704 | 600 mm texture on a 4800 face | Repeats 8 times in elevation and 3D; unchanged when the wall moves | U |
| AT-705 | Turn wood grain; change roughness (transparency waits; see the roadmap log) | Visible in 3D; kept after reload | B |
| AT-706 | Delete a personal material that a project uses | The project still shows it | U, B |
| AT-707 | No licensed colour library installed | Pantone is not offered anywhere | B |
| AT-708 | Apply one colour to a mixed selection | Only the colour changes | U, B |

## Phase 8

R1's floor (4800 × 3800) with 597 × 597 tiles and 3 mm joints.

| ID | Case | Expected | Level |
| --- | --- | --- | --- |
| AT-800 | Tile centred both ways | 63 pieces: 35 full and 28 cut; end cuts 298.5 and 398.5 wide | U |
| AT-801 | Joint centred both ways | 64 pieces: 48 full and 16 cut, 98.5 wide and marked as slivers | U |
| AT-802 | AT-800 with 10% spare and boxes of 6, one tile for each cut piece | 70 tiles, 12 boxes | U |
| AT-803 | Every pattern, rotated, on R1 to R6 | No overlaps; pieces plus joints equal the net area within 0.0001 m² | U |
| AT-804 | Resize the room | A centred layout stays centred; counts update | U, B |
| AT-805 | Tile a wall with a window | Cut around the opening; elevation and 3D match | U, B |
| AT-806 | Start from each edge, a chosen wall and a typed point | First tile is exactly there | U |

## Phase 9

| ID | Case | Expected | Level |
| --- | --- | --- | --- |
| AT-900 | 900 wide cabinet, 18 mm board, one centre divider | Inside 864; two bays of 423 | U, B |
| AT-901 | Three equal drawer fronts in 720 with 3 mm gaps between them | 238 each | U |
| AT-902 | Fix one of those fronts at 300 | Other two 207 each | U |
| AT-903 | Fixed sizes larger than the space | Refused, stating the excess | U, B |
| AT-904 | Change width from 900 to 1200 | Board thickness and fixed sizes unchanged; shares recalculated in all four views | U, B |
| AT-905 | Change only the handles or countertop | Other parts unchanged | U, B |
| AT-906 | Place an item by dragging, and by typing the same position | Identical data | U, B |
| AT-907 | Two items 750 apart with an 800 walking width set | Warning showing 750 | U, B |
| AT-908 | Cabinet in the path of a door, and a drawer facing a wall 300 away | Both named in warnings | U |
| AT-909 | Import the same 1000 mm cube as GLB, GLTF and OBJ | Same size and a 1000 × 1000 plan symbol; OBJ asks for the unit | U, B |
| AT-910 | Damaged, oversized or unsupported model file | Refused with a reason; project unchanged | B |
| AT-911 | Library of 10,000 items | Search and scrolling stay responsive; measured and recorded | M |

## Phase 10

| ID | Case | Expected | Level |
| --- | --- | --- | --- |
| AT-1000 | Solar noon at an equinox, latitude 51.5° north | Sun due south, 38.5° high, within 0.5° | U |
| AT-1001 | Switch lights and time of day | Scene changes; day, evening and night are distinct | B, M |
| AT-1002 | Open a door and a drawer | Move to their limit; the project is not marked as changed | U, B |
| AT-1003 | Different photographs in two windows | Each only through its own window; the view shifts correctly as the viewer moves | B, M |
| AT-1004 | Save a viewpoint and reload | Same view | B |
| AT-1005 | Set eye height to 1200 | Camera is 1200 above the surface underfoot, including on a platform | U |
| AT-1006 | Furnished sample | PRD target measured and recorded | M |

## Phase 11

| ID | Case | Expected | Level |
| --- | --- | --- | --- |
| AT-1100 | 70 tiles at 4.50 each | 315.00, linked to the layout and the price | U, B |
| AT-1101 | Item with no price | Listed as "No price"; the total is marked incomplete | U, B |
| AT-1102 | Compare two versions | Same position and scale in both; neither is changed | B |
| AT-1103 | Delete an object that has a note | The user is told; undo restores both | U, B |

## Phase 12

| ID | Case | Expected | Level |
| --- | --- | --- | --- |
| AT-1200 | No provider configured | Automatic generation is not shown; everything else works | B |
| AT-1201 | Provider fails, times out or returns a damaged file | Clear message; project unchanged; images kept for another try | U, B |
| AT-1202 | A request would pass the spending limit | Not sent | U |
| AT-1203 | Known width of 800 entered | Model is exactly 800 wide, in proportion | U |
| AT-1204 | Finish the whole flow | Labelled approximate; correctable; has a plan symbol; saved to the personal library; works offline afterwards | B |
| AT-1205 | Swap one provider for another | No change outside the provider code | U |

## Phase 13

| ID | Case | Expected | Level |
| --- | --- | --- | --- |
| AT-1300 | Export a 5000 wall at 1:50 to PDF | 100 mm on the page | U, M |
| AT-1301 | Export quantities to CSV | Same values as on screen | U, B |
