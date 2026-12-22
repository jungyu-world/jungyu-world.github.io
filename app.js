/* AETHER — Liquid Monolith
   Self-contained procedural WebGL art. No external assets, no tracking, no personal data. */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var canvas = $('stage');
  var body = document.body;
  var reducedQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  var reducedMotion = !!(reducedQuery && reducedQuery.matches);
  var coarseQuery = window.matchMedia ? window.matchMedia('(pointer: coarse)') : null;
  var isCoarse = !!(coarseQuery && coarseQuery.matches);
  var isNarrow = window.innerWidth <= 760 || (window.screen && Math.min(window.screen.width, window.screen.height) <= 500);

  var SCENES = [
    { num: '01', name: 'LIQUID CHROME' },
    { num: '02', name: 'PARTICLE GALAXY' },
    { num: '03', name: 'PRISM MONOLITH' },
    { num: '04', name: 'SACRED PORTAL' }
  ];

  var state = {
    scene: 0,
    time: 0,
    lastFrame: 0,
    running: true,
    dprCap: isNarrow ? 1.5 : 2,
    resolutionScale: 1,
    width: 1,
    height: 1,
    aspect: 1,
    pointer: { x: -20, y: -20, tx: -20, ty: -20, nx: -2, ny: -2, active: 0, tActive: 0 },
    orbit: { x: 0, y: 0, tx: 0, ty: 0 },
    scroll: 0,
    scrollTarget: 0,
    burst: { x: 0, y: 0, start: -100, energy: 1 },
    palette: 0,
    dragging: false,
    dragId: null,
    dragStartX: 0,
    dragStartY: 0,
    dragLastX: 0,
    dragLastY: 0,
    dragMoved: 0,
    hintQuiet: false,
    gl: null,
    programs: {},
    buffers: {},
    galaxyCount: 0,
    fallback: false
  };

  var ui = {
    veil: $('veil'),
    metaIndex: $('metaIndex'),
    metaName: $('metaName'),
    hint: $('hint'),
    impulse: $('impulse'),
    soundBtn: $('soundToggle'),
    soundLabel: $('soundLabel'),
    sceneBtns: Array.prototype.slice.call(document.querySelectorAll('.scene-btn')),
    loader: $('loader')
  };

  /* =====================================================================
     GLSL
     ===================================================================== */

  var VERT_QUAD = [
    'attribute vec2 aPos;',
    'varying vec2 vUv;',
    'void main(){ vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }'
  ].join('\n');

  var FRAG_LIQUID = [
    'precision __PREC__ float;',
    'varying vec2 vUv;',
    'uniform vec2 uRes; uniform float uTime; uniform float uAspect;',
    'uniform vec2 uPointer; uniform vec2 uOrbit; uniform float uScroll; uniform vec4 uBurst;',
    'const float PI = 3.14159265359;',
    'mat2 rot(float a){ float c=cos(a), s=sin(a); return mat2(c,-s,s,c); }',
    'float hash21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }',
    'float vnoise(vec2 p){',
    '  vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);',
    '  float a=hash21(i), b=hash21(i+vec2(1.0,0.0)), c=hash21(i+vec2(0.0,1.0)), d=hash21(i+vec2(1.0,1.0));',
    '  return mix(mix(a,b,f.x), mix(c,d,f.x), f.y);',
    '}',
    'float fbm(vec2 p){',
    '  float v=0.0, a=0.5;',
    '  for(int i=0;i<4;i++){ v += a*vnoise(p); p = rot(0.7)*p*2.03 + 3.1; a *= 0.5; }',
    '  return v;',
    '}',
    'float smin(float a, float b, float k){ float h=clamp(0.5+0.5*(b-a)/k,0.0,1.0); return mix(b,a,h)-k*h*(1.0-h); }',
    'float mapLiquid(vec3 p){',
    '  float t = uTime * 0.55;',
    '  float r0 = length(p);',
    '  float w1 = sin(p.x*2.35+t)*sin(p.y*2.10-t*1.15)*sin(p.z*2.55+t*0.85);',
    '  float w2 = sin(p.x*5.05-t*1.55+p.z*2.0)*sin(p.y*4.70+t*0.72)*sin(p.z*4.35-t*1.05);',
    '  float w3 = sin(dot(p, vec3(7.0,5.0,6.0)) + t*1.9);',
    '  float pActive = step(-3.0, uPointer.x);',
    '  vec3 pokeDir = normalize(vec3(uPointer.x*0.82, uPointer.y*0.9, 1.75));',
    '  float dPoke = length(p - pokeDir * 0.98);',
    '  float bulge = exp(-dPoke*dPoke*4.2) * 0.20 * pActive * (0.72 + 0.28*sin(t*2.1));',
    '  float rip = 0.0;',
    '  float age = uTime - uBurst.z;',
    '  if(age > 0.0 && age < 3.2){',
    '    float rr = length(p);',
    '    rip = sin(rr*11.0 - age*12.0) * exp(-age*2.15) * exp(-abs(rr-1.0)*2.4) * 0.11;',
    '  }',
    '  float rad = 0.90 + 0.080*w1 + 0.030*w2 + 0.010*w3 + bulge + rip;',
    '  float d = r0 - rad;',
    '  float fit = mix(0.52, 1.0, smoothstep(0.45, 1.55, uAspect));',
    '  vec3 sp1 = vec3(cos(t*0.9)*1.32, sin(t*0.7)*0.50+0.42, sin(t*0.9)*0.62) * fit;',
    '  vec3 sp2 = vec3(cos(t*0.6+2.1)*1.12, cos(t*0.8)*0.72-0.52, sin(t*0.6+2.1)*0.48) * fit;',
    '  float d1 = length(p - sp1) - 0.135 - 0.018*sin(t*2.6 + p.y*18.0);',
    '  float d2 = length(p - sp2) - 0.085;',
    '  d = smin(d, d1, 0.17);',
    '  d = smin(d, d2, 0.13);',
    '  return d * 0.76;',
    '}',
    'vec3 calcNormal(vec3 p){',
    '  vec2 e = vec2(0.0025, 0.0);',
    '  return normalize(vec3(',
    '    mapLiquid(p+e.xyy)-mapLiquid(p-e.xyy),',
    '    mapLiquid(p+e.yxy)-mapLiquid(p-e.yxy),',
    '    mapLiquid(p+e.yyx)-mapLiquid(p-e.yyx)));',
    '}',
    'vec3 envMap(vec3 d){',
    '  d = normalize(d);',
    '  float h = d.y;',
    '  vec3 col = mix(vec3(0.008,0.011,0.026), vec3(0.075,0.11,0.22), smoothstep(-0.55, 0.78, h));',
    '  float strip = smoothstep(0.48, 0.95, h) * (0.50 + 0.50*sin(d.x*5.6 + d.z*2.4 + 0.8));',
    '  col += vec3(0.84,0.93,1.0) * strip * 1.55;',
    '  vec3 sun = normalize(vec3(-0.52, 0.66, 0.56));',
    '  float s = max(dot(d, sun), 0.0);',
    '  col += vec3(1.0,0.94,0.84) * (pow(s, 260.0)*9.0 + pow(s, 16.0)*0.34);',
    '  float mx = exp(-pow(d.x + 0.66, 2.0)*20.0) * smoothstep(-0.50, 0.68, h);',
    '  float cx = exp(-pow(d.x - 0.62, 2.0)*20.0) * smoothstep(-0.50, 0.68, h);',
    '  col += vec3(1.0,0.15,0.55) * mx * 1.25;',
    '  col += vec3(0.12,0.72,1.0) * cx * 1.25;',
    '  float low = smoothstep(0.30, 0.95, -h);',
    '  col += vec3(0.26,0.17,0.66) * low * 0.72;',
    '  col += vec3(0.35,0.62,0.92) * exp(-abs(h)*30.0) * 0.55;',
    '  float band = 0.5 + 0.5*sin(d.x*17.0 + d.y*9.0 + 0.5);',
    '  col += vec3(0.24,0.40,0.62) * smoothstep(0.94, 1.0, band) * 0.28;',
    '  return col;',
    '}',
    'void main(){',
    '  vec2 uv = (vUv - 0.5) * vec2(uAspect, 1.0);',
    '  vec2 suv = uv;',
    '  float yaw = uOrbit.x;',
    '  float pitch = clamp(uOrbit.y, -1.05, 1.05);',
    '  float zcam = mix(6.95, 4.30, smoothstep(0.45, 1.55, uAspect)) - 0.35*uScroll;',
    '  vec3 ro = vec3(0.0, 0.12, zcam);',
    '  vec3 rd = normalize(vec3(uv * 1.06, -1.65));',
    '  ro.xz = rot(yaw) * ro.xz; ro.yz = rot(pitch) * ro.yz;',
    '  rd.xz = rot(yaw) * rd.xz; rd.yz = rot(pitch) * rd.yz;',
    '  // background: deep liquid dark + drifting nebula',
    '  vec3 bg = vec3(0.006, 0.008, 0.018);',
    '  vec2 bp = suv * 1.9 + vec2(uTime*0.012, -uTime*0.008);',
    '  float neb = fbm(bp + fbm(bp*1.4 + 2.0)*0.6);',
    '  bg += vec3(0.05,0.10,0.24) * pow(neb, 2.2) * 0.62 * exp(-length(suv)*0.75);',
    '  bg += vec3(0.32,0.06,0.30) * pow(neb, 4.0) * 0.55 * exp(-length(suv - vec2(0.6,0.35))*0.9);',
    '  bg += vec3(0.05,0.12,0.22) * pow(max(0.0, 1.0 - abs(suv.y + 0.26)*2.4), 3.0) * 0.2;',
    '  // halo around the sphere silhouette',
    '  float rayDist = length(cross(rd, -ro));',
    '  bg += vec3(0.22,0.52,1.0) * exp(-rayDist*3.4) * 0.34;',
    '  bg += vec3(0.95,0.20,0.68) * exp(-abs(rayDist - 1.14)*9.5) * 0.10;',
    '  // raymarch',
    '  float t = 0.0;',
    '  bool hit = false;',
    '  for(int i=0;i<64;i++){',
    '    vec3 p = ro + rd*t;',
    '    float d = mapLiquid(p);',
    '    if(d < 0.0012){ hit = true; break; }',
    '    t += d;',
    '    if(t > 11.0) break;',
    '  }',
    '  vec3 col = bg;',
    '  if(hit){',
    '    vec3 p = ro + rd*t;',
    '    vec3 n = calcNormal(p);',
    '    vec3 v = -rd;',
    '    float ndv = clamp(dot(n, v), 0.0, 1.0);',
    '    float fres = pow(1.0 - ndv, 5.0);',
    '    vec3 cr = cross(n, rd);',
    '    vec3 rr = reflect(rd, normalize(n + cr*0.016));',
    '    vec3 rg = reflect(rd, n);',
    '    vec3 rb = reflect(rd, normalize(n - cr*0.016));',
    '    vec3 reflCol = vec3(envMap(rr).r, envMap(rg).g, envMap(rb).b);',
    '    vec3 baseTint = vec3(0.86, 0.90, 1.0);',
    '    col = reflCol * baseTint * mix(0.62, 1.06, ndv);',
    '    // soft ambient chrome body',
    '    col += envMap(normalize(n + vec3(0.0, 0.08, 0.15))) * 0.10;',
    '    // iridescent thin-film rim',
    '    vec3 irid = 0.5 + 0.5*cos(6.2831*(ndv*1.45 + vec3(0.0,0.33,0.67)));',
    '    col += irid * fres * 0.72;',
    '    col += vec3(0.48,0.78,1.0) * pow(1.0 - ndv, 3.0) * 0.34;',
    '    // contact darkening toward edges for weight',
    '    col *= 1.0 - 0.22*smoothstep(0.85, 1.0, 1.0 - ndv);',
    '    float fogAmt = 1.0 - exp(-t*t*0.005);',
    '    col = mix(col, bg, fogAmt*0.55);',
    '  }',
    '  // impulse flash',
    '  float age = uTime - uBurst.z;',
    '  if(age > 0.0 && age < 2.0){',
    '    col += vec3(0.30,0.58,1.0) * exp(-age*5.2) * 0.20;',
    '  }',
    '  // vignette + fine dither',
    '  float vig = 1.0 - 0.32*smoothstep(0.42, 1.05, length(suv*vec2(0.82,1.0)));',
    '  col *= vig;',
    '  col += (hash21(gl_FragCoord.xy + uTime) - 0.5) * 0.014;',
    '  gl_FragColor = vec4(max(col, 0.0), 1.0);',
    '}'
  ].join('\n');

  var VERT_GALAXY = [
    'precision __PREC__ float;',
    'attribute vec3 aSeed;',
    'attribute vec3 aRand;',
    'uniform float uTime; uniform float uAspect; uniform float uDpr; uniform float uScroll;',
    'uniform vec2 uOrbit; uniform vec3 uPointer; uniform vec4 uBurst;',
    'varying vec3 vColor; varying float vTwinkle;',
    'mat2 rot(float a){ float c=cos(a), s=sin(a); return mat2(c,-s,s,c); }',
    'void main(){',
    '  float r = pow(aSeed.x, 0.62)*1.38 + 0.010;',
    '  float arm = floor(aRand.x*3.0);',
    '  float af = fract(aRand.x*3.0);',
    '  float fieldStar = step(0.80, af);',
    '  float spread = mix(0.48, 5.6, fieldStar);',
    '  float theta = arm*2.0944 + r*2.85 + (aSeed.y - 0.5)*spread + sin(r*8.0 + aRand.z*6.283)*0.09;',
    '  theta -= uTime * 0.22 / (0.34 + r*0.92);',
    '  float h = (aRand.y - 0.5) * 0.105 * (1.30 - r*0.66);',
    '  h += sin(theta*4.0 + r*8.0 + uTime*0.5) * 0.016;',
    '  vec3 p = vec3(cos(theta)*r, h, sin(theta)*r);',
    '  p.xz += 0.024 * vec2(sin(theta*7.0 + uTime*0.6 + aRand.z*6.283), cos(theta*5.0 - uTime*0.4 + aRand.z*6.283));',
    '  float tilt = 0.95 + uOrbit.y*0.42;',
    '  p.yz = rot(tilt) * p.yz;',
    '  float yaw = uOrbit.x*0.62 + uTime*0.028;',
    '  p.xz = rot(yaw) * p.xz;',
    '  float dist = 2.62 + p.z - 0.20*uScroll;',
    '  vec2 ndc = p.xy * 2.18 / (vec2(uAspect, 1.0) * dist);',
    '  // pointer gravity well + swirl (bounded, no void)',
    '  vec2 d = uPointer.xy - ndc; d.x *= uAspect;',
    '  float dl = length(d) + 0.0001;',
    '  float infl = exp(-dl*dl*10.0) * uPointer.z;',
    '  vec2 tangent = vec2(-d.y, d.x) / dl;',
    '  vec2 force = (d*0.60 + tangent*min(dl*5.0, 1.0)*0.38) * infl * 0.070;',
    '  force.x /= uAspect;',
    '  ndc += force;',
    '  // click shockwave ring',
    '  float age = uTime - uBurst.z;',
    '  if(age > 0.0 && age < 2.6){',
    '    vec2 bd = uBurst.xy - ndc; bd.x *= uAspect;',
    '    float bl = length(bd) + 0.0001;',
    '    float ring = exp(-pow((bl - age*0.82)*12.0, 2.0)) * exp(-age*1.6);',
    '    vec2 f2 = (-bd / bl) * ring * 0.52;',
    '    f2.x /= uAspect;',
    '    ndc += f2;',
    '    vec2 push = (ndc - uBurst.xy); push.x *= uAspect;',
    '    push = normalize(push + 0.0001) * exp(-age*2.1) * 0.10;',
    '    push.x /= uAspect;',
    '    ndc += push;',
    '  }',
    '  gl_Position = vec4(ndc, 0.0, 1.0);',
    '  float base = mix(0.86, 4.4, pow(aRand.y, 2.8)) * (1.0 - fieldStar*0.32);',
    '  float inner = 1.0 - smoothstep(0.0, 0.58, r);',
    '  gl_PointSize = clamp(base * (1.0 + inner*2.1) * (2.25/dist) * uDpr, 1.0, 17.0*uDpr);',
    '  float rn = clamp(aSeed.x, 0.0, 1.0);',
    '  vec3 gold = vec3(1.00, 0.68, 0.30);',
    '  vec3 ice  = vec3(0.36, 0.72, 1.00);',
    '  vec3 vio  = vec3(0.56, 0.30, 1.00);',
    '  vec3 rose = vec3(1.00, 0.24, 0.62);',
    '  vec3 c = mix(gold, ice, smoothstep(0.04, 0.42, rn));',
    '  c = mix(c, vio, smoothstep(0.36, 0.82, rn)*0.78);',
    '  c = mix(c, rose, smoothstep(0.70, 1.0, rn)*0.52);',
    '  float odd = mod(arm, 2.0);',
    '  c *= mix(vec3(1.0), vec3(0.72, 0.90, 1.30), odd*0.62);',
    '  c = mix(c, vec3(1.0, 0.93, 0.80), 1.0 - smoothstep(0.0, 0.22, rn));',
    '  float armBoost = 1.0 - fieldStar;',
    '  vColor = c * (0.42 + 0.78*aRand.z) * (0.52 + 0.68*armBoost) * (0.72 + 0.5*armBoost);',
    '  vTwinkle = 0.74 + 0.26*sin(uTime*(1.0 + aRand.z*2.2) + aRand.x*31.0);',
    '}'
  ].join('\n');

  var FRAG_GALAXY = [
    'precision __PREC__ float;',
    'varying vec3 vColor; varying float vTwinkle;',
    'void main(){',
    '  vec2 pc = gl_PointCoord - 0.5;',
    '  float d = length(pc) * 2.0;',
    '  if(d > 1.0) discard;',
    '  float glow = exp(-d*d*4.2);',
    '  float core = exp(-d*d*28.0);',
    '  vec3 c = vColor * vTwinkle * (glow*1.15 + core*2.4);',
    '  gl_FragColor = vec4(c, 1.0);',
    '}'
  ].join('\n');

  var FRAG_GALAXY_BG = [
    'precision __PREC__ float;',
    'varying vec2 vUv;',
    'uniform vec2 uRes; uniform float uTime; uniform float uAspect; uniform float uScroll;',
    'uniform vec2 uPointer; uniform vec2 uOrbit; uniform vec4 uBurst;',
    'mat2 rot(float a){ float c=cos(a), s=sin(a); return mat2(c,-s,s,c); }',
    'float hash21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }',
    'float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);',
    '  float a=hash21(i), b=hash21(i+vec2(1.0,0.0)), c=hash21(i+vec2(0.0,1.0)), d=hash21(i+vec2(1.0,1.0));',
    '  return mix(mix(a,b,f.x), mix(c,d,f.x), f.y); }',
    'float fbm(vec2 p){ float v=0.0, a=0.5; for(int i=0;i<5;i++){ v += a*vnoise(p); p=rot(0.75)*p*2.05 + 2.7; a*=0.5; } return v; }',
    'void main(){',
    '  vec2 uv = (vUv - 0.5) * vec2(uAspect, 1.0);',
    '  vec3 col = vec3(0.002, 0.003, 0.010);',
    '  vec2 p = rot(-uOrbit.x*0.35) * uv * (1.55 - 0.15*uScroll);',
    '  float n = fbm(p*1.25 + vec2(uTime*0.014, 0.0) + 1.7);',
    '  float n2 = fbm(p*2.4 - vec2(0.0, uTime*0.010) + 4.1);',
    '  float band = exp(-pow(abs(uv.y + 0.02) * 2.0, 1.4));',
    '  vec3 nebA = vec3(0.055, 0.14, 0.47);',
    '  vec3 nebB = vec3(0.42, 0.07, 0.40);',
    '  col += mix(nebA, nebB, smoothstep(0.32, 0.78, n)) * pow(n, 2.3) * 0.62 * band;',
    '  col += vec3(0.10, 0.30, 0.55) * pow(n2, 3.5) * 0.40 * exp(-length(uv)*1.2);',
    '  // galactic core haze',
    '  vec2 cc = uv*vec2(1.0, 1.45) + uPointer*0.015;',
    '  float d = length(cc);',
    '  col += vec3(1.0, 0.70, 0.36) * exp(-d*7.2) * 0.62;',
    '  col += vec3(0.45, 0.62, 1.0) * exp(-d*2.1) * 0.105;',
    '  col += vec3(0.95, 0.52, 0.30) * exp(-abs(uv.y)*9.0) * exp(-abs(uv.x)*2.2) * 0.12;',
    '  // faint dust stars',
    '  vec2 gp = uv * 38.0;',
    '  vec2 gid = floor(gp); vec2 gf = fract(gp) - 0.5;',
    '  float h = hash21(gid);',
    '  vec2 off = vec2(hash21(gid+3.1), hash21(gid+7.7)) - 0.5;',
    '  float st = exp(-dot(gf - off*0.55, gf - off*0.55)*120.0) * step(0.90, h);',
    '  col += vec3(0.72, 0.84, 1.0) * st * (0.35 + 0.35*sin(uTime*1.7 + h*40.0));',
    '  // burst flash',
    '  float age = uTime - uBurst.z;',
    '  if(age > 0.0 && age < 2.2){',
    '    vec2 bd = uv - uBurst.xy; bd.x *= uAspect;',
    '    float bl = length(bd);',
    '    float rw = age*0.75;',
    '    col += vec3(0.45,0.70,1.0) * exp(-pow((bl-rw)*10.0,2.0)) * exp(-age*1.6) * 0.28;',
    '    col += vec3(0.55,0.42,1.0) * exp(-age*6.0) * 0.22;',
    '  }',
    '  float vig = 1.0 - 0.34*smoothstep(0.45, 1.05, length(uv*vec2(0.82,1.0)));',
    '  col *= vig;',
    '  col += (hash21(gl_FragCoord.xy + uTime) - 0.5) * 0.010;',
    '  gl_FragColor = vec4(max(col, 0.0), 1.0);',
    '}'
  ].join('\n');

  var FRAG_PRISM = [
    'precision __PREC__ float;',
    'varying vec2 vUv;',
    'uniform vec2 uRes; uniform float uTime; uniform float uAspect;',
    'uniform vec2 uPointer; uniform vec2 uOrbit; uniform float uScroll; uniform vec4 uBurst;',
    'const float PI = 3.14159265359;',
    'mat2 rot(float a){ float c=cos(a), s=sin(a); return mat2(c,-s,s,c); }',
    'float hash21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }',
    'float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);',
    '  float a=hash21(i), b=hash21(i+vec2(1.0,0.0)), c=hash21(i+vec2(0.0,1.0)), d=hash21(i+vec2(1.0,1.0));',
    '  return mix(mix(a,b,f.x), mix(c,d,f.x), f.y); }',
    'float fbm(vec2 p){ float v=0.0, a=0.5; for(int i=0;i<4;i++){ v += a*vnoise(p); p=rot(0.7)*p*2.03 + 3.1; a*=0.5; } return v; }',
    'float sdRoundBox(vec3 p, vec3 b, float r){',
    '  vec3 q = abs(p) - b;',
    '  return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0) - r;',
    '}',
    'float mapPrism(vec3 p){',
    '  vec3 q = p;',
    '  q.y -= 0.10;',
    '  q.xz = rot(0.42 + sin(uTime*0.24)*0.38 + uOrbit.y*0.2) * q.xz;',
    '  q.xy = rot(-0.14 + sin(uTime*0.17)*0.04) * q.xy;',
    '  float d = sdRoundBox(q, vec3(0.54, 1.02, 0.26), 0.058);',
    '  return d;',
    '}',
    'vec3 calcNormalPrism(vec3 p){',
    '  vec2 e = vec2(0.0025, 0.0);',
    '  return normalize(vec3(',
    '    mapPrism(p+e.xyy)-mapPrism(p-e.xyy),',
    '    mapPrism(p+e.yxy)-mapPrism(p-e.yxy),',
    '    mapPrism(p+e.yyx)-mapPrism(p-e.yyx)));',
    '}',
    'vec3 envPrism(vec3 d){',
    '  d = normalize(d);',
    '  float h = d.y;',
    '  vec3 col = mix(vec3(0.014,0.018,0.038), vec3(0.16,0.23,0.38), smoothstep(-0.35, 0.82, h));',
    '  float pan = smoothstep(0.45, 0.95, sin(d.x*5.0 + d.y*1.5 + 0.4)*0.5 + 0.5);',
    '  col += vec3(0.90,0.96,1.0) * pan * smoothstep(-0.25, 0.9, h) * 1.10;',
    '  vec3 sun = normalize(vec3(0.36, 0.56, 0.74));',
    '  float s = max(dot(d, sun), 0.0);',
    '  col += vec3(1.0,0.78,0.48) * (pow(s, 220.0)*9.0 + pow(s, 11.0)*0.36);',
    '  col += vec3(1.0,0.18,0.60) * exp(-pow(d.x + 0.78, 2.0)*9.0) * smoothstep(-0.45, 0.72, h) * 1.55;',
    '  col += vec3(0.16,0.80,1.0) * exp(-pow(d.x - 0.72, 2.0)*9.0) * smoothstep(-0.45, 0.72, h) * 1.45;',
    '  col += vec3(0.90,0.42,0.18) * smoothstep(0.38, 0.98, -h) * 0.55;',
    '  float bands = 0.5 + 0.5*sin(d.y*23.0 + sin(d.x*5.0)*0.7);',
    '  col += vec3(0.58,0.80,1.0) * smoothstep(0.88, 1.0, bands) * 0.32 * smoothstep(-0.15, 0.6, h);',
    '  col += vec3(0.85,0.90,1.0) * smoothstep(0.86, 1.0, sin(d.x*3.3 + 0.8)*0.5+0.5) * 0.28;',
    '  // broad fill lights so refracted rays never read as flat dark glass',
    '  col += vec3(0.55,0.72,1.0) * smoothstep(0.10, 0.95, d.y) * 0.52;',
    '  col += vec3(0.95,0.86,0.78) * exp(-pow(d.x - 0.08, 2.0)*3.0) * exp(-pow(d.y - 0.22, 2.0)*4.0) * 0.62;',
    '  col += vec3(0.42,0.55,0.90) * smoothstep(0.0, 0.85, -h) * 0.46;',
    '  col += vec3(0.72,0.80,1.0) * exp(-pow(d.x + 0.25, 2.0)*12.0) * exp(-pow(d.y - 0.55, 2.0)*9.0) * 0.85;',
    '  return col;',
    '}',
    'vec3 refractLook(vec3 pos, vec3 n, vec3 rd){',
    '  vec3 r1 = refract(rd, n, 0.655);',
    '  if(dot(r1, r1) < 0.1) r1 = reflect(rd, n);',
    '  r1 = normalize(r1);',
    '  vec3 pin = pos + r1*0.035;',
    '  float tt = 0.0;',
    '  for(int j=0;j<20;j++){',
    '    float dd = mapPrism(pin + r1*tt);',
    '    if(dd > 0.006) break;',
    '    tt += max(0.03, -dd*0.85);',
    '    if(tt > 5.0) break;',
    '  }',
    '  vec3 pout = pin + r1*tt;',
    '  vec3 n2 = calcNormalPrism(pout);',
    '  vec3 r2 = refract(r1, -n2, 1.50);',
    '  if(dot(r2, r2) < 0.1) r2 = reflect(r1, -n2);',
    '  r2 = normalize(r2);',
    '  vec3 side = normalize(cross(n2, r2));',
    '  vec3 cR = envPrism(normalize(r2 + side*0.046));',
    '  vec3 cG = envPrism(r2);',
    '  vec3 cB = envPrism(normalize(r2 - side*0.046));',
    '  vec3 col = vec3(cR.r, cG.g, cB.b);',
    '  col *= vec3(1.02, 1.08, 1.15);',
    '  col += vec3(0.34, 0.62, 1.0) * 0.16 * exp(-tt*0.40);',
    '  col += vec3(0.86, 0.40, 0.96) * 0.08 * (0.5 + 0.5*sin(pout.y*6.0 + pout.x*4.0 + uTime*0.5));',
    '  return col;',
    '}',
    'void main(){',
    '  vec2 uv = (vUv - 0.5) * vec2(uAspect, 1.0);',
    '  float yaw = uOrbit.x;',
    '  float pitch = clamp(uOrbit.y, -0.65, 0.65);',
    '  float zcam = mix(8.35, 6.15, smoothstep(0.45, 1.55, uAspect)) - 0.45*uScroll;',
    '  vec3 ro = vec3(0.0, 0.24, zcam);',
    '  vec3 rd = normalize(vec3(uv * 1.0, -1.80));',
    '  ro.xz = rot(yaw)*ro.xz; ro.yz = rot(pitch)*ro.yz;',
    '  rd.xz = rot(yaw)*rd.xz; rd.yz = rot(pitch)*rd.yz;',
    '  // backdrop: volumetric shafts from upper left',
    '  vec3 bg = vec3(0.008, 0.012, 0.028);',
    '  vec2 lp = vec2(vUv.x*0.55 - 0.20, vUv.y*0.55 - 0.84);',
    '  float la = atan(lp.y, lp.x);',
    '  float lr = length(lp);',
    '  float shaft = fbm(vec2(la*3.4 + sin(uTime*0.08)*0.35 + 2.0, lr*1.6 - uTime*0.05));',
    '  shaft = smoothstep(0.52, 0.94, shaft) * exp(-lr*1.25);',
    '  bg += vec3(0.52, 0.67, 1.0) * shaft * 0.82;',
    '  bg += vec3(1.0, 0.48, 0.72) * exp(-lr*3.5) * 0.22;',
    '  // floating dust motes in the light shafts',
    '  vec2 gp = uv*22.0 + vec2(sin(uTime*0.15)*0.6, -uTime*0.04);',
    '  vec2 gid = floor(gp);',
    '  vec2 gf = fract(gp) - 0.5 - (vec2(hash21(gid+2.2), hash21(gid+8.4)) - 0.5)*0.6;',
    '  float hh = hash21(gid);',
    '  float mote = exp(-dot(gf, gf)*170.0) * step(0.90, hh);',
    '  bg += vec3(1.0, 0.84, 0.62) * mote * 0.32 * (0.55 + 0.45*sin(uTime*1.7 + hh*30.0));',
    '  vec2 sp = uv*1.8 + vec2(uTime*0.010, uTime*0.006);',
    '  float neb = fbm(sp + fbm(sp*1.3 + 4.0)*0.55);',
    '  bg += vec3(0.08,0.13,0.34) * pow(neb, 2.5) * 0.55 * exp(-length(uv)*0.8);',
    '  // march monolith',
    '  float t = 0.0;',
    '  bool hit = false;',
    '  for(int i=0;i<64;i++){',
    '    vec3 p = ro + rd*t;',
    '    float d = mapPrism(p);',
    '    if(d < 0.0014){ hit = true; break; }',
    '    t += d;',
    '    if(t > 13.0) break;',
    '  }',
    '  float planeY = -1.45;',
    '  float tFloor = 999.0;',
    '  if(rd.y < -0.001) tFloor = (planeY - ro.y) / rd.y;',
    '  bool hitFloor = (!hit || tFloor < t) && tFloor > 0.0 && tFloor < 24.0;',
    '  if(hit && (!hitFloor || t < tFloor)){',
    '    vec3 p = ro + rd*t;',
    '    vec3 n = calcNormalPrism(p);',
    '    vec3 v = -rd;',
    '    float ndv = clamp(dot(n, v), 0.0, 1.0);',
    '    float F = 0.04 + 0.96 * pow(1.0 - ndv, 5.0);',
    '    vec3 refl = envPrism(reflect(rd, n));',
    '    vec3 through = refractLook(p, n, rd);',
    '    vec3 col = mix(through, refl, clamp(F*1.05, 0.0, 1.0));',
    '    // inner light body + spectral bands',
    '    float band1 = 0.5 + 0.5*sin(p.y*6.5 + p.x*3.2 + uTime*0.55);',
    '    float band2 = 0.5 + 0.5*sin(p.y*3.1 - p.x*5.0 + uTime*0.35 + 1.4);',
    '    vec3 specA = mix(vec3(0.25,0.66,1.0), vec3(1.0,0.36,0.78), band2);',
    '    col += specA * pow(band1, 2.2) * 0.30;',
    '    col += vec3(0.85,0.90,1.0) * pow(band1, 8.0) * 0.35;',
    '    col += vec3(0.22,0.38,0.72) * ndv * 0.26;',
    '    col += vec3(0.72,0.36,0.92) * (0.5 + 0.5*sin(p.y*2.3 + uTime*0.4)) * 0.10;',
    '    float rbPhase = p.y*1.9 + p.x*1.25 + ndv*1.8 - uTime*0.12;',
    '    vec3 rainbow = 0.5 + 0.5*cos(6.2831*(rbPhase + vec3(0.0,0.33,0.67)));',
    '    col += rainbow * pow(0.5 + 0.5*sin(p.y*5.2 - p.x*2.7 + uTime*0.42), 4.0) * 0.16;',
    '    float rim = pow(1.0 - abs(ndv), 3.0);',
    '    vec3 irid = 0.5 + 0.5*cos(6.2831*(rim*1.25 + vec3(0.0,0.33,0.67)));',
    '    col += irid * rim * 0.95;',
    '    col += vec3(0.80,0.92,1.0) * pow(rim, 5.0) * 0.55;',
    '    vec3 L = normalize(vec3(-0.42, 0.82, 0.52));',
    '    float spec = pow(max(dot(reflect(-L, n), v), 0.0), 80.0);',
    '    col += vec3(1.0, 0.94, 0.84) * spec * 2.4;',
    '    // rim caustic shimmer inside edge',
    '    col += vec3(0.42, 0.74, 1.0) * rim * 0.26 * (0.7 + 0.3*sin(p.y*16.0 + uTime*1.4));',
    '    bg = col;',
    '  } else if(hitFloor){',
    '    vec3 pf = ro + rd*tFloor;',
    '    vec2 wp = pf.xz;',
    '    float tt = uTime*0.33;',
    '    float gx = cos(wp.x*2.2 + tt)*1.10 + cos((wp.x+wp.y)*5.0 + tt*1.3)*0.75 + cos(wp.x*7.0 - tt*0.6)*0.35;',
    '    float gz = cos(wp.y*3.1 - tt*0.8)*1.05 + cos((wp.x+wp.y)*5.0 + tt*1.3)*0.75 + cos(wp.y*6.0 + tt*0.5)*0.35;',
    '    vec3 nf = normalize(vec3(-gx*0.035, 1.0, -gz*0.035));',
    '    vec3 rf = reflect(rd, nf);',
    '    vec3 reflF = envPrism(rf);',
    '    float ff = 0.04 + 0.96*pow(1.0 - max(dot(-rd, nf), 0.0), 4.0);',
    '    vec3 deep = vec3(0.006, 0.010, 0.020);',
    '    vec3 fc = mix(deep, reflF*0.86, ff*0.85 + 0.20);',
    '    float dist = length(pf.xz);',
    '    float ca = abs(sin(pf.x*4.0 + sin(pf.z*3.0 + tt)*1.5 + tt)) * abs(sin(pf.z*4.4 + sin(pf.x*2.5 - tt)*1.3));',
    '    ca = pow(ca, 3.2);',
    '    float ca2 = abs(sin(pf.x*2.1 - pf.z*2.8 + tt*0.7 + sin(pf.z*4.0)*0.8));',
    '    ca2 = pow(ca2, 7.0);',
    '    vec3 caCol = mix(vec3(0.30,0.82,1.0), vec3(1.0,0.36,0.72), 0.5 + 0.5*sin(pf.x*1.6 + tt));',
    '    fc += caCol * ca * 9.5 * exp(-dist*0.42);',
    '    fc += vec3(1.0,0.72,0.42) * ca2 * 4.4 * exp(-dist*0.38);',
    '    // pool of light beneath monolith',
    '    fc += vec3(0.42,0.68,1.0) * exp(-dist*1.2) * 0.50;',
    '    fc += vec3(0.95,0.34,0.72) * exp(-dist*2.0) * 0.22;',
    '    float fogF = 1.0 - exp(-tFloor*0.052);',
    '    fc = mix(fc, vec3(0.012,0.018,0.038), fogF);',
    '    bg = fc;',
    '  }',
    '  // halo behind monolith + impulse flash',
    '  float age = uTime - uBurst.z;',
    '  if(age > 0.0 && age < 2.2){',
    '    bg += vec3(0.40, 0.62, 1.0) * exp(-age*4.6) * 0.22;',
    '  }',
    '  float vig = 1.0 - 0.34*smoothstep(0.42, 1.06, length(uv*vec2(0.82,1.0)));',
    '  bg *= vig;',
    '  bg = vec3(1.0) - exp(-max(bg, 0.0) * 1.12);',
    '  float lum = dot(bg, vec3(0.2126, 0.7152, 0.0722));',
    '  bg = mix(vec3(lum), bg, 1.14);',
    '  bg += (hash21(gl_FragCoord.xy + uTime) - 0.5) * 0.012;',
    '  gl_FragColor = vec4(clamp(bg, 0.0, 1.0), 1.0);',
    '}'
  ].join('\n');

  var FRAG_PORTAL = [
    'precision __PREC__ float;',
    'varying vec2 vUv;',
    'uniform vec2 uRes; uniform float uTime; uniform float uAspect;',
    'uniform vec2 uPointer; uniform vec2 uOrbit; uniform float uScroll; uniform vec4 uBurst; uniform float uPalette;',
    'const float PI = 3.14159265359;',
    'mat2 rot(float a){ float c=cos(a), s=sin(a); return mat2(c,-s,s,c); }',
    'float hash21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }',
    'float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);',
    '  float a=hash21(i), b=hash21(i+vec2(1.0,0.0)), c=hash21(i+vec2(0.0,1.0)), d=hash21(i+vec2(1.0,1.0));',
    '  return mix(mix(a,b,f.x), mix(c,d,f.x), f.y); }',
    'float fbm(vec2 p){ float v=0.0, a=0.5; for(int i=0;i<4;i++){ v += a*vnoise(p); p=rot(0.7)*p*2.03 + 3.1; a*=0.5; } return v; }',
    'vec3 palette(float id, float t){',
    '  t = clamp(t, 0.0, 1.0);',
    '  vec3 a, b, c;',
    '  if(id < 0.5){ a = vec3(0.04, 0.78, 1.00); b = vec3(1.00, 0.10, 0.62); c = vec3(0.42, 0.20, 1.00); }',
    '  else if(id < 1.5){ a = vec3(1.00, 0.58, 0.10); b = vec3(1.00, 0.10, 0.22); c = vec3(1.00, 0.36, 0.06); }',
    '  else if(id < 2.5){ a = vec3(0.05, 1.00, 0.58); b = vec3(0.58, 1.00, 0.12); c = vec3(0.04, 0.62, 0.86); }',
    '  else { a = vec3(0.18, 0.34, 1.00); b = vec3(1.00, 0.72, 0.30); c = vec3(0.50, 0.56, 1.00); }',
    '  vec3 col = mix(a, b, smoothstep(0.0, 0.60, t));',
    '  col = mix(col, c, smoothstep(0.58, 1.0, t)*0.58);',
    '  return col;',
    '}',
    'void main(){',
    '  vec2 uv = (vUv - 0.5) * vec2(uAspect, 1.0);',
    '  uv = rot(uOrbit.x*0.55 + uOrbit.y*0.22 + sin(uTime*0.07)*0.05) * uv;',
    '  float pAct = step(-3.0, uPointer.x);',
    '  uv -= vec2(uPointer.x, uPointer.y) * 0.036 * pAct;',
    '  uv *= 1.0 + 0.13*uScroll;',
    '  float r = length(uv);',
    '  float ang = atan(uv.y, uv.x);',
    '  float ageB = uTime - uBurst.z;',
    '  vec3 accentA = palette(uPalette, 0.10);',
    '  vec3 accentB = palette(uPalette, 0.86);',
    '  vec3 accentC = palette(uPalette, 0.50);',
    '  vec3 col = vec3(0.0015, 0.0020, 0.0065);',
    '  // deep nebula',
    '  vec2 sp = uv * (1.55 - 0.12*uScroll);',
    '  float neb = fbm(sp*1.3 + vec2(uTime*0.020, -uTime*0.015) + 2.4);',
    '  col += accentA * pow(neb, 3.0) * 0.050 * exp(-r*1.2);',
    '  col += accentB * pow(neb, 4.5) * 0.038 * exp(-r*1.6);',
    '  // distant aurora + fine spokes',
    '  float aur = fbm(vec2(ang*2.0 + uTime*0.06, log(r + 0.05)*2.0 - uTime*0.15));',
    '  col += accentC * smoothstep(0.52, 0.92, aur) * exp(-r*1.5) * 0.085;',
    '  float spiral = pow(0.5 + 0.5*sin(ang*2.0 + log(r + 0.04)*3.4 - uTime*0.28), 6.0);',
    '  col += accentA * spiral * exp(-r*3.4) * 0.11;',
    '  float spokes = pow(0.5 + 0.5*sin(ang*10.0 + uTime*0.35), 30.0);',
    '  col += accentB * spokes * exp(-r*2.0) * 0.17;',
    '  // infinite receding polygon portals',
    '  vec3 acc = vec3(0.0);',
    '  for(int i=0;i<12;i++){',
    '    float fi = float(i);',
    '    float phase = fract(fi/12.0 + uTime*0.072);',
    '    float R = 0.028 * exp(phase*4.55);',
    '    float rotA = fi*0.67 + uTime*(0.10 + mod(fi,2.0)*0.035);',
    '    float n = 4.0 + 2.0*mod(fi,3.0);',
    '    float seg = PI / n;',
    '    float aa = mod(ang + rotA + seg, 2.0*seg) - seg;',
    '    float d = r*cos(aa) - R*cos(seg);',
    '    float n2 = n + 2.0;',
    '    float seg2 = PI / n2;',
    '    float ab = mod(ang - rotA*1.7 + seg2, 2.0*seg2) - seg2;',
    '    float d2 = r*cos(ab) - R*0.64*cos(seg2);',
    '    float fade = smoothstep(0.07, 0.28, phase) * (1.0 - smoothstep(0.82, 1.0, phase));',
    '    float depth = 0.55 + 0.45*smoothstep(0.10, 0.70, phase);',
    '    vec3 rc = palette(uPalette, fract(fi*0.17 + phase*0.25));',
    '    rc = mix(rc*vec3(0.55, 0.65, 1.05), rc, smoothstep(0.12, 0.62, phase));',
    '    vec3 rc2 = palette(uPalette, fract(fi*0.17 + 0.55));',
    '    float e1 = exp(-abs(d)*82.0);',
    '    float e2 = exp(-abs(d)*27.0);',
    '    float e3 = exp(-abs(d)*7.0);',
    '    float es1 = exp(-abs(d - 0.0035)*92.0);',
    '    float es2 = exp(-abs(d + 0.0035)*92.0);',
    '    float f1 = exp(-abs(d2)*64.0);',
    '    float f2 = exp(-abs(d2)*21.0);',
    '    acc += (rc*e1*1.15 + accentA*es1*0.26 + accentB*es2*0.26) * fade * depth;',
    '    acc += rc * (e2*0.18 + e3*0.012) * fade * depth;',
    '    acc += rc2 * (f1*0.52 + f2*0.105) * fade * depth * 0.66;',
    '    float fill = smoothstep(-0.07, 0.0, d) * (1.0 - smoothstep(0.0, 0.04, d));',
    '    acc += rc * fill * fade * 0.026;',
    '    float vtx = abs(fract((ang + rotA)/(2.0*seg) + 0.5) - 0.5);',
    '    acc += rc * exp(-vtx*vtx*1100.0) * exp(-abs(d)*80.0) * fade * 0.95;',
    '  }',
    '  col += acc;',
    '  // star dust',
    '  vec2 gp = uv*13.0;',
    '  vec2 gid = floor(gp);',
    '  vec2 gf = fract(gp) - 0.5 - (vec2(hash21(gid+1.3), hash21(gid+5.7)) - 0.5)*0.55;',
    '  float h = hash21(gid);',
    '  float star = exp(-dot(gf, gf)*190.0) * step(0.88, h);',
    '  col += vec3(0.78, 0.88, 1.0) * star * 0.34 * (0.55 + 0.45*sin(uTime*2.0 + h*33.0));',
    '  // dark event horizon at the vanishing point keeps the core deep and spectral',
    '  col *= mix(0.045, 1.0, smoothstep(0.030, 0.125, r));',
    '  // singularity core + lens flare cross',
    '  col += vec3(0.86, 0.95, 1.0) * exp(-r*r*700.0) * 0.92;',
    '  col += accentA * exp(-r*38.0) * 0.44;',
    '  col += accentB * exp(-abs(r - 0.058)*70.0) * 0.24;',
    '  float flare = (exp(-abs(uv.y)*190.0)*exp(-abs(uv.x)*5.0) + exp(-abs(uv.x)*190.0)*exp(-abs(uv.y)*5.0));',
    '  col += mix(vec3(1.0), accentA, 0.55) * flare * 0.26;',
    '  // click shockwave',
    '  if(ageB >= 0.0 && ageB < 4.2){',
    '    float rw = ageB*0.90;',
    '    float ring = exp(-pow((r - rw)*30.0, 2.0));',
    '    float ring2 = exp(-pow((r - rw*0.72)*20.0, 2.0)) * 0.35;',
    '    col += mix(vec3(1.0), accentA, 0.42) * (ring*1.6 + ring2) * exp(-ageB*1.35);',
    '    col += accentB * exp(-abs(r - rw)*3.6) * 0.07 * exp(-ageB*1.5);',
    '  }',
    '  float vig = 1.0 - 0.52*smoothstep(0.35, 1.08, r);',
    '  col *= vig;',
    '  // filmic compression + extra saturation so glows stay spectral',
    '  col = vec3(1.0) - exp(-max(col, 0.0) * 1.22);',
    '  float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));',
    '  col = mix(vec3(lum), col, 1.32);',
    '  col = pow(max(col, 0.0), vec3(0.94));',
    '  col += (hash21(gl_FragCoord.xy + uTime) - 0.5) * 0.012;',
    '  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);',
    '}',
  ].join('\n');

  /* =====================================================================
     WebGL boot
     ===================================================================== */

  function initWebGL() {
    var opts = { antialias: false, alpha: false, depth: false, stencil: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' };
    var gl = null;
    try { gl = canvas.getContext('webgl', opts) || canvas.getContext('experimental-webgl', opts); } catch (e) { gl = null; }
    if (!gl) return false;
    state.gl = gl;

    var hp = gl.getShaderPrecisionFormat && gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT);
    var precision = (hp && hp.precision > 0) ? 'highp' : 'mediump';

    function compile(type, src) {
      var sh = gl.createShader(type);
      gl.shaderSource(sh, src.replace(/__PREC__/g, precision));
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        var log = gl.getShaderInfoLog(sh);
        throw new Error('Shader compile failed: ' + log);
      }
      return sh;
    }

    function program(vsrc, fsrc, name) {
      var v = compile(gl.VERTEX_SHADER, vsrc);
      var f = compile(gl.FRAGMENT_SHADER, fsrc);
      var p = gl.createProgram();
      gl.attachShader(p, v);
      gl.attachShader(p, f);
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
        throw new Error('Program link failed (' + name + '): ' + gl.getProgramInfoLog(p));
      }
      gl.deleteShader(v);
      gl.deleteShader(f);
      var uniforms = {};
      var count = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
      for (var i = 0; i < count; i++) {
        var info = gl.getActiveUniform(p, i);
        if (info) uniforms[info.name] = gl.getUniformLocation(p, info.name);
      }
      var attribs = {};
      var ac = gl.getProgramParameter(p, gl.ACTIVE_ATTRIBUTES);
      for (var j = 0; j < ac; j++) {
        var ai = gl.getActiveAttrib(p, j);
        if (ai) attribs[ai.name] = gl.getAttribLocation(p, ai.name);
      }
      return { program: p, u: uniforms, a: attribs, name: name };
    }

    try {
      state.programs.liquid = program(VERT_QUAD, FRAG_LIQUID, 'liquid');
      state.programs.galaxyBg = program(VERT_QUAD, FRAG_GALAXY_BG, 'galaxyBg');
      state.programs.galaxy = program(VERT_GALAXY, FRAG_GALAXY, 'galaxy');
      state.programs.prism = program(VERT_QUAD, FRAG_PRISM, 'prism');
      state.programs.portal = program(VERT_QUAD, FRAG_PORTAL, 'portal');
    } catch (err) {
      if (window.console && console.warn) console.warn(String(err.message || err));
      state.gl = null;
      return false;
    }

    // fullscreen triangle
    var quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    state.buffers.quad = quad;

    buildGalaxy(gl);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.clearColor(0.015, 0.017, 0.03, 1);
    return true;
  }

  function buildGalaxy(gl) {
    var mobile = isNarrow || (coarseQuery && coarseQuery.matches);
    var count = mobile ? 19000 : (reducedMotion ? 30000 : 56000);
    state.galaxyCount = count;
    var seeds = new Float32Array(count * 3);
    var rands = new Float32Array(count * 3);
    // deterministic PRNG
    var s = 1337;
    function rnd() { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }
    for (var i = 0; i < count; i++) {
      // radius: bias toward center but keep outer halo
      var rr = Math.pow(rnd(), 1.42);
      seeds[i * 3] = rr;
      seeds[i * 3 + 1] = rnd();
      seeds[i * 3 + 2] = rnd();
      rands[i * 3] = rnd();
      rands[i * 3 + 1] = rnd();
      rands[i * 3 + 2] = rnd();
    }
    var sb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, sb);
    gl.bufferData(gl.ARRAY_BUFFER, seeds, gl.STATIC_DRAW);
    var rb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, rb);
    gl.bufferData(gl.ARRAY_BUFFER, rands, gl.STATIC_DRAW);
    state.buffers.seeds = sb;
    state.buffers.rands = rb;
  }

  /* =====================================================================
     Resize and render
     ===================================================================== */

  function resize() {
    state.width = Math.max(1, window.innerWidth);
    state.height = Math.max(1, window.innerHeight);
    state.aspect = state.width / state.height;
    if (!state.gl) return;
    var dpr = Math.min(window.devicePixelRatio || 1, state.dprCap) * state.resolutionScale;
    var w = Math.max(2, Math.round(state.width * dpr));
    var h = Math.max(2, Math.round(state.height * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
  }

  function getUniforms(prog) {
    var gl = state.gl;
    var u = prog.u;
    if (u.uRes) gl.uniform2f(u.uRes, canvas.width, canvas.height);
    if (u.uTime) gl.uniform1f(u.uTime, state.time);
    if (u.uAspect) gl.uniform1f(u.uAspect, state.aspect);
    if (u.uPointer) {
      if (prog.name === 'galaxy') gl.uniform3f(u.uPointer, state.pointer.nx, state.pointer.ny, state.pointer.active);
      else gl.uniform2f(u.uPointer, state.pointer.x, state.pointer.y);
    }
    if (u.uOrbit) gl.uniform2f(u.uOrbit, state.orbit.x, state.orbit.y);
    if (u.uScroll) gl.uniform1f(u.uScroll, state.scroll);
    if (u.uBurst) gl.uniform4f(u.uBurst, state.burst.x, state.burst.y, state.burst.start, state.burst.energy);
    if (u.uPalette) gl.uniform1f(u.uPalette, state.palette);
    if (u.uDpr) gl.uniform1f(u.uDpr, canvas.width / Math.max(1, state.width));
  }

  function drawQuad(prog) {
    var gl = state.gl;
    gl.useProgram(prog.program);
    getUniforms(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, state.buffers.quad);
    if (prog.a.aPos !== undefined && prog.a.aPos >= 0) {
      gl.enableVertexAttribArray(prog.a.aPos);
      gl.vertexAttribPointer(prog.a.aPos, 2, gl.FLOAT, false, 0, 0);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function drawGalaxy(prog) {
    var gl = state.gl;
    gl.useProgram(prog.program);
    getUniforms(prog);
    var aSeed = prog.a.aSeed;
    var aRand = prog.a.aRand;
    if (aSeed !== undefined && aSeed >= 0) {
      gl.bindBuffer(gl.ARRAY_BUFFER, state.buffers.seeds);
      gl.enableVertexAttribArray(aSeed);
      gl.vertexAttribPointer(aSeed, 3, gl.FLOAT, false, 0, 0);
    }
    if (aRand !== undefined && aRand >= 0) {
      gl.bindBuffer(gl.ARRAY_BUFFER, state.buffers.rands);
      gl.enableVertexAttribArray(aRand);
      gl.vertexAttribPointer(aRand, 3, gl.FLOAT, false, 0, 0);
    }
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.drawArrays(gl.POINTS, 0, state.galaxyCount);
    gl.disable(gl.BLEND);
  }

  function render() {
    var gl = state.gl;
    if (!gl) return;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT);
    var p;
    if (state.scene === 0) {
      p = state.programs.liquid;
      drawQuad(p);
    } else if (state.scene === 1) {
      p = state.programs.galaxyBg;
      drawQuad(p);
      drawGalaxy(state.programs.galaxy);
    } else if (state.scene === 2) {
      p = state.programs.prism;
      drawQuad(p);
    } else {
      p = state.programs.portal;
      drawQuad(p);
    }
  }

  /* =====================================================================
     Animation loop
     ===================================================================== */

  var frameCounter = 0;
  var slowWindows = 0;

  function tick(now) {
    if (!state.running) return;
    if (!state.lastFrame) state.lastFrame = now;
    var dt = Math.min(0.05, (now - state.lastFrame) / 1000);
    state.lastFrame = now;
    var motion = reducedMotion ? 0.3 : 1.0;
    state.time += dt * motion;

    // smooth pointer
    var pk = 1 - Math.pow(0.001, dt);
    if (state.pointer.active) {
      state.pointer.x += (state.pointer.tx - state.pointer.x) * pk;
      state.pointer.y += (state.pointer.ty - state.pointer.y) * pk;
    } else {
      // return pointer-influence gently when pointer leaves
      state.pointer.x += (-20 - state.pointer.x) * pk * 0.4;
      state.pointer.y += (-20 - state.pointer.y) * pk * 0.4;
    }
    state.orbit.x += (state.orbit.tx - state.orbit.x) * pk;
    state.orbit.y += (state.orbit.ty - state.orbit.y) * pk;
    state.scroll += (state.scrollTarget - state.scroll) * pk;

    render();

    // adaptive quality: only after sustained low FPS
    frameCounter++;
    if (frameCounter >= 90) {
      var elapsed = (now - state._fpsMark) / 1000;
      if (state._fpsMark && elapsed > 0.1) {
        var fps = frameCounter / elapsed;
        if (fps < 34 && state.resolutionScale > 0.62) {
          slowWindows++;
          if (slowWindows >= 2) {
            state.resolutionScale = Math.max(0.62, state.resolutionScale * 0.8);
            slowWindows = 0;
            resize();
          }
        } else {
          slowWindows = 0;
        }
      }
      state._fpsMark = now;
      frameCounter = 0;
    }

    requestAnimationFrame(tick);
  }

  /* =====================================================================
     Audio — procedural drone, no files
     ===================================================================== */

  var audio = {
    ctx: null,
    master: null,
    wet: null,
    droneGain: null,
    oscs: [],
    enabled: false,
    built: false,
    bellTimer: 0,

    build: function () {
      if (this.built) return true;
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      try {
        var ctx = new AC();
        this.ctx = ctx;
        var master = ctx.createGain();
        master.gain.value = 0.0001;
        master.connect(ctx.destination);
        this.master = master;

        // lush convolution reverb from generated noise impulse
        var len = Math.floor(ctx.sampleRate * 3.4);
        var ir = ctx.createBuffer(2, len, ctx.sampleRate);
        for (var ch = 0; ch < 2; ch++) {
          var data = ir.getChannelData(ch);
          for (var i = 0; i < len; i++) {
            var d = i / len;
            data[i] = (Math.random() * 2 - 1) * Math.pow(1 - d, 2.8) * (1 - Math.exp(-i / 220));
          }
        }
        var conv = ctx.createConvolver();
        conv.buffer = ir;
        var wet = ctx.createGain();
        wet.gain.value = 0.55;
        wet.connect(conv);
        conv.connect(master);
        this.wet = wet;

        // drone bus
        var droneGain = ctx.createGain();
        droneGain.gain.value = 0.0;
        var filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 520;
        filter.Q.value = 0.7;
        droneGain.connect(filter);
        filter.connect(master);
        filter.connect(wet);
        this.droneGain = droneGain;

        // slow filter LFO
        var lfo = ctx.createOscillator();
        lfo.frequency.value = 0.055;
        var lfoGain = ctx.createGain();
        lfoGain.gain.value = 210;
        lfo.connect(lfoGain);
        lfoGain.connect(filter.frequency);
        lfo.start();

        // low detuned pads
        var freqs = [55, 82.41, 110, 164.81, 220.0];
        var types = ['sine', 'triangle', 'sine', 'sine', 'sine'];
        var gains = [0.20, 0.085, 0.11, 0.032, 0.018];
        for (var k = 0; k < freqs.length; k++) {
          var o = ctx.createOscillator();
          o.type = types[k];
          o.frequency.value = freqs[k];
          o.detune.value = (k % 2 ? -1 : 1) * (4 + k * 1.5);
          var g = ctx.createGain();
          g.gain.value = gains[k];
          o.connect(g);
          g.connect(droneGain);
          // gentle amplitude shimmer
          var fl = ctx.createOscillator();
          fl.frequency.value = 0.04 + k * 0.021;
          var fg = ctx.createGain();
          fg.gain.value = gains[k] * 0.35;
          fl.connect(fg);
          fg.connect(g.gain);
          fl.start();
          o.start();
          this.oscs.push(o);
        }
        // airy high shimmer
        var air = ctx.createOscillator();
        air.type = 'sine';
        air.frequency.value = 659.25;
        var ag = ctx.createGain();
        ag.gain.value = 0.006;
        air.connect(ag);
        ag.connect(wet);
        air.start();
        this.oscs.push(air);

        this.built = true;
        return true;
      } catch (e) {
        return false;
      }
    },

    enable: function () {
      if (!this.build()) return false;
      var ctx = this.ctx;
      if (ctx.state === 'suspended') { try { ctx.resume(); } catch (e) {} }
      var now = ctx.currentTime;
      this.enabled = true;
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setValueAtTime(Math.max(0.0001, this.master.gain.value), now);
      this.master.gain.exponentialRampToValueAtTime(0.72, now + 1.6);
      this.droneGain.gain.cancelScheduledValues(now);
      this.droneGain.gain.setValueAtTime(Math.max(0.0001, this.droneGain.gain.value), now);
      this.droneGain.gain.exponentialRampToValueAtTime(0.85, now + 2.2);
      this.chime([220, 329.63, 440], 0.05, 2.8);
      return true;
    },

    disable: function () {
      if (!this.built) return;
      this.enabled = false;
      var now = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setValueAtTime(Math.max(0.0001, this.master.gain.value), now);
      this.master.gain.exponentialRampToValueAtTime(0.0001, now + 0.7);
    },

    chime: function (freqs, vol, duration, delay) {
      if (!this.built || !this.enabled) return;
      var ctx = this.ctx;
      if (ctx.state === 'suspended') return;
      var now = ctx.currentTime + (delay || 0);
      var out = ctx.createGain();
      out.gain.value = 0.0;
      out.connect(this.master);
      out.connect(this.wet);
      for (var i = 0; i < freqs.length; i++) {
        var o = ctx.createOscillator();
        o.type = i === 0 ? 'sine' : 'triangle';
        o.frequency.value = freqs[i];
        o.detune.value = (i - 1) * 3;
        var g = ctx.createGain();
        g.gain.value = 0;
        g.gain.setValueAtTime(0, now);
        g.gain.linearRampToValueAtTime(vol / (i + 1), now + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, now + duration * (1 + i * 0.18));
        o.connect(g);
        g.connect(out);
        o.start(now);
        o.stop(now + duration * 1.9);
      }
      out.gain.setValueAtTime(1.0, now);
      setTimeout(function () { try { out.disconnect(); } catch (e) {} }, (duration * 2.2 + 0.2) * 1000);
    },

    whoosh: function (dir) {
      if (!this.built || !this.enabled) return;
      var ctx = this.ctx;
      if (ctx.state === 'suspended') return;
      var now = ctx.currentTime;
      var len = Math.floor(ctx.sampleRate * 1.2);
      var buf = ctx.createBuffer(1, len, ctx.sampleRate);
      var d = buf.getChannelData(0);
      for (var i = 0; i < len; i++) {
        var t = i / len;
        d[i] = (Math.random() * 2 - 1) * Math.sin(Math.PI * t);
      }
      var src = ctx.createBufferSource();
      src.buffer = buf;
      var bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 1.4;
      bp.frequency.setValueAtTime(dir > 0 ? 320 : 1150, now);
      bp.frequency.exponentialRampToValueAtTime(dir > 0 ? 1400 : 300, now + 0.65);
      var g = ctx.createGain();
      g.gain.value = 0;
      g.gain.linearRampToValueAtTime(0.16, now + 0.08);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.95);
      src.connect(bp);
      bp.connect(g);
      g.connect(this.wet);
      g.connect(this.master);
      src.start(now);
      src.stop(now + 1.05);
    },

    burst: function (scene) {
      if (!this.enabled) return;
      var chords = [
        [146.83, 220.0, 329.63],
        [196.0, 293.66, 440.0],
        [174.61, 261.63, 392.0],
        [130.81, 196.0, 311.13]
      ];
      this.chime(chords[scene % chords.length], 0.12, 2.0);
      this.chime([880, 1318.5], 0.028, 1.1, 0.05);
    },

    enter: function (dir) {
      if (!this.enabled) return;
      this.whoosh(dir);
      this.chime([dir > 0 ? 293.66 : 220.0, dir > 0 ? 440.0 : 329.63], 0.045, 1.6, 0.06);
    }
  };

  /* =====================================================================
     Interaction / UI
     ===================================================================== */

  function setScene(index, fromUser) {
    index = ((index % SCENES.length) + SCENES.length) % SCENES.length;
    if (index === state.scene) return;
    var dir = index > state.scene ? 1 : -1;
    var prev = state.scene;
    state.scene = index;
    state.orbit.tx = 0;
    state.orbit.ty = 0;
    state.scrollTarget = 0;
    updateUI();
    if (!state.fallback) {
      body.classList.add('switching');
      window.setTimeout(function () {
        state.lastFrame = 0;
      }, 80);
      window.setTimeout(function () {
        body.classList.remove('switching');
      }, 230);
    }
    if (fromUser) {
      audio.enter(dir);
      if (state.fallback) {
        var art = document.querySelector('.fallback-art');
        if (art) art.style.filter = 'hue-rotate(' + (index * 28) + 'deg)';
      }
    }
  }

  function updateUI() {
    var s = SCENES[state.scene];
    if (ui.metaIndex) ui.metaIndex.textContent = s.num;
    if (ui.metaName) ui.metaName.textContent = s.name;
    ui.sceneBtns.forEach(function (b) {
      var active = Number(b.dataset.scene) === state.scene;
      b.classList.toggle('is-active', active);
      if (active) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
    });
    body.dataset.scene = String(state.scene);
  }

  function triggerBurst(clientX, clientY) {
    var w = state.width, h = state.height;
    var ndcX = 0, ndcY = 0;
    if (typeof clientX === 'number' && typeof clientY === 'number') {
      ndcX = (clientX / w) * 2 - 1;
      ndcY = 1 - (clientY / h) * 2;
    } else if (state.pointer.active) {
      ndcX = state.pointer.nx;
      ndcY = state.pointer.ny;
    }
    state.burst.x = ndcX;
    state.burst.y = ndcY;
    state.burst.start = state.time;
    state.burst.energy = 1;
    if (state.scene === 3) {
      state.palette = (state.palette + 1) % 4;
    }
    audio.burst(state.scene);
  }

  function resetView() {
    state.orbit.tx = 0;
    state.orbit.ty = 0;
    state.scrollTarget = 0;
  }

  function updatePointerFromEvent(e) {
    var w = state.width, h = state.height;
    var cx = Math.max(0, Math.min(w, e.clientX));
    var cy = Math.max(0, Math.min(h, e.clientY));
    var nx = (cx / w) * 2 - 1;
    var ny = 1 - (cy / h) * 2;
    state.pointer.nx = nx;
    state.pointer.ny = ny;
    state.pointer.tx = nx * state.aspect;
    state.pointer.ty = ny;
    state.pointer.tActive = 1;
    if (!state.pointer.active) {
      state.pointer.active = 1;
      state.pointer.x = state.pointer.tx;
      state.pointer.y = state.pointer.ty;
    }
  }

  function onPointerDown(e) {
    if (e.target !== canvas) return;
    updatePointerFromEvent(e);
    state.dragging = true;
    state.dragId = e.pointerId;
    state.dragStartX = state.dragLastX = e.clientX;
    state.dragStartY = state.dragLastY = e.clientY;
    state.dragMoved = 0;
    body.classList.add('is-dragging');
    try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
    quietHint();
  }

  function onPointerMove(e) {
    if (e.target === canvas || state.dragging) updatePointerFromEvent(e);
    if (!state.dragging) return;
    if (state.dragId !== null && e.pointerId !== state.dragId) return;
    var dx = e.clientX - state.dragLastX;
    var dy = e.clientY - state.dragLastY;
    state.dragLastX = e.clientX;
    state.dragLastY = e.clientY;
    state.dragMoved += Math.abs(dx) + Math.abs(dy);
    if (state.dragMoved > 4) {
      state.orbit.tx += dx * 0.0052;
      state.orbit.ty = Math.max(-1.1, Math.min(1.1, state.orbit.ty + dy * 0.0042));
    }
  }

  function onPointerUp(e) {
    if (!state.dragging) return;
    if (state.dragId !== null && e.pointerId !== state.dragId) return;
    state.dragging = false;
    state.dragId = null;
    body.classList.remove('is-dragging');
    try { canvas.releasePointerCapture(e.pointerId); } catch (err) {}
    if (state.dragMoved < 8) {
      triggerBurst(e.clientX, e.clientY);
    }
    if (e.pointerType === 'touch') {
      state.pointer.tActive = 0;
      state.pointer.active = 0;
    }
  }

  function onPointerLeave(e) {
    if (state.dragging) return;
    if (e.pointerType === 'mouse') {
      state.pointer.tActive = 0;
      state.pointer.active = 0;
    }
  }

  function quietHint() {
    if (state.hintQuiet) return;
    state.hintQuiet = true;
    if (ui.hint) ui.hint.classList.add('is-quiet');
  }

  function bindEvents() {
    window.addEventListener('resize', resize, { passive: true });
    window.addEventListener('orientationchange', function () { setTimeout(resize, 120); });

    ui.sceneBtns.forEach(function (b) {
      b.addEventListener('click', function () {
        setScene(Number(b.dataset.scene), true);
        quietHint();
      });
    });

    if (ui.impulse) {
      ui.impulse.addEventListener('click', function () {
        triggerBurst();
        ui.impulse.classList.remove('is-fired');
        void ui.impulse.offsetWidth;
        ui.impulse.classList.add('is-fired');
        quietHint();
      });
      ui.impulse.addEventListener('animationend', function () { ui.impulse.classList.remove('is-fired'); });
    }

    if (ui.soundBtn) {
      ui.soundBtn.addEventListener('click', function () {
        var next = !audio.enabled;
        if (next) {
          var ok = audio.enable();
          if (!ok) return;
          audio.enabled = true;
        } else {
          audio.disable();
          audio.enabled = false;
        }
        ui.soundBtn.classList.toggle('on', audio.enabled);
        ui.soundBtn.setAttribute('aria-pressed', audio.enabled ? 'true' : 'false');
        if (ui.soundLabel) ui.soundLabel.textContent = audio.enabled ? 'SOUND ON' : 'SOUND OFF';
        quietHint();
      });
    }

    canvas.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerup', onPointerUp, { passive: true });
    window.addEventListener('pointercancel', onPointerUp, { passive: true });
    canvas.addEventListener('pointerleave', onPointerLeave);

    canvas.addEventListener('wheel', function (e) {
      e.preventDefault();
      state.scrollTarget = Math.max(0, Math.min(1.5, state.scrollTarget + e.deltaY * 0.0011));
      quietHint();
    }, { passive: false });

    canvas.addEventListener('dblclick', function (e) {
      e.preventDefault();
      resetView();
    });

    window.addEventListener('keydown', function (e) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key >= '1' && e.key <= '4') { setScene(Number(e.key) - 1, true); quietHint(); }
      else if (e.key === 'ArrowRight') { setScene(state.scene + 1, true); quietHint(); }
      else if (e.key === 'ArrowLeft') { setScene(state.scene - 1, true); quietHint(); }
      else if (e.key === ' ' || e.code === 'Space') { e.preventDefault(); triggerBurst(); quietHint(); }
      else if (e.key === 'r' || e.key === 'R') { resetView(); }
      else if (e.key === 'm' || e.key === 'M') { if (ui.soundBtn) ui.soundBtn.click(); }
    });

    document.addEventListener('visibilitychange', function () {
      if (document.hidden) {
        state.running = false;
        if (audio.ctx && audio.ctx.state === 'running') { try { audio.ctx.suspend(); } catch (err) {} }
      } else {
        state.running = true;
        state.lastFrame = 0;
        state._fpsMark = 0;
        frameCounter = 0;
        if (audio.enabled && audio.ctx && audio.ctx.state === 'suspended') { try { audio.ctx.resume(); } catch (err) {} }
        requestAnimationFrame(tick);
      }
    });

    // Give the hint a quiet retirement after a while
    window.setTimeout(function () { quietHint(); }, 12000);
  }

  function boot() {
    resize();
    state.pointer.x = -20; state.pointer.y = -20;
    var ok = initWebGL();
    if (!ok) {
      state.fallback = true;
      body.classList.add('no-webgl');
      // graceful static/pointer fallback
      canvas.style.display = 'none';
    } else {
      resize();
    }
    bindEvents();
    updateUI();

    // reveal after first frames (and force WebGL to actually draw once)
    var revealed = false;
    function reveal() {
      if (revealed) return;
      revealed = true;
      body.classList.remove('loading');
      body.classList.add('loaded');
    }
    if (ok) {
      requestAnimationFrame(function (now) {
        state.lastFrame = now;
        state._fpsMark = now;
        render();
        requestAnimationFrame(function () { reveal(); tick(performance.now()); });
      });
    } else {
      // simple CSS fallback interaction
      window.setTimeout(reveal, 220);
      window.addEventListener('pointermove', function (e) {
        var nx = (e.clientX / state.width) * 2 - 1;
        var ny = 1 - (e.clientY / state.height) * 2;
        document.documentElement.style.setProperty('--px', (nx * 18).toFixed(1) + 'px');
        document.documentElement.style.setProperty('--py', (ny * 18).toFixed(1) + 'px');
      }, { passive: true });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
