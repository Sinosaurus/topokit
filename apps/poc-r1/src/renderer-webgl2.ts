import type { BenchDataset } from './dataset';
import { buildPaletteRgba, getCanvasBg, PALETTE_SIZE, PaletteSlot, type ThemeName } from './themes';

export interface CameraState {
  /** 世界坐标原点在屏幕上的偏移 (CSS px) */
  tx: number;
  ty: number;
  zoom: number;
}

const EDGE_VS = `#version 300 es
precision highp float;

layout(location = 0) in vec2 aVert;
layout(location = 1) in vec2 aP0;
layout(location = 2) in vec2 aP1;
layout(location = 3) in vec2 aP2;
layout(location = 4) in vec3 aStyle; // width, colorSlot, isParallel

uniform vec2 uResolution;
uniform vec3 uCamera;
uniform float uLodLevel;
uniform sampler2D uPalette;

out vec4 vColor;
out float vSide;

vec4 sampleSlot(float slot) {
  return texelFetch(uPalette, ivec2(int(slot + 0.5), 0), 0);
}

void main() {
  float t = aVert.x;
  float side = aVert.y;

  vec2 p1 = uLodLevel < 0.5 ? mix(aP0, aP2, 0.5) : aP1;
  float mt = 1.0 - t;
  vec2 pos = mt * mt * aP0 + 2.0 * mt * t * p1 + t * t * aP2;
  vec2 deriv = 2.0 * mt * (p1 - aP0) + 2.0 * t * (aP2 - p1);
  float dLen = length(deriv);
  vec2 tangent = dLen > 1e-4 ? deriv / dLen : vec2(1.0, 0.0);
  vec2 normal = vec2(-tangent.y, tangent.x);

  float screenW = max(1.0, aStyle.x * uCamera.z);
  float halfWWorld = (screenW * 0.5 + 0.75) / max(uCamera.z, 1e-4);
  vec2 worldPt = pos + normal * side * halfWWorld;

  vec2 screenPt = worldPt * uCamera.z + uCamera.xy;
  vec2 ndc = (screenPt / uResolution) * 2.0 - 1.0;
  gl_Position = vec4(ndc.x, -ndc.y, 0.0, 1.0);
  vColor = sampleSlot(aStyle.y);
  vSide = side;
}
`;

const EDGE_FS = `#version 300 es
precision mediump float;
in vec4 vColor;
in float vSide;
out vec4 fragColor;

void main() {
  float aa = 1.0 - smoothstep(0.65, 1.0, abs(vSide));
  fragColor = vec4(vColor.rgb, vColor.a * aa);
}
`;

const SHAPE_VS = `#version 300 es
precision highp float;

layout(location = 0) in vec2 aQuad;
layout(location = 1) in vec4 aBox;      // cx, cy, w, h
layout(location = 2) in vec4 aParams;   // radius, strokeW, fillSlot, strokeSlot
layout(location = 3) in vec2 aMeta;     // shapeKind, lodTier

uniform vec2 uResolution;
uniform vec3 uCamera;
uniform float uLodLevel;
uniform sampler2D uPalette;

out vec2 vLocal;
out vec2 vHalfSize;
out float vRadius;
out float vStrokeW;
out float vShapeKind;
out vec4 vFill;
out vec4 vStroke;

vec4 sampleSlot(float slot) {
  return texelFetch(uPalette, ivec2(int(slot + 0.5), 0), 0);
}

void main() {
  if (aMeta.y > uLodLevel) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }

  vec2 centerScreen = aBox.xy * uCamera.z + uCamera.xy;
  vec2 halfScreen = aBox.zw * 0.5 * uCamera.z + 4.0;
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
  float pad = 1.5 / max(uCamera.z, 1e-4);
  vec2 local = aQuad * (aBox.zw + pad * 2.0);
  vec2 worldPt = aBox.xy + local;
  vec2 screenPt = worldPt * uCamera.z + uCamera.xy;
  vec2 ndc = (screenPt / uResolution) * 2.0 - 1.0;

  gl_Position = vec4(ndc.x, -ndc.y, 0.0, 1.0);
  vLocal = local;
  vHalfSize = halfSize;
  vRadius = min(aParams.x, min(halfSize.x, halfSize.y));
  vStrokeW = aParams.y;
  vShapeKind = aMeta.x;
  vFill = sampleSlot(aParams.z);
  vStroke = sampleSlot(aParams.w);
}
`;

const SHAPE_FS = `#version 300 es
precision mediump float;

in vec2 vLocal;
in vec2 vHalfSize;
in float vRadius;
in float vStrokeW;
in float vShapeKind;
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
  float alpha = 1.0 - smoothstep(-aa, aa, dist);
  if (alpha < 0.01) discard;

  float strokeMask = vStrokeW > 0.01 ? smoothstep(-vStrokeW - aa, -vStrokeW + aa, dist) : 0.0;
  vec4 col = mix(vFill, vStroke, strokeMask);
  fragColor = vec4(col.rgb, col.a * alpha);
}
`;

// DrawCall #3: 单通道 R8 SDF 字形流（采样调色板颜色 + Halo 描边，换肤零重绘）
const GLYPH_VS = `#version 300 es
precision highp float;

layout(location = 0) in vec2 aQuad;     // [-0.5, 0.5]^2
layout(location = 1) in vec4 aBox;      // cx, cy, w, h
layout(location = 2) in vec4 aUv;       // u0, v0, u1, v1
layout(location = 3) in vec2 aMeta;     // colorSlot, lodTier

uniform vec2 uResolution;
uniform vec3 uCamera;
uniform float uLodLevel;
uniform float uHaloSlot;
uniform sampler2D uPalette;

out vec2 vUv;
out vec4 vColor;
out vec4 vHalo;

vec4 sampleSlot(float slot) {
  return texelFetch(uPalette, ivec2(int(slot + 0.5), 0), 0);
}

void main() {
  if (aMeta.y > uLodLevel) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }

  vec2 centerScreen = aBox.xy * uCamera.z + uCamera.xy;
  vec2 halfScreen = aBox.zw * 0.5 * uCamera.z + 2.0;
  if (
    centerScreen.x + halfScreen.x < 0.0 ||
    centerScreen.x - halfScreen.x > uResolution.x ||
    centerScreen.y + halfScreen.y < 0.0 ||
    centerScreen.y - halfScreen.y > uResolution.y
  ) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }

  vec2 worldPt = aBox.xy + aQuad * aBox.zw;
  vec2 screenPt = worldPt * uCamera.z + uCamera.xy;
  vec2 ndc = (screenPt / uResolution) * 2.0 - 1.0;

  gl_Position = vec4(ndc.x, -ndc.y, 0.0, 1.0);
  vec2 uv01 = aQuad + 0.5;
  vUv = mix(aUv.xy, aUv.zw, uv01);
  vColor = sampleSlot(aMeta.x);
  vHalo = sampleSlot(uHaloSlot);
}
`;

const GLYPH_FS = `#version 300 es
precision mediump float;

in vec2 vUv;
in vec4 vColor;
in vec4 vHalo;

uniform sampler2D uGlyphAtlas;
uniform float uZoom;
out vec4 fragColor;

void main() {
  float dist = texture(uGlyphAtlas, vUv).r;
  // cutoff = 0.75 (对应 buildSdfGlyphAtlas 中的 1 - 0.25)
  float edgeWidth = clamp(0.08 / sqrt(max(uZoom, 0.25)), 0.03, 0.16);
  float fillAlpha = smoothstep(0.75 - edgeWidth, 0.75 + edgeWidth, dist);
  float haloAlpha = smoothstep(0.54 - edgeWidth, 0.72, dist);
  if (haloAlpha < 0.02) discard;

  vec4 col = mix(vec4(vHalo.rgb, vHalo.a * haloAlpha), vColor, fillAlpha);
  fragColor = vec4(col.rgb, max(vHalo.a * haloAlpha * 0.65, vColor.a * fillAlpha));
}
`;

function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const s = gl.createShader(type)!;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    throw new Error(`Shader compile error: ${gl.getShaderInfoLog(s)}`);
  }
  return s;
}

function linkProgram(gl: WebGL2RenderingContext, vsSrc: string, fsSrc: string): WebGLProgram {
  const prog = gl.createProgram()!;
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    throw new Error(`Program link error: ${gl.getProgramInfoLog(prog)}`);
  }
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  return prog;
}

export class WebGL2InstancedRenderer {
  private gl: WebGL2RenderingContext;
  private edgeProg: WebGLProgram;
  private shapeProg: WebGLProgram;
  private glyphProg: WebGLProgram;

  private edgeVao: WebGLVertexArrayObject;
  private shapeVao: WebGLVertexArrayObject;
  private glyphVao: WebGLVertexArrayObject;

  private stripBuf: WebGLBuffer;
  private quadBuf: WebGLBuffer;
  private edgeInstBuf: WebGLBuffer;
  private shapeInstBuf: WebGLBuffer;
  private glyphInstBuf: WebGLBuffer;

  private paletteTex: WebGLTexture;
  private glyphAtlasTex: WebGLTexture;

  private edgeVertCount = 0;
  private edgeCount = 0;
  private shapeCount = 0;
  private glyphCount = 0;
  private bg: [number, number, number, number] = [0.04, 0.06, 0.1, 1];
  private disposed = false;

  constructor(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('WebGL2 context unavailable');
    this.gl = gl;

    this.edgeProg = linkProgram(gl, EDGE_VS, EDGE_FS);
    this.shapeProg = linkProgram(gl, SHAPE_VS, SHAPE_FS);
    this.glyphProg = linkProgram(gl, GLYPH_VS, GLYPH_FS);

    // 1. 256×1 RGBA8 调色板纹理
    this.paletteTex = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.paletteTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, PALETTE_SIZE, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(PALETTE_SIZE * 4));

    // 2. 2048×2048 单通道 R8 SDF 字形图集纹理
    this.glyphAtlasTex = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.glyphAtlasTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    // 3. 16 段参数化贝塞尔条带网格
    const SEGMENTS = 16;
    const stripVerts = new Float32Array((SEGMENTS + 1) * 2 * 2);
    let ptr = 0;
    for (let i = 0; i <= SEGMENTS; i++) {
      const t = i / SEGMENTS;
      stripVerts[ptr++] = t; stripVerts[ptr++] = -1;
      stripVerts[ptr++] = t; stripVerts[ptr++] = 1;
    }
    this.edgeVertCount = (SEGMENTS + 1) * 2;

    this.edgeVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.edgeVao);
    this.stripBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.stripBuf);
    gl.bufferData(gl.ARRAY_BUFFER, stripVerts, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 8, 0);

    this.edgeInstBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.edgeInstBuf);
    const edgeStride = 9 * 4;
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, edgeStride, 0); gl.vertexAttribDivisor(1, 1);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, edgeStride, 8); gl.vertexAttribDivisor(2, 1);
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 2, gl.FLOAT, false, edgeStride, 16); gl.vertexAttribDivisor(3, 1);
    gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 3, gl.FLOAT, false, edgeStride, 24); gl.vertexAttribDivisor(4, 1);

    // 4. 共享单位四边形网格（SDF 形状流 & SDF 字形流共用）
    const quad = new Float32Array([-0.5, -0.5, 0.5, -0.5, -0.5, 0.5, 0.5, 0.5]);
    this.quadBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
    gl.bufferData(gl.ARRAY_BUFFER, quad, gl.STATIC_DRAW);

    this.shapeVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.shapeVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 8, 0);

    this.shapeInstBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.shapeInstBuf);
    const shapeStride = 10 * 4;
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, shapeStride, 0); gl.vertexAttribDivisor(1, 1);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, shapeStride, 16); gl.vertexAttribDivisor(2, 1);
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 2, gl.FLOAT, false, shapeStride, 32); gl.vertexAttribDivisor(3, 1);

    // 5. SDF 字形 VAO
    this.glyphVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.glyphVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 8, 0);

    this.glyphInstBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.glyphInstBuf);
    const glyphStride = 10 * 4;
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, glyphStride, 0); gl.vertexAttribDivisor(1, 1);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, glyphStride, 16); gl.vertexAttribDivisor(2, 1);
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 2, gl.FLOAT, false, glyphStride, 32); gl.vertexAttribDivisor(3, 1);

    gl.bindVertexArray(null);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  }

  uploadDataset(ds: BenchDataset): void {
    const gl = this.gl;
    this.edgeCount = ds.edgeCount;
    this.shapeCount = ds.shapeCount;
    this.glyphCount = ds.glyphCount;

    gl.bindBuffer(gl.ARRAY_BUFFER, this.edgeInstBuf);
    gl.bufferData(gl.ARRAY_BUFFER, ds.edgeInstances, gl.STATIC_DRAW);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.shapeInstBuf);
    gl.bufferData(gl.ARRAY_BUFFER, ds.shapeInstances, gl.STATIC_DRAW);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.glyphInstBuf);
    gl.bufferData(gl.ARRAY_BUFFER, ds.glyphInstances, gl.STATIC_DRAW);

    // 上传单通道 R8 SDF 字形图集（无颜色，换肤零重绘）
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.glyphAtlasTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.R8,
      ds.glyphAtlas.width,
      ds.glyphAtlas.height,
      0,
      gl.RED,
      gl.UNSIGNED_BYTE,
      ds.glyphAtlas.data
    );
  }

  /** POC-R5 核心：仅上传 1KB 调色板纹理，形状、曲线边与 20 万+ 汉字实例均零重建 */
  applyTheme(theme: ThemeName): void {
    const gl = this.gl;
    const rgba = buildPaletteRgba(theme);
    this.bg = getCanvasBg(theme);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.paletteTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, PALETTE_SIZE, 1, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
  }

  notifyInteraction(): void {
    // WebGL2 路径每帧直接实时渲染全量实例，无需位图降级过渡
  }

  render(cssW: number, cssH: number, dpr: number, cam: CameraState, lodLevel: number): void {
    if (this.disposed) return;
    const gl = this.gl;
    const pw = Math.floor(cssW * dpr);
    const ph = Math.floor(cssH * dpr);
    if (gl.canvas.width !== pw || gl.canvas.height !== ph) {
      gl.canvas.width = pw;
      gl.canvas.height = ph;
    }
    gl.viewport(0, 0, pw, ph);
    gl.clearColor(this.bg[0], this.bg[1], this.bg[2], this.bg[3]);
    gl.clear(gl.COLOR_BUFFER_BIT);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.paletteTex);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.glyphAtlasTex);

    // DrawCall #1: 参数化二次贝塞尔曲线边实例流
    gl.useProgram(this.edgeProg);
    gl.uniform2f(gl.getUniformLocation(this.edgeProg, 'uResolution'), cssW, cssH);
    gl.uniform3f(gl.getUniformLocation(this.edgeProg, 'uCamera'), cam.tx, cam.ty, cam.zoom);
    gl.uniform1f(gl.getUniformLocation(this.edgeProg, 'uLodLevel'), lodLevel);
    gl.uniform1i(gl.getUniformLocation(this.edgeProg, 'uPalette'), 0);
    gl.bindVertexArray(this.edgeVao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, this.edgeVertCount, this.edgeCount);

    // DrawCall #2: 解析 SDF 节点与分区形状实例流
    gl.useProgram(this.shapeProg);
    gl.uniform2f(gl.getUniformLocation(this.shapeProg, 'uResolution'), cssW, cssH);
    gl.uniform3f(gl.getUniformLocation(this.shapeProg, 'uCamera'), cam.tx, cam.ty, cam.zoom);
    gl.uniform1f(gl.getUniformLocation(this.shapeProg, 'uLodLevel'), lodLevel);
    gl.uniform1f(gl.getUniformLocation(this.shapeProg, 'uZoom'), cam.zoom);
    gl.uniform1i(gl.getUniformLocation(this.shapeProg, 'uPalette'), 0);
    gl.bindVertexArray(this.shapeVao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.shapeCount);

    // DrawCall #3: 单通道 R8 SDF 汉字与 IP 文本图集流（L1+ 分区标题，L2+ 节点标题，L3 节点 IP）
    if (lodLevel >= 1 && this.glyphCount > 0) {
      gl.useProgram(this.glyphProg);
      gl.uniform2f(gl.getUniformLocation(this.glyphProg, 'uResolution'), cssW, cssH);
      gl.uniform3f(gl.getUniformLocation(this.glyphProg, 'uCamera'), cam.tx, cam.ty, cam.zoom);
      gl.uniform1f(gl.getUniformLocation(this.glyphProg, 'uLodLevel'), lodLevel);
      gl.uniform1f(gl.getUniformLocation(this.glyphProg, 'uZoom'), cam.zoom);
      gl.uniform1f(gl.getUniformLocation(this.glyphProg, 'uHaloSlot'), PaletteSlot.TextHalo);
      gl.uniform1i(gl.getUniformLocation(this.glyphProg, 'uPalette'), 0);
      gl.uniform1i(gl.getUniformLocation(this.glyphProg, 'uGlyphAtlas'), 1);
      gl.bindVertexArray(this.glyphVao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.glyphCount);
    }

    gl.bindVertexArray(null);
  }

  /** P2-2: 完整释放全部 VAO / VBO / Texture / Program，切换规模零显存泄漏 */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const gl = this.gl;
    gl.deleteVertexArray(this.edgeVao);
    gl.deleteVertexArray(this.shapeVao);
    gl.deleteVertexArray(this.glyphVao);
    gl.deleteBuffer(this.stripBuf);
    gl.deleteBuffer(this.quadBuf);
    gl.deleteBuffer(this.edgeInstBuf);
    gl.deleteBuffer(this.shapeInstBuf);
    gl.deleteBuffer(this.glyphInstBuf);
    gl.deleteTexture(this.paletteTex);
    gl.deleteTexture(this.glyphAtlasTex);
    gl.deleteProgram(this.edgeProg);
    gl.deleteProgram(this.shapeProg);
    gl.deleteProgram(this.glyphProg);
  }
}
