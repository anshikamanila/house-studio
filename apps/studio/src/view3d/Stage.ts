import { areasOf, faceBase, faceHeight, openingsOn, surfacesOf } from '@house/finishes';
import { boundsOf, cutAway, deriveFloor, dot, joinedCells, leftOf, subtract, triangulate, wallRun, type DerivedWall, type Point } from '@house/geometry';
import { modelOf, buildItem, partsOf, type PartInfo } from '@house/furniture';
import { includes, planDrag, planSlide, slideItem, type Plan, type Selection } from '@house/interaction';
import {
  activeRooms, areaRings, beamTop, ceilingOf, columnTop, elementsOf, footprintOf, hostOf, itemBase, itemFrame, itemRing, stairHoles, stairOf, undersideOf,
  type Element, type FaceRef, type Floor, type FloorId, type GlassSpec, type Item, type Material, type OpeningId, type Project, type RoomId, type WallId,
} from '@house/model';
import {
  EYE_HEIGHT, SHUT, addPolygon, elementMesh, itemMeshes, lift, liningMesh, newMesh, openingPieces, surfaceMesh, thresholds, walk, wallFrame, wallSolid, type Mesh as Triangles, type Part, type Standing,
} from '@house/scene3d';
import {
  BoxGeometry, Color, DirectionalLight, Group, HemisphereLight, Mesh, MeshStandardMaterial, NeutralToneMapping, PCFShadowMap, PMREMGenerator, PerspectiveCamera,
  Plane, Raycaster, Scene, Vector2, Vector3, WebGLRenderer, type Object3D,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { textureOf } from '../materials/textures.ts';
import { useModelScenes } from '../models/scenes.ts';
import { METRE, geometryOf, mapOf, toPlanPoint, toScene } from './geometry.ts';

export type WallStyle = 'whole' | 'near' | 'cut';
export interface StageState {
  /** What is shown, which may be the preview of a drag. */
  project: Project;
  /** The stored project, which edits start from. */
  base: Project;
  floorId: FloorId;
  selected: readonly Selection[];
  editing: boolean;
  walls: WallStyle;
  allFloors: boolean;
  openDoors: boolean;
  /** Opens the doors, drawers and lids of furniture. */
  openItems: boolean;
  /** Something from the library is about to be placed. */
  placing: boolean;
  /** Shows false ceilings from outside as well. */
  ceilings: boolean;
  snap: boolean;
}
export interface Picked { item: Selection | null; floorId: FloorId; shift: boolean; face?: FaceRef; middle?: number; /** Where it was hit on the plan, a little in front of a wall. */ at?: Point }
interface Events {
  onPick: (picked: Picked) => void;
  onOpen: (picked: Picked) => void;
  /** Where the pointer is while something is being placed. */
  onHover: (at: Point | null) => void;
  /** Called while an item is dragged. `done` is true on release. */
  onDrag: (plan: Plan, done: boolean) => void;
  onDragCancelled: () => void;
  onWalk: (walking: boolean) => void;
  /** The walker has taken the stairs to another floor. */
  onFloor: (id: FloorId) => void;
}
export interface CameraPlace {
  position: [number, number, number];
  target: [number, number, number];
  /** The shape of the view that this place was worked out for, until the user moves the camera. */
  fitted?: number | null;
}

const CUT_HEIGHT = 1200;
const DRAG_START = 4; // pixels
const WALK_SPEED = 2600; // mm a second
/** What a mesh stands for, for clicking. */
interface Pick { floorId: FloorId; item: Selection; wallId?: WallId }
interface Outwards { at: Vector3; normal: Vector3 }
interface Drag { items: Selection[]; grabbed: Pick; from: Vector2; plane: Plane; start: Vector3; moved: boolean; plan: Plan | null }

const pickOf = (object: Object3D) => object.userData.pick as Pick | undefined;

/** Draws the house and reports what the pointer does. It never changes the project, and nothing is read back from its meshes but IDs. */
export class Stage {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(45, 1, 0.05, 600);
  private readonly controls: OrbitControls;
  private readonly sun = new DirectionalLight('#fff6ea', 1.9);
  private readonly sky = new HemisphereLight('#ffffff', '#b8b2a8', 0.75);
  private readonly ground = new Mesh(groundWith([]), new MeshStandardMaterial({ roughness: 1 }));
  private readonly house = new Group();
  private readonly outline = new LineSegments2(new LineSegmentsGeometry(), new LineMaterial({ linewidth: 3, depthTest: false, transparent: true }));
  private readonly made = new Map<string, Object3D>();
  /** Where each item stands, so that moving one does not build it again. */
  private readonly spots = new Map<string, { at: [number, number, number]; angle: number; outwards: Outwards | null }>();
  private readonly plain: Record<'plaster' | 'floor' | 'frame' | 'leaf' | 'glass' | 'metal', MeshStandardMaterial>;
  private readonly finishes = new Map<string, MeshStandardMaterial>();
  private readonly observer: ResizeObserver;
  private readonly environment;
  private state: StageState | null = null;
  private drag: Drag | null = null;
  private press: Vector2 | null = null;
  private frame = 0;
  private shadowsStale = true;
  private groundKey = '';
  private walking: { now: Standing; /** The height of the eyes above the zero level, which follows steps smoothly. */ eye: number; yaw: number; pitch: number; keys: Set<string>; before: CameraPlace; last: number } | null = null;
  private flight: { from: CameraPlace; to: CameraPlace; began: number; then: () => void } | null = null;

  constructor(private readonly host: HTMLElement, private readonly events: Events, start: CameraPlace | null) {
    this.renderer = new WebGLRenderer({ antialias: true });
    this.renderer.toneMapping = NeutralToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false; // moving the camera leaves shadows as they are
    this.renderer.setPixelRatio(Math.min(2, devicePixelRatio));
    this.renderer.domElement.className = 'block h-full w-full touch-none';
    host.append(this.renderer.domElement);

    const generator = new PMREMGenerator(this.renderer);
    this.environment = generator.fromScene(new RoomEnvironment(), 0.04);
    generator.dispose();
    this.scene.environment = this.environment.texture;
    this.scene.environmentIntensity = 0.35;

    const solid = (roughness: number) => new MeshStandardMaterial({ roughness, vertexColors: true });
    this.plain = {
      plaster: solid(0.95), floor: solid(0.9),
      frame: new MeshStandardMaterial({ color: '#f2f1ed', roughness: 0.5 }), leaf: new MeshStandardMaterial({ color: '#f4f3ef', roughness: 0.55 }),
      glass: new MeshStandardMaterial({ color: '#c4dbe2', roughness: 0.05, transparent: true, opacity: 0.22 }), metal: new MeshStandardMaterial({ color: '#8c8f92', roughness: 0.35, metalness: 0.9 }),
    };
    this.ground.receiveShadow = true;
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0002;
    this.sun.shadow.normalBias = 0.03;
    this.outline.renderOrder = 10;
    this.outline.frustumCulled = false;
    this.scene.add(this.sky, this.sun, this.sun.target, this.ground, this.house, this.outline);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.maxPolarAngle = Math.PI * 0.495;
    this.controls.minDistance = 0.5;
    this.controls.maxDistance = 200;
    this.controls.addEventListener('change', this.render);
    this.controls.addEventListener('start', () => { this.fitted = null; });
    if (start) this.setCamera(start);
    this.placed = start !== null;
    this.fitted = start?.fitted ?? null;

    const canvas = this.renderer.domElement;
    // Seen before the camera controls, so that a press on a chosen item can keep the camera still.
    host.addEventListener('pointerdown', this.onDown, true);
    canvas.addEventListener('pointermove', this.onMove);
    canvas.addEventListener('pointerup', this.onUp);
    canvas.addEventListener('pointercancel', this.cancelDrag);
    canvas.addEventListener('pointerleave', this.onLeave);
    canvas.addEventListener('dblclick', this.onDouble);
    canvas.addEventListener('contextmenu', prevent);
    addEventListener('keydown', this.onKey, true);
    addEventListener('keyup', this.onKeyUp, true);
    addEventListener('blur', this.releaseKeys);
    this.observer = new ResizeObserver(this.resize);
    this.observer.observe(host);
    this.resize();
  }
  private placed: boolean;
  private fitted: number | null;

  dispose() {
    cancelAnimationFrame(this.frame);
    this.observer.disconnect();
    this.host.removeEventListener('pointerdown', this.onDown, true);
    removeEventListener('keydown', this.onKey, true);
    removeEventListener('keyup', this.onKeyUp, true);
    removeEventListener('blur', this.releaseKeys);
    this.controls.dispose();
    for (const object of this.made.values()) release(object);
    for (const material of [...Object.values(this.plain), ...this.finishes.values()]) material.dispose();
    this.outline.geometry.dispose();
    this.outline.material.dispose();
    this.ground.geometry.dispose();
    this.ground.material.dispose();
    this.environment.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  /** Where the camera is, to return to later. While walking it is where the walk began from. */
  get place(): CameraPlace | null {
    return this.placed ? this.where : null; // nothing has been shown yet
  }
  private get where(): CameraPlace {
    return this.walking?.before ?? { position: this.camera.position.toArray(), target: this.controls.target.toArray(), fitted: this.fitted };
  }
  private setCamera({ position, target }: CameraPlace) {
    this.camera.position.fromArray(position);
    this.controls.target.fromArray(target);
    this.controls.update();
  }

  setColours(colours: { scene: string; ground: string; plaster: string; floor: string; accent: string }) {
    this.scene.background = new Color(colours.scene);
    this.ground.material.color.set(colours.ground);
    this.plain.plaster.color.set(colours.plaster);
    this.plain.floor.color.set(colours.floor);
    this.outline.material.color.set(colours.accent);
    this.render();
  }

  // ---- Building the scene --------------------------------------------------

  update(state: StageState) {
    const first = this.state === null;
    const movedFloor = !first && this.state?.floorId !== state.floorId;
    this.state = state;
    this.rebuild();
    const reshaped = this.fitted !== null && Math.abs(this.fitted - this.camera.aspect) > 0.01;
    const followed = this.walking?.now.floorId === state.floorId;
    if (movedFloor && this.walking && !followed) this.stopWalking();
    if ((first && (!this.placed || reshaped)) || (movedFloor && !this.walking)) this.fit();
    this.render();
  }

  private rebuild() {
    const { state } = this;
    if (!state) return;
    this.shadowsStale = true;
    const { project, floorId } = state;
    const inside = this.walking !== null;
    const cut = state.walls === 'cut' && !inside ? CUT_HEIGHT : Infinity;
    const wanted = new Map<string, () => Object3D>();
    const index = project.floorOrder.indexOf(floorId);
    const stairs = project.floorOrder.some((id) => stairHoles(project, id).length > 0);
    const floors: Floor[] = [];
    this.spots.clear();
    project.floorOrder.forEach((id, at) => {
      const floor = project.floors[id];
      // The floors below hold the shown one up. Floors above would hide it.
      // From inside, the next floors can be seen up and down the stairs.
      const near = inside && Math.abs(at - index) === 1 && stairs;
      if (floor && (id === floorId || near || (state.allFloors && !inside) || (state.allFloors && at < index))) {
        floors.push(floor);
        this.addFloor(wanted, project, floor, id === floorId ? cut : Infinity, inside);
      }
    });
    for (const [key, object] of this.made) {
      if (wanted.has(key)) continue;
      this.house.remove(object);
      release(object);
      this.made.delete(key);
    }
    for (const [key, make] of wanted) {
      if (this.made.has(key)) continue;
      const object = make();
      this.made.set(key, object);
      this.house.add(object);
    }
    for (const [key, { at, angle, outwards }] of this.spots) {
      const object = this.made.get(key);
      object?.position.set(...at);
      if (object) object.rotation.y = angle;
      if (object) object.userData.outwards = outwards;
    }
    this.drawOutline();
    const [lowest] = floors;
    this.ground.position.y = (lowest?.elevation ?? 0) * METRE - 0.02;
    // The ground is open where a floor goes below it.
    const pits = lowest ? elementsOf(lowest, 'platform').filter((element) => element.height < 0).flatMap((element) => triangulate(areaRings(lowest, element.outline) ?? [])).concat(sunkenIn(lowest)) : [];
    if (coordinates(pits.flat()) !== this.groundKey) {
      this.groundKey = coordinates(pits.flat());
      this.ground.geometry.dispose();
      this.ground.geometry = groundWith(pits);
    }
    this.placeSun();
  }

  private addFloor(wanted: Map<string, () => Object3D>, project: Project, floor: Floor, cut: number, inside: boolean) {
    const derived = deriveFloor(floor);
    const base = `${floor.id} ${floor.elevation}`;
    const at = (object: Object3D) => {
      object.position.y = floor.elevation * METRE;
      return object;
    };
    const outwards = new Map<string, Outwards | null>();
    for (const wall of derived.walls.values()) {
      const wallId = wall.id as WallId;
      const own = openingsOn(floor, wall.id);
      const out = outwardsOf(wall, floor.elevation);
      outwards.set(wall.id, out);
      const stored = floor.walls[wallId];
      if (!stored) continue;
      const pick: Pick = { floorId: floor.id, item: { kind: 'wall', id: wallId }, wallId };
      const shape = `${coordinates(wall.outline)} ${stored.height} ${cut} ${JSON.stringify(own.map((opening) => [
        opening.offset, opening.width, opening.sill, opening.height, ...(opening.kind === 'cutout' ? [opening.spec.shape, opening.spec.niche, opening.materialId !== null] : []),
      ]))} ${out ? 'out' : ''}`;
      if (stored.frame || stored.glass) {
        const { construction, frame, glass } = stored;
        wanted.set(`frame ${base} ${wall.id} ${shape} ${JSON.stringify([construction, frame, glass, faceBase(floor, wall, 'left'), faceBase(floor, wall, 'right')])}`, () => {
          const group = new Group();
          const parts = wallFrame(floor, wall, cut);
          if (parts && frame) group.add(this.solid(parts.frame, this.finish(plainMaterial(frame.colour, construction === 'timber' ? 0 : 0.5), false), pick, null));
          if (parts?.panes) group.add(this.pane(parts.panes.mesh, parts.panes.glass, pick));
          group.userData.outwards = out;
          return at(group);
        });
        if (construction === 'glass') continue;
      }
      wanted.set(`wall ${base} ${wall.id} ${shape}`, () => at(this.solid(wallSolid(floor, wall, cut, true), this.plain.plaster, pick, out)));
    }
    for (const opening of derived.openings.values()) {
      const stored = floor.openings[opening.id as OpeningId];
      if (!stored || stored.sill >= cut) continue;
      const material = stored.materialId ? project.materials[stored.materialId] : undefined;
      const open = this.state?.openDoors ?? false;
      wanted.set(`opening ${base} ${JSON.stringify(stored)} ${coordinates([opening.leftNear, opening.leftFar, opening.rightNear])} ${cut} ${open} ${lookKey(material)} ${opening.wall.leftRoom === null} ${opening.wall.rightRoom === null}`, () => {
        const group = new Group();
        const pick: Pick = { floorId: floor.id, item: { kind: 'opening', id: stored.id }, wallId: stored.wallId };
        for (const { role, mesh, glass } of openingPieces(floor, opening, { open, cut })) {
          if (role === 'glass') group.add(this.pane(mesh, glass, pick));
          else group.add(this.solid(mesh, material && (role === 'leaf' || (stored.kind !== 'door' && role === 'frame')) ? this.finish(material, false) : this.plain[role], pick, null));
        }
        if (material && stored.kind === 'cutout') group.add(this.solid(liningMesh(floor, stored, cut), this.finish(material, false), pick, null));
        // An unseen box, so that a click anywhere in the opening finds it.
        const top = Math.min(cut, stored.sill + stored.height);
        const { wall } = opening;
        const middle = { x: (opening.leftNear.x + opening.rightFar.x) / 2, y: (opening.leftNear.y + opening.rightFar.y) / 2 };
        const area = new Mesh(new BoxGeometry(stored.width * METRE, (top - stored.sill) * METRE, wall.thickness * METRE), this.plain.glass);
        placePart(area, { centre: lift(middle, (stored.sill + top) / 2), angle: Math.atan2(wall.direction.y, wall.direction.x) });
        area.visible = false;
        area.userData.pick = pick;
        area.userData.unseen = true;
        group.add(area);
        group.userData.outwards = outwards.get(stored.wallId);
        return at(group);
      });
    }

    // A box in the floor needs a hole to be seen in.
    const holes = [...stairHoles(project, floor.id), ...sunkenIn(floor)];
    const surfaces = surfacesOf(floor, holes);
    // A finish covers the same area exactly, so only one of the two is drawn. Both can be clicked.
    const covered = new Set(surfaces.filter((surface) => project.materials[surface.finish.materialId]).map((surface) => surface.key));
    const { floors, ceilings, elements } = areasOf(floor, holes);
    const plainArea = (cells: readonly Point[][], level: number, down: boolean, pick: Pick, hidden: boolean) => {
      const mesh = this.solid(flat(cells, level, down), down ? this.plain.plaster : this.plain.floor, pick, null);
      if (hidden) hide(mesh);
      return at(mesh);
    };
    const stairways = elementsOf(floor, 'stair').map((stair) => ({ rise: stair.rise, parts: stairOf(stair).parts }));
    for (const [id, room] of activeRooms(floor)) {
      const pick: Pick = { floorId: floor.id, item: { kind: 'room', id } };
      const own = floors.get(id) ?? [];
      const hidden = covered.has(`floor ${id}`);
      wanted.set(`floor ${base} ${id} ${hidden} ${coordinates(own.flat())}`, () => plainArea(own, 0, false, pick, hidden));
      if (!inside) continue;
      const [above, level, bare] = [ceilings.get(id) ?? [], ceilingOf(floor, id), covered.has(`ceiling ${id}`)];
      wanted.set(`ceiling ${base} ${id} ${bare} ${level} ${coordinates(above.flat())}`, () => {
        const mesh = plainArea(above, level, true, pick, bare);
        mesh.castShadow = false;
        return mesh;
      });
      // One unseen lid that reaches over the walls keeps the sun out. Light would shine through the seams between ceiling, beams and walls.
      const open = stairways.filter(({ rise }) => rise >= level).flatMap(({ parts }) => parts);
      const lid = open.reduce<Point[][]>((cells, part) => cutAway(cells, part), triangulate(room.net.length > 1 ? room.net : [room.centreline]));
      wanted.set(`lid ${base} ${id} ${level} ${coordinates(lid.flat())}`, () => {
        return at(this.solid(flat(lid, level, true), COVERED, null, null));
      });
    }
    const twins = new Map<string, number>();
    for (const element of Object.values(floor.elements)) {
      if (element.kind === 'item') {
        this.addItem(wanted, twins, project, floor, element, cut, outwards);
        continue;
      }
      if (element.kind === 'ceiling' && !this.showsCeiling(element, inside)) continue;
      const pick: Pick = { floorId: floor.id, item: { kind: 'element', id: element.id } };
      const parts = elements.get(element.id)?.parts ?? [];
      const finished = parts.some((_, index) => covered.has(`${element.kind === 'ceiling' ? 'ceiling' : 'floor'} ${element.id} ${index}`));
      const material = 'materialId' in element && element.materialId ? project.materials[element.materialId] : undefined;
      const [bottom, top] = extentOf(floor, element);
      const key = `element ${base} ${JSON.stringify({ ...element, name: '', locked: false })} ${coordinates(footprintOf(floor, element))} ${bottom} ${top} ${cut} ${finished} ${coordinates(parts.flatMap(({ cells }) => cells.flat()))} ${lookKey(material)}`;
      wanted.set(key, () => {
        const made = elementMesh(floor, element, holes, cut);
        const group = new Group();
        group.add(this.solid(made.sides, material ? this.finish(material, false) : this.plain.plaster, pick, null));
        const face = this.solid(made.flat, element.kind === 'ceiling' ? this.plain.plaster : this.plain.floor, pick, null);
        if (finished) hide(face);
        group.add(face);
        return at(group);
      });
    }
    const doorways = thresholds(floor);
    if (doorways.length > 0) wanted.set(`doorways ${base} ${coordinates(doorways.flat())}`, () => at(this.solid(flat(doorways, 0), this.plain.floor, null, null)));

    for (const surface of surfaces) {
      const material = project.materials[surface.finish.materialId];
      const [first] = surface.refs;
      const lowered = first?.on === 'element' ? floor.elements[first.elementId] : undefined;
      if (!material || (surface.on === 'ceiling' && !(lowered ? this.showsCeiling(lowered, inside) : inside))) continue;
      const starts = surface.finish.kind === 'tiles' && surface.finish.origin.at === 'wall' ? derived.walls.get(surface.finish.origin.wallId) : undefined;
      const [ref] = surface.refs;
      const key = `finish ${base} ${surface.key} ${cut} ${JSON.stringify([surface.cells, surface.finish, surface.wall, surface.level])} ${lookKey(material)} ${starts ? coordinates(starts.outline) : ''}`;
      wanted.set(key, () => {
        const { main, joints } = surfaceMesh(floor, surface, material, cut);
        const group = new Group();
        group.add(this.solid(main, this.finish(material, joints === null), null, null));
        if (joints && surface.finish.kind === 'tiles') group.add(this.solid(joints, this.finish(jointMaterial(surface.finish.joint.colour), false), null, null));
        // Finishes are not thick enough to cast a shadow of their own.
        group.traverse((object) => { object.castShadow = false; });
        group.userData.outwards = ref && 'wallId' in ref ? outwards.get(ref.wallId) : null;
        return at(group);
      });
    }
  }

  /** An item is built around its own middle and then put in its place. */
  private addItem(wanted: Map<string, () => Object3D>, twins: Map<string, number>, project: Project, floor: Floor, item: Item, cut: number, walls: ReadonlyMap<string, Outwards | null>) {
    const [frame, base] = [itemFrame(floor, item), itemBase(floor, item)];
    if (!frame || base >= cut) return;
    const model = modelOf(project, item.spec);
    const scene = model && useModelScenes.getState().scenes[model.assetId];
    const parts = partsOf(project, item);
    const own = (part: string) => {
      const id = item.finishes[part];
      return id && project.materials[id];
    };
    const open = this.state?.openItems ?? false;
    const shape = `item ${floor.id} ${item.id} ${JSON.stringify([item.spec, item.size])} ${parts.map(({ key }) => lookKey(own(key) || undefined)).join(' ')} ${open} ${scene ? 'ready' : ''}`;
    const nth = (twins.get(shape) ?? 0) + 1;
    twins.set(shape, nth);
    const key = `${shape} ${nth}`;
    this.spots.set(key, { at: toScene(frame.at, floor.elevation + base), angle: frame.angle, outwards: walls.get(wallUnder(floor, item) ?? '') ?? null });
    const pick: Pick = { floorId: floor.id, item: { kind: 'element', id: item.id } };
    wanted.set(key, () => {
      const group = new Group();
      if (model) {
        if (scene) addModel(group, scene, item, model.size, pick, (part) => {
          const material = own(part);
          return material ? { look: this.finish(material, false, false), repeat: material.repeat } : null;
        });
        else {
          // Stands in for a model that is still being read, or whose file is missing.
          const { width, depth, height } = item.size;
          const box = new Mesh(new BoxGeometry(width * METRE, height * METRE, depth * METRE), this.look({ key: '', name: '', standard: { colour: '#c9ced4', roughness: 0.9, metalness: 0, opacity: 0.5 } }));
          box.position.y = (height * METRE) / 2;
          box.userData.pick = pick;
          group.add(box);
        }
        return group;
      }
      for (const [part, triangles] of itemMeshes(buildItem(item), open ? { doors: 1, drawers: 1 } : SHUT)) {
        const info = parts.find((each) => each.key === part);
        const material = own(part);
        if (material) triangles.uvs = triangles.uvs.map((value, index) => value / (index % 2 === 0 ? material.repeat.width : material.repeat.height));
        const mesh = this.solid(triangles, material ? this.finish(material, false, false) : info ? this.look(info) : this.plain.leaf, pick, null);
        if (info && info.standard.opacity < 1 && !material) mesh.castShadow = false;
        group.add(mesh);
      }
      return group;
    });
  }

  /** What a part looks like without a finish of its own. */
  private look({ standard }: PartInfo): MeshStandardMaterial {
    const key = `look ${JSON.stringify(standard)}`;
    let made = this.finishes.get(key);
    if (!made) {
      const { colour, roughness, metalness, opacity } = standard;
      made = new MeshStandardMaterial({ color: colour, roughness, metalness, ...(opacity < 1 ? { transparent: true, opacity, depthWrite: false } : {}) });
      this.finishes.set(key, made);
    }
    return made;
  }

  /** From outside, a false ceiling would hide the room below it, so it is only shown when asked for or chosen. */
  private showsCeiling(element: Element, inside: boolean): boolean {
    return inside || (this.state?.ceilings ?? false) || (this.state?.selected.some((item) => item.kind === 'element' && item.id === element.id) ?? false);
  }

  private pane(triangles: Triangles, glass: GlassSpec | null, pick: Pick): Mesh {
    const key = JSON.stringify(glass);
    let material = glass ? this.finishes.get(key) : this.plain.glass;
    if (!material) {
      material = new MeshStandardMaterial({ color: glass?.tint ?? '#ffffff', roughness: 0.05, transparent: true, opacity: Math.max(0.08, 1 - (glass?.transparency ?? 0)), depthWrite: false });
      this.finishes.set(key, material);
    }
    const mesh = this.solid(triangles, material, pick, null);
    mesh.castShadow = false;
    return mesh;
  }

  private solid(triangles: Triangles, material: MeshStandardMaterial, pick: Pick | null, outwards: Outwards | null): Mesh {
    const mesh = new Mesh(geometryOf(triangles), material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData = { pick, outwards };
    return mesh;
  }

  /** `shaded` is for meshes that carry a tone for each tile. Boxes do not. */
  private finish(material: Material, boards: boolean, shaded = true): MeshStandardMaterial {
    const key = `${lookKey(material)} ${boards} ${shaded}`;
    let made = this.finishes.get(key);
    if (!made) {
      const canvas = textureOf(material, boards);
      made = new MeshStandardMaterial({ roughness: material.roughness, metalness: material.metalness, vertexColors: shaded });
      if (canvas) made.map = mapOf(canvas);
      else made.color.set(material.colour);
      this.finishes.set(key, made);
    }
    return made;
  }

  private drawOutline() {
    const { state } = this;
    const floor = state?.project.floors[state.floorId];
    const lines = floor && !this.walking ? state.selected.flatMap((item) => outlineOf(floor, item, state.walls === 'cut' ? CUT_HEIGHT : Infinity)) : [];
    this.outline.visible = lines.length > 0;
    if (!floor || lines.length === 0) return;
    this.outline.geometry.dispose();
    this.outline.geometry = new LineSegmentsGeometry().setPositions(lines.flat());
    this.outline.position.y = floor.elevation * METRE;
  }

  private bounds() {
    const floor = this.state?.project.floors[this.state.floorId];
    const box = floor && boundsOf([...[...deriveFloor(floor).walls.values()].flatMap((wall) => wall.outline), ...Object.values(floor.elements).flatMap((element) => footprintOf(floor, element))]);
    return { floor, box: box ?? { minX: 0, minY: 0, maxX: 6000, maxY: 5000 } };
  }

  private placeSun() {
    const { box, floor } = this.bounds();
    const middle = toScene({ x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 }, floor?.elevation ?? 0);
    const reach = (Math.hypot(box.maxX - box.minX, box.maxY - box.minY) / 2 + 4000) * METRE;
    this.sun.target.position.set(...middle);
    this.sun.position.set(middle[0] - reach * 0.8, middle[1] + reach * 1.7, middle[2] + reach * 0.9);
    const { camera } = this.sun.shadow;
    Object.assign(camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 0.1, far: reach * 5 });
    camera.updateProjectionMatrix();
  }

  /** Shows the whole floor from above one corner. */
  fit() {
    const { box, floor } = this.bounds();
    const [x, y, z] = toScene({ x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 }, (floor?.elevation ?? 0) + 900);
    // Far enough for a ball around the whole floor to fit in the narrower direction of the view.
    const radius = Math.hypot(box.maxX - box.minX, box.maxY - box.minY, 2700) / 2 * METRE;
    const upwards = ((this.camera.fov / 2) * Math.PI) / 180;
    const away = radius / Math.sin(Math.min(upwards, Math.atan(Math.tan(upwards) * this.camera.aspect)));
    this.setCamera({ position: [x + away * 0.38, y + away * 0.68, z + away * 0.63], target: [x, y, z] });
    this.placed = true;
    this.fitted = this.camera.aspect;
    this.render();
  }

  // ---- Rendering -----------------------------------------------------------

  private readonly render = () => {
    if (this.frame === 0) this.frame = requestAnimationFrame(this.tick);
  };

  private readonly tick = (now: number) => {
    this.frame = 0;
    if (this.flight) this.fly(now);
    if (this.walking) this.step(now);
    const near = this.state?.walls === 'near' && !this.walking;
    for (const object of this.house.children) {
      const outwards = object.userData.outwards as Outwards | null | undefined;
      const visible = !(near && outwards && outwards.normal.dot(this.camera.position.clone().sub(outwards.at)) > 0);
      if (visible === object.visible) continue;
      object.visible = visible;
      this.shadowsStale = true;
    }
    if (this.shadowsStale) this.renderer.shadowMap.needsUpdate = true;
    this.shadowsStale = false;
    this.renderer.render(this.scene, this.camera);
    if (this.flight || (this.walking && (this.walking.keys.size > 0 || this.climbing))) this.render();
  };

  private readonly resize = () => {
    const { clientWidth, clientHeight } = this.host;
    if (clientWidth === 0 || clientHeight === 0) return;
    this.renderer.setSize(clientWidth, clientHeight, false);
    this.camera.aspect = clientWidth / clientHeight;
    this.camera.updateProjectionMatrix();
    this.outline.material.resolution.set(clientWidth, clientHeight);
    if (this.state && !this.walking && this.fitted !== null && Math.abs(this.fitted - this.camera.aspect) > 0.01) this.fit();
    this.render();
  };

  // ---- Pointer -------------------------------------------------------------

  private hitAt(event: { clientX: number; clientY: number }) {
    const { left, top, width, height } = this.renderer.domElement.getBoundingClientRect();
    const ray = new Raycaster();
    ray.setFromCamera(new Vector2(((event.clientX - left) / width) * 2 - 1, 1 - ((event.clientY - top) / height) * 2), this.camera);
    const shown = this.house.children.filter((object) => object.visible);
    const { state } = this;
    // What is only being tried out is under the pointer, and is not there yet.
    const isNew = ({ floorId, item }: Pick) => state?.placing === true && item.kind === 'element' && !(item.id in (state.base.floors[floorId]?.elements ?? {}));
    const hit = ray.intersectObjects(shown, true).find(({ object }) => {
      const pick = pickOf(object);
      return pick && (object.visible || object.userData.unseen) && !isNew(pick);
    });
    return { ray: ray.ray, hit, pick: hit && pickOf(hit.object) };
  }

  private describe(event: PointerEvent | MouseEvent): Picked {
    const { hit, pick, ray } = this.hitAt(event);
    const { state } = this;
    const picked: Picked = { item: pick?.item ?? null, floorId: pick?.floorId ?? state?.floorId ?? 'floor_none', shift: event.shiftKey };
    const level = new Plane(new Vector3(0, 1, 0), -(state?.project.floors[picked.floorId]?.elevation ?? 0) * METRE);
    const spot = hit?.point ?? ray.intersectPlane(level, new Vector3());
    if (spot) picked.at = toPlanPoint(spot);
    const floor = pick && state?.project.floors[pick.floorId];
    const wall = pick?.wallId && floor ? deriveFloor(floor).walls.get(pick.wallId) : undefined;
    if (!hit || !pick?.wallId || !wall) return picked;
    const from = subtract(toPlanPoint(hit.point), wall.start);
    // At an opening the surface that was hit may be the far one, so the viewer's own side decides.
    const eye = subtract(toPlanPoint(this.camera.position), wall.start);
    const across = pick.item.kind === 'opening' ? eye : from;
    const side = dot(across, leftOf(wall.direction)) > 0 ? 'left' : 'right';
    const out = leftOf(wall.direction);
    const step = (side === 'left' ? 1 : -1) * (wall.thickness / 2 + 10);
    const along = dot(from, wall.direction);
    const at = { x: wall.start.x + wall.direction.x * along + out.x * step, y: wall.start.y + wall.direction.y * along + out.y * step };
    return { ...picked, at, face: { wallId: pick.wallId, side }, middle: along };
  }

  private readonly onDown = (event: PointerEvent) => {
    if (event.target !== this.renderer.domElement) return;
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); // applies a value being typed
    if (event.button !== 0) return;
    this.press = new Vector2(event.clientX, event.clientY);
    const { state } = this;
    if (this.walking || !state?.editing || event.shiftKey) return;
    const { hit, pick, ray } = this.hitAt(event);
    if (!hit || !pick || pick.floorId !== state.floorId || pick.item.kind === 'room' || !includes(state.selected, pick.item)) return;
    const element = pick.item.kind === 'element' ? state.project.floors[pick.floorId]?.elements[pick.item.id] : undefined;
    // What hangs on a wall slides over it, like a door or window.
    const hung = element?.kind === 'item' && (element.place.on === 'wall' || element.place.on === 'opening') ? wallUnder(state.project.floors[pick.floorId], element) : null;
    const wallId = pick.wallId ?? hung;
    const wall = wallId ? deriveFloor(state.project.floors[pick.floorId] ?? emptyFloor).walls.get(wallId) : undefined;
    if (!wall && pick.item.kind !== 'element') return;
    const single = (pick.item.kind === 'opening' || hung !== null) && state.selected.length === 1;
    const normal = single && wall ? new Vector3(-wall.direction.y, 0, -wall.direction.x) : new Vector3(0, 1, 0);
    const plane = new Plane().setFromNormalAndCoplanarPoint(normal.normalize(), hit.point);
    const start = ray.intersectPlane(plane, new Vector3());
    if (!start) return;
    this.controls.enabled = false; // this press belongs to the item until it is released
    this.renderer.domElement.setPointerCapture(event.pointerId);
    this.drag = { items: [...state.selected], grabbed: pick, from: this.press, plane, start, moved: false, plan: null };
  };

  private readonly onMove = (event: PointerEvent) => {
    if (this.walking && this.press && event.buttons & 1) {
      this.walking.yaw -= event.movementX * 0.004;
      this.walking.pitch = Math.max(-1.2, Math.min(1.2, this.walking.pitch - event.movementY * 0.004));
      this.render();
      return;
    }
    const { drag, state } = this;
    if (state?.placing && !drag && !this.walking && (event.buttons === 0 || !this.press)) this.events.onHover(this.describe(event).at ?? null);
    if (!drag || !state) return;
    if (!drag.moved && Math.hypot(event.clientX - drag.from.x, event.clientY - drag.from.y) < DRAG_START) return;
    drag.moved = true;
    const at = this.hitAt(event).ray.intersectPlane(drag.plane, new Vector3());
    const floor = state.base.floors[state.floorId];
    if (!at || !floor) return;
    const by = subtract(toPlanPoint(at), toPlanPoint(drag.start));
    const grid = state.snap && !event.metaKey && !event.ctrlKey ? state.base.settings.gridSpacing : null;
    const { item, wallId } = drag.grabbed;
    const held = item.kind === 'element' ? floor.elements[item.id] : undefined;
    const hung = held?.kind === 'item' && drag.items.length === 1 && (held.place.on === 'wall' || held.place.on === 'opening') ? held : null;
    const wall = deriveFloor(floor).walls.get(wallId ?? (hung && wallUnder(floor, hung)) ?? '');
    if (hung && wall) {
      const slid = slideItem(floor, hung, dot(by, wall.direction), (at.y - drag.start.y) / METRE, grid);
      drag.plan = { ok: true, commands: [{ type: 'element.set', floorId: floor.id, element: slid }] };
    } else drag.plan = item.kind === 'opening' && drag.items.length === 1 && wall
      ? planSlide(floor, item.id, dot(by, wall.direction), (at.y - drag.start.y) / METRE, grid)
      : planDrag(floor, drag.items, by, grid);
    this.events.onDrag(drag.plan, false);
  };

  private readonly onUp = (event: PointerEvent) => {
    const { drag, press } = this;
    this.drag = null;
    this.press = null;
    this.controls.enabled = !this.walking;
    if (drag?.moved) {
      if (drag.plan) this.events.onDrag(drag.plan, true);
      return;
    }
    if (!press && this.state?.placing && event.button === 0) {
      this.events.onPick(this.describe(event)); // let go of something dragged in from the library
      return;
    }
    if (event.button !== 0 || !press || this.walking || Math.hypot(event.clientX - press.x, event.clientY - press.y) > DRAG_START) return;
    this.events.onPick(this.describe(event));
  };

  private readonly onLeave = () => { if (this.state?.placing) this.events.onHover(null); };

  private readonly cancelDrag = () => {
    if (!this.drag) return;
    this.drag = null;
    this.press = null;
    this.controls.enabled = !this.walking;
    this.events.onDragCancelled();
  };

  private readonly onDouble = (event: MouseEvent) => {
    if (!this.walking) this.events.onOpen(this.describe(event));
  };

  // ---- Moving the camera ---------------------------------------------------

  /** Turns to look straight at one side of a wall, and then calls back. */
  faceWall({ wallId, side }: FaceRef, then: () => void) {
    const floor = this.state?.project.floors[this.state.floorId];
    const run = floor && wallRun(deriveFloor(floor).walls, wallId, side);
    if (!floor || !run) {
      then();
      return;
    }
    const height = Math.max(...run.faces.map(({ face }) => faceHeight(floor, face.wall, face.side)));
    const half = Math.max(run.length / 2 / this.camera.aspect, height / 2);
    const away = (half * 1.15) / Math.tan(((this.camera.fov / 2) * Math.PI) / 180);
    const middle = { x: run.origin.x + (run.direction.x * run.length) / 2, y: run.origin.y + (run.direction.y * run.length) / 2 };
    // The viewer stands on the right of the direction in which the wall is read.
    const eye = { x: middle.x + run.direction.y * away, y: middle.y - run.direction.x * away };
    const level = floor.elevation + height / 2;
    const to: CameraPlace = { position: toScene(eye, level), target: toScene(middle, level) };
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      then();
      return;
    }
    this.controls.enabled = false;
    this.flight = { from: this.where, to, began: performance.now(), then };
    this.render();
  }

  private fly(now: number) {
    const { flight } = this;
    if (!flight) return;
    const t = Math.min(1, (now - flight.began) / 450);
    const k = 1 - (1 - t) ** 3;
    const mix = (a: [number, number, number], b: [number, number, number]) => a.map((value, i) => value + ((b[i] ?? value) - value) * k) as [number, number, number];
    this.camera.position.fromArray(mix(flight.from.position, flight.to.position));
    this.camera.lookAt(new Vector3().fromArray(mix(flight.from.target, flight.to.target)));
    if (t < 1) return;
    this.flight = null;
    // The place to return to is the one before the turn.
    this.setCamera(flight.from);
    this.controls.enabled = true;
    flight.then();
  }

  /** Goes inside at eye height. Returns false if there is no room to stand in. */
  startWalking(preferred: RoomId | null): boolean {
    const floor = this.state?.project.floors[this.state.floorId];
    if (!floor) return false;
    const rooms = activeRooms(floor);
    const room = (preferred && rooms.get(preferred)) ?? [...rooms.values()].sort((a, b) => b.netArea - a.netArea)[0];
    if (!room) return false;
    const before = this.where;
    this.controls.enabled = false;
    // Looks along the longer side of the room.
    const box = boundsOf(room.net[0] ?? []);
    const wide = box !== null && box.maxX - box.minX > box.maxY - box.minY;
    const now = walk(this.state?.project ?? never(), { floorId: floor.id, at: room.label }, room.label);
    this.walking = { now, eye: floor.elevation + now.level + EYE_HEIGHT, yaw: wide ? -Math.PI / 2 : 0, pitch: -0.05, keys: new Set(), before, last: 0 };
    this.camera.fov = 65;
    this.camera.updateProjectionMatrix();
    this.rebuild();
    this.render();
    this.events.onWalk(true);
    return true;
  }

  stopWalking() {
    const { walking } = this;
    if (!walking) return;
    this.walking = null;
    this.camera.fov = 45;
    this.camera.updateProjectionMatrix();
    this.controls.enabled = true;
    this.setCamera(walking.before);
    this.rebuild();
    this.render();
    this.events.onWalk(false);
  }

  /** Where the walker is on the plan. */
  get standing(): Point | null {
    return this.walking?.now.at ?? null;
  }

  private climbing = false;
  private step(now: number) {
    const { walking, state } = this;
    if (!walking || !state) return;
    const seconds = walking.last === 0 ? 0 : Math.min(0.1, (now - walking.last) / 1000);
    walking.last = walking.keys.size > 0 || this.climbing ? now : 0;
    const held = (...keys: string[]) => (keys.some((key) => walking.keys.has(key)) ? 1 : 0);
    if (seconds > 0) {
      walking.yaw += (held('arrowleft', 'q') - held('arrowright', 'e')) * 1.7 * seconds;
      const ahead = held('w', 'arrowup') - held('s', 'arrowdown');
      const aside = held('d') - held('a');
      const reach = (WALK_SPEED * seconds) / Math.max(1, Math.hypot(ahead, aside));
      const [sin, cos] = [Math.sin(walking.yaw), Math.cos(walking.yaw)];
      // Facing up the plan at yaw 0, and to the left as it grows.
      const { at, floorId } = walking.now;
      const to = { x: at.x + (-sin * ahead + cos * aside) * reach, y: at.y + (cos * ahead + sin * aside) * reach };
      if (ahead !== 0 || aside !== 0) walking.now = walk(state.project, walking.now, to);
      if (walking.now.floorId !== floorId) this.events.onFloor(walking.now.floorId);
    }
    const eye = (state.project.floors[walking.now.floorId]?.elevation ?? 0) + walking.now.level + EYE_HEIGHT;
    const rest = eye - walking.eye;
    walking.eye = Math.abs(rest) < 1 ? eye : walking.eye + rest * Math.min(1, Math.max(seconds, 1 / 60) * 9);
    this.climbing = walking.eye !== eye;
    this.camera.position.set(...toScene(walking.now.at, walking.eye));
    this.camera.rotation.set(walking.pitch, walking.yaw, 0, 'YXZ');
  }

  private readonly onKey = (event: KeyboardEvent) => {
    if (this.drag && event.key === 'Escape') this.cancelDrag();
    if (!this.walking || (event.target instanceof Element && event.target.closest('input, select, textarea, dialog'))) return;
    const key = event.key.toLowerCase();
    if (key === 'escape') this.stopWalking();
    else if (WALK_KEYS.has(key) && !event.metaKey && !event.ctrlKey) {
      this.walking.keys.add(key);
      this.render();
    } else return;
    event.preventDefault();
    event.stopImmediatePropagation(); // these letters also choose tools
  };
  private readonly onKeyUp = (event: KeyboardEvent) => { this.walking?.keys.delete(event.key.toLowerCase()); };
  private readonly releaseKeys = () => { this.walking?.keys.clear(); };

  /** A still picture of the current view. */
  picture(): Promise<Blob | null> {
    this.renderer.render(this.scene, this.camera);
    return new Promise((resolve) => { this.renderer.domElement.toBlob(resolve, 'image/png'); });
  }
}

const WALK_KEYS = new Set(['w', 'a', 's', 'd', 'q', 'e', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright']);
const emptyFloor = { vertices: {}, walls: {}, openings: {} };
const prevent = (event: Event) => { event.preventDefault(); };
const coordinates = (points: readonly Point[]) => points.map(({ x, y }) => `${x.toFixed(2)},${y.toFixed(2)}`).join(' ');
const lookKey = (material: Material | undefined) =>
  material ? JSON.stringify([material.look, material.colour, material.repeat, material.roughness, material.metalness, material.look === 'photo' && textureOf(material, false) ? material.assetId : null]) : '';
const plainMaterial = (colour: string, metalness: number): Material => ({ ...jointMaterial(colour), id: `material_frame-${colour.slice(1)}`, name: 'Frame', category: 'paint', roughness: 0.55, metalness });
const jointMaterial = (colour: string): Material => ({
  id: `material_joint-${colour.slice(1)}`, name: 'Joint', category: 'ceramic', look: 'plain', colour, assetId: null, repeat: { width: 1000, height: 1000 }, roughness: 0.95, metalness: 0,
});

function flat(cells: readonly Point[][], level: number, down = false): Triangles {
  const mesh = newMesh();
  for (const cell of joinedCells(cells)) addPolygon(mesh, (down ? [...cell].reverse() : cell).map((p) => lift(p, level)));
  return mesh;
}

const never = (): never => { throw new Error('Nothing is shown yet.'); };
/** Covered by a finish. It is not drawn, but it still casts a shadow and is found by a click. */
const COVERED = new MeshStandardMaterial({ colorWrite: false, depthWrite: false });
function hide(mesh: Mesh) {
  mesh.material = COVERED;
}
const FAR = 200_000;
function groundWith(pits: readonly Point[][]) {
  const all = [[{ x: -FAR, y: -FAR }, { x: FAR, y: -FAR }, { x: FAR, y: FAR }, { x: -FAR, y: FAR }]];
  return geometryOf(flat(pits.reduce<Point[][]>((cells, pit) => cutAway(cells, pit), all), 0));
}

/** The lowest and highest point of an element. */
function extentOf(floor: Floor, element: Element): [number, number] {
  switch (element.kind) {
    case 'platform': return [Math.min(0, element.height), Math.max(0, element.height)];
    case 'ceiling': return [undersideOf(floor, element), undersideOf(floor, element) + element.thickness];
    case 'column': return [element.base, columnTop(floor, element)];
    case 'beam': return [beamTop(floor, element) - element.depth, beamTop(floor, element)];
    case 'stair': return [0, element.rise];
    case 'item': {
      const base = itemBase(floor, element);
      return [base, base + element.size.height];
    }
  }
}

/** Holes for what is let into the floor itself. A drawer in a platform is behind the platform's side. */
function sunkenIn(floor: Floor): Point[][] {
  return elementsOf(floor, 'item').flatMap((item) => (item.place.on === 'floor' && itemBase(floor, item) < 0 && itemBase(floor, item) + item.size.height > -1 ? [itemRing(floor, item)] : [])).filter((ring) => ring.length > 0);
}

/** The wall that an item hangs on, by itself or through what it stands on. */
function wallUnder(floor: Floor | undefined, item: Item): WallId | null {
  let each: Item | null = item;
  for (let steps = 0; floor && each && steps < 20; steps += 1) {
    if (each.place.on === 'wall') return each.place.wallId;
    if (each.place.on === 'opening') return floor.openings[each.place.openingId]?.wallId ?? null;
    each = hostOf(floor, each);
  }
  return null;
}

/** A copy of an imported model at the size of the item. Its file is not changed. */
function addModel(group: Group, scene: Group, { size }: Item, own: Item['size'], pick: Pick, finishOf: (part: string) => { look: MeshStandardMaterial; repeat: Material['repeat'] } | null) {
  const scale = new Vector3(size.width / own.width, size.height / own.height, size.depth / own.depth);
  scene.updateMatrixWorld(true);
  scene.traverse((object) => {
    if (!(object instanceof Mesh)) return;
    const mesh = object as Mesh<BoxGeometry, MeshStandardMaterial>;
    const finish = finishOf(mesh.material.name);
    const copy = new Mesh(mesh.geometry.clone().applyMatrix4(mesh.matrixWorld).scale(scale.x, scale.y, scale.z), finish?.look ?? mesh.material);
    if (finish) {
      // The finish is laid on from the side that each surface faces most, at its real size.
      const [position, normal, uv] = [copy.geometry.getAttribute('position'), copy.geometry.getAttribute('normal'), copy.geometry.getAttribute('uv')];
      for (let i = 0; i < position.count; i += 1) {
        const [x, y, z] = [position.getX(i) / METRE, position.getY(i) / METRE, position.getZ(i) / METRE];
        const [nx, ny, nz] = [Math.abs(normal.getX(i)), Math.abs(normal.getY(i)), Math.abs(normal.getZ(i))];
        const [u, v] = ny >= nx && ny >= nz ? [x, z] : nx > nz ? [z, y] : [x, y];
        uv.setXY(i, u / finish.repeat.width, v / finish.repeat.height);
      }
    }
    copy.castShadow = true;
    copy.receiveShadow = true;
    copy.userData.pick = pick;
    group.add(copy);
  });
}

function placePart(mesh: Mesh, { centre, angle }: Omit<Part, 'role' | 'size'>) {
  mesh.position.set(...(centre.map((value) => value * METRE) as [number, number, number]));
  mesh.rotation.y = angle;
}

function release(object: Object3D) {
  object.traverse((each) => { if (each instanceof Mesh) (each.geometry as BoxGeometry).dispose(); });
}

/** The outside of a wall that has a room on one side only. */
function outwardsOf(wall: DerivedWall, elevation: number): Outwards | null {
  if ((wall.leftRoom === null) === (wall.rightRoom === null)) return null;
  const sign = wall.leftRoom ? -1 : 1;
  const [x, y, z] = toScene({ x: (wall.start.x + wall.end.x) / 2, y: (wall.start.y + wall.end.y) / 2 }, elevation);
  const normal = leftOf(wall.direction);
  return { at: new Vector3(x, y, z), normal: new Vector3(normal.x * sign, 0, -normal.y * sign) };
}

/** The edges of an item, as pairs of points. An outline never hides a material. */
function outlineOf(floor: Floor, item: Selection, cut: number): number[][] {
  const derived = deriveFloor(floor);
  const box = (ring: readonly Point[], bottom: number, top: number) => ring.flatMap((a, index) => {
    const b = ring[(index + 1) % ring.length] ?? a;
    // A round shape has too many corners for a line at each.
    return [[...toScene(a, bottom), ...toScene(b, bottom)], [...toScene(a, top), ...toScene(b, top)], ...(ring.length > 12 ? [] : [[...toScene(a, bottom), ...toScene(a, top)]])];
  });
  if (item.kind === 'wall') {
    const wall = derived.walls.get(item.id);
    return wall ? box([wall.rightFace[0], wall.rightFace[1], wall.leftFace[1], wall.leftFace[0]], 0, Math.min(cut, floor.walls[item.id]?.height ?? 0)) : [];
  }
  if (item.kind === 'opening') {
    const [opening, stored] = [derived.openings.get(item.id), floor.openings[item.id]];
    if (!opening || !stored || stored.sill >= cut) return [];
    return box([opening.rightNear, opening.rightFar, opening.leftFar, opening.leftNear], stored.sill, Math.min(cut, stored.sill + stored.height));
  }
  if (item.kind === 'element') {
    const element = floor.elements[item.id];
    if (!element) return [];
    const [bottom, top] = extentOf(floor, element);
    return bottom >= cut ? [] : box(footprintOf(floor, element), bottom, Math.min(cut, top));
  }
  if (item.kind !== 'room') return [];
  return (activeRooms(floor).get(item.id)?.net ?? []).flatMap((ring) => ring.map((a, index) => [...toScene(a, 10), ...toScene(ring[(index + 1) % ring.length] ?? a, 10)]));
}

