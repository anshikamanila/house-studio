import type { Point } from '@house/geometry';
import type { Mesh } from '@house/scene3d';
import { BufferAttribute, BufferGeometry, CanvasTexture, RepeatWrapping, SRGBColorSpace } from 'three';

/** Everything in the scene is in metres. The model stays in millimetres. */
export const METRE = 0.001;
export const toScene = ({ x, y }: Point, height: number): [number, number, number] => [x * METRE, height * METRE, -y * METRE];
export const toPlanPoint = (at: { x: number; z: number }): Point => ({ x: at.x / METRE, y: -at.z / METRE });

export function geometryOf(mesh: Mesh): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(Float32Array.from(mesh.positions, (value) => value * METRE), 3));
  geometry.setAttribute('normal', new BufferAttribute(Float32Array.from(mesh.normals), 3));
  geometry.setAttribute('uv', new BufferAttribute(Float32Array.from(mesh.uvs), 2));
  geometry.setAttribute('color', new BufferAttribute(Float32Array.from(mesh.colours), 3));
  return geometry;
}

const textures = new WeakMap<HTMLCanvasElement, CanvasTexture>();
export function mapOf(canvas: HTMLCanvasElement): CanvasTexture {
  let texture = textures.get(canvas);
  if (!texture) {
    texture = new CanvasTexture(canvas);
    texture.wrapS = RepeatWrapping;
    texture.wrapT = RepeatWrapping;
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = 8;
    textures.set(canvas, texture);
  }
  return texture;
}
