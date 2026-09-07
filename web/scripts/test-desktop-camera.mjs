import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Box3, Vector3, Raycaster } from 'three';
import { DesktopCamera, DesktopDrag } from '../lib/desktop-camera.ts';

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, `${a} != ${b}`);
const box = new Box3(new Vector3(-20, 2, 7), new Vector3(6, 14, 83));
function camera() {
  const view = new DesktopCamera();
  view.resize(900, 560);
  view.fit(box, true);
  return view;
}
function pixels(view, point) {
  const p = new Vector3(...point).project(view.camera);
  return [((p.x + 1) * view.width) / 2, ((1 - p.y) * view.height) / 2];
}
function rotated(point, yaw, pitch) {
  const [x, y, z] = point;
  const xx = Math.cos(yaw) * x + Math.sin(yaw) * z;
  const zz = -Math.sin(yaw) * x + Math.cos(yaw) * z;
  return [
    xx,
    Math.cos(pitch) * y - Math.sin(pitch) * zz,
    Math.sin(pitch) * y + Math.cos(pitch) * zz,
  ];
}
test('reset matches desktop angles, bounding-box center and orthographic fit', () => {
  const v = camera();
  close(v.yaw, (-42 * Math.PI) / 180);
  close(v.pitch, (24 * Math.PI) / 180);
  assert.deepEqual(v.center.toArray(), [-7, 8, 45]);
  close(v.span, 76);
  close(v.fitDiameter, Math.hypot(26, 12, 76));
  close(v.scale, (560 * 0.86) / Math.hypot(26, 12, 76));
  const p = pixels(v, v.center.toArray());
  close(p[0], 450);
  close(p[1], 280);
});
test('drag order, logical pixel sensitivity and pitch clamp match desktop', () => {
  const v = camera();
  v.yaw = 0.2;
  v.pitch = -0.3;
  v.orbit(10, 20);
  close(v.yaw, 0.32);
  close(v.pitch, -0.06);
  v.orbit(0, 1000);
  close(v.pitch, 1.45);
  v.orbit(0, -1000);
  close(v.pitch, -1.45);
  v.orbit(1000, 0);
  close(v.yaw, 12.32);
});
test('projection matches yaw-then-pitch at asymmetric landmarks through long drags', () => {
  const v = camera();
  const points = [
    [-20, 2, 7],
    [6, 14, 83],
    [5, 3, 57],
    [-3, 10, 16],
  ];
  for (const [dx, dy] of [
    [0, 0],
    [100, 0],
    [0, 60],
    [-75, -42],
    [200, 400],
    [30, -800],
  ]) {
    v.orbit(dx, dy);
    for (const point of points) {
      const r = rotated(
        point.map((n, i) => n - v.center.getComponent(i)),
        v.yaw,
        v.pitch,
      );
      const p = pixels(v, point);
      close(p[0], 450 + r[0] * v.scale);
      close(p[1], 280 - r[1] * v.scale);
    }
  }
});
test('diagonal drags do not introduce trackball roll or path-dependent axes', () => {
  const a = camera(),
    b = camera();
  a.orbit(45, 25);
  for (let i = 0; i < 5; i++) b.orbit(9, 5);
  a.camera.quaternion
    .toArray()
    .forEach((value, i) => close(value, b.camera.quaternion.toArray()[i]));
  a.orbit(-45, -25);
  close(a.yaw, (-42 * Math.PI) / 180);
  close(a.pitch, (24 * Math.PI) / 180);
});
test('pan is screen-space only; orbit, zoom and resize never move the pivot', () => {
  const v = camera(),
    center = v.center.toArray();
  v.pan(75, -20);
  v.orbit(160, 40);
  v.zoomBy(1.12);
  v.resize(470, 700);
  assert.deepEqual(v.center.toArray(), center);
  const p = pixels(v, center);
  close(p[0], 470 / 2 + 75);
  close(p[1], 700 / 2 - 20);
});
test('focus changes pivot but preserves yaw/pitch; reset returns to whole vehicle', () => {
  const v = camera();
  v.orbit(76, -23);
  v.pan(50, 70);
  v.zoomBy(2);
  const angles = [v.yaw, v.pitch];
  v.fit(new Box3(new Vector3(2, 3, 4), new Vector3(4, 7, 10)));
  assert.deepEqual(v.center.toArray(), [3, 5, 7]);
  assert.deepEqual([v.yaw, v.pitch], angles);
  assert.equal(v.zoom, 1);
  assert.equal(v.panX, 0);
  assert.equal(v.panY, 0);
  v.fit(box, true);
  assert.deepEqual(v.center.toArray(), [-7, 8, 45]);
});
test('empty focus does not disturb the view, zoom is clamped', () => {
  const v = camera(),
    before = v.camera.matrixWorld.toArray();
  v.fit(new Box3());
  assert.deepEqual(v.camera.matrixWorld.toArray(), before);
  v.zoomBy(100);
  assert.equal(v.zoom, 8);
  v.zoomBy(0.00001);
  assert.equal(v.zoom, 0.2);
});
test('click dead zone includes accumulated movement, uses desktop Manhattan threshold', () => {
  const drag = new DesktopDrag(100, 100);
  assert.equal(drag.move(102, 102), null);
  assert.equal(drag.moved, false);
  assert.deepEqual(drag.move(103, 102), [3, 2]);
  assert.deepEqual(drag.move(104, 105), [1, 3]);
  assert.deepEqual(drag.move(100, 100), [-4, -5]);
  assert.equal(drag.moved, true);
});
test('orthographic picking ray still passes through the projected world point', () => {
  const v = camera();
  v.orbit(31, 46);
  v.pan(-30, 15);
  const point = new Vector3(3, 6, 25),
    projected = point.clone().project(v.camera);
  const ray = new Raycaster();
  ray.setFromCamera(projected, v.camera);
  close(ray.ray.distanceToPoint(point), 0);
});

const root = fileURLToPath(new URL('../../', import.meta.url));
test('small focused Body never clips surrounding ghost Bodies at any orbit angle', () => {
  const v = camera();
  const whole = new Box3(
    new Vector3(-100, -20, -300),
    new Vector3(250, 100, 200),
  );
  v.setSceneBounds(whole);
  v.fit(new Box3(new Vector3(40, 10, 20), new Vector3(41, 11, 21)));
  const center = v.center.toArray();
  for (const pitch of [-1.45, -0.8, 0, 0.8, 1.45]) {
    for (let step = 0; step < 72; step++) {
      v.yaw = (step * Math.PI) / 36;
      v.pitch = pitch;
      v.update();
      for (const x of [whole.min.x, whole.max.x])
        for (const y of [whole.min.y, whole.max.y])
          for (const z of [whole.min.z, whole.max.z]) {
            const point = new Vector3(x, y, z).project(v.camera);
            assert.ok(
              point.z > -1 && point.z < 1,
              `Clipped at yaw ${v.yaw}, pitch ${pitch}: ${point.z}`,
            );
          }
      assert.deepEqual(v.center.toArray(), center);
      const p = pixels(v, center);
      close(p[0], 450);
      close(p[1], 280);
    }
  }
});
test('full-scene clip range does not change focus projection or pixel scale', () => {
  const v = camera();
  v.orbit(29, 10);
  v.pan(23, 15);
  v.zoomBy(2);
  const points = [
      [1, 4, 26],
      [-10, 8, 44],
    ],
    before = points.map((point) => pixels(v, point));
  v.setSceneBounds(
    new Box3(new Vector3(-10000, -5000, -8000), new Vector3(6000, 4000, 20000)),
  );
  points.forEach((point, i) =>
    pixels(v, point).forEach((value, axis) => close(value, before[i][axis])),
  );
});
test(
  'live desktop Python functions produce the same drag angles and screen coordinates',
  {
    skip: !existsSync(root + 'swphysics/gpu_viewer.py'),
  },
  () => {
    // Import the production projection function; extract only the pure orbit helper
    // to avoid requiring a GUI/display or PySide in this Node test.
    const results = JSON.parse(
      execFileSync(
        'python3',
        [
          '-c',
          `
import ast,json,math
from pathlib import Path
from swphysics.viewer import rotate_point,preview_frame,ShapeMesh
tree=ast.parse(Path('swphysics/gpu_viewer.py').read_text())
function=next(n for n in tree.body if isinstance(n,ast.FunctionDef) and n.name=='legacy_orbit_angles')
env={'Tuple':tuple}
exec(compile(ast.Module(body=[function],type_ignores=[]),'gpu_viewer.py','exec'),env)
frame=preview_frame([ShapeMesh(((-20,2,7),(6,14,83)),())])
yaw,pitch=math.radians(-42),math.radians(24)
out=[]
for dx,dy in [(0,0),(20,15),(-81,24),(300,900),(-81,-1500)]:
 yaw,pitch=env['legacy_orbit_angles'](yaw,pitch,dx,dy)
 point=rotate_point(tuple(a-b for a,b in zip((3,6,25),frame.center)),yaw,pitch)
 scale=560*.86/frame.fit_diameter
 out.append({'dx':dx,'dy':dy,'yaw':yaw,'pitch':pitch,'x':450+point[0]*scale,'y':280-point[1]*scale})
print(json.dumps(out))
`,
        ],
        {
          cwd: root,
          env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' },
          encoding: 'utf8',
        },
      ),
    );
    const v = camera();
    for (const ref of results) {
      v.orbit(ref.dx, ref.dy);
      close(v.yaw, ref.yaw);
      close(v.pitch, ref.pitch);
      const p = pixels(v, [3, 6, 25]);
      close(p[0], ref.x);
      close(p[1], ref.y);
    }
  },
);
