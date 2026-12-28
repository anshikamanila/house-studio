import { convexHull } from '@house/furniture';
import type { AssetId, ItemModel, AssetMeta } from '@house/model';
import { MAX_MODEL_BYTES, MODEL_TYPE, type StoredAsset } from '@house/persistence';
import {
  AmbientLight, Box3, BufferAttribute, BufferGeometry, Color, DirectionalLight, Group, InstancedMesh, LoadingManager, Matrix3, Matrix4, Mesh, MeshStandardMaterial, OrthographicCamera, Scene,
  Texture, Vector3, WebGLRenderer, type Material, type Object3D,
} from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MTLLoader } from 'three/addons/loaders/MTLLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { unique } from '../app/services.ts';

export const MAX_TRIANGLES = 2_000_000;
/** From here on, a model is likely to make the 3D view slow. */
export const MANY_TRIANGLES = 300_000;
const MAX_PARTS = 40;

export const MODEL_UNITS = { mm: 1, cm: 10, m: 1000, in: 25.4 } as const;
export type ModelUnit = keyof typeof MODEL_UNITS;

/** A model as it was in its file: one mesh for each part, in the file's own unit and directions. */
export interface RawModel {
  name: string;
  meshes: Mesh<BufferGeometry, MeshStandardMaterial>[];
  triangles: number;
  /** The unit that the file uses. Only glTF says, so it is a guess for other files. */
  unit: ModelUnit;
  known: boolean;
  /** Pictures that the model refers to but that were not chosen. */
  missing: string[];
}
export type ReadResult = { ok: true; model: RawModel } | { ok: false; message: string };
const fail = (message: string): ReadResult => ({ ok: false, message });

const baseName = (path: string) => (decodeURIComponent(path).split(/[\\/]/).at(-1) ?? path).toLowerCase();

/** Reads a model from the chosen files. Nothing is ever fetched from elsewhere. */
export async function readModelFiles(files: readonly File[]): Promise<ReadResult> {
  const main = files.filter((file) => /\.(glb|gltf|obj)$/i.test(file.name));
  const [file] = main;
  if (!file) return fail('Choose a GLB, glTF or OBJ file.');
  if (main.length > 1) return fail('Choose one model at a time, with the files that belong to it.');
  if (files.reduce((sum, each) => sum + each.size, 0) > MAX_MODEL_BYTES) return fail('This model is larger than 60 MB. Export a simpler version, or one with smaller pictures.');
  const links = new Map(files.map((each) => [baseName(each.name), URL.createObjectURL(each)]));
  const missing = new Set<string>();
  const manager = new LoadingManager();
  manager.setURLModifier((url) => {
    if (/^(blob|data):/.test(url)) return url;
    const found = links.get(baseName(url));
    if (!found) missing.add(baseName(url));
    return found ?? 'data:,';
  });
  try {
    const isObj = /\.obj$/i.test(file.name);
    const scene = isObj ? await readObj(await file.text(), files, manager) : await readGltf(await file.arrayBuffer(), manager);
    const lost = [...missing].find((name) => name.endsWith('.bin'));
    if (lost) return fail(`This model also needs the file ${lost}. Choose both files together.`);
    const meshes = flatten(scene);
    const triangles = meshes.reduce((sum, mesh) => sum + (mesh.geometry.getAttribute('position').count) / 3, 0);
    if (triangles === 0) return fail('There are no surfaces in this file.');
    if (triangles > MAX_TRIANGLES) return fail(`This model has ${triangles.toLocaleString()} triangles. Export a version with fewer than ${MAX_TRIANGLES.toLocaleString()}.`);
    const size = boxOf(meshes).getSize(new Vector3());
    if (![size.x, size.y, size.z].every(Number.isFinite)) return fail('This model is damaged and cannot be opened.');
    const largest = Math.max(size.x, size.y, size.z);
    if (largest <= 0) return fail('There are no surfaces in this file.');
    // Furniture is rarely smaller than 10 cm or larger than 6 m.
    const guess = (['m', 'mm', 'cm', 'in'] as const).find((unit) => largest * MODEL_UNITS[unit] >= 100 && largest * MODEL_UNITS[unit] <= 6000) ?? 'm';
    return { ok: true, model: { name: file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim().slice(0, 80) || 'Model', meshes, triangles, unit: isObj ? guess : 'm', known: !isObj, missing: [...missing] } };
  } catch (error) {
    const lost = [...missing].find((name) => name.endsWith('.bin'));
    if (lost) return fail(`This model also needs the file ${lost}. Choose both files together.`);
    const text = error instanceof Error ? error.message : '';
    if (/draco/i.test(text)) return fail('This file uses Draco compression, which cannot be read. Export it again without compression.');
    if (/ktx2|basis/i.test(text)) return fail('This file has compressed KTX2 pictures, which cannot be read. Export it again with PNG or JPEG pictures.');
    return fail('This model is damaged or is not in the format that its name says.');
  } finally {
    for (const link of links.values()) URL.revokeObjectURL(link);
  }
}

async function readGltf(bytes: ArrayBuffer, manager: LoadingManager): Promise<Object3D> {
  const loader = new GLTFLoader(manager);
  loader.setMeshoptDecoder(MeshoptDecoder);
  return (await loader.parseAsync(bytes, '')).scene;
}

/** Pictures of an OBJ load on their own, so this waits for all of them. */
async function readObj(text: string, files: readonly File[], manager: LoadingManager): Promise<Object3D> {
  const loader = new OBJLoader(manager);
  const list = files.find((each) => /\.mtl$/i.test(each.name));
  if (!list) return loader.parse(text);
  // Holds the manager open until everything has been asked for, so that it finishes even without pictures.
  const done = new Promise<void>((resolve) => { manager.onLoad = () => { resolve(); }; });
  manager.itemStart('model');
  const materials = new MTLLoader(manager).parse(await list.text(), '');
  materials.preload();
  const scene = loader.setMaterials(materials).parse(text);
  // A picture that cannot be read counts as finished too.
  manager.itemEnd('model');
  await done;
  return scene;
}

/** Everything that has a surface, where it stands, joined into one mesh for each material. */
function flatten(scene: Object3D): RawModel['meshes'] {
  scene.updateMatrixWorld(true);
  interface Part { material: Material; positions: number[]; normals: number[]; uvs: number[]; colours: number[]; tinted: boolean }
  const parts = new Map<Material, Part>();
  const [at, normal, tone] = [new Vector3(), new Vector3(), new Color()];
  scene.traverse((object) => {
    if (!(object instanceof Mesh)) return;
    const mesh = object as Mesh;
    let geometry = mesh.geometry;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const count = geometry.index?.count ?? geometry.getAttribute('position').count;
    if (!geometry.hasAttribute('normal')) {
      geometry = geometry.clone();
      geometry.computeVertexNormals();
    }
    const groups = Array.isArray(mesh.material) && geometry.groups.length > 0 ? geometry.groups : [{ start: 0, count, materialIndex: 0 }];
    const places = mesh instanceof InstancedMesh
      ? Array.from({ length: mesh.count }, (_, index) => {
        const own = new Matrix4();
        mesh.getMatrixAt(index, own);
        return own.premultiply(mesh.matrixWorld);
      })
      : [mesh.matrixWorld];
    const read = (name: string) => (geometry.hasAttribute(name) ? geometry.getAttribute(name) : null);
    const [normals, uvs, colours] = [geometry.getAttribute('normal'), read('uv'), read('color')];
    for (const place of places) {
      const turn = new Matrix3().getNormalMatrix(place);
      // A mirrored piece would be seen from its inside.
      const order = place.determinant() < 0 ? [0, 2, 1] : [0, 1, 2];
      for (const group of groups) {
        const material = materials[group.materialIndex ?? 0] ?? materials[0];
        if (!material) continue;
        let part = parts.get(material);
        if (!part) parts.set(material, (part = { material, positions: [], normals: [], uvs: [], colours: [], tinted: false }));
        const end = Math.min(count, group.start + group.count);
        for (let first = group.start; first + 2 < end; first += 3) {
          for (const step of order) {
            const index = geometry.index ? geometry.index.getX(first + step) : first + step;
            // Skins and shape keys are taken as they stand.
            mesh.getVertexPosition(index, at).applyMatrix4(place);
            normal.fromBufferAttribute(normals, index).applyMatrix3(turn).normalize();
            part.positions.push(at.x, at.y, at.z);
            part.normals.push(normal.x, normal.y, normal.z);
            part.uvs.push(uvs ? uvs.getX(index) : 0, uvs ? uvs.getY(index) : 0);
            if (colours && material.vertexColors) {
              tone.setRGB(colours.getX(index), colours.getY(index), colours.getZ(index));
              part.tinted = true;
            } else tone.setRGB(1, 1, 1);
            part.colours.push(tone.r, tone.g, tone.b);
          }
        }
      }
    }
  });
  return [...parts.values()].filter((part) => part.positions.length > 0).map((part) => {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(part.positions), 3));
    geometry.setAttribute('normal', new BufferAttribute(new Float32Array(part.normals), 3));
    geometry.setAttribute('uv', new BufferAttribute(new Float32Array(part.uvs), 2));
    if (part.tinted) geometry.setAttribute('color', new BufferAttribute(new Float32Array(part.colours), 3));
    const mesh = new Mesh(geometry, standard(part.material, part.tinted));
    mesh.name = part.material.name;
    return mesh;
  });
}

/** The same look in the one kind of material that the app draws. */
function standard(material: Material, tinted: boolean): MeshStandardMaterial {
  if (material instanceof MeshStandardMaterial) {
    const copy = new MeshStandardMaterial().copy(material);
    // A second set of positions is not kept, so what depends on it goes.
    if (copy.aoMap?.channel) copy.aoMap = null;
    if (copy.lightMap) copy.lightMap = null;
    copy.vertexColors = tinted;
    return copy;
  }
  const { color, map } = material as Material & { color?: Color; map?: Texture | null };
  return new MeshStandardMaterial({
    name: material.name, color: color ?? new Color('#cccccc'), map: map ?? null, roughness: 0.7, metalness: 0, vertexColors: tinted,
    transparent: material.transparent, opacity: material.opacity, side: material.side, alphaTest: material.alphaTest,
  });
}

const boxOf = (meshes: readonly Object3D[]) => meshes.reduce((box, mesh) => box.expandByObject(mesh, true), new Box3());

export interface Setting { unit: ModelUnit; up: 'y' | 'z'; /** Quarter turns to the left. */ turns: number }

/** The matrix that sets a model upright, facing forwards, in metres and with the middle of its bottom at zero. */
function settle(raw: RawModel, { unit, up, turns }: Setting): { matrix: Matrix4; box: Box3 } {
  const scale = MODEL_UNITS[unit] / 1000;
  const matrix = new Matrix4().makeScale(scale, scale, scale);
  if (up === 'z') matrix.premultiply(new Matrix4().makeRotationX(-Math.PI / 2));
  matrix.premultiply(new Matrix4().makeRotationY((turns * Math.PI) / 2));
  const box = new Box3();
  const at = new Vector3();
  for (const mesh of raw.meshes) {
    const position = mesh.geometry.getAttribute('position');
    for (let i = 0; i < position.count; i += 1) box.expandByPoint(at.fromBufferAttribute(position, i).applyMatrix4(matrix));
  }
  const middle = box.getCenter(new Vector3());
  matrix.premultiply(new Matrix4().makeTranslation(-middle.x, -box.min.y, -middle.z));
  return { matrix, box };
}

/** Width, depth and height in millimetres. */
export function sizeOf(raw: RawModel, setting: Setting): ItemModel['size'] {
  const size = settle(raw, setting).box.getSize(new Vector3());
  // Something flat, such as a picture, still needs a thickness.
  const mm = (metres: number) => Math.max(1, Math.round(metres * 1e6) / 1000);
  return { width: mm(size.x), depth: mm(size.z), height: mm(size.y) };
}

function settled(raw: RawModel, setting: Setting): Group {
  const { matrix } = settle(raw, setting);
  const group = new Group();
  raw.meshes.forEach((mesh, index) => {
    const copy = new Mesh(mesh.geometry.clone().applyMatrix4(matrix), mesh.material.clone());
    copy.material.name = `part${Math.min(index, MAX_PARTS - 1)}`;
    group.add(copy);
  });
  return group;
}

/** Turns a model into the one format that is stored, with its real size and its outline from above. */
export async function finishModel(raw: RawModel, setting: Setting, name: string): Promise<{ ok: true; model: ItemModel; meta: AssetMeta; asset: StoredAsset; picture: string | null } | { ok: false; message: string }> {
  const group = settled(raw, setting);
  const size = sizeOf(raw, setting);
  const bytes = await new GLTFExporter().parseAsync(group, { binary: true, maxTextureSize: 2048 });
  if (!(bytes instanceof ArrayBuffer)) throw new Error('The model could not be converted.');
  if (bytes.byteLength > MAX_MODEL_BYTES) return { ok: false, message: 'This model would take more than 60 MB. Export a simpler version, or one with smaller pictures.' };
  const id: AssetId = `asset_${unique()}`;
  const parts = raw.meshes.slice(0, MAX_PARTS).map((mesh, index) => ({
    name: index === MAX_PARTS - 1 && raw.meshes.length > MAX_PARTS ? 'Other parts' : mesh.name.slice(0, 80),
    colour: mesh.material.map ? '#d8d5ce' : `#${mesh.material.color.getHexString()}`,
  }));
  const picture = pictureOfModel(group);
  const model: ItemModel = { id: `model_${unique()}`, name, assetId: id, size, outline: outlineOf(group, size), parts };
  release(group);
  return {
    ok: true, model, picture,
    meta: { id, fileName: `${name}.glb`, mimeType: MODEL_TYPE, triangles: raw.triangles, byteSize: bytes.byteLength },
    asset: { id, mimeType: MODEL_TYPE, bytes },
  };
}

/** The meshes that `settled` made. */
const meshesIn = (group: Group) => group.children.filter((child): child is Mesh<BufferGeometry, MeshStandardMaterial> => child instanceof Mesh);

function outlineOf(group: Group, { width, depth }: ItemModel['size']): ItemModel['outline'] {
  const points: { x: number; y: number }[] = [];
  const clamp = (value: number) => Math.max(-0.5, Math.min(0.5, value));
  for (const mesh of meshesIn(group)) {
    const position = mesh.geometry.getAttribute('position');
    for (let i = 0; i < position.count; i += 1) points.push({ x: clamp((position.getX(i) * 1000) / width), y: clamp((-position.getZ(i) * 1000) / depth) });
  }
  const hull = convexHull(points);
  const step = Math.max(1, Math.ceil(hull.length / 100));
  const outline = hull.filter((_, index) => index % step === 0);
  return outline.length >= 3 ? outline : [{ x: -0.5, y: -0.5 }, { x: 0.5, y: -0.5 }, { x: 0.5, y: 0.5 }, { x: -0.5, y: 0.5 }];
}

/** A small picture from the front left, above. Null if the browser has no 3D. */
export function pictureOfModel(group: Group): string | null {
  let renderer: WebGLRenderer;
  try {
    renderer = new WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  } catch {
    return null;
  }
  renderer.setSize(240, 180, false);
  const box = new Box3().setFromObject(group);
  const middle = box.getCenter(new Vector3());
  const radius = Math.max(0.01, box.getSize(new Vector3()).length() / 2);
  const scene = new Scene();
  const sun = new DirectionalLight('#ffffff', 2.4);
  sun.position.set(-2, 4, 3);
  scene.add(group, sun, new AmbientLight('#ffffff', 1.4));
  const camera = new OrthographicCamera((-radius * 4) / 3, (radius * 4) / 3, radius, -radius, 0.001, radius * 8);
  camera.position.copy(middle).add(new Vector3(-0.7, 0.75, 1).normalize().multiplyScalar(radius * 3));
  camera.lookAt(middle);
  renderer.render(scene, camera);
  const picture = renderer.domElement.toDataURL('image/png');
  scene.remove(group);
  renderer.dispose();
  renderer.forceContextLoss();
  return picture;
}

/** A picture of how the model would stand with these settings. */
export function previewOf(raw: RawModel, setting: Setting): string | null {
  const group = settled(raw, setting);
  const picture = pictureOfModel(group);
  release(group);
  return picture;
}

function release(group: Group) {
  for (const mesh of meshesIn(group)) {
    mesh.geometry.dispose();
    mesh.material.dispose();
  }
}

/** Reads a file that this app stored. */
export async function readStoredModel(bytes: ArrayBuffer): Promise<Group> {
  const manager = new LoadingManager();
  manager.setURLModifier((url) => (/^(blob|data):/.test(url) ? url : 'data:,'));
  return (await new GLTFLoader(manager).parseAsync(bytes, '')).scene;
}
