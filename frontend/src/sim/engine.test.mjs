// Çalıştır: npm run test:sim
import test from 'node:test'
import assert from 'node:assert/strict'
import { distKm, pointAt } from './geo.js'
import { generateWorld, lanes } from './world.js'
import { compareScenarios, runSim, SCENARIOS, spacingSweep } from './engine.js'

test('rotalar makul uzunlukta ve uçları doğru limanlarda', () => {
  for (const l of lanes()) {
    assert.ok(l.poly.length > 800 && l.poly.length < 6000, `${l.id} uzunluk ${l.poly.length}`)
    assert.ok(distKm(pointAt(l.poly, 0), l.wps[0]) < 1)
    assert.ok(distKm(pointAt(l.poly, l.poly.length), l.wps.at(-1)) < 1)
  }
})

test('aynı seed aynı sonucu verir (tekrarlanabilirlik)', () => {
  const a = runSim(generateWorld({ seed: 5 }), SCENARIOS.full).metrics
  const b = runSim(generateWorld({ seed: 5 }), SCENARIOS.full).metrics
  assert.deepEqual(a, b)
})

test('paylaşım yokken başka gemiye ihbar ulaşmaz', () => {
  const r = runSim(generateWorld({ seed: 3 }), SCENARIOS.none)
  assert.equal(r.metrics.deliveries, 0)
})

test('ihbar ağı hazırlıksız yerel karşılaşmaları azaltır (10 dünya toplamı)', () => {
  let none = 0, net = 0
  for (let seed = 1; seed <= 10; seed++) {
    const [a, , , d] = compareScenarios(generateWorld({ seed }))
    none += a.localBlind; net += d.localBlind
  }
  assert.ok(net < none * 0.8, `ağ ${net} / ağsız ${none}`)
})

test('röle aralığı menzilin 2 katından küçükse sonuç değişmez (100 m gereksiz)', () => {
  const w = generateWorld({ seed: 7 })
  const [a, b] = spacingSweep(w, [0.1, 40])
  assert.equal(a.localBlind, b.localBlind)
  assert.ok(a.nodes > 100 * b.nodes)
})
