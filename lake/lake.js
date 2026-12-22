/*
 * Lake Isola / seasonal plates. One camera in panorama coordinates for land,
 * its reflection and the picking plane. Only the water runs every frame.
 *
 * 正式站的改动：昼夜切换很快（开灯 .06 秒、关灯 .13 秒），另一半昼夜可以提前备好；
 * onlayout / onlight 把镜头和光的进度交给页面，灯绳才能和桌子同一帧走；转屏时旧图用旧取景撑到新图就位。
 */
const base = new URL('.',import.meta.url)
const names = ['spring','summer','autumn','winter']
const clamp = (x,lo=0,hi=1)=>Math.min(hi,Math.max(lo,x))
const mix = (a,b,t)=>a+(b-a)*t
const smooth = t=>t*t*(3-2*t)
const seasonIndex = s=>{
  const k=typeof s==='number'?s:names.indexOf(s)
  if(!Number.isInteger(k)||k<0||k>3)throw new RangeError('season must be spring, summer, autumn, winter or 0–3')
  return k
}
// left edge, horizontal field / 360°, horizon, object-position, image aspect.
const framing = [
  { desk:[.515,.2782,.369,.6,.8], lake:[.521,.26,.518,.5,.5], field:[.515,.2782,4384,1392], ratio:16/9 },
  { desk:[.582,.129,.375,.6,.3], lake:[.578,.138,.465,.5,.5], field:[.578,.138,1544,2000], ratio:1440/3120 }
]
function camera(W,H,mobile,t){
  const {desk,lake,field,ratio}=framing[+mobile]
  const w=Math.max(W,H*ratio),h=w/ratio
  const x=(W-w)*mix(desk[3],lake[3],t), y=(H-h)*mix(desk[4],lake[4],t)
  const left=mix(desk[0],lake[0],t),span=mix(desk[1],lake[1],t)
  const hr=mix(desk[2],lake[2],t), shore=y+h*hr
  const u=w*field[1]/span, v=u*field[3]/field[2], a=x+(field[0]-left)*w/span
  const z=1+t*(.46+t*.32),pivot=.42
  const tx=(W-w)*desk[3]+(1-z)*pivot*w,ty=(H-h)*desk[4]+(1-z)*desk[2]*h+H*t*1.31
  return {W,H,w,h,x,y,hr,span,left,shore,u,v,a,tx,ty,z}
}
// Water colour, surface slope, reflected light longitude, angular elevation,
// radiance.
const palettes=[
  [[.022,.068,.075,.535,.603,.083,.19],[.104,.345,.315,.519,.614,.089,.38]],
  [[.006,.038,.070,.654,.666,.104,.30],[.023,.287,.295,.659,.651,.103,.67]],
  [[.051,.032,.060,.573,.642,.086,.24],[.116,.093,.108,.712,.6315,.0312,1]],
  [[.006,.027,.052,.49,.651,.11,0],[.077,.212,.297,.463,.632,.119,.115]]
]
const wood = [
  ['brightness(1.02) saturate(.94)','brightness(1.025) saturate(.93)'],
  ['brightness(1.005) saturate(1.035)','brightness(1.033) saturate(1.06)'],
  ['sepia(.074) saturate(1.145)','sepia(.17) saturate(1.17) brightness(.983)'],
  ['none','none']
]
const VERT='#version 300 es\n'+
'out vec2 st;void main(){vec2 v=vec2((gl_VertexID<<1)&2,gl_VertexID&2);st=vec2(v.x,1.-v.y);gl_Position=vec4(v*2.-1.,0,1);}'
const FRAG = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 st;
out vec4 pixel;
uniform sampler2D field0,field1,windMap;
uniform vec4 atlas,screen,bottomA,bottomB,lightingA,lightingB;
uniform vec4 wakes[12];
uniform vec4 lens;
uniform float seconds,blend;
uniform int count;
float bell(float x){return exp2(-1.442695*x*x);}
float N(vec2 p){return texture(windMap,(p+.5)/512.).x;}
vec3 glints(vec4 sun,vec2 ray,float d,float crest){
  float dx=ray.x-sun.x;
  float trail=bell(dx/(.00185+d*.0115))*smoothstep(.6*sun.y,1.13*sun.y,ray.y);
  vec3 colour=mix(vec3(.51,.741,.996),vec3(1.,.765,.392),sun.w);
  return colour*sun.z*trail*(.077+.829*crest)*(1.-.21*sun.w);
}
// A ripple makes a bright bough into a short streak, rather than a
// high-contrast aliased point. Sample along both sides of the wave crest.
vec3 reflected(sampler2D source,vec2 uv,vec2 footprint,float strength){
  vec3 center=texture(source,uv).rgb;
  if(strength<=0.)return center;
  vec2 nearStep=footprint*vec2(1.,-.57);
  vec2 farStep=footprint*vec2(2.14,.72);
  vec3 smear=(texture(source,uv-nearStep).rgb+texture(source,uv+nearStep).rgb)*.207;
  smear+=(texture(source,uv-farStep).rgb+texture(source,uv+farStep).rgb)*.123;
  return mix(center,center*.34+smear,strength);
}
void main(){
  vec2 a=st*atlas.xy+atlas.zw;
  vec2 q=st*screen.xy+screen.zw;
  float d=clamp(q.y,0.,1.3);
  float ph=seconds*.8975979;
  float e=cos(ph),s=sin(ph);
  float z=1./(.124+d);
  float p=(q.x-.5)*lens.x*4.*z;
  // Projected chop is much shorter along the viewing ray. The seed sheet
  // contains periodic white noise; the octaves have independent velocities.
  float broad=N(vec2(7.*p+z+s*.28,21.*z+e*.31));
  float mid=N(vec2(23.*p+e*.54,79.*z+s*.56));
  float fine=N(vec2(43.*p+13.*z-s*.49,205.*z+e*.69));
  float w=N(vec2(11.*p,23.*z+s*.48));
  float ripple=sin(17.*p+307.*z+6.*mid+ph*2.);
  float wind=.23+.77*smoothstep(.125,.841,w);
  float capillary=N(vec2(118.*p+8.*z+e*.81,518.*z+s*.99))-.5;
  vec4 bed=mix(bottomA,bottomB,blend);
  float daytime=mix(lightingA.w,lightingB.w,blend);
  float footprint=abs(dFdy(z));
  // Attenuate only the octaves below the projected pixel footprint.
  vec4 pass=1.-daytime*smoothstep(vec4(.293),vec4(1.16),footprint*vec4(79.,205.,21.,518.));
  mid=.5+(mid-.5)*pass.x;fine=.5+(fine-.5)*pass.y;broad=.5+(broad-.5)*pass.z;
  capillary*=pass.w;
  ripple*=1.-daytime*smoothstep(.293,1.16,71.*footprint);
  vec4 seas=mix(vec4(.71,.48,.44,.205),vec4(.697,.38,.49,.12),daytime);
  float normal=(dot(seas,vec4(mid-.5,fine-.5,broad-.5,capillary))+(.067-.011*daytime)*ripple)*wind;
  float delta=normal*(.0003+.106*d)*(.263/lens.x)*bed.w;
  vec2 offset=delta*vec2(.106,-.595)*lens.yz;
  // World-space impacts, foreshortened toward the bank. Use the wave slope
  // for refraction and a signed Fresnel term to expose the moving crests.
  float sheen=0.;
  vec2 pos=vec2(a.x,(1.-a.y)*lens.y/lens.z);
  for(int i=0;i<12;i++){
    if(i>=count)break;
    vec4 wake=wakes[i];
    float age=seconds-wake.z;
    float scale=clamp(.22+1.45*wake.y,.22,.79);
    vec2 axis=(pos-wake.xy)*vec2(1.,1./scale);
    float reach=age*(.093+.146*scale)/(1.+age*.25);
    float r2=dot(axis,axis);
    if(r2>(reach+.038)*(reach+.038)) continue;
    float r=sqrt(r2);
    float period=(.011+.016*scale)*(1.+.145*age);
    float phase=(r-reach)/period;
    float amp=wake.w*bell((phase+.68)*.57)*smoothstep(-4.,-.55,phase)*(1.-smoothstep(.02,.88,phase));
    amp*=smoothstep(0.,.075,age)*(1.-smoothstep(.41,3.95,age))*smoothstep(.0,.009,d);
    float slope=sin(phase*6.2831853)*amp;
    vec2 direction=axis/max(.0008,r);
    offset+=slope*direction*vec2(.0068,-.023)*(1.+.41*d);
    sheen+=slope*(.42+.76*direction.y)+amp*.13;
  }
  vec2 refUV=clamp(a+offset,vec2(.00016),vec2(.99984,.99964));
  vec2 spread=vec2(.756+3.06*d,.676+1.307*d)*.26/(4096.*lens.x)*lens.yz;
  float streak=smoothstep(.0,.038,d);
  vec3 reflectance=reflected(field0,refUV,spread,lightingA.w*streak);
  if(blend>0.)reflectance=mix(reflectance,reflected(field1,refUV,spread,lightingB.w*streak),blend);
  float fresnel=clamp(.93-.199*d+delta*.85,0.,1.);
  vec3 water=mix(bed.rgb,reflectance*mix(vec3(.841,.938,.996),vec3(.737,.771,.811),daytime),fresnel);
  water+=vec3(.018,.027,.037)*(.35+mid*.63+(fine-.5)*(.266+d));
  float micro=(.016*capillary+.019*(fine-.5)+.023*ripple+.022*normal);
  water+=vec3(.81,.92,.973)*micro*(.267+.218*daytime)*smoothstep(.1,.5,d);
  // Low sun or moon, and short specular glints in the Milky Way's reflection.
  float slopeR=smoothstep(.106,.242,delta*1.8+(fine-.52)*.27+abs(normal)*.213+.138*ripple);
  vec2 ray=vec2(lens.w+q.x*lens.x+delta*.027+sheen*.0017,(1.-a.y)*lens.x*2./lens.z);
  vec3 path=glints(lightingA,ray,d,slopeR);
  if(blend>0.)path=mix(path,glints(lightingB,ray,d,slopeR),blend);
  water+=path;
  float stars=smoothstep(.268,.641,reflectance.g)*(1.-daytime);
  water+=vec3(.61,.787,.964)*stars*(max(0.,micro)*2.4+.115*slopeR);
  water+=mix(vec3(.092,.155,.213),vec3(.169,.181,.177),daytime)*sheen;
  water=mix(reflectance,water,.04+.96*smoothstep(.0,.025+.02*daytime,d));
  pixel=vec4(water,1.);
}`

function device(canvas) {
  const gl=canvas.getContext('webgl2',{alpha:false,antialias:false,depth:false,stencil:false,preserveDrawingBuffer:false})
  if(!gl)return null
  const program=gl.createProgram()
  for(const [type,src] of [[gl.VERTEX_SHADER,VERT],[gl.FRAGMENT_SHADER,FRAG]]){
    const sh=gl.createShader(type)
    gl.shaderSource(sh,src);gl.compileShader(sh)
    if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(sh))
    gl.attachShader(program,sh);gl.deleteShader(sh)
  }
  gl.linkProgram(program)
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program))
  gl.useProgram(program)
  gl.disable(gl.DEPTH_TEST)
  const at=name=>gl.getUniformLocation(program,name)
  const U={}
  for(const k of ['atlas','screen','lens','bottomA','bottomB','lightingA','lightingB','seconds','count','blend','wakes[0]'])U[k]=at(k)
  for(const [unit,name] of ['field0','field1','windMap'].entries())gl.uniform1i(at(name),unit)
  function bind(unit,tex){
    gl.activeTexture(gl.TEXTURE0+unit)
    gl.bindTexture(gl.TEXTURE_2D,tex)
  }
  const noise=gl.createTexture(), table=new Uint8Array(512*512)
  let seed=33599139
  for(let i=0;i<table.length;i++){
    seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;table[i]=seed&255
  }
  bind(2,noise)
  const param=(key,value)=>gl.texParameteri(gl.TEXTURE_2D,key,value)
  param(gl.TEXTURE_MIN_FILTER,gl.LINEAR)
  gl.texImage2D(gl.TEXTURE_2D,0,gl.R8,512,512,0,gl.RED,gl.UNSIGNED_BYTE,table)
  const capacity=gl.getParameter(gl.MAX_TEXTURE_SIZE)
  const all=new Set()
  function allocate(){
    const tex=gl.createTexture()
    bind(0,tex);all.add(tex)
    param(gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);param(gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE)
    param(gl.TEXTURE_MIN_FILTER,gl.LINEAR);param(gl.TEXTURE_MAG_FILTER,gl.LINEAR)
    return tex
  }
  async function stage({pixels,width,height},signal){
    const tex=allocate()
    gl.texStorage2D(gl.TEXTURE_2D,1,gl.RGBA8,width,height)
    const step=Math.ceil(680000/width)
    const data=new Uint8Array(pixels)
    for(let y=0;y<height;y+=step){
      if(y>0)await new Promise(requestAnimationFrame)
      if(signal.aborted){drop(tex);return null}
      bind(0,tex)
      gl.texSubImage2D(gl.TEXTURE_2D,0,0,y,width,Math.min(step,height-y),gl.RGBA,gl.UNSIGNED_BYTE,data,y*width*4)
    }
    if(gl.getError()!==gl.NO_ERROR){drop(tex);throw Error('Loading the reflection failed')}
    return tex
  }
  function upload(photo){
    // An HTMLImageElement can trigger a second synchronous WebP decode in
    // texImage2D. Upload a separately prepared bitmap and release it at once.
    let src=photo.bitmap||photo
    if(Math.max(photo.naturalWidth,photo.naturalHeight)>capacity){
      src=document.createElement('canvas')
      const scale=capacity/Math.max(photo.naturalWidth,photo.naturalHeight)
      src.width=Math.round(scale*photo.naturalWidth);src.height=Math.round(scale*photo.naturalHeight)
      src.getContext('2d').drawImage(photo,0,0,src.width,src.height)
    }
    const tex=allocate()
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,src)
    photo.bitmap?.close();photo.bitmap=null
    if(gl.getError()!==gl.NO_ERROR)throw Error('Water texture unavailable')
    return tex
  }
  function drop(tex){if(tex&&all.delete(tex))gl.deleteTexture(tex)}
  function resize(W,H,mobile){
    const dpr=Math.min(devicePixelRatio||1,2,capacity/W)
    // Keep all still elements at native resolution. Only the moving reflection
    // has a separate budget, and its backing store never resizes during travel.
    canvas.width=Math.max(1,Math.round(W*dpr))
    canvas.height=Math.min(capacity,Math.max(1,Math.round(H*dpr*.57)))
    gl.viewport(0,0,canvas.width,canvas.height)
  }
  let crop=1
  function frame(g,mobile){
    const {W,H,w,h,x,hr,span,left,shore,u,v,a,ty,z}=g
    // Last translucent row of the original desk: 1162 of 3120 on phones,
    // 1142 of 2304 on desktop. Do not shade water behind opaque wood.
    const height=Math.min(H,ty+h*z*(mobile?.373:.498)+1)-shore
    const target=Math.max(0,height)
    const spanH=Math.max(1,H*.61,target)
    crop=clamp(target/spanH)
    canvas.style.transform='translate3d(0,'+shore+'px,0) scaleY('+(spanH/H)+')'
    // Everything below the scissor is covered by the opaque desk or offscreen.
    gl.uniform4f(U.atlas,W/u,-spanH/v,-a/u,1)
    gl.uniform4f(U.screen,W/w,spanH/(h*(1-hr)),-x/w,0)
    gl.uniform4f(U.lens,span,w/u,w/v,left)
  }
  function draw(src,dst,t,seconds,drops){
    if(crop===0)return
    const other=dst||src
    bind(0,src.tex);bind(1,other.tex)
    gl.uniform4fv(U.bottomA,src.bed);gl.uniform4fv(U.bottomB,other.bed)
    gl.uniform4fv(U.lightingA,src.light);gl.uniform4fv(U.lightingB,other.light)
    gl.uniform1f(U.seconds,seconds);gl.uniform1f(U.blend,t)
    gl.uniform1i(U.count,drops.used)
    if(drops.used)gl.uniform4fv(U['wakes[0]'],drops.data)
    gl.enable(gl.SCISSOR_TEST)
    const y=Math.max(0,Math.floor((1-crop)*canvas.height)-2)
    gl.scissor(0,y,canvas.width,canvas.height-y)
    gl.drawArrays(gl.TRIANGLES,0,3)
    gl.disable(gl.SCISSOR_TEST)
  }
  return {capacity,stage,upload,drop,resize,frame,draw,visible:()=>crop>0,destroy(){
    for(const tex of all)drop(tex)
    gl.deleteTexture(noise);gl.deleteProgram(program)
  }}
}

function layer(parent,tag,css=''){
  const node=document.createElement(tag)
  node.style.cssText='position:absolute;top:0;left:0;width:100%;height:100%;max-width:none;max-height:none;pointer-events:none;user-select:none;transform-origin:0 0;'+css
  if(tag==='img'){node.alt='';node.draggable=false}
  parent.appendChild(node)
  return node
}
function transform(element,x,y,z,w){
  element.style.transform='translate3d('+x+'px,'+y+'px,0) scale('+z+','+w+')'
}
async function photo(src){
  const image=new Image()
  image.decoding='async'
  if(!/^(blob:|data:)/.test(src)&&new URL(src,document.baseURI).origin!==location.origin)image.crossOrigin='anonymous'
  image.src=src
  try{await image.decode()}catch{throw Error('Cannot decode '+src.slice(0,120))}
  return image
}
function release(img){
  if(!img)return
  img.bitmap?.close()
  if(img.objectURL)URL.revokeObjectURL(img.objectURL)
}
// A single, short-lived decoder, never a pool. WebKit otherwise runs part
// of the image decode and bitmap upload synchronously on its UI thread.
function decodeField(){
  self.onmessage=async({data:{blob,limit}})=>{
    try{
      const bitmap=await createImageBitmap(blob)
      const size=Math.min(1,limit/Math.max(bitmap.width,bitmap.height))
      const width=Math.round(bitmap.width*size),height=Math.round(bitmap.height*size)
      const canvas=new OffscreenCanvas(width,height)
      const ctx=canvas.getContext('2d',{willReadFrequently:true})
      ctx.drawImage(bitmap,0,0,width,height)
      const pixels=ctx.getImageData(0,0,width,height).data.buffer
      self.postMessage({bitmap,pixels,width,height},[bitmap,pixels])
    }catch{self.postMessage(null)}
  }
}
function decode(blob,limit,signal){
  if(!window.Worker||!window.OffscreenCanvas||signal.aborted)return null
  const url=URL.createObjectURL(new Blob(['('+decodeField.toString()+')()'],{type:'text/javascript'}))
  return new Promise(resolve=>{
    let worker
    const stop=()=>{
      worker?.terminate()
      URL.revokeObjectURL(url)
      signal.removeEventListener('abort',stop)
      resolve(null)
    }
    try{
      worker=new Worker(url)
      signal.addEventListener('abort',stop)
      worker.onerror=stop
      worker.onmessage=e=>{resolve(e.data);stop()}
      worker.postMessage({blob,limit})
    }catch{stop()}
  })
}
async function download(src,signal){
  const res=await fetch(src,{signal})
  if(!res.ok)throw Error('HTTP '+res.status+' loading the lake')
  return res.blob()
}
async function panorama(src,device,signal,early){
  if(typeof createImageBitmap!=='function')return photo(src)
  // 页面开头已经在下的那张接着用；断了就再试一次，再不行才退回静图
  const blob=(early?.url===src&&await early.blob)||await download(src,signal).catch(e=>{if(signal.aborted)throw e;return download(src,signal)})
  if(device){
    const raster=await decode(blob,device.capacity,signal)
    if(raster||signal.aborted)return raster
  }
  const url=URL.createObjectURL(blob)
  const [picture,bitmap]=await Promise.allSettled([
    photo(url),createImageBitmap(blob,{premultiplyAlpha:'none',colorSpaceConversion:'none'})
  ])
  if(picture.status==='rejected'){
    URL.revokeObjectURL(url);bitmap.value?.close()
    throw picture.reason
  }
  return Object.assign(picture.value,{bitmap:bitmap.value,objectURL:url})
}
const idOf=({season,day,mobile})=>names[season]+'-'+(day?'day':'night')+(mobile?'-phone':'')
const tableOf=({day,mobile})=>'table-'+(day?'day':'night')+(mobile?'-phone':'')

/**
 * Create in a sized, positioned div. Public coordinates are client CSS pixels.
 * options.asset(path) can return a replacement URL or Promise (e.g. a custom desk
 * with the same crop). No changes to layout, history or event routing.
 */
export function createLake(host,options={}){
  if(!(host instanceof HTMLElement)||host instanceof HTMLCanvasElement)throw TypeError('createLake requires a container element')
  const asset=options.asset||(path=>new URL(path,base).href)
  const art=layer(host,'div','overflow:hidden;isolation:isolate;')
  art.setAttribute('aria-hidden','true')
  const shore=layer(art,'div','isolation:isolate;'),film=layer(art,'canvas','opacity:0;')
  const desk=layer(art,'div','isolation:isolate;')
  const amount=clamp(options.shade??1)
  const shade=layer(art,'div','opacity:'+amount+';background:'+
    'radial-gradient(ellipse 53% 39% at 0 100%,rgba(2,8,16,.47),transparent),'+
    'radial-gradient(ellipse 49% 38% at 100% 100%,rgba(2,8,16,.49),transparent)')
  const dim=layer(shade,'div','will-change:transform,opacity;background:linear-gradient(0deg,#040a13,transparent);')
  const drops={data:new Float32Array(48),used:0}
  let W,H,mobile,g,progress=clamp(options.progress??0)
  let wanted={season:seasonIndex(options.season??'winter'),day:!!options.day}
  let loader=null,dirty=false,disposed=false,paused=false,under=null,over=null,pending=null,nonce=0
  let kept=null,coming=null,order=0,lit=-1 // kept：同一季的另一半昼夜，藏着备用；coming：正在备的那一份
  let seconds=0,was=0,start=0,raf=0,first=true,staticOnly=false,gpu=null,firstResolve,firstReject
  const ready=new Promise((yes,no)=>{firstResolve=yes;firstReject=no})
  // Used only as a capability probe. Compilation is deferred until the
  // browser can display the still panorama and table.
  const context=film.getContext('webgl2',{alpha:false,antialias:false,depth:false,stencil:false,preserveDrawingBuffer:false})
  staticOnly=!context
  const reduced=options.reduced??matchMedia('(prefers-reduced-motion: reduce)').matches
  const schedule=()=>{if(!raf&&!disposed&&!paused&&under)raf=requestAnimationFrame(tick)}
  function clean(obj){
    if(!obj)return
    obj.sky?.remove();obj.fore?.remove()
    release(obj.env)
    gpu?.drop(obj.tex)
    obj.resolve?.(false)
  }
  const sceneId=()=>({...wanted,mobile,still:staticOnly,space:progress<.5?'desk':'lake'})
  // 换昼夜要快，换季才慢慢来
  const quick=()=>!!over&&over.season===under.season&&over.day!==under.day
  const blend=()=>{
    if(!over)return 0
    if(!quick())return smooth(clamp((seconds-start)/.92))
    const t=clamp((seconds-start)/(over.day?.13:.06));return t*(2-t)
  }
  function light(t){
    if(!under)return
    const v=over?mix(+under.day,+over.day,t):+under.day
    if(v!==lit){lit=v;options.onlight?.(v)}
  }
  function hide(obj){
    kept=obj;obj.sky.style.opacity='.001'
    if(obj.fore)obj.fore.style.opacity='.001'
    obj.sky.style.visibility=obj.fore.style.visibility=progress?'hidden':''
  }
  function forget(){clean(kept);kept=null}
  function arrange(obj){
    if(!obj)return
    const g=camera(W,H,obj.mobile,progress),{u,v,a,shore:line,w,h,tx,ty,z}=g
    if(obj.still){
      const c=camera(W,H,obj.mobile,+(obj.space==='lake'))
      transform(obj.sky,c.x,c.y,w/W,h/H)
      return
    }
    transform(obj.top,a,line-v,u/W,v/H)
    // Mirror around the waterline, not around the top of the image.
    if(obj.bottom)transform(obj.bottom,a,line+v-.5,u/W,-v/H)
    if(obj.mist){
      transform(obj.mist,g.x,g.y,w/W,h/H)
      obj.mist.style.opacity=.702*(1-progress)
    }
    // Keep the composited desk alive offscreen. Re-applying visibility on
    // the return trip otherwise causes WebKit to decode the lamp on entry.
    if(obj.fore)transform(obj.fore,tx,ty,z*w/W,z*h/H)
  }
  function layout(){
    dirty=false
    const shown=under?under.mobile:mobile // 画面上现在是横图还是竖图
    g=camera(W,H,shown,progress)
    arrange(under);arrange(over)
    if(kept){
      arrange(kept)
      kept.sky.style.visibility=kept.fore.style.visibility=progress?'hidden':''
    }
    gpu?.frame(g,shown)
    options.onlayout?.({mobile:shown,still:staticOnly,shown:!!under,progress,W,H,w:g.w,h:g.h,x:(W-g.w)*framing[+shown].desk[3],y:(H-g.h)*framing[+shown].desk[4],tx:g.tx,ty:g.ty,z:g.z})
    const gradientHeight=.19+.27*progress
    transform(dim,0,H*(1-gradientHeight),1,gradientHeight)
    dim.style.opacity=.22+.173*progress
  }
  function mount(state,opacity){
    order++
    if(state.sky){ // 备好的那一份，直接拿到最上面
      for(const n of [state.sky,state.fore])Object.assign(n.style,{opacity,visibility:'',zIndex:order})
      return arrange(state)
    }
    state.sky=layer(shore,'div')
    state.sky.style.opacity=opacity
    state.sky.style.zIndex=order
    if(state.still){
      state.sky.appendChild(state.env)
      state.env.style.cssText='width:100%;height:100%;display:block;max-width:none'
    }else{
      if(state.tex){
        const screen=state.top=layer(state.sky,'canvas','will-change:transform')
        const bitmap=state.env.bitmap
        screen.width=bitmap.width;screen.height=bitmap.height
        const front=screen.getContext('bitmaprenderer')
        if(front)front.transferFromImageBitmap(bitmap)
        else screen.getContext('2d').drawImage(bitmap,0,0)
        bitmap.close();state.env.bitmap=null
      }else{
        state.top=layer(state.sky,'img','will-change:transform')
        state.top.src=state.env.src
        state.bottom=layer(state.sky,'img','filter:brightness('+(state.day?.773:.88)+') saturate(1.06);')
        state.bottom.src=state.env.src
        // A half-pixel overlap under the bank avoids an antialiasing seam.
        state.sky.prepend(state.bottom)
      }
      if(state.day&&state.season===3){
        const fog=state.mobile?'linear-gradient(#dee7f1 11%,transparent 26.4%)':
          'radial-gradient(ellipse 45% 33% at top left,#dee7f1 31%,transparent)'
        state.mist=layer(state.sky,'div','background:'+fog+';')
      }
      if(state.table){
        // Changing season never needs another copy of the same 4K tabletop.
        if(state===over&&under?.fore&&state.table===under.table){
          state.fore=under.fore
          under.fore=null
          state.sameDesk=true
          state.fore.style.transition=paused||reduced||progress===1?'none':'filter .92s ease-in-out'
        }else{
          state.fore=layer(desk,'img','will-change:transform')
          state.fore.src=state.table.src
          state.fore.style.opacity=opacity
        }
        state.fore.style.zIndex=order
        state.fore.style.filter=wood[state.season][+state.day]
      }
      if(gpu&&!state.tex)state.tex=gpu.upload(state.env)
    }
    arrange(state)
  }
  function finish(){
    if(!over)return
    const old=under,pair=quick()&&!old.still&&old.mobile===over.mobile&&old.fore
    under=over;over=null
    under.sky.style.opacity='1'
    if(under.fore)under.fore.style.opacity='1'
    if(pair){forget();hide(old)}else{
      clean(old)
      if(kept&&(kept.season!==under.season||kept.day===under.day||kept.mobile!==under.mobile))forget()
    }
    light(0)
    under.resolve?.(true)
    under.resolve=null
  }
  function accept(){
    if(pending&&over&&pending.season===over.season&&pending.day!==over.day)finish() // 拉灯不等换季放完
    if(!pending||over)return
    const next=pending;pending=null
    if(!under||under.mobile!==next.mobile||under.still!==next.still){
      clean(under);forget();under=next
      mount(under,'1')
      layout();light(0)
      next.resolve?.(true);next.resolve=null
      if(first){
        first=false
        firstResolve()
        if(!staticOnly)requestAnimationFrame(()=>requestAnimationFrame(startGPU))
      }
      schedule()
      return
    }
    if(idOf(under)===idOf(next)&&(!staticOnly||under.space===next.space)&&(!next.table||under.table)){
      release(next.env);gpu?.drop(next.tex)
      next.resolve?.(true)
      return
    }
    over=next
    mount(over,'0')
    start=seconds;was=0
    if(paused||reduced||staticOnly||!gpu){
      finish()
      if(gpu)paint()
    }
    schedule()
  }
  function startGPU(){
    if(disposed||staticOnly||!under)return
    try{
      gpu=device(film)
      if(!gpu)return fallback()
      gpu.resize(W,H,mobile)
      under.tex=gpu.upload(under.env)
      if(over)over.tex=gpu.upload(over.env)
      gpu.frame(g,mobile)
      paint()
      film.style.transition=reduced?'none':'opacity .62s ease-out'
      film.style.opacity='1'
      schedule()
    }catch(error){console.warn('Using static lake',error);fallback()}
  }
  function fallback(){
    if(disposed||staticOnly)return
    staticOnly=true
    coming?.stop.abort();coming=null;forget()
    film.style.opacity=0
    gpu?.destroy();gpu=null
    if(over)finish()
    request().catch(()=>{})
  }
  function lost(e){e.preventDefault();fallback()}
  film.addEventListener('webglcontextlost',lost)
  async function load(state,signal){
    const key=tableOf(state),id=idOf(state)
    const fetchPhoto=async path=>photo(await asset(path))
    const map=state.still?'poster/'+id+'-'+state.space+'.webp':'art/'+id+'.webp'
    const sky=state.still?fetchPhoto(map):Promise.resolve(asset(map)).then(src=>panorama(src,gpu,signal,options.early))
    const fg=state.still?null:(under?.table&&key===tableOf(under)?under.table:fetchPhoto('art/'+key+'.webp'))
    const [skyReady,tableReady]=await Promise.allSettled([sky,fg])
    const env=skyReady.value,table=tableReady.value
    if(disposed||signal.aborted){release(env);return null}
    if(skyReady.status==='rejected')throw skyReady.reason
    if(tableReady.status==='rejected'){release(env);throw tableReady.reason}
    let tex=null
    if(env.pixels){
      try{tex=await gpu.stage(env,signal)}catch(error){release(env);throw error}
      env.pixels=null
      if(signal.aborted){release(env);gpu?.drop(tex);return null}
    }
    const [r,b,c,amplitude,sx,sy,strength]=palettes[state.season][+state.day]
    return {...state,env,table,tex,bed:new Float32Array([r,b,c,amplitude]),light:new Float32Array([sx,sy,strength,+state.day])}
  }
  // 把同一季的另一半昼夜备在手边，拉灯时立刻就能换
  function prepare(){
    if(disposed||staticOnly||!gpu||!under||over||pending||coming||under.mobile!==mobile||under.season!==wanted.season||under.day!==wanted.day)return
    const state={...sceneId(),day:!under.day},id=idOf(state),stop=new AbortController()
    if(kept&&idOf(kept)===id)return
    const job=coming={id,stop}
    job.done=load(state,stop.signal).then(got=>{
      if(coming===job)coming=null
      if(!got)return
      if(disposed||stop.signal.aborted||!gpu||!under||under.mobile!==got.mobile||under.season!==got.season||under.day===got.day){release(got.env);gpu?.drop(got.tex);return}
      forget();mount(got,'.001')
      got.sky.style.zIndex=got.fore.style.zIndex=0
      hide(got)
    }).catch(()=>{if(coming===job)coming=null})
  }
  async function request(){
    const n=++nonce, state=sceneId(), id=idOf(state)
    if(disposed)return false
    loader?.abort()
    loader=new AbortController()
    const {signal}=loader
    if(pending){clean(pending);pending=null}
    try{
      if(over&&quick()&&idOf(under)===id)finish()
      const same=under&&!over&&under.still===state.still&&id===idOf(under)
      if(same&&(!state.still||state.space===under.space))return true
      if(coming&&coming.id===id){await coming.done;if(disposed||n!==nonce)return false}
      else if(coming){coming.stop.abort();coming=null}
      if(kept&&idOf(kept)===id&&!state.still){
        const got=kept;kept=null
        return await new Promise(resolve=>{got.resolve=resolve;pending=got;accept()})
      }
      const got=await load(state,signal)
      if(!got)return false
      if(disposed||n!==nonce){release(got.env);gpu?.drop(got.tex);return false}
      return await new Promise(resolve=>{
        pending={...got,resolve}
        accept()
      })
    }catch(err){
      if(disposed||n!==nonce)return false
      if(first&&!staticOnly){staticOnly=true;return request()}
      if(!first&&!staticOnly&&over&&!over.tex){clean(over);over=null;fallback()}
      if(first)firstReject(err)
      else console.warn('Lake asset unavailable',err)
      return false
    }
  }
  function paint(){
    if(!gpu||!under||!under.tex)return
    const t=blend()
    gpu.draw(under,over,t,seconds,drops)
  }
  function tick(ms){
    raf=0
    if(paused||disposed||!under)return
    seconds+=was?Math.min(.10,Math.max(0,(ms-was)/1000)):0
    was=ms
    if(dirty)layout()
    if(over){
      const k=blend()
      light(k)
      over.sky.style.opacity=k
      if(over.fore&&!over.sameDesk)over.fore.style.opacity=k
      if(k===1){finish();accept()}
    }
    while(drops.used&&seconds-drops.data[2]>4){
      drops.data.copyWithin(0,4)
      drops.used--
    }
    paint()
    if(over||(gpu?.visible()&&(!reduced||drops.used)))schedule()
  }
  function resize(){
    if(disposed)return
    const w=Math.max(1,host.clientWidth),h=Math.max(1,host.clientHeight)
    if(w===W&&h===H)return
    const portrait=w/h<.8
    const reload=mobile!==portrait
    if(reload){coming?.stop.abort();coming=null}
    mobile=portrait;W=w;H=h
    if(gpu)gpu.resize(W,H,mobile)
    layout()
    if(reload)request()
    if(paused||reduced)paint()
    else schedule()
  }
  const observer=new ResizeObserver(resize)
  observer.observe(host)
  resize()
  return {
    ready,
    setSeason(s){wanted={...wanted,season:seasonIndex(s)};return request()},
    setDay(day){wanted={...wanted,day:!!day};return request()},
    prepare,
    get still(){return staticOnly},
    setProgress(value){
      if(disposed||!Number.isFinite(value))return
      const old=progress
      progress=clamp(value)
      if(progress===old)return
      if(staticOnly||paused||reduced||!gpu)layout()
      else dirty=true
      if(staticOnly&&(progress<.5)!==(old<.5))request()
      if(paused||reduced)paint()
      else schedule()
    },
    ripple(clientX,clientY,strength=1){
      if(!gpu||paused||disposed||!g||!Number.isFinite(clientX+clientY+strength)||strength<=0)return false
      const rect=host.getBoundingClientRect()
      const x=(clientX-rect.left)*W/rect.width, y=(clientY-rect.top)*H/rect.height
      if(x<0||x>W||y<g.shore||y>H||y>g.ty+g.z*g.h*(mobile?.373:.482))return false
      if(drops.used===12){drops.data.copyWithin(0,4);drops.used--}
      drops.data.set([(x-g.a)/g.u,(y-g.shore)/g.u,seconds,clamp(strength,.05,1.6)],4*drops.used++)
      schedule()
      return true
    },
    pause(value=true){
      if(disposed)return
      paused=!!value
      if(paused){
        cancelAnimationFrame(raf);raf=0;was=0
        if(dirty)layout()
        if(over){finish();accept()}
        paint()
      }else schedule()
    },
    destroy(){
      if(disposed)return
      disposed=true;nonce++;loader?.abort()
      observer.disconnect();cancelAnimationFrame(raf)
      film.removeEventListener('webglcontextlost',lost)
      coming?.stop.abort();clean(over);clean(under);clean(pending);forget()
      over=under=pending=null
      if(first)firstResolve()
      gpu?.destroy();gpu=null
      film.width=1;film.height=1
      art.remove()
    }
  }
}
