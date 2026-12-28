import { holesOn, openingsOn } from '@house/finishes';
import { deriveFloor, distance, faceOf, panels, signedArea, sliceAlong, triangulate, type DerivedWall, type Point } from '@house/geometry';
import type { Floor, WallId } from '@house/model';
import { addPolygon, lift, newMesh, type Mesh } from './mesh.ts';

/** A wall as a closed solid with its openings cut through. `cut` shows only the part below a height. */
export function wallSolid(floor: Floor, wall: DerivedWall, cut = Infinity): Mesh {
  const mesh = newMesh();
  // The walls that meet here already cover all of a wall shorter than its junctions.
  if (signedArea(wall.outline) <= 0) return mesh;
  const height = Math.min(floor.walls[wall.id as WallId]?.height ?? 0, cut);
  const { openings } = deriveFloor(floor);
  const holes = openingsOn(floor, wall.id).filter((opening) => opening.sill < height).map((opening) => ({ ...opening, top: Math.min(height, opening.sill + opening.height) }));

  // Above and below, the outline is interrupted by openings that reach that far.
  // A cut wall has a dark top, as in a drawing of a section.
  const shade = cut < (floor.walls[wall.id as WallId]?.height ?? 0) ? 0.3 : 0.9;
  const cap = (level: number, gaps: { offset: number; width: number }[], up: boolean) => {
    let from = -Infinity;
    for (const to of [...gaps.sort((a, b) => a.offset - b.offset), null]) {
      const ring = sliceAlong(wall.outline, wall.start, wall.direction, from === -Infinity ? -1e9 : from, to ? to.offset : 1e9);
      for (const triangle of ring.length > 2 ? triangulate([ring]) : []) addPolygon(mesh, (up ? triangle : [...triangle].reverse()).map((p) => lift(p, level)), [], up ? shade : 1);
      if (to) from = to.offset + to.width;
    }
  };
  cap(0, holes.filter((hole) => hole.sill === 0), false);
  cap(height, holes.filter((hole) => hole.top >= height), true);

  const faces = [faceOf(wall, 'left'), faceOf(wall, 'right')].map((face) => ({ face, end: { x: face.origin.x + face.direction.x * face.length, y: face.origin.y + face.direction.y * face.length } }));
  wall.outline.forEach((a, index) => {
    const b = wall.outline[(index + 1) % wall.outline.length] ?? a;
    const own = faces.find(({ face, end }) => distance(face.origin, a) < 1e-6 && distance(end, b) < 1e-6);
    // At a sharp junction a very short wall can have a face that runs backwards. It holds nothing, so it is a plain side.
    if (!own || own.face.length <= 0) {
      addPolygon(mesh, [lift(a, 0), lift(b, 0), lift(b, height), lift(a, height)]);
      return;
    }
    const { origin, direction, length } = own.face;
    for (const ring of panels(length, 0, height, holesOn(floor, own.face))) {
      addPolygon(mesh, ring.map(({ x, y }) => lift({ x: origin.x + direction.x * x, y: origin.y + direction.y * x }, y)));
    }
  });

  for (const { id, sill, top } of holes) {
    const opening = openings.get(id);
    if (!opening) continue;
    const { leftNear, leftFar, rightNear, rightFar } = opening;
    const side = (a: Point, b: Point) => { addPolygon(mesh, [lift(a, sill), lift(b, sill), lift(b, top), lift(a, top)]); };
    side(rightNear, leftNear);
    side(leftFar, rightFar);
    if (sill > 0) addPolygon(mesh, [rightNear, rightFar, leftFar, leftNear].map((p) => lift(p, sill)));
    if (top < height) addPolygon(mesh, [leftNear, leftFar, rightFar, rightNear].map((p) => lift(p, top)));
  }
  return mesh;
}
