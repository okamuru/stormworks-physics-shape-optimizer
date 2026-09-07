import * as THREE from 'three';

// Body-level weighted blended OIT. Unlike sorting whole transparent Meshes,
// this is independent of submission order, even for nested/intersecting Bodies.
// Approximate colour weighting, not exact sorted alpha compositing:
// https://jcgt.org/published/0002/02/09/
export const ghostWeightGLSL = '0.05 + 8.0 * pow(1.0 - depth, 3.0)';

/** Screen-space bounds, in framebuffer pixels (not CSS pixels). */
export function ghostScissor(
  box: THREE.Box3,
  camera: THREE.Camera,
  width: number,
  height: number,
) {
  if (box.isEmpty()) return null;
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  const point = new THREE.Vector3();
  for (const x of [box.min.x, box.max.x])
    for (const y of [box.min.y, box.max.y])
      for (const z of [box.min.z, box.max.z]) {
        point.set(x, y, z).project(camera);
        const px = ((point.x + 1) * width) / 2,
          py = ((point.y + 1) * height) / 2;
        x0 = Math.min(x0, px);
        y0 = Math.min(y0, py);
        x1 = Math.max(x1, px);
        y1 = Math.max(y1, py);
      }
  const left = Math.max(0, Math.floor(x0) - 1),
    bottom = Math.max(0, Math.floor(y0) - 1);
  const right = Math.min(width, Math.ceil(x1) + 1),
    top = Math.min(height, Math.ceil(y1) + 1);
  return right > left && top > bottom
    ? new THREE.Vector4(left, bottom, right - left, top - bottom)
    : null;
}

const quadVertex = `varying vec2 screenUV;
void main() { screenUV = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

function depthTarget() {
  const target = new THREE.WebGLRenderTarget(1, 1, {
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
  });
  target.depthTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
  return target;
}

export class GhostRenderer {
  private base = depthTarget();
  private layer = depthTarget();
  private accumulation = new THREE.WebGLRenderTarget(1, 1, {
    count: 2,
    type: THREE.HalfFloatType,
    depthBuffer: false,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
  });
  private layerMaterial = new THREE.MeshStandardMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    roughness: 0.9,
    metalness: 0,
    transparent: false,
    depthWrite: true,
  });
  private accumulate = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: quadVertex,
    fragmentShader: `
      varying vec2 screenUV;
      uniform sampler2D bodyColour, bodyDepth, opaqueDepth;
      uniform float opacity;
      layout(location = 0) out vec4 weightedColour;
      layout(location = 1) out vec4 opticalDepth;
      void main() {
        vec4 body = texture(bodyColour, screenUV);
        float depth = texture(bodyDepth, screenUV).r;
        if (body.a == 0.0 || depth > texture(opaqueDepth, screenUV).r) discard;
        float alpha = clamp(opacity, 0.0, 0.9999);
        float weight = ${ghostWeightGLSL};
        weightedColour = vec4(body.rgb * alpha * weight, alpha * weight);
        opticalDepth = vec4(-log(max(1.0 - alpha, 0.0001)), 0.0, 0.0, 0.0);
      }`,
    uniforms: {
      bodyColour: { value: this.layer.texture },
      bodyDepth: { value: this.layer.depthTexture },
      opaqueDepth: { value: this.base.depthTexture },
      opacity: { value: 0.25 },
    },
    depthTest: false,
    depthWrite: false,
    transparent: true,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    blendEquation: THREE.AddEquation,
  });
  private composite = new THREE.ShaderMaterial({
    vertexShader: quadVertex,
    fragmentShader: `
      varying vec2 screenUV;
      uniform sampler2D opaqueColour, opaqueDepth, weightedColour, opticalDepth;
      void main() {
        vec4 sum = texture2D(weightedColour, screenUV);
        float alpha = 1.0 - exp(-texture2D(opticalDepth, screenUV).r);
        vec3 base = texture2D(opaqueColour, screenUV).rgb;
        gl_FragColor = vec4(mix(base, sum.rgb / max(sum.a, 0.00001), alpha), 1.0);
        gl_FragDepth = texture2D(opaqueDepth, screenUV).r;
        #include <colorspace_fragment>
      }`,
    uniforms: {
      opaqueColour: { value: this.base.texture },
      opaqueDepth: { value: this.base.depthTexture },
      weightedColour: { value: this.accumulation.textures[0] },
      opticalDepth: { value: this.accumulation.textures[1] },
    },
    // Restore opaque depth for the highlight pass. A disabled depth test also
    // disables depth writes in WebGL, even when depthWrite is true.
    depthTest: true,
    depthFunc: THREE.AlwaysDepth,
    depthWrite: true,
  });
  private quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.accumulate);
  private quadScene = new THREE.Scene();
  private quadCamera = new THREE.Camera();
  private size = new THREE.Vector2();
  private worldBounds = new THREE.Box3();
  private supported: boolean | undefined;

  constructor() {
    this.quad.frustumCulled = false;
    this.quadScene.add(this.quad);
  }

  render(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.OrthographicCamera,
    objects: THREE.Mesh[],
  ) {
    const ghosts = objects.filter(
      (mesh) =>
        mesh.visible &&
        (mesh.material as THREE.Material).transparent &&
        (mesh.material as THREE.Material).opacity > 0,
    );
    if (!ghosts.length) {
      renderer.render(scene, camera);
      return;
    }
    this.supported ??= renderer.extensions.has('EXT_color_buffer_float');
    // Preserve a working preview on GPUs without blendable half-float targets.
    if (!this.supported) {
      renderer.render(scene, camera);
      return;
    }
    renderer.getDrawingBufferSize(this.size);
    const width = Math.max(1, this.size.x),
      height = Math.max(1, this.size.y);
    for (const target of [this.base, this.layer, this.accumulation])
      target.setSize(width, height);
    const target = renderer.getRenderTarget(),
      autoClear = renderer.autoClear;
    const clearColour = renderer.getClearColor(new THREE.Color()),
      clearAlpha = renderer.getClearAlpha();
    const saved = objects.map((mesh) => ({
      mesh,
      visible: mesh.visible,
      material: mesh.material,
      materialVisible: (mesh.material as THREE.Material).visible,
      children: mesh.children.map((child) => ({
        child,
        visible: child.visible,
      })),
    }));
    try {
      renderer.autoClear = false;
      for (const entry of saved) {
        entry.children.forEach(({ child }) => {
          child.visible = false;
        });
        entry.mesh.visible =
          entry.visible && !(entry.material as THREE.Material).transparent;
      }
      renderer.setRenderTarget(this.base);
      renderer.clear();
      renderer.render(scene, camera);
      for (const entry of saved) entry.mesh.visible = false;
      renderer.setClearColor(0, 0);
      this.accumulation.scissorTest = false;
      renderer.setRenderTarget(this.accumulation);
      renderer.clear();
      for (const mesh of ghosts) {
        if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
        this.worldBounds
          .copy(mesh.geometry.boundingBox!)
          .applyMatrix4(mesh.matrixWorld);
        const scissor = ghostScissor(this.worldBounds, camera, width, height);
        if (!scissor) continue;
        const original = mesh.material as THREE.MeshStandardMaterial;
        this.layerMaterial.emissive.copy(original.emissive);
        // One nearest surface per Body per pixel. Internal Shape faces and the
        // rear wall must not multiply a single Body's selected ghost opacity.
        mesh.material = this.layerMaterial;
        mesh.visible = true;
        this.layer.scissor.copy(scissor);
        this.layer.scissorTest = true;
        renderer.setRenderTarget(this.layer);
        renderer.clear();
        renderer.render(scene, camera);
        mesh.visible = false;
        mesh.material = original;
        this.accumulate.uniforms.opacity.value = original.opacity;
        this.accumulation.scissor.copy(scissor);
        this.accumulation.scissorTest = true;
        renderer.setRenderTarget(this.accumulation);
        this.quad.material = this.accumulate;
        renderer.render(this.quadScene, this.quadCamera);
      }
      renderer.setRenderTarget(target);
      this.quad.material = this.composite;
      renderer.render(this.quadScene, this.quadCamera);
      // Highlights never write depth and never participate in ghost opacity.
      for (const entry of saved) {
        entry.mesh.visible = entry.visible;
        (entry.material as THREE.Material).visible = false;
        entry.children.forEach(({ child, visible }) => {
          child.visible = visible;
        });
      }
      renderer.render(scene, camera);
    } finally {
      for (const entry of saved) {
        entry.mesh.visible = entry.visible;
        entry.mesh.material = entry.material;
        (entry.material as THREE.Material).visible = entry.materialVisible;
        entry.children.forEach(({ child, visible }) => {
          child.visible = visible;
        });
      }
      renderer.autoClear = autoClear;
      renderer.setClearColor(clearColour, clearAlpha);
      renderer.setRenderTarget(target);
    }
  }

  dispose() {
    this.base.dispose();
    this.layer.dispose();
    this.accumulation.dispose();
    this.layerMaterial.dispose();
    this.accumulate.dispose();
    this.composite.dispose();
    this.quad.geometry.dispose();
  }
}
