// 1.2.3 (PIX-9): Clear view. Low-quality videos (360p and below) look soft when stretched to a big window; this draws
// the playing video through a small GPU filter that sharpens edges where the picture is soft and leaves already
// sharp edges alone (contrast-adaptive sharpening), with a touch more contrast. Only what is shown changes, never the
// file. The canvas lies exactly over the <video>, which keeps playing underneath (sound, Picture in Picture, and the
// picture itself if WebGL is not available).
import { useEffect, useRef, type RefObject } from 'react';

const VERT = `attribute vec2 p; varying vec2 uv;
void main(){ uv = vec2(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5); gl_Position = vec4(p, 0.0, 1.0); }`;

// Neighbours are read one source pixel apart (texel), so the sharpening works on the video's own detail before the
// bilinear stretch to the screen.
const FRAG = `precision mediump float;
uniform sampler2D tex; uniform vec2 texel; uniform float amount; varying vec2 uv;
void main(){
  vec3 c = texture2D(tex, uv).rgb;
  vec3 n = texture2D(tex, uv + vec2(0.0, -texel.y)).rgb;
  vec3 s = texture2D(tex, uv + vec2(0.0,  texel.y)).rgb;
  vec3 e = texture2D(tex, uv + vec2( texel.x, 0.0)).rgb;
  vec3 w = texture2D(tex, uv + vec2(-texel.x, 0.0)).rgb;
  vec3 mn = min(c, min(min(n, s), min(e, w)));
  vec3 mx = max(c, max(max(n, s), max(e, w)));
  vec3 amp = sqrt(clamp(min(mn, 1.0 - mx) / max(mx, vec3(0.0001)), 0.0, 1.0));
  vec3 wt = -amp * mix(0.125, 0.2, amount);
  vec3 res = (c + wt * (n + s + e + w)) / (1.0 + 4.0 * wt);
  float l = dot(res, vec3(0.299, 0.587, 0.114));
  res = mix(vec3(l), res, 1.0 + 0.06 * amount);
  res = (res - 0.5) * (1.0 + 0.05 * amount) + 0.5;
  gl_FragColor = vec4(clamp(res, 0.0, 1.0), 1.0);
}`;

/** Whether Clear view comes on by itself: the short side of the picture is 360 pixels or less. */
export const lowQuality = (w: number, h: number) => w > 0 && h > 0 && Math.min(w, h) <= 360;

interface Props {
  video: RefObject<HTMLVideoElement | null>;
  streamKey: string;          // a new stream recreates the <video>: start again on the new one
  amount: number;             // 0..1
  onFail: () => void;         // WebGL missing or the picture cannot be read: show the plain video
}

export function ClearView({ video, streamKey, amount, onFail }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const failRef = useRef(onFail);
  failRef.current = onFail;
  const amountRef = useRef(amount);
  amountRef.current = amount;

  useEffect(() => {
    const cv = canvas.current;
    const v = video.current;
    if (!cv || !v) return;
    const gl = cv.getContext('webgl', { alpha: true, antialias: false, premultipliedAlpha: false, preserveDrawingBuffer: false });
    if (!gl) { failRef.current(); return; }
    const sh = (type: number, src: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { failRef.current(); return; }
    gl.useProgram(prog);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'p');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    for (const [k, val] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]] as const) gl.texParameteri(gl.TEXTURE_2D, k, val);
    const uTexel = gl.getUniformLocation(prog, 'texel');
    const uAmount = gl.getUniformLocation(prog, 'amount');

    let dead = false;
    let frameCb = 0;
    // The drawing size: the picture's place inside the player (as object-fit: contain), in device pixels.
    const fit = () => {
      const vw = v.videoWidth, vh = v.videoHeight;
      const box = cv.getBoundingClientRect();
      if (!vw || !vh || !box.width || !box.height) return false;
      const scale = Math.min(box.width / vw, box.height / vh);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(1, Math.round(Math.min(3840, vw * scale * dpr)));
      const h = Math.max(1, Math.round(Math.min(2160, vh * scale * dpr)));
      if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
      return true;
    };
    const draw = () => {
      if (dead || v.readyState < 2 || !fit()) return;
      try {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, v);
      } catch {   // the picture is not readable (cross-origin): give up quietly
        dead = true; failRef.current(); return;
      }
      gl.viewport(0, 0, cv.width, cv.height);
      gl.uniform2f(uTexel, 1 / v.videoWidth, 1 / v.videoHeight);
      gl.uniform1f(uAmount, amountRef.current);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      cv.dataset.drawn = String((Number(cv.dataset.drawn) || 0) + 1);
    };
    // Every new frame (at the video's own rate, only while it plays), and once on each seek, load and resize.
    const loop = () => { draw(); if (!dead) frameCb = v.requestVideoFrameCallback(loop); };
    frameCb = v.requestVideoFrameCallback(loop);
    const once = () => draw();
    v.addEventListener('loadeddata', once);
    v.addEventListener('seeked', once);
    const ro = new ResizeObserver(once);
    ro.observe(cv);
    const lost = (e: Event) => { e.preventDefault(); dead = true; failRef.current(); };
    cv.addEventListener('webglcontextlost', lost);
    draw();
    return () => {
      dead = true;
      v.cancelVideoFrameCallback(frameCb);
      v.removeEventListener('loadeddata', once);
      v.removeEventListener('seeked', once);
      ro.disconnect();
      cv.removeEventListener('webglcontextlost', lost);
      gl.deleteTexture(tex); gl.deleteBuffer(buf); gl.deleteProgram(prog);
    };
  }, [video, streamKey]);

  return <canvas ref={canvas} className="absolute inset-0 w-full h-full object-contain pointer-events-none" data-testid="clear-view" aria-hidden="true" />;
}
