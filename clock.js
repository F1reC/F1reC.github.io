// 时间：一年是一个相位 P（十二分钟走完，越走越大），一天里的时辰是 H（小时，也越走越大）。
// 平时 H 就是原项目给那个相位定的时辰（seasons.js 的 hourAt）。拉了灯绳，H 先往前走一截，P 不动；
// 之后这段差会在接下来的两分多钟里慢慢并回去，也只往前走。冰、雪线、叶色跟 P，昼夜跟 H，所以冬天的夜里拉灯，冰还在。
// 点一个季节，P 走过去的同时 H 走完整的一天一夜（隔几季走几天），再落回出发时的那个光景：白天去、白天到，夜里去、夜里到。
import { YEAR_SECONDS, seasonAt } from './seasons.js'
import { lighting } from './lake.js'

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
const natural = (P) => seasonAt(P).hours + 48 * Math.floor(P) // hourAt 一年正好走 48 小时
const near = (v) => Math.abs(v - Math.round(v / 24) * 24) < .02
const MERGE = .2 // 差多少都在这么长的一段相位里并完（.2 年 = 144 秒）
// 单调的表：值 → 下标（带小数）；flip 反过来，下标 → 值
function look(t, x, flip) {
  const n = t.length - 1
  if (flip) { const i = Math.min(n - 1, Math.max(0, Math.floor(x))); return t[i] + (t[i + 1] - t[i]) * (x - i) }
  let lo = 0, hi = n; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (t[m] <= x) lo = m; else hi = m }
  return lo + (x - t[lo]) / (t[hi] - t[lo] || 1)
}
export const quarter = (P) => Math.floor((((P % 1) + 1) % 1) * 4) % 4

export function createClock(P, H = natural(P)) {
  let off = 0, plan = null, trip = null, hand = null
  const altAt = (h, p) => lighting(((h % 24) + 24) % 24, seasonAt(p).doy).altDeg
  const settle = () => { // 从现在的 P、H 往前，和原来的时辰对上
    off = H - natural(P); plan = null
    if (near(off)) { off = Math.round(off / 24) * 24; H = natural(P) + off; return }
    const P1 = P + MERGE; let H1 = natural(P1) + Math.floor((H - natural(P1)) / 24) * 24
    while (H1 < H + .2) H1 += 24
    plan = { P0: P, H0: H, P1, H1 }
  }
  const at = () => { // P 走到哪，H 跟到哪
    if (!plan) return natural(P) + off
    if (P >= plan.P1) { off = Math.round((plan.H1 - natural(plan.P1)) / 24) * 24; plan = null; return natural(P) + off }
    return plan.H0 + (plan.H1 - plan.H0) * smooth(plan.P0, plan.P1, P)
  }
  settle()

  // 拉灯绳那种快走：先把路分成小段，相位和时辰都算路程；时间上先快后慢
  function travel(path, seconds, weigh = () => 1) {
    const n = 240, cost = [0]; let a = path(0)
    for (let i = 1; i <= n; i++) {
      const b = path(i / n)
      cost.push(cost[i - 1] + Math.abs(b[0] - a[0]) * 4 + Math.abs(b[1] - a[1]) / 10 * weigh(b) + 1e-9); a = b
    }
    const ease = [0]; for (let i = 1; i <= n; i++) { const u = (i - .5) / n; ease.push(ease[i - 1] + Math.min(1, .25 + u / .08) * Math.pow(1 - u, .7)) }
    trip = { path, seconds, t: 0, at: (u) => path(look(cost, look(ease, u * n, true) / ease[n] * cost[n]) / n) }
  }

  // 那一天的日出、日落，和现在走到白天（或黑夜）的几分之几
  function sunTimes(p) {
    let up = 6, down = 18, was = altAt(0, p)
    for (let h = .1; h < 24.05; h += .1) { const a = altAt(h, p); if (was < 0 && a >= 0) up = h - .1 * a / (a - was); if (was >= 0 && a < 0) down = h - .1 * a / (a - was); was = a }
    return [up, down]
  }
  function moment(h, p) {
    const [up, down] = sunTimes(p), t = ((h % 24) + 24) % 24, day = t >= up && t < down
    return { day, f: day ? (t - up) / (down - up) : ((t - down + 24) % 24) / (24 - down + up) }
  }
  function hourOf({ day, f }, p) { const [up, down] = sunTimes(p); return day ? up + f * (down - up) : down + f * (24 - down + up) }

  // 换季：一天一夜。日落、星空、日出各占一份时间，正午快点过；相位跟着时间匀着走，深夜里少走一点，结冰和化冰的那一小段放慢
  const PART = { dusk: 1.12, night: 1.42, dawn: 1.12, noon: 1.0 }
  function turn(P1, H1, days, moving) {
    const P0 = P, H0 = H, dP = P1 - P0, dH = H1 - H0, n = 600, first = H0
    const k = Math.min(3, days) - 1, seconds = Math.min([5, 6.8, 7.95][k], [4.9, 6.5, 7.9][k] * Math.max(.72, dH / 24 / days))
    const cold = [0]; for (let i = 1; i <= n; i++) { const f = (((P0 + dP * (i - .5) / n) % 1) + 1) % 1; cold.push(cold[i - 1] + ((f > .755 && f < .85) || f > .95 || f < .03 ? 3 : 1)) }
    let phase = Array.from({ length: n + 1 }, (_, i) => i / n), at
    for (let round = 0; round < 2; round++) {
      const kind = [], size = [], sum = {}
      let a = altAt(H0, P0)
      for (let i = 0; i < n; i++) {
        const h = H0 + dH * (i + 1) / n, b = altAt(h, P0 + dP * phase[i + 1]), m = (a + b) / 2
        kind[i] = m < -9 ? 'night' : m > 12 ? 'noon' : b < a ? 'dusk' : 'dawn'
        const day = Math.min(days - 1, Math.floor((h - first) / dH * days - 1e-9)), quick = days < 2 ? 1 : 1.32 - .64 * day / (days - 1) // 走好几天，一天比一天快
        size[i] = (/dusk|dawn/.test(kind[i]) ? Math.abs(b - a) + .02 : dH / n) * quick; sum[kind[i]] = (sum[kind[i]] ?? 0) + size[i]; a = b
      }
      let slow = kind.map((k, i) => size[i] / sum[k] * PART[k])
      const w = Math.round(n * .7 / dH); for (let r = 0; r < 3; r++) slow = slow.map((_, i) => { let t = 0, c = 0; for (let j = Math.max(0, i - w); j <= Math.min(n - 1, i + w); j++) { t += slow[j]; c++ } return t / c }) // 快慢之间接顺
      const time = [0]; for (const v of slow) time.push(time[time.length - 1] + v)
      const total = time[n], ease = [0], seen = [0]
      for (let i = 1; i <= n; i++) { const u = (i - .5) / n; ease.push(ease[i - 1] + Math.min(1, (moving ? .6 : .12) + u / .07) * Math.min(1, .06 + (1 - u) / .13)) }
      const hour = (u) => look(time, look(ease, u * n, true) / ease[n] * total) / n
      for (let i = 1; i <= n; i++) { const u = (i - .5) / n, x = hour(u), dark = altAt(H0 + dH * x, P0 + dP * phase[Math.round(x * n)]) < -9; seen.push(seen[i - 1] + (dark ? .6 : 1) * Math.min(1, .1 + u / .08) * Math.min(1, .05 + (1 - u) / .16)) }
      const year = (u) => look(cold, look(seen, u * n, true) / seen[n] * cold[n]) / n
      at = (u) => [P0 + dP * year(u), H0 + dH * hour(u)]
      const back = []; for (let i = 0, j = 0; i <= n; i++) { while (j < n && hour(j / n) < i / n) j++; back[i] = year(j / n) } phase = back
    }
    trip = { path: () => [P1, H1], seconds, t: 0, at }
  }
  const land = () => { const t = trip; trip = null; [P, H] = t.path(1); settle(); t.done?.() }

  return {
    get P() { return P }, get H() { return H }, get busy() { return !!trip }, get held() { return !!hand }, get goal() { return trip?.goal ?? null },
    get state() { return { ...seasonAt(P), hours: H } },
    // 天亮的程度：0 天黑、灯全亮，1 天亮、灯灭
    get day() { return smooth(-6.5, 3.5, altAt(H, P)) },
    set(p, h) { trip = plan = hand = null; P = p; H = h ?? natural(p); settle() },
    tick(dt) {
      if (hand) { const k = 1 - Math.exp(-dt * 22); hand.x += (hand.to - hand.x) * k; P = hand.P + hand.x; H = natural(P) + hand.m + hand.d * Math.max(0, 1 - Math.abs(hand.x) / .1); return }
      if (trip) { trip.t += dt / trip.seconds; if (trip.t >= 1) land(); else [P, H] = trip.at(trip.t); return }
      P += dt / YEAR_SECONDS; H = at()
    },
    // 去某一季：一路往前，走完整的昼夜，落在出发时那样的天光里。now 直接到
    season(p, now) {
      if (trip && trip.goal === p) { land(); return }
      const lamp = trip && 'lamp' in trip, from = trip?.from ?? (lamp ? moment(trip.path(1)[1], P) : moment(H, P)), moving = !!trip && !lamp
      const same = quarter(P) === quarter(p) && !moving
      trip = null; plan = null
      let P1 = Math.floor(P) + p; if (same) P1 = Math.max(P, P1); else if (P1 < P - 1e-6) P1++
      const dP = P1 - P, days = same ? 0 : Math.max(1, Math.ceil(dP / .25 - .3)), hour = hourOf(from, P1)
      if (same) { // 已经在这一季：只挪到季中，天光不变
        if (dP < .002) return settle()
        const P0 = P, H0 = H, H1 = Math.max(H, hour + 24 * Math.round((H - hour) / 24)); travel((s) => [P0 + dP * s, H0 + (H1 - H0) * s], 1.6 + dP * 7)
      } else {
        let H1 = hour + 24 * Math.round((H + 24 * days - hour) / 24); while (H1 < H + 24 * (days - 1) + 14) H1 += 24
        turn(P1, H1, days, moving)
      }
      trip.goal = p; trip.from = from; if (now) land()
    },
    // 拉灯绳：往前走到最近的天黑（或天亮），季节不动。返回到了以后是不是白天
    lamp(now) {
      const day = trip?.lamp ?? this.day > .5, P0 = P, H0 = H, ok = day ? (a) => a < -15 : (a) => a > 13; let H1 = H0
      trip = null; plan = null
      for (let peak = -99; H1 < H0 + 30; H1 += .05) { const a = altAt(H1, P0); if (ok(a)) break; if (!day && a > 4 && a < peak) break; peak = Math.max(peak, a) }
      travel((s) => [P0, H0 + (H1 - H0) * s], 1.5, ([p, h]) => (Math.abs(altAt(h, p)) > 14 ? .3 : 1)); // 路上的大白天和深夜快点过，时间留给日出日落
      trip.lamp = !day; if (now) land()
      return !day
    },
    // 用手拨：dx 是相位，抓住的那一刻起算，前后都行
    grab() { if (trip) { trip = null } plan = null; const d = H - natural(P), m = Math.round(d / 24) * 24; hand = { P, m, d: d - m, x: 0, to: 0 } },
    drag(dx) { if (hand) hand.to = dx },
    release() { if (!hand) return; hand = null; settle() },
  }
}
