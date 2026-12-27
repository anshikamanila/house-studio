# House Studio: Acceptance Tests

Status: **approved 2026-12-27**. Covers Phases 0 and 1. Later phases add their cases before they start.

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

The image parts of AT-003 and AT-004 are covered at unit level. Their browser checks join AT-152 in Phase 1, when images can be imported.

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
