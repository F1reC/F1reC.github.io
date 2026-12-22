// 灯绳：一颗一颗的珠子和一个坠子，能抓、能拉、能点。
// RIG 是从桌面那次渲染里量出来的透视、灯罩前沿和贴图范围，pack.py 写入
const RIG = {"wide":{"M":[[0.0005662808652246457,0.00014009791843003376,0.8119314107129768],[0.0,0.001028658282682334,0.27284276653616657],[0.0,0.00028019583686006753,1.0]],"rim":[[0.7574,0.25594],[0.75759,0.25908],[0.75816,0.26229],[0.75911,0.26554],[0.76043,0.26883],[0.76213,0.27214],[0.7642,0.27545],[0.76664,0.27875],[0.76945,0.28202],[0.7726,0.28523],[0.77609,0.28839],[0.77992,0.29145],[0.78405,0.29442],[0.78847,0.29727],[0.79316,0.29998],[0.79809,0.30254],[0.80325,0.30494],[0.80861,0.30714],[0.81412,0.30915],[0.81978,0.31095],[0.82553,0.31252],[0.83136,0.31386],[0.83722,0.31496],[0.84308,0.31581],[0.84891,0.3164],[0.85468,0.31673],[0.86034,0.31679],[0.86586,0.3166],[0.87122,0.31613],[0.87638,0.31542],[0.88131,0.31444],[0.88598,0.31322],[0.89036,0.31177],[0.89444,0.31008],[0.89819,0.30817],[0.9016,0.30606],[0.90463,0.30376],[0.90729,0.30128],[0.90956,0.29864],[0.91144,0.29586],[0.91291,0.29295],[0.91397,0.28993],[0.91463,0.28682],[0.91488,0.28363]],"box":[13016,2159,13446,3778],"W":4096,"H":2304,"zoom":4,"mm":8.776},"phone":{"M":[[0.0006666319085139844,0.00017093547175597883,0.7067914269678687],[0.0,0.00036285326645639433,0.338519859922361],[0.0,0.00034187094351195767,1.0]],"rim":[[0.64809,0.33348],[0.64846,0.33521],[0.64928,0.33694],[0.65053,0.33868],[0.65221,0.34041],[0.65433,0.34213],[0.65686,0.34381],[0.65982,0.34547],[0.66318,0.34708],[0.66693,0.34864],[0.67105,0.35013],[0.67553,0.35156],[0.68034,0.35291],[0.68546,0.35418],[0.69086,0.35535],[0.69653,0.35642],[0.70242,0.35739],[0.70851,0.35825],[0.71476,0.35899],[0.72114,0.3596],[0.72762,0.36009],[0.73415,0.36046],[0.74071,0.36069],[0.74725,0.36079],[0.75375,0.36076],[0.76016,0.36059],[0.76644,0.36029],[0.77257,0.35986],[0.77851,0.35931],[0.78422,0.35863],[0.78968,0.35783],[0.79486,0.35692],[0.79973,0.3559],[0.80426,0.35478],[0.80843,0.35356],[0.81223,0.35225],[0.81563,0.35086],[0.81862,0.34939],[0.82119,0.34786],[0.82333,0.34628],[0.82503,0.34465],[0.82628,0.34297],[0.82709,0.34127],[0.82744,0.33955]],"box":[3980,4099,4123,4665],"W":1440,"H":3120,"zoom":4,"mm":3.084}}
const loadArt = async (src) => { const im = new Image(); im.src = src; await im.decode(); return im }

// 全部在绳子所在的那个平面里算，单位毫米：X 往右，Z 往下，原点在灯罩下沿那么高；画的时候再按镜头透视投到图上
export function createCord({ canvas: cv, hot, flash, stage, calm, toggle, sound, active, touched }) {
  const GAP = 3.92, HANG = 11, TOP = 14, L0 = 138 - TOP, N = 58, SLOTS = 26 // 珠距、坠子重心到第一颗珠、出绳点、静止绳长、珠子数、能用的贴图格
  const g = cv.getContext('2d')
  const arc = (i) => i ? HANG + GAP * (i - 1) : 0
  const p = Array.from({ length: N }, () => ({ x: 0, z: 0, u: 0, v: 0 }))
  let box, day = 0, isDay = false, M, R, o, dpr, px, set, art = {}, e = 0, ev = 0, hand = null, auto = null, queue = 0, armed = true, tick = false, raf = 0, last = 0, rest = 0, lean = 1
  let MAX, CLICK, GIVE
  const clamp = (a, v, b) => Math.max(a, Math.min(v, b))
  const at = (x, z) => { const w = M[2][0] * x + M[2][1] * z + M[2][2]; return [(M[0][0] * x + M[0][1] * z + M[0][2]) / w * box.w + box.x, (M[1][0] * x + M[1][1] * z + M[1][2]) / w * box.h + box.y] }
  const back = (X, Y) => { // 屏幕 → 平面
    const u = (X - box.x) / box.w, v = (Y - box.y) / box.h, a = M[0][0] - u * M[2][0], b = M[0][1] - u * M[2][1], c = u * M[2][2] - M[0][2], d = M[1][0] - v * M[2][0], f = M[1][1] - v * M[2][1], h = v * M[2][2] - M[1][2], D = a * f - b * d
    return [(c * f - b * h) / D, (a * h - c * d) / D]
  }
  const still = () => { e = ev = 0; for (let i = 0; i < N; i++) { const q = p[i]; q.x = q.u = 0; q.z = q.v = TOP + L0 - arc(i) } }

  // 贴图先按屏幕大小缩好，之后每帧只是搬运
  async function layout(ph, at0) {
    box = at0; o = RIG[ph ? 'phone' : 'wide']; M = o.M; set = null
    const k = ph ? '-phone' : '', [a, b] = [at(0, 60), at(0, 120)]; px = Math.hypot(a[0] - b[0], a[1] - b[1]) / 60 // 一毫米多少像素
    MAX = ph ? 104 : 72; CLICK = ph ? 50 : 34; GIVE = ph ? .55 : 1
    // 画布只盖住绳子到得了的地方
    const c = [[-125, 20], [125, 20], [-125, 235], [125, 235]].map((q) => at(...q)), xs = c.map((q) => q[0]), ys = c.map((q) => q[1])
    R = { x: Math.floor(Math.min(...xs)), y: Math.floor(Math.min(...ys)) }; R.w = Math.ceil(Math.max(...xs)) - R.x; R.h = Math.ceil(Math.max(...ys)) - R.y
    dpr = Math.min(3, devicePixelRatio || 1); cv.width = Math.round(R.w * dpr); cv.height = Math.round(R.h * dpr)
    Object.assign(cv.style, { left: R.x - box.x + 'px', top: R.y - box.y + 'px', width: R.w + 'px', height: R.h + 'px' })
    // 能抓的范围：至少 44 像素宽，跟着静止的绳子
    const t = at(0, 34), d = at(0, 146), w = Math.max(44, Math.abs(t[0] - d[0]) + 26), hh = Math.max(48, d[1] - t[1] + (ph ? 16 : 14))
    Object.assign(hot.style, { left: (t[0] + d[0]) / 2 - w / 2 + 'px', top: (ph ? d[1] + 12 - hh : t[1]) + 'px', width: w + 'px', height: hh + 'px' })
    if (hand) drop(); still()
    const f = box.w * dpr / (o.W * o.zoom), z = Math.min(1, f * 2), mine = set = {}
    for (const n of ['night', 'day']) {
      const im = art[n + k] ||= await loadArt(`assets/cord/${n}${k}.webp`), s = document.createElement('canvas'); s.width = Math.ceil(im.width * z); s.height = Math.ceil(im.height * z)
      const c2 = s.getContext('2d'); c2.imageSmoothingQuality = 'high'; c2.drawImage(im, 0, 0, im.width * z, im.height * z); mine[n] = s
    }
    if (set !== mine) return
    set.z = z; set.f = f / z
    // 每颗珠子静止时在贴图里的位置
    set.at = Array.from({ length: SLOTS + 1 }, (_, i) => { const w = M[2][1] * (127 - GAP * i) + M[2][2], Z = 127 - GAP * i; return [((M[0][1] * Z + M[0][2]) / w * o.W * o.zoom - o.box[0]) * z, ((M[1][1] * Z + M[1][2]) / w * o.H * o.zoom - o.box[1]) * z, M[2][1] * Z + M[2][2]] })
    set.a0 = Math.atan2(set.at[0][0] - set.at[9][0], set.at[0][1] - set.at[9][1])
    draw()
  }
  function draw() {
    if (!set?.at) return
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cv.width, cv.height); g.imageSmoothingQuality = 'high'
    // 灯罩前沿以下才看得见
    g.save(); g.beginPath(); g.moveTo(0, cv.height)
    const rim = o.rim.map(([u, v]) => [(u * box.w + box.x - R.x) * dpr, (v * box.h + box.y - R.y) * dpr])
    g.lineTo(rim[0][0], cv.height); for (const q of rim) g.lineTo(q[0], q[1]); g.lineTo(rim[rim.length - 1][0], cv.height); g.closePath(); g.clip()
    const pos = p.map((q) => { const s = at(q.x, q.z); return [(s[0] - R.x) * dpr, (s[1] - R.y) * dpr] })
    const put = (im, i, a) => {
      // 坠子用它自己的贴图，珠子按现在的高度取那一格的光；绳子露出来的部分珠距不变
      const q = pos[i], s = i === 1 ? 0 : clamp(1, Math.round((127 - p[i].z) / GAP), SLOTS - 1), c = set.at[s], up = pos[i + 1], dn = pos[i - 1]
      const t = Math.atan2(dn[0] - up[0], dn[1] - up[1]) - set.a0, k = set.f * c[2] / (M[2][1] * p[i].z + M[2][2]), h = (s ? c[1] - set.at[s + 1][1] : set.at[0][1] - set.at[1][1]) * .6, w = 13 * o.mm * set.z
      const cs = Math.cos(t) * k, sn = Math.sin(t) * k, top = c[1] - h, bot = s ? c[1] + h : im.height, l = s ? Math.max(0, c[0] - w) : 0, r = s ? Math.min(im.width, c[0] + w) : im.width
      g.globalAlpha = a; g.setTransform(cs, -sn, sn, cs, q[0], q[1]); g.drawImage(im, l, top, r - l, bot - top, l - c[0], top - c[1], r - l, bot - top)
    }
    for (let i = N - 2; i > 0; i--) if (p[i].z > 22) { if (day < 1) put(set.night, i, 1); if (day > 0) put(set.day, i, day) }
    g.restore()
  }

  const h = 1 / 240
  function step() {
    if (auto) {
      auto.t += h; const t = Math.min(1, auto.t / .105); hand.x = auto.x * (1 - t); hand.z = TOP + L0 + CLICK * 1.12 * t * (2 - t); hand.e = CLICK * 1.12 * t * (2 - t)
      if (t === 1) drop(true)
    }
    if (hand) { ev = (hand.e - e) / h; e = hand.e } else if (e > 0 || ev > 0) {
      ev += (-1900 * e - 64 * ev) * h; e += ev * h
      if (e < 1.2 && tick) { tick = false; sound.pull(!isDay, true) }
      if (e <= 0) { e = 0; ev = 0 }
    }
    if (hand && armed && e >= CLICK) { armed = false; tick = true; fire() }
    if (e < CLICK * .4) armed = true
    const L = L0 + e, far = Math.hypot(p[0].x, p[0].z - TOP)
    const damp = Math.exp(-(rest > 90 ? 7 : 3.3) * h), G = 13600 * h * h
    let free = 0
    for (let i = 0; i < N; i++) {
      const q = p[i], a = arc(i)
      if (a >= L) { q.u = q.x; q.v = q.z; q.x = 0; q.z = TOP - (a - L); continue }
      free = i
      let dx = (q.x - q.u) * damp, dz = (q.z - q.v) * damp
      if (!hand && dz < 0 && far < L - .4) dz *= .55 // 收回来就停，不往上蹿
      q.u = q.x; q.v = q.z; q.x += clamp(-5, dx, 5); q.z += clamp(-9, dz, 9) + G
    }
    // 坠子重、链子轻：坠子只认绳长（像钟摆），珠子夹在出绳点和坠子中间跟着弯
    const A = { x: 0, z: TOP }, grip = hand ? hand.i : -1, q0 = p[0]
    const within = (q, r, l) => { const dx = q.x - r.x, dz = q.z - r.z, d = Math.hypot(dx, dz); if (d > l) { q.x = r.x + dx * l / d; q.z = r.z + dz * l / d } }
    if (hand) { p[grip].x = hand.x; p[grip].z = hand.z }
    if (grip) { if (grip > 0) within(q0, p[grip], arc(grip)); within(q0, A, L) }
    for (let n = 0; n < 14; n++) for (let j = 0; j <= free; j++) {
      const i = n % 2 ? j : free - j, q = p[i], end = i === free, r = end ? A : p[i + 1]
      const l = end ? L - arc(i) : arc(i + 1) - arc(i), dx = q.x - r.x, dz = q.z - r.z, d = Math.hypot(dx, dz) || 1e-6
      const want = d > l ? l : d < l * .9 ? l * .9 : d, a = i === 0 || i === grip ? 0 : 1, b = end || i + 1 === grip ? 0 : 1
      if (want === d || !(a + b)) continue
      const s = (want - d) / d / (a + b); q.x += dx * s * a; q.z += dz * s * a; r.x -= dx * s * b; r.z -= dz * s * b
    }
    // 吃上劲就绷直
    if (e > 0) { const m = Math.max(0, grip), t = p[m], k = Math.min(.35, e * .03), s = L - arc(m); for (let i = m + 1; i <= free; i++) { const f = (L - arc(i)) / s; p[i].x += (t.x * f - p[i].x) * k; p[i].z += (TOP + (t.z - TOP) * f - p[i].z) * k } }
    // 谁也不会离开绳长能到的范围
    for (let i = 1; i <= free; i++) if (i !== grip) { within(p[i], q0, arc(i)); within(p[i], A, L - arc(i)) }
    if (hand && hand.i) return
    const v = Math.hypot(p[0].x - p[0].u, p[0].z - p[0].v) / h
    rest = !hand && e === 0 && Math.abs(p[0].x) * px < .7 && v * px < 7 ? rest + 1 : 0
  }
  function frame(t) {
    raf = 0; let dt = Math.min(.05, (t - last) / 1000 || 1 / 60) + (frame.left || 0); last = t
    while (dt >= h) { step(); dt -= h } frame.left = dt
    if (!hand && queue && e < CLICK * .3) { queue--; pull() }
    if (!hand && e === 0 && rest > 40 && Math.max(...p.slice(0, 32).map((q, i) => Math.abs(q.x) + Math.abs(q.z - (TOP + L0 - arc(i))) * .5)) * px < .12) { still(); draw(); last = 0; frame.left = 0; return }
    draw(); raf = requestAnimationFrame(frame)
  }
  const wake = () => { rest = 0; if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame) } }

  // 手拉到哪儿，绳子给到哪儿：先跟手，越拉越紧，到 MAX 就到头
  function reach(x, z) {
    const r0 = L0 - arc(hand.i); let dx = x, dz = z - TOP, a = Math.atan2(dx, Math.max(1, dz)); a = .74 * Math.tanh(a / .74)
    const d = dz < 0 ? 0 : Math.hypot(dx, dz), more = d - r0, ex = more > 0 ? MAX * (1 - Math.exp(-more * GIVE / MAX)) : 0, r = Math.max(r0 * .93, more > 0 ? r0 + ex : d)
    hand.x = Math.sin(a) * r; hand.z = TOP + Math.cos(a) * r; hand.e = ex
  }
  function grab(X, Y) {
    if (auto && armed) queue++ // 上一下还没拉到位就又按下来，那一下不能丢
    auto = null; const [x, z] = back(X, Y); let i = 0, best = 1e9
    p.forEach((q, j) => { const d = Math.hypot(q.x - x, q.z - z); if (q.z > 34 && d < best) { best = d; i = j } })
    if (i < 3) i = 0
    hand = { i, dx: p[i].x - x, dz: p[i].z - z, e, x: p[i].x, z: p[i].z }
    // 绳子还没收完就又被抓住：从手现在的位置接着算，不跳
    if (e > 0) { const r0 = L0 - arc(i), d = Math.hypot(hand.x, hand.z - TOP), need = -Math.log(1 - Math.min(.98, e / MAX)) * MAX / GIVE; hand.dz += r0 + need - d }
    reach(x + hand.dx, z + hand.dz); wake()
  }
  function drag(X, Y) { const [x, z] = back(X, Y); reach(x + hand.dx, z + hand.dz); wake() }
  const push = (v) => { for (const q of p) if (q.z > TOP) q.u -= v * h * (q.z - TOP) / L0 } // 整条一起带着走，越往下越快
  function drop(self) {
    const q = p[0], side = q.x > 2 ? 1 : q.x < -2 ? -1 : (lean = -lean), n = !armed || self ? 1 : .4
    for (let i = 0; i < N; i++) { const b = p[i]; b.u = b.x - clamp(-420, (b.x - b.u) / h * .5, 420) * h * .8 }
    push(side * n * Math.min(170, 72 / px) * (Math.abs(q.x) > 12 ? .3 : 1)); q.v = q.z
    ev = 0; hand = auto = null; wake()
  }
  function pull() {
    if (calm) return fire()
    if (hand) { if (auto) queue++; return }
    if (e > CLICK * .3) { queue++; return wake() }
    hand = { i: 0, x: p[0].x, z: p[0].z, e }; auto = { t: 0, x: p[0].x }; armed = true; wake()
  }
  function nudge() { if (calm || hand || e || !active()) return; lean = -lean; push(lean * Math.min(210, 58 / px)); wake() }

  // ---- 灯：先响、先震，画面由 toggle 去换；换到多少由 light 告诉回来，珠子跟着同一帧变色
  function fire() {
    isDay = toggle(); sound.pull(!isDay, false)
    try { navigator.vibrate?.(13) } catch {}
  }
  function light(v, pulled) {
    // 拉亮的那一下，灯丝冲亮再落回来稳住；天自己慢慢黑下来的时候不闪
    if (pulled && v < .5 && day >= .5 && !calm) { flash.getAnimations().forEach((a) => a.cancel()); flash.animate([{ opacity: 0 }, { opacity: 1, offset: .2 }, { opacity: .12, offset: .46 }, { opacity: .3, offset: .6 }, { opacity: 0 }], { duration: 330, easing: 'linear' }) }
    day = v; if (!raf) draw()
  }

  // ---- 手
  let id = null, from, moved, began
  hot.addEventListener('pointerdown', (ev) => {
    if (id !== null || ev.button) return
    ev.preventDefault(); id = ev.pointerId; from = [ev.clientX, ev.clientY]; moved = false; began = armed; hot.setPointerCapture(id); sound.wake(); document.documentElement.classList.add('held'); grab(ev.clientX - stage.offsetLeft, ev.clientY - stage.offsetTop)
  })
  hot.addEventListener('pointermove', (ev) => {
    if (ev.pointerId !== id || !hand) return
    if (Math.hypot(ev.clientX - from[0], ev.clientY - from[1]) > 4) moved = true
    // 一帧里拉到又松开也要算
    for (const c of ev.getCoalescedEvents?.().length ? ev.getCoalescedEvents() : [ev]) { drag(c.clientX - stage.offsetLeft, c.clientY - stage.offsetTop); if (armed && hand.e >= CLICK) { armed = false; tick = true; fire() } else if (hand.e < CLICK * .4) armed = true }
  })
  const up = (ev) => {
    if (ev.pointerId !== id) return
    id = null; document.documentElement.classList.remove('held'); if (hand) drop()
    if (ev.type === 'pointerup' && !moved) pull()
    touched()
  }
  for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) hot.addEventListener(n, up)
  addEventListener('blur', () => { if (id !== null) { id = null; document.documentElement.classList.remove('held'); if (hand) drop() } })
  hot.addEventListener('contextmenu', (ev) => ev.preventDefault())
  // 鼠标靠近时轻轻晃一下，走开再来才会再晃
  let near = false
  addEventListener('pointermove', (ev) => {
    if (ev.pointerType !== 'mouse' || !M || !active()) return
    const r = hot.getBoundingClientRect(), d = Math.hypot(Math.max(r.left - ev.clientX, 0, ev.clientX - r.right), Math.max(r.top - ev.clientY, 0, ev.clientY - r.bottom))
    if (!near && d < 44) { near = true; nudge(); sound.near() } else if (near && d > 120) near = false
  })
  // 离开桌前：手松开，绳子归位
  function rest0() { id = null; auto = hand = null; queue = 0; document.documentElement.classList.remove('held'); still(); if (o) draw() }
  return { layout, pull, nudge, light, rest: rest0, get state() { return { e, hand: !!hand, armed, awake: !!raf, p: p.map((q) => [q.x, q.z]), px, MAX, CLICK, queue } }, at }
}
