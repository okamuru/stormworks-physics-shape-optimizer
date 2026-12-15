'use client';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { DesktopCamera, DesktopDrag } from '@/lib/desktop-camera';
import type { Analysis, PhysicsMesh } from '@/lib/engine-client';
import { bodyColor } from '@/lib/body-management';
import { GhostRenderer } from '@/lib/ghost-renderer';

export const BODY_COLORS = [
  '#ad7cff',
  '#12cba4',
  '#ffbb40',
  '#40b5ff',
  '#ff658a',
  '#a4dd46',
  '#db82eb',
  '#ff8948',
  '#74dcd8',
  '#a5b3ff',
];
type Props = {
  analysis: Analysis;
  optimized: boolean;
  management: boolean;
  hidden: Set<number>;
  excluded: Set<number>;
  selected: Set<number>;
  ghost: boolean;
  ghostOpacity: number;
  idleOpacity: number;
  resetKey: number;
  focusKey: number;
  onPick: (index: number | null, add: boolean, cycle?: boolean) => void;
  hovered: number | null;
  onHover: (index: number | null) => void;
  errorLabel: string;
};
type Runtime = {
  camera: THREE.OrthographicCamera;
  view: DesktopCamera;
  scene: THREE.Scene;
  objects: THREE.Mesh[];
  hitCycle: { ids: number[]; position: number };
  bounds: THREE.Box3;
  renderer: THREE.WebGLRenderer;
  render: () => void;
  fit: (box: THREE.Box3, reset?: boolean) => void;
};

function disposeBody(mesh: THREE.Mesh) {
  mesh.geometry.dispose();
  (mesh.material as THREE.Material).dispose();
  for (const child of mesh.children) {
    const line = child as THREE.LineSegments;
    line.geometry.dispose();
    (line.material as THREE.Material).dispose();
  }
}

function geometry(
  meshes: PhysicsMesh[],
  bodyIndex: number,
  management: boolean,
) {
  const positions: number[] = [],
    colors: number[] = [];
  for (let shape = 0; shape < meshes.length; shape++) {
    const mesh = meshes[shape];
    const color = new THREE.Color(
      management
        ? bodyColor(bodyIndex)
        : BODY_COLORS[shape % BODY_COLORS.length],
    );
    for (const face of mesh.faces)
      for (let i = 1; i + 1 < face.length; i++) {
        for (const index of [face[0], face[i], face[i + 1]]) {
          const point = mesh.vertices[index];
          positions.push(...point);
          colors.push(color.r, color.g, color.b);
        }
      }
  }
  const result = new THREE.BufferGeometry();
  result.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3),
  );
  result.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  result.computeVertexNormals();
  result.computeBoundingBox();
  return result;
}

export function PhysicsPreview(props: Props) {
  const mount = useRef<HTMLDivElement>(null),
    state = useRef<Runtime | null>(null),
    latest = useRef(props);
  useLayoutEffect(() => {
    latest.current = props;
  });
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const element = mount.current!;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    } catch {
      queueMicrotask(() => setFailed(true));
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setClearColor('#0b1728');
    element.appendChild(renderer.domElement);
    const view = new DesktopCamera();
    const camera = view.camera;
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xffffff, 0x7082a4, 2.8));
    const light = new THREE.DirectionalLight(0xffffff, 2);
    light.position.set(4, 8, 6);
    scene.add(light);
    const ghosts = new GhostRenderer();
    const render = () =>
      ghosts.render(renderer, scene, camera, runtime.objects);
    const runtime: Runtime = {
      camera,
      view,
      scene,
      objects: [],
      hitCycle: { ids: [], position: -1 },
      bounds: new THREE.Box3(),
      renderer,
      render,
      fit(box, reset = false) {
        view.fit(box, reset);
        render();
      },
    };
    state.current = runtime;
    const resize = new ResizeObserver(() => {
      const width = element.clientWidth,
        height = element.clientHeight;
      if (!width || !height) return;
      renderer.setSize(width, height);
      view.resize(width, height);
      render();
    });
    resize.observe(element);
    renderer.setSize(element.clientWidth, element.clientHeight);
    view.resize(element.clientWidth, element.clientHeight);
    let pointer: { id: number; button: number; drag: DesktopDrag } | null =
      null;
    const touches = new Map<number, { x: number; y: number }>();
    let multiTouch = false;
    renderer.domElement.style.cursor = 'grab';
    let hoverFrame = 0;
    let hoverPoint: { x: number; y: number } | null = null;
    const ray = new THREE.Raycaster();
    const hitIds = (x: number, y: number) => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (!rect.width || !rect.height) return [];
      ray.setFromCamera(
        new THREE.Vector2(
          ((x - rect.left) / rect.width) * 2 - 1,
          (-(y - rect.top) / rect.height) * 2 + 1,
        ),
        camera,
      );
      return [
        ...new Set(
          ray
            .intersectObjects(
              runtime.objects.filter((mesh) => mesh.visible),
              false,
            )
            .map((hit) => hit.object.userData.index as number),
        ),
      ];
    };
    const clearHover = () => {
      hoverPoint = null;
      if (latest.current.hovered !== null) latest.current.onHover(null);
    };
    const down = (event: PointerEvent) => {
      if (event.button > 2) return;
      renderer.domElement.setPointerCapture(event.pointerId);
      if (event.pointerType === 'touch') {
        touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
        if (touches.size > 1) multiTouch = true;
      }
      if (multiTouch) pointer = null;
      else
        pointer = {
          id: event.pointerId,
          button: event.button,
          drag: new DesktopDrag(event.clientX, event.clientY),
        };
      renderer.domElement.style.cursor = 'grabbing';
      clearHover();
      event.preventDefault();
    };
    const move = (event: PointerEvent) => {
      if (multiTouch) {
        if (!touches.has(event.pointerId)) return;
        const before = [...touches.values()];
        touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
        const after = [...touches.values()];
        if (before.length === 2 && after.length === 2) {
          const distance = (points: { x: number; y: number }[]) =>
            Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
          const previousDistance = distance(before);
          if (previousDistance > 0)
            view.zoomBy(distance(after) / previousDistance);
          view.pan(
            (after[0].x + after[1].x - before[0].x - before[1].x) / 2,
            (after[0].y + after[1].y - before[0].y - before[1].y) / 2,
          );
          runtime.render();
        }
        return;
      }
      if (touches.has(event.pointerId))
        touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pointer && pointer.id === event.pointerId) {
        const delta = pointer.drag.move(event.clientX, event.clientY);
        if (delta) {
          if (pointer.button === 0) view.orbit(...delta);
          else if (pointer.button === 2) view.pan(...delta);
          else view.zoomBy(Math.exp(-delta[1] * 0.01));
          runtime.render();
        }
        return;
      }
      if (!latest.current.management) return;
      hoverPoint = { x: event.clientX, y: event.clientY };
      if (!hoverFrame)
        hoverFrame = requestAnimationFrame(() => {
          hoverFrame = 0;
          if (!hoverPoint || pointer) return;
          const index = hitIds(hoverPoint.x, hoverPoint.y)[0] ?? null;
          if (index !== latest.current.hovered) latest.current.onHover(index);
        });
    };
    const up = (event: PointerEvent) => {
      touches.delete(event.pointerId);
      const origin = pointer?.id === event.pointerId ? pointer : null;
      if (origin) pointer = null;
      const wasMultiTouch = multiTouch;
      if (!touches.size) {
        multiTouch = false;
        renderer.domElement.style.cursor = 'grab';
      }
      if (renderer.domElement.hasPointerCapture(event.pointerId))
        renderer.domElement.releasePointerCapture(event.pointerId);
      if (
        !origin ||
        origin.button !== 0 ||
        origin.drag.moved ||
        wasMultiTouch ||
        !latest.current.management
      )
        return;
      const ids = hitIds(event.clientX, event.clientY);
      let index = ids[0] ?? null;
      if (event.altKey && ids.length) {
        const cycle = runtime.hitCycle;
        const same =
          ids.length === cycle.ids.length &&
          ids.every((id, i) => id === cycle.ids[i]);
        cycle.position = same ? (cycle.position + 1) % ids.length : 0;
        cycle.ids = ids;
        index = ids[cycle.position];
      } else runtime.hitCycle = { ids: [], position: -1 };
      latest.current.onPick(
        index,
        event.shiftKey || event.ctrlKey || event.metaKey,
        event.altKey,
      );
    };
    const cancel = () => {
      pointer = null;
      touches.clear();
      multiTouch = false;
      renderer.domElement.style.cursor = 'grab';
      clearHover();
    };
    const dbl = (event: MouseEvent) => {
      if (event.button === 0 && !latest.current.management)
        runtime.fit(runtime.bounds, true);
    };
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      if (event.deltaY) {
        view.zoomBy(event.deltaY < 0 ? 1.12 : 1 / 1.12);
        runtime.render();
      }
    };
    const contextMenu = (event: Event) => event.preventDefault();
    const lost = (e: Event) => {
      e.preventDefault();
      setFailed(true);
    };
    renderer.domElement.addEventListener('pointerdown', down);
    renderer.domElement.addEventListener('pointermove', move);
    renderer.domElement.addEventListener('pointerup', up);
    renderer.domElement.addEventListener('pointercancel', cancel);
    renderer.domElement.addEventListener('pointerleave', clearHover);
    renderer.domElement.addEventListener('dblclick', dbl);
    renderer.domElement.addEventListener('wheel', wheel, { passive: false });
    renderer.domElement.addEventListener('contextmenu', contextMenu);
    window.addEventListener('blur', cancel);
    renderer.domElement.addEventListener('webglcontextlost', lost);
    return () => {
      cancelAnimationFrame(hoverFrame);
      resize.disconnect();
      window.removeEventListener('blur', cancel);
      runtime.objects.forEach(disposeBody);
      ghosts.dispose();
      renderer.dispose();
      renderer.domElement.remove();
      state.current = null;
    };
  }, []);

  // Fixed whole-vehicle bounds are shared by both previews and every Body.
  useEffect(() => {
    const s = state.current;
    if (!s) return;
    s.bounds.makeEmpty();
    for (const body of props.analysis.bodies)
      for (const mesh of [...body.beforeMeshes, ...body.afterMeshes])
        for (const point of mesh.vertices)
          s.bounds.expandByPoint(new THREE.Vector3(...point));
    s.view.setSceneBounds(s.bounds);
    s.fit(s.bounds, true);
  }, [props.analysis]);

  useEffect(() => {
    const s = state.current;
    if (!s) return;
    s.objects.forEach((mesh) => {
      s.scene.remove(mesh);
      disposeBody(mesh);
    });
    s.hitCycle = { ids: [], position: -1 };
    s.objects = props.analysis.bodies.map((body) => {
      const meshes =
        props.optimized && !props.excluded.has(body.index)
          ? body.afterMeshes
          : body.beforeMeshes;
      const material = new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.9,
        metalness: 0,
        side: THREE.DoubleSide,
        polygonOffset: props.management,
        polygonOffsetFactor: 1,
        polygonOffsetUnits: 1,
      });
      const mesh = new THREE.Mesh(
        geometry(meshes, body.index, props.management),
        material,
      );
      mesh.userData.index = body.index;
      s.scene.add(mesh);
      return mesh;
    });
    s.render();
  }, [props.analysis, props.optimized, props.excluded, props.management]);

  useEffect(() => {
    const s = state.current;
    if (!s) return;
    s.objects.forEach((mesh) => {
      const index = mesh.userData.index;
      mesh.visible = !props.hidden.has(index);
      const material = mesh.material as THREE.MeshStandardMaterial;
      material.opacity = !props.management
        ? 1
        : props.selected.size === 0
          ? props.idleOpacity
          : props.selected.has(index)
            ? 1
            : props.ghost
              ? props.ghostOpacity
              : 1;
      material.transparent = material.opacity < 1;
      material.depthWrite = !material.transparent;
      const selected = props.management && props.selected.has(index),
        hovered = props.management && props.hovered === index;
      material.emissive.set(
        selected ? '#252018' : hovered ? '#13232c' : '#000000',
      );
      // Build edge buffers only for Bodies that are actually highlighted.
      let outline = mesh.children[0] as THREE.LineSegments | undefined;
      if ((selected || hovered) && !outline) {
        outline = new THREE.LineSegments(
          new THREE.EdgesGeometry(mesh.geometry),
          // Keep highlights out of the opaque depth-writing pass. Otherwise
          // a hovered ghost's edges can mask other ghost Bodies behind it.
          new THREE.LineBasicMaterial({
            color: '#ffe16e',
            transparent: true,
            depthWrite: false,
          }),
        );
        outline.renderOrder = 2;
        mesh.add(outline);
      }
      if (outline) {
        outline.visible = selected || hovered;
        (outline.material as THREE.LineBasicMaterial).color.set(
          selected ? '#ffe16e' : '#73cfff',
        );
      }
      mesh.renderOrder = material.transparent ? 1 : 0;
      material.needsUpdate = true;
    });
    s.render();
  }, [
    props.analysis,
    props.optimized,
    props.excluded,
    props.management,
    props.hidden,
    props.selected,
    props.hovered,
    props.ghost,
    props.ghostOpacity,
    props.idleOpacity,
  ]);
  useEffect(() => {
    const s = state.current;
    if (s) s.fit(s.bounds, true);
  }, [props.resetKey]);
  useEffect(() => {
    const s = state.current;
    if (!s || !latest.current.selected.size) return;
    const bounds = new THREE.Box3();
    for (const body of latest.current.analysis.bodies) {
      if (
        !latest.current.selected.has(body.index) ||
        latest.current.hidden.has(body.index)
      )
        continue;
      // Desktop uses both states as a stable focus frame, not the displayed state alone.
      const optimized = latest.current.excluded.has(body.index)
        ? []
        : body.afterMeshes;
      for (const mesh of [...body.beforeMeshes, ...optimized])
        for (const point of mesh.vertices)
          bounds.expandByPoint(new THREE.Vector3(...point));
    }
    s.fit(bounds); // Preserve yaw/pitch; explicitly reframe the pivot on focus.
  }, [props.focusKey]);
  return (
    <div className="canvas-host" ref={mount}>
      {failed && (
        <div className="gpu-error" role="alert">
          {props.errorLabel}
        </div>
      )}
    </div>
  );
}
