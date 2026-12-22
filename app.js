import { seasonAt, LINES } from './seasons.js'
import { createLake } from './lake/lake.js'
import { createCord } from './cord.js'

const $ = (q, r = document) => r.querySelector(q), $$ = (q, r = document) => [...r.querySelectorAll(q)]
const html = document.documentElement, stage = $('#stage'), view = $('#view'), rig = $('#rig')
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
const TITLE = { desk: '韩熔', lake: '湖边 · 韩熔', toys: '小玩具 · 韩熔', story: '云图 · 韩熔' }
const fromUrl = () => { const s = location.hash.slice(1); return TITLE[s] ? s : 'desk' }
const S = { space: fromUrl(), p: window.__today ?? 0.875, verse: 0, day: false, lit: null, toy: null }
const quarter = () => Math.floor(S.p * 4) % 4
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
function verse() {
  const i = quarter(), first = [0, 1, 1, 0][i] // 先出和画面对得上的那句：湖没结冰，也没下雨
  $$('.year button').forEach((b, j) => b.setAttribute('aria-pressed', i === j))
  say('lake', LINES[i * 2 + (first + S.verse) % 2][1])
}

// ---------------------------------------------------------------- 画面。lake 每动一下都把取景报回来，绳子跟着桌子同一帧走
// 每季桌面有一点调色，绳子用同一份（和 lake/lake.js 的 wood 一致）
const WOOD = [['brightness(1.02) saturate(.94)', 'brightness(1.025) saturate(.93)'], ['brightness(1.005) saturate(1.035)', 'brightness(1.033) saturate(1.06)'], ['sepia(.074) saturate(1.145)', 'sepia(.17) saturate(1.17) brightness(.983)'], ['none', 'none']]
const tint = () => { $('.pull').style.filter = WOOD[quarter()][+S.day] }
let shape = ''
const far = () => S.space === 'lake' || S.space === 'toys' // 小玩具压在湖面上，云图压在桌前
const cord = createCord({
  canvas: $('.pull'), hot: $('.hits .cord'), flash: $('.flash'), stage, calm,
  active: () => S.space === 'desk' && !html.classList.contains('flying'), touched: () => { if (byTouch) light(null) },
  toggle() { S.day = !S.day; lake.setDay(S.day).then(spare); tint(); $('[data-lamp]').setAttribute('aria-pressed', S.day); Sound.season(); return S.day },
  sound: { pull: (...a) => Sound.pull(...a), wake: () => Sound.wake(), near: () => { lake.prepare(); Sound.make() } },
})
let cam = { p: +far(), v: 0, raf: 0, to: +far() }
const lake = createLake(view, {
  season: quarter(), day: false, progress: cam.p, reduced: calm, early: window.__sky,
  onlayout(f) {
    const key = [f.mobile, f.W, f.H, f.shown].join()
    if (f.shown && key !== shape) { shape = key; Object.assign(rig.style, { width: f.w + 'px', height: f.h + 'px' }); cord.layout(f.mobile, { x: f.x, y: f.y, w: f.w, h: f.h }) }
    rig.style.transform = f.still ? `translate(${f.x}px,${f.y}px)` : `translate3d(${f.tx}px,${f.ty}px,0) scale(${f.z})`
    rig.style.transformOrigin = '0 0'; rig.style.opacity = f.progress > (f.still ? .5 : .97) || f.mobile !== html.classList.contains('phone') ? 0 : 1
  },
  onlight(v) { cord.light(v) },
})
const spare = () => { if (S.space === 'desk' && !cam.raf && !navigator.connection?.saveData) lake.prepare() } // 桌前闲下来，把另一半昼夜备好，拉灯才跟手
lake.ready.then(() => {
  html.classList.add('seen'); tint()
  if (!calm) setTimeout(() => cord.nudge(), 1300) // 进来以后绳子自己晃一次
  setTimeout(Sound.begin, 400) // 首屏出来了才去下音乐
  setTimeout(spare, 1600)
}, () => Sound.begin())

// 镜头：半路改主意，带着原来的速度拐回去，不停顿也不跳
function fly() {
  const to = +far(); if (cam.to === to && (cam.raf || cam.p === to)) return arrive()
  cancelAnimationFrame(cam.raf); cam.raf = 0; cam.to = to; lake.pause(false)
  if (calm || lake.still) { cam.p = to; cam.v = 0; lake.setProgress(to); return arrive() }
  html.classList.add('flying')
  const a = cam.p, v = cam.v, T = 1.45 * Math.max(.4, Math.sqrt(Math.abs(to - a))), t0 = performance.now()
  const step = (now) => {
    const u = Math.min(1, Math.max(0, (now - t0) / 1000 / T)), w = 1 - u
    cam.p = Math.min(1, Math.max(0, a * w * w * (1 + 2 * u) + v * T * u * w * w + to * u * u * (3 - 2 * u)))
    cam.v = (6 * u * w * (to - a) + v * T * w * (1 - 3 * u)) / T
    lake.setProgress(cam.p)
    if (u < 1) { cam.raf = requestAnimationFrame(step); return }
    cam.raf = 0; cam.v = 0; cam.p = to; lake.setProgress(to); arrive()
  }
  cam.raf = requestAnimationFrame(step)
}
let nap
function arrive() {
  if (cam.raf) return
  html.classList.remove('flying'); clearTimeout(nap)
  if (S.space === 'toys' || S.space === 'story') nap = setTimeout(rest, 1000) // 压暗以后看不见水，不用一直算
  else { rest(); setTimeout(spare, 500) }
}
const rest = () => lake.pause(document.hidden || ((S.space === 'toys' || S.space === 'story') && !cam.raf && !html.classList.contains('flying')))

// ---------------------------------------------------------------- 去哪儿。网址：#lake、#toys、#story；浏览器后退就是原路回来
function show(to, focus) {
  const from = S.space; if (to === from) return
  S.space = to; html.dataset.space = to; document.title = TITLE[to]
  light(null); pick(null); cord.rest(); inert(); Sound.enter(to)
  if (to === 'toys') pictures()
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
  if (n?.matches('[data-lamp]')) lake.prepare()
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
  if (n = q('[data-p]')) return season(+n.dataset.p)
  if (S.lit) light(null)
})
addEventListener('keydown', (e) => { if (e.key === 'Escape' && !e.metaKey && !e.ctrlKey && !e.altKey) go('desk', true) })
// 手机上滑走了，说明也收起来
$('.row').addEventListener('scroll', () => { if (!byTouch || !S.toy) return; const r = S.toy.getBoundingClientRect(); if (r.right < 40 || r.left > innerWidth - 40) pick(null) }, { passive: true })
// 横着滑：滚轮上下也算左右
$('.row').addEventListener('wheel', (e) => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { $('.row').scrollLeft += e.deltaY; e.preventDefault() } }, { passive: false })
addEventListener('resize', () => { html.classList.toggle('phone', stage.clientWidth / stage.clientHeight < .8); light(S.lit) })
function season(p) {
  S.verse = S.p === p ? S.verse + 1 : 0 // 再点一次同一季，换另一句
  S.p = p; html.dataset.season = quarter(); verse(); tint(); lake.setSeason(quarter()); Sound.season(true)
}

// 点水、划水
let wet = null
const wave = (e, k) => { if (lake.ripple(e.clientX, e.clientY, k)) Sound.splash(e, k) }
view.addEventListener('pointerdown', (e) => { if (S.space !== 'lake' || e.button) return; wet = { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp }; try { view.setPointerCapture(e.pointerId) } catch {} wave(e, 1) })
view.addEventListener('pointermove', (e) => { if (wet?.id !== e.pointerId || e.timeStamp - wet.t < 58 || Math.hypot(e.clientX - wet.x, e.clientY - wet.y) < 10) return; Object.assign(wet, { x: e.clientX, y: e.clientY, t: e.timeStamp }); wave(e, .55) })
for (const n of ['pointerup', 'pointercancel']) view.addEventListener(n, () => { wet = null })

// ---------------------------------------------------------------- 声音：背景声用到才下载。音乐默认打开，浏览器不让就等第一次触碰；点「音乐」关掉，这次就一直关着
const Sound = (() => {
  let a = null, making = null, want = true, touched = false, shown = false
  const save = navigator.connection?.saveData
  // 白天有鸟、夜里有虫；画面里没有雨，就不放雨声
  const now = () => ({ ...seasonAt(S.p), hours: S.day ? 13 : 23, rain: 0 })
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
    make, wake, season: (chime) => a?.season(now(), chime), enter: (s) => { a?.enter(s) },
    pull: (...v) => a?.pull(...v),
    splash(e, k) { wake(); a?.splash(Math.min(1, Math.max(.1, (e.clientY / innerHeight - .4) / .6)), { strength: k, x: e.clientX }) },
    begin() { shown = true; make(); play() },
    music() { if (a?.live()) { want = false; a.music(false) } else { want = touched = true; play() } },
  }
})()

inert(); verse(); document.title = TITLE[S.space]; html.dataset.space = S.space
if (S.space === 'toys') pictures()
arrive()
addEventListener('pagehide', (e) => { if (!e.persisted) lake.destroy() })
if (location.search.includes('debug')) window.site = { S, cam, lake, cord }
