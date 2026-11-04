// GLSL for the snap dissolve and its dust.

export const DISSOLVE_FRAGMENT_PARS = /* glsl */ `
uniform float uDissolve;
uniform vec3 uDissolveOrigin;
uniform vec3 uDissolveDir;
uniform float uDissolveSpan;
varying vec3 vDissolveWorld;

float dissolveHash( vec3 p ) {
  p = fract( p * 0.3183099 + 0.1 );
  p *= 17.0;
  return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) );
}

float dissolveValueNoise( vec3 x ) {
  vec3 i = floor( x );
  vec3 f = fract( x );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix(
    mix(
      mix( dissolveHash( i ), dissolveHash( i + vec3( 1.0, 0.0, 0.0 ) ), f.x ),
      mix( dissolveHash( i + vec3( 0.0, 1.0, 0.0 ) ), dissolveHash( i + vec3( 1.0, 1.0, 0.0 ) ), f.x ),
      f.y
    ),
    mix(
      mix( dissolveHash( i + vec3( 0.0, 0.0, 1.0 ) ), dissolveHash( i + vec3( 1.0, 0.0, 1.0 ) ), f.x ),
      mix( dissolveHash( i + vec3( 0.0, 1.0, 1.0 ) ), dissolveHash( i + vec3( 1.0, 1.0, 1.0 ) ), f.x ),
      f.y
    ),
    f.z
  );
}
`;

// Discards the surface behind a ragged front sweeping across the module (grains
// of a few millimetres), and chars the fragments just ahead of it
export const DISSOLVE_FRAGMENT_MAIN = /* glsl */ `
float dissolveEdge = 0.0;
if ( uDissolve > 0.0 ) {
  float dissolveFront = clamp( dot( vDissolveWorld - uDissolveOrigin, uDissolveDir ) / uDissolveSpan, 0.0, 1.0 );
  float dissolveGrain = dissolveValueNoise( vDissolveWorld * 420.0 ) * 0.65 + dissolveValueNoise( vDissolveWorld * 1130.0 ) * 0.35;
  float dissolveLevel = dissolveFront * 0.72 + dissolveGrain * 0.28;
  if ( dissolveLevel < uDissolve ) discard;
  dissolveEdge = 1.0 - smoothstep( 0.0, 0.04, dissolveLevel - uDissolve );
}
`;

export const DUST_FRAGMENT = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;

void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = dot( c, c );
  if ( vAlpha <= 0.0 || d > 0.25 ) discard;
  gl_FragColor = vec4( vColor, vAlpha * smoothstep( 0.25, 0.1, d ) );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;
