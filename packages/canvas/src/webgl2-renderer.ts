import type { RgbaFloat } from '@kaiyangjs/scene';

export interface WebGL2Camera {
  tx: number;
  ty: number;
  zoom: number;
}

export interface WebGL2ShapeInstance {
  cx: number;
  cy: number;
  w: number;
  h: number;
  radius: number;
  strokeWidth: number;
  /** 0 = round-rect, 1 = circle */
  shapeKind: 0 | 1;
  /** 0 = solid stroke, 1 = dashed stroke */
  dashed?: 0 | 1;
  fill: RgbaFloat;
  stroke: RgbaFloat;
}

export interface WebGL2EdgeInstance {
  p0x: number;
  p0y: number;
  p1x: number;
  p1y: number;
  p2x: number;
  p2y: number;
  width: number;
  /** 0 = solid, >0 = dash period in world units */
  dashPeriod: number;
  color: RgbaFloat;
}

export interface WebGL2FramePayload {
  cssWidth: number;
  cssHeight: number;
  dpr: number;
  camera: WebGL2Camera;
  clearColor: RgbaFloat;
  /** 底层形状（分区框、分组框） */
  bgShapes: readonly WebGL2ShapeInstance[];
  /** 连线（二次贝塞尔曲线与折线段） */
  edges: readonly WebGL2EdgeInstance[];
  /** 前景形状（选中光晕、节点模板矩形/进度条/徽章/圆点） */
  fgShapes: readonly WebGL2ShapeInstance[];
}

export interface WebGL2RendererOptions {
  onContextLost?: () => void;
  onContextRestored?: () => void;
}

const EDGE_VS = `#version 300 es
precision highp float;

layout(location = 0) in vec2 aVert;   // (t in [0,1], side in {-1, 1})
layout(location = 1) in vec2 aP0;
layout(location = 2) in vec2 aP1;
layout(location = 3) in vec2 aP2;
layout(location = 4) in vec4 aColor;
layout(location = 5) in vec3 aStyle;  // width, dashPeriod, approxLen

uniform vec2 uResolution;
uniform vec3 uCamera;

out vec4 vColor;
out float vSide;
out float vAlong;
out float vDashPeriod;
out float vHalfPx;
out float vCoreHalfPx;
out float vCoverage;

void main() {
  vec2 minW = min(aP0, min(aP1, aP2));
  vec2 maxW = max(aP0, max(aP1, aP2));
  float edgePadPx = max(0.5, aStyle.x * uCamera.z * 0.5) + 2.0;
  vec2 minS = minW * uCamera.z + uCamera.xy - edgePadPx;
  vec2 maxS = maxW * uCamera.z + uCamera.xy + edgePadPx;
  if (maxS.x < 0.0 || minS.x > uResolution.x || maxS.y < 0.0 || minS.y > uResolution.y) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }

  float t = aVert.x;
  float side = aVert.y;

  float mt = 1.0 - t;
  vec2 pos = mt * mt * aP0 + 2.0 * mt * t * aP1 + t * t * aP2;
  vec2 deriv = 2.0 * mt * (aP1 - aP0) + 2.0 * t * (aP2 - aP1);
  float dLen = length(deriv);
  vec2 tangent = dLen > 1e-4 ? deriv / dLen : vec2(1.0, 0.0);
  vec2 normal = vec2(-tangent.y, tangent.x);

  float targetScreenW = max(0.35, aStyle.x * uCamera.z);
  float coverage = clamp(targetScreenW, 0.35, 1.0);
  float coreHalfPx = max(targetScreenW, 1.0) * 0.5;
  float drawnHalfPx = coreHalfPx + 0.5;
  float halfWWorld = drawnHalfPx / max(uCamera.z, 1e-4);
  vec2 worldPt = pos + normal * side * halfWWorld;

  vec2 screenPt = worldPt * uCamera.z + uCamera.xy;
  vec2 ndc = (screenPt / uResolution) * 2.0 - 1.0;
  gl_Position = vec4(ndc.x, -ndc.y, 0.0, 1.0);
  vColor = aColor;
  vSide = side;
  vAlong = t * aStyle.z;
  vDashPeriod = aStyle.y;
  vHalfPx = drawnHalfPx;
  vCoreHalfPx = coreHalfPx;
  vCoverage = coverage;
}
`;

const EDGE_FS = `#version 300 es
precision mediump float;

in vec4 vColor;
in float vSide;
in float vAlong;
in float vDashPeriod;
in float vHalfPx;
in float vCoreHalfPx;
in float vCoverage;

out vec4 fragColor;

void main() {
  if (vDashPeriod > 0.5) {
    float phase = mod(vAlong, vDashPeriod);
    if (phase > vDashPeriod * 0.56) discard;
  }
  float distPx = abs(vSide) * vHalfPx;
  float aa = 1.0 - smoothstep(vCoreHalfPx - 0.5, vCoreHalfPx + 0.5, distPx);
  float a = vColor.a * vCoverage * aa;
  if (a < 0.01) discard;
  fragColor = vec4(vColor.rgb, a);
}
`;

const SHAPE_VS = `#version 300 es
precision highp float;

layout(location = 0) in vec2 aQuad;   // [-0.5, 0.5]^2
layout(location = 1) in vec4 aBox;    // cx, cy, w, h
layout(location = 2) in vec4 aParams; // radius, strokeW, shapeKind, dashed
layout(location = 3) in vec4 aFill;
layout(location = 4) in vec4 aStroke;

uniform vec2 uResolution;
uniform vec3 uCamera;

out vec2 vLocal;
out vec2 vHalfSize;
out float vRadius;
out float vStrokeW;
out float vShapeKind;
out float vDashed;
out vec4 vFill;
out vec4 vStroke;

void main() {
  vec2 centerScreen = aBox.xy * uCamera.z + uCamera.xy;
  float shapePadPx = aParams.y * uCamera.z + 2.0;
  vec2 halfScreen = aBox.zw * 0.5 * uCamera.z + shapePadPx;
  if (
    centerScreen.x + halfScreen.x < 0.0 ||
    centerScreen.x - halfScreen.x > uResolution.x ||
    centerScreen.y + halfScreen.y < 0.0 ||
    centerScreen.y - halfScreen.y > uResolution.y
  ) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }

  vec2 halfSize = aBox.zw * 0.5;
  float pad = max(aParams.y, 1.5 / max(uCamera.z, 1e-4));
  vec2 local = aQuad * (aBox.zw + pad * 2.0);
  vec2 worldPt = aBox.xy + local;
  vec2 screenPt = worldPt * uCamera.z + uCamera.xy;
  vec2 ndc = (screenPt / uResolution) * 2.0 - 1.0;

  gl_Position = vec4(ndc.x, -ndc.y, 0.0, 1.0);
  vLocal = local;
  vHalfSize = halfSize;
  vRadius = min(aParams.x, min(halfSize.x, halfSize.y));
  vStrokeW = aParams.y;
  vShapeKind = aParams.z;
  vDashed = aParams.w;
  vFill = aFill;
  vStroke = aStroke;
}
`;

const SHAPE_FS = `#version 300 es
precision mediump float;

in vec2 vLocal;
in vec2 vHalfSize;
in float vRadius;
in float vStrokeW;
in float vShapeKind;
in float vDashed;
in vec4 vFill;
in vec4 vStroke;

uniform float uZoom;

out vec4 fragColor;

void main() {
  float dist;
  if (vShapeKind > 0.5) {
    dist = length(vLocal) - min(vHalfSize.x, vHalfSize.y);
  } else {
    vec2 q = abs(vLocal) - (vHalfSize - vec2(vRadius));
    dist = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - vRadius;
  }

  float aa = max(0.75 / max(uZoom, 1e-4), 0.25);
  float outerAlpha = 1.0 - smoothstep(-aa, aa, dist);
  if (outerAlpha < 0.01) discard;

  float strokeMask = vStrokeW > 0.01 ? smoothstep(-vStrokeW - aa, -vStrokeW + aa, dist) : 0.0;
  if (vDashed > 0.5 && strokeMask > 0.01) {
    float perim = abs(vLocal.x) + abs(vLocal.y);
    float dashPhase = mod(perim, 10.0);
    if (dashPhase > 6.0) {
      strokeMask = 0.0;
    }
  }

  vec4 col = mix(vFill, vStroke, strokeMask);
  float finalAlpha = col.a * outerAlpha;
  if (finalAlpha < 0.01) discard;
  fragColor = vec4(col.rgb, finalAlpha);
}
`;

function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const s = gl.createShader(type);
  if (!s) throw new Error('E_WEBGL2_SHADER: Failed to allocate shader');
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(s) ?? 'unknown error';
    gl.deleteShader(s);
    throw new Error(`E_WEBGL2_SHADER: ${info}`);
  }
  return s;
}

function linkProgram(gl: WebGL2RenderingContext, vsSrc: string, fsSrc: string): WebGLProgram {
  const prog = gl.createProgram();
  if (!prog) throw new Error('E_WEBGL2_PROGRAM: Failed to allocate program');
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const info = gl.getProgramInfoLog(prog) ?? 'unknown error';
    gl.deleteProgram(prog);
    throw new Error(`E_WEBGL2_PROGRAM: ${info}`);
  }
  return prog;
}

const SHAPE_FLOATS = 16; // box(4) + params(4) + fill(4) + stroke(4)
const EDGE_FLOATS = 13; // p0(2) + p1(2) + p2(2) + color(4) + style(3)

function packShapes(
  shapes: readonly WebGL2ShapeInstance[],
  scratch: Float32Array<ArrayBuffer>
): Float32Array<ArrayBuffer> {
  const needed = shapes.length * SHAPE_FLOATS;
  const buf = scratch.length >= needed ? scratch : new Float32Array(Math.max(needed, 256 * SHAPE_FLOATS));
  let ptr = 0;
  for (let i = 0; i < shapes.length; i++) {
    const s = shapes[i]!;
    buf[ptr++] = s.cx;
    buf[ptr++] = s.cy;
    buf[ptr++] = s.w;
    buf[ptr++] = s.h;
    buf[ptr++] = s.radius;
    buf[ptr++] = s.strokeWidth;
    buf[ptr++] = s.shapeKind;
    buf[ptr++] = s.dashed ?? 0;
    buf[ptr++] = s.fill[0];
    buf[ptr++] = s.fill[1];
    buf[ptr++] = s.fill[2];
    buf[ptr++] = s.fill[3];
    buf[ptr++] = s.stroke[0];
    buf[ptr++] = s.stroke[1];
    buf[ptr++] = s.stroke[2];
    buf[ptr++] = s.stroke[3];
  }
  return buf;
}

function packEdges(
  edges: readonly WebGL2EdgeInstance[],
  scratch: Float32Array<ArrayBuffer>
): Float32Array<ArrayBuffer> {
  const needed = edges.length * EDGE_FLOATS;
  const buf = scratch.length >= needed ? scratch : new Float32Array(Math.max(needed, 256 * EDGE_FLOATS));
  let ptr = 0;
  for (let i = 0; i < edges.length; i++) {
    const e = edges[i]!;
    let approxLen = 1;
    if (e.dashPeriod > 0.5) {
      const len01 = Math.hypot(e.p1x - e.p0x, e.p1y - e.p0y);
      const len12 = Math.hypot(e.p2x - e.p1x, e.p2y - e.p1y);
      approxLen = Math.max(1, len01 + len12);
    }
    buf[ptr++] = e.p0x;
    buf[ptr++] = e.p0y;
    buf[ptr++] = e.p1x;
    buf[ptr++] = e.p1y;
    buf[ptr++] = e.p2x;
    buf[ptr++] = e.p2y;
    buf[ptr++] = e.color[0];
    buf[ptr++] = e.color[1];
    buf[ptr++] = e.color[2];
    buf[ptr++] = e.color[3];
    buf[ptr++] = e.width;
    buf[ptr++] = e.dashPeriod;
    buf[ptr++] = approxLen;
  }
  return buf;
}

/**
 * 生产级 WebGL2 实例化渲染后端（接入 <TopoView>）：
 * - 3 次实例化 DrawCall（底层分区/分组 SDF 形状 -> 二次贝塞尔/折线边 -> 前景模板图元 SDF 形状）
 * - 支持 webglcontextlost 优雅降级与 webglcontextrestored 自动重建
 * - dispose() 完整释放全部 VAO/VBO/Program，零显存泄漏
 */
export class TopoWebGL2Renderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly opts: WebGL2RendererOptions;
  private gl: WebGL2RenderingContext | null = null;
  private edgeProg: WebGLProgram | null = null;
  private shapeProg: WebGLProgram | null = null;
  private shapeLocRes: WebGLUniformLocation | null = null;
  private shapeLocCam: WebGLUniformLocation | null = null;
  private shapeLocZoom: WebGLUniformLocation | null = null;
  private edgeLocRes: WebGLUniformLocation | null = null;
  private edgeLocCam: WebGLUniformLocation | null = null;
  private edgeVao: WebGLVertexArrayObject | null = null;
  private edgeLowVao: WebGLVertexArrayObject | null = null;
  private shapeVao: WebGLVertexArrayObject | null = null;
  private stripBuf: WebGLBuffer | null = null;
  private stripLowBuf: WebGLBuffer | null = null;
  private quadBuf: WebGLBuffer | null = null;
  private edgeInstBuf: WebGLBuffer | null = null;
  private shapeInstBuf: WebGLBuffer | null = null;
  private edgeVertCount = 0;
  private edgeLowVertCount = 0;
  private contextLost = false;
  private disposed = false;

  private shapeScratch = new Float32Array(256 * SHAPE_FLOATS);
  private edgeScratch = new Float32Array(256 * EDGE_FLOATS);
  private shapeBufCap = 0;
  private edgeBufCap = 0;

  private readonly handleContextLost = (e: Event) => {
    e.preventDefault();
    this.contextLost = true;
    this.opts.onContextLost?.();
  };

  private readonly handleContextRestored = () => {
    this.contextLost = false;
    this.shapeBufCap = 0;
    this.edgeBufCap = 0;
    if (this.disposed) return;
    try {
      this.initResources();
      this.opts.onContextRestored?.();
    } catch {
      this.contextLost = true;
    }
  };

  constructor(canvas: HTMLCanvasElement, opts: WebGL2RendererOptions = {}) {
    this.canvas = canvas;
    this.opts = opts;
    const gl = canvas.getContext('webgl2', {
      antialias: false,
      alpha: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
      powerPreference: 'high-performance',
    });
    if (!gl) {
      throw new Error('E_BACKEND_UNAVAILABLE: WebGL2 context is unavailable');
    }
    this.gl = gl;
    this.initResources();
    canvas.addEventListener('webglcontextlost', this.handleContextLost, false);
    canvas.addEventListener('webglcontextrestored', this.handleContextRestored, false);
  }

  private initResources(): void {
    const gl = this.gl;
    if (!gl) return;

    this.edgeProg = linkProgram(gl, EDGE_VS, EDGE_FS);
    this.shapeProg = linkProgram(gl, SHAPE_VS, SHAPE_FS);
    this.shapeLocRes = gl.getUniformLocation(this.shapeProg, 'uResolution');
    this.shapeLocCam = gl.getUniformLocation(this.shapeProg, 'uCamera');
    this.shapeLocZoom = gl.getUniformLocation(this.shapeProg, 'uZoom');
    this.edgeLocRes = gl.getUniformLocation(this.edgeProg, 'uResolution');
    this.edgeLocCam = gl.getUniformLocation(this.edgeProg, 'uCamera');

    const SEGMENTS = 24;
    const stripVerts = new Float32Array((SEGMENTS + 1) * 4);
    let ptr = 0;
    for (let i = 0; i <= SEGMENTS; i++) {
      const t = i / SEGMENTS;
      stripVerts[ptr++] = t;
      stripVerts[ptr++] = -1;
      stripVerts[ptr++] = t;
      stripVerts[ptr++] = 1;
    }
    this.edgeVertCount = (SEGMENTS + 1) * 2;

    const LOW_SEGMENTS = 12;
    const stripLowVerts = new Float32Array((LOW_SEGMENTS + 1) * 4);
    let lptr = 0;
    for (let i = 0; i <= LOW_SEGMENTS; i++) {
      const t = i / LOW_SEGMENTS;
      stripLowVerts[lptr++] = t;
      stripLowVerts[lptr++] = -1;
      stripLowVerts[lptr++] = t;
      stripLowVerts[lptr++] = 1;
    }
    this.edgeLowVertCount = (LOW_SEGMENTS + 1) * 2;

    this.edgeInstBuf = gl.createBuffer();
    const edgeStride = EDGE_FLOATS * 4;
    const bindEdgeInstanceAttribs = () => {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.edgeInstBuf);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 2, gl.FLOAT, false, edgeStride, 0);
      gl.vertexAttribDivisor(1, 1);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 2, gl.FLOAT, false, edgeStride, 8);
      gl.vertexAttribDivisor(2, 1);
      gl.enableVertexAttribArray(3);
      gl.vertexAttribPointer(3, 2, gl.FLOAT, false, edgeStride, 16);
      gl.vertexAttribDivisor(3, 1);
      gl.enableVertexAttribArray(4);
      gl.vertexAttribPointer(4, 4, gl.FLOAT, false, edgeStride, 24);
      gl.vertexAttribDivisor(4, 1);
      gl.enableVertexAttribArray(5);
      gl.vertexAttribPointer(5, 3, gl.FLOAT, false, edgeStride, 40);
      gl.vertexAttribDivisor(5, 1);
    };

    this.edgeVao = gl.createVertexArray();
    gl.bindVertexArray(this.edgeVao);
    this.stripBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.stripBuf);
    gl.bufferData(gl.ARRAY_BUFFER, stripVerts, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 8, 0);
    bindEdgeInstanceAttribs();

    this.edgeLowVao = gl.createVertexArray();
    gl.bindVertexArray(this.edgeLowVao);
    this.stripLowBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.stripLowBuf);
    gl.bufferData(gl.ARRAY_BUFFER, stripLowVerts, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 8, 0);
    bindEdgeInstanceAttribs();

    const quad = new Float32Array([-0.5, -0.5, 0.5, -0.5, -0.5, 0.5, 0.5, 0.5]);
    this.quadBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
    gl.bufferData(gl.ARRAY_BUFFER, quad, gl.STATIC_DRAW);

    this.shapeVao = gl.createVertexArray();
    gl.bindVertexArray(this.shapeVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 8, 0);

    this.shapeInstBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.shapeInstBuf);
    const shapeStride = SHAPE_FLOATS * 4;
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, shapeStride, 0);
    gl.vertexAttribDivisor(1, 1);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, shapeStride, 16);
    gl.vertexAttribDivisor(2, 1);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 4, gl.FLOAT, false, shapeStride, 32);
    gl.vertexAttribDivisor(3, 1);
    gl.enableVertexAttribArray(4);
    gl.vertexAttribPointer(4, 4, gl.FLOAT, false, shapeStride, 48);
    gl.vertexAttribDivisor(4, 1);

    gl.bindVertexArray(null);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  }

  isLost(): boolean {
    return this.contextLost || !this.gl || this.gl.isContextLost();
  }

  private drawShapes(shapes: readonly WebGL2ShapeInstance[], cssW: number, cssH: number, cam: WebGL2Camera): void {
    const gl = this.gl;
    if (!gl || !this.shapeProg || !this.shapeVao || !this.shapeInstBuf || shapes.length === 0) return;

    this.shapeScratch = packShapes(shapes, this.shapeScratch);
    const neededFloats = shapes.length * SHAPE_FLOATS;
    gl.useProgram(this.shapeProg);
    gl.uniform2f(this.shapeLocRes, cssW, cssH);
    gl.uniform3f(this.shapeLocCam, cam.tx, cam.ty, cam.zoom);
    gl.uniform1f(this.shapeLocZoom, cam.zoom);
    gl.bindVertexArray(this.shapeVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.shapeInstBuf);
    if (neededFloats > this.shapeBufCap) {
      this.shapeBufCap = Math.max(neededFloats, this.shapeScratch.length);
      gl.bufferData(gl.ARRAY_BUFFER, this.shapeBufCap * 4, gl.DYNAMIC_DRAW);
    }
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.shapeScratch.subarray(0, neededFloats));
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, shapes.length);
  }

  private drawEdges(edges: readonly WebGL2EdgeInstance[], cssW: number, cssH: number, cam: WebGL2Camera): void {
    const gl = this.gl;
    if (!gl || !this.edgeProg || !this.edgeVao || !this.edgeInstBuf || edges.length === 0) return;

    this.edgeScratch = packEdges(edges, this.edgeScratch);
    const neededFloats = edges.length * EDGE_FLOATS;
    gl.useProgram(this.edgeProg);
    gl.uniform2f(this.edgeLocRes, cssW, cssH);
    gl.uniform3f(this.edgeLocCam, cam.tx, cam.ty, cam.zoom);
    const useLowLod = cam.zoom < 0.45 && edges.length > 2000 && this.edgeLowVao !== null;
    gl.bindVertexArray(useLowLod ? this.edgeLowVao : this.edgeVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.edgeInstBuf);
    if (neededFloats > this.edgeBufCap) {
      this.edgeBufCap = Math.max(neededFloats, this.edgeScratch.length);
      gl.bufferData(gl.ARRAY_BUFFER, this.edgeBufCap * 4, gl.DYNAMIC_DRAW);
    }
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.edgeScratch.subarray(0, neededFloats));
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, useLowLod ? this.edgeLowVertCount : this.edgeVertCount, edges.length);
  }

  render(frame: WebGL2FramePayload): boolean {
    if (this.disposed || this.isLost()) return false;
    const gl = this.gl!;
    const pw = Math.max(1, Math.floor(frame.cssWidth * frame.dpr));
    const ph = Math.max(1, Math.floor(frame.cssHeight * frame.dpr));
    if (this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw;
      this.canvas.height = ph;
    }

    const effectiveCssW = pw / frame.dpr;
    const effectiveCssH = ph / frame.dpr;
    gl.viewport(0, 0, pw, ph);
    gl.clearColor(frame.clearColor[0], frame.clearColor[1], frame.clearColor[2], frame.clearColor[3]);
    gl.clear(gl.COLOR_BUFFER_BIT);

    this.drawShapes(frame.bgShapes, effectiveCssW, effectiveCssH, frame.camera);
    this.drawEdges(frame.edges, effectiveCssW, effectiveCssH, frame.camera);
    this.drawShapes(frame.fgShapes, effectiveCssW, effectiveCssH, frame.camera);

    gl.bindVertexArray(null);
    return true;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.canvas.removeEventListener('webglcontextlost', this.handleContextLost);
    this.canvas.removeEventListener('webglcontextrestored', this.handleContextRestored);

    const gl = this.gl;
    if (gl && !gl.isContextLost()) {
      if (this.edgeVao) gl.deleteVertexArray(this.edgeVao);
      if (this.edgeLowVao) gl.deleteVertexArray(this.edgeLowVao);
      if (this.shapeVao) gl.deleteVertexArray(this.shapeVao);
      if (this.stripBuf) gl.deleteBuffer(this.stripBuf);
      if (this.stripLowBuf) gl.deleteBuffer(this.stripLowBuf);
      if (this.quadBuf) gl.deleteBuffer(this.quadBuf);
      if (this.edgeInstBuf) gl.deleteBuffer(this.edgeInstBuf);
      if (this.shapeInstBuf) gl.deleteBuffer(this.shapeInstBuf);
      if (this.edgeProg) gl.deleteProgram(this.edgeProg);
      if (this.shapeProg) gl.deleteProgram(this.shapeProg);
    }
    this.shapeLocRes = null;
    this.shapeLocCam = null;
    this.shapeLocZoom = null;
    this.edgeLocRes = null;
    this.edgeLocCam = null;
    this.gl = null;
  }
}
