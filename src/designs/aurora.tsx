import { useEffect, useRef, type ReactNode } from "react";
import "./aurora.css";

const FRAGMENT = `precision highp float;
uniform vec2 u_size;
uniform float u_time;
uniform vec3 u_colour;
#define PX (1.0 / u_size.y)

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p) {
  float value = 0.0;
  float weight = 0.5;
  for (int i = 0; i < 5; i++) {
    value += weight * noise(p);
    p = p * 2.02 + vec2(17.1, 9.2);
    weight *= 0.5;
  }
  return value;
}
float grain() {
  return hash(gl_FragCoord.xy * 0.731 + floor(u_time * 12.0) * 1.37) - 0.5;
}

vec3 scene(vec2 uv, float aspect, float t, vec3 colour) {
  vec2 p = vec2(uv.x * aspect, uv.y);
  vec3 c = mix(vec3(0.028), vec3(0.008), uv.y);
  vec2 sky = p * 34.0;
  vec2 cell = floor(sky);
  vec2 at = 0.2 + 0.6 * vec2(hash(cell + 1.3), hash(cell + 2.7));
  float star = step(0.62, hash(cell)) * smoothstep(0.09, 0.0, length(fract(sky) - at));
  c += vec3(0.85) * star * (0.35 + 0.65 * sin(t * 0.8 + hash(cell + 4.0) * 40.0)) * 0.45;

  vec3 high = vec3(0.95);
  for (int i = 0; i < 3; i++) {
    float k = float(i);
    float x = p.x * (0.8 + k * 0.3) + k * 3.7;
    float foot = 0.26 + 0.24 * noise(vec2(x * 1.2 + t * 0.03 * (1.0 + k * 0.4), k * 5.0)) + k * 0.07;
    float rays = noise(vec2(x * 8.0 + t * 0.08, k * 9.0 + t * 0.03)) * 0.6 + noise(vec2(x * 21.0 - t * 0.12, k)) * 0.4;
    float up = uv.y - foot;
    float glow = smoothstep(-0.015, 0.035, up) * exp(-up * (2.6 + 3.2 * (1.0 - rays)));
    glow *= 0.35 + 0.9 * rays;
    c += mix(colour, high, clamp(up * 2.4, 0.0, 1.0)) * glow * (0.42 - k * 0.1);
  }
  return c + grain() * 0.03;
}

void main() {
  vec2 uv = gl_FragCoord.xy / u_size;
  gl_FragColor = vec4(scene(uv, u_size.x / u_size.y, u_time, u_colour), 1.0);
}`;

export function Aurora({ children }: { children?: ReactNode }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current!;
    const gl = canvas.getContext("webgl", { antialias: false });
    if (!gl) return;
    const compile = (type: number, source: string) => {
      const part = gl.createShader(type)!;
      gl.shaderSource(part, source);
      gl.compileShader(part);
      return part;
    };
    const program = gl.createProgram()!;
    gl.attachShader(program, compile(gl.VERTEX_SHADER, "attribute vec2 corner; void main() { gl_Position = vec4(corner, 0.0, 1.0); }"));
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FRAGMENT));
    gl.linkProgram(program);
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const corner = gl.getAttribLocation(program, "corner");
    gl.enableVertexAttribArray(corner);
    gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
    const size = gl.getUniformLocation(program, "u_size");
    const time = gl.getUniformLocation(program, "u_time");
    const tone = gl.getUniformLocation(program, "u_colour");

    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = 0;
    let seen = true;

    const draw = (now: number) => {
      frame = 0;
      const css = getComputedStyle(canvas).color;
      const parts = (css.match(/[\d.]+/g) ?? ["0", "0", "0"]).slice(0, 3).map(Number);
      gl.uniform3fv(tone, css.startsWith("color(") ? parts : parts.map((part) => part / 255));
      gl.uniform2f(size, canvas.width, canvas.height);
      gl.uniform1f(time, still ? 8 : now / 1000);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (seen && !still) frame = requestAnimationFrame(draw);
    };
    const start = () => {
      if (!frame) frame = requestAnimationFrame(draw);
    };

    const sized = new ResizeObserver(() => {
      // meia resolução: o desenho é suave, e o fundo de tela cheia pesa bem menos
      canvas.width = Math.ceil(canvas.clientWidth / 2);
      canvas.height = Math.ceil(canvas.clientHeight / 2);
      gl.viewport(0, 0, canvas.width, canvas.height);
      start();
    });
    const watched = new IntersectionObserver(([entry]) => {
      seen = entry.isIntersecting;
      if (seen) start();
    });
    sized.observe(canvas);
    watched.observe(canvas);

    return () => {
      cancelAnimationFrame(frame);
      sized.disconnect();
      watched.disconnect();
    };
  }, []);

  return (
    <section className="dh-aurora">
      <canvas ref={ref} className="dh-aurora-art" aria-hidden="true" />
      <div className="dh-aurora-content">{children}</div>
    </section>
  );
}
