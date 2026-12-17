import { useEffect, useRef } from 'react';

const samples = 24;
const rippleCount = 4;
const cellSize = 4;
const maxCells = 110_000;

type Point = { x: number; y: number };
type TrailPoint = Point & { strength: number };
type Ripple = TrailPoint & { radius: number };

const vertexSource = `
attribute vec2 aPosition;
void main() { gl_Position = vec4(aPosition, 0.0, 1.0); }
`;

const fragmentSource = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
  precision highp float;
#else
  precision mediump float;
#endif
uniform vec2 uSize;
uniform float uTime;
uniform vec3 uBlue;
uniform vec3 uHot;
uniform vec3 uTrail[${samples}];
uniform vec4 uRipples[${rippleCount}];

float bayer2(vec2 p) {
  vec2 b = mod(p, 2.0);
  return 2.0 * b.x + 3.0 * b.y - 4.0 * b.x * b.y;
}

void main() {
  vec2 cell = floor(vec2(gl_FragCoord.x, uSize.y - gl_FragCoord.y));
  vec2 p = (cell + 0.5) / uSize;
  float phase = uTime;
  float falloff = pow(max(0.0, 1.0 - 1.25 * p.y), 1.4);
  float edge = 0.55 + 0.45 * pow(2.0 * abs(p.x - 0.5), 0.8);
  float cloud = 0.5
    + 0.26 * sin(7.5 * p.x + 0.55 * phase + 1.6 * sin(5.0 * p.y + 0.3 * phase))
    + 0.22 * sin(9.0 * p.y - 0.42 * phase + 1.9 * sin(4.0 * p.x - 0.25 * phase))
    + 0.12 * sin(14.0 * (p.x + p.y) + 0.7 * phase);
  float density = cloud * falloff * edge;
  float push = 0.0;
  for (int i = 0; i < ${samples}; i++) {
    vec3 point = uTrail[i];
    if (point.z > 0.0) {
      vec2 delta = cell - point.xy;
      push += point.z * exp(-dot(delta, delta) / 24.0);
    }
  }
  for (int i = 0; i < ${rippleCount}; i++) {
    vec4 ripple = uRipples[i];
    if (ripple.w > 0.0) {
      float gap = length(cell - ripple.xy) - ripple.z;
      push += ripple.w * exp(-gap * gap / 10.0);
    }
  }
  push = min(push, 1.1);
  float ordered = (4.0 * bayer2(cell) + bayer2(floor(cell * 0.5))) / 16.0;
  float on = step(0.1 + 0.82 * ordered, density + 0.9 * push);
  float heat = smoothstep(0.27, 0.52, push);
  float alpha = on * mix(0.36, 0.72, heat);
  gl_FragColor = vec4(mix(uBlue, uHot, heat) * alpha, alpha);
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
      const context = canvas.getContext('webgl', {
        alpha: true,
        premultipliedAlpha: true,
        antialias: false,
        depth: false,
        stencil: false,
        powerPreference: 'low-power',
      });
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
      const time = gl.getUniformLocation(program, 'uTime');
      const trail = gl.getUniformLocation(program, 'uTrail[0]');
      const ripples = gl.getUniformLocation(program, 'uRipples[0]');
      const swatch = document.createElement('canvas').getContext('2d');
      if (swatch) {
        const style = getComputedStyle(canvas);
        for (const [name, token] of [
          ['uBlue', '--lumi-dither'],
          ['uHot', '--lumi-dither-hot'],
        ] as const) {
          swatch.clearRect(0, 0, 1, 1);
          swatch.fillStyle = style.getPropertyValue(token).trim();
          swatch.fillRect(0, 0, 1, 1);
          const [red = 0, green = 0, blue = 0] = swatch.getImageData(
            0,
            0,
            1,
            1
          ).data;
          gl.uniform3f(
            gl.getUniformLocation(program, name),
            red / 255,
            green / 255,
            blue / 255
          );
        }
      }

      const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
      const points: TrailPoint[] = [];
      const rings: Ripple[] = [];
      const trailUniforms = new Float32Array(samples * 3);
      const rippleUniforms = new Float32Array(rippleCount * 4);
      let frame = 0;
      let visible = false;
      let dirty = true;
      let target: Point | null = null;
      let cursor: Point | null = null;
      let movedAt = 0;
      let lastFrame: number | null = null;
      let elapsed = 0;

      function clearInteraction() {
        target = cursor = null;
        points.length = rings.length = 0;
      }

      function render(now: number) {
        frame = 0;
        if (!visible || document.hidden) return;
        const active = Boolean(target || points.length || rings.length);
        if (
          dirty ||
          lastFrame === null ||
          now - lastFrame >= (active ? 16 : 32)
        ) {
          const dt =
            lastFrame === null ? 0 : Math.min(0.05, (now - lastFrame) / 1000);
          lastFrame = now;
          if (dirty) {
            const { width, height } = canvas.getBoundingClientRect();
            const scale = Math.max(
              cellSize,
              Math.ceil(Math.sqrt((width * height) / maxCells))
            );
            const columns = Math.max(1, Math.ceil(width / scale));
            const rows = Math.max(1, Math.ceil(height / scale));
            if (canvas.width !== columns || canvas.height !== rows) {
              canvas.width = columns;
              canvas.height = rows;
              clearInteraction();
            }
            gl.viewport(0, 0, canvas.width, canvas.height);
            gl.uniform2f(size, canvas.width, canvas.height);
            dirty = false;
          }
          trailUniforms.fill(0);
          rippleUniforms.fill(0);
          if (!preference.matches) {
            elapsed = (elapsed + dt) % (Math.PI * 200);
            const decay = Math.exp(-2.4 * dt);
            for (const point of points) point.strength *= decay;
            while (points[0] && points[0].strength < 0.03) points.shift();
            if (target && cursor) {
              const blend = 1 - Math.exp(-9 * dt);
              cursor.x += (target.x - cursor.x) * blend;
              cursor.y += (target.y - cursor.y) * blend;
              const head = points.at(-1);
              if (
                !head ||
                Math.hypot(cursor.x - head.x, cursor.y - head.y) > 2.5
              ) {
                if (points.length === samples) points.shift();
                points.push({ ...cursor, strength: 1 });
              } else {
                head.strength = 1;
              }
              if (
                Math.hypot(target.x - cursor.x, target.y - cursor.y) < 0.6 &&
                now - movedAt > 250
              ) {
                target = cursor = null;
              }
            }
            for (let i = 0; i < points.length; i++) {
              const point = points[i];
              if (!point) continue;
              trailUniforms[i * 3] = point.x;
              trailUniforms[i * 3 + 1] = point.y;
              trailUniforms[i * 3 + 2] = point.strength;
            }
            const rippleDecay = Math.exp(-1.2 * dt);
            for (const ring of rings) {
              ring.radius += 52 * dt;
              ring.strength *= rippleDecay;
            }
            while (rings[0] && rings[0].strength < 0.04) rings.shift();
            for (let i = 0; i < rings.length; i++) {
              const ring = rings[i];
              if (!ring) continue;
              rippleUniforms[i * 4] = ring.x;
              rippleUniforms[i * 4 + 1] = ring.y;
              rippleUniforms[i * 4 + 2] = ring.radius;
              rippleUniforms[i * 4 + 3] = ring.strength;
            }
          }
          gl.uniform1f(time, preference.matches ? 4 : elapsed);
          gl.uniform3fv(trail, trailUniforms);
          gl.uniform4fv(ripples, rippleUniforms);
          gl.drawArrays(gl.TRIANGLES, 0, 3);
        }
        schedule();
      }

      function schedule() {
        if (
          !frame &&
          visible &&
          !document.hidden &&
          (dirty || !preference.matches)
        ) {
          frame = requestAnimationFrame(render);
        }
      }
      function pause() {
        cancelAnimationFrame(frame);
        frame = 0;
        lastFrame = null;
        target = cursor = null;
      }
      const resize = new ResizeObserver(() => {
        dirty = true;
        schedule();
      });
      const observer = new IntersectionObserver(([entry]) => {
        visible = Boolean(entry?.isIntersecting);
        if (visible) schedule();
        else pause();
      });
      function positionOf(event: PointerEvent) {
        const rect = canvas.getBoundingClientRect();
        if (!rect.width || !rect.height) return null;
        return {
          x: ((event.clientX - rect.left) * canvas.width) / rect.width,
          y: ((event.clientY - rect.top) * canvas.height) / rect.height,
        };
      }
      const move = (event: PointerEvent) => {
        if (
          !visible ||
          document.hidden ||
          preference.matches ||
          event.pointerType === 'touch'
        )
          return;
        const next = positionOf(event);
        if (!next) return;
        target = next;
        cursor ??= { ...next };
        movedAt = performance.now();
      };
      const leave = () => {
        target = cursor = null;
      };
      const press = (event: PointerEvent) => {
        if (
          !visible ||
          document.hidden ||
          preference.matches ||
          event.button !== 0
        )
          return;
        const point = positionOf(event);
        if (!point) return;
        if (rings.length === rippleCount) rings.shift();
        rings.push({ ...point, radius: 1, strength: 1.1 });
      };
      const syncVisibility = () => {
        if (document.hidden) pause();
        else schedule();
      };
      const syncPreference = () => {
        pause();
        clearInteraction();
        dirty = true;
        schedule();
      };
      resize.observe(canvas);
      observer.observe(hero);
      hero.addEventListener('pointermove', move, { passive: true });
      hero.addEventListener('pointerdown', press, { passive: true });
      hero.addEventListener('pointerleave', leave);
      hero.addEventListener('pointercancel', leave);
      document.addEventListener('visibilitychange', syncVisibility);
      preference.addEventListener('change', syncPreference);

      return () => {
        pause();
        resize.disconnect();
        observer.disconnect();
        hero.removeEventListener('pointermove', move);
        hero.removeEventListener('pointerdown', press);
        hero.removeEventListener('pointerleave', leave);
        hero.removeEventListener('pointercancel', leave);
        document.removeEventListener('visibilitychange', syncVisibility);
        preference.removeEventListener('change', syncPreference);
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
