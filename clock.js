// 时间：一年是一个相位 P（十二分钟走完，越走越大），一天里的时辰是 H（小时，也越走越大）。
// 平时 H 就是原项目给那个相位定的时辰（seasons.js 的 hourAt）。拉了灯绳，H 先往前走一截，P 不动；
// 之后这段差会在接下来的两分多钟里慢慢并回去，也只往前走。冰、雪线、叶色跟 P，昼夜跟 H，所以冬天的夜里拉灯，冰还在。
import { YEAR_SECONDS, seasonAt } from './seasons.js'
import { lighting } from './lake.js'

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
const natural = (P) => seasonAt(P).hours + 48 * Math.floor(P) // hourAt 一年正好走 48 小时
const near = (v) => Math.abs(v - Math.round(v / 24) * 24) < .02
const MERGE = .2 // 差多少都在这么长的一段相位里并完（.2 年 = 144 秒）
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

  // 快走：先把路分成小段，相位和时辰都算路程，这样昼夜和雪线都看得清；结冰和化冰那两段再放慢一点。时间上先快后慢
  function travel(path, seconds, weigh = () => 1) {
    const n = 240, cost = [0]; let a = path(0)
    for (let i = 1; i <= n; i++) {
      const b = path(i / n), f = ((b[0] % 1) + 1) % 1, slow = (f > .76 && f < .845) || f > .95 || f < .03 ? 2.2 : 1
      cost.push(cost[i - 1] + Math.abs(b[0] - a[0]) * 4 * slow + Math.abs(b[1] - a[1]) / 10 * weigh(b) + 1e-9); a = b
    }
    const ease = [0]; for (let i = 1; i <= n; i++) { const u = (i - .5) / n; ease.push(ease[i - 1] + Math.min(1, .25 + u / .08) * Math.pow(1 - u, 1.15)) }
    trip = { path, seconds, t: 0, at(u) {
      const x = u * n, i = Math.min(n - 1, x | 0), want = (ease[i] + (ease[i + 1] - ease[i]) * (x - i)) / ease[n] * cost[n]
      let lo = 0, hi = n; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cost[m] <= want) lo = m; else hi = m }
      return path((lo + (want - cost[lo]) / (cost[hi] - cost[lo])) / n)
    } }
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
    // 去某一季：一路往前。now 直接到
    season(p, now) {
      if (trip && trip.goal === p) { land(); return }
      trip = null; plan = null
      let P1 = Math.floor(P) + p; if (quarter(P) === quarter(p)) P1 = Math.max(P, P1); else if (P1 < P) P1++
      const P0 = P, d0 = H - natural(P), d1 = near(d0) ? Math.round(d0 / 24) * 24 : Math.ceil(d0 / 24) * 24, dP = P1 - P0
      if (dP < .002 && d1 - d0 < .02) return settle()
      travel((s) => { const q = P0 + dP * s; return [q, natural(q) + d0 + (d1 - d0) * (dP ? smooth(0, .8, s) : s)] }, Math.min(7, dP < .2 ? 1.6 + dP * 7 : 3.2 * Math.pow(dP / .25, .56)))
      trip.goal = p; if (now) land()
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
