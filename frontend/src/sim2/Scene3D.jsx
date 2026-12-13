import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { CATEGORIES, PLACES } from './data.js'
import { RINGS, toXY } from './model.js'
import { fmtKm } from './LiveSim.jsx'
import { shoreColor } from './Map2D.jsx'

// 1 birim = 1 km. Kuzey = -z, doğu = +x, yukarı = +y
const W = (xy, y = 0) => new THREE.Vector3(xy[0], y, -xy[1])

function ringArea(r) {
  let a = 0
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1])
  return Math.abs(a / 2)
}
export const landHeight = (area) => (area > 2000 ? 1.6 : area > 200 ? 0.9 : 0.45)

const labelCache = new Map()
function textSprite(text, { color = '#14243A', bg = 'rgba(247,249,250,0.92)', size = 30, weight = 600, px = 0.022 } = {}) {
  const key = [text, color, bg, size, weight].join('|')
  let tex = labelCache.get(key)
  const c = document.createElement('canvas')
  const ctx = c.getContext('2d')
  const font = `${weight} ${size}px Barlow, Arial, sans-serif`
  ctx.font = font
  const w = Math.ceil(ctx.measureText(text).width) + 16, h = size + 12
  if (!tex) {
    c.width = w * 2; c.height = h * 2
    ctx.scale(2, 2)
    ctx.font = font
    if (bg) { ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h) }
    ctx.fillStyle = color; ctx.textBaseline = 'middle'
    ctx.fillText(text, 8, h / 2 + 1)
    tex = new THREE.CanvasTexture(c)
    tex.colorSpace = THREE.SRGBColorSpace
    tex.userData = { w, h }
    labelCache.set(key, tex)
  }
  const m = new THREE.SpriteMaterial({ map: tex, depthTest: false, sizeAttenuation: false, transparent: true })
  const s = new THREE.Sprite(m)
  const { w: tw, h: th } = tex.userData
  s.scale.set((tw / th) * px, px, 1)
  s.renderOrder = 10
  return s
}
function emojiSprite(emoji, px = 0.045) {
  return textSprite(emoji, { bg: null, size: 40, weight: 400, px })
}

export default function Scene3D({ sim, hour, frame, pins, sel, onSelect, layers, focusReq }) {
  const mountRef = useRef(null)
  const S = useRef(null)
  const propsRef = useRef({})
  propsRef.current = { sim, hour, frame, pins, sel, onSelect, layers }

  // ---- Kurulum (bir kez)
  useEffect(() => {
    const mount = mountRef.current
    const renderer = new THREE.WebGLRenderer({ antialias: true })
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio))
    renderer.setSize(mount.clientWidth, mount.clientHeight)
    mount.appendChild(renderer.domElement)
    const scene = new THREE.Scene()
    scene.background = new THREE.Color('#C9DCE5')
    scene.fog = new THREE.Fog('#C9DCE5', 500, 1400)
    const camera = new THREE.PerspectiveCamera(45, mount.clientWidth / mount.clientHeight, 0.5, 5000)
    const target = new THREE.Vector3(25, 0, -50)
    camera.position.set(target.x - 40, 190, target.z + 230)
    const controls = new OrbitControls(camera, renderer.domElement)
    controls.target.copy(target)
    controls.enableDamping = true
    controls.maxPolarAngle = Math.PI * 0.47
    controls.minDistance = 8
    controls.maxDistance = 1200
    controls.update()

    scene.add(new THREE.HemisphereLight('#ffffff', '#7E97A6', 1.6))
    const sun = new THREE.DirectionalLight('#ffffff', 1.4)
    sun.position.set(-200, 300, 150)
    scene.add(sun)

    const sea = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000), new THREE.MeshStandardMaterial({ color: '#8FB2C4', roughness: 0.85, transparent: true, opacity: 0.82, depthWrite: false }))
    sea.rotation.x = -Math.PI / 2
    sea.position.y = -0.02
    sea.renderOrder = 1
    scene.add(sea)
    const seabed = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000), new THREE.MeshStandardMaterial({ color: '#4E7488', roughness: 1 }))
    seabed.rotation.x = -Math.PI / 2
    seabed.position.y = -6
    scene.add(seabed)

    // Kara: kıyı halkaları kabartılır (yükseklik görsel amaçlı)
    const landMat = new THREE.MeshStandardMaterial({ color: '#F3F7F9', roughness: 0.9, flatShading: true })
    const edgeMat = new THREE.LineBasicMaterial({ color: '#7F98A6' })
    for (const r of RINGS) {
      const shape = new THREE.Shape(r.map((p) => new THREE.Vector2(p[0], p[1])))
      const depth = landHeight(ringArea(r))
      const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: depth * 0.6, bevelSize: 0.35, bevelSegments: 1, steps: 1 })
      g.rotateX(-Math.PI / 2)
      scene.add(new THREE.Mesh(g, landMat))
      const pts = r.map((p) => new THREE.Vector3(p[0], 0.02, -p[1]))
      pts.push(pts[0].clone())
      scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), edgeMat))
    }

    for (const p of PLACES) {
      const s = textSprite(p.name, { color: '#4A5B6E', bg: null, size: 26, weight: 500, px: 0.02 })
      s.position.copy(W(toXY(p.lat, p.lon), 3.5))
      scene.add(s)
    }

    // Koruma alanları (ASPA / ASMA): deniz yüzeyinde yarı saydam alan
    const areaGroup = new THREE.Group()
    const areaPick = []
    for (const a of sim.areas) {
      const col = a.kind === 'ASPA' ? '#B0306A' : '#6E56B8'
      const shape = a.poly
        ? new THREE.Shape(a.poly.map((q) => new THREE.Vector2(q[0], q[1])))
        : (() => { const sh = new THREE.Shape(); sh.absarc(a.xy[0], a.xy[1], Math.max(0.35, a.rKm), 0, Math.PI * 2); return sh })()
      const g = new THREE.ShapeGeometry(shape, 48)
      g.rotateX(-Math.PI / 2)
      const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: a.kind === 'ASPA' ? 0.28 : 0.1, depthWrite: false, side: THREE.DoubleSide }))
      mesh.position.y = 0.06
      mesh.renderOrder = 2
      const edge = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(shape.getPoints(48).map((v) => new THREE.Vector3(v.x, 0.1, -v.y))),
        new THREE.LineBasicMaterial({ color: col }))
      mesh.userData.pick = { kind: 'area', id: a.id }
      areaGroup.add(mesh, edge)
      areaPick.push(mesh)
      if (a.alert) {
        const lb = textSprite(a.code, { color: col, bg: null, size: 24, weight: 600, px: 0.02 })
        lb.position.copy(W(a.xy, 2.5))
        areaGroup.add(lb)
      }
    }
    scene.add(areaGroup)

    // COMNAP bilim istasyonları
    const stnGroup = new THREE.Group()
    const stnPick = []
    const hostIds = new Set(sim.modules.map((m) => m.host?.id).filter(Boolean))
    for (const st of sim.stations) {
      const g = new THREE.Group()
      const mat = new THREE.MeshStandardMaterial({ color: hostIds.has(st.id) ? '#1F4E79' : '#F7F9FA' })
      const box = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.8, 1.1), mat)
      box.position.y = 0.9
      const roof = new THREE.Mesh(new THREE.ConeGeometry(0.95, 0.7, 4), new THREE.MeshStandardMaterial({ color: '#1F4E79' }))
      roof.position.y = 1.65; roof.rotation.y = Math.PI / 4
      g.add(box, roof)
      g.position.copy(W(st.xy, 0.4))
      g.traverse((o) => { o.userData.pick = { kind: 'station', id: st.id } })
      stnGroup.add(g)
      stnPick.push(g)
    }
    scene.add(stnGroup)

    // Rotalar
    const routeGroup = new THREE.Group()
    for (const sh of sim.ships) {
      const g = new THREE.BufferGeometry().setFromPoints(sh.pts.map((p) => W(p.xy, 0.15)))
      const l = new THREE.Line(g, new THREE.LineDashedMaterial({ color: '#14243A', dashSize: 2.5, gapSize: 2.5, transparent: true, opacity: 0.35 }))
      l.computeLineDistances()
      routeGroup.add(l)
    }
    scene.add(routeGroup)

    // Modüller
    const pickables = []
    const modGroup = new THREE.Group()
    const modMat = new THREE.MeshStandardMaterial({ color: '#2F7A57' })
    const modules = sim.modules.map((m) => {
      const g = new THREE.Group()
      // Direk: alt kısmı su altında (sensör kapsülü), üst kısmı iletişim + meteoroloji
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.18, 9, 8), modMat)
      mast.position.y = 0.5
      const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 1.2, 12), new THREE.MeshStandardMaterial({ color: '#E8A33D' }))
      pod.position.y = -3.2
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.4, 12, 8), modMat)
      head.position.y = 5.1
      const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2, 6), new THREE.MeshStandardMaterial({ color: '#14243A' }))
      ant.position.y = 6.3
      const cups = new THREE.Group()
      for (let c = 0; c < 3; c++) {
        const arm = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.06, 0.06), new THREE.MeshStandardMaterial({ color: '#14243A' }))
        arm.position.x = 0.6; const cup = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), new THREE.MeshStandardMaterial({ color: '#E8562A' }))
        cup.position.x = 1.2; const one = new THREE.Group(); one.add(arm, cup); one.rotation.y = (c * 2 * Math.PI) / 3; cups.add(one)
      }
      cups.position.y = 4.6
      const panel = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.08, 0.9), new THREE.MeshStandardMaterial({ color: '#14243A' }))
      panel.position.y = 3.2; panel.rotation.x = 0.5
      const ring = new THREE.Mesh(new THREE.RingGeometry(1.6, 2.0, 32), new THREE.MeshBasicMaterial({ color: '#2F7A57', transparent: true, opacity: 0, side: THREE.DoubleSide }))
      ring.rotation.x = -Math.PI / 2; ring.position.y = 5.1
      g.add(mast, pod, head, ant, cups, panel, ring)
      g.position.copy(W(m.xy, 0))
      g.userData = { kind: 'module', id: m.id, ring, cups }
      g.traverse((o) => { o.userData.pick = { kind: 'module', id: m.id } })
      modGroup.add(g)
      pickables.push(g)
      const rangeRing = new THREE.Mesh(new THREE.RingGeometry(29.6, 30, 96), new THREE.MeshBasicMaterial({ color: '#2F7A57', transparent: true, opacity: 0.35, side: THREE.DoubleSide }))
      rangeRing.rotation.x = -Math.PI / 2; rangeRing.position.copy(W(m.xy, 0.1))
      scene.add(rangeRing)
      return { m, g, rangeRing }
    })
    scene.add(modGroup)

    // Gemiler
    const shipObjs = sim.ships.map((s) => {
      const g = new THREE.Group()
      const hullMat = new THREE.MeshStandardMaterial({ color: '#14243A', roughness: 0.6 })
      const hull = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.6, 3.6), hullMat)
      hull.position.y = 0.3
      const bow = new THREE.Mesh(new THREE.ConeGeometry(0.55, 1.2, 4), hullMat)
      bow.rotation.x = -Math.PI / 2; bow.rotation.y = Math.PI / 4; bow.position.set(0, 0.3, -2.4)
      const cabin = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.7, 1.4), new THREE.MeshStandardMaterial({ color: '#F7F9FA' }))
      cabin.position.set(0, 0.95, 0.4)
      const body = new THREE.Group(); body.add(hull, bow, cabin)
      const label = textSprite(s.name, { size: 28, px: 0.019 })
      label.position.y = 4
      const got = textSprite('uyarı alındı ✓', { color: '#2F7A57', size: 24, px: 0.02 })
      got.position.y = 2.2; got.visible = false
      g.add(body, label, got)
      g.traverse((o) => { o.userData.pick = { kind: 'ship', id: s.id } })
      g.userData = { body, hullMat, label, got }
      scene.add(g)
      pickables.push(g)
      return g
    })

    // Dinamik katmanlar
    const dyn = new THREE.Group()
    scene.add(dyn)
    const pinGroup = new THREE.Group()
    scene.add(pinGroup)
    const crumbGeo = new THREE.BufferGeometry()
    const crumbPts = new THREE.Points(crumbGeo, new THREE.PointsMaterial({ size: 5, sizeAttenuation: false, vertexColors: true }))
    scene.add(crumbPts)

    const pinCache = new Map()
    function pinObj(p) {
      if (pinCache.has(p.id)) return pinCache.get(p.id)
      const c = CATEGORIES[p.cat].color
      const g = new THREE.Group()
      const mat = new THREE.MeshStandardMaterial({ color: c, roughness: 0.4 })
      const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 6, 6), mat)
      stick.position.y = 3
      const head = new THREE.Mesh(new THREE.SphereGeometry(1.5, 20, 14), mat)
      head.position.y = 7
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.9, 1.6, 16), mat)
      tip.position.y = 5.6; tip.rotation.x = Math.PI
      const em = emojiSprite(p.icon, 0.016)
      em.position.y = 9.4
      const pulse = new THREE.Mesh(new THREE.RingGeometry(0.8, 1.2, 40), new THREE.MeshBasicMaterial({ color: c, transparent: true, side: THREE.DoubleSide }))
      pulse.rotation.x = -Math.PI / 2; pulse.position.y = 0.2
      g.add(stick, head, tip, em, pulse)
      if (p.live || p.simulated) {
        const tag = textSprite(p.simulated ? 'SİMÜLE' : 'CANLI · donanım', { color: '#fff', bg: p.simulated ? '#7D8B99' : '#E8562A', size: 24, px: 0.018 })
        tag.position.y = 12.2
        g.add(tag)
      }
      g.position.copy(W(p.xy, 0))
      g.userData = { pulse, head }
      g.traverse((o) => { o.userData.pick = { kind: 'pin', id: p.id } })
      pinCache.set(p.id, g)
      return g
    }

    // Tıklama (sürükleme değilse)
    const ray = new THREE.Raycaster()
    let down = null
    const onDown = (e) => { down = { x: e.clientX, y: e.clientY } }
    const onUp = (e) => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return
      const r = renderer.domElement.getBoundingClientRect()
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera)
      const hits = ray.intersectObjects([...pickables, ...pinGroup.children, ...(propsRef.current.layers.stations ? stnPick : []), ...(propsRef.current.layers.areas ? areaPick : [])], true)
      const hit = hits.find((h) => h.object.userData.pick)
      if (hit) propsRef.current.onSelect(hit.object.userData.pick)
    }
    renderer.domElement.addEventListener('pointerdown', onDown)
    renderer.domElement.addEventListener('pointerup', onUp)

    const ro = new ResizeObserver(() => {
      renderer.setSize(mount.clientWidth, mount.clientHeight)
      camera.aspect = mount.clientWidth / mount.clientHeight
      camera.updateProjectionMatrix()
    })
    ro.observe(mount)

    let fly = null
    let raf
    const loop = () => {
      raf = requestAnimationFrame(loop)
      const P = propsRef.current
      if (fly) {
        const u = Math.min(1, (performance.now() - fly.t0) / 900), e = 1 - Math.pow(1 - u, 3)
        controls.target.lerpVectors(fly.fromT, fly.toT, e)
        camera.position.lerpVectors(fly.fromC, fly.toC, e)
        if (u >= 1) fly = null
      }
      controls.update()
      const dist = camera.position.distanceTo(controls.target)
      const k = Math.max(0.6, dist / 110)

      // Gemiler
      P.sim.ships.forEach((s, i) => {
        const f = P.frame[i], o = shipObjs[i]
        o.visible = f.status !== 'waiting'
        o.position.set(f.x, 0, -f.y)
        o.userData.body.rotation.y = -f.hdg
        o.userData.body.scale.setScalar(k)
        o.userData.label.position.y = 2.5 + 3.2 * k
        o.userData.hullMat.color.set(f.status === 'slow' ? '#B7791F' : P.sel?.kind === 'ship' && P.sel.id === s.id ? '#E8562A' : '#14243A')
        o.userData.got.visible = P.pins.some((p) => p.deliveries.some((d) => d.ship === s.id && P.hour >= d.at && P.hour - d.at < 0.3))
        o.userData.got.position.y = 0.8 + 1.6 * k
      })
      // Modüller
      modules.forEach(({ m, g, rangeRing }) => {
        g.scale.setScalar(Math.max(1, k * 0.9))
        const active = P.frame.some((f) => f.links?.includes(m.id))
        const ser = P.sim.series[m.id] || [], rd = ser[Math.min(ser.length - 1, Math.max(0, Math.floor(P.hour * 6) || 0))]
        if (rd) g.userData.cups.rotation.y += 0.004 * rd.wind
        g.userData.ring.material.opacity = active ? 0.5 + 0.3 * Math.sin(performance.now() / 300) : 0
        rangeRing.visible = P.layers.ranges
      })
      routeGroup.visible = P.layers.routes
      areaGroup.visible = P.layers.areas
      stnGroup.visible = P.layers.stations
      stnGroup.children.forEach((g) => g.scale.setScalar(Math.max(1, k * 0.7)))

      // İşaretler
      const live = new Set(P.pins.map((p) => p.id))
      for (const ch of [...pinGroup.children]) if (!live.has(ch.userData.pinId)) pinGroup.remove(ch)
      for (const p of P.pins) {
        const g = pinObj(p)
        g.userData.pinId = p.id
        if (!g.parent) pinGroup.add(g)
        const age = P.hour - p.t
        const on = P.sel?.kind === 'pin' && P.sel.id === p.id
        g.scale.setScalar(k * (on ? 1.3 : 1))
        const pl = g.userData.pulse
        if (p.live || p.simulated) {
          const ph = (performance.now() / 1400) % 1
          pl.visible = true; pl.scale.setScalar(1 + ph * 4); pl.material.opacity = 1 - ph
        } else if (age < 0.4) { pl.visible = true; pl.scale.setScalar(1 + age * 9); pl.material.opacity = 1 - age / 0.4 } else pl.visible = false
      }

      // Ölçüm ve iletim çizgileri (her karede yeniden)
      for (const ch of [...dyn.children]) { dyn.remove(ch); ch.geometry?.dispose?.() }
      P.sim.ships.forEach((s, i) => {
        const f = P.frame[i]
        if (!f.module || f.status === 'arrived' || f.status === 'waiting') return
        const col = shoreColor(f.shoreKm)
        const g = new THREE.BufferGeometry().setFromPoints([W([f.x, f.y], 0.6), W(f.shoreAt, 0.6)])
        dyn.add(new THREE.Line(g, new THREE.LineBasicMaterial({ color: col })))
        const lab = textSprite(fmtKm(f.shoreKm), { color: col, size: 26, px: 0.02 })
        lab.position.copy(W([(f.x + f.shoreAt[0]) / 2, (f.y + f.shoreAt[1]) / 2], 1.5 * k))
        dyn.add(lab)
      })
      for (const p of P.pins) for (const d of p.deliveries) {
        if (P.hour > d.at + 0.35) continue
        const i = P.sim.ships.findIndex((s) => s.id === d.ship)
        const f = P.frame[i]
        if (f.status === 'waiting') continue
        const done = P.hour >= d.at
        const g = new THREE.BufferGeometry().setFromPoints([W(p.xy, 7 * k), W([f.x, f.y], 1.2 * k)])
        const l = new THREE.Line(g, new THREE.LineDashedMaterial({ color: CATEGORIES[p.cat].color, dashSize: done ? 1000 : 3, gapSize: done ? 0 : 2,
          transparent: true, opacity: done ? Math.max(0, 1 - (P.hour - d.at) / 0.35) : 0.95 }))
        l.computeLineDistances()
        dyn.add(l)
      }

      // Kıyı mesafe haritası
      const cr = P.layers.crumbs ? P.sim.crumbs.filter((c) => c.t <= P.hour) : []
      if (crumbPts.userData.n !== cr.length) {
        const pos = new Float32Array(cr.length * 3), colr = new Float32Array(cr.length * 3)
        const tmp = new THREE.Color()
        cr.forEach((c, j) => { pos.set([c.x, 0.3, -c.y], j * 3); tmp.set(shoreColor(c.d)); colr.set([tmp.r, tmp.g, tmp.b], j * 3) })
        crumbGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
        crumbGeo.setAttribute('color', new THREE.BufferAttribute(colr, 3))
        crumbPts.userData.n = cr.length
      }
      renderer.render(scene, camera)
    }
    loop()

    S.current = {
      focus: (xy) => {
        const toT = W(xy, 0)
        const off = camera.position.clone().sub(controls.target).setLength(Math.min(camera.position.distanceTo(controls.target), 110))
        fly = { t0: performance.now(), fromT: controls.target.clone(), toT, fromC: camera.position.clone(), toC: toT.clone().add(off) }
      },
      reset: () => {
        fly = { t0: performance.now(), fromT: controls.target.clone(), toT: target.clone(), fromC: camera.position.clone(),
          toC: new THREE.Vector3(target.x - 40, 190, target.z + 230) }
      },
      topDown: () => {
        const t = controls.target.clone()
        fly = { t0: performance.now(), fromT: t, toT: t, fromC: camera.position.clone(), toC: new THREE.Vector3(t.x, camera.position.distanceTo(t), t.z + 1) }
      },
      zoom: (f) => {
        const t = controls.target.clone()
        const c = t.clone().add(camera.position.clone().sub(t).multiplyScalar(f))
        fly = { t0: performance.now(), fromT: t, toT: t, fromC: camera.position.clone(), toC: c }
      },
    }
    return () => {
      cancelAnimationFrame(raf); ro.disconnect(); controls.dispose(); renderer.dispose()
      renderer.domElement.removeEventListener('pointerdown', onDown)
      renderer.domElement.removeEventListener('pointerup', onUp)
      mount.removeChild(renderer.domElement)
    }
  }, [sim])

  useEffect(() => { if (focusReq && S.current) S.current.focus(focusReq.xy) }, [focusReq])

  return (
    <div className="map3d" ref={mountRef}>
      <div className="m2-zoom">
        <button onClick={() => S.current?.zoom(0.6)} aria-label="Yakınlaştır">+</button>
        <button onClick={() => S.current?.zoom(1.6)} aria-label="Uzaklaştır">−</button>
        <button onClick={() => S.current?.topDown()}>Üstten</button>
        <button onClick={() => S.current?.reset()}>Başa dön</button>
      </div>
      <p className="m3-hint">Sürükle: döndür · Sağ tık/iki parmak: kaydır · Tekerlek: yakınlaştır</p>
    </div>
  )
}
