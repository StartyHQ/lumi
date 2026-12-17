import { useEffect, useRef } from 'react';

const samples = 12;
const trailDuration = 670;

const vertexSource = `
attribute vec2 aPosition;
void main() { gl_Position = vec4(aPosition, 0.0, 1.0); }
`;

const fragmentSource = `
precision highp float;
uniform vec2 uSize;
uniform float uPixel;
uniform float uTime;
uniform vec3 uBlue;
uniform vec3 uTrail[${samples}];

float bayer2(vec2 p) {
  vec2 b = mod(p, 2.0);
  return 2.0 * b.x + 3.0 * b.y - 4.0 * b.x * b.y;
}

void main() {
  float grid = 6.0 * uPixel;
  vec2 cell = floor(gl_FragCoord.xy / grid);
  vec2 uv = (cell + 0.5) * grid / uSize;
  vec2 p = vec2(uv.x, 1.0 - uv.y);
  float threshold = (4.0 * bayer2(cell) + bayer2(floor(cell / 2.0)) + 0.5) / 16.0;

  float wave = sin(p.x * 11.0 + p.y * 7.0 + uTime * 0.58)
    + 0.6 * cos(p.x * 18.0 - p.y * 9.0 - uTime * 0.43);
  float edge = smoothstep(0.12, 0.49, abs(p.x - 0.5));
  float field = (0.12 + 0.36 * edge + 0.14 * wave) * (1.0 - 0.53 * p.y);
  float wake = 0.0;
  for (int i = 0; i < ${samples}; i++) {
    vec3 point = uTrail[i];
    vec2 delta = (p - point.xy) * uSize / uPixel;
    float radius = mix(21.0, 94.0, point.z);
    wake = max(wake, (1.0 - smoothstep(0.12, 1.0, length(delta) / radius)) * point.z);
  }
  float dotMask = step(0.19, fract(gl_FragCoord.x / grid))
    * step(0.19, fract(gl_FragCoord.y / grid));
  float fade = 1.0 - smoothstep(0.62, 1.0, p.y);
  float ink = step(threshold, field + 0.76 * wake) * dotMask * fade;
  gl_FragColor = vec4(uBlue, ink * (0.29 + 0.39 * wake));
}
`;

function compile(gl: WebGLRenderingContext, type: number, source: string) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
  gl.deleteShader(shader);
  return null;
}

export function LumiDither() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const hero = canvas?.parentElement;
    if (!canvas || !hero) return;

    let dispose: (() => void) | undefined;
    function start(canvas: HTMLCanvasElement, hero: HTMLElement) {
      const context = canvas.getContext('webgl', { antialias: false });
      if (!context) return;
      const gl = context;
      const vertex = compile(gl, gl.VERTEX_SHADER, vertexSource);
      const fragment = compile(gl, gl.FRAGMENT_SHADER, fragmentSource);
      const program = gl.createProgram();
      const buffer = gl.createBuffer();
      const release = () => {
        gl.deleteProgram(program);
        gl.deleteBuffer(buffer);
      };
      if (vertex && fragment && program) {
        gl.attachShader(program, vertex);
        gl.attachShader(program, fragment);
        gl.linkProgram(program);
        gl.detachShader(program, vertex);
        gl.detachShader(program, fragment);
      }
      gl.deleteShader(vertex);
      gl.deleteShader(fragment);
      if (
        !program ||
        !buffer ||
        !gl.getProgramParameter(program, gl.LINK_STATUS)
      ) {
        release();
        return;
      }

      gl.useProgram(program);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(
        gl.ARRAY_BUFFER,
        new Float32Array([-1, -1, 3, -1, -1, 3]),
        gl.STATIC_DRAW
      );
      const position = gl.getAttribLocation(program, 'aPosition');
      gl.enableVertexAttribArray(position);
      gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
      const size = gl.getUniformLocation(program, 'uSize');
      const pixel = gl.getUniformLocation(program, 'uPixel');
      const time = gl.getUniformLocation(program, 'uTime');
      const trail = gl.getUniformLocation(program, 'uTrail[0]');
      const swatch = document.createElement('canvas').getContext('2d');
      if (swatch) {
        swatch.fillStyle = getComputedStyle(canvas)
          .getPropertyValue('--lumi-dither')
          .trim();
        swatch.fillRect(0, 0, 1, 1);
        const rgb = swatch.getImageData(0, 0, 1, 1).data;
        gl.uniform3f(
          gl.getUniformLocation(program, 'uBlue'),
          (rgb[0] ?? 0) / 255,
          (rgb[1] ?? 0) / 255,
          (rgb[2] ?? 0) / 255
        );
      }

      const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
      const points: { x: number; y: number; at: number }[] = [];
      const uniforms = new Float32Array(samples * 3);
      let frame = 0;
      let visible = true;
      let dirty = true;
      let cursor: { x: number; y: number } | null = null;
      let lastFrame = 0;
      function render(now: number) {
        frame = 0;
        if (dirty || now - lastFrame >= 30) {
          lastFrame = now;
          if (dirty) {
            dirty = false;
            const width = hero.clientWidth || 1;
            const ratio = Math.min(window.devicePixelRatio, 1.25, 1920 / width);
            canvas.width = Math.max(1, Math.round(width * ratio));
            canvas.height = Math.max(1, Math.round(hero.clientHeight * ratio));
            gl.viewport(0, 0, canvas.width, canvas.height);
            gl.uniform2f(size, canvas.width, canvas.height);
            gl.uniform1f(pixel, ratio);
          }
          uniforms.fill(0);
          if (!preference.matches) {
            const head = points[0];
            if (
              cursor &&
              (!head ||
                ((head.x !== cursor.x || head.y !== cursor.y) &&
                  now - head.at >= 28))
            ) {
              points.unshift({ ...cursor, at: now });
              points.length = Math.min(points.length, samples - 1);
            }
            if (cursor) uniforms.set([cursor.x, cursor.y, 1], 0);
            for (const [index, point] of points.entries()) {
              const life = Math.max(0, 1 - (now - point.at) / trailDuration);
              uniforms.set([point.x, point.y, life * 0.92], (index + 1) * 3);
            }
          }
          gl.uniform1f(time, preference.matches ? 0 : now / 1000);
          gl.uniform3fv(trail, uniforms);
          gl.drawArrays(gl.TRIANGLES, 0, 3);
          canvas.dataset.ready = 'true';
        }
        if (visible && !preference.matches) schedule();
      }

      function schedule() {
        if (!frame) frame = requestAnimationFrame(render);
      }
      const resize = new ResizeObserver(() => {
        dirty = true;
        schedule();
      });
      const observer = new IntersectionObserver(([entry]) => {
        visible = Boolean(entry?.isIntersecting);
        if (visible) schedule();
      });
      const move = (event: PointerEvent) => {
        if (preference.matches || event.pointerType === 'touch') return;
        const rect = hero.getBoundingClientRect();
        cursor = {
          x: (event.clientX - rect.left) / rect.width,
          y: (event.clientY - rect.top) / rect.height,
        };
      };
      const leave = () => {
        if (cursor) {
          points.unshift({ ...cursor, at: performance.now() });
          points.length = Math.min(points.length, samples - 1);
        }
        cursor = null;
      };
      const syncPreference = () => {
        cursor = null;
        points.length = 0;
        dirty = true;
        schedule();
      };
      resize.observe(hero);
      observer.observe(hero);
      hero.addEventListener('pointermove', move, { passive: true });
      hero.addEventListener('pointerleave', leave);
      preference.addEventListener('change', syncPreference);
      schedule();

      return () => {
        cancelAnimationFrame(frame);
        resize.disconnect();
        observer.disconnect();
        hero.removeEventListener('pointermove', move);
        hero.removeEventListener('pointerleave', leave);
        preference.removeEventListener('change', syncPreference);
        delete canvas.dataset.ready;
        release();
      };
    }

    const restore = () => {
      dispose = start(canvas, hero);
    };
    const lose = (event: Event) => {
      event.preventDefault();
      dispose?.();
      dispose = undefined;
    };
    canvas.addEventListener('webglcontextlost', lose);
    canvas.addEventListener('webglcontextrestored', restore);
    restore();
    return () => {
      canvas.removeEventListener('webglcontextlost', lose);
      canvas.removeEventListener('webglcontextrestored', restore);
      dispose?.();
    };
  }, []);

  return <canvas ref={ref} className="lumi-dither" aria-hidden="true" />;
}
