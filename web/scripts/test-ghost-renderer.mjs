import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  GhostRenderer,
  ghostScissor,
  ghostWeightGLSL,
} from '../lib/ghost-renderer.ts';
import { DesktopCamera } from '../lib/desktop-camera.ts';

// CPU reference of the shader equations. This is numerical/pipeline coverage,
// not a GPU screenshot or a claim that a browser compiled these shaders.
function composite(layers, opaqueDepth = 1) {
  const sum = [0, 0, 0];
  let weightSum = 0,
    opticalDepth = 0;
  for (const { colour, alpha, depth } of layers) {
    if (depth > opaqueDepth || alpha <= 0) continue;
    const weight = 0.05 + 8 * (1 - depth) ** 3;
    for (let i = 0; i < 3; i++) sum[i] += colour[i] * alpha * weight;
    weightSum += alpha * weight;
    opticalDepth -= Math.log(1 - alpha);
  }
  const alpha = 1 - Math.exp(-opticalDepth);
  return {
    alpha,
    colour: sum.map((c) => (c / Math.max(weightSum, 0.00001)) * alpha),
  };
}
function close(a, b) {
  assert.ok(Math.abs(a - b) < 1e-10, `${a} != ${b}`);
}

test('nested ghost contribution is independent of Body submission order', () => {
  const layers = [
    { colour: [1, 0, 0], alpha: 0.25, depth: 0.2 },
    { colour: [0, 1, 0], alpha: 0.25, depth: 0.4 },
    { colour: [0, 0, 1], alpha: 0.25, depth: 0.6 },
  ];
  const expected = composite(layers);
  for (const order of [
    [0, 1, 2],
    [0, 2, 1],
    [1, 0, 2],
    [1, 2, 0],
    [2, 0, 1],
    [2, 1, 0],
  ]) {
    const actual = composite(order.map((i) => layers[i]));
    close(actual.alpha, expected.alpha);
    actual.colour.forEach((v, i) => close(v, expected.colour[i]));
  }
  assert.ok(
    expected.colour.every((c) => c > 0),
    'inner ghosts still contribute',
  );
  assert.ok(expected.colour[0] > expected.colour[1]);
  assert.ok(expected.colour[1] > expected.colour[2]);
  close(expected.alpha, 1 - 0.75 ** 3);
});

test('opaque Bodies occlude ghosts; ghosts do not become depth-writing occluders', () => {
  const front = { colour: [1, 0, 0], alpha: 0.25, depth: 0.2 };
  const behind = { colour: [0, 1, 0], alpha: 0.25, depth: 0.8 };
  assert.deepEqual(composite([front, behind], 0.5), composite([front]));
  assert.ok(composite([front, behind]).colour[1] > 0);
  close(composite([front]).alpha, 0.25);
});

test('nested rotated boxes stay covered and inner colour remains present across 360 degrees', () => {
  const view = new DesktopCamera();
  view.resize(800, 600);
  const boxes = [8, 4, 1].map(
    (s) =>
      new THREE.Box3(new THREE.Vector3(-s, -s, -s), new THREE.Vector3(s, s, s)),
  );
  view.fit(boxes[0], true);
  const ray = new THREE.Raycaster(),
    point = new THREE.Vector3();
  for (let angle = 0; angle < 360; angle += 5) {
    view.yaw = (angle * Math.PI) / 180;
    view.pitch = Math.sin(view.yaw) * 1.2;
    view.update();
    ray.setFromCamera(new THREE.Vector2(0, 0), view.camera);
    const layers = boxes.map((box, i) => {
      assert.ok(ray.ray.intersectBox(box, point));
      const depth = (point.clone().project(view.camera).z + 1) / 2;
      const rect = ghostScissor(box, view.camera, 1600, 1200);
      assert.ok(
        rect.x <= 800 &&
          rect.y <= 600 &&
          rect.x + rect.z >= 800 &&
          rect.y + rect.w >= 600,
      );
      return {
        colour: [0, 1, 2].map((c) => (c === i ? 1 : 0)),
        alpha: 0.25,
        depth,
      };
    });
    const result = composite(layers);
    assert.ok(result.colour.every((c) => c > 0));
    close(result.alpha, 1 - 0.75 ** 3);
    close(result.colour[2], composite([...layers].reverse()).colour[2]);
  }
});

function fixture(support = true) {
  const camera = new DesktopCamera();
  camera.resize(100, 100);
  const scene = new THREE.Scene();
  const objects = [1, 0.25, 0.25, 0.25, 0].map((opacity, i) => {
    const material = new THREE.MeshStandardMaterial({
      transparent: opacity < 1,
      opacity,
      depthWrite: opacity === 1,
    });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), material);
    mesh.userData.index = i;
    const line = new THREE.LineSegments(
      new THREE.EdgesGeometry(mesh.geometry),
      new THREE.LineBasicMaterial({ transparent: true, depthWrite: false }),
    );
    mesh.add(line);
    scene.add(mesh);
    return mesh;
  });
  objects[3].visible = false;
  camera.fit(
    new THREE.Box3(new THREE.Vector3(-2, -2, -2), new THREE.Vector3(2, 2, 2)),
  );
  const calls = [];
  let currentTarget = null,
    clearAlpha = 1;
  const clearColour = new THREE.Color('#0b1728');
  const renderer = {
    autoClear: true,
    extensions: { has: () => support },
    getDrawingBufferSize: (v) => v.set(200, 200),
    getRenderTarget: () => currentTarget,
    setRenderTarget: (t) => {
      currentTarget = t;
    },
    getClearColor: (c) => c.copy(clearColour),
    getClearAlpha: () => clearAlpha,
    setClearColor: (c, a) => {
      clearColour.set(c);
      clearAlpha = a;
    },
    clear: () => {},
    render(s, c) {
      s.updateMatrixWorld(true);
      calls.push({
        target: currentTarget,
        scene: s,
        camera: c,
        bodies: objects
          .filter((m) => m.visible && m.material.visible)
          .map((m) => m.userData.index),
        surfaces: objects
          .filter((m) => m.visible && m.material.visible)
          .map((m) => ({
            transparent: m.material.transparent,
            opacity: m.material.opacity,
            depthWrite: m.material.depthWrite,
          })),
        outlines: objects
          .filter((m) => m.visible && m.children[0].visible)
          .map((m) => m.userData.index),
      });
    },
  };
  return { camera: camera.camera, scene, objects, calls, renderer };
}

test('pipeline renders one opaque nearest-surface layer per visible ghost and restores state', () => {
  const f = fixture(),
    renderer = new GhostRenderer();
  const original = f.objects.map((m) => ({
    material: m.material,
    visible: m.visible,
  }));
  renderer.render(f.renderer, f.scene, f.camera, f.objects);
  const bodyPasses = f.calls.filter((c) => c.scene === f.scene);
  assert.deepEqual(
    bodyPasses.map((c) => c.bodies),
    [[0], [1], [2], []],
  );
  assert.deepEqual(
    bodyPasses.map((c) => c.outlines),
    [[], [], [], [0, 1, 2, 4]],
  );
  for (const pass of bodyPasses.slice(1, 3))
    assert.deepEqual(pass.surfaces, [
      { transparent: false, opacity: 1, depthWrite: true },
    ]);
  assert.equal(f.calls.length, 7);
  f.objects.forEach((m, i) => {
    assert.equal(m.material, original[i].material);
    assert.equal(m.visible, original[i].visible);
    assert.equal(m.material.visible, true);
    assert.equal(m.children[0].visible, true);
  });
  assert.equal(f.renderer.autoClear, true);
  assert.equal(f.renderer.getRenderTarget(), null);
  assert.equal(f.renderer.getClearAlpha(), 1);
  assert.equal(renderer.accumulation.textures.length, 2);
  assert.ok(renderer.accumulate.fragmentShader.includes(ghostWeightGLSL));
  assert.equal(renderer.accumulate.blendSrc, THREE.OneFactor);
  assert.equal(renderer.accumulate.blendDst, THREE.OneFactor);
  assert.equal(renderer.accumulate.depthWrite, false);
  assert.equal(renderer.composite.depthFunc, THREE.AlwaysDepth);
  assert.equal(renderer.composite.depthWrite, true);
  renderer.dispose();
});

test('render failure restores original Body visibility, materials, highlights and renderer state', () => {
  const f = fixture(),
    renderer = new GhostRenderer();
  const materials = f.objects.map((m) => m.material);
  const originalRender = f.renderer.render.bind(f.renderer);
  f.renderer.render = (...args) => {
    originalRender(...args);
    if (f.calls.length === 2) throw new Error('test interruption');
  };
  assert.throws(
    () => renderer.render(f.renderer, f.scene, f.camera, f.objects),
    /test interruption/,
  );
  f.objects.forEach((m, i) => {
    assert.equal(m.material, materials[i]);
    assert.equal(m.material.visible, true);
    assert.equal(m.visible, i !== 3);
    assert.equal(m.children[0].visible, true);
  });
  assert.equal(f.renderer.autoClear, true);
  assert.equal(f.renderer.getRenderTarget(), null);
  renderer.dispose();
});

test('ordinary opaque preview and unsupported GPU retain the single-pass path', () => {
  for (const support of [true, false]) {
    const f = fixture(support),
      renderer = new GhostRenderer();
    if (support)
      f.objects.forEach((m) => {
        m.material.transparent = false;
      });
    renderer.render(f.renderer, f.scene, f.camera, f.objects);
    assert.equal(f.calls.length, 1);
    assert.equal(f.calls[0].target, null);
    renderer.dispose();
  }
});

test('off-screen bounds are skipped; target count is constant as Body count grows', () => {
  const f = fixture(),
    renderer = new GhostRenderer();
  const outside = new THREE.Box3(
    new THREE.Vector3(100, 100, 100),
    new THREE.Vector3(101, 101, 101),
  );
  assert.equal(ghostScissor(outside, f.camera, 200, 200), null);
  const targets = [renderer.base, renderer.layer, renderer.accumulation];
  for (let i = 0; i < 60; i++) {
    const m = f.objects[1].clone();
    m.material = f.objects[1].material.clone();
    f.scene.add(m);
    f.objects.push(m);
  }
  renderer.render(f.renderer, f.scene, f.camera, f.objects);
  assert.deepEqual(
    [renderer.base, renderer.layer, renderer.accumulation],
    targets,
  );
  assert.equal(new Set(f.calls.map((c) => c.target).filter(Boolean)).size, 3);
  renderer.dispose();
});
