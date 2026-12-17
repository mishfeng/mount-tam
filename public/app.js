(function () {
  var data = JSON.parse(document.getElementById('data').textContent)
  var M = data.members
  var PAGES = ['home', 'about', 'members', 'wander', 'join']
  var $ = function (s) { return document.querySelector(s) }
  var $$ = function (s) { return Array.prototype.slice.call(document.querySelectorAll(s)) }
  var page = 0
  var cur = 0
  var shown = -1
  var dock = $$('#dock a')

  function go(i) {
    page = (i + PAGES.length) % PAGES.length
    document.body.dataset.p = page
    dock.forEach(function (a, k) {
      if (k === page) a.setAttribute('aria-current', 'page')
      else a.removeAttribute('aria-current')
      a.classList.toggle('on', k === page)
    })
    if (location.hash.slice(1) !== PAGES[page]) history.replaceState(null, '', page ? '#' + PAGES[page] : location.pathname)
    if (page === 3 && shown !== cur) show(cur)
  }

  // Wander: show a member's site in the frame when their site allows it.
  function show(i) {
    if (!M.length) return
    cur = (i + M.length) % M.length
    if (page !== 3) return
    shown = cur
    var m = M[cur]
    var frame = $('#frame')
    frame.hidden = true
    frame.removeAttribute('src')
    $('#url').textContent = m.site
    $('#who').textContent = m.name
    if (m.from) {
      var small = document.createElement('small')
      small.textContent = m.from
      $('#who').appendChild(small)
    }
    $('#open').href = $('#fb-open').href = m.url
    $('#fb-name').textContent = m.name
    $('#fb-open').hidden = m.placeholder
    $('#fb-note').textContent = m.placeholder ? 'Placeholder. A real friend goes here.' : 'Loading ' + m.site
    if (m.placeholder) return
    fetch('/api/frame/' + m.slug)
      .then(function (r) { return r.json() })
      .then(function (r) {
        if (shown !== M.indexOf(m)) return
        if (r.frameable) {
          frame.src = m.url
          frame.hidden = false
        } else {
          $('#fb-note').textContent = m.site + ' can’t be shown inside another page'
        }
      })
      .catch(function () { $('#fb-note').textContent = m.site })
  }

  function random() {
    if (M.length < 2) return show(cur)
    var n
    do { n = Math.floor(Math.random() * M.length) } while (n === cur)
    show(n)
  }

  dock.forEach(function (a, i) {
    a.addEventListener('click', function (e) { e.preventDefault(); go(i) })
  })
  $('#prev').onclick = function () { show(cur - 1) }
  $('#next').onclick = function () { show(cur + 1) }
  $('#rand').onclick = random
  $('#wp').onclick = function () { cur = cur - 1; go(3) }
  $('#wn').onclick = function () { cur = cur + 1; go(3) }
  $('#wr').onclick = function () { go(3); random() }
  $('.brand').onclick = function (e) { e.preventDefault(); go(0) }

  // Member rows and map pins light up together and open the member in Wander.
  $$('[data-i]').forEach(function (el) {
    var i = +el.dataset.i
    function hot(on) { $$('[data-i="' + i + '"]').forEach(function (e) { e.classList.toggle('hot', on) }) }
    el.addEventListener('mouseenter', function () { hot(true) })
    el.addEventListener('mouseleave', function () { hot(false) })
    el.addEventListener('click', function () { cur = i; go(3) })
  })

  $('#q').addEventListener('input', function (e) {
    var s = e.target.value.trim().toLowerCase()
    var any = false
    M.forEach(function (m, i) {
      var ok = (m.name + ' ' + m.site + ' ' + m.from).toLowerCase().indexOf(s) !== -1
      any = any || ok
      $$('#rows .row')[i].hidden = !ok
      $$('#map .pin')[i].classList.toggle('dim', !ok)
    })
    $('#none').hidden = any
  })

  addEventListener('keydown', function (e) {
    if (e.target.matches('input') || e.metaKey || e.ctrlKey || e.altKey) return
    if (e.key === 'ArrowRight') go(page + 1)
    if (e.key === 'ArrowLeft') go(page - 1)
  })

  function scrolls(el, dy) {
    for (; el && el !== document.body; el = el.parentElement) {
      if (el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY)) {
        if (dy > 0 ? el.scrollTop + el.clientHeight < el.scrollHeight - 1 : el.scrollTop > 0) return true
      }
    }
    return false
  }
  var lock = 0
  addEventListener('wheel', function (e) {
    var d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY
    if (Math.abs(d) < 25 || Date.now() < lock || scrolls(e.target, e.deltaY)) return
    lock = Date.now() + 1000
    go(page + (d > 0 ? 1 : -1))
  }, { passive: true })

  var touch = null
  addEventListener('touchstart', function (e) { touch = e.touches.length === 1 ? e.touches[0] : null }, { passive: true })
  addEventListener('touchend', function (e) {
    if (!touch) return
    var dx = e.changedTouches[0].clientX - touch.clientX
    var dy = e.changedTouches[0].clientY - touch.clientY
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 2) go(page + (dx < 0 ? 1 : -1))
  }, { passive: true })

  // Coordinates and elevation of the spot under the cursor, read from the real map.
  var svg = $('#map')
  var elev = null
  fetch('/elev.bin')
    .then(function (r) { return r.ok ? r.arrayBuffer() : null })
    .then(function (b) { if (b && b.byteLength === data.elev.w * data.elev.h) elev = new Uint8Array(b) })
    .catch(function () {})
  addEventListener('mousemove', function (e) {
    var ctm = svg.getScreenCTM()
    if (!ctm) return
    var p = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse())
    var g = data.geo
    var lon = (g.x0 + p.x * g.scale) / g.world * 360 - 180
    var t = Math.PI * (1 - 2 * (g.y0 + p.y * g.scale) / g.world)
    var lat = Math.atan((Math.exp(t) - Math.exp(-t)) / 2) * 180 / Math.PI
    $('#ll').textContent = Math.abs(lat).toFixed(4) + '° N ' + Math.abs(lon).toFixed(4) + '° W'
    var gx = Math.floor((p.x - data.image.x) / data.image.w * data.elev.w)
    var gy = Math.floor((p.y - data.image.y) / data.image.h * data.elev.h)
    var inside = gx >= 0 && gy >= 0 && gx < data.elev.w && gy < data.elev.h
    var metres = inside && elev ? elev[gy * data.elev.w + gx] / 255 * data.elev.maxMetres : 0
    if (elev) $('#el').textContent = Math.round(metres * 3.28084).toLocaleString()
  })

  function fromHash() {
    var i = PAGES.indexOf(location.hash.slice(1))
    go(i === -1 ? 0 : i)
  }
  addEventListener('hashchange', fromHash)
  fromHash()
})()
