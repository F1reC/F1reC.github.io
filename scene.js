// 画面：最下面是首屏静图，上面是实时的湖（lake.js），再上面是桌子的夜、昼两张图。
// 桌前和湖边是同一台镜头：桌子往下退的同时，镜头从桌后探出去，落到湖边（VIEWS.vast）。
import { createLake, VIEWS } from './lake.js'

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), mix = (a, b, t) => a + (b - a) * t

// 桌子那两张图：宽高比、在窗口里靠哪边、水平线在哪、桌沿最低到哪；以及从桌前看出去的镜头：半个画面宽的正切、偏航、眼睛的位置
export const DESK = {
  wide: { ratio: 16 / 9, at: [.6, .8], horizon: .369, edge: .4975, tan: .98, yaw: .055, eye: [0, 2.6, -3] },
  phone: { ratio: 1440 / 3120, at: [.6, .3], horizon: .35, edge: .373, tan: .405, yaw: -.025, eye: [0, 2.6, -3] },
}
export const deskBox = (W, H, d) => { const w = Math.max(W, H * d.ratio), h = w / d.ratio; return { w, h, x: (W - w) * d.at[0], y: (H - h) * d.at[1] } }
// 推镜时桌子怎么退：和上线那版一样
export function deskAt(W, H, phone, t) {
  const d = DESK[phone ? 'phone' : 'wide'], b = deskBox(W, H, d), z = 1 + t * (.46 + t * .32)
  return { ...b, z, tx: b.x + (1 - z) * .42 * b.w, ty: b.y + (1 - z) * d.horizon * b.h + H * t * 1.31, d }
}
export function shotAt(W, H, phone, t, f1) {
  if (t >= 1) return null // 湖边：引擎自己原来的镜头
  const g = deskAt(W, H, phone, t), { d } = g, f0 = g.w / 2 / d.tan, v = VIEWS.vast
  return {
    f: f0 * Math.pow(f1 / f0, t), cx: mix(g.x + g.w / 2, W / 2, t), cy: mix(g.y + g.h / 2, H / 2, t),
    pitch: mix(Math.atan((.5 - d.horizon) * g.h / f0), v.pitch, t), yaw: d.yaw * (1 - t),
    eye: d.eye.map((n, i) => mix(n, [0, v.eye, 0][i], t)), cut: g.ty + g.h * g.z * d.edge + 1,
  }
}

// 每季桌面有一点调色，绳子用同一份
export const WOOD = [['brightness(1.02) saturate(.94)', 'brightness(1.025) saturate(.93)'], ['brightness(1.005) saturate(1.035)', 'brightness(1.033) saturate(1.06)'], ['sepia(.074) saturate(1.145)', 'sepia(.17) saturate(1.17) brightness(.983)'], ['none', 'none']]
const SEASONS = ['spring', 'summer', 'autumn', 'winter']
const el = (host, tag, css = '') => { const n = document.createElement(tag); n.style.cssText = 'position:absolute;top:0;left:0;max-width:none;pointer-events:none;transform-origin:0 0;' + css; if (tag === 'img') { n.alt = ''; n.draggable = false } host.append(n); return n }
const url = (path) => new URL(path, import.meta.url).href
// 没下成就清掉，下回再要还会去下（Safari 要先去掉 src 才肯重新请求）
const show = async (img, src) => { if (img.dataset.src === src) return true; img.dataset.src = src; img.src = url(src); try { await img.decode() } catch { if (img.dataset.src === src) { delete img.dataset.src; img.removeAttribute('src') } return false } return img.dataset.src === src }

// 选项：clock 时间；progress 0 桌前 1 湖边；reduced 减弱动态；night 用新的夜色（false 是引擎原来的夜）；onframe(dt) 每帧画之前叫一次；onlayout 把桌子的取景报给绳子；onlight 把天光报给绳子；ontap 点到的是水还是冰
export function createScene(host, { clock, progress = 0, reduced = false, night = true, onframe, onlayout, onlight, ontap }) {
  const art = document.createElement('div'); art.className = 'art'; host.append(art); host = art
  const back = el(host, 'img'), film = el(host, 'canvas', 'width:100%;height:100%;opacity:0;transition:opacity .7s ease-in-out')
  const desk = { night: el(host, 'img', 'will-change:transform'), day: el(host, 'img', 'will-change:transform,opacity;opacity:0') }
  if (reduced) desk.day.style.transition = 'opacity .5s ease-in-out'
  let t = progress, W = 0, H = 0, phone = false, lake = null, live = false, paused = false, light = -1, dayReady = false, dawn = null, opening = null, shape = ''
  const kind = () => (phone ? '-phone' : ''), where = () => (t < .5 ? 'desk' : 'lake')
  const still = (day = clock.day > .5, at = where()) => `assets/poster/${SEASONS[Math.floor(((clock.P % 1) + 1) % 1 * 4) % 4]}-${day ? 'day' : 'night'}${kind()}-${at}.webp`
  const sun = new Image(); sun.fetchPriority = desk.day.fetchPriority = 'high'

  function layout() {
    const g = deskAt(W, H, phone, t), css = { width: g.w + 'px', height: g.h + 'px' }
    for (const n of [desk.night, desk.day]) { Object.assign(n.style, css); n.style.transform = `translate3d(${g.tx}px,${g.ty}px,0) scale(${g.z})` } // 退到画面外也不藏：WebKit 藏了再放出来要重新解一遍图
    if (!live) { // 静图：桌前那张和桌子同一个取景；湖边那张按高度对齐（引擎的视角也是按高度定的），两边多画了一些
      const b = where() === 'desk' ? g : (() => { const r = phone ? .8 : 2.4, w = Math.max(W, H * r), h = w / r; return { w, h, x: (W - w) / 2, y: (H - h) / 2 } })()
      Object.assign(back.style, { width: b.w + 'px', height: b.h + 'px', transform: `translate(${b.x}px,${b.y}px)` })
    }
    onlayout?.({ ...g, mobile: phone, W, H, progress: t, still: !live })
  }
  // 灯和昼夜只有一条规则：天黑灯亮，天亮灯灭。桌子两张图、绳子都跟这一个数
  function shine() {
    const v = clock.day
    if (v === light) return
    const from = live || reduced ? 0 : +getComputedStyle(desk.day).opacity, to = dayReady ? v : 0
    light = v; desk.day.style.opacity = to; onlight?.(v)
    if (!live && !reduced && from !== to) desk.day.animate([{ opacity: from }, { opacity: to }], { duration: 500, easing: 'ease-in-out' }) // 静图的时候，桌子和窗外（fade）一起叠化
  }
  // 白天那两张：桌子、窗外。先于引擎和音乐下好，打开就拉灯也不用等
  function prepare() {
    if (dawn) return dawn
    const mine = Promise.all([show(desk.day, `assets/desk/day${kind()}.webp`), live || show(sun, still(true, 'desk'))]).then(([ok]) => {
      if (dawn !== mine) return dawn // 下到一半转了屏
      if (!ok) { dawn = null; return }
      dayReady = true; light = -1; if (live) shine()
    })
    return dawn = mine
  }
  async function poster() { const ok = await show(back, still()); if (ok) layout(); return ok }

  function resize() {
    const w = Math.max(1, host.clientWidth), h = Math.max(1, host.clientHeight), was = phone
    if (w === W && h === H) return
    W = w; H = h; phone = w / h < .8
    if (shape && phone !== was) { show(desk.night, `assets/desk/night${kind()}.webp`); if (dawn) { dawn = null; prepare() } if (!live) poster() }
    shape = '1'; layout()
  }
  new ResizeObserver(resize).observe(host); resize()

  const first = Promise.all([poster(), show(desk.night, `assets/desk/night${kind()}.webp`)]).then(() => { layout(); if (!clock.day) shine() })
  let told; open.wait = new Promise((ok) => { told = ok })
  // 首屏静图出来以后才下引擎用的图；hold 好了才开始下，之前先编着色器。没有 WebGL2 就一直用静图
  function open(hold) {
    return opening ??= (async () => {
      let full = false
      lake = await createLake(film, {
        view: 'vast', seed: 0, night, fine: t >= .5, hold, camera: (w, h, f) => shotAt(w, h, phone, t, f), onSurfaceTap: ontap,
        beforeFrame(dt) { const h = clock.H, trip = clock.goal != null; onframe?.(dt); if (trip) lake?.flow(clock.H - h); lake?.setYear(clock.state); if (!full && lake) { full = true; lake.calm() } if (live) { layout(); shine() } },
        onlost() { live = false; lake = null; film.style.opacity = 0; back.style.visibility = ''; poster(); layout() },
      })
      await lake.ready
      live = true; film.style.opacity = 1; layout(); shine(); prepare()
      if (paused || reduced) lake.stop()
      setTimeout(() => { if (live) back.style.visibility = 'hidden' }, 900)
      return true
    })().catch((e) => { console.info('湖用静图', e.message); lake = null; return false }).finally(told)
  }
  return {
    ready: first, open, prepare,
    get live() { return live }, get lake() { return lake }, get phone() { return phone },
    get moving() { return live && !paused && !reduced },
    get progress() { return t },
    set progress(v) { const w = where(); t = clamp(v); if (!live) { layout(); back.style.visibility = ''; if (w !== where()) { this.refresh(); if (t < .5) prepare() } } else if (paused || reduced) this.refresh() },
    // 没在连续画的时候，时间或镜头变了就补一帧（或换一张静图）
    async refresh() {
      if (live) return lake.step()
      if (clock.day > .5 && where() === 'desk') await prepare() // 图还没到就拉了灯：到了马上换
      await poster(); shine()
    },
    pause(v = true) { paused = v; if (!live) return; if (v || reduced) lake.stop(); else lake.start() },
    // 到了湖边，石头换成最细的那套。时间正快走的时候不下载也不换
    sharpen() { if (live && !phone && !clock.busy) lake.sharpen(() => clock.busy) },
    // 减弱动态、或只有静图的时候，换季和拉灯不快进，叠化过去：先留下现在这一幕，返回的函数一叫就慢慢撤掉
    fade() {
      const n = live ? el(host, 'canvas', 'width:100%;height:100%') : back.cloneNode()
      if (live) { n.width = film.width; n.height = film.height; lake.copy(n.getContext('2d')) }
      ;(live ? film : back).after(n)
      return () => { n.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 500, easing: 'ease-in-out', fill: 'forwards' }).finished.finally(() => n.remove()) }
    },
    // 减弱动态时，点了水也让它动几秒
    stir(s = 5) { if (live && reduced) { lake.start(); clearTimeout(this.z); this.z = setTimeout(() => lake?.stop(), s * 1000) } },
    at(x, y) { if (!live || y > lake.camera.cut) return null; const r = host.getBoundingClientRect(); return lake.worldAt(x - r.left, y - r.top) },
    wood(q) { desk.night.style.filter = WOOD[q][0]; desk.day.style.filter = WOOD[q][1] },
    close() { lake?.stop() },
  }
}
