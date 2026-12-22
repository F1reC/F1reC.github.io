// 湖边的声音、灯绳和音乐。湖声都是 CC0（BigSoundBank），在 sfx/ 里处理过；灯绳那几声取自「台灯」。
const range = (n, name) => Array.from({ length: n }, (_, i) => `sfx/${name}${i + 1}.mp3`)
const DROPS = range(5, 'drop'), SWISHES = range(5, 'swish'), BOWLS = range(2, 'bowl')
const BEDS = { water: 'water-loop', rain: 'spring-rain', birds: 'morning-birds', cicadas: 'summer-cicadas', insects: 'night-insects', autumn: 'autumn-wind', winter: 'winter-wind' }
const MUSIC = 'music/cloud-atlas-end-title.m4a', MUSIC_LEVEL = 0.6
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }

// 每个样本都放过一遍才重复
function bag(list) {
  let pool = []
  return () => { if (!pool.length) pool = [...list].sort(() => Math.random() - 0.5); return pool.pop() }
}

// onmusic(关掉的是不是外面，比如耳机上的暂停键)：音乐响起或停下时叫一声
export function createSound(onmusic = () => {}) {
  const ctx = new (window.AudioContext || window.webkitAudioContext)()
  const out = ctx.createDynamicsCompressor()
  out.threshold.value = -2; out.ratio.value = 20
  out.connect(ctx.destination)
  const lakeOut = ctx.createGain(); lakeOut.gain.value = 0; lakeOut.connect(out)

  const buffers = new Map(), beds = {}
  const load = (url) => {
    if (!buffers.has(url)) buffers.set(url, fetch(url).then((r) => r.arrayBuffer()).then((b) => ctx.decodeAudioData(b)).catch(() => null))
    return buffers.get(url)
  }
  let space = 'desk', on = true, state = null, playing = false, song = null, turn = 0, ran = true
  ctx.addEventListener('statechange', () => onmusic())
  const nextDrop = bag(DROPS), nextSwish = bag(SWISHES), nextBowl = bag(BOWLS)
  const audible = () => on && space === 'lake'

  // 只下载这个季节用得到的背景声
  async function bed(name, level) {
    if (level < 0.02 && !beds[name]) return
    if (!beds[name]) {
      const g = beds[name] = ctx.createGain()
      g.gain.value = 0; g.connect(lakeOut)
      const buf = await load(`sfx/${BEDS[name]}.mp3`)
      if (!buf) return
      const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true; src.connect(g); src.start()
    }
    beds[name].level = level
    beds[name].gain.setTargetAtTime(level * (playing ? 0.8 : 1), ctx.currentTime, 1.2)
  }

  function mix() {
    lakeOut.gain.setTargetAtTime(audible() ? 1 : 0, ctx.currentTime, audible() ? 0.9 : 0.35)
    if (!audible() || !state) return
    const [sp, su, au, wi] = state.weights, h = state.hours % 24
    const day = smooth(6, 8, h) * (1 - smooth(19, 21, h))
    const wind = 0.8 * (0.36 + 0.64 * Math.pow(smooth(0.34, 1, Math.min(1, state.breeze / 88)), 0.82))
    bed('water', wind * (1 - 0.45 * wi))
    bed('rain', Math.min(1, state.rain * 1.2))
    bed('birds', (sp + 0.4 * su) * day * 0.75 * (1 - state.rain * 0.6))
    bed('cicadas', su * day * 0.7)
    bed('insects', (1 - day) * (su + 0.5 * sp + 0.3 * au) * 0.8)
    bed('autumn', au * 0.75)
    bed('winter', wi * 0.6)
  }

  async function shot(url, gain, { rate = 1, lowpass = 20000, pan = 0 } = {}) {
    const buf = await load(url)
    if (!buf || !audible()) return
    const src = ctx.createBufferSource(), lp = ctx.createBiquadFilter(), g = ctx.createGain(), p = ctx.createStereoPanner()
    src.buffer = buf; src.playbackRate.value = rate
    lp.type = 'lowpass'; lp.frequency.value = lowpass
    g.gain.value = gain; p.pan.value = pan
    src.connect(lp).connect(g).connect(p).connect(lakeOut)
    src.start()
  }

  // 原曲立体声直出，再加一路宽的混响，让音乐和湖声在同一个空间里
  function songChain() {
    if (song) return song
    const el = new Audio()
    el.loop = true; el.preload = 'auto'; el.src = MUSIC
    el.addEventListener('pause', () => { if (!playing) return; playing = false; mix(); setTimeout(() => onmusic(!playing && !document.hidden), 300) })
    const src = ctx.createMediaElementSource(el), dry = ctx.createGain(), wet = ctx.createGain(), vol = ctx.createGain()
    const high = ctx.createBiquadFilter(), verb = ctx.createConvolver()
    high.type = 'highpass'; high.frequency.value = 250
    const len = ctx.sampleRate * 3.2, ir = ctx.createBuffer(2, len, ctx.sampleRate)
    for (let c = 0; c < 2; c++) ir.getChannelData(c).forEach((_, i, a) => { a[i] = (Math.random() * 2 - 1) * Math.exp((-3.8 * i) / len) })
    verb.buffer = ir
    dry.gain.value = 0.9; wet.gain.value = 0.28; vol.gain.value = 0
    src.connect(dry).connect(vol)
    src.connect(high).connect(verb).connect(wet).connect(vol)
    vol.connect(out)
    const ear = ctx.createAnalyser(); src.connect(ear)
    return (song = { el, vol, ear, stop: 0 })
  }

  // 灯绳：一个文件里排着 12 段，每段 .24 秒：开灯 3 段、关灯 3 段、开灯后松手 3 段、关灯后松手 3 段
  let cord = null, lastPull = -1
  const readyCord = () => load('sfx/pull.flac').then((b) => { cord = b })

  let lastSwish = 0
  return {
    unlock() { if (ctx.state !== 'running') ctx.resume().catch(() => {}) },
    readyCord,
    pull(lamp, release) {
      if (!cord) { readyCord(); return }
      let v = Math.random() * 3 | 0; if (v === lastPull) v = (v + 1) % 3
      lastPull = v
      const src = ctx.createBufferSource(), g = ctx.createGain()
      src.buffer = cord; src.playbackRate.value = 0.978 + Math.random() * 0.044; g.gain.value = release ? 0.3 : 0.8
      src.connect(g).connect(out); src.start(0, ((lamp ? 0 : 3) + (release ? 6 : 0) + v) * 0.24, 0.24)
    },
    tick() { shot('sfx/tick.mp3', 0.09) }, // 用手拨时间时的一格
    enter(s) {
      space = s; mix()
      // 到了湖边，一年里要用的声音都先备好，换季时不用现下
      if (s === 'lake') setTimeout(() => { if (audible()) for (const f of [...Object.values(BEDS), 'tick']) load(`sfx/${f}.mp3`); if (audible()) for (const u of [...DROPS, ...SWISHES, ...BOWLS]) load(u) }, 1500)
    },
    water(v) { on = v; mix() },
    season(s, chime) { state = s; mix(); if (chime) shot(nextBowl(), 0.32, { lowpass: 4500, pan: 0.25 }) },
    splash(near, { strength = 1, x = 0, ice = false } = {}) {
      const pan = (x / innerWidth - 0.5) * 0.7
      if (ice) { if (strength >= 0.8) { shot('sfx/tick.mp3', 0.5, { rate: 0.55 + Math.random() * 0.2, pan }); shot(nextDrop(), 0.22, { rate: 0.6, lowpass: 900, pan }) } return } // 冰面：一声闷的裂响
      if (strength < 0.8) { // 划水
        const t = performance.now()
        if (t - lastSwish < 420) return
        lastSwish = t
        shot(nextSwish(), 0.5 * (0.45 + 0.55 * near), { rate: 0.9 + Math.random() * 0.2, lowpass: 1500 + near * 9000, pan })
      } else shot(nextDrop(), Math.min(1, 0.15 + 0.9 * Math.pow(near, 1.2)), { rate: 0.94 + Math.random() * 0.12, lowpass: 1800 + near * 14000, pan })
    },
    // 真的在响：开着、没暂停、声音通道也通
    live: () => playing && !song.el.paused && ctx.state === 'running',
    async music(v) {
      const me = ++turn
      const fade = (to, tc) => { const t = ctx.currentTime; song.vol.gain.cancelScheduledValues(t); song.vol.gain.setTargetAtTime(to, t, tc) }
      if (!v) {
        if (!song) return
        playing = false; fade(0, 0.25); mix()
        song.stop = setTimeout(() => song.el.pause(), 1200)
        return onmusic()
      }
      const s = songChain(), open = ctx.resume().catch(() => {})
      clearTimeout(s.stop)
      try { await s.el.play() } catch { return } // 浏览器不让：等下一次触碰
      if (ctx.state !== 'running') await Promise.race([open, new Promise((r) => setTimeout(r, 10000))]) // 准放了，但声音设备慢的时候要等它一下
      // Safari 说开始放了，声音还要晚一点才到，网慢时晚几秒：听见了再淡入（开头要是静音，最多等它走 1.5 秒）
      const heard = new Float32Array(s.ear.fftSize), from = s.el.currentTime
      while (me === turn && ctx.state === 'running' && !s.el.paused && s.el.currentTime - from < 1.5) {
        s.ear.getFloatTimeDomainData(heard)
        if (heard.some((v) => v)) break
        await new Promise((r) => setTimeout(r, 20))
      }
      if (me !== turn) return
      if (ctx.state !== 'running') return s.el.pause()
      playing = true; fade(MUSIC_LEVEL, 0.65); mix(); onmusic() // 真响了才开始淡入，约 2 秒
    },
    hush(v) { if (v) { ran = ctx.state === 'running'; ctx.suspend() } else if (ran) ctx.resume() },
  }
}
