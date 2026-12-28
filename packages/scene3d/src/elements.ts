import { areasOf } from '@house/finishes';
import { beamRing, columnRing, joinedCells, type Point } from '@house/geometry';
import { areaRings, beamTop, columnTop, stairOf, stepsOf, undersideOf, type Element, type Floor } from '@house/model';
import { addPolygon, addPrism, addSides, lift, newMesh, type Mesh } from './mesh.ts';

export const TREAD_THICKNESS = 40;

/** The flat parts that a person stands on or looks up at, and everything else. */
export interface ElementMesh { flat: Mesh; sides: Mesh }

/** An element as triangles. `cut` shows only the part below a height. */
export function elementMesh(floor: Floor, element: Element, holes: readonly Point[][], cut = Infinity): ElementMesh {
  const [flat, sides] = [newMesh(), newMesh()];
  switch (element.kind) {
    case 'item': break; // drawn from its own parts, in items.ts
    case 'column': addPrism(sides, columnRing(element), element.base, Math.min(cut, columnTop(floor, element))); break;
    case 'beam': {
      const top = beamTop(floor, element);
      addPrism(sides, beamRing(element), top - element.depth, Math.min(cut, top));
      break;
    }
    case 'stair':
      for (const { ring, level } of stairOf(element).treads) {
        const bottom = element.style === 'solid' ? 0 : level - TREAD_THICKNESS;
        addPrism(sides, ring, bottom, Math.min(cut, level));
      }
      break;
    case 'ceiling': {
      const bottom = undersideOf(floor, element);
      if (bottom >= cut) break;
      const rings = areaRings(floor, element.outline) ?? [];
      const [own] = areasOf(floor, holes).elements.get(element.id)?.parts ?? [];
      for (const cell of joinedCells(own?.cells ?? [])) {
        addPolygon(flat, [...cell].reverse().map((p) => lift(p, bottom)), [...cell].reverse());
        addPolygon(sides, cell.map((p) => lift(p, bottom + element.thickness)), cell);
      }
      addSides(sides, rings, bottom, bottom + element.thickness);
      break;
    }
    case 'platform': {
      const rings = areaRings(floor, element.outline) ?? [];
      const steps = stepsOf(element);
      for (const { level, cells } of areasOf(floor, holes).elements.get(element.id)?.parts ?? []) {
        for (const cell of joinedCells(cells)) addPolygon(flat, cell.map((p) => lift(p, level)), cell);
      }
      if (element.height > 0) addSides(sides, rings, 0, element.height);
      // A sunken floor is seen from inside.
      else addSides(sides, rings.map((ring) => [...ring].reverse()), element.height, 0);
      for (const { ring, level } of steps) addSides(sides, [ring], Math.min(0, element.height), level);
    }
  }
  return { flat, sides };
}
