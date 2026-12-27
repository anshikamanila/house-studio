import { deriveFloor, insideRings, type Point } from '@house/geometry';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  activeRooms, canJoinAt, createProject, createSample, drawThumbnail, planLengthChange, readProject, run, startHistory, undo,
  type Command, type FloorId, type History, type OpeningId, type VertexId, type WallId,
} from './index.ts';

type Omitted<T> = T extends { floorId: unknown } ? Omit<T, 'floorId'> : never;
type FloorCommand = Omitted<Command>;

/** A small driver so that tests read as steps on a plan. */
class Plan {
  history: History;
  private n = 0;
  readonly unique = () => String((this.n += 1));
  readonly floorId: FloorId;

  constructor() {
    const project = createProject({ name: 'Plan', now: new Date(0), unique: this.unique });
    this.history = startHistory(project);
    this.floorId = Object.values(project.floors)[0]?.id ?? 'floor_none';
  }
  get floor() {
    const floor = this.history.project.floors[this.floorId];
    if (!floor) throw new Error('no floor');
    return floor;
  }
  try(command: FloorCommand) {
    return run(this.history, { ...command, floorId: this.floorId }, this.unique);
  }
  do(command: FloorCommand) {
    const result = this.try(command);
    if (!result.ok) throw new Error(result.error.message);
    this.history = result.history;
    return this;
  }
  refuses(command: FloorCommand) {
    const before = this.history;
    const result = this.try(command);
    expect(result.ok).toBe(false);
    expect(this.history).toBe(before);
    return result.ok ? { message: '', entityIds: [] } : result.error;
  }
  draw(thickness: number, ...points: [number, number][]) {
    const segments = points.slice(1).map(([x, y], index) => ({ from: { x: points[index]?.[0] ?? 0, y: points[index]?.[1] ?? 0 }, to: { x, y } }));
    return this.do({ type: 'walls.add', segments, thickness, height: 2700 });
  }
  r1(thickness = 200) {
    return this.draw(thickness, [0, 0], [5000, 0], [5000, 4000], [0, 4000], [0, 0]);
  }
  r2() {
    return this.r1().draw(100, [3000, 0], [3000, 4000]);
  }
  /** The wall whose centreline midpoint is nearest to a point. */
  wall(x: number, y: number): WallId {
    const walls = [...deriveFloor(this.floor).walls.values()];
    const gap = (wall: { start: Point; end: Point }) => Math.hypot((wall.start.x + wall.end.x) / 2 - x, (wall.start.y + wall.end.y) / 2 - y);
    return walls.sort((a, b) => gap(a) - gap(b))[0]?.id as WallId;
  }
  vertex(x: number, y: number): VertexId {
    const found = Object.values(this.floor.vertices).find((v) => Math.hypot(v.x - x, v.y - y) < 0.01);
    if (!found) throw new Error(`no vertex at ${x}, ${y}`);
    return found.id;
  }
  door(wallId: WallId, offset: number, width = 900) {
    this.do({ type: 'opening.add', wallId, kind: 'door', offset, width, height: 2100, sill: 0 });
    return Object.keys(this.floor.openings).at(-1) as OpeningId;
  }
  areas() {
    return deriveFloor(this.floor).rooms.map((room) => Number((room.netArea / 1e6).toFixed(4)));
  }
  room(x: number, y: number) {
    const found = [...activeRooms(this.floor)].find(([, room]) => insideRings({ x, y }, room.net));
    const record = found && this.floor.rooms[found[0]];
    if (!record) throw new Error(`no room at ${x}, ${y}`);
    return record;
  }
  nameRoom(x: number, y: number, name: string) {
    return this.do({ type: 'room.rename', roomId: this.room(x, y).id, name });
  }
  get counts() {
    return { walls: Object.keys(this.floor.walls).length, vertices: Object.keys(this.floor.vertices).length, rooms: activeRooms(this.floor).size };
  }
}

let plan: Plan;
beforeEach(() => { plan = new Plan(); });

describe('drawing', () => {
  it('AT-101: 3000 mm at 30 degrees', () => {
    plan.draw(200, [0, 0], [3000 * Math.cos(Math.PI / 6), 3000 * Math.sin(Math.PI / 6)]);
    const wall = deriveFloor(plan.floor).walls.get(plan.wall(0, 0));
    expect(wall?.end).toEqual({ x: 2598.076, y: 1500 });
    expect(Math.abs((wall?.centreLength ?? 0) - 3000)).toBeLessThan(0.01);
  });
  it('AT-102: a closed chain shares corners and makes one room', () => {
    expect(plan.r1().counts).toEqual({ walls: 4, vertices: 4, rooms: 1 });
    expect(plan.areas()).toEqual([18.24]);
  });
  it('AT-108: a wall between two walls splits both', () => {
    expect(plan.r2().counts).toEqual({ walls: 7, vertices: 6, rooms: 2 });
    expect(plan.areas()).toEqual([10.83, 7.03]);
  });
  it('AT-109: a wall drawn across another meets it at one vertex', () => {
    plan.draw(200, [-1000, 0], [1000, 0]).draw(200, [0, -1000], [0, 1000]);
    expect(plan.counts).toEqual({ walls: 4, vertices: 5, rooms: 0 });
  });
  it('AT-110: a room can share a wall', () => {
    plan.r1().draw(200, [5000, 0], [9000, 0], [9000, 4000], [5000, 4000], [5000, 0]);
    expect(plan.counts).toEqual({ walls: 7, vertices: 6, rooms: 2 });
  });
  it('shares only the part that overlaps', () => {
    plan.r1().draw(200, [5000, 1000], [9000, 1000], [9000, 6000], [5000, 6000], [5000, 1000]);
    expect(plan.counts).toEqual({ walls: 9, vertices: 8, rooms: 2 });
  });
  it('refuses a wall drawn exactly over another, and one that is too short', () => {
    plan.r1();
    const add = (x: number) => ({ type: 'walls.add' as const, segments: [{ from: { x: 0, y: 0 }, to: { x, y: 0 } }], thickness: 200, height: 2700 });
    expect(plan.refuses(add(5000)).message).toMatch(/already a wall/);
    expect(plan.refuses(add(5)).message).toMatch(/at least 10 mm/);
  });
  it('AT-126: refuses to split a door, and names it', () => {
    plan.r1();
    const door = plan.door(plan.wall(2500, 0), 2500);
    const error = plan.refuses({ type: 'walls.add', segments: [{ from: { x: 3000, y: 0 }, to: { x: 3000, y: 4000 } }], thickness: 100, height: 2700 });
    expect(error.message).toMatch(/door is in the way/);
    expect(error.entityIds).toEqual([door]);
  });
  it('AT-127: a door beside a split keeps its ID and place', () => {
    plan.r1();
    const door = plan.door(plan.wall(2500, 0), 3500);
    const before = deriveFloor(plan.floor).openings.get(door)?.leftNear;
    plan.draw(100, [3000, 0], [3000, 4000]);
    expect(plan.floor.openings[door]).toMatchObject({ offset: 500, wallId: plan.wall(4000, 0) });
    expect(deriveFloor(plan.floor).openings.get(door)?.leftNear).toEqual(before);
  });
});

describe('lengths', () => {
  const setLength = (wallId: WallId, length: number, measure: 'centre' | 'left' = 'centre', fixed: 'start' | 'end' = 'start') =>
    ({ type: 'wall.setLength', wallId, measure, length, fixed }) as const;

  it('AT-104: a longer centreline keeps a rectangle', () => {
    plan.r1().do(setLength(plan.wall(2500, 0), 6000));
    expect(plan.areas()).toEqual([22.04]);
    expect(plan.vertex(6000, 4000)).toBeTruthy();
  });
  it('AT-105: clear length', () => {
    plan.r1().do(setLength(plan.wall(2500, 0), 5000, 'left'));
    expect(deriveFloor(plan.floor).walls.get(plan.wall(2600, 0))).toMatchObject({ centreLength: 5200, leftLength: 5000 });
    expect(plan.areas()).toEqual([19]);
  });
  it('can hold the other end', () => {
    plan.r1().do(setLength(plan.wall(2500, 0), 6000, 'centre', 'end'));
    expect(plan.vertex(-1000, 4000)).toBeTruthy();
  });
  it('AT-106: a partition moves and the overall size stays', () => {
    plan.r2().do(setLength(plan.wall(1500, 0), 3500));
    expect(plan.areas()).toEqual([12.73, 5.13]);
    expect(plan.vertex(5000, 0)).toBeTruthy();
    expect(plan.vertex(3500, 4000)).toBeTruthy();
  });
  it('AT-107: in a triangle only one corner moves, and only the centreline can be set', () => {
    plan.draw(200, [0, 0], [4000, 0], [0, 3000], [0, 0]);
    const wall = plan.wall(2000, 0);
    expect(planLengthChange(plan.floor, wall, 'start').square).toBe(false);
    expect(plan.refuses(setLength(wall, 3500, 'left')).message).toMatch(/angles/);
    plan.do(setLength(wall, 5000));
    expect([plan.vertex(0, 0), plan.vertex(5000, 0), plan.vertex(0, 3000)]).toHaveLength(3);
  });
  it('AT-112: thickness changes the clear area, not the centrelines', () => {
    plan.r1();
    for (const id of Object.keys(plan.floor.walls)) plan.do({ type: 'wall.update', wallId: id as WallId, thickness: 300 });
    expect(plan.areas()).toEqual([17.39]);
    expect(deriveFloor(plan.floor).walls.get(plan.wall(2500, 0))?.centreLength).toBe(5000);
  });
  it('AT-124: shortening stops exactly at a door', () => {
    plan.r1();
    const door = plan.door(plan.wall(2500, 0), 3000);
    expect(plan.refuses(setLength(plan.wall(2500, 0), 3999)).entityIds).toEqual([door]);
    plan.do(setLength(plan.wall(2500, 0), 4000));
  });
  it('doors keep their distance from the end that did not move', () => {
    plan.r1();
    const door = plan.door(plan.wall(2500, 0), 3000);
    const wall = plan.wall(2500, 0);
    plan.do(setLength(wall, 6000));
    expect(plan.floor.openings[door]?.offset).toBe(3000);
    plan.do(setLength(wall, 7000, 'centre', 'end'));
    expect(plan.floor.openings[door]?.offset).toBe(4000);
  });
  it('refuses a length that would turn the wall round', () => {
    plan.r1();
    expect(plan.refuses(setLength(plan.wall(2500, 0), 5)).message).toMatch(/at least 10 mm/);
  });
});

describe('moving and deleting', () => {
  it('AT-111: refuses a move that makes walls cross', () => {
    plan.r2();
    expect(plan.refuses({ type: 'vertex.move', vertexId: plan.vertex(0, 0), to: { x: 4000, y: 1000 } }).message).toMatch(/cross|angle/);
    expect(plan.refuses({ type: 'wall.move', wallId: plan.wall(3000, 2000), sideways: -3000 }).message).toBeTruthy();
  });
  it('moves a split wall in one piece and keeps the rooms square', () => {
    plan.r2().do({ type: 'wall.move', wallId: plan.wall(1500, 0), sideways: -500 });
    expect([plan.vertex(0, -500), plan.vertex(3000, -500), plan.vertex(5000, -500)]).toHaveLength(3);
    expect(plan.areas()).toEqual([2.85 * 4.3, 1.85 * 4.3].map((area) => Number(area.toFixed(4))));
  });
  it('merges a corner dropped on another, and joins one dropped on a wall', () => {
    plan.draw(200, [0, 0], [3000, 0], [3000, 3000], [0, 3000], [0, 200]);
    plan.do({ type: 'vertex.move', vertexId: plan.vertex(0, 200), to: { x: 0, y: 0 } });
    expect(plan.counts).toEqual({ walls: 4, vertices: 4, rooms: 1 });
    plan.draw(100, [1500, 0], [1500, 2000]).do({ type: 'vertex.move', vertexId: plan.vertex(1500, 2000), to: { x: 1500, y: 3000 } });
    expect(plan.counts).toEqual({ walls: 7, vertices: 6, rooms: 2 });
  });
  it('AT-113: deleting a wall removes its door and its room, and keeps used corners', () => {
    plan.r1();
    plan.door(plan.wall(2500, 0), 1000);
    plan.do({ type: 'wall.delete', wallId: plan.wall(2500, 0) });
    expect(plan.counts).toEqual({ walls: 3, vertices: 4, rooms: 0 });
    expect(plan.floor.openings).toEqual({});
    plan.do({ type: 'wall.delete', wallId: plan.wall(5000, 2000) });
    expect(plan.counts.vertices).toBe(3);
  });
  it('joins a straight run into one wall and keeps doors in place, whichever way each part runs', () => {
    for (const [first, second] of [[[0, 2000], [2000, 5000]], [[2000, 0], [2000, 5000]], [[0, 2000], [5000, 2000]], [[2000, 0], [5000, 2000]]] as const) {
      plan = new Plan();
      plan.draw(200, [first[0], 0], [first[1], 0]).draw(200, [second[0], 0], [second[1], 0]);
      const doors = [plan.door(plan.wall(1000, 0), 300), plan.door(plan.wall(3500, 0), 400)];
      const place = (id: OpeningId) => {
        const o = deriveFloor(plan.floor).openings.get(id);
        const door = plan.floor.openings[id];
        if (!o || door?.kind !== 'door') throw new Error('missing');
        const [hinge, side] = [door.hinge === 'start' ? 'Near' : 'Far', door.swingSide] as const;
        return { hinge: o[`${side}${hinge}`], other: o[`${side}${hinge === 'Near' ? 'Far' : 'Near'}`] };
      };
      const before = doors.map(place);
      plan.do({ type: 'vertex.join', vertexId: plan.vertex(2000, 0) });
      expect(plan.counts).toEqual({ walls: 1, vertices: 2, rooms: 0 });
      expect(doors.map(place)).toEqual(before);
    }
  });
  it('refuses to join a corner or walls of different thickness', () => {
    plan.r1();
    expect(canJoinAt(plan.floor, plan.vertex(0, 0))).toBe(false);
    expect(plan.refuses({ type: 'vertex.join', vertexId: plan.vertex(0, 0) }).message).toMatch(/straight line/);
    plan.draw(100, [8000, 0], [9000, 0]).draw(200, [9000, 0], [10000, 0]);
    expect(plan.refuses({ type: 'vertex.join', vertexId: plan.vertex(9000, 0) }).message).toMatch(/different/);
  });
});

describe('doors and windows', () => {
  const place = (offset: number, extra: Partial<{ kind: 'door' | 'window'; width: number; height: number; sill: number }> = {}) =>
    ({ type: 'opening.add', wallId: plan.wall(2500, 0), kind: 'door', offset, width: 900, height: 2100, sill: 0, ...extra }) as const;
  beforeEach(() => { plan.r1(); });

  it('AT-120, AT-121: the usable range is exact', () => {
    plan.refuses(place(99));
    plan.refuses(place(4001));
    plan.do(place(100)).do(place(4000));
  });
  it('AT-122: overlapping openings are refused, naming both', () => {
    const door = plan.door(plan.wall(2500, 0), 1000);
    expect(plan.refuses(place(1899)).entityIds).toContain(door);
    plan.do(place(1900));
  });
  it('AT-123: too high for the wall', () => {
    expect(plan.refuses(place(1000, { kind: 'window', sill: 1000, height: 1800 })).message).toMatch(/higher/);
    plan.do(place(1000, { kind: 'window', sill: 900, height: 1800 }));
  });
  it('AT-125: moving and turning a wall leaves the door data alone', () => {
    plan = new Plan().draw(200, [0, 0], [5000, 0]);
    const id = plan.door(plan.wall(2500, 0), 1000);
    const stored = plan.floor.openings[id];
    plan.do({ type: 'vertex.move', vertexId: plan.vertex(5000, 0), to: { x: 0, y: 5000 } });
    expect(plan.floor.openings[id]).toEqual(stored);
    expect(deriveFloor(plan.floor).openings.get(id)?.leftNear.x).toBeCloseTo(-100, 6);
    expect(deriveFloor(plan.floor).openings.get(id)?.leftNear.y).toBeCloseTo(1000, 6);
  });
  it('AT-128: hinge and swing belong to doors only', () => {
    const id = plan.door(plan.wall(2500, 0), 1000);
    plan.do({ type: 'opening.update', openingId: id, hinge: 'end', swingSide: 'right' });
    expect(plan.floor.openings[id]).toMatchObject({ hinge: 'end', swingSide: 'right' });
    plan.do(place(3000, { kind: 'window', height: 1200, sill: 900 }));
    const window = Object.values(plan.floor.openings).find((each) => each.kind === 'window');
    if (window) plan.refuses({ type: 'opening.update', openingId: window.id, hinge: 'end' });
  });
});

describe('room identity', () => {
  it('AT-132: a name survives moves and resizing', () => {
    plan.r1().nameRoom(2500, 2000, 'Study');
    const { id } = plan.room(2500, 2000);
    plan.do({ type: 'wall.move', wallId: plan.wall(5000, 2000), sideways: -1500 }).do({ type: 'wall.setLength', wallId: plan.wall(0, 2000), measure: 'centre', length: 6000, fixed: 'start' });
    expect(plan.room(2500, 1000)).toMatchObject({ id, name: 'Study' });
  });
  it('AT-133: one part of a split room keeps the name', () => {
    plan.r1().nameRoom(2500, 2000, 'Study').draw(100, [3000, 0], [3000, 4000]);
    expect([plan.room(1000, 2000).name, plan.room(4000, 2000).name].sort()).toEqual(['Room 1', 'Study']);
    expect(plan.room(1000, 2000).name).toBe('Study');
  });
  it('AT-134: a redrawn wall brings the name back', () => {
    plan.r1().nameRoom(2500, 2000, 'Study').do({ type: 'wall.delete', wallId: plan.wall(2500, 0) });
    expect(activeRooms(plan.floor).size).toBe(0);
    plan.draw(200, [0, 0], [5000, 0]);
    expect(plan.room(2500, 2000).name).toBe('Study');
  });
  it('AT-135: removing a partition leaves one room, named after the larger', () => {
    plan.r2().nameRoom(1000, 2000, 'Large').nameRoom(4000, 2000, 'Small').do({ type: 'wall.delete', wallId: plan.wall(3000, 2000) });
    expect(plan.areas()).toEqual([18.24]);
    expect(plan.room(1000, 2000).name).toBe('Large');
    plan.draw(100, [3000, 0], [3000, 4000]);
    expect([plan.room(1000, 2000).name, plan.room(4000, 2000).name]).toEqual(['Large', 'Small']);
  });
  it('a new neighbour does not inherit a name', () => {
    plan.r1().nameRoom(2500, 2000, 'Study');
    plan.do({ type: 'wall.delete', wallId: plan.wall(0, 2000) }).draw(200, [5000, 0], [9000, 0], [9000, 4000], [5000, 4000]);
    expect(plan.room(7000, 2000).name).toBe('Room 1');
  });
  it('undo restores identity exactly', () => {
    plan.r1().nameRoom(2500, 2000, 'Study');
    const before = plan.history.project;
    plan.draw(100, [3000, 0], [3000, 4000]);
    expect(undo(plan.history).project).toEqual(before);
  });
});

describe('plan image', () => {
  const asset = { id: 'asset_1', fileName: 'plan.png', mimeType: 'image/png', pixelWidth: 1000, pixelHeight: 800, byteSize: 10 } as const;
  beforeEach(() => { plan.r1().do({ type: 'image.set', asset, origin: { x: 0, y: 4000 }, mmPerPixel: 5 }); });

  it('AT-153: calibration leaves walls alone', () => {
    const walls = plan.floor.walls;
    plan.do({ type: 'image.calibrate', first: { x: 0, y: 0 }, second: { x: 400, y: 0 }, distance: 3200 });
    expect(plan.floor.underlay).toMatchObject({ mmPerPixel: 8, calibrated: true, origin: { x: 0, y: 4000 } });
    expect(plan.floor.walls).toBe(walls);
  });
  it('refuses points that are too close, and moving a locked image', () => {
    expect(plan.refuses({ type: 'image.calibrate', first: { x: 0, y: 0 }, second: { x: 19, y: 0 }, distance: 100 }).message).toMatch(/too close/);
    plan.do({ type: 'image.update', locked: true });
    expect(plan.refuses({ type: 'image.update', origin: { x: 1, y: 1 } }).message).toMatch(/locked/);
  });
  it('drops the file entry with the image, and undo restores it', () => {
    plan.do({ type: 'image.remove' });
    expect(plan.history.project.assets).toEqual({});
    expect(Object.keys(undo(plan.history).project.assets)).toEqual(['asset_1']);
  });
});

describe('sample project', () => {
  it('AT-162: is valid, has four named rooms and is new each time', () => {
    const [a, b] = ['a', 'b'].map((prefix) => {
      let n = 0;
      return createSample({ now: new Date(0), unique: () => `${prefix}${(n += 1)}` });
    });
    expect(a && readProject(JSON.parse(JSON.stringify(a))).status).toBe('ok');
    expect(a?.id).not.toBe(b?.id);
    const floor = a && Object.values(a.floors)[0];
    expect(floor && [...activeRooms(floor).keys()].map((id) => floor.rooms[id]?.name).sort()).toEqual(['Bathroom', 'Bedroom', 'Hall', 'Living and kitchen']);
    expect(a && drawThumbnail(a)?.viewBox).toBe('-150 -7150 10300 7300');
  });
  it('an empty project has no thumbnail', () => {
    expect(drawThumbnail(plan.history.project)).toBeNull();
  });
});
