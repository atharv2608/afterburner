import * as THREE from 'three'

/** Sky rotation about +y, in radians. The sun sits behind and to the side of the parked jet. */
export const SKY_ROT = 0
const SUN_U = 0.6123
const SUN_ELEV = 0.15
const az = (SUN_U - 0.5) * Math.PI * 2 + SKY_ROT
export const SUN_DIR = new THREE.Vector3(Math.cos(az) * Math.cos(SUN_ELEV), Math.sin(SUN_ELEV), Math.sin(az) * Math.cos(SUN_ELEV))
export const SUN_COLOR = new THREE.Color('#ffb877')

/** Horizon colours sampled from the sky photograph every 22.5 degrees, so fog and sky always agree. */
const HORIZON = 'a0a2a7 aba9a9 a9a8a8 90939e 878b97 919094 a9a098 c7b7a2 d6bc9c e5c18d c6ad9a c5b19c 958d8d 6c768a 808794 858e9d'.split(' ').map((h) => new THREE.Color(`#${h}`))
const vec = (c: { r: number; g: number; b: number }) => `vec3(${c.r.toFixed(4)},${c.g.toFixed(4)},${c.b.toFixed(4)})`

export const SKY_GAIN = 1.25

export const ATMOS_GLSL = /* glsl */ `
const vec3 HORIZON[16] = vec3[16](${HORIZON.map(vec).join(',')});
const vec3 SUN_DIR = vec3(${SUN_DIR.toArray().map((v) => v.toFixed(4)).join(',')});
vec3 horizonColor(vec3 dir) {
  float u = fract((atan(dir.z, dir.x) - ${SKY_ROT.toFixed(4)}) / 6.2831853 + 0.5) * 16.0 - 0.5;
  float f = fract(u);
  int i = int(floor(u) + 16.0);
  vec3 c = mix(HORIZON[i % 16], HORIZON[(i + 1) % 16], f * f * (3.0 - 2.0 * f));
  float s = max(dot(normalize(dir), SUN_DIR), 0.0);
  return c * ${SKY_GAIN.toFixed(2)} + vec3(1.0, 0.55, 0.22) * (0.20 * pow(s, 6.0) + 0.55 * pow(s, 60.0));
}
/** Haze that thins with altitude, plus a shallow mist layer hugging the ground. */
float hazeAmount(vec3 cam, vec3 ray) {
  float d = length(ray);
  float dy = ray.y;
  float k1 = abs(dy) < 1.0 ? 1.0 : (1.0 - exp(-dy / 620.0)) / (dy / 620.0);
  float k2 = abs(dy) < 0.1 ? 1.0 : (1.0 - exp(-dy / 16.0)) / (dy / 16.0);
  float haze = 0.000105 * exp(-max(cam.y, 0.0) / 620.0) * k1;
  float mist = 0.00042 * exp(-max(cam.y, 0.0) / 16.0) * k2;
  return 1.0 - exp(-d * (haze + min(mist, 0.0012)));
}
`

// Every built-in material goes through these chunks, so patching them once gives the whole world one atmosphere.
THREE.ShaderChunk.fog_pars_vertex = '#ifdef USE_FOG\n varying vec3 vFogRay;\n#endif'
THREE.ShaderChunk.fog_vertex = '#ifdef USE_FOG\n vFogRay = mvPosition.xyz;\n#endif'
THREE.ShaderChunk.fog_pars_fragment = `#ifdef USE_FOG\n uniform vec3 fogColor; uniform float fogDensity; varying vec3 vFogRay;\n${ATMOS_GLSL}\n#endif`
THREE.ShaderChunk.fog_fragment = `#ifdef USE_FOG
  vec3 fogRay = (vec4(vFogRay, 0.0) * viewMatrix).xyz;
  gl_FragColor.rgb = mix(gl_FragColor.rgb, horizonColor(fogRay), hazeAmount(cameraPosition, fogRay));
#endif`

export const skyMaterial = (map: THREE.Texture, ground = false) =>
  new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: !ground,
    uniforms: { map: { value: map } },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * vec4(mat3(modelViewMatrix) * position, 1.0);
        ${ground ? '' : 'gl_Position.z = gl_Position.w * 0.99999;'}
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D map;
      varying vec3 vDir;
      ${ATMOS_GLSL}
      void main() {
        vec3 d = normalize(vDir);
        float u = fract((atan(d.z, d.x) - ${SKY_ROT.toFixed(4)}) / 6.2831853 + 0.5);
        vec3 c = textureLod(map, vec2(u, max(asin(d.y) / 1.5707963, 0.002)), 0.0).rgb;
        float l = dot(c, vec3(0.3333));
        c *= ${SKY_GAIN.toFixed(2)} * (1.0 + 1.6 * l * l * l);
        float s = max(dot(d, SUN_DIR), 0.0);
        c += vec3(1.0, 0.62, 0.3) * (0.10 * pow(s, 24.0) + 0.5 * pow(s, 400.0));
        c = mix(horizonColor(d), c, smoothstep(0.004, 0.075, d.y));
        ${ground ? 'c = mix(c, vec3(0.17, 0.135, 0.10), smoothstep(0.02, -0.06, d.y));' : ''}
        gl_FragColor = vec4(c, 1.0);
      }`,
  })
