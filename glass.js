// 液态玻璃：作品面板像一块厚玻璃，边缘一圈把背后的湖面轻轻往里折。
//
// 原理参考 Liquid Glass UI（https://liquidglass.onemorethink.dev，MIT）：玻璃边缘按法线方向位移背后的画面，
// 越靠边越强，中间平直。那个库是 React + WebGL，要先把页面画成一张贴图再折射；这里背后本来就是 WebGL 湖面，
// 所以直接在湖面的渲染里多做一步（lake.js 的 GLASS_FS）：面板打开时，沿面板边缘一圈把湖面往里折，
// 只动湖面，面板上的字和缩略图是普通 DOM，叠在上面，不经过任何滤镜。
//
// 面板中间的毛玻璃（模糊）挪到面板下面一块同样大小的 .works-blur 上，四边用遮罩淡出，露出边缘那圈清楚的折射。
// 只在 Chromium 桌面（精确指针、宽于 700）且湖面是 WebGL 时开启；Safari、手机、湖面没起来时，面板保持原来的毛玻璃。

// 两档：light（轻：边缘 24px、最多折 10px）和 strong（明显：边缘 48px、最多折 24px，边上有高光弧线和内侧暗边）。
// 最后只留一档时改这里；地址后面加 ?glass=light / ?glass=strong 可以临时对比
const GLASS_LEVEL = 'strong'
const LEVELS = { light: { band: 24, depth: 10 }, strong: { band: 48, depth: 24 } }
const level = () => {
  const q = new URLSearchParams(location.search).get('glass')
  return LEVELS[q] ? q : GLASS_LEVEL
}

// 只在 Chromium 桌面上开：WebKit（Safari）对带遮罩的 backdrop-filter 不做模糊，面板会透得看不清字；
// Firefox 没核对过，也先留在毛玻璃上
const chromium = () => !!navigator.userAgentData?.brands?.some((b) => /Chromium/.test(b.brand))
const desktop = () => chromium() && matchMedia('(pointer: fine) and (min-width: 701px)').matches

// 高光跟着鼠标在玻璃边上走：只写两个 CSS 变量，一帧最多一次
function followLight(el) {
  let raf = 0, x = 0, y = 0
  el.addEventListener('pointermove', (e) => {
    const r = el.getBoundingClientRect()
    x = e.clientX - r.left; y = e.clientY - r.top
    if (raf) return
    raf = requestAnimationFrame(() => {
      raf = 0
      el.style.setProperty('--lx', `${Math.round(x)}px`)
      el.style.setProperty('--ly', `${Math.round(y)}px`)
    })
  })
  el.addEventListener('pointerleave', () => { el.style.removeProperty('--lx'); el.style.removeProperty('--ly') })
}

export function initGlass(lake) {
  const panel = document.querySelector('#about-panel')
  document.documentElement.classList.add(`glass-${level()}`)
  if (!panel.dataset.light) { panel.dataset.light = '1'; followLight(panel) }
  if (!lake?.setGlass) return
  const ui = document.querySelector('#interface')
  const blur = document.createElement('div')
  blur.className = 'works-blur'
  blur.setAttribute('aria-hidden', 'true')
  panel.before(blur)

  const lv = level()
  const { band: BAND, depth: DEPTH } = LEVELS[lv]
  let on = false, size = ''
  const sync = () => {
    on = desktop()
    document.documentElement.classList.toggle('has-refraction', on)
    if (!on) return
    // 模糊层和面板同位同大（面板由 placePanels 摆在整数像素上）
    const s = `${panel.style.left}|${panel.style.top}|${panel.offsetWidth}|${panel.offsetHeight}`
    if (s === size) return
    size = s
    Object.assign(blur.style, { left: panel.style.left, top: panel.style.top, width: `${panel.offsetWidth}px`, height: `${panel.offsetHeight}px` })
  }
  new ResizeObserver(sync).observe(panel)
  new MutationObserver(sync).observe(panel, { attributes: true, attributeFilter: ['style'] })
  addEventListener('resize', sync)
  sync()

  // 湖面每帧来问一次：面板在哪、玻璃有多“实”（跟着面板的淡入淡出）
  const radius = parseFloat(getComputedStyle(panel).borderTopLeftRadius) || 22
  let amount = 0
  lake.setGlass(() => {
    if (!on) return null
    const open = ui.classList.contains('is-about-open')
    if (!open && amount === 0) return null
    amount = parseFloat(getComputedStyle(panel).opacity) || 0
    if (!amount) return null
    const r = panel.getBoundingClientRect()
    return { x: r.left, y: r.top, w: r.width, h: r.height, radius, band: BAND, depth: DEPTH, amount }
  })
}
