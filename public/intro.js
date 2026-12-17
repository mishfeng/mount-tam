// The opening shot: the whole Bay Area, a slow zoom into Mount Tam, then the
// words arrive. Runs only when the inline script in <head> put "intro" on <html>.
(function () {
  var root = document.documentElement
  if (!root.classList.contains('intro')) return
  var data = JSON.parse(document.getElementById('data').textContent)
  var ZOOM_MS = 4000
  var HOLD_MS = 700
  var svg = document.getElementById('map')
  var box = data.box
  var done = false
  var raf = 0
  var timers = []

  var intro = document.createElement('div')
  intro.id = 'intro'
  intro.setAttribute('aria-hidden', 'true')
  var cam = document.createElement('div')
  cam.className = 'cam'
  intro.appendChild(cam)

  function img(src, r, cls) {
    var el = new Image()
    el.className = cls
    el.decoding = 'async'
    el.style.cssText = 'left:' + r.x + 'px;top:' + r.y + 'px;width:' + r.w + 'px;height:' + r.h + 'px'
    el.src = src
    cam.appendChild(el)
    return el
  }
  var bay = img('/bay.jpg', data.bay.image, 'bay')
  var tam = img('/relief.jpg', data.image, 'tam')

  Object.keys(data.bay.places).forEach(function (name) {
    var el = document.createElement('span')
    el.className = 'bay-place'
    el.textContent = name
    el.style.left = data.bay.places[name][0] + 'px'
    el.style.top = data.bay.places[name][1] + 'px'
    cam.appendChild(el)
  })
  var ping = document.createElement('i')
  ping.className = 'ping'
  ping.style.left = data.peak[0] + 'px'
  ping.style.top = data.peak[1] + 'px'
  cam.appendChild(ping)

  // Where the page's map ends up on screen: translate(e, f) scale(s) of SVG units.
  function landing() {
    var vw = innerWidth, vh = innerHeight
    var k = Math.max(vw / box[0], vh / box[1])
    var fit = new DOMMatrix().translate((vw - box[0] * k) / 2, (vh - box[1] * k) / 2).scale(k)
    var cs = getComputedStyle(svg)
    var o = cs.transformOrigin.split(' ').map(parseFloat)
    var m = new DOMMatrix(cs.transform === 'none' ? undefined : cs.transform)
    var end = new DOMMatrix().translate(o[0], o[1]).multiply(m).translate(-o[0], -o[1]).multiply(fit)
    return { s: end.a, cx: (vw / 2 - end.e) / end.a, cy: (vh / 2 - end.f) / end.a }
  }
  // The opening view: as much of the Bay as fits without running off the image.
  function opening() {
    var vw = innerWidth, vh = innerHeight, b = data.bay.image
    var s = Math.max(Math.min(vw / 5800, vh / 5400), vw / (b.w - 300), vh / (b.h - 300))
    // On narrow screens, slide west so the mountain starts in view.
    var cx = Math.min(b.x + b.w / 2, data.peak[0] + vw / s * 0.3)
    return { s: s, cx: cx, cy: b.y + b.h / 2 + Math.min(300, (b.h - 300 - vh / s) / 2) }
  }
  function place(v) {
    cam.style.transform = 'translate(' + (innerWidth / 2 - v.s * v.cx) + 'px,' + (innerHeight / 2 - v.s * v.cy) + 'px) scale(' + v.s + ')'
    cam.style.setProperty('--inv', 1 / v.s)
  }
  function ease(t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2 }

  function later(fn, ms) { timers.push(setTimeout(fn, ms)) }

  // After the zoom: swap the shot for the real map, then bring in the words.
  function land() {
    root.classList.add('landed')
    later(function () { root.classList.add('words') }, 250)
    later(function () { root.classList.add('chrome') }, 1900)
    later(finish, 3600)
  }
  function finish() {
    if (done) return
    done = true
    cancelAnimationFrame(raf)
    timers.forEach(clearTimeout)
    removeEventListener('keydown', skip, true)
    removeEventListener('pointerdown', skip, true)
    removeEventListener('wheel', skip, true)
    root.classList.add('intro-out')
    setTimeout(function () {
      intro.remove()
      root.classList.remove('intro', 'landed', 'words', 'chrome', 'intro-out')
    }, 700)
  }
  function skip(e) {
    e.stopPropagation()
    finish()
  }

  function run() {
    if (done) return
    var from = opening(), to = landing()
    place(from)
    intro.classList.add('on')
    var t0 = performance.now() + HOLD_MS
    function frame(now) {
      var t = Math.min(Math.max((now - t0) / ZOOM_MS, 0), 1)
      // Zoom at a steady rate to the eye (scale grows geometrically) and pan in step with it.
      var s = from.s * Math.pow(to.s / from.s, ease(t))
      var w = (1 / s - 1 / to.s) / (1 / from.s - 1 / to.s)
      place({ s: s, cx: to.cx + (from.cx - to.cx) * w, cy: to.cy + (from.cy - to.cy) * w })
      intro.style.setProperty('--t', t)
      if (t < 1) raf = requestAnimationFrame(frame)
      else land()
    }
    raf = requestAnimationFrame(frame)
  }

  Array.prototype.forEach.call(document.querySelectorAll('#map .pin'), function (p, i) { p.style.setProperty('--i', i) })
  document.body.insertBefore(intro, document.body.firstChild)
  addEventListener('keydown', skip, true)
  addEventListener('pointerdown', skip, true)
  addEventListener('wheel', skip, true)

  var ready = function (el) { return el.decode ? el.decode() : new Promise(function (ok, no) { el.onload = ok; el.onerror = no }) }
  var giveUp = setTimeout(finish, 4000)
  Promise.all([ready(bay), ready(tam)]).then(function () { clearTimeout(giveUp); run() }, finish)
})()
