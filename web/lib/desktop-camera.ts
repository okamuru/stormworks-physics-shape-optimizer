import { Box3, OrthographicCamera, Quaternion, Vector3 } from 'three';

/** Renderer boundary matching gpu_viewer.py and assets/gpu_viewer.qml.
 * Desktop transforms centered geometry by Rx(pitch) * Ry(yaw). Here the
 * inverse is applied to the camera so mesh coordinates and picking stay intact.
 */
export class DesktopCamera {
  readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0.01, 100);
  readonly center = new Vector3();
  readonly sceneBounds = new Box3();
  yaw = (-42 * Math.PI) / 180;
  pitch = (24 * Math.PI) / 180;
  zoom = 1;
  panX = 0;
  panY = 0;
  span = 1;
  fitDiameter = 1;
  width = 1;
  height = 1;

  get scale() {
    return Math.max(
      0.1,
      ((Math.min(this.width, this.height) * 0.86) / this.fitDiameter) *
        this.zoom,
    );
  }

  fit(bounds: Box3, reset = false) {
    if (bounds.isEmpty()) return;
    if (this.sceneBounds.isEmpty()) this.sceneBounds.copy(bounds);
    bounds.getCenter(this.center);
    const size = bounds.getSize(new Vector3());
    this.span = Math.max(size.x, size.y, size.z, 1);
    this.fitDiameter = Math.max(size.length(), 1);
    this.zoom = 1;
    this.panX = this.panY = 0;
    if (reset) {
      this.yaw = (-42 * Math.PI) / 180;
      this.pitch = (24 * Math.PI) / 180;
    }
    this.update();
  }

  setSceneBounds(bounds: Box3) {
    this.sceneBounds.copy(bounds);
    this.update();
  }

  resize(width: number, height: number) {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.update();
  }

  orbit(deltaX: number, deltaY: number) {
    this.yaw += deltaX * 0.012;
    this.pitch = Math.max(-1.45, Math.min(1.45, this.pitch + deltaY * 0.012));
    this.update();
  }

  pan(deltaX: number, deltaY: number) {
    // Screen-space pan is separate from the world-space rotation center.
    this.panX += deltaX;
    this.panY += deltaY;
    this.update();
  }

  zoomBy(factor: number) {
    this.zoom = Math.max(0.2, Math.min(8, this.zoom * factor));
    this.update();
  }

  update() {
    const inverse = new Quaternion()
      .setFromAxisAngle(new Vector3(1, 0, 0), this.pitch)
      .multiply(
        new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), this.yaw),
      )
      .invert();
    const camera = this.camera,
      scale = this.scale;
    // Focusing changes the pivot and magnification, not which Bodies exist.
    // A focus-sized camera distance / clip interval can put surrounding ghost
    // Bodies behind the camera as it rotates. Enclose the entire scene around
    // the current pivot; this has no effect on orthographic screen coordinates.
    const reach = this.sceneBounds.isEmpty()
      ? this.span
      : Math.hypot(
          ...(['x', 'y', 'z'] as const).map((axis) =>
            Math.max(
              Math.abs(this.sceneBounds.min[axis] - this.center[axis]),
              Math.abs(this.sceneBounds.max[axis] - this.center[axis]),
            ),
          ),
        );
    const margin = Math.max(reach * 0.01, 1);
    const distance = Math.max(this.span * 4, 10, reach + margin + 1);
    camera.quaternion.copy(inverse);
    camera.up.set(0, 1, 0).applyQuaternion(inverse);
    camera.position
      .set(-this.panX / scale, this.panY / scale, distance)
      .applyQuaternion(inverse)
      .add(this.center);
    camera.left = -this.width / (2 * scale);
    camera.right = -camera.left;
    camera.top = this.height / (2 * scale);
    camera.bottom = -camera.top;
    camera.near = Math.max(0.01, distance - reach - margin);
    camera.far = distance + reach + margin;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
  }
}

/** Qt waits for a Manhattan distance > 4 logical pixels before orbiting. */
export class DesktopDrag {
  readonly startX: number;
  readonly startY: number;
  private previousX: number;
  private previousY: number;
  moved = false;
  constructor(startX: number, startY: number) {
    this.startX = startX;
    this.startY = startY;
    this.previousX = startX;
    this.previousY = startY;
  }
  move(x: number, y: number): [number, number] | null {
    if (
      !this.moved &&
      Math.abs(x - this.startX) + Math.abs(y - this.startY) <= 4
    )
      return null;
    const delta: [number, number] = [x - this.previousX, y - this.previousY];
    this.previousX = x;
    this.previousY = y;
    this.moved = true;
    return delta;
  }
}
