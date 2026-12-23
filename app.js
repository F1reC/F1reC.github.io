import { LINES, RETURN_LINE } from './seasons.js'
import { createClock, quarter } from './clock.js'
import { createScene, WOOD } from './scene.js'
import { createCord } from './cord.js'

// 浏览器里还留着旧页面、却取到了这份新脚本：整页重新取一次，不混着用
const V = '20261223c', kept = (v) => { try { return v ? sessionStorage.setItem('v', v) : sessionStorage.getItem('v') } catch { return V } }
if (document.documentElement.dataset.v !== V && kept() !== V) { kept(V); location.reload(); await new Promise(() => {}) }

const $ = (q, r = document) => r.querySelector(q), $$ = (q, r = document) => [...r.querySelectorAll(q)]
const html = document.documentElement, stage = $('#stage'), view = $('#view'), rig = $('#rig')
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
const TITLE = { desk: '韩熔', lake: '湖边 · 韩熔', toys: '小玩具 · 韩熔', story: '云图 · 韩熔' }
const fromUrl = () => { const s = location.hash.slice(1); return TITLE[s] ? s : 'desk' }
const S = { space: fromUrl(), lit: null, toy: null }
// 打开时：今天是哪一季，就在那一季的夜里。首屏静图（assets/poster）就是这几个时刻画的，改了要重出图
export const OPEN = [[.135, 22.5], [.36, 22.5], [.6, 22.5], [.85, 22.5]]
const summerTime = +(new Date().getMonth() >= 2 && new Date().getMonth() <= 10) // 引擎三月到十一月按夏令时算太阳，这里补上，月亮才在静图里那个位置
const today = OPEN[+html.dataset.season || 0], clock = createClock(today[0], today[1] + summerTime)
let byTouch = matchMedia('(hover: none)').matches

// ---------------------------------------------------------------- 字：说明只在一个地方出现，平时是那句介绍，指到谁就换成谁的
const ME = $('#desk .say').innerHTML
// 手机上没有「指到」：第一下看说明，说明后面多一个「打开」
const more = (n) => byTouch && n.href ? ` <a class="open" href="${n.href}" target="_blank" rel="noopener" aria-label="打开 ${(n.querySelector('b') ?? n).firstChild.textContent}">打开</a>` : ''
function say(space, s) {
  const n = $(`#${space} .say`)
  if (n.innerHTML === s) return
  n.innerHTML = s
  if (!calm) n.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: 'ease-out' })
}
function light(id) {
  const name = $(`.prod [data-lit="${id}"]`) // 指到台灯时四周不压暗，灯的变化才看得全
  S.lit = id; html.classList.toggle('lit', !!name)
  $$('[data-lit]').forEach((n) => n.classList.toggle('on', n.dataset.lit === id))
  if (!name) return say('desk', ME)
  const r = $(`.hits [data-lit="${id}"]`).getBoundingClientRect(), v = $('.veil').style
  v.setProperty('--lx', r.x + r.width / 2 + 'px'); v.setProperty('--ly', r.y + r.height / 2 + 'px'); v.setProperty('--rx', r.width * .72 + 14 + 'px'); v.setProperty('--ry', r.height * .7 + 12 + 'px')
  say('desk', $('.desc', name).textContent.split(/(?<=，)(?=[^，]*$)/).map((s) => `<span>${s}</span>`).join('') + more(name))
}
function pick(n) {
  S.toy = n; $$('.toy').forEach((x) => x.classList.toggle('on', x === n)); $('#toys').classList.toggle('has', !!n)
  say('toys', n ? `<span>${$('.desc', n).textContent}</span>${more(n)}` : '')
}
const mark = (q) => $$('.year button').forEach((b, j) => b.setAttribute('aria-pressed', q === j))
// 诗：一年里走到那个时候，才浮出来一句，停十来秒
let versing
function line(text) {
  const n = $('#lake .say'); clearTimeout(versing); n.classList.remove('in')
  versing = setTimeout(() => { n.textContent = text; n.classList.add('in'); if (scene.live && !calm) versing = setTimeout(() => n.classList.remove('in'), 11000) }, n.textContent && scene.live ? 1600 : 0)
}

// ---------------------------------------------------------------- 画面。scene 每动一下都把取景报回来，绳子跟着桌子同一帧走
let season = -1, shape = '', daylight = 0
const far = () => S.space === 'lake' || S.space === 'toys' // 小玩具压在湖面上，云图压在桌前
const cord = createCord({
  canvas: $('.pull'), hot: $('.hits .cord'), flash: $('.flash'), stage, calm,
  active: () => S.space === 'desk' && !html.classList.contains('flying'), touched: () => { if (byTouch) light(null) },
  // 拉一下，时间往前快走到最近的天黑或天亮。灯不是自己开关的，是天黑了才亮
  toggle() { const jump = calm || !scene.live, undo = jump && scene.fade(), day = clock.lamp(jump); redraw(undo); Sound.season(); return day },
  sound: { pull: (...a) => Sound.pull(...a), wake: () => Sound.wake(), near: () => Sound.make() },
})
const cam = { p: +far(), v: 0, to: +far(), go: null }
const scene = createScene(view, {
  clock, progress: cam.p, reduced: calm, night: !/[?&]sky=old\b/.test(location.search), // ?sky=old 看引擎原来的夜色
  onlayout(f) {
    const key = [f.mobile, f.W, f.H].join()
    if (key !== shape) { shape = key; Object.assign(rig.style, { width: f.w + 'px', height: f.h + 'px' }); cord.layout(f.mobile, { x: f.x, y: f.y, w: f.w, h: f.h }) }
    rig.style.transform = `translate3d(${f.tx}px,${f.ty}px,0) scale(${f.z})`
    rig.style.transformOrigin = '0 0'; rig.style.opacity = f.progress > (f.still ? .5 : .97) ? 0 : 1
  },
  onlight(v) { cord.light(v, clock.busy && S.space === 'desk'); const d = +(v > .5); if (d !== daylight) { daylight = d; tint(); $('[data-lamp]').setAttribute('aria-pressed', !!d) } },
  ontap: (kind) => Sound.splash(tapped, tapped.k, kind === 'ice'),
  onframe,
})
const tint = () => { $('.pull').style.filter = WOOD[Math.max(0, season)][daylight] }
// 每一帧：时间走一点，镜头走一点，再看看有没有换季、有没有走到哪句诗
let was = clock.P, heard = 0
function onframe(dt) {
  if (!calm) clock.tick(dt)
  cam.go?.()
  if (wet && !wet.moved) scene.lake.press(...wet.at, Math.min(1, (performance.now() - wet.t) / 250))
  passed()
}
function passed() {
  const q = quarter(clock.P)
  if (q !== season) { season = q; mark(q); tint(); scene.wood(q) }
  const P = clock.P, own = !clock.busy && !clock.held && P > was && P - was < .01, cross = (x) => Math.floor(P - x) > Math.floor(was - x)
  if (own) {
    if ([0, .25, .5, .75].some(cross)) Sound.season(true)
    if (cross(0)) line(RETURN_LINE); else for (const [at, text] of LINES) if (cross(at)) line(text)
  } else if (clock.held && Math.floor(P * 48) !== Math.floor(was * 48)) Sound.tick() // 用手拨，每一小格响一下
  was = P
  if (performance.now() - heard > 500) { heard = performance.now(); Sound.season() }
}
scene.ready.then(() => {
  html.classList.add('seen'); passed()
  // 打开第一件事就是拉灯：桌前先下白天那两张，下完才轮到音乐和湖的贴图，不跟它们抢
  const lean = navigator.connection?.saveData, day = far() || lean ? null : scene.prepare()
  setTimeout(() => { Sound.make(); Promise.resolve(day).then(Sound.begin) }, 400) // 灯绳那一声很小，不用等
  setTimeout(() => { if (!lean || S.space === 'lake') wakeLake(day) }, 450) // 首屏出来、稳住了才去下湖
  // 湖接上以后绳子自己晃一次；网慢就不等它
  if (!calm) Promise.race([scene.open.wait, new Promise((ok) => setTimeout(ok, 4000))]).then(() => setTimeout(() => cord.nudge(), 700))
})
const wakeLake = (hold) => scene.open(hold).then(() => { rest(); if (S.space === 'lake') { clearTimeout(nap); nap = setTimeout(finest, 900) } if (!scene.live) line(LINES[quarter(clock.P) * 2][1]) })

// 镜头：半路改主意，带着原来的速度拐回去，不停顿也不跳
function fly() {
  const to = +far(); if (cam.to === to && (cam.go || cam.p === to)) return arrive()
  cam.go = null; cam.to = to; scene.pause(false)
  if (calm || !scene.live) { cam.p = to; cam.v = 0; scene.progress = to; return arrive() }
  html.classList.add('flying')
  const a = cam.p, v = cam.v, T = 1.7 * Math.max(.4, Math.sqrt(Math.abs(to - a))), t0 = performance.now()
  cam.go = () => {
    const u = Math.min(1, Math.max(0, (performance.now() - t0) / 1000 / T)), w = 1 - u
    cam.p = Math.min(1, Math.max(0, a * w * w * (1 + 2 * u) + v * T * u * w * w + to * u * u * (3 - 2 * u)))
    cam.v = (6 * u * w * (to - a) + v * T * w * (1 - 3 * u)) / T
    if (u === 1) { cam.go = null; cam.v = 0; cam.p = to }
    scene.progress = cam.p
    if (u === 1) arrive()
  }
}
let nap
const finest = () => { if (S.space !== 'lake') return; if (clock.busy) nap = setTimeout(finest, 900); else scene.sharpen() }
function arrive() {
  if (cam.go) return
  html.classList.remove('flying'); clearTimeout(nap)
  if (S.space === 'lake') nap = setTimeout(finest, 900)
  if (S.space === 'toys' || S.space === 'story') nap = setTimeout(rest, 1000) // 压暗以后看不见水，不用一直算
  else rest()
}
const rest = () => scene.pause(document.hidden || ((S.space === 'toys' || S.space === 'story') && !cam.go && !html.classList.contains('flying')))

// ---------------------------------------------------------------- 去哪儿。网址：#lake、#toys、#story；浏览器后退就是原路回来
function show(to, focus) {
  const from = S.space; if (to === from) return
  S.space = to; html.dataset.space = to; document.title = TITLE[to]
  light(null); pick(null); cord.rest(); inert(); Sound.enter(to)
  if (to === 'toys') pictures()
  if (to === 'lake') wakeLake()
  fly()
  if (focus) (to === 'desk' ? $(`#desk .doors [data-go=${from}]`) : $(`#${to} [data-go]`))?.focus({ preventScroll: true })
}
const inert = () => $$('.space').forEach((n) => { n.inert = n.id !== S.space })
const pictures = () => { $('.row').scrollTo(0, 0); $$('.toy img').forEach((i) => { if (!i.src) i.src = `assets/toys/${i.closest('.toy').dataset.toy}.webp` }) }
let leaving = false, next = null
function go(to, focus) {
  if (leaving) { next = [to, focus]; return }
  if (to === S.space) return
  if (to === 'desk' && history.state?.from === 'desk') { leaving = { focus }; history.back(); return }
  history.pushState({ from: S.space }, '', to === 'desk' ? location.pathname + location.search : '#' + to)
  show(to, focus)
}
addEventListener('popstate', () => {
  const { focus } = leaving || {}, then = next; leaving = false; next = null
  show(fromUrl(), focus)
  if (then) go(...then)
})

// ---------------------------------------------------------------- 手
addEventListener('pointerdown', (e) => { byTouch = e.pointerType === 'touch' }, true)
let off
addEventListener('pointerover', (e) => {
  if (e.pointerType === 'touch') return
  byTouch = false; clearTimeout(off)
  const n = e.target.closest('[data-lit]'), t = e.target.closest('.toy')
  if (n) light(n.dataset.lit); else if (S.lit) off = setTimeout(() => light(null), 140)
  if (t) pick(t); else if (S.toy) pick(null)
})
addEventListener('focusin', (e) => {
  if (!e.target.matches(':focus-visible')) return
  const n = e.target.closest('[data-lit]'), t = e.target.closest('.toy')
  if (S.space === 'desk') light(n?.dataset.lit ?? null)
  if (t) { pick(t); t.scrollIntoView({ block: 'nearest', inline: 'center', behavior: calm ? 'auto' : 'smooth' }) }
})
addEventListener('click', (e) => {
  const q = (s) => e.target.closest(s); let n
  if (q('.open') || q('.cord')) return
  if (n = q('[data-go]')) { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); return go(n.dataset.go, e.detail === 0) }
  if (q('[data-lamp]')) { Sound.wake(); cord.pull(); if (byTouch) light(null); return }
  if (n = q('a[data-lit]')) { if (byTouch && S.lit !== n.dataset.lit) { e.preventDefault(); light(n.dataset.lit) } return }
  if (n = q('.toy')) { if (byTouch && S.toy !== n) { e.preventDefault(); pick(n) } return }
  if (q('[data-music]')) return Sound.music()
  if (n = q('[data-p]')) return goSeason(+n.dataset.p)
  if (S.lit) light(null)
})
addEventListener('keydown', (e) => { if (e.key === 'Escape' && !e.metaKey && !e.ctrlKey && !e.altKey) go('desk', true) })
// 手机上滑走了，说明也收起来
$('.row').addEventListener('scroll', () => { if (!byTouch || !S.toy) return; const r = S.toy.getBoundingClientRect(); if (r.right < 40 || r.left > innerWidth - 40) pick(null) }, { passive: true })
// 横着滑：滚轮上下也算左右
$('.row').addEventListener('wheel', (e) => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { $('.row').scrollLeft += e.deltaY; e.preventDefault() } }, { passive: false })
addEventListener('resize', () => { html.classList.toggle('phone', stage.clientWidth / stage.clientHeight < .8); light(S.lit) })
// 停着的时候补一帧（没有引擎就换一张静图），画好了再把上一幕撤掉
const redraw = (undo) => Promise.resolve(scene.moving || scene.refresh()).finally(() => undo && undo())
// 点一下：时间往近的那边走（往后顺着走，往前倒着走），走完整的一天一夜，日落、星空、日出、雪线、叶色都看得见。还没走到时再点一次，直接到
function goSeason(p) {
  const jump = calm || !scene.live, undo = jump && scene.fade()
  clock.season(p, jump); redraw(undo)
  if (!scene.live) line(LINES[quarter(clock.P) * 2][1])
  passed(); Sound.season(true)
}
// 按住「春夏秋冬」左右拖：用手拨时间，往右是往后
const year = $('.year'); let dial = null
year.addEventListener('pointerdown', (e) => { if (!e.button && scene.live && !dial) dial = { id: e.pointerId, x: e.clientX, on: false } })
addEventListener('pointermove', (e) => {
  if (dial?.id !== e.pointerId) return
  if (!dial.on) {
    if (Math.abs(e.clientX - dial.x) < 6) return
    dial.on = true; dial.x = e.clientX; clock.grab(); html.classList.add('dial'); try { year.setPointerCapture(e.pointerId) } catch {}
  }
  clock.drag((e.clientX - dial.x) / 150 * .25)
  if (calm) { clock.tick(1); passed(); scene.refresh() }
})
const undial = (e) => {
  if (dial?.id !== e.pointerId) return
  if (dial.on) { clock.release(); html.classList.remove('dial'); addEventListener('click', stopClick, { capture: true, once: true }); setTimeout(() => removeEventListener('click', stopClick, true), 60) }
  dial = null
}
const stopClick = (e) => { e.stopPropagation(); e.preventDefault() }
for (const n of ['pointerup', 'pointercancel']) addEventListener(n, undial)

// 点水、划水：按住越久水花越大，拖着走有尾迹。都是原项目的水波
let wet = null, tapped = null
view.addEventListener('pointerdown', (e) => {
  if (S.space !== 'lake' || e.button || wet) return
  const at = scene.at(e.clientX, e.clientY); if (!at) return // 天空不能拖
  try { view.setPointerCapture(e.pointerId) } catch {}
  wet = { id: e.pointerId, x: e.clientX, y: e.clientY, px: e.clientX, py: e.clientY, at, last: at, t: performance.now(), stamp: e.timeStamp, path: 0, moved: false }
})
view.addEventListener('pointermove', (e) => {
  if (wet?.id !== e.pointerId || !scene.live) return
  if (!wet.moved && Math.hypot(e.clientX - wet.x, e.clientY - wet.y) < (e.pointerType === 'mouse' ? 2 : 4)) return
  wet.moved = true; scene.stir()
  for (const c of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) {
    const at = scene.at(c.clientX, c.clientY); if (!at) continue
    const ms = Math.max(4, c.timeStamp - wet.stamp), px = Math.hypot(c.clientX - wet.px, c.clientY - wet.py)
    scene.lake.drag(...wet.last, ...at, ms / 1000)
    wet.path += px
    if (wet.path >= 32 && px / ms > .21 && !scene.lake.isIce(...at)) Sound.splash(c, .55)
    Object.assign(wet, { last: at, stamp: c.timeStamp, px: c.clientX, py: c.clientY })
  }
})
view.addEventListener('pointerup', (e) => {
  if (wet?.id !== e.pointerId) return
  const w = wet, hold = performance.now() - w.t; wet = null
  if (w.moved || !scene.live) return
  tapped = { clientX: e.clientX, clientY: e.clientY, k: .8 + Math.min(hold, 260) / 260 * .35 }
  scene.stir(); scene.lake.tap(...w.at, hold)
})
view.addEventListener('pointercancel', () => { wet = null })

// ---------------------------------------------------------------- 声音：背景声用到才下载。音乐默认打开，浏览器不让就等第一次触碰；点「音乐」关掉，这次就一直关着
const Sound = (() => {
  let a = null, making = null, want = true, touched = false, shown = false
  const save = navigator.connection?.saveData
  const now = () => clock.state // 鸟、虫、雨、风都跟着画面里的时候
  const make = () => making ??= import('./audio.js').then((m) => { a = m.createSound(paint); a.readyCord(); a.season(now()); a.enter(S.space) }).catch(() => { making = null })
  const wake = () => { a?.unlock(); if (!a) make().then(() => a?.unlock()) }
  const paint = (outside) => { if (outside === true) want = false; $$('[data-music]').forEach((n) => n.setAttribute('aria-pressed', !!a?.live())) }
  const play = () => {
    if (!want || !shown || document.hidden || a?.live() || (save && !touched)) return
    if (a) a.music(true); else make().then(() => { if (want) a?.music(true) })
  }
  // 点哪儿都算第一次触碰。「音乐」自己管自己；要开新窗口的链接不算，免得跳走前冒一声
  const touch = (e) => {
    if (e.button || e.metaKey || e.ctrlKey || e.altKey || e.key === 'Escape') return
    const on = (s) => e.target.closest?.(s), key = e.type === 'keydown' && e.key !== 'Enter' && e.key !== ' '
    if (!key && (on('[data-music]') || (on('a[target]') && !(e.type === 'click' && e.defaultPrevented)))) return
    touched = true; play()
  }
  for (const n of ['pointerdown', 'mousedown', 'pointerup', 'touchend', 'click', 'keydown']) addEventListener(n, touch, { passive: true })
  for (const n of ['pointerup', 'touchend', 'keydown']) addEventListener(n, () => { if (a || S.space === 'lake') wake() }, { passive: true })
  document.addEventListener('visibilitychange', () => { rest(); a?.hush(document.hidden); play() })
  return {
    make, wake, season: (chime) => a?.season(now(), chime), tick: () => a?.tick(), enter: (s) => { a?.enter(s) },
    pull: (...v) => a?.pull(...v),
    splash(e, k, ice) { wake(); a?.splash(Math.min(1, Math.max(.1, (e.clientY / innerHeight - .4) / .6)), { strength: k, x: e.clientX, ice }) },
    begin() { shown = true; make(); play() },
    music() { if (a?.live()) { want = false; a.music(false) } else { want = touched = true; play() } },
  }
})()

inert(); document.title = TITLE[S.space]; html.dataset.space = S.space
if (S.space === 'toys') pictures()
arrive()
addEventListener('pagehide', (e) => { if (!e.persisted) scene.close() })
if (location.search.includes('debug')) window.site = { S, cam, scene, cord, clock }
