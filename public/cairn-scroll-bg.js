/*!
 * CAIRN · scroll-driven WebGL2 background
 * ------------------------------------------------------------------
 * One fixed canvas, ~40k GPU particles, six procedural "scenes" that
 * morph into each other as you scroll. Each scene is one beat of the
 * Cairn story:
 *
 *   0  Chatter    – raw agent chatter spiralling into one memory core
 *   1  Topology   – agents orbiting a shared core, packets flowing in
 *   2  Redaction  – log lines; a scanner redacts secrets, stamps the rest
 *   3  Scopes     – nested project / team / org cubes, private stone inside
 *   4  17 Tools   – 17 falling streams, one per MCP tool
 *   5  Cairn      – stones drop in one by one and the trail marker is lit
 *
 * Usage (any site, no dependencies):
 *   <script src="cairn-scroll-bg.js" data-auto><\/script>
 *   // or:  const bg = CairnBG.init({ ...options });  bg.destroy();
 *
 * Optional: tag sections with data-cairn-scene="0..5" to pin a scene to
 * a section. Without tags the scenes are spread evenly over the page.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.CairnBG = api;
  var s = typeof document !== 'undefined' && document.currentScript;
  if (s && s.hasAttribute('data-auto')) {
    var go = function () { api.init(); };
    document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', go) : go();
  }
})(typeof window !== 'undefined' ? window : this, function () {
  'use strict';

  /* ───────────────────────── options ───────────────────────── */
  var DEFAULTS = {
    count: 42000,                  // max particles (auto-scaled on slow GPUs)
    minCount: 8000,
    tint: [0.80, 0.85, 0.97],      // dust colour (0..1 rgb)
    accent: [1.0, 0.70, 0.36],     // ember colour
    intensity: 1.0,
    dpr: 1.75,                     // max device-pixel-ratio
    zIndex: -1,                    // -1 = behind page content
    blend: 'normal',               // use 'screen' with zIndex 0 if your wrapper has an opaque bg
    sections: '[data-cairn-scene]',
    grain: true,
    aura: true,
    mouse: true,
    rail: false,                   // little "trail marker" dots on the right edge
    seed: 7
  };

  var SCENES = [
    { name: 'Chatter',   off: [ 0.95,  0.00, 0], scale: 0.78, focus: 3.3, aura: [68, 46, [255,176,92], 0.10] },
    { name: 'Topology',  off: [ 0.35,  0.00, 0], scale: 1.00, focus: 3.2, aura: [52, 50, [170,190,255], 0.07] },
    { name: 'Redaction', off: [ 0.20,  0.00, 0], scale: 0.80, focus: 3.2, aura: [60, 50, [255,176,92], 0.05] },
    { name: 'Scopes',    off: [ 0.55,  0.00, 0], scale: 0.92, focus: 3.2, aura: [58, 50, [170,190,255], 0.07] },
    { name: '17 Tools',  off: [ 0.00,  0.00, 0], scale: 0.92, focus: 3.4, aura: [50, 50, [170,190,255], 0.04] },
    { name: 'Cairn',     off: [ 0.00, -0.25, 0], scale: 0.62, focus: 3.2, aura: [50, 58, [255,176,92], 0.15] }
  ];
  var N = SCENES.length;

  /* stacked stones for the finale: rx, ry, rz, cx, cz, tilt */
  var STONES = [
    [0.82, 0.30, 0.66,  0.00,  0.00,  0.04],
    [0.50, 0.30, 0.44,  0.15, -0.03, -0.16],
    [0.62, 0.21, 0.50, -0.13,  0.05,  0.12],
    [0.34, 0.26, 0.33,  0.10,  0.00, -0.22],
    [0.46, 0.16, 0.36, -0.09, -0.04,  0.15],
    [0.25, 0.20, 0.23,  0.07,  0.03, -0.12],
    [0.30, 0.12, 0.23, -0.04,  0.00,  0.10],
    [0.15, 0.12, 0.14,  0.02,  0.00,  0.00]
  ];

  /* ───────────────────────── shaders ───────────────────────── */
  var VERT = [
'#version 300 es',
'precision highp float; precision highp int;',
'layout(location=0) in vec2 aCorner;',
'layout(location=1) in vec4 aSeed;',
'layout(location=2) in vec4 aSeed2;',
'uniform float uTime, uMix, uAspect, uTan, uCamZ, uFocus, uAperture, uSizeBase, uDpr, uVel;',
'uniform float uPulse, uYaw, uPitch, uIntensity, uMouseOn;',
'uniform vec2 uRes, uMouse;',
'uniform vec4 uRipple;',
'uniform int uSceneA, uSceneB;',
'uniform vec4 uSceneOff[6];',
'uniform vec4 uStoneC[8];',
'uniform vec4 uStoneR[8];',
'uniform float uStoneCdf[8];',
'uniform vec3 uTint, uAccent;',
'out vec2 vUV; out vec3 vCol; out float vA;',
'const float PI = 3.14159265, TAU = 6.28318531;',
'float h11(float n){ return fract(sin(n*12.9898 + 4.1414)*43758.5453); }',
'mat3 rotX(float a){ float c=cos(a), s=sin(a); return mat3(1.,0.,0., 0.,c,s, 0.,-s,c); }',
'mat3 rotY(float a){ float c=cos(a), s=sin(a); return mat3(c,0.,-s, 0.,1.,0., s,0.,c); }',
'mat3 rotZ(float a){ float c=cos(a), s=sin(a); return mat3(c,s,0., -s,c,0., 0.,0.,1.); }',
'vec3 sph(float u, float v){ float z=2.*u-1.; float a=TAU*v; float r=sqrt(max(0.,1.-z*z)); return vec3(r*cos(a), z, r*sin(a)); }',
'vec3 swirl(vec3 p, float t){',
'  return vec3(sin(p.y*2.1+t*.7)+sin(p.z*1.3-t*.4), sin(p.z*2.3+t*.5)+sin(p.x*1.7+t*.6), sin(p.x*1.9+t*.8)+sin(p.y*1.1-t*.3));',
'}',
'float sm5(float x){ x=clamp(x,0.,1.); return x*x*x*(x*(x*6.-15.)+10.); }',
'struct P { vec3 pos; float tone; float acc; float vis; float size; float lift; };',

/* scene 0 · chatter → galaxy inflow */
'P gal(vec4 s, vec4 s2, float t){',
'  P o; o.lift=0.; o.size=1.;',
'  float life = fract(s.x + t*0.040*(0.55+s2.x));',
'  float f = 1.-life;',
'  float r = 0.06 + 2.5*pow(f, 1.6);',
'  float arm = floor(s.y*3.);',
'  float tw = 2.3*log(1.+r*2.);',
'  float spread = (s.z-.5)*(0.16+0.34*r);',
'  float ang = arm*TAU/3. + tw + spread + t*0.10;',
'  float bulge = exp(-r*2.4);',
'  float thick = (s2.y-.5)*(0.04+0.32*bulge)*(0.3+s2.z);',
'  vec3 p = vec3(cos(ang)*r, thick, sin(ang)*r);',
'  p = rotX(-0.82)*p; p = rotZ(0.30)*p;',
'  o.pos = p;',
'  o.tone = 0.18 + 0.82*clamp(bulge*1.2 + 0.25*(1.-f), 0., 1.);',
'  o.acc = smoothstep(0.5, 0., r);',
'  o.vis = smoothstep(0., .12, life)*(1.-smoothstep(.88, 1., life));',
'  o.size = 0.85 + 0.6*bulge;',
'  return o;',
'}',

/* scene 1 · topology */
'vec3 ringPt(int k, float a){',
'  float R = 0.82 + 0.40*float(k);',
'  vec3 p = vec3(cos(a)*R, 0., sin(a)*R);',
'  p = rotX(0.55 + 0.5*float(k))*p;',
'  p = rotZ(0.35*float(k) - 0.2)*p;',
'  return p;',
'}',
'float ringW(int k){ return k==0 ? 0.42 : (k==1 ? -0.31 : 0.22); }',
'P topo(vec4 s, vec4 s2, float t){',
'  P o; o.lift=0.; o.size=1.; o.acc=0.;',
'  float k = s.w; vec3 p;',
'  if(k<0.18){',
'    p = sph(s.x,s.y)*(0.26+0.03*sin(t*1.6+s.z*20.))*(0.8+0.2*s.z);',
'    o.tone=1.; o.acc=1.; o.vis=.9; o.size=1.1;',
'  } else if(k<0.50){',
'    int r = int(floor(s.x*3.));',
'    float a = s.y*TAU + t*ringW(r);',
'    p = ringPt(r,a) + (s2.xyz-.5)*0.03;',
'    o.tone=.35; o.vis=.6; o.size=.8;',
'  } else if(k<0.66){',
'    int a = int(floor(s.x*7.)); int r = a%3;',
'    vec3 c = ringPt(r, float(a)*0.9 + t*ringW(r));',
'    p = c + sph(s.y,s.z)*pow(s2.x,.5)*0.08;',
'    o.tone=1.; o.vis=.95;',
'  } else {',
'    int a = int(floor(s.x*7.)); int r = a%3;',
'    vec3 c = ringPt(r, float(a)*0.9 + t*ringW(r));',
'    float u = fract(s.y + t*(0.16+0.14*s2.x));',
'    p = mix(c, vec3(0.), u*u*(3.-2.*u)) + (s2.xyz-.5)*0.025;',
'    o.tone=.85; o.acc=smoothstep(.65,1.,u); o.vis=sin(PI*u); o.size=.75;',
'  }',
'  o.pos = rotY(t*0.12)*p;',
'  return o;',
'}',

/* scene 2 · log lines + redaction scanner */
'P logs(vec4 s, vec4 s2, float t){',
'  P o; o.lift=0.; o.size=.9;',
'  const float ROWS=22., COLS=14.;',
'  float cyc = fract(t*0.07);',
'  float scan = mix(-2.6, 2.6, clamp(cyc/0.92, 0., 1.));',
'  float fade = smoothstep(0.,.05,cyc)*(1.-smoothstep(.94,1.,cyc));',
'  vec3 p;',
'  if(s.w > 0.94){',
'    p = vec3(scan, (s2.x*2.-1.)*1.3, 0.06);',
'    o.tone=1.; o.acc=0.; o.vis=.55*fade; o.size=.8;',
'  } else {',
'    float row = floor(s.x*ROWS);',
'    float c = floor(s.y*COLS);',
'    for(int i=0;i<4;i++){ if(h11(row*17.+c*3.1+1.3) > .78) c = mod(c+1., COLS); }',
'    float len = .35 + .6*h11(row*7.7+c*1.9);',
'    float cw = 4.8/COLS;',
'    float x = -2.4 + (c + .05 + s.z*len)*cw;',
'    float y = (row/(ROWS-1.) - .5)*2.2;',
'    bool secret = h11(row*5.3 + c*2.1 + 9.) > .86;',
'    float d = x - scan;',
'    float passed = 1. - smoothstep(-.30, .05, d);',
'    float band = exp(-d*d*60.);',
'    vec3 raw = (s2.xyz-.5)*vec3(.10,.07,.20);',
'    raw += .05*sin(vec3(t*2.9+s.w*40., t*2.3+s.z*33., t*2.1+s2.w*21.));',
'    p = vec3(x, y, 0.) + raw*(1.-passed);',
'    float tone = 0.28 + 0.2*(1.-passed)*s2.w;',
'    if(secret){',
'      o.acc = 1. - passed*.92;',
'      p.y = mix(p.y, y + (s2.w-.5)*.014, passed);',
'      p.z = 0.;',
'      tone = mix(.85, .34, passed);',
'      o.vis = .95;',
'    } else {',
'      o.acc = 0.;',
'      p.z += passed*.22;',
'      tone = mix(tone, .78, passed);',
'      o.vis = .8;',
'    }',
'    tone += band*.9; p.z += band*.15;',
'    o.tone = tone; o.vis *= fade;',
'  }',
'  o.pos = rotY(-0.42)*(rotX(0.10)*p);',
'  return o;',
'}',

/* scene 3 · nested scope cubes */
'vec3 cubeEdge(float h, float e, float u){',
'  float ax = floor(e/4.); float b = mod(e,4.);',
'  float a1 = mod(b,2.)*2.-1.; float a2 = floor(b/2.)*2.-1.;',
'  float v = u*2.-1.;',
'  vec3 p = ax<.5 ? vec3(v,a1,a2) : (ax<1.5 ? vec3(a1,v,a2) : vec3(a1,a2,v));',
'  return p*h;',
'}',
'P cubes(vec4 s, vec4 s2, float t){',
'  P o; o.lift=0.; o.size=.9; o.acc=0.;',
'  float k = s.w; vec3 p;',
'  if(k < 0.93){',
'    int ci = (s.x<0.16) ? 0 : ((s.x<0.45) ? 1 : 2);',
'    float fci = float(ci);',
'    float h = ci==0 ? 0.42 : (ci==1 ? 0.78 : 1.12);',
'    vec3 q;',
'    if(k < 0.72){',
'      float e = floor(s.y*12.); float u = fract(s.y*12.);',
'      q = cubeEdge(h,e,u) + (s2.xyz-.5)*0.012;',
'      float corner = smoothstep(.42,.5,abs(u-.5));',
'      float dash = pow(max(0., sin((u*3. + t*.35*(1.+fci) + e*.37)*TAU)), 14.);',
'      o.tone = .32 + .35*corner + .9*dash; o.vis = .75;',
'    } else {',
'      float f = floor(s.y*6.); float ax = floor(f/2.); float sg = mod(f,2.)*2.-1.;',
'      vec2 uv = s2.xy*2.-1.;',
'      q = ax<.5 ? vec3(sg,uv.x,uv.y) : (ax<1.5 ? vec3(uv.x,sg,uv.y) : vec3(uv.x,uv.y,sg));',
'      q *= h; o.tone=.22; o.vis=.35; o.size=.7;',
'    }',
'    float w = ci==0 ? .35 : (ci==1 ? -.22 : .14);',
'    p = rotY(t*w + fci*.7)*(rotX(.5 + .25*fci + .1*sin(t*.2+fci))*q);',
'    o.acc = ci==0 ? .3 : 0.;',
'  } else {',
'    vec3 d = sph(s.y,s.z);',
'    p = d*vec3(.15,.12,.13)*(1.+.05*sin(d.x*5.+d.y*4.));',
'    p.y += .03*sin(t*1.1);',
'    o.tone=.9; o.acc=1.; o.vis=.95; o.size=1.;',
'  }',
'  o.pos = p;',
'  return o;',
'}',

/* scene 4 · 17 streams */
'P rain(vec4 s, vec4 s2, float t){',
'  P o; o.lift=0.; o.size=.9;',
'  float col = floor(s.x*17.);',
'  float ch = h11(col+1.7);',
'  float x = (col-8.)*0.27;',
'  float z = (ch-.5)*1.6;',
'  float sp = 0.16 + 0.26*h11(col*3.1+.3);',
'  float tl = 0.55 + 0.95*h11(col*9.7+2.);',
'  float head = 1.7 - 3.8*fract(t*sp + ch*7.);',
'  float act = 1. - min(1., abs(col - mod(floor(t*0.9), 17.)));',
'  vec3 p;',
'  if(s.w < 0.80){',
'    float k = s.y;',
'    float y = head + k*tl;',
'    p = vec3(x + .012*sin(y*9.+t+col), y, z);',
'    float fall = pow(1.-k, 2.2);',
'    float edge = smoothstep(-1.75,-1.35,y)*(1.-smoothstep(1.35,1.75,y));',
'    o.tone = .2 + .8*fall; o.acc = act*fall; o.vis = .9*fall*edge + .02;',
'  } else {',
'    p = vec3(x, (s2.x*2.-1.)*1.75, z);',
'    o.tone=.25; o.vis=.16+.25*act; o.size=.6; o.acc=act*.5;',
'  }',
'  o.pos = rotY(0.3 + 0.25*sin(t*.07))*p;',
'  return o;',
'}',

/* scene 5 · the cairn */
'int stoneIdx(float x){ int i=0; for(int k=0;k<7;k++){ if(x>uStoneCdf[k]) i=k+1; } return i; }',
'P cairn(vec4 s, vec4 s2, float t){',
'  P o; o.lift=0.; o.size=1.; o.acc=0.; o.tone=.6; o.vis=1.;',
'  float k = s.w; vec3 p;',
'  if(k < 0.80){',
'    int i = stoneIdx(s.x);',
'    vec4 C = uStoneC[i]; vec4 Rr = uStoneR[i];',
'    vec3 d = sph(s.y, s.z);',
'    float rough = 1. + .10*sin(d.x*4.+d.y*5.+float(i)*2.1) + .05*sin(d.z*11.-d.x*8.+float(i));',
'    vec3 loc = d*Rr.xyz*rough*(1. - .16*s2.x*s2.x*s2.x);',
'    loc = rotZ(C.w)*loc;',
'    p = C.xyz + loc;',
'    float lit = .5 + .5*dot(normalize(d), normalize(vec3(.5,.8,.4)));',
'    o.tone = .25 + .75*lit;',
'    o.lift = 1.4 + .25*float(i);',
'    o.acc = i==7 ? .30 : 0.;',
'    o.vis = .85;',
'  } else if(k < 0.86){',
'    float life = fract(t*.09*(.5+s2.x) + s.x);',
'    vec3 top = uStoneC[7].xyz + vec3(0., uStoneR[7].y, 0.);',
'    p = top + vec3(sin(life*6.+s.y*20.)*.16*life, life*2.1, cos(life*5.+s.z*20.)*.16*life);',
'    p.xz += (vec2(s.y,s.z)-.5)*.06;',
'    o.tone=.9; o.acc=1.-life*.6; o.vis=sin(PI*life)*.8; o.size=.7;',
'  } else if(k < 0.94){',
'    float life = fract(t*.10 + s.x);',
'    float r = .9 + life*2.2; float a = s.y*TAU;',
'    p = vec3(cos(a)*r, uStoneC[0].y - uStoneR[0].y*.9, sin(a)*r*.8);',
'    o.tone=.5; o.vis=(1.-life)*(1.-life)*.8; o.size=.8;',
'  } else {',
'    p = (s2.xyz*2.-1.)*vec3(3.,1.6,1.5);',
'    p += swirl(p*.7, t*.3)*.25;',
'    o.tone=.4; o.vis=.5; o.size=.7;',
'  }',
'  o.pos = rotY(t*.05)*p;',
'  return o;',
'}',

'P formation(int id, vec4 s, vec4 s2, float t){',
'  if(id==0) return gal(s,s2,t);',
'  if(id==1) return topo(s,s2,t);',
'  if(id==2) return logs(s,s2,t);',
'  if(id==3) return cubes(s,s2,t);',
'  if(id==4) return rain(s,s2,t);',
'  return cairn(s,s2,t);',
'}',

'void main(){',
'  vec4 s = aSeed; vec4 s2 = aSeed2; float t = uTime;',
'  P a = formation(uSceneA, s, s2, t);',
'  P b = formation(uSceneB, s, s2, t);',
'  vec4 oa = uSceneOff[uSceneA]; vec4 ob = uSceneOff[uSceneB];',
'  a.pos = a.pos*oa.w + oa.xyz; b.pos = b.pos*ob.w + ob.xyz;',
/* per-particle delay: a wave sweeps bottom→top, stones land bottom→top */
'  float dly;',
'  if(uSceneA==5 || uSceneB==5) dly = float(stoneIdx(s.x))/7.*.85 + .15*s2.w;',
'  else dly = clamp(.5 - .5*clamp(mix(a.pos.y,b.pos.y,.5)/1.8, -1., 1.), 0., 1.)*.7 + .3*s2.w;',
'  float tp = sm5((uMix - dly*.5)/.5);',
'  float w = sin(PI*tp);',
'  vec3 up = vec3(0.,1.,0.);',
'  vec3 pa = a.pos + up*a.lift*tp*tp;',
'  vec3 pb = b.pos + up*b.lift*(1.-tp)*(1.-tp);',
'  vec3 p = mix(pa, pb, tp);',
'  p += swirl(p*.9 + s.xyz*3., t*.6)*.33*w;',
'  p = rotY(w*.7)*p;',
'  float tone = mix(a.tone, b.tone, tp);',
'  float acc  = mix(a.acc,  b.acc,  tp);',
'  float vis  = mix(a.vis,  b.vis,  tp)*(1.+.6*w);',
'  float size = mix(a.size, b.size, tp);',
/* camera */
'  vec3 v = rotX(uPitch)*(rotY(uYaw)*p);',
'  v.z -= uCamZ;',
'  float dz = max(-v.z, .05);',
'  vec2 ndc = vec2(v.x/(dz*uTan*uAspect), v.y/(dz*uTan));',
'  float bright = 0.;',
/* lantern under the cursor */
'  vec2 av = vec2(uAspect, 1.);',
'  vec2 dm = (ndc-uMouse)*av; float rm = length(dm);',
'  float km = exp(-rm*rm*7.)*uMouseOn;',
'  ndc += normalize(dm+1e-4)*km*.055/av; bright += km*.9;',
/* scene-change shockwave */
'  float rr = length(ndc*av);',
'  float ring = exp(-pow((rr - uPulse*2.4)*5., 2.))*(1.-uPulse);',
'  ndc += normalize(ndc+1e-4)*ring*.05/av; bright += ring*1.1;',
/* click ripple */
'  vec2 dc = (ndc-uRipple.xy)*av; float rc = length(dc);',
'  float rg = exp(-pow((rc - uRipple.z*1.5)*7., 2.))*(1.-uRipple.z)*uRipple.w;',
'  ndc += normalize(dc+1e-4)*rg*.07/av; bright += rg*1.5;',
/* size, DoF, streaking */
'  float persp = uCamZ/dz;',
'  float sz = uSizeBase*size*persp*uDpr;',
'  float bokeh = step(.965, s2.w);',
'  sz *= mix(1., 4.5, bokeh);',
'  float coc = abs(dz-uFocus)*uAperture;',
'  sz *= 1. + coc*1.8;',
'  float dofA = 1./(1. + coc*coc*2.5);',
'  dofA *= mix(1., .22, bokeh);',
'  float st = clamp(abs(uVel)*(.4+1.6*s2.x)*persp, 0., 1.)*9.;',
'  vec2 ext = vec2(sz*2.5, sz*2.5 + st*sz*1.5);',
'  vec2 off = aCorner*ext*2./uRes;',
'  float eK = pow(ext.y/ext.x, .85);',
'  vec3 col = mix(uTint*(.35+.65*tone), uAccent*(.8+.5*tone), clamp(acc,0.,1.));',
'  float tw = .78 + .22*sin(t*(1.5+3.*s2.y) + s.x*90.);',
'  float al = tw*vis*uIntensity*(.22+.78*tone)*dofA*(1.+bright)*(1.+abs(uVel)*.25)*.30/eK;',
'  if(vis < .004 || v.z > -.1) { gl_Position = vec4(2.,2.,2.,1.); vA = 0.; vCol = vec3(0.); vUV = vec2(0.); return; }',
'  gl_Position = vec4(ndc + off, 0., 1.);',
'  vUV = aCorner; vCol = col; vA = al;',
'}'
  ].join('\n');

  var FRAG = [
'#version 300 es',
'precision highp float;',
'in vec2 vUV; in vec3 vCol; in float vA;',
'out vec4 outColor;',
'void main(){',
'  float d2 = dot(vUV, vUV);',
'  if(d2 > 1.) discard;',
'  float a = vA*(exp(-d2*4.)*.55 + exp(-d2*16.)*.9);',
'  outColor = vec4(vCol*a, a);',
'}'
  ].join('\n');

  /* ───────────────────────── helpers ───────────────────────── */
  function clamp(x, a, b) { return Math.min(b, Math.max(a, x)); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function smooth(a, b, x) { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); }
  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  var CSS = [
    '.cairn-bg{position:fixed;inset:0;pointer-events:none;overflow:hidden}',
    '.cairn-bg>*{position:absolute;inset:0;width:100%;height:100%}',
    '.cairn-aura{background:radial-gradient(62vmax 46vmax at var(--ax,60%) var(--ay,45%),rgba(var(--ac,255,176,92),var(--ai,.08)),transparent 70%)}',
    '.cairn-grain{inset:-50%!important;width:200%!important;height:200%!important;opacity:.055;mix-blend-mode:overlay;',
    'background-image:url("data:image/svg+xml;utf8,<svg xmlns=\'http://www.w3.org/2000/svg\' width=\'220\' height=\'220\'><filter id=\'n\'><feTurbulence type=\'fractalNoise\' baseFrequency=\'.9\' numOctaves=\'2\' stitchTiles=\'stitch\'/><feColorMatrix values=\'0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 1.4 -.1\'/></filter><rect width=\'100%\' height=\'100%\' filter=\'url(%23n)\'/></svg>");',
    'animation:cairnGrain .9s steps(6) infinite}',
    '@keyframes cairnGrain{0%{transform:translate(0,0)}20%{transform:translate(-3%,2%)}40%{transform:translate(2%,-3%)}60%{transform:translate(-2%,-2%)}80%{transform:translate(3%,3%)}100%{transform:translate(0,0)}}',
    '@media (prefers-reduced-motion:reduce){.cairn-grain{animation:none}}',
    '.cairn-rail{position:fixed;right:14px;top:50%;transform:translateY(-50%);z-index:50;display:flex;flex-direction:column;gap:14px;margin:0;padding:0;list-style:none}',
    '.cairn-rail li{position:relative;width:8px;height:8px;border-radius:50%;background:rgba(255,255,255,.22);cursor:pointer;transition:transform .35s cubic-bezier(.2,.8,.2,1),background .35s,box-shadow .35s}',
    '.cairn-rail li:hover{background:rgba(255,255,255,.6)}',
    '.cairn-rail li.on{transform:scale(1.5);background:#ffb25c;box-shadow:0 0 14px 2px rgba(255,178,92,.55)}',
    '.cairn-rail li span{position:absolute;right:20px;top:50%;transform:translateY(-50%);white-space:nowrap;font:500 10px/1 ui-monospace,"JetBrains Mono",monospace;letter-spacing:.14em;text-transform:uppercase;color:rgba(255,255,255,.7);opacity:0;pointer-events:none;transition:opacity .3s}',
    '.cairn-rail li.on span,.cairn-rail li:hover span{opacity:1}',
    '@media (max-width:640px){.cairn-rail{display:none}}'
  ].join('');

  /* ───────────────────────── init ───────────────────────── */
  function init(userOpts) {
    if (typeof window === 'undefined') return null;
    if (window.__cairnBG) return window.__cairnBG;
    var o = {}; var k;
    for (k in DEFAULTS) o[k] = DEFAULTS[k];
    for (k in (userOpts || {})) o[k] = userOpts[k];

    var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

    /* DOM */
    var style = document.createElement('style'); style.textContent = CSS; document.head.appendChild(style);
    var wrap = document.createElement('div'); wrap.className = 'cairn-bg'; wrap.setAttribute('aria-hidden', 'true');
    wrap.style.zIndex = String(o.zIndex); wrap.style.mixBlendMode = o.blend;
    var aura = null, grain = null;
    if (o.aura) { aura = document.createElement('div'); aura.className = 'cairn-aura'; wrap.appendChild(aura); }
    var canvas = document.createElement('canvas'); wrap.appendChild(canvas);
    if (o.grain) { grain = document.createElement('div'); grain.className = 'cairn-grain'; wrap.appendChild(grain); }
    document.body.insertBefore(wrap, document.body.firstChild);

    var gl = canvas.getContext('webgl2', { alpha: true, antialias: false, premultipliedAlpha: true, powerPreference: 'high-performance' });
    if (!gl) {
      wrap.style.background = 'radial-gradient(60vmax 40vmax at 65% 45%, rgba(255,176,92,.08), transparent 70%)';
      canvas.remove();
      var inertApi = { destroy: function () { wrap.remove(); style.remove(); window.__cairnBG = null; }, preview: function () {}, supported: false };
      window.__cairnBG = inertApi; return inertApi;
    }

    /* state */
    var maxCount = o.count, quality = 1, count = maxCount;
    var seedBuf, seed2Buf, cornerBuf, vao, prog, U = {};
    var anchors = [], progOverride = null;
    var xs = 0, vel = 0, lastY = window.scrollY, nearest = 0, pulse = 1;
    var mouse = { x: 0, y: 0, tx: 0, ty: 0, on: 0, last: -1e9 };
    var ripple = { x: 0, y: 0, t: 1, on: 0 };
    var T = 0, lastT = performance.now(), raf = 0, dead = false, frames = 0;
    var perf = { acc: 0, n: 0 };
    var W = 1, H = 1, dpr = 1, aspect = 1, camZ = 3.2;
    var sceneOff = new Float32Array(24);
    var rail = null, railItems = [];

    function compile(type, src) {
      var sh = gl.createShader(type); gl.shaderSource(sh, src); gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) { console.error('[CairnBG] shader error\n' + gl.getShaderInfoLog(sh)); return null; }
      return sh;
    }

    function setup() {
      var vs = compile(gl.VERTEX_SHADER, VERT), fs = compile(gl.FRAGMENT_SHADER, FRAG);
      if (!vs || !fs) return false;
      prog = gl.createProgram(); gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { console.error('[CairnBG] link error\n' + gl.getProgramInfoLog(prog)); return false; }
      var names = ['uTime','uMix','uAspect','uTan','uCamZ','uFocus','uAperture','uSizeBase','uDpr','uVel','uPulse','uYaw','uPitch',
        'uIntensity','uMouseOn','uRes','uMouse','uRipple','uSceneA','uSceneB','uSceneOff','uStoneC','uStoneR','uStoneCdf','uTint','uAccent'];
      for (var i = 0; i < names.length; i++) U[names[i]] = gl.getUniformLocation(prog, names[i]);

      var rnd = mulberry32(o.seed | 0);
      var a1 = new Float32Array(maxCount * 4), a2 = new Float32Array(maxCount * 4);
      for (var j = 0; j < a1.length; j++) { a1[j] = rnd(); a2[j] = rnd(); }

      vao = gl.createVertexArray(); gl.bindVertexArray(vao);
      cornerBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, cornerBuf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, -1,1, 1,1]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      seedBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, seedBuf); gl.bufferData(gl.ARRAY_BUFFER, a1, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 0, 0); gl.vertexAttribDivisor(1, 1);
      seed2Buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, seed2Buf); gl.bufferData(gl.ARRAY_BUFFER, a2, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 0, 0); gl.vertexAttribDivisor(2, 1);

      /* stones: centres stacked on a ground at y = -1 */
      var C = new Float32Array(32), R = new Float32Array(32), cdf = new Float32Array(8), wts = [], tot = 0, y = -1.0, prevRy = 0, i2;
      for (i2 = 0; i2 < 8; i2++) {
        var st = STONES[i2];
        y += i2 === 0 ? st[1] : prevRy * 0.9 + st[1] * 0.9; prevRy = st[1];
        C.set([st[3], y, st[4], st[5]], i2 * 4); R.set([st[0], st[1], st[2], 0], i2 * 4);
        var wgt = Math.pow(st[0] * st[2] + st[0] * st[1] + st[1] * st[2], 0.75); wts.push(wgt); tot += wgt;
      }
      var cum = 0; for (i2 = 0; i2 < 8; i2++) { cum += wts[i2] / tot; cdf[i2] = cum; }
      gl.useProgram(prog);
      gl.uniform4fv(U.uStoneC, C); gl.uniform4fv(U.uStoneR, R); gl.uniform1fv(U.uStoneCdf, cdf);
      gl.uniform3fv(U.uTint, o.tint); gl.uniform3fv(U.uAccent, o.accent);
      gl.uniform1f(U.uTan, Math.tan(0.5 * 44 * Math.PI / 180));
      gl.uniform1f(U.uAperture, 0.32);
      gl.uniform1f(U.uSizeBase, 1.45);
      gl.uniform1f(U.uIntensity, o.intensity);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
      gl.disable(gl.DEPTH_TEST);
      gl.clearColor(0, 0, 0, 0);
      return true;
    }
    if (!setup()) { wrap.remove(); style.remove(); return null; }

    /* layout */
    function resize() {
      var w = wrap.clientWidth || window.innerWidth, h = wrap.clientHeight || window.innerHeight;
      var d = Math.min(window.devicePixelRatio || 1, o.dpr) * (quality < 0.5 ? 0.75 : 1);
      if (Math.abs(w - W) < 2 && Math.abs(h - H) < 2 && Math.abs(d - dpr) < 0.01) return;
      W = w; H = h; dpr = d; aspect = W / H;
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
      gl.viewport(0, 0, canvas.width, canvas.height);
      camZ = 3.2 * Math.max(1, 1.2 / aspect);
      var shrink = Math.min(1, aspect / 1.5);
      for (var i = 0; i < N; i++) {
        var sc = SCENES[i];
        sceneOff.set([sc.off[0] * shrink, sc.off[1], sc.off[2], sc.scale * (aspect < 1 ? 0.9 : 1)], i * 4);
      }
      gl.useProgram(prog);
      gl.uniform2f(U.uRes, canvas.width, canvas.height);
      gl.uniform1f(U.uAspect, aspect); gl.uniform1f(U.uCamZ, camZ); gl.uniform1f(U.uDpr, dpr);
      gl.uniform4fv(U.uSceneOff, sceneOff);
    }

    function measure() {
      var vh = window.innerHeight, docH = document.documentElement.scrollHeight;
      var els = document.querySelectorAll(o.sections), list = [], i;
      for (i = 0; i < els.length; i++) {
        var r = els[i].getBoundingClientRect();
        list.push({ y: r.top + window.scrollY + r.height / 2, s: clamp(parseFloat(els[i].getAttribute('data-cairn-scene')) || 0, 0, N - 1), el: els[i] });
      }
      list.sort(function (a, b) { return a.y - b.y; });
      var lo = vh * 0.5, hi = Math.max(lo + 1, docH - vh * 0.5);
      for (i = 0; i < list.length; i++) {
        list[i].y = clamp(list[i].y, lo, hi);
        if (i > 0 && list[i].y <= list[i - 1].y) list[i].y = list[i - 1].y + 1;
      }
      anchors = list.length >= 2 ? list : [];
    }

    function sceneFloat() {
      if (progOverride !== null) return progOverride;
      var y = window.scrollY + window.innerHeight * 0.5, i;
      if (anchors.length) {
        if (y <= anchors[0].y) return anchors[0].s;
        for (i = 0; i < anchors.length - 1; i++) {
          if (y < anchors[i + 1].y) {
            var f = (y - anchors[i].y) / (anchors[i + 1].y - anchors[i].y);
            return lerp(anchors[i].s, anchors[i + 1].s, f);
          }
        }
        return anchors[anchors.length - 1].s;
      }
      var max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      return clamp(window.scrollY / max, 0, 1) * (N - 1);
    }

    /* trail-marker rail */
    function buildRail() {
      if (!o.rail) return;
      rail = document.createElement('ul'); rail.className = 'cairn-rail';
      SCENES.forEach(function (sc, i) {
        var li = document.createElement('li'); li.innerHTML = '<span>' + String(i + 1).padStart(2, '0') + ' · ' + sc.name + '</span>';
        li.addEventListener('click', function () { goTo(i); });
        rail.appendChild(li); railItems.push(li);
      });
      document.body.appendChild(rail);
    }
    function goTo(i) {
      var y;
      var hit = anchors.filter(function (a) { return a.s === i; })[0];
      if (hit) y = hit.y - window.innerHeight * 0.5;
      else y = (i / (N - 1)) * (document.documentElement.scrollHeight - window.innerHeight);
      window.scrollTo({ top: y, behavior: reduce ? 'auto' : 'smooth' });
    }
    function markRail(i) { railItems.forEach(function (li, j) { li.classList.toggle('on', j === i); }); }

    /* input */
    function onMove(e) {
      mouse.tx = (e.clientX / window.innerWidth) * 2 - 1; mouse.ty = -((e.clientY / window.innerHeight) * 2 - 1);
      mouse.last = performance.now();
    }
    function onDown(e) {
      ripple.x = (e.clientX / window.innerWidth) * 2 - 1; ripple.y = -((e.clientY / window.innerHeight) * 2 - 1);
      ripple.t = 0; ripple.on = 1;
    }
    function onVis() { lastT = performance.now(); }
    if (o.mouse && !reduce) {
      window.addEventListener('pointermove', onMove, { passive: true });
      window.addEventListener('pointerdown', onDown, { passive: true });
    }
    window.addEventListener('resize', onResize);
    document.addEventListener('visibilitychange', onVis);
    var ro = window.ResizeObserver ? new ResizeObserver(function () { measure(); }) : null;
    if (ro) ro.observe(document.body);
    var roWrap = window.ResizeObserver ? new ResizeObserver(function () { resize(); }) : null;
    if (roWrap) roWrap.observe(wrap);
    window.addEventListener('load', measure);
    function onResize() { resize(); measure(); }

    canvas.addEventListener('webglcontextlost', function (e) { e.preventDefault(); cancelAnimationFrame(raf); });
    canvas.addEventListener('webglcontextrestored', function () { U = {}; if (setup()) { W = 0; resize(); lastT = performance.now(); raf = requestAnimationFrame(frame); } });

    /* adaptive quality */
    function adapt(dt) {
      frames++; if (frames < 70) return;
      perf.acc += dt; perf.n++;
      if (perf.n >= 45) {
        var avg = perf.acc / perf.n; perf.acc = 0; perf.n = 0;
        if (avg > 0.024 && quality > 0.3) { quality = Math.max(0.3, quality * 0.8); count = Math.max(o.minCount, Math.floor(maxCount * quality)); W = 0; resize(); }
        else if (avg < 0.0135 && quality < 1) { quality = Math.min(1, quality * 1.1); count = Math.max(o.minCount, Math.floor(maxCount * quality)); W = 0; resize(); }
      }
    }

    function frame(now) {
      if (dead) return;
      raf = requestAnimationFrame(frame);
      if (document.hidden) { lastT = now; return; }
      var dt = Math.min(0.05, Math.max(0.001, (now - lastT) / 1000)); lastT = now;
      T += dt * (reduce ? 0.12 : 1);

      var sy = window.scrollY;
      var rawVel = (sy - lastY) / dt; lastY = sy;
      vel = lerp(vel, clamp(rawVel / 3400, -1, 1), 1 - Math.exp(-dt * 9));
      var target = sceneFloat();
      xs = lerp(xs, target, 1 - Math.exp(-dt * (progOverride !== null ? 30 : 5.5)));
      var xc = clamp(xs, 0, N - 1);
      var f = Math.min(N - 1, Math.floor(xc)), u = xc - f;
      if (f >= N - 1) { f = N - 1; u = 0; }
      /* hold each scene briefly, then morph */
      var um = smooth(0.18, 0.82, u);
      var fb = Math.min(N - 1, f + 1);

      var nr = Math.round(xc);
      if (nr !== nearest) { nearest = nr; pulse = 0; markRail(nr); }
      pulse = Math.min(1, pulse + dt / 1.5);
      if (ripple.on) { ripple.t += dt / 1.2; if (ripple.t >= 1) ripple.on = 0; }

      var wantOn = (now - mouse.last < 2600) ? 1 : 0;
      mouse.on = lerp(mouse.on, wantOn, 1 - Math.exp(-dt * 4));
      mouse.x = lerp(mouse.x, mouse.tx, 1 - Math.exp(-dt * 7)); mouse.y = lerp(mouse.y, mouse.ty, 1 - Math.exp(-dt * 7));

      /* aura + focus interpolated between the two scenes */
      var A = SCENES[f], B = SCENES[fb];
      if (aura) {
        var ax = lerp(A.aura[0], B.aura[0], um), ay = lerp(A.aura[1], B.aura[1], um);
        var ai = lerp(A.aura[3], B.aura[3], um) * (reduce ? 0.6 : 1);
        aura.style.setProperty('--ax', ax.toFixed(1) + '%'); aura.style.setProperty('--ay', ay.toFixed(1) + '%');
        aura.style.setProperty('--ai', ai.toFixed(3));
        aura.style.setProperty('--ac', [0, 1, 2].map(function (c) { return Math.round(lerp(A.aura[2][c], B.aura[2][c], um)); }).join(','));
      }

      gl.useProgram(prog);
      gl.uniform1f(U.uTime, T);
      gl.uniform1f(U.uMix, um);
      gl.uniform1i(U.uSceneA, f); gl.uniform1i(U.uSceneB, fb);
      gl.uniform1f(U.uFocus, lerp(A.focus, B.focus, um));
      gl.uniform1f(U.uVel, reduce ? 0 : vel);
      gl.uniform1f(U.uPulse, reduce ? 1 : pulse);
      gl.uniform1f(U.uYaw, 0.18 * Math.sin(T * 0.07) + 0.07 * xc + mouse.x * 0.12 * (reduce ? 0 : 1));
      gl.uniform1f(U.uPitch, 0.05 * Math.sin(T * 0.05) - mouse.y * 0.07 + vel * 0.10);
      gl.uniform1f(U.uMouseOn, reduce ? 0 : mouse.on);
      gl.uniform2f(U.uMouse, mouse.x, mouse.y);
      gl.uniform4f(U.uRipple, ripple.x, ripple.y, ripple.t, ripple.on);

      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.bindVertexArray(vao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
      adapt(dt);
    }

    resize(); measure(); buildRail(); markRail(0);
    xs = sceneFloat();
    raf = requestAnimationFrame(frame);

    var api = {
      supported: true,
      /* force a scene position (0..5, fractions morph) – pass null to hand control back to scroll */
      preview: function (x) { progOverride = (x === null || x === undefined) ? null : clamp(x, 0, N - 1); },
      setQuality: function (q) { quality = clamp(q, 0.3, 1); count = Math.max(o.minCount, Math.floor(maxCount * quality)); },
      get scene() { return xs; },
      get particles() { return count; },
      destroy: function () {
        dead = true; cancelAnimationFrame(raf);
        window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerdown', onDown);
        window.removeEventListener('resize', onResize); window.removeEventListener('load', measure);
        document.removeEventListener('visibilitychange', onVis);
        if (ro) ro.disconnect(); if (roWrap) roWrap.disconnect();
        wrap.remove(); style.remove(); if (rail) rail.remove();
        var ext = gl.getExtension('WEBGL_lose_context'); if (ext) ext.loseContext();
        window.__cairnBG = null;
      }
    };
    window.__cairnBG = api;
    return api;
  }

  return { init: init, scenes: SCENES };
});
