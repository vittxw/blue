// "Dot ripple" (designs.here): grade de pontos mexida por duas ondas lentas que se cruzam.
import { useEffect, useRef, type ReactNode } from "react";
import "./dot-ripple.css";

const FRAGMENT = `precision highp float;
uniform vec2 u_size;
uniform float u_time;
uniform vec3 u_colour;
#define PX (1.0 / u_size.y)

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}

float scene(vec2 uv, float aspect, float t) {
  float count = 34.0;
  vec2 p = vec2(uv.x * aspect, uv.y);
  vec2 grid = p * count;
  vec2 centre = (floor(grid) + 0.5) / count;
  vec2 first = vec2(aspect * 0.5 + sin(t * 0.21) * 0.35, 0.5 + cos(t * 0.17) * 0.2);
  vec2 second = vec2(aspect * 0.5 - cos(t * 0.13) * 0.5, 0.45 + sin(t * 0.19) * 0.25);
  float wave = sin(length(centre - first) * 24.0 - t * 1.7) + sin(length(centre - second) * 19.0 - t * 1.3 + 1.0);
  wave = wave * 0.25 + 0.5;
  float radius = mix(0.05, 0.24, wave * wave);
  float soft = count * PX * 1.2;
  float mark = 1.0 - smoothstep(radius - soft, radius + soft, length(fract(grid) - 0.5));
  return mark * mix(0.16, 0.8, wave);
}

void main() {
  vec2 uv = gl_FragCoord.xy / u_size;
  float ink = clamp(scene(uv, u_size.x / u_size.y, u_time), 0.0, 1.0);
  gl_FragColor = vec4(u_colour * ink, ink);
}`;

export function DotRipple({ children }: { children?: ReactNode }) {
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
      const numeros = css.match(/[\d.]+/g); // vem vazio se a tela trocou no meio do quadro
      if (!numeros || numeros.length < 3) return;
      const parts = numeros.slice(0, 3).map(Number);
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
      canvas.width = canvas.clientWidth * Math.min(window.devicePixelRatio || 1, 2);
      canvas.height = canvas.clientHeight * Math.min(window.devicePixelRatio || 1, 2);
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
    <section className="dh-ripple">
      <canvas ref={ref} className="dh-ripple-art" aria-hidden="true" />
      <div className="dh-ripple-content">{children}</div>
    </section>
  );
}
