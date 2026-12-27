import { AdditiveBlending, Color, ShaderMaterial, type ColorRepresentation } from 'three'

const vertexShader = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }'

/** The dark air where two things touch: soft at all edges. `isRound` is for the foot of a wheel. */
export function createShadeMaterial(color: ColorRepresentation, strength: number, isRound = false): ShaderMaterial {
  return new ShaderMaterial({
    // One shader for both forms: the graphics card compiles it once.
    uniforms: { uColor: { value: new Color(color) }, uStrength: { value: strength }, uIsRound: { value: isRound } },
    transparent: true,
    depthWrite: false,
    vertexShader,
    fragmentShader: `
      varying vec2 vUv;
      uniform vec3 uColor;
      uniform float uStrength;
      uniform bool uIsRound;
      void main() {
        float share;
        if (uIsRound) {
          share = 1.0 - smoothstep(0.0, 1.0, length(vUv - 0.5) * 2.0);
          share *= share;
        } else {
          vec2 edge = min(vUv, 1.0 - vUv);
          share = smoothstep(0.0, 0.09, edge.x) * smoothstep(0.0, 0.07, edge.y);
        }
        gl_FragColor = vec4(uColor, share * uStrength);
      }`,
  })
}

/** The width and the height of the halo, and its way from the axis of the lamp to the back, in millimeters. */
export const HALO = { size: 300, behind: 82 }

/** The glow of a lit bulb in the air below its shade. The rim of the shade is a little below the middle. */
export function createHaloMaterial(color: ColorRepresentation) {
  // The halo in the air has points at the corners of the picture. It looks at the reader and stands behind the shade. A plane that cuts through
  // the shade ends on its rim with a hard step.
  const inTheAir = /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      vec4 place = modelViewMatrix * vec4(position, 1.0);
      if (abs(uv.x - 0.5) > 0.25) {
        vec2 way = (uv - 0.5) * ${HALO.size.toFixed(1)};
        vec2 up = normalize((modelViewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xy);
        place = modelViewMatrix * vec4(0.0, position.y - way.y, 0.0, 1.0);
        place.xy += vec2(up.y, -up.x) * way.x + up * way.y;
        place.xyz *= 1.0 - ${HALO.behind.toFixed(1)} / place.z;
      }
      gl_Position = projectionMatrix * place;
    }`
  return new ShaderMaterial({
    uniforms: { uColor: { value: new Color(color) }, uStrength: { value: 0 } },
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    vertexShader: inTheAir,
    fragmentShader: `
      varying vec2 vUv;
      uniform vec3 uColor;
      uniform float uStrength;
      void main() {
        float reach = length((vUv - 0.5) * 2.0);
        float share = exp(-reach * reach * 7.0) * 0.55 + exp(-reach * 3.4) * 0.22;
        gl_FragColor = vec4(uColor * share * uStrength * (1.0 - smoothstep(0.7, 1.0, reach)) * (1.0 - smoothstep(0.49, 0.6, vUv.y)), 1.0);
      }`,
  })
}

/** A line of light around an object that has the focus of the keyboard. The size is in millimeters. */
export function createFocusMaterial(color: ColorRepresentation) {
  return new ShaderMaterial({
    uniforms: { uColor: { value: new Color(color) }, uSize: { value: [1, 1] } },
    transparent: true,
    depthTest: false,
    depthWrite: false,
    vertexShader,
    fragmentShader: `
      varying vec2 vUv;
      uniform vec3 uColor;
      uniform vec2 uSize;
      void main() {
        const float ROUND = 7.0;
        vec2 away = abs(vUv - 0.5) * uSize - uSize * 0.5 + ROUND + 3.0;
        float edge = abs(length(max(away, 0.0)) + min(max(away.x, away.y), 0.0) - ROUND);
        float share = smoothstep(1.7, 0.7, edge) + 0.35 * exp(-edge / 2.2);
        gl_FragColor = vec4(uColor, min(1.0, share));
      }`,
  })
}
