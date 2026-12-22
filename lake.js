// WebGL2 lake: procedural atmosphere + analytic waves + interactive ripple sim over a refracted pebble bed.
// 引擎是 Seasons Lake（MIT，见 assets/来源.md）。白天和它逐像素一样：着色器、调色、波浪、天气、光都没动。
// 本站加的：冬天的冰（LAKE ICE）；夜色（NIGHT，uNight4.x 是夜的权重，白天是 0，走原来的路）；camera（镜头参数和桌子挡住的那条线）、
// beforeFrame、start / stop / step / calm（暂停、补一帧、开场的风）、flow（时间快走时云跟着走）、onlost；加载拆成小段。作品面板的玻璃那段去掉了。

const DEG = Math.PI / 180

// Scene views, mirroring the original's "alt" (looking down into the shallows) and "vast" (horizon) cameras.
export const VIEWS = {
  alt: { eye: 0.73, pitch: 18.3 * DEG, halfV: 18 * DEG, maxHalfH: 52 * DEG, depth: 1.05, clarity: 0.68, ripple: 1 },
  vast: { eye: 1.41, pitch: 6.3 * DEG, halfV: 24 * DEG, maxHalfH: 52 * DEG, depth: 1.9, clarity: 0.6, ripple: 1.3 },
}

const SIM_N = 512
const SIM_SIZE = 16 // metres; patch spans x∈[-8,8], z∈[0,16]
const SIM_HZ = 60
const SIM_SLEEP_S = 12
const MAX_RIPPLES = 8
const SKY_W = 1024
const SKY_H = 512

// ---------------------------------------------------------------- shaders

const VS = `#version 300 es
out vec2 vUv;
void main(){
  vec2 p = vec2(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1.);
  vUv = p * .5 + .5;
  gl_Position = vec4(p, 0., 1.);
}`

const COMMON = `#version 300 es
precision highp float;
precision highp sampler2D;
const float PI = 3.14159265;
float hash1(float n){ return fract(sin(n) * 43758.5453123); }
float hash2(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float hash3(vec3 p){ p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float noise1(float x){ float i = floor(x), f = fract(x); f = f*f*(3.-2.*f); return mix(hash1(i), hash1(i+1.), f); }
float noise2(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(hash2(i), hash2(i+vec2(1,0)), f.x), mix(hash2(i+vec2(0,1)), hash2(i+vec2(1,1)), f.x), f.y);
}
float fbm2(vec2 p){ float s = 0., a = .5; mat2 m = mat2(1.6, 1.2, -1.2, 1.6); for(int i=0;i<6;i++){ s += a*noise2(p); p = m*p; a *= .5; } return s; }
// Sky LUT parameterisation: azimuth concentrated forward, elevation concentrated at the horizon.
vec2 skyUv(vec3 d){
  float az = atan(d.x, d.z);
  float el = asin(clamp(d.y, 0., 1.));
  return vec2(.5 + atan(3. * tan(clamp(az, -3.1415, 3.1415) * .5)) / PI, pow(el / (PI * .5), .7));
}
`

// Photographic sky + drifting cumulus + overcast, shared by the sky map and the per-pixel sky in view.
const SKY_CHUNK = `
uniform float uCloud, uCloudSeed, uOvercast, uPhotoOn, uMix, uRot;
uniform vec2 uWind;
uniform sampler2D uKeyA, uKeyB;
uniform vec4 uRange; // loA, hiA, loB, hiB (log2 radiance)
float hg(float mu, float g){ return (1.-g*g)/(4.*PI*pow(1.+g*g-2.*g*mu, 1.5)); }
// Cumulus deck at ~1.4 km, lit by the (reddened) sun and the zenith sky; drifts with the wind.
vec3 addClouds(vec3 d, vec3 sky, vec3 zen, float hi){
  float t = 1400. / max(d.y, .012);
  vec2 p = d.xz * t / 1900. + uWind + uCloudSeed;
  p += .35 * vec2(fbm2(p * .7 + 5.2), fbm2(p * .7 - 3.1)); // domain warp: billowy cumulus, not streaks
  float n = fbm2(p) + .22*fbm2(p*3.1 - uWind*1.7);
  n += hi * (.07 * noise2(p * 23.) + .035 * noise2(p * 53. + 3.)); // extra fine detail when drawn straight to the screen
  float cov = smoothstep(.6 - .2*uCloud, .78 - .1*uCloud, n);
  float sh = fbm2(p + uSun.xz / max(uSun.y, .06) * .09);
  float lit = mix(.4, 1., exp(-3.2 * smoothstep(.55, .9, sh)));
  float mu = dot(d, uSun);
  float body = smoothstep(.6, 1.05, n); // thicker cores are darker underneath
  // sunlit cumulus is several times brighter than the sky around it
  vec3 direct = uSunCol * (.5 + 2.6*hg(mu, .6)) * lit * smoothstep(-.06, .08, uSun.y);
  vec3 cloud = (direct * mix(1., .45, body) + zen * mix(1.7, .9, body)) + vec3(.0006, .0009, .0016);
  float air = exp(-t / 34000.);
  cloud = mix(sky, cloud, air);
  sky = mix(sky, cloud, cov * smoothstep(.0, .06, d.y));
  return sky;
}
vec3 photoSky(vec3 d){
  float az = atan(d.x, d.z) + uRot;
  vec2 uv = vec2(fract(az / (2.*PI)), asin(clamp(d.y, 0., 1.)) / (PI*.5));
  vec3 a = exp2(uRange.x + texture(uKeyA, uv).rgb * (uRange.y - uRange.x));
  vec3 b = exp2(uRange.z + texture(uKeyB, uv).rgb * (uRange.w - uRange.z));
  return mix(a, b, uMix);
}
// --- NIGHT 1/3. 银河贴图绕天极转：横轴是转过的角度，120° 一圈首尾相接；纵轴是离银河的角度
uniform sampler2D uMilky;
uniform vec4 uNight4; // 夜的权重、转过的角度、星轨的长度、一个像素有多宽（0 是原来的夜）
// 细碎的星点，和贴图转同一根轴。时间快走时每颗星沿着自己的圈拉成一道光迹
vec3 grains(vec2 a, float n, float row, float len, float px, float want){
  float cell = 2.0944 / n, y = floor(a.y / row);
  float x = a.x / cell + fract(sin(y * 12.99 + n) * 437.58) * n;
  float x0 = floor(x), reach = floor(len * .5 / cell + 1.);
  vec3 c = vec3(0.);
  for(float k = -3.; k < 3.5; k++){
    if(abs(k) >= reach) continue;
    vec3 r = fract(sin(vec3(1., 7., 13.) + dot(vec2(mod(x0 + k, n), y), vec2(127.1, 311.7)) * vec3(1., 1.13, .87)) * 43758.5453);
    float along = max(abs(x - x0 - k - .1 - .8*r.x) * cell - len * .5, 0.), across = a.y - (y + .25 + .5*r.y) * row;
    float b = max(r.z - 1. + want, 0.) / want;
    c += b*b*b*b * exp(-(along*along + across*across) / (px*px*(.45 + .5*b))) * mix(vec3(1., .93, .84), vec3(.80, .92, 1.12), fract(r.z * 57.));
  }
  return c / (1. + len * 34.);
}
vec3 nightSky(vec3 d, float lod){
  const float sl = .4695, cl = .8829; // 天极在右手边 28° 高，星星往右下落
  float dec = asin(clamp(d.x*cl + d.y*sl, -1., 1.)) - .1222, phi = atan(d.y*cl - d.x*sl, d.z) + uNight4.y;
  vec2 uv = vec2(phi / 2.0944 + .1167, .5 + dec / 1.4835);
  vec3 cloud = pow(textureLod(uMilky, uv, max(lod, 4.6)).rgb, vec3(2.2));
  vec3 t = vec3(.052) + max(cloud - .052, 0.) * .62;
  if(lod < 1.){
    float glow = dot(cloud, vec3(.333)), rush = smoothstep(.0004, .012, uNight4.z);
    if(rush < 1.) t += max(pow(textureLod(uMilky, uv, 0.).rgb, vec3(2.2)) - cloud*1.02, -.02) * .8 * (1. - rush);
    // 天黑到一半细星才出来：黄昏黎明那会儿白天和夜里两套天要一起算，省一点
    float come = smoothstep(.35, .8, uNight4.x);
    vec2 a = vec2(phi, dec);
    if(come > 0.) t += come * (grains(a, 210., .0044, uNight4.z, uNight4.w * .95, .5) * (.36 + .6*rush)
      + grains(a, 640., .00178, uNight4.z, uNight4.w * .8, .75) * (.08 + .4*min(glow, .3)) * (1. - .6*rush));
  }
  float el = asin(clamp(d.y, 0., 1.));
  float low = exp(-el / .24);
  vec3 tint = mix(vec3(.074, .126, .230), vec3(.172, .310, .600), low);
  // 薄薄一层云气，星星还在
  float veil = smoothstep(.46, .9, fbm2(d.xz / max(d.y, .09) * .42 + uWind * 5. + 3.7)) * .25;
  t = mix(t, vec3(.07), veil);
  t = mix(t, vec3(.062) + t*.25, .7 * exp(-el / .03)); // 贴着山脚的地方星星淡下去
  // 手机竖着，看得到很高的天：越高越沉
  return t * tint * (1. - .32*smoothstep(.24, .5, el));
}
vec3 skyDay(vec3 d, float hi){
  vec3 zen = photoSky(vec3(0., 1., 0.));
  vec3 sky = addClouds(d, photoSky(d), zen, hi);
  // overcast: a soft, even grey that is brighter overhead (CIE overcast falloff)
  float lz = dot(zen, vec3(.2126, .7152, .0722));
  vec3 grey = vec3(.9, .94, 1.) * lz * 1.55 * (1. + 2. * d.y) / 3.;
  return mix(sky, grey, uOvercast);
}
vec3 skyFull(vec3 d, float hi){
  if(uNight4.x <= 0.) return skyDay(d, hi);
  vec3 n = nightSky(d, hi > .5 ? 0. : 2.);
  return uNight4.x >= 1. ? n : mix(skyDay(d, hi), n, uNight4.x);
}
`

const SKY_FS = COMMON + `
in vec2 vUv; out vec4 o;
uniform vec3 uSun, uMoon, uSunCol;
uniform float uSunI, uMoonI;
${SKY_CHUNK}
const float Re = 6360e3, Ra = 6420e3;
const vec3 bR = vec3(5.802e-6, 13.558e-6, 33.1e-6);
const float bM = 3.996e-6;
const vec3 bO = vec3(.65e-6, 1.881e-6, .085e-6);
vec2 raySphere(vec3 ro, vec3 rd, float r){ float b = dot(ro, rd), c = dot(ro, ro) - r*r, h = b*b - c; if(h < 0.) return vec2(-1.); h = sqrt(h); return vec2(-b-h, -b+h); }
vec3 dens(float h){ return vec3(exp(-h/8e3), exp(-h/1.2e3), max(0., 1. - abs(h - 25e3)/15e3)); }
vec3 ext(vec3 od){ return bR*od.x + bM*1.11*od.y + bO*od.z; }
vec3 transTo(vec3 p, vec3 L){
  if(raySphere(p, L, Re).x > 0.) return vec3(0.);
  float t = raySphere(p, L, Ra).y, ds = t / 6.; vec3 od = vec3(0.);
  for(int i=0;i<6;i++){ vec3 q = p + L*(float(i)+.5)*ds; od += dens(length(q) - Re)*ds; }
  return exp(-ext(od));
}
vec3 scatter(vec3 d, vec3 L, float I){
  vec3 ro = vec3(0., Re + 2., 0.);
  float t = raySphere(ro, d, Ra).y;
  // Non-uniform steps: dense near the eye where the air is thick.
  vec3 odv = vec3(0.), sR = vec3(0.), sM = vec3(0.);
  float prev = 0.;
  for(int i=0;i<18;i++){
    float x = (float(i)+1.)/18., tt = t * x * x, ds = tt - prev;
    vec3 q = ro + d*(prev + ds*.5); prev = tt;
    vec3 de = dens(length(q) - Re) * ds;
    odv += de;
    vec3 T = exp(-ext(odv)) * transTo(q, L);
    sR += T*de.x; sM += T*de.y;
  }
  float mu = dot(d, L), g = .76;
  float pR = 3./(16.*PI)*(1.+mu*mu);
  float pM = 3./(8.*PI)*((1.-g*g)*(1.+mu*mu))/((2.+g*g)*pow(1.+g*g-2.*g*mu, 1.5));
  return I*(sR*bR*pR + sM*bM*pM);
}
vec3 dirFromUv(vec2 uv){
  float az = 2. * atan(tan((uv.x - .5) * PI) / 3.);
  float el = pow(uv.y, 1./.7) * PI * .5;
  return vec3(cos(el)*sin(az), sin(el), cos(el)*cos(az));
}
void main(){
  vec3 d = dirFromUv(vUv);
  d.y = max(d.y, .0015); d = normalize(d);
  if(uPhotoOn > .5){ o = vec4(skyFull(d, 0.), 1.); return; }
  vec3 sky = scatter(d, uSun, uSunI);
  vec3 zen = scatter(vec3(0,1,0), uSun, uSunI);
  if(uMoonI > 0.){ sky += scatter(d, uMoon, uMoonI); zen += scatter(vec3(0,1,0), uMoon, uMoonI); }
  sky += vec3(.0004, .0007, .0016); // airglow floor
  sky = addClouds(d, sky, zen, 0.);
  o = vec4(sky, 1.);
}`

const SIM_FS = COMMON + `
in vec2 vUv; out vec4 o;
uniform sampler2D uS;
uniform vec2 uTx;
uniform int uN;
uniform vec4 uSplat[16];  // uv.xy, radius(uv), unused
uniform vec2 uAmt[16];    // height, velocity
void main(){
  vec4 c = texture(uS, vUv);
  vec2 n = texture(uS, vUv + vec2(0, uTx.y)).rg, s = texture(uS, vUv - vec2(0, uTx.y)).rg;
  vec2 e = texture(uS, vUv + vec2(uTx.x, 0)).rg, w = texture(uS, vUv - vec2(uTx.x, 0)).rg;
  vec2 ne = texture(uS, vUv + uTx).rg, sw = texture(uS, vUv - uTx).rg;
  vec2 nw = texture(uS, vUv + vec2(-uTx.x, uTx.y)).rg, se = texture(uS, vUv + vec2(uTx.x, -uTx.y)).rg;
  vec2 lap = (4.*(n+s+e+w) + (ne+nw+se+sw) - 20.*c.rg) / 6.;
  float h = c.r, v = c.g;
  v += lap.x * .135 + lap.y * .028;
  v *= .9946; h += v; h *= .9995;
  float edge = min(min(vUv.x, 1.-vUv.x), min(vUv.y, 1.-vUv.y));
  float k = 1. - smoothstep(0., .055, edge);
  v *= mix(1., .86, k); h *= mix(1., .94, k);
  for(int i=0;i<16;i++){
    if(i >= uN) break;
    float d = length(vUv - uSplat[i].xy) / uSplat[i].z;
    float core = exp(-d*d), skirt = exp(-d*d*.18);
    h += uAmt[i].x * core;
    v += uAmt[i].y * (core - .235*skirt);
  }
  o = vec4(clamp(h, -.98, .98), clamp(v, -.98, .98), 0, 1);
}`

// --- LAKE ICE 1/3. The ordinary program compiles with every ICE block removed.
// q indexes a perspective atlas attached to the water plane (never to screen pixels).
// Equally spaced rows in q.y represent reciprocal depth, right up to the shore.
const ICE_FS = `
#ifdef ICE
uniform sampler2D uIceMap, uIceGrain, uIceCuts;
uniform vec4 uIce;       // freeze front, thaw front, dusting, thickness
uniform vec2 uIceScale;  // atlas x / z and 1 / z
uniform vec4 uBreak[4];  // recent hits in q, age, seed
uniform int uBreaks;

vec2 iceProject(vec2 p) {
  return vec2(.5,0.) + vec2(p.x,1.) * uIceScale / max(.001,p.y);
}
// Interpolate the order map explicitly. Hardware samplers can round weights
// to 8 bits, enough to disagree with the CPU on a narrow, moving shoreline.
vec4 iceMap(vec2 q) {
  ivec2 size = textureSize(uIceMap,0);
  vec2 xy = clamp(q*vec2(size)-.5,vec2(0.),vec2(size-1));
  ivec2 a = ivec2(xy), b = min(a+1,size-1);
  vec2 t = fract(xy);
  return mix(mix(texelFetch(uIceMap,a,0),texelFetch(uIceMap,ivec2(b.x,a.y),0),t.x),
             mix(texelFetch(uIceMap,ivec2(a.x,b.y),0),texelFetch(uIceMap,b,0),t.x),t.y);
}
vec2 iceDrift(vec2 q) {
  if (uIce.y <= 0.) return q;
  // Smooth drift follows the advancing thaw. Neighbouring fragments part as the
  // cut between them widens. Warp the material and the silhouette together.
  vec2 flow = iceMap(q).ba - .5;
  return q - (vec2(.025,-.014) + flow * vec2(.081,.096)) * (uIce.y * q.y);
}
float iceCover(vec2 q, out float edge) {
  if (uIce.x >= 1. && uIce.y <= 0.) { edge = 0.; return 1.; }
  // Share 16-bit freeze/thaw thresholds with hit testing at 50% coverage.
  vec2 order = floor(iceMap(q).rg*65535.+.5)/65535.;
  float d = min(uIce.x-order.r, order.g-uIce.y);
  float limit = clamp(1.-uIce.x+uIce.y+.007,.007,.16);
  limit = min(limit, max(.005,min(uIce.x,1.-uIce.y)-.03));
  float w = clamp(fwidth(d)*.72,.005,limit);
  edge = (1.-smoothstep(-w*.2,.037+.12*uIce.y+1.9*w,d)) * smoothstep(-w,w,d);
  return smoothstep(-w,w,d);
}

// A handful of irregular radial hairlines. Distance in the projected atlas
// keeps them legible at grazing incidence. No ripple source is deposited.
float iceImpact(vec2 q) {
  float f = 0.;
  vec2 pixel = fwidth(q)*vec2(2.4,1.);
  for(int i=0;i<4;i++){
    if(i>=uBreaks) break;
    vec4 b = uBreak[i];
    vec2 d = (q-b.xy)*vec2(2.4,1.) / (.11 + .24*b.y);
    float r = length(d);
    if(r>.74) continue;
    float a = atan(d.y,d.x)+b.w;
    float sector = floor(a * (5./(2.*PI))+.5);
    float k = mod(sector,5.)+b.w*7.;
    float phi = sector*(2.*PI/5.) - b.w + (hash1(k)-.5)*.8;
    vec2 axis=vec2(cos(phi),sin(phi));
    float s = dot(axis,d);
    float l = (.24+.42*hash1(k+4.1))*smoothstep(0.,.21,b.z);
    float y = dot(vec2(-axis.y,axis.x),d);
    y += min(r,.05)*(.54*(noise1(s*18.+k)-.5)+.15*(noise1(s*74.+k)-.5));
    float w = max(.0016,.74*dot(abs(axis.yx),pixel)/(.11+.24*b.y));
    float fade = (1.-smoothstep(.42*l+.0001,l+.0002,s))*(1.-smoothstep(1.,4.2,b.z));
    f += (1.-smoothstep(0.,w+.0016,abs(y))) * fade * step(0.,s);
  }
  return min(f,1.);
}

struct Ice {
  float cover, edge, wall, drift, powder, grain, mark;
  float deposit, relief;
  vec2 slope;
  vec3 cuts;
};
Ice iceSurface(vec2 p) {
  Ice s;
  vec2 q = iceDrift(iceProject(p));
  s.cover = iceCover(q,s.edge);
  s.wall = 0.;
  if(uIce.y>0.){
    // The water-facing lip of a detached sheet occupies part of its footprint.
    float dz = (.001+.007*q.y*q.y) * uIce.w;
    float lower = iceMap(q+vec2(0.,dz)).g - uIce.y;
    float aa = max(.012,fwidth(lower));
    s.wall = 1.-smoothstep(-aa,aa,lower);
  }
  vec2 m = vec2((q.x-.5)/uIceScale.x,1.) * (uIceScale.y/(q.y+.135*exp(-3.*q.y)));
  // Independent warped scales of snow blowing across the lake. Texture mips
  // integrate fine flakes and fissures as their footprints become subpixel.
  vec2 wind = mat2(.96,-.28,.28,.96)*m;
  vec4 body = texture(uIceGrain,m*.071);
  vec4 dust = texture(uIceGrain,wind*vec2(.16,.47)+.099*body.rg);
  vec4 grit = texture(uIceGrain,wind*vec2(.84,1.92)+vec2(.24,.66));
  vec4 sand = texture(uIceGrain,m*1.16+.71);
  vec4 crystals = texture(uIceGrain,q*vec2(6.3,2.6));
  s.grain = mix(crystals.b,sand.b,.36)-.5;
  float farBank = 1.-smoothstep(.0,.16,q.y);
  float drifts = .43*body.r+.23*dust.g+.12*dust.r+.086*grit.g+.078*sand.g+.056*crystals.r+.087*s.grain;
  drifts += .045*farBank + .034*smoothstep(.24,.41,abs(q.x-.5));
  s.drift = smoothstep(.48,.72,drifts);
  float line = .729-.119*uIce.z;
  s.powder = uIce.z*(mix(.12*s.drift+.88*smoothstep(line-.037,line+.059,drifts),.085+.13*body.g+.068*s.grain+.055*crystals.r,farBank));
  // Preserve powder above for the original reflection lobe. The visible
  // snow layer uses filtered thickness in lake space, free of point noise.
  float nearField = smoothstep(.06,.58,q.y);
  vec2 band = wind + vec2(0.,.062*body.g+.027*dust.g+.018*grit.r+.005*sand.r);
  vec4 silk = texture(uIceGrain,band*vec2(1.53,8.2)+.17);
  float tuft = dust.b-.5;
  float snowBed = drifts-.087*s.grain-.069*(grit.g-.5)-.043*(sand.g-.5);
  snowBed += .062*(grit.r-.5) + .035*(silk.r-.5) + .081*(silk.g-.5) + .031*(silk.a-.5) + .017*tuft;
  float h = smoothstep(line-.006,line+.097,snowBed+.037*(1.-uIce.z));
  s.deposit = uIce.z*h*mix(.43,1.,h)*(1.-.93*farBank);
  // The crosswind height difference catches low light on the face of each
  // ripple. Flatten the slopes as perspective squeezes them into the shore.
  float facing = dot(uSunPow >= uMoonPow ? uSun.xz : uMoon.xz,vec2(-.28,.96));
  float shade = (.64+.55*facing)*(grit.a-grit.r) + .34*(grit.g-.5);
  shade += .34*(silk.g-.5) + .17*(silk.a-.5) + .22*tuft;
  s.relief = .71+.20*h + nearField*clamp(shade,-.40,.36);
  float detail = smoothstep(.007,.072,q.y);
  s.slope = ((body.rg-.5)*.0063 + (dust.rg-.5)*.0031 + (grit.rg-.5)*.0015 + (crystals.rg-.5)*.0022) * detail;
  s.cuts = texture(uIceCuts,q).rgb * detail;
  s.mark = iceImpact(iceProject(p));
  return s;
}

vec3 iceLight(Ice s, vec3 col, vec3 light, vec3 scatter) {
  float thick = uIce.w;
  float facets = s.cuts.g, vein = s.cuts.r, shadow = s.cuts.b;
  // Keep the optical path through the actual pebbles. Diffuse light enters
  // thin cuts from above and scatters on the oblique fracture faces below.
  vec3 snow = (mix(light,uLandLight*.46,.47)+uMoonCol*uMoonPow*.37)*vec3(.89,.94,1.);
  snow = max(snow,scatter.g*vec3(3.15,3.49,4.08));
  vec3 deep = mix(col*vec3(.66,.74,.78),col,.31*(1.-thick));
  float rot = smoothstep(0.,.46,uIce.y);
  deep += snow*(.019+.061*s.drift+.017*s.grain)*rot;
  deep *= 1. + .105*s.grain - (.73+.15*s.grain)*shadow*thick;
  deep += snow*(.004+.023*s.drift)*thick;
  deep += snow*vec3(.53,.79,.88)*facets*(.10+.43*thick)*(.91+1.19*s.grain);
  deep = mix(deep,snow,clamp(vein*(.92+.56*s.grain)*(.25+.75*thick),0.,.88));
  // Diffuse snow shares the mountain illumination and picks up sky fill.
  vec3 white = max(uLandLight*.80 + light*.155, snow*.75);
  white *= mix(vec3(.90,.991,1.11),vec3(1.19,1.,.91),uSunset);
  // Multiple scattering lifts compact daylight drifts, leaving thin fringes clear.
  white *= 1. + .38*uDay*(1.-uSunset)*s.deposit;
  deep = mix(deep,white*s.relief,s.deposit);
  deep = mix(deep,snow,(.16+.12*uIce.y)*s.edge*(.35+.67*s.grain+.59*s.drift));
  deep = mix(deep,deep*.39+snow*vec3(.19,.24,.25)*(.71+s.grain),s.wall);
  if(s.mark>0.) {
    vec3 mark = mix(snow,deep*.22,smoothstep(.30,.64,deep.g/max(.0001,snow.g)));
    deep = mix(deep,mark,.86*s.mark);
  }
  return mix(col,deep,s.cover);
}
#endif
`

const SEASON_LAND = `vec3 seasonLand(vec3 c, vec2 uv){
  float lum = dot(c, vec3(.2126, .7152, .0722));
  float sum = c.r + c.g + c.b + 1e-4;
  float gr = c.g / sum, rr = c.r / sum;
  float veg = smoothstep(.33, .36, gr) * (1. - smoothstep(.25, .6, lum));
  float dry = smoothstep(.355, .39, rr) * (1. - smoothstep(.3, .8, lum));
  float snowy = smoothstep(.55, .95, lum) * (1. - smoothstep(.36, .4, rr));
  vec3 c1 = mix(c, c * vec3(.88, 1.12, .82), veg);
  c1 = mix(c1, vec3(lum) * vec3(.9, 1.25, .7), dry * .55);
  vec3 c2 = mix(c, c * vec3(.78, 1.08, .72), veg);
  c2 = mix(c2, vec3(lum) * vec3(.75, 1.2, .6), dry * .7);
  // summer melts the lower snow first; soft fractal edges, no blotches
  float melt = snowy * smoothstep(.45, .75, (1. - uv.y) * .9 + fbm2(uv * vec2(40., 18.)) * .45);
  c2 = mix(c2, vec3(lum) * vec3(.45, .45, .47), melt * .6);
  float larch = max(veg, dry * .7) * smoothstep(.36, .58, fbm2(uv * vec2(34., 15.) + 7.));
  float hueN = fbm2(uv * vec2(60., 26.) + 3.);
  vec3 gold = lum * mix(vec3(3.1, 1.75, .38), vec3(3.2, 1.05, .32), hueN);
  vec3 c3 = mix(c, gold, larch * .9);
  c3 = mix(c3, vec3(lum) * vec3(1.55, 1.05, .55), dry * .8);
  // multi-scale noise so drifts have soft, natural edges; forest keeps its dark texture under a dusting
  float drift = fbm2(uv * vec2(46., 20.)); // rotated octaves: no grid-aligned blocks when thresholded
  float cover = smoothstep(.34, .8, uv.y * .7 + drift * .6 + lum * .9);
  vec3 snow = vec3(.93, .98, 1.06) * min(1.3, .28 + lum * 1.3); // follows the photo's light and shade, keeps rock texture
  float forest = max(veg, 1. - smoothstep(.03, .14, lum)); // dense dark forest keeps a light dusting
  vec3 c4 = mix(c * vec3(.84, .9, 1.), snow, cover * mix(.92, .32, forest));
  return c1 * uSeason.x + c2 * uSeason.y + c3 * uSeason.z + c4 * uSeason.w;
}
`
let nth = 0
const SEASON_LAND_N = SEASON_LAND.replace('seasonLand(', 'seasonLandN(').replace(/fbm2\(uv \* vec2\([^)]*\)( \+ \d\.)?\)/g, () => 'gGrain.' + 'xyzw'[nth++])

const WATER_FS = COMMON + `
in vec2 vUv; out vec4 o;
uniform vec2 uRes, uTan;
uniform vec3 uEye, uFwd, uUp, uRight;
uniform float uTime, uWaveAmp, uBreeze, uPixAng;
uniform vec4 uW[32]; // dir.xy, k, amplitude
uniform vec2 uW2[32]; // omega, phase
uniform sampler2D uSky, uBed, uBedN, uSim, uLand;
uniform float uLandOn;
uniform vec3 uLandGeo; // elTop, elBottom (radians), white level
uniform vec3 uLandLight;
uniform float uSimOn, uSimScale;
uniform vec4 uRip[${MAX_RIPPLES}]; // x, z, age(s), strength
uniform vec3 uSun, uSunCol, uMoon, uMoonCol;
uniform float uSunPow, uMoonPow, uNight, uSunset, uDay, uExposure, uSeed, uDepth, uClarity, uStars;
uniform vec4 uSeason;  // spring, summer, autumn, winter weights
uniform vec4 uWeather; // rain, snow, floating petals, floating leaves
uniform vec2 uDrift;   // slow surface current carrying the floaters
${SKY_CHUNK}

// --- distant mountains, as elevation (radians) over relative azimuth
float ridgeFar(float az, int oct){
  float e = 0., a = .5, f = 2.4;
  for(int i=0;i<6;i++){ if(i >= oct) break; e += a * (1. - abs(noise1(az*f + uSeed*7.1)*2. - 1.)); a *= .5; f *= 2.1; }
  return .02 + .2 * e*e * smoothstep(1.45, .15, abs(az - .12));
}
float ridgeNear(float az){
  float sides = pow(smoothstep(.05, 1.3, abs(az + .06)), 1.2);
  float hills = .022 + .3 * sides * (.66 + .34*noise1(az*2.6 + uSeed*3.)) + .018*noise1(az*6. + uSeed);
  return hills + .0028 * noise1(az*520.) * (.4 + sides); // tree tops
}
vec3 skyTex(vec3 d, float lod){ return textureLod(uSky, skyUv(d), lod).rgb; }
// returns rgb, coverage
vec4 mountains(vec3 d, float blur){
  float az = atan(d.x, d.z), el = asin(clamp(d.y, -1., 1.));
  float hn = ridgeNear(az), hf = ridgeFar(az, 6);
  float w = blur + uPixAng * .7;
  float cn = smoothstep(-w, w, hn - el), cf = smoothstep(-w, w, hf - el);
  float cov = max(cn, cf);
  if(cov <= 0.) return vec4(0.);
  vec3 hor = skyTex(normalize(vec3(d.x, .02, d.z)), 3.);
  vec3 amb = skyTex(vec3(0., 1., 0.), 6.) * .9;
  // slope toward the sun lights one side of each ridge
  float sAz = atan(uSun.x, uSun.z);
  // light each face by the broad (low-octave) ridge slope, so shading follows massifs, not noise
  float slope = (ridgeFar(az + .04, 3) - ridgeFar(az - .04, 3)) * 12.;
  float lamb = clamp(.5 - slope * sign(az - sAz) * 1.6, .08, 1.) * smoothstep(-.05, .1, uSun.y);
  float tex = .75 + .5 * noise2(vec2(az * 70., el * 420.));
  vec3 rock = vec3(.045, .047, .052) * tex;
  float snowLine = hf * .58 + .012 * (noise2(vec2(az * 22., 1.7)) - .5);
  float snow = smoothstep(-.003, .003, el - snowLine) * smoothstep(.05, .085, hf) * (.8 + .2*tex);
  vec3 far = mix(rock, vec3(.4, .42, .46), snow) * (amb + uSunCol * uSunPow * lamb * .9);
  far = mix(far, hor, .36);
  float trees = .6 + .8 * noise2(vec2(az * 240., el * 900.)) * noise2(vec2(az * 31., el * 90.));
  float gully = .7 + .6 * noise2(vec2(az * 9., el * 14.)); // spurs and gullies catch light differently
  vec3 near = vec3(.011, .016, .013) * trees * gully * (amb * 1.6 + uSunCol * uSunPow * .35 * (.6 + .4*sign(-az * uSun.x)));
  near = mix(near, hor, .1 + .1 * smoothstep(.03, 0., el)); // haze pools at the waterline
  vec3 col = cn > .0 ? mix(far * cf, near, cn) : far;
  return vec4(col, cov);
}

// The photo is early spring. Re-grade it through the year: fresh green, deep summer green with the high
// snow thinning, larch stands burning gold and rust in autumn, and snow creeping down the slopes in winter.
${SEASON_LAND}// 天黑以后用的同一段调色，只是四种噪点一个像素算一遍、这一季用不到的不算（乘上去是 0）：
// 黄昏黎明白天和夜里的山要各调一次，共用这一遍，一帧省三毫秒
vec4 gGrain;
void landGrain(vec2 uv){
  gGrain = vec4(0.);
  if(uSeason.y > 0.) gGrain.x = fbm2(uv * vec2(40., 18.));
  if(uSeason.z > 0.){ gGrain.y = fbm2(uv * vec2(34., 15.) + 7.); gGrain.z = fbm2(uv * vec2(60., 26.) + 3.); }
  if(uSeason.w > 0.) gGrain.w = fbm2(uv * vec2(46., 20.));
}
${SEASON_LAND_N}// --- NIGHT 2/3. 月光下的山和林子：同一处实景的高清裁片（az ±60°），只留明暗，罩上冷蓝；林子里比周围亮的枝头再提一点，冬天那就是霜
uniform sampler2D uLandN;
vec4 nightLand(vec2 uv, float el, float az, float blur){
  const vec3 W = vec3(.2126, .7152, .0722);
  vec2 nv = vec2(.5 + az * 1.5 / PI, uv.y);
  float lod = log2(max(blur / (PI / 6144.), 1.));
  vec4 t = textureLod(uLandN, nv, lod);
  t.rgb = pow(max(t.rgb, 0.) / max(t.a, .002), vec3(1.4545)) * t.a; // 图里按 1/3.2 存，暗部的树才留得住
  vec4 old = textureLod(uLand, uv, max(lod - .58, 0.));
  t = mix(t, old, smoothstep(.465, .495, abs(nv.x - .5)));
  if(t.a < .002) return vec4(0.);
  vec3 c = seasonLandN(pow(t.rgb / t.a, vec3(2.2)) * uLandGeo.z, uv);
  vec4 b = textureLod(uLandN, nv, max(lod, 5.));
  float around = dot(pow(b.rgb / max(b.a, .05), vec3(3.2)), W) * uLandGeo.z, lum = dot(c, W), raw = dot(pow(t.rgb / t.a, vec3(2.2)), W) * uLandGeo.z;
  float wood = 1. - smoothstep(.09, .3, around), up = raw / (around + .008);
  float frost = smoothstep(.88, 2.05, up) * wood * (.4 + .6*uSeason.w) * smoothstep(.008, .03, raw);
  lum *= mix(1., .62 + .42*raw, smoothstep(.6, .9, raw)); // 雪面自己的明暗
  lum = mix(lum, (.4 * raw + .25 * sqrt(raw)) * (.85 + .2*uSeason.w) + .06 * (lum - raw), wood);
  vec3 cold = mix(vec3(.58, 1., 1.78), vec3(.62, 1., 1.92), smoothstep(.05, .7, lum));
  vec3 col = cold * (.0010 + .0325 * lum + .0105 * frost);
  col += c * vec3(.0013, .0018, .0018); // 季节的颜色还剩一点点
  float mist = .30 * exp(-max(el, 0.) / .04) * mix(1., .6, smoothstep(.12, .7, abs(az - .05))); // 谷底的薄雾
  return vec4(mix(col, vec3(.0058, .0112, .0232), mist), t.a);
}
// Real land photo (sky cut out), spanning ±90° around the view, relit for the time of day.
vec4 landSample(vec3 d, float blur){
  float az = atan(d.x, d.z), el = asin(clamp(d.y, -1., 1.));
  vec2 uv = vec2(.5 + az / PI, (el - uLandGeo.y) / (uLandGeo.x - uLandGeo.y));
  if(uv.x < 0. || uv.x > 1. || uv.y < 0. || uv.y > 1.) return vec4(0.);
  vec4 dark = vec4(0.);
  if(uNight4.x > 0.){ landGrain(uv); dark = nightLand(uv, el, az, blur); if(uNight4.x >= 1.) return dark; }
  float lod = log2(max(blur / (PI / 4096.), 1.)); // land texture: 4096 texels across 180°
  vec4 t = textureLod(uLand, uv, lod);
  if(t.a < .002) return dark * uNight4.x;
  vec3 c = pow(t.rgb / t.a, vec3(2.2)) * uLandGeo.z;
  if(uNight4.x <= 0.) return vec4(seasonLand(c, uv) * uLandLight, t.a);
  c = seasonLandN(c, uv);
  float a = mix(t.a, dark.a, uNight4.x);
  return vec4(mix(c * uLandLight * t.a, dark.rgb * dark.a, uNight4.x) / max(a, 1e-4), a);
}
vec4 land(vec3 d, float blur){ return uLandOn > .5 ? landSample(d, blur + uPixAng * .5) : mountains(d, blur); }

// --- pebble bed detail: two rotated texture layers blended by stone height (kills visible tiling),
// and a parallax height-march so every stone has real relief.
const float BED_TILE = 1.05;   // metres per texture repeat
const float BED_RELIEF = .035; // metres of stone height
const int POM_STEPS = 16;
const mat2 BED_ROT = mat2(.4536, .8912, -.8912, .4536); // ~63°
vec2 bedUvB(vec2 uv){ return BED_ROT * uv + vec2(.37, .71); }
float bedMask(vec2 uv){ return smoothstep(.3, .7, noise2(uv * .42 + 3.1)); }
// whichever stone stands taller wins, so the seam between layers follows pebble outlines
// the large-scale mask decides almost everywhere; height only breaks ties inside the transition bands,
// so flat gravel (where both layers are equally low) doesn't flicker between layers
float bedBlend(float hA, float hB, float m){ return smoothstep(-.12, .12, (m - .5) * 2.4 + (hB - hA) * .7); }
float bedHeight(vec2 uv, vec2 gx, vec2 gy){
  float hA = textureGrad(uBed, uv, gx, gy).a;
  float hB = textureGrad(uBed, bedUvB(uv), BED_ROT * gx, BED_ROT * gy).a;
  return mix(hA, hB, bedBlend(hA, hB, bedMask(uv)));
}

vec3 stars(vec3 d){
  vec3 p = d * 160.; vec3 c = floor(p), f = fract(p);
  float h = hash3(c);
  if(h < .986) return vec3(0.);
  vec3 sp = vec3(hash3(c+11.), hash3(c+23.), hash3(c+37.)) * .6 + .2;
  float r = length(f - sp);
  float mag = pow(hash3(c+5.), 6.) * 3. + .15;
  vec3 tint = mix(vec3(.7, .82, 1.), vec3(1., .7, .43), hash3(c+3.));
  return tint * mag * exp(-r*r*160.) * exp(-.14 / max(d.y, .01));
}

vec2 gPlane; // 这个像素在镜头平面上的位置：月亮在屏幕上要是圆的，就得在这个平面上量
vec3 skyDirect(vec3 d, float lod, bool sharp){
  // the sky in view is computed per pixel (the sky map is far too coarse for it); reflections use the map
  vec3 c = sharp && uPhotoOn > .5 ? skyFull(d, 1.) : skyTex(d, lod);
  // sun disc + aureole
  float sa = acos(clamp(dot(d, uSun), -1., 1.));
  float low = smoothstep(.19, 0., uSun.y);
  float R = .011 + .009*low;
  vec3 tint = mix(vec3(1.), vec3(1., .65, .055), low);
  float r = sa / R;
  // 柔光太阳：日面边缘柔和，外面一圈暖光（原版是边缘很硬的白色圆片）
  vec3 warm = mix(tint, uSunCol, .55);
  float soft = 1. - smoothstep(.55, 1.3, r);
  c += soft * 9. * warm * uSunPow;
  c += warm * uSunPow * (4.*exp(-sa/(2.6*R)) + .9/(1. + pow(sa/(9.*R), 2.)));
  // moon: mottled disc with halo
  float ma = acos(clamp(dot(d, uMoon), -1., 1.));
  if(uMoonPow > 0. && uNight4.w > 0.){
    // --- NIGHT 3/3
    vec3 mx = normalize(cross(vec3(0,1,0), uMoon)), my = cross(uMoon, mx);
    vec2 mp = vec2(dot(d, mx), dot(d, my)) / .0115;
    float mz = dot(uMoon, uFwd);
    if(sharp && mz > .1){
      mp = (gPlane - vec2(dot(uMoon, uRight), dot(uMoon, uUp)) / mz) * mz / .0115;
      ma = length(mp) * .0115;
    }
    if(dot(d, uMoon) > 0.){
      float r = length(mp), rim = sqrt(max(0., 1. - r*r));
      float sea = fbm2(mp * 1.7 + 4.);
      c += vec3(.93, .97, 1.) * (.46 + .72 * smoothstep(.32, .62, sea)) * (.72 + .28*rim) * (1. - smoothstep(.93, 1.04, r)) * .24 * smoothstep(0., .05, uMoonPow) * (sharp ? .56 : .3);
      c += vec3(.42, .62, 1.) * (.075*exp(-ma/.019) + .0085/(1. + pow(ma/.09, 2.))) * uMoonPow * 20. * (sharp ? 1. : .4);
    }
  } else if(uMoonPow > 0.){
    vec3 mx = normalize(cross(vec3(0,1,0), uMoon)), my = cross(uMoon, mx);
    vec2 mp = vec2(dot(d, mx), dot(d, my)) / .012;
    if(length(mp) < 1.) c += vec3(1., .98, .94) * (.72 + .28 * fbm2(mp * 2.3 + 4.)) * 1.1 * uMoonPow * 20.;
    c += vec3(.55, .67, 1.) * (.19*exp(-ma/.021) + .009/(1. + pow(ma/.075, 2.))) * uMoonPow * 4.;
  }
  c += stars(d) * uStars;
  return c;
}

// --- water surface gradient: analytic spectrum + sim patch + far ripples
vec3 waveGrad(vec2 p, float fp, out float slopeVar, out float rough){
  vec2 g = vec2(0.); slopeVar = 0.;
  float wpatch = mix(.7, 1.28, noise2(p * .07 + uTime * vec2(.035, .02)));
  // gusts ruffle some patches while others lie glassy and mirror the mountains and clouds
  float gust = noise2(p * .032 + uTime * vec2(.006, .0035)) * .7 + noise2(p * .09 - uTime * vec2(.004, .007)) * .3;
  rough = smoothstep(.36, .66, gust);
  float calm = mix(.16, 1.2, rough);
  for(int i=0;i<32;i++){
    vec4 w = uW[i];
    float k = w.z, s = w.w * k * uWaveAmp * calm * (k > 2. ? wpatch : 1.);
    float kf = k * fp;
    float aa = exp(-.125*kf*kf) * (1. - smoothstep(1.9, PI, kf));
    float th = k * dot(p, w.xy) - uW2[i].x * uTime + uW2[i].y;
    g += w.xy * s * cos(th) * aa;
    g += w.xy * s * .1 * cos(2.*th + 1.1) * aa; // 2nd harmonic
    slopeVar += s*s*.5*(1. - aa*aa);
  }
  // sim patch
  vec2 su = vec2((p.x + ${SIM_SIZE / 2}.) / ${SIM_SIZE}., p.y / ${SIM_SIZE}.);
  if(uSimOn > 0. && su.x > 0. && su.x < 1. && su.y > 0. && su.y < 1.){
    float tx = 1. / ${SIM_N}.;
    float hx = texture(uSim, su + vec2(tx, 0)).r - texture(uSim, su - vec2(tx, 0)).r;
    float hz = texture(uSim, su + vec2(0, tx)).r - texture(uSim, su - vec2(0, tx)).r;
    float edge = min(min(su.x, 1.-su.x), min(su.y, 1.-su.y)) * ${SIM_SIZE}.;
    float fade = smoothstep(0., 2.5, edge) * exp(-fp * 6.);
    g += vec2(hx, hz) * uSimScale * fade;
  }
  // far ripples: expanding capillary-gravity rings
  for(int i=0;i<${MAX_RIPPLES};i++){
    vec4 r = uRip[i];
    if(r.w <= 0.) continue;
    vec2 dv = p - r.xy; float dist = length(dv) + 1e-4;
    float front = 1.29 * r.z, k = 6.28318 / .9;
    float q = (dist - front) / (.7 + .35*r.z);
    float env = exp(-q*q) * exp(-.22*r.z) * sqrt(.45/(dist+.45));
    float kf = k * fp; float aa = exp(-.125*kf*kf);
    g += (dv/dist) * r.w * .5 * cos(k*(dist - front)) * env * aa;
  }
  // rain: each cell of a small grid gets a drop at its own rhythm; rings widen and fade
  if(uWeather.x > .01 && fp < .05){
    vec2 rg = vec2(0.);
    const float cell = .32;
    vec2 ci = floor(p / cell);
    for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){
      vec2 id = ci + vec2(i, j);
      float h = hash2(id);
      if(h > uWeather.x) continue;
      float ph = fract(uTime * (1. + h * .6) + hash2(id + 7.3));
      vec2 c = (id + .2 + .6 * vec2(hash2(id + 1.7), hash2(id + 4.1))) * cell;
      vec2 dv = p - c; float dd = length(dv) + 1e-4;
      float x = (dd - ph * .3) / .022;
      float env = (1. - ph) * (1. - ph) * exp(-x * x);
      rg += (dv / dd) * cos(x * 3.) * env * .3;
    }
    g += rg * smoothstep(.05, .012, fp);
    slopeVar += .002 * uWeather.x; // rain dulls the mirror
  }
  return vec3(g, 0.);
}

// Petals and fallen leaves riding the surface: one per grid cell at most, drifting with the current.
vec4 floater(vec2 p, vec2 g, float fp, float cell, float amount, float size, bool petal){
  vec2 q = p - uDrift * (petal ? 1.25 : 1.) + g * .04;
  vec2 id = floor(q / cell);
  float h = hash2(id + (petal ? 13.1 : 0.));
  if(h > amount) return vec4(0.);
  vec2 c = (id + .25 + .5 * vec2(hash2(id + 2.3), hash2(id + 5.9))) * cell;
  float a = hash2(id + 9.7) * 6.2832 + uTime * .04 * (hash2(id + 1.1) - .5);
  vec2 d = mat2(cos(a), -sin(a), sin(a), cos(a)) * (q - c);
  float s = size * (.7 + .6 * hash2(id + 3.3));
  vec2 e = d / vec2(s, s * (petal ? .62 : .42));
  float pinch = petal ? 1. : 1. - .38 * e.x * e.x; // leaves taper to points
  float r = length(vec2(e.x, e.y / max(pinch, .2)));
  float w = fp / s * 1.5 + .03;
  float cov = 1. - smoothstep(1. - w, 1. + w, r);
  if(cov <= 0.) return vec4(0.);
  float k = hash2(id + 6.1);
  vec3 col = petal ? mix(vec3(1., .74, .8), vec3(1., .92, .94), k)
                   : (k < .35 ? vec3(.62, .36, .04) : k < .65 ? vec3(.72, .22, .03) : k < .85 ? vec3(.45, .07, .03) : vec3(.3, .18, .07));
  if(!petal) col *= .82 + .35 * smoothstep(.07, 0., abs(e.y)) * step(abs(e.x), .85); // pale midrib
  return vec4(col, cov * .97 * smoothstep(.07, .02, fp));
}

float ggx(float nh, float a){ float a2 = a*a; float d = nh*nh*(a2-1.)+1.; return a2 / (PI*d*d); }
float fresnel(float ci){
  float n = 1.333; float st2 = (1. - ci*ci) / (n*n); if(st2 >= 1.) return 1.;
  float ct = sqrt(1. - st2);
  float rs = (ci - n*ct) / (ci + n*ct), rp = (n*ci - ct) / (n*ci + ct);
  return .5*(rs*rs + rp*rp);
}
${ICE_FS}
vec3 aces(vec3 c){ return clamp((c*(2.51*c + .03)) / (c*(2.43*c + .59) + .14), 0., 1.); }

void main(){
  vec2 ndc = vUv * 2. - 1.;
  vec3 rd = normalize(uFwd + ndc.x*uTan.x*uRight + ndc.y*uTan.y*uUp);
  gPlane = ndc * uTan;
  vec3 col;
  if(rd.y >= -.0004){
    vec4 m = land(rd, 0.);
    // 天黑以后，山完全挡住的地方不用算天
    if(uNight4.x > 0. && m.a >= 1.) col = m.rgb;
    else { col = skyDirect(rd, 0., true); col = mix(col, m.rgb, m.a); }
  } else {
    float t = -uEye.y / rd.y;
    vec3 P = uEye + rd * t;
    vec2 p = P.xz;
    float fp = t * uPixAng / sqrt(max(-rd.y, .02));
    float sv;
    float rough;
#ifdef ICE
    Ice sheet = iceSurface(p);
    vec2 g = vec2(0.);
    sv = 0.; rough = 0.;
    if (sheet.cover < 1.) g = waveGrad(p, fp, sv, rough).xy;
    g = mix(g, sheet.slope, sheet.cover);
    sv = mix(sv, .0000027 + .000010*sheet.drift + .000035*sheet.powder, sheet.cover);
    rough *= 1. - sheet.cover;
#else
    vec2 g = waveGrad(p, fp, sv, rough).xy;
#endif
    vec3 n = normalize(vec3(-g.x, 1., -g.y));
    vec3 v = -rd;
    float nv = max(dot(n, v), 1e-3);
    float F = fresnel(nv) * mix(.82, 1., pow(max(1. - nv, 0.), 8.));

    // reflection
    vec3 r = reflect(rd, n);
    r.y = sqrt(r.y*r.y + .00012); r = normalize(r);
    float lod = max(clamp(log2(fp*1300.), 0., 7.), min(3., log2(sqrt(sv)*120. + 1e-4)));
    vec3 refl = skyDirect(r, max(lod - .3, 0.), false);
    vec4 m = land(r, sqrt(sv) * .9 + fp*.02);
    refl = mix(refl, m.rgb, m.a);
    refl *= 1. + .7*uNight4.x;

    // refraction into the pebble bed
    vec3 tr = refract(rd, n, 1./1.333);
    float z = max(P.z, 0.);
    float D = uDepth * (.38 + .2*z + .055*pow(z, 1.6) + .02*sin(P.x*.9 + z*.4));
    vec3 B = P + tr * (D / max(-tr.y, .12));
    vec2 buv = B.xz / BED_TILE + vec2(.35, .41);
    vec2 gx = dFdx(buv), gy = dFdy(buv);
    // parallax: march the refracted ray down through the stone heights (near field only)
    float relief = BED_RELIEF / BED_TILE * smoothstep(9., 3., t);
    vec2 stepUv = tr.xz / max(-tr.y, .2) * relief; // uv shift per unit of height
    vec2 uv = buv - stepUv * .5;                   // enter at the stone tops
    if(relief > 1e-4){
      float dl = 1. / float(POM_STEPS);
      float layer = 1., h = bedHeight(uv, gx, gy), prevH = h, prevL = 1.;
      for(int i=0;i<POM_STEPS;i++){
        if(h >= layer) break;
        prevH = h; prevL = layer;
        layer -= dl; uv += stepUv * dl;
        h = bedHeight(uv, gx, gy);
      }
      float above = prevL - prevH, below = h - layer; // secant refine between the last two layers
      uv -= stepUv * dl * (1. - above / max(above + below, 1e-4));
    }
    vec2 uvB = bedUvB(uv), gxB = BED_ROT * gx, gyB = BED_ROT * gy;
    vec4 aA = textureGrad(uBed, uv, gx, gy), aB = textureGrad(uBed, uvB, gxB, gyB);
    float wB = bedBlend(aA.a, aB.a, bedMask(uv));
    vec4 alb = mix(aA, aB, wB);
    vec3 nA = textureGrad(uBedN, uv, gx, gy).xyz * 2. - 1.;
    vec3 nB = textureGrad(uBedN, uvB, gxB, gyB).xyz * 2. - 1.;
    nB.xy = transpose(BED_ROT) * nB.xy; // back into layer A's frame
    vec3 tn = normalize(mix(nA, nB, wB));
    vec3 bn = normalize(vec3(tn.x, tn.z, tn.y));
    float silt = (1. - uClarity)*(1. - uClarity)*2.6;
    vec3 sigma = vec3(.34, .1, .066) + silt*vec3(.75, .89, 1.);
    float path = length(B - P);

    // light under water: sun (or moon) refracted through the surface
    vec3 L = uSunPow >= uMoonPow ? uSun : uMoon;
    vec3 Lc = uSunPow >= uMoonPow ? uSunCol * uSunPow : uMoonCol * uMoonPow;
    vec3 lw = refract(-L, n, 1./1.333);
    vec3 lwFlat = refract(-L, vec3(0,1,0), 1./1.333);
    float Lup = max(-lw.y, .05);
    // caustics: ray-compression Jacobian of the refracted light footprint on the bed
    vec2 cp = P.xz + lw.xz * (D / Lup);
    vec2 cf = P.xz + lwFlat.xz * (D / max(-lwFlat.y, .05));
    float area = abs(determinant(mat2(dFdx(cp), dFdy(cp))));
    float areaF = abs(determinant(mat2(dFdx(cf), dFdy(cf))));
    float flux = clamp(areaF / max(area, .2*areaF), .22, 4.2);
    float caustic = 1. + (flux - 1.) * .35 * exp(-2.*silt*D) * smoothstep(0., .2, L.y);
    vec3 Tl = exp(-sigma * D / Lup);
    float ndl = max(dot(bn, -lw), 0.);
    // stones shade their neighbours: short march toward the light through the height field
    float shadow = 1.;
    if(relief > 1e-4 && ndl > 0.){
      vec2 sUv = -lw.xz / max(-lw.y, .2) * relief;
      float h0 = alb.a;
      for(int i=1;i<=6;i++){
        float s = float(i) / 6.;
        float hh = bedHeight(uv + sUv * s * (1. - h0), gx, gy);
        shadow = min(shadow, 1. - .7 * smoothstep(0., .1, hh - (h0 + s * (1. - h0))));
      }
    }
    ndl *= shadow;
    vec3 amb = skyTex(vec3(.12, .98, .08), 6.5) * .65;
    vec3 bedLight = Lc * 1.45 * ndl * Tl * caustic + amb * exp(-sigma * D);
    float ao = mix(.4, 1., alb.a);
    vec3 bed = alb.rgb * bedLight * ao;
    vec3 Tv = exp(-sigma * path);
    vec3 scat = mix(vec3(.008, .02, .03), vec3(.022, .036, .034), clamp(silt, 0., 1.)) * (uDay + .014*uNight) * 1.4;
    scat += amb * .012;
    scat *= 1. - .8*min(1., uNight4.x * 2.5);
    vec3 refr = bed * Tv + scat * (1. - Tv);

    col = refr * (1. - F) + refl * F;
    col += uNight4.x * vec3(.0001, .0005, .0015) * (1. - .5*F);

    // glints: sharp GGX + broad sunset road
    float bre = uBreeze / 100.;
    vec3 h = normalize(L + v);
    float nh = max(dot(n, h), 0.), nl = max(dot(n, L), 0.);
    bool moonLit = uMoonPow > uSunPow;
    float a1 = sqrt(.0005 + sv*.35 + .00008*uBreeze) * (moonLit ? .55 : 1.);
    float spec = ggx(nh, a1) * fresnel(max(dot(h, v), 0.)) / (4. * nv) ;
    vec3 glintCol = mix(Lc, vec3(1., .55, .2) * length(Lc), .7*uSunset);
    if(uNight4.w > 0. && moonLit){
      float wide = ggx(nh, max(a1*2.1, .035)) * fresnel(max(dot(h, v), 0.)) / (4. * nv);
      vec3 g2 = Lc * wide * step(0., L.y) * (.55 + .9 * noise2(p * vec2(3.1, 9.) + uTime * .12));
      float m = max(g2.b, 1e-6);
      col += g2 / m * .0085 * log(1. + m / .0085);
    } else
    col += glintCol * spec * (moonLit ? 1.2 : (1. - .55*uSunset) * .55) * step(0., L.y);
    float a2 = .11 + .045*bre;
    vec3 road = mix(Lc, vec3(1., .4, .065) * length(Lc), .9*uSunset);
    col += road * ggx(nh, a2) * fresnel(max(dot(h, v), 0.)) / (4.*nv) * nl * (.055 + .82*uSunset) * 2.2 * step(uMoonPow, uSunPow) * mix(.08, 1., rough); // glassy patches mirror a sharp sun, not a broad road

    vec3 lit = Lc * (max(dot(n, L), 0.) * .9 + .35) + amb * 2.2; // thin leaves glow when the low sun shines through
#ifdef ICE
    if (sheet.cover < 1.) {
#endif
    if(uWeather.w > .01){ vec4 f = floater(p, g, fp, .9, uWeather.w * .5, .075, false); col = mix(col, f.rgb * lit, f.a); }
    if(uWeather.z > .01){ vec4 f = floater(p, g, fp, .3, uWeather.z * .45, .02, true); col = mix(col, f.rgb * lit, f.a); }
#ifdef ICE
    }
    col = iceLight(sheet,col,amb*1.92+Lc*(.14+.39*max(0.,L.y)),scat);
#endif
  }
  col *= uExposure;
  col = aces(col);
  col = pow(col, vec3(1./2.2));
  float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
  o = vec4(col + (ign - .5)/255., 1.);
}`

// Falling weather: rain streaks, snow, petals and leaves, placed procedurally in a box in front of the camera.
const PART_VS = `#version 300 es
precision highp float;
uniform vec3 uEye, uFwd, uUp, uRight;
uniform vec2 uTan;
uniform float uTime, uViewH;
uniform int uKind; // 0 rain, 1 snow, 2 petal, 3 leaf
out float vAlpha, vAngle, vHue;
flat out int vKind;
float h1(float n){ return fract(sin(n) * 43758.5453); }
void main(){
  float id = float(gl_VertexID) + float(uKind) * 10000.;
  float speed = uKind == 0 ? 7.5 : uKind == 1 ? .75 : uKind == 2 ? .5 : 1.;
  const float H = 7.;
  float t = uTime * speed / H + h1(id * 1.3);
  float y = H * (1. - fract(t));
  float cyc = floor(t);
  float rx = h1(id * 2.1 + cyc * 3.7), rz = h1(id * 3.3 + cyc * 5.1);
  vec3 P = vec3((rx - .5) * 26., y, mix(1.6, 28., rz * rz));
  float sway = uKind == 0 ? 0. : uKind == 1 ? .35 : .6;
  P.x += sin(uTime * (.6 + h1(id) * .8) + id) * sway + uTime * (uKind == 3 ? .35 : .12);
  P.z += cos(uTime * (.5 + h1(id * 7.) * .6) + id * 1.7) * sway * .6;
  P.x = mod(P.x + 13., 26.) - 13.;
  vec3 v = P - uEye;
  float z = dot(v, uFwd);
  vKind = uKind; vHue = h1(id * 11.);
  vAngle = uTime * (uKind == 3 ? 2.2 : 1.3) * (h1(id * 9.) - .5) * 2. + id;
  if(z < .3){ gl_Position = vec4(2., 2., 2., 1.); gl_PointSize = 0.; vAlpha = 0.; return; }
  gl_Position = vec4(dot(v, uRight) / (z * uTan.x), dot(v, uUp) / (z * uTan.y), 0., 1.);
  float sizeM = uKind == 0 ? .45 : uKind == 1 ? .032 : uKind == 2 ? .024 : .065;
  float px = sizeM / z * uViewH / (2. * uTan.y);
  gl_PointSize = clamp(px, 1.5, uKind == 3 ? 56. : 26.);
  vAlpha = (uKind == 0 ? .32 : .92) * smoothstep(28., 16., z) * smoothstep(0., .5, y) * clamp(px / 2., .35, 1.) * smoothstep(1.2, 3.5, z); // no giant flakes against the lens
}`

const PART_FS = `#version 300 es
precision highp float;
in float vAlpha, vAngle, vHue;
flat in int vKind;
uniform vec3 uCol[4]; // display-space tint per kind
out vec4 o;
void main(){
  vec2 q = gl_PointCoord * 2. - 1.;
  float a;
  vec3 c = uCol[vKind];
  if(vKind == 0){
    a = smoothstep(.1, 0., abs(q.x)) * (1. - abs(q.y));
  } else if(vKind == 1){
    a = smoothstep(1., .15, length(q));
  } else {
    vec2 r = mat2(cos(vAngle), -sin(vAngle), sin(vAngle), cos(vAngle)) * q;
    float flip = .3 + .7 * abs(cos(vAngle * .7)); // tumbling foreshortens the shape
    vec2 e = r / vec2(1., (vKind == 2 ? .62 : .42) * flip);
    a = smoothstep(1., .8, length(e));
    c *= vKind == 3 ? mix(vec3(.85, .45, .08), vec3(.7, .18, .05), vHue) : mix(vec3(1., .8, .85), vec3(1., .93, .95), vHue);
  }
  o = vec4(c, a * vAlpha);
  if(o.a < .01) discard;
}`

// ---------------------------------------------------------------- GL helpers

function compile(gl, fs, vs = VS) {
  const p = gl.createProgram()
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type)
    gl.shaderSource(s, src)
    gl.compileShader(s)
    gl.attachShader(p, s)
  }
  gl.linkProgram(p)
  return p
}

function checkProgram(gl, p) {
  if (gl.getProgramParameter(p, gl.LINK_STATUS)) return
  const logs = gl.getAttachedShaders(p).map((s) => gl.getShaderInfoLog(s)).join('\n')
  throw new Error('Shader failed: ' + logs + gl.getProgramInfoLog(p))
}

function uniforms(gl, p) {
  const u = {}
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS)
  for (let i = 0; i < n; i++) {
    const name = gl.getActiveUniform(p, i).name.replace(/\[0\]$/, '')
    u[name] = gl.getUniformLocation(p, name)
  }
  return u
}

function target(gl, w, h, mips) {
  const tex = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, tex)
  const levels = mips ? Math.floor(Math.log2(Math.max(w, h))) + 1 : 1
  gl.texStorage2D(gl.TEXTURE_2D, levels, gl.RGBA16F, w, h)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  const fb = gl.createFramebuffer()
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb)
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0)
  return { tex, fb, w, h }
}

// 加载拆成小段，每段之间让页面画一帧。下载、解码、切条都在旁边的线程里做，主线程一条一条传给显卡；线程用不了就在这儿做
const breath = () => new Promise((ok) => (typeof requestIdleCallback === 'function' ? requestIdleCallback(ok, { timeout: 60 }) : setTimeout(ok, 9)))
const STRIP = 512
async function strips(blob, options) {
  const b = await createImageBitmap(blob, options)
  if (b.height <= STRIP * 2) return [b]
  const rows = []
  for (let y = 0; y < b.height; y += STRIP) rows.push(createImageBitmap(b, 0, y, b.width, Math.min(STRIP, b.height - y), { premultiplyAlpha: options.premultiplyAlpha, colorSpaceConversion: 'none' }))
  return Promise.all(rows)
}
let decoder = null
const waiting = new Map()
function bitmap(url, options) {
  const here = async () => strips(await (await fetch(url)).blob(), options)
  if (decoder === null) try {
    decoder = new Worker(URL.createObjectURL(new Blob([`const STRIP=${STRIP};${strips};onmessage=async({data:[i,u,o]})=>{try{const r=await fetch(u);if(!r.ok)throw 0;const b=await strips(await r.blob(),o);postMessage([i,b],b)}catch{postMessage([i])}}`], { type: 'text/javascript' })))
    decoder.onmessage = ({ data: [i, b] }) => { waiting.get(i)?.(b); waiting.delete(i) }
    decoder.onerror = () => { decoder = false; waiting.forEach((f) => f()); waiting.clear() }
  } catch { decoder = false }
  if (!decoder) return here()
  return new Promise((ok) => { const i = url + Math.random(); waiting.set(i, ok); decoder.postMessage([i, new URL(url, document.baseURI).href, options]) }).then((b) => b ?? here())
}
let turnstile = Promise.resolve() // 一次只传一条
function upload(gl, rows, format, mips) {
  const w = rows[0].width, h = rows.reduce((n, r) => n + r.height, 0), tex = gl.createTexture()
  const job = async () => {
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.texStorage2D(gl.TEXTURE_2D, mips ? Math.floor(Math.log2(Math.max(w, h))) + 1 : 1, format, w, h)
    if (rows.length > 1) { // 大图先让显卡整张清一遍：不然 Safari 传第一条之前会自己清，要停六七十毫秒
      const fb = gl.createFramebuffer()
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0)
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(fb)
    }
    let y = 0
    for (const r of rows) {
      await breath()
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex)
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, y, gl.RGBA, gl.UNSIGNED_BYTE, r); y += r.height; r.close?.()
    }
    if (mips) { await breath(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex); gl.generateMipmap(gl.TEXTURE_2D) }
    return tex
  }
  return (turnstile = turnstile.then(job, job))
}

async function loadTexture(gl, url, srgb, aniso, busy) {
  // alpha carries stone height, so it must not be premultiplied into the colour
  const img = await bitmap(url, { imageOrientation: 'flipY', colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
  while (busy?.()) await new Promise((ok) => setTimeout(ok, 250))
  const tex = await upload(gl, img, srgb ? gl.SRGB8_ALPHA8 : gl.RGBA8, true)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT)
  if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8)
  return tex
}

async function imageTexture(gl, url, { premultiply = false, mips = false, repeatS = false } = {}) {
  // ImageBitmap uploads ignore UNPACK_PREMULTIPLY_ALPHA, so premultiply while decoding
  const img = await bitmap(url, { imageOrientation: 'flipY', colorSpaceConversion: 'none', premultiplyAlpha: premultiply ? 'premultiply' : 'none' })
  const tex = await upload(gl, img, gl.RGBA8, mips)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, repeatS ? gl.REPEAT : gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  return tex
}

// Photographic sky keyframes (CC0 Poly Haven "qwantani" series) and land (CC0 "lago_disola", sky cut out).
async function loadPhotos(gl) {
  const meta = await (await fetch('assets/sky.json')).json()
  const [landTex, ...keyTex] = await Promise.all([
    imageTexture(gl, 'assets/land.webp', { premultiply: true, mips: true }),
    ...meta.keys.map((k) => imageTexture(gl, `assets/sky/${k.name}.webp`, { repeatS: true })),
  ])
  meta.keys.forEach((k, i) => (k.tex = keyTex[i]))
  return { meta, landTex, timeline: keyTimeline(meta.keys, 80), timelineDoy: 80 }
}

// Each keyframe sits at the hour our sun reaches its capture altitude, on its side of noon.
function keyTimeline(keys, doy) {
  const hs = Array.from({ length: 24 * 12 + 1 }, (_, i) => i / 12)
  const alts = hs.map((h) => sunAt(h, doy).alt / DEG)
  const noonI = alts.indexOf(Math.max(...alts))
  const at = (alt, side) => {
    if (side === 'am') { for (let i = 0; i <= noonI; i++) if (alts[i] >= alt) return hs[i]; return hs[noonI] - 0.1 }
    for (let i = noonI; i < hs.length; i++) if (alts[i] <= alt) return hs[i]
    return hs[noonI] + 0.1
  }
  const line = keys.map((k) => ({ k, h: at(k.alt, k.side) }))
  const night = keys.find((k) => k.name === 'night')
  if (night) line.push({ k: night, h: at(night.alt, 'am') }) // hold the night sky until dawn
  line.sort((a, b) => a.h - b.h)
  for (let i = 1; i < line.length; i++) if (line[i].h <= line[i - 1].h) line[i].h = line[i - 1].h + 0.02
  return line
}

function blendAt(line, hours) {
  let i = line.findIndex((e) => e.h > hours) - 1
  if (i === -2) i = line.length - 1 // after the last key
  if (i === -1) i = line.length - 1 // before the first key
  const a = line[i], b = line[(i + 1) % line.length]
  const span = (b.h - a.h + 24) % 24 || 24
  const t = ((hours - a.h + 24) % 24) / span
  return { a: a.k, b: b.k, t: smooth(0, 1, t) }
}

// ---------------------------------------------------------------- sky / sun model

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }

// Slow the sun down around sunset so golden hour and afterglow last longer: clock hours relative to
// sunset map onto solar hours through these knots (identity outside them). The window from 2.5 h
// before to 1.5 h after sunset runs at ~0.48× speed; the late afternoon and early night catch up.
const EVENING_KNOTS = [[-4.5, -4.5], [-2.5, -1.3], [1.5, 0.6], [4, 4]]
function stretchEvening(hours, sunset) {
  const d = hours - sunset
  const K = EVENING_KNOTS
  if (d <= K[0][0] || d >= K[K.length - 1][0]) return hours
  for (let i = 0; i < K.length - 1; i++) {
    const [x0, y0] = K[i], [x1, y1] = K[i + 1]
    if (d <= x1) return sunset + y0 + ((d - x0) / (x1 - x0)) * (y1 - y0)
  }
  return hours
}

// Sun altitude/azimuth at a Californian lake. Like the original, the visitor's clock is read as local
// lake time, so sunset always falls around 7 p.m. in summer regardless of where they are.
// ponytail: ignores equation of time (±15 min); plug in a full ephemeris if it matters.
function sunAt(hours, doy = 80, lat = 38.1 * DEG) {
  const now = new Date()
  const dec = 23.44 * DEG * Math.sin((2 * Math.PI * (284 + doy)) / 365)
  const dst = now.getMonth() >= 2 && now.getMonth() <= 10 // US daylight time, roughly Mar–Nov
  const offset = (dst ? 1 : 0) + 0.19 // lake sits ~3° west of its zone meridian
  const H0 = Math.acos(Math.min(1, Math.max(-1, -Math.tan(lat) * Math.tan(dec))))
  const sunsetClock = 12 + H0 / (15 * DEG) + offset
  const solar = stretchEvening(hours, sunsetClock) - offset
  const H = (solar - 12) * 15 * DEG
  const alt = Math.asin(Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(H))
  const az = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(lat) - Math.tan(dec) * Math.cos(lat)) + Math.PI
  const azSet = Math.atan2(Math.sin(H0), Math.cos(H0) * Math.sin(lat) - Math.tan(dec) * Math.cos(lat)) + Math.PI
  const m = H > 0 ? H - Math.PI : H + Math.PI // 离半夜多远，-π..π
  return { alt, az, azSet, deep: m / (Math.PI - H0) }
}

const dirFrom = (alt, relAz) => [Math.cos(alt) * Math.sin(relAz), Math.sin(alt), Math.cos(alt) * Math.cos(relAz)]

export function lighting(hours, doy = 80) {
  const s = sunAt(hours, doy)
  const rel = s.az - s.azSet // camera always faces the sunset
  const sun = dirFrom(s.alt, rel)
  const altDeg = s.alt / DEG
  // 月亮：原版放在太阳对面，也就是镜头背后，画面里看不到。改成夜里挂在正前方偏左的山谷上空：
  // 天黑后从低处慢慢升起，夜深时最高（约 10°），天亮前再落下，湖面上会有一道月光
  const deep = smooth(-3, -30, altDeg)
  const moonAlt = (3 + 7 * deep) * DEG
  const moon = dirFrom(moonAlt, -0.12 - 0.16 * deep)
  const y = Math.sin(s.alt)
  const daylight = Math.pow(smooth(-12, 12, altDeg), 0.72)
  const night = 1 - smooth(-12, -3, altDeg)
  const sunPow = smooth(-0.6, 4, altDeg)
  const moonPow = 0.05 * smooth(0, 3, moonAlt / DEG) * night
  const sunCol = [1, Math.min(1, Math.max(0.32, 0.44 + 2 * y)), Math.min(0.94, Math.max(0.12, 0.21 + 3 * y))]
  const sunset = smooth(14, 4, altDeg) * smooth(-8.5, -1, altDeg)
  const breeze = Math.round(8 + 80 * Math.max(0, Math.cos(((hours - 13) * Math.PI) / 14)) ** 2)
  return { sun, moon, sunPow, moonPow, sunCol, daylight, night, sunset, breeze, altDeg, deep: s.deep, clarity: 0.74 + 0.26 * smooth(-6, 0, altDeg) }
}

// 新的夜。星空一天转 120°，正好是贴图的一圈，任何时候都接得上。
// 月亮上半夜在左上方画面外照着山，后半夜从左边斜着落下来，天亮前沉到山谷里
const TURN0 = -1.524, NIGHT_EXPOSURE = 6.4
function nightfall(L, hours) {
  const w = Math.min(1, Math.max(0, (smooth(-0.5, -7, L.altDeg) - 0.03) / 0.94)), q = Math.min(1, Math.max(0, (L.deep - 0.12) / 0.86))
  const alt = (47 - 44.5 * Math.pow(q, 0.92)) * DEG, az = (-56 + 47 * Math.pow(q, 0.8)) * DEG
  const moon = dirFrom(alt, az)
  return { ...L, moon, moonPow: 0.05 * smooth(0.5, 5, alt / DEG) * L.night, dark: w, stars: TURN0 + (hours / 24) * ((2 * Math.PI) / 3) }
}

// ---------------------------------------------------------------- waves

function mulberry(a) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}

function makeWaves() {
  const rnd = mulberry(11)
  const fixed = [[239, 0.0085, 0.1], [109, 0.012, -0.35], [17.3, 0.02, 0.5], [21.7, 0.018, -0.6], [9.3, 0.026, 0.25], [5.81, 0.031, -0.15]]
  const m = 26
  const modes = fixed.map(([l, s, a]) => ({ l, s, a }))
  for (let i = 0; i < m; i++) {
    const l = 3.78 * Math.pow(0.035 / 3.78, i / (m - 1))
    const tiny = l > 0.6 ? 1 : 0.12 + 0.88 * Math.pow(l / 0.6, 1.5) // short, fast ripples read as flicker; keep them faint
    modes.push({ l, s: (0.03 + 0.03 * rnd()) * tiny, a: (rnd() - 0.5) * 2.4 })
  }
  const w = new Float32Array(32 * 4)
  const w2 = new Float32Array(32 * 2)
  modes.forEach(({ l, s, a }, i) => {
    const k = (2 * Math.PI) / l
    const omega = Math.sqrt((9.81 * k + (0.0728 / 998.2) * k ** 3) * Math.tanh(k * 18))
    w.set([Math.sin(a), -Math.cos(a), k, s / k], i * 4)
    w2.set([omega, rnd() * Math.PI * 2], i * 2)
  })
  return { w, w2 }
}

// --- LAKE ICE 2/3. Seeded, procedural maps. No downloaded ice imagery.
// Value noise on a torus, sampled with the same bilinear convention as WebGL.
function iceSample(data, w, h, u, v, k, repeat = false) {
  const x = u * w - 0.5,
    y = v * h - 0.5,
    i = Math.floor(x),
    j = Math.floor(y)
  const wrap = (n, size) => (repeat ? n & (size - 1) : Math.max(0, Math.min(size - 1, n)))
  const a = wrap(i, w) * 4 + k,
    b = wrap(i + 1, w) * 4 + k
  const c = wrap(j, h) * 4 * w,
    d = wrap(j + 1, h) * 4 * w
  const l = data[a + c] + (data[b + c] - data[a + c]) * (x - i)
  const r = data[a + d] + (data[b + d] - data[a + d]) * (x - i)
  return (l + (r - l) * (y - j)) / 255
}

async function iceNoise() {
  const rnd = mulberry(9047),
    n = 512,
    data = new Uint8Array(n * n * 4)
  for (let k = 0; k < 2; k++) {
    const field = new Float32Array(n * n)
    let amp = 0.68
    for (let size = 4 << k; size <= n; size *= 2) {
      const table = Float32Array.from({ length: size * size }, () => rnd() - 0.5)
      const b = size - 1
      for (let y = 0, i = 0; y < n; y++) {
        if (!(y & 127)) await breath()
        const t = (y * size) / n,
          row = Math.floor(t),
          v = smooth(0, 1, t - row)
        const lo = row * size,
          hi = ((row + 1) & b) * size
        for (let x = 0; x < n; x++, i++) {
          const s = (x * size) / n,
            l = Math.floor(s),
            r = (l + 1) & b,
            u = smooth(0, 1, s - l)
          const a = table[lo + l] + (table[lo + r] - table[lo + l]) * u
          const c = table[hi + l] + (table[hi + r] - table[hi + l]) * u
          field[i] += amp * (a + (c - a) * v)
        }
      }
      amp *= 0.59
    }
    for (let i = 0; i < field.length; i++) data[4 * i + k] = Math.min(255, Math.max(0, 128 + field[i] * 255))
  }
  for (let i = 0; i < data.length; i += 4) {
    data[i + 2] = rnd() * 256
    // Keep the original blue-channel random sequence for ice and fissures.
    if (rnd() > 0.989) rnd()
    // Pack a tap across the ridge into the unused alpha channel, including
    // its wrap at the tile edge. Its mips filter both sides of the slope.
    data[i + 3] = data[(i + 24 * n * 4) % data.length]
  }
  return data
}

// A lake first opens along long stress fractures. Split a convex sheet along
// successively shorter chords. Each daughter sheet has its own melt rate.
function iceBreakup(poly, rnd, depth = 0) {
  const x = poly.map((p) => p[0]),
    y = poly.map((p) => p[1])
  const w = Math.max(...x) - Math.min(...x),
    h = Math.max(...y) - Math.min(...y)
  if ((w * h < 0.052 + 0.132 * rnd() && depth > 3) || depth > 11) return { rate: rnd() }
  const a = (w > h ? 0 : Math.PI / 2) + (rnd() - 0.5) * 1.54
  const nx = Math.cos(a),
    ny = Math.sin(a)
  const dots = poly.map(([x, y]) => x * nx + y * ny)
  const c = Math.min(...dots) + (Math.max(...dots) - Math.min(...dots)) * (0.24 + 0.52 * rnd())
  const sides = [[], []]
  poly.forEach((p, i) => {
    const j = (i + 1) % poly.length,
      q = poly[j],
      d = dots[i] - c,
      e = dots[j] - c
    sides[+(d > 0)].push(p)
    if (d * e < 0) {
      const t = d / (d - e),
        cut = [p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])]
      sides[0].push(cut)
      sides[1].push(cut)
    }
  })
  return { nx, ny, c, children: sides.map((side) => iceBreakup(side, rnd, depth + 1)) }
}

async function iceOrders(noise) {
  const w = 1024,
    h = 512,
    data = new Uint8Array(w * h * 4)
  const tree = iceBreakup(
    [
      [0, 0],
      [1.34, 0],
      [1.34, 1.83],
      [0, 1.83],
    ],
    mulberry(1882),
  )
  const field = (x, y, k = 0) => iceSample(noise, 512, 512, x, y, k, true) - 0.5
  const order = (x) => {
    const end = Math.min(x, 1 - x)
    const eased = end < 0.18 ? 0.036 + 0.144 * Math.exp((end - 0.18) / 0.144) : end
    return Math.round((x > 0.5 ? 1 - eased : eased) * 255)
  }
  for (let j = 0, i = 0; j < h; j++) {
    if (!(j & 15)) await breath()
    for (let a = 0; a < w; a++, i += 4) {
      const x = (a + 0.5) / w,
        y = (j + 0.5) / h
      const swell = field(x * 1.31, y * 0.87),
        cross = field(x * 0.93, y * 0.73, 1)
      const haze = field(x * 3.4, y * 5.2, 1),
        grain = field(x * 7.5, y * 12)
      const shore = Math.abs(x - 0.51) * 2.44
      const shallow = smooth(0.45, 1.07, y)
      const bank = 1 - smooth(0.004, 0.215, y)
      const freeze =
        0.88 - 0.64 * shallow - 0.73 * bank - 0.27 * shore * shore + 0.48 * swell + 0.32 * cross + 0.2 * haze + 0.08 * grain
      const sx = 1.34 * x + 0.033 * cross + 0.014 * grain + 0.014 * haze,
        sy = 2.04 * (Math.sqrt(y + 0.014) - 0.118) + 0.048 * swell + 0.022 * haze + 0.023 * grain
      let node = tree,
        distance = 2
      while (node.children) {
        const d = sx * node.nx + sy * node.ny - node.c
        distance = Math.min(distance, Math.abs(d))
        node = node.children[+(d > 0)]
      }
      const thaw =
        0.19 +
        0.54 * node.rate +
        0.22 * shallow +
        0.086 * bank +
        0.27 * swell +
        0.19 * haze +
        0.096 * grain -
        0.2 * Math.exp(-distance * 68) -
        0.28 * Math.exp(-distance * 184) +
        0.1 * smooth(0, 0.12, distance)
      data[i] = order(freeze)
      data[i + 1] = order(thaw)
      data[i + 2] = (swell + 0.5) * 255
      data[i + 3] = (cross + 0.5) * 255
    }
  }
  return { data, w, h }
}

// Fracture atlas. R stores the frosted lip, G light refracted into the fault,
// B the dark cut face. A plunging fracture projects its lower edge a few
// centimetres away from the surface rim, narrowing with distance.
function iceFractures(small) {
  const canvas = document.createElement('canvas'),
    rnd = mulberry(523)
  const w = (canvas.width = small ? 2048 : 4096),
    h = (canvas.height = small ? 768 : 1536)
  const ctx = canvas.getContext('2d', { alpha: false })
  ctx.scale(w / 4096, h / 1536)
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, 4096, 1536)
  ctx.globalCompositeOperation = 'lighter'
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  function stroke(points, width, color, a) {
    ctx.beginPath()
    for (const [x, y] of points) ctx.lineTo(x, y)
    ctx.lineWidth = width
    ctx.strokeStyle = color
    ctx.globalAlpha = Math.min(1, a)
    ctx.stroke()
  }
  function fault(x0, y0, x1, y1, width, depth, glow, branch = true) {
    let pts = [
      [x0 * 4096, y0 * 1536],
      [x1 * 4096, y1 * 1536],
    ]
    const length = Math.hypot((x1 - x0) * 4096, (y1 - y0) * 1536)
    const steps = Math.min(10, Math.ceil(Math.log2(length / 4)))
    for (let k = 0; k < steps; k++) {
      const line = [pts[0]]
      for (let i = 1; i < pts.length; i++) {
        const [x, y] = pts[i - 1],
          [u, v] = pts[i],
          t = 0.39 + 0.22 * rnd(),
          b = (rnd() - 0.5) * (0.055 + 0.015 * k)
        line.push([x + (u - x) * t + (v - y) * b, y + (v - y) * t - (u - x) * b], pts[i])
      }
      pts = line
    }
    const tilt = (rnd() - 0.5) * 0.96,
      side = rnd() < 0.5
    const foot = pts.map(([x, y], i) => {
      const v = y / 1536,
        t = i / pts.length
      const drop = depth * v * v * (0.7 + 0.17 * Math.sin(t * 22) + 0.08 * rnd() + 0.15 * Math.sin(t * 9))
      return [x + drop * tilt, y + drop]
    })
    const tint = side ? '#0024ff' : '#00bb1a'
    const chips = mulberry(451 + Math.floor(1024 * length))
    stroke(pts, Math.max(0.76, width * 0.56), '#ff6012', glow * 0.24)
    for (let i = 1; i < pts.length; i++) {
      const t = i / pts.length
      const f = 0.56 + 0.22 * Math.sin(t * 26) + 0.18 * Math.cos(t * 81) + 0.22 * rnd()
      const taper = Math.min(1, 5 * t, 7 * (1 - t) + 0.08)
      const a = pts[i - 1],
        b = pts[i],
        c = foot[i - 1],
        d = foot[i]
      if (depth > 1) {
        ctx.beginPath()
        for (const p of [a, b, d, c]) ctx.lineTo(...p)
        ctx.fillStyle = tint
        ctx.globalAlpha = f * taper * 0.86
        ctx.fill()
        stroke([c, d], 1.25, '#00c6cc', 0.65 * f * taper)
        if (depth > 30 && chips() < 0.29) {
          const t = chips(),
            x = a[0] + (c[0] - a[0]) * t,
            y = a[1] + (c[1] - a[1]) * t
          for (let j = 0; j < 7; j++) {
            ctx.globalAlpha = chips() * 0.48
            ctx.fillStyle = '#b7e933'
            ctx.fillRect(x + (chips() - 0.5) * 9, y + (chips() - 0.5) * 6, 0.6 + 2 * chips(), 0.4 + chips())
          }
        }
        if (rnd() > 0.64) stroke([a, c], 0.65, '#00897b', rnd() * 0.44 * taper)
      }
      const hot = f * taper * glow
      stroke([a, b], Math.max(0.7, width * (0.56 + 0.46 * f) * taper), '#ff480a', hot)
      if (width > 1.8) {
        stroke([a, b], width * 2.6, '#aa9200', hot * 0.11)
        if (rnd() < 0.36) stroke([a, b], 0.75, '#ff9600', hot * 0.44)
      }
    }
    if (branch && width > 1) {
      const count = Math.floor(2 + rnd() * 6)
      for (let j = 0; j < count; j++) {
        const i = Math.floor((0.08 + 0.82 * rnd()) * pts.length),
          [x, y] = pts[i]
        const dir = Math.atan2(y1 - y0, (x1 - x0) * 2.4) + (rnd() > 0.5 ? 1 : -1) * (0.24 + rnd() * 1.3)
        const len = (0.015 + 0.18 * rnd() ** 2) * Math.min(1, length / 800)
        fault(
          x / 4096,
          y / 1536,
          x / 4096 + (len * Math.cos(dir)) / 2.4,
          y / 1536 + len * Math.sin(dir),
          width * 0.42,
          depth * 0.21,
          glow * 0.74,
          false,
        )
      }
    }
  }
  // Long pressure lines separated by large areas of clean black ice.
  fault(0.19, 1.08, 0.576, 0.22, 3.1, 62, 1.02)
  fault(0.295, 1.02, 0.396, 0.61, 1.35, 14, 0.65)
  fault(0.036, 0.48, 0.858, 0.88, 1.7, 76, 0.48)
  fault(0.475, 0.696, 0.563, 0.501, 1.15, 9, 0.41)
  fault(0.732, 1.12, 0.55, 0.314, 1.35, 24, 0.64)
  fault(0.48, 0.482, 0.921, 0.305, 2.5, 49, 0.82)
  fault(0.69, 0.404, 0.96, 0.698, 1.04, 16, 0.45)
  fault(0.12, 0.224, 0.474, 0.375, 1.3, 9, 0.72)
  fault(0.343, 0.402, 0.52, 0.118, 1.25, 7, 0.62)
  for (let i = 0; i < 43; i++) {
    const x = rnd(),
      y = rnd() ** 1.65,
      span = 0.035 + 0.3 * rnd(),
      a = rnd() * Math.PI * 2
    fault(x, y, x + Math.cos(a) * span, y + Math.sin(a) * span, 0.5 + rnd(), rnd() * 17, 0.12 + 0.4 * rnd(), false)
  }
  // Sparse groups of small bubbles caught at different depths.
  for (let i = 0; i < 240; i++) {
    const x = rnd() * 4096,
      v = 0.11 + 0.9 * rnd(),
      y = v * 1536
    const size = (0.85 + 9 * rnd() ** 4) * v
    for (let j = 0; j < 14; j++) {
      const r = size * (0.14 + 0.84 * rnd() ** 3)
      ctx.beginPath()
      ctx.ellipse(
        x + (rnd() - 0.5) * size * 15,
        y + (rnd() - 0.5) * size * 7,
        r,
        r * (0.17 + 0.36 * v),
        0.13 * (x / 2048 - 1),
        0,
        2 * Math.PI,
      )
      ctx.globalAlpha = 0.1 + 0.62 * rnd()
      ctx.fillStyle = '#9ec963'
      ctx.fill()
    }
  }
  return canvas
}

async function createIce(gl, view, small) {
  const noise = await iceNoise(),
    map = await iceOrders(noise)
  await breath()
  const cuts = iceFractures(small)
  await breath()
  const zScale = Math.min(1.64 * view.eye, (0.96 * view.eye) / Math.tan(view.pitch + view.halfV))
  const scale = [0.44, zScale]
  function texture(source, repeat, mips) {
    const tex = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, tex)
    if (source.data) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, source.w, source.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, source.data)
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source)
    for (const key of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
      gl.texParameteri(gl.TEXTURE_2D, key, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR)
    if (mips) gl.generateMipmap(gl.TEXTURE_2D)
    return tex
  }
  const textures = [
    texture(map, false, false),
    texture({ data: noise, w: 512, h: 512 }, true, true),
    texture(cuts, false, true),
  ]
  let enabled = true
  const params = new Float32Array(4),
    marks = [],
    hits = new Float32Array(16)
  // iceOrders is bounded by 9/255 and 246/255. Include its .005 edge
  // filter and leave the entire zero-cover interval to the water program.
  const active = () => enabled && params[0] > 0.03 && params[1] < 0.97
  function year(p) {
    const phase = p < 0.5 ? p + 1 : p
    const clamp = (x) => Math.max(0, Math.min(1, x))
    params[0] = clamp((phase - 0.76) / 0.08)
    params[1] = clamp((phase - 0.95) / 0.08)
    params[2] = smooth(0.772, 0.874, phase) * (1 - smooth(0.913, 1.005, phase))
    params[3] = 0.28 + 0.72 * smooth(0.761, 0.85, phase) * (1 - smooth(0.95, 1.03, phase))
    if (!active()) marks.length = 0
  }
  function project(x, z) {
    return [0.5 + (scale[0] * x) / z, scale[1] / z]
  }
  // Same texels, coordinate warp and 50% contour as iceCover in the fragment shader.
  function isIce(x, z) {
    if (!active() || z <= 0) return false
    const [a, b] = project(x, z),
      sample = (u, v, k) => iceSample(map.data, map.w, map.h, u, v, k)
    const u = a - (0.025 + (sample(a, b, 2) - 0.5) * 0.081) * params[1] * b
    const v = b - (-0.014 + (sample(a, b, 3) - 0.5) * 0.096) * params[1] * b
    const order = (k) => Math.round(sample(u, v, k) * 65535) / 65535
    return params[0] >= order(0) && params[1] <= order(1)
  }
  function hit(x, z, t) {
    const [u, v] = project(x, z)
    marks.unshift({ u, v, t, seed: 1 + 6 * Math.abs(Math.sin(x * 11 + z * 37 + t)) })
    if (marks.length > 4) marks.pop()
  }
  function bind(u, t) {
    while (marks.length && t - marks[marks.length - 1].t > 4.2) marks.pop()
    gl.uniform4fv(u.uIce, params)
    gl.uniform2fv(u.uIceScale, scale)
    gl.uniform1i(u.uBreaks, marks.length)
    if (marks.length) {
      marks.forEach((m, i) => hits.set([m.u, m.v, t - m.t, m.seed], 4 * i))
      gl.uniform4fv(u.uBreak, hits)
    }
    ;[u.uIceMap, u.uIceGrain, u.uIceCuts].forEach((uniform, i) => {
      gl.activeTexture(gl.TEXTURE0 + 7 + i)
      gl.bindTexture(gl.TEXTURE_2D, textures[i])
      gl.uniform1i(uniform, 7 + i)
    })
  }
  return {
    active,
    year,
    isIce,
    hit,
    bind,
    enable(value) {
      enabled = !!value
      if (!enabled) marks.length = 0
    },
  }
}

// ---------------------------------------------------------------- lake

export async function createLake(canvas, { view = 'alt', seed = 0, onSurfaceTap, camera, beforeFrame, onlost, night = true, fine = true, hold } = {}) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' })
  if (gl) await breath() // 建画布本身就要停一下，后面的事都另起一帧
  if (!gl || !gl.getExtension('EXT_color_buffer_float')) throw new Error('WebGL2 float targets unavailable')
  gl.getExtension('OES_texture_float_linear')
  gl.getExtension('KHR_parallel_shader_compile')
  const aniso = gl.getExtension('EXT_texture_filter_anisotropic')
  const V = VIEWS[view] || VIEWS.alt
  const small = matchMedia('(pointer: coarse)').matches
  const bedRes = small || !fine ? '-2k' : ''

  // 等显卡把手上的活干完再往下走。直接去问它要结果，页面会跟着一起卡住
  const caughtUp = async () => { const s = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush(); for (let i = 0; i < 90; i++) { await new Promise((ok) => setTimeout(ok, 12)); if (gl.getSyncParameter(s, gl.SYNC_STATUS) === gl.SIGNALED) break } gl.deleteSync(s) }
  const progs = {}
  for (const [k, ...src] of [['sky', SKY_FS], ['sim', SIM_FS], ['water', WATER_FS], ['part', PART_FS, PART_VS]]) { progs[k] = compile(gl, ...src); await breath() }
  // --- LAKE ICE 3/3. Separate shader keeps the warm-season program unchanged.
  progs.frozen = compile(gl, WATER_FS.replace('#version 300 es', '#version 300 es\n#define ICE'))
  await hold // 前面都不用下载；贴图等更要紧的先下完
  let [bed, bedN, photos, ice, milky, crisp] = await Promise.all([
    // 4K pebbles (albedo + height in alpha, and normals); phones get 2K to save GPU memory
    loadTexture(gl, `assets/bed${bedRes}.webp`, true, aniso),
    loadTexture(gl, `assets/bed_nor${bedRes}.webp`, false, aniso),
    loadPhotos(gl).catch((e) => { console.warn('Photo sky unavailable, using procedural sky', e); return null }),
    createIce(gl, V, small),
    night ? imageTexture(gl, `assets/sky/stars${small ? '-small' : ''}.webp`, { mips: true, repeatS: true }).catch(() => null) : null,
    night ? imageTexture(gl, `assets/land-night${small ? '-small' : ''}.webp`, { premultiply: true, mips: true }).catch(() => null) : null,
  ])
  if (!milky || !crisp || !photos) night = false
  const letGo = () => { if (decoder) { decoder.terminate(); decoder = null } }
  if (bedRes === (small ? '-2k' : '')) letGo()
  // 着色器在后台编完再问结果，不然会卡住等它
  const parallel = gl.getExtension('KHR_parallel_shader_compile')
  if (parallel) for (let i = 0; i < 400 && !Object.values(progs).every((p) => gl.getProgramParameter(p, parallel.COMPLETION_STATUS_KHR)); i++) await new Promise((ok) => setTimeout(ok, 16))
  await caughtUp()
  const U = {}
  for (const [k, p] of Object.entries(progs)) { checkProgram(gl, p); U[k] = uniforms(gl, p); await breath() }

  const vao = gl.createVertexArray()
  gl.bindVertexArray(vao)
  const sky = target(gl, SKY_W, SKY_H, true)
  const sim = [target(gl, SIM_N, SIM_N), target(gl, SIM_N, SIM_N)]
  await caughtUp()
  for (const t of sim) { gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT) }
  const waves = makeWaves()
  // 每个着色器第一次画都要再准备一下：一次一个，先画一个点
  for (const [k, p] of Object.entries(progs)) {
    await caughtUp()
    gl.useProgram(p); gl.bindFramebuffer(gl.FRAMEBUFFER, k === 'sky' ? sky.fb : k === 'sim' ? sim[0].fb : null); gl.viewport(0, 0, 1, 1)
    gl.drawArrays(k === 'part' ? gl.POINTS : gl.TRIANGLES, 0, k === 'part' ? 1 : 3)
  }
  await caughtUp()
  gl.bindFramebuffer(gl.FRAMEBUFFER, sim[0].fb); gl.clear(gl.COLOR_BUFFER_BIT)

  // ------------ state
  let hours = 12
  let landLight = [1, 1, 1]
  let skyZenith = 0.15
  let L = lighting(hours)
  let skyDirty = true
  let lastSky = 0
  const wind = [0, 0]
  let simAwakeUntil = -1
  let simAcc = 0
  const splats = []
  const ripples = []
  let pr = 1
  const cam = { eye: [0, V.eye, 0], fwd: [0, 0, 1], up: [0, 1, 0], right: [1, 0, 0], tanH: 1, tanV: 1 }

  let dynScale = 1
  // 在桌前只露出上面一截湖，下面被桌子挡着不画：省下来的像素用来把这一截画细，总数不超过湖边。镜头一推开就换回原来的细度
  const touch = matchMedia('(pointer: coarse)').matches, peek = () => cam.cut < canvas.clientHeight * 0.5
  let near = false
  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight
    const dpr = window.devicePixelRatio || 1
    const coarse = touch
    look(w, h); near = peek()
    // up to full Retina sharpness; dynScale backs off automatically if the GPU can't hold ~50 fps
    pr = Math.min(dpr, coarse ? (near ? 2.5 : 1.75) : 2, Math.sqrt((coarse ? 2.2e6 : 4.6e6) * (near ? 2 : 1) / (w * h))) * dynScale
    canvas.width = Math.round(w * pr)
    canvas.height = Math.round(h * pr)
    look(w, h)
    once = true
  }
  function look(w, h) {
    const p = V.pitch
    cam.fwd = [0, -Math.sin(p), Math.cos(p)]
    cam.up = [0, Math.cos(p), Math.sin(p)]
    let tanV = Math.tan(V.halfV)
    const aspect = w / h
    tanV = Math.min(tanV, Math.tan(V.maxHalfH) / aspect)
    cam.tanV = tanV
    cam.tanH = tanV * aspect
    cam.eye = [0, V.eye, 0]; cam.right = [1, 0, 0]
    cam.box = [0, 0, w, h]; cam.port = [0, 0, canvas.width, canvas.height]; cam.cut = h
    const shot = camera?.(w, h, h / 2 / tanV)
    if (shot) aim(shot, w, h)
  }
  // 镜头不在湖边时：shot = { eye, pitch, yaw, f 焦距, cx cy 画面中心, cut 这条线以下被桌子挡住 }，长度都是 CSS 像素。
  // 不给 shot 就是原来的镜头，一个数都不变。
  function aim({ eye, pitch, yaw, f, cx, cy, cut }, w, h) {
    const sp = Math.sin(pitch), cp = Math.cos(pitch), sy = Math.sin(yaw), cy0 = Math.cos(yaw)
    cam.eye = eye; cam.fwd = [sy * cp, -sp, cy0 * cp]; cam.up = [sy * sp, cp, cy0 * sp]; cam.right = [cy0, 0, -sy]
    const hw = Math.max(cx, w - cx), hh = Math.max(cy, h - cy), k = canvas.width / w
    cam.tanH = hw / f; cam.tanV = hh / f
    cam.box = [cx - hw, cy - hh, hw * 2, hh * 2]
    cam.port = [Math.round((cx - hw) * k), canvas.height - Math.round((cy + hh) * k), Math.round(hw * 2 * k), Math.round(hh * 2 * k)]
    cam.cut = Math.min(h, Math.max(0, cut))
  }
  let once = false
  resize()

  function ray(x, y) {
    const nx = ((x - cam.box[0]) / cam.box[2]) * 2 - 1, ny = 1 - ((y - cam.box[1]) / cam.box[3]) * 2
    const d = [0, 1, 2].map((i) => cam.fwd[i] + nx * cam.tanH * cam.right[i] + ny * cam.tanV * cam.up[i])
    const l = Math.hypot(...d)
    return d.map((v) => v / l)
  }

  // Screen point → water plane (metres), or null for sky/land.
  function worldAt(x, y) {
    const d = ray(x, y)
    if (d[1] >= -0.002) return null
    const t = -cam.eye[1] / d[1]
    if (t > 2500) return null
    return [cam.eye[0] + d[0] * t, cam.eye[2] + d[2] * t]
  }

  function project(wx, wz) {
    const v = [wx - cam.eye[0], -cam.eye[1], wz - cam.eye[2]]
    const z = v[0] * cam.fwd[0] + v[1] * cam.fwd[1] + v[2] * cam.fwd[2]
    if (z <= 0.01) return null
    const px = (v[0] * cam.right[0] + v[1] * cam.right[1] + v[2] * cam.right[2]) / (z * cam.tanH)
    const py = (v[0] * cam.up[0] + v[1] * cam.up[1] + v[2] * cam.up[2]) / (z * cam.tanV)
    return [cam.box[0] + (px * 0.5 + 0.5) * cam.box[2], cam.box[1] + (0.5 - py * 0.5) * cam.box[3]]
  }

  const inPatch = (x, z) => x > -SIM_SIZE / 2 + 0.6 && x < SIM_SIZE / 2 - 0.6 && z > 0.3 && z < SIM_SIZE - 0.6
  const toUv = (x, z) => [(x + SIM_SIZE / 2) / SIM_SIZE, z / SIM_SIZE]
  const now = () => performance.now() / 1000

  function splat(x, z, radius, height, vel) {
    const [u, v] = toUv(x, z)
    splats.push([u, v, radius / SIM_SIZE, height, vel])
    simAwakeUntil = now() + SIM_SLEEP_S
  }

  function farRipple(x, z, strength) {
    ripples.push({ x, z, t0: now(), s: strength })
    if (ripples.length > MAX_RIPPLES) ripples.shift()
  }

  // Drop: a puncture now, the outward ring 78 ms later. Longer holds splash harder.
  function tap(x, z, holdMs = 0) {
    const frozen = ice.isIce(x, z)
    if (frozen) ice.hit(x, z, now())
    onSurfaceTap?.(frozen ? 'ice' : 'water', x, z)
    if (frozen) return
    const hold = Math.min(holdMs, 400)
    const k = (0.82 + (hold / 400) * 0.35) * V.ripple
    if (!inPatch(x, z)) return farRipple(x, z, k * 0.9)
    const r = 0.07 + 0.012 * z
    splat(x, z, r * 0.6, -0.16 * k, -0.05 * k)
    setTimeout(() => { if (!ice.isIce(x, z)) splat(x, z, r, 0, -0.06 * k) }, 78)
  }

  let lastFarDrag = 0
  function drag(x0, z0, x1, z1, dt) {
    const len = Math.hypot(x1 - x0, z1 - z0)
    const speed = len / Math.max(dt, 1e-3)
    if (!inPatch(x1, z1)) {
      if (ice.isIce(x1, z1)) return
      if (performance.now() - lastFarDrag > 240) { lastFarDrag = performance.now(); farRipple(x1, z1, Math.min(0.7, 0.2 + 0.06 * speed) * V.ripple) }
      return
    }
    const E = Math.min(2.8, 0.25 + 0.32 * speed) * V.ripple
    const step = 0.035
    const n = Math.min(24, Math.max(1, Math.ceil(len / step)))
    for (let i = 1; i <= n; i++) {
      const t = i / n
      const x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t
      if (ice.isIce(x, z)) continue
      splat(x, z, 0.045 + 0.008 * z, -0.012 * E * (len / n / step), -0.02 * E * (len / n / step))
    }
  }

  // Hold: a gentle pressure dimple while the pointer is down.
  function press(x, z, amount) {
    if (!inPatch(x, z) || ice.isIce(x, z)) return
    splat(x, z, 0.06, -0.004 * amount, 0)
  }

  // The year: season weights, weather and the day of year that sets the sun's path.
  let season = { weights: [1, 0, 0, 0], rain: 0, snow: 0, petals: 0, petalsFloat: 0, leaves: 0, leavesFloat: 0, overcast: 0, breeze: 40, doy: 80 }
  const drift = [0, 0]
  function setYear(state) {
    season = state
    ice.year(state.phase)
    if (photos && Math.abs(state.doy - photos.timelineDoy) > 3) {
      photos.timeline = keyTimeline(photos.meta.keys, state.doy)
      photos.timelineDoy = state.doy
    }
    hours = ((state.hours % 24) + 24) % 24
    L = lighting(hours, state.doy)
    if (night) L = nightfall(L, hours)
    L.breeze = state.breeze
    const clear = 1 - 0.92 * Math.pow(state.overcast, 0.7) // clouds swallow the direct sun
    L.sunPow *= clear
    L.sunset *= clear
    skyDirty = true
  }

  function setHours(h) {
    if (Math.abs(h - hours) < 1e-4) return
    hours = ((h % 24) + 24) % 24
    L = lighting(hours, season.doy)
    if (night) L = nightfall(L, hours)
    skyDirty = true
  }

  function renderSky(t) {
    const p = progs.sky, u = U.sky
    gl.useProgram(p)
    gl.bindFramebuffer(gl.FRAMEBUFFER, sky.fb)
    gl.viewport(0, 0, SKY_W, SKY_H)
    gl.uniform3fv(u.uSun, L.sun)
    gl.uniform3fv(u.uMoon, L.moon)
    gl.uniform3fv(u.uSunCol, L.sunCol)
    gl.uniform1f(u.uSunI, 20)
    gl.uniform1f(u.uMoonI, L.moonPow > 0 && L.sun[1] < 0 ? 20 * 0.0016 : 0)
    const blend = skyUniforms(u, 0)
    if (photos) {
      const { a, b, t: mix } = blend
      const zen = a.zenith.map((v, i) => v + (b.zenith[i] - v) * mix)
      const ref = photos.meta.land.refZenith
      const direct = L.sunPow * smooth(-2, 25, L.altDeg) * 0.45
      landLight = zen.map((v, i) => 0.6 * Math.min(1.3, v / ref[i]) + direct * L.sunCol[i] + 0.2 * L.moonPow * [0.55, 0.68, 1][i])
      if (L.dark) landLight = landLight.map((v, i) => v + ([0.0128, 0.0206, 0.0368][i] - v) * L.dark)
      skyZenith = 0.2126 * zen[0] + 0.7152 * zen[1] + 0.0722 * zen[2]
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, sky.tex)
    gl.generateMipmap(gl.TEXTURE_2D)
    lastSky = t
    skyDirty = false
  }

  // Uniforms of the shared sky chunk; the two photo keyframes go on texture units `unit` and `unit + 1`.
  function skyUniforms(u, unit) {
    gl.uniform1f(u.uCloud, 1.25 + seed * 0.12 + season.overcast * 0.8)
    gl.uniform1f(u.uOvercast, season.overcast * 0.85)
    gl.uniform2fv(u.uWind, wind)
    gl.uniform1f(u.uCloudSeed, seed * 13.7)
    gl.uniform1f(u.uPhotoOn, photos ? 1 : 0)
    gl.uniform4f(u.uNight4, L.dark ?? 0, L.stars ?? 0, trail, night ? Math.max(1e-4, (2 * cam.tanV) / cam.port[3]) : 0)
    gl.activeTexture(gl.TEXTURE0 + 10); gl.bindTexture(gl.TEXTURE_2D, milky || null); gl.uniform1i(u.uMilky, 10)
    gl.activeTexture(gl.TEXTURE0 + 11); gl.bindTexture(gl.TEXTURE_2D, crisp || null); gl.uniform1i(u.uLandN, 11)
    if (!photos) return null
    const blend = blendAt(photos.timeline, hours)
    gl.uniform4f(u.uRange, blend.a.lo, blend.a.hi, blend.b.lo, blend.b.hi)
    gl.uniform1f(u.uMix, blend.t)
    // every keyframe was shot with the sun at 216°; turn the photo so its glow sits on our sun
    gl.uniform1f(u.uRot, 216 * DEG - Math.atan2(L.sun[0], L.sun[2]))
    ;[blend.a.tex, blend.b.tex].forEach((tex, i) => { gl.activeTexture(gl.TEXTURE0 + unit + i); gl.bindTexture(gl.TEXTURE_2D, tex) })
    gl.uniform1i(u.uKeyA, unit)
    gl.uniform1i(u.uKeyB, unit + 1)
    return blend
  }

  let trail = 0, starsWas = null
  let cur = 0
  function stepSim(n) {
    const p = progs.sim, u = U.sim
    gl.useProgram(p)
    gl.viewport(0, 0, SIM_N, SIM_N)
    gl.uniform2f(u.uTx, 1 / SIM_N, 1 / SIM_N)
    gl.activeTexture(gl.TEXTURE0)
    gl.uniform1i(u.uS, 0)
    for (let i = 0; i < n; i++) {
      const batch = splats.splice(0, 16)
      gl.uniform1i(u.uN, batch.length)
      if (batch.length) {
        const a = new Float32Array(64), b = new Float32Array(32)
        batch.forEach((s, j) => { a.set([s[0], s[1], s[2], 0], j * 4); b.set([s[3], s[4]], j * 2) })
        gl.uniform4fv(u.uSplat, a)
        gl.uniform2fv(u.uAmt, b)
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, sim[1 - cur].fb)
      gl.bindTexture(gl.TEXTURE_2D, sim[cur].tex)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      cur = 1 - cur
    }
  }

  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  let waveTime = 0
  let last = now()
  let raf = 0
  let onFirstFrame = null
  let frames = 0
  let frameTimes = 0, frameCount = 0
  let breezeNow = L.breeze

  function frame() {
    raf = 0
    if (running) raf = requestAnimationFrame(frame)
    once = false
    const t = now()
    const dt = Math.min(0.1, t - last)
    last = t
    beforeFrame?.(dt)
    waveTime += dt * (reduced ? 0.28 : 1)
    breezeNow += (L.breeze - breezeNow) * Math.min(1, dt * 2)
    wind[0] += dt * (0.0009 + breezeNow * 0.00003)
    wind[1] += dt * 0.0004
    drift[0] += dt * 0.045; drift[1] -= dt * 0.028 // a slow current toward the near shore
    frameTimes += dt; frameCount++
    if (frameCount === 90) {
      const avg = frameTimes / frameCount
      if (avg > 1 / 48 && dynScale > 0.55) { dynScale *= 0.85; resize() }
      else if (avg < 1 / 58 && dynScale < 1) { dynScale = Math.min(1, dynScale * 1.08); resize() }
      frameTimes = 0; frameCount = 0
    }
    const w = canvas.clientWidth, h = canvas.clientHeight
    if (camera) { look(w, h); if (peek() !== near) resize() }
    // 时间快走时星星拖出一小段光迹
    const moved = night && starsWas !== null ? L.stars - starsWas : 0, lap = (2 * Math.PI) / 3
    const turned = Math.abs(moved - lap * Math.round(moved / lap)) / Math.max(dt, 1 / 120)
    starsWas = L.stars ?? null
    trail = turned > 0.08 && turned < 4 ? Math.min(0.09, (turned - 0.08) * 0.05) : 0
    if (skyDirty || t - lastSky > 0.25) renderSky(t)

    if (t < simAwakeUntil || splats.length) {
      simAcc += dt * SIM_HZ
      const n = Math.min(4, Math.floor(simAcc))
      simAcc = Math.min(simAcc - n, 4)
      if (splats.length > 64) splats.splice(0, splats.length - 64)
      if (n) stepSim(n)
    }
    for (let i = ripples.length - 1; i >= 0; i--) if (t - ripples[i].t0 > 10) ripples.splice(i, 1)

    const pass = ice.active() ? 'frozen' : 'water'
    const p = progs[pass], u = U[pass]
    gl.useProgram(p)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(...cam.port)
    const hidden = Math.floor((h - cam.cut) * canvas.height / h)
    if (hidden > 0) { gl.enable(gl.SCISSOR_TEST); gl.scissor(0, hidden, canvas.width, canvas.height - hidden) }
    gl.uniform2f(u.uRes, canvas.width, canvas.height)
    gl.uniform2f(u.uTan, cam.tanH, cam.tanV)
    gl.uniform3fv(u.uEye, cam.eye)
    gl.uniform3fv(u.uFwd, cam.fwd)
    gl.uniform3fv(u.uUp, cam.up)
    gl.uniform3fv(u.uRight, cam.right)
    gl.uniform1f(u.uPixAng, (2 * cam.tanV) / cam.port[3])
    gl.uniform1f(u.uTime, waveTime)
    gl.uniform1f(u.uWaveAmp, 0.62 * ((0.62 * Math.max(0.12, breezeNow)) / 88 + 0.06))
    gl.uniform1f(u.uBreeze, breezeNow)
    gl.uniform4fv(u.uW, waves.w)
    gl.uniform2fv(u.uW2, waves.w2)
    const rip = new Float32Array(MAX_RIPPLES * 4)
    ripples.forEach((r, i) => rip.set([r.x, r.z, t - r.t0, r.s], i * 4))
    gl.uniform4fv(u.uRip, rip)
    gl.uniform3fv(u.uSun, L.sun)
    gl.uniform3fv(u.uSunCol, L.sunCol)
    gl.uniform3fv(u.uMoon, L.moon)
    gl.uniform3fv(u.uMoonCol, [0.55, 0.68, 1])
    gl.uniform1f(u.uSunPow, L.sunPow)
    gl.uniform1f(u.uMoonPow, L.moonPow)
    gl.uniform1f(u.uNight, L.night)
    gl.uniform1f(u.uDay, L.daylight)
    gl.uniform1f(u.uSunset, L.sunset)
    gl.uniform1f(u.uStars, L.night * (1 - 0.5 * L.moonPow / 0.05) * (1 - (L.dark ?? 0)))
    // eye adaptation: dusk and night are lifted toward a readable, moonlit look (the original brightens nights ~6×)
    const adapt = photos ? Math.min(10, Math.max(1, Math.pow(0.15 / skyZenith, 0.47))) : 1 + L.night * 5
    gl.uniform1f(u.uExposure, L.dark ? Math.exp(Math.log(0.78 * adapt) * (1 - L.dark) + Math.log(NIGHT_EXPOSURE) * L.dark) * (1 + 2.1 * L.dark * (1 - L.dark)) : 0.78 * adapt)
    gl.uniform1f(u.uSeed, seed)
    gl.uniform1f(u.uDepth, V.depth)
    gl.uniform1f(u.uClarity, V.clarity * 0.5 + L.clarity * 0.5)
    gl.uniform1f(u.uSimOn, t < simAwakeUntil + 4 ? 1 : 0)
    gl.uniform1f(u.uSimScale, 9)
    gl.uniform4fv(u.uSeason, season.weights)
    gl.uniform4f(u.uWeather, season.rain * (1 - 0.6 * (L.dark ?? 0)), season.snow, season.petalsFloat, season.leavesFloat)
    gl.uniform2fv(u.uDrift, drift)
    gl.uniform1f(u.uLandOn, photos ? 1 : 0)
    if (photos) {
      const g = photos.meta.land
      gl.uniform3f(u.uLandGeo, g.elTop * DEG, g.elBottom * DEG, g.white)
      gl.uniform3fv(u.uLandLight, landLight)
    }
    if (ice.active()) ice.bind(u, t)
    skyUniforms(u, 5)
    const texs = [['uSky', sky.tex], ['uBed', bed], ['uBedN', bedN], ['uSim', sim[cur].tex], ['uLand', photos ? photos.landTex : bed]]
    texs.forEach(([name, tex], i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(u[name], i) })
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    gl.activeTexture(gl.TEXTURE0)
    drawWeather()
    if (hidden > 0) gl.disable(gl.SCISSOR_TEST)

    if (++frames === 2 && onFirstFrame) onFirstFrame()
  }

  const PART_COUNTS = [1400, 2800, 380, 170] // rain, snow, petals, leaves at full strength
  function drawWeather() {
    const clear = 1 - 0.75 * (L.dark ?? 0) // 夜里云薄，雨雪也稀
    const amounts = [season.rain * clear, season.snow * clear, season.petals, season.leaves]
    if (amounts.every((a) => a < 0.01)) return
    const p = progs.part, u = U.part
    gl.useProgram(p)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)
    gl.uniform3fv(u.uEye, cam.eye); gl.uniform3fv(u.uFwd, cam.fwd); gl.uniform3fv(u.uUp, cam.up); gl.uniform3fv(u.uRight, cam.right)
    gl.uniform2f(u.uTan, cam.tanH, cam.tanV)
    gl.uniform1f(u.uTime, waveTime)
    gl.uniform1f(u.uViewH, cam.port[3])
    // particles draw after tone mapping, so tint them to the scene's brightness directly
    const light = Math.min(1, 0.12 + 0.85 * L.daylight * (1 - 0.35 * season.overcast) + 0.25 * L.night * L.moonPow / 0.05)
    const warm = L.sunset * 0.25
    const tint = [light * (1 + warm * 0.3), light, light * (1 - warm * 0.4)]
    if (L.dark) [0.5, 0.62, 0.82].forEach((v, i) => { tint[i] += (v - tint[i]) * L.dark })
    gl.uniform3fv(u.uCol, [0.72, 0.78, 0.86, 0.96, 0.98, 1, 1, 1, 1, 1, 1, 1].map((v, i) => v * tint[i % 3]))
    amounts.forEach((a, kind) => {
      const n = Math.round(PART_COUNTS[kind] * a)
      if (n < 1) return
      gl.uniform1i(u.uKind, kind)
      gl.drawArrays(gl.POINTS, 0, n)
    })
    gl.disable(gl.BLEND)
  }

  let running = false
  function start() { if (running) return; running = true; last = now(); frameTimes = frameCount = 0; cancelAnimationFrame(raf); raf = requestAnimationFrame(frame) }
  function stop() { running = false; cancelAnimationFrame(raf); raf = 0; if (once) step() }
  // 停着的时候只补画一帧
  function step() { if (!running && !raf) { last = now(); raf = requestAnimationFrame(frame) } }
  addEventListener('resize', () => { resize(); step() })
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); stop(); onlost?.() })

  return {
    ready: new Promise((res) => { onFirstFrame = res; start() }),
    setHours,
    setYear,
    get lighting() { return L },
    get breeze() { return breezeNow },
    worldAt, project, tap, drag, press,
    isIce: ice.isIce, setIceEnabled: ice.enable,
    start, stop, step,
    flow(h) { wind[0] += h * 0.05; wind[1] += h * 0.012 }, // 时间快走 h 小时，云也走这么久
    // 桌前看不清水底，先用 2K 的石头；到了湖边再换成 4K 的
    async sharpen(busy) {
      if (small || fine) return
      fine = true
      try {
        const [a, b] = await Promise.all([loadTexture(gl, 'assets/bed.webp', true, aniso, busy), loadTexture(gl, 'assets/bed_nor.webp', false, aniso, busy)])
        gl.deleteTexture(bed); gl.deleteTexture(bedN); bed = a; bedN = b
      } catch { fine = false } finally { letGo() }
    },
    // 立刻画一帧，趁还没清掉抄到 ctx 上
    copy(ctx) { const r = running, id = raf; running = false; frame(); running = r; raf = id; ctx.drawImage(canvas, 0, 0, ctx.canvas.width, ctx.canvas.height) },
    calm() { breezeNow = L.breeze }, // 刚接上时风直接是这一季的，不从正午的大风慢慢落下来
    get camera() { return cam },
  }
}
