import { linear, multiply, transform, type Mat4, type Vec3 } from './math.ts';
import type { Item, Material, Renderer } from './renderer.ts';
import { KIND } from './shaders.ts';
import { circle, cutTile, rectangle, roundCorners, screenFace, solid } from './shapes.ts';

const WIDTH = 1;
export const PHONE_HEIGHT = 2.11;
const BEZEL = 0.075;

export interface PhoneLook {
  dark: boolean;
  screen: NonNullable<Material['screen']>;
}

/** The phone: a celadon-glazed body, a screen, side buttons and a cut camera plate with three lenses. */
export function buildPhone(renderer: Renderer): (model: Mat4, look: PhoneLook) => Item[] {
  const body = renderer.mesh(solid(roundCorners(rectangle(WIDTH, PHONE_HEIGHT), 0.15, 8), 0.11, 0.04));
  const [w, h] = [WIDTH - BEZEL, PHONE_HEIGHT - BEZEL];
  const screen = renderer.mesh(screenFace(roundCorners(rectangle(w, h), 0.115, 8), w, h));
  const button = renderer.mesh(solid(roundCorners(rectangle(0.03, 0.26), 0.012, 3), 0.045, 0.008));
  const plate = renderer.mesh(solid(roundCorners(cutTile(0.4, 0.4, 0.07), 0.03, 4), 0.05, 0.02));
  const lens = renderer.mesh(solid(roundCorners(circle(0.07), 0.01, 2), 0.04, 0.012));

  const metal: Material = { kind: KIND.metal, color: linear('#A6B6AA'), rough: 0.22 };
  const glass: Material = { kind: KIND.ceramic, color: linear('#14211D'), rim: linear('#4F7769'), rough: 0.02 };
  const glaze = (color: string): Material => ({ kind: KIND.ceramic, color: linear(color), rim: linear('#EEF6F3'), rough: 0.05, seed: 3 });
  const [light, dark] = [glaze('#BFDCD1'), glaze('#8FBAAB')];
  const lenses: Vec3[] = [
    [0.16, 0.87, -0.095],
    [0.31, 0.87, -0.095],
    [0.16, 0.71, -0.095],
  ];

  return (model, look) => {
    const at = (move: Vec3, size?: Vec3) => multiply(model, transform(move, [0, 0, 0], size));
    const shell = look.dark ? dark : light;
    const picture: Material = { kind: KIND.screen, color: look.dark ? [0.86, 0.85, 0.82] : [0.97, 0.97, 0.97], screen: look.screen };
    return [
      { mesh: body, model, material: shell },
      { mesh: screen, model: at([0, 0, 0.0562]), material: picture },
      { mesh: button, model: at([0.505, 0.36, 0]), material: metal },
      { mesh: button, model: at([0.505, 0.02, 0], [1, 1.6, 1]), material: metal },
      { mesh: plate, model: at([0.23, 0.78, -0.066]), material: shell },
      ...lenses.map((move) => ({ mesh: lens, model: at(move), material: glass })),
    ];
  };
}
