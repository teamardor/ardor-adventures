// Course flyover for the big screen, drawn on the spot from files on the Hub PC (no internet, no map service).
// Files come from `npm run flyover -- <event>` at home: media/flyover/<event>/flyover.json, two photos, two terrain grids.
//
//   Flyover.open(box, '/media/flyover/resolution-run/').then(function (f) { f.play('half-a', done, failed); });
//
// box is any positioned element; f.play() runs one course from start to finish and then calls done().
// failed() is called if this computer is too slow or loses its graphics: the big screen then uses the recorded video.
(function () {
  'use strict';
  var INTRO = 4.5, OUTRO = 5, STEP = 1 / 30, LIFT = 1.5; // seconds, seconds, seconds; hills drawn 1.5x taller
  var BACK = 560, UP = 340, AHEAD = 190;                 // camera: metres behind, above and looking ahead
  var HEAD = '"Oswald","Bahnschrift","Roboto Condensed","Arial Narrow",sans-serif', BODY = 'system-ui,"Segoe UI",Roboto,Arial,sans-serif';
  var SKY = [0.72, 0.81, 0.88];
  var LABEL = { start: 'Start', finish: 'Finish', aid: 'Aid station', water: 'Water', turnaround: 'Turnaround', restroom: 'Restrooms', plunge: 'Plunge', parking: 'Parking', view: 'Viewpoint' };
  var flying = function (c) { return Math.min(75, Math.max(26, c.distanceMi * 6.2)); }; // seconds along the course
  var ease = function (t) { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
  var mix = function (a, b, t) { return a + (b - a) * t; };
  var mix3 = function (a, b, t) { return [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)]; };
  var clock12 = function (t) { if (!t) return ''; var a = t.split(':'), h = +a[0]; return (h % 12 || 12) + ':' + a[1] + (h < 12 ? ' AM' : ' PM'); };

  // ------------------------------------------------------------------ small matrix helpers (column-major)
  function mul(a, b) { var o = new Float32Array(16); for (var c = 0; c < 4; c++) for (var r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]; return o; }
  function perspective(fov, aspect, near, far) { var f = 1 / Math.tan(fov / 2), o = new Float32Array(16); o[0] = f / aspect; o[5] = f; o[10] = (far + near) / (near - far); o[11] = -1; o[14] = 2 * far * near / (near - far); return o; }
  function norm(v) { var n = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / n, v[1] / n, v[2] / n]; }
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function lookAt(eye, at) { var z = norm([eye[0] - at[0], eye[1] - at[1], eye[2] - at[2]]), x = norm(cross([0, 1, 0], z)), y = cross(z, x); return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1]); }

  function image(src) { return new Promise(function (ok, no) { var i = new Image(); i.onload = function () { ok(i); }; i.onerror = function () { no(new Error('missing ' + src)); }; i.src = src; }); }
  function heights(img) { // metres = (red * 256 + green) / 10
    var c = document.createElement('canvas'); c.width = img.width; c.height = img.height; var x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0);
    var d = x.getImageData(0, 0, c.width, c.height).data, o = new Float32Array(c.width * c.height); for (var i = 0; i < o.length; i++) o[i] = (d[i * 4] * 256 + d[i * 4 + 1]) / 10; return { n: img.width, v: o };
  }

  function open(box, base) {
    return fetch(base + 'flyover.json', { cache: 'no-store' }).then(function (r) { if (!r.ok) throw new Error('no flyover files'); return r.json(); }).then(function (data) {
      return Promise.all(['photo-near.jpg', 'photo-wide.jpg', 'terrain-near.png', 'terrain-wide.png'].map(function (f) { return image(base + f + '?v=' + encodeURIComponent(data.made)); })).then(function (img) { return build(box, data, img); });
    });
  }

  function build(box, data, img) {
    var scene = document.createElement('canvas'), over = document.createElement('canvas');
    [scene, over].forEach(function (c) { c.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block'; box.appendChild(c); });
    var gl = scene.getContext('webgl', { antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' }), g = over.getContext('2d');
    if (!gl) { scene.remove(); over.remove(); throw new Error('no 3D graphics on this computer'); }

    // ---------------------------------------------------------------- ground
    var N = data.near, W = data.wide, lng0 = (N[0] + N[2]) / 2, lat0 = (N[1] + N[3]) / 2;
    var ky = data.metresPerDegree, kx = ky * Math.cos(lat0 * Math.PI / 180);
    var X = function (lng) { return (lng - lng0) * kx; }, Z = function (lat) { return (lat0 - lat) * ky; };
    var hN = heights(img[2]), hW = heights(img[3]);
    function sample(h, b, x, z) {
      var u = (x / kx + lng0 - b[0]) / (b[2] - b[0]) * (h.n - 1), v = (b[3] - (lat0 - z / ky)) / (b[3] - b[1]) * (h.n - 1);
      u = Math.max(0, Math.min(h.n - 1.001, u)); v = Math.max(0, Math.min(h.n - 1.001, v));
      var i = Math.floor(u), j = Math.floor(v), a = u - i, c = v - j, k = j * h.n + i;
      return ((h.v[k] * (1 - a) + h.v[k + 1] * a) * (1 - c) + (h.v[k + h.n] * (1 - a) + h.v[k + h.n + 1] * a) * c) * LIFT;
    }
    var inNear = function (x, z) { return x > X(N[0]) && x < X(N[2]) && z > Z(N[3]) && z < Z(N[1]); };
    var ground = function (x, z) { return inNear(x, z) ? sample(hN, N, x, z) : sample(hW, W, x, z); };

    function program(vs, fs) {
      var p = gl.createProgram(); [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]].forEach(function (s) { var o = gl.createShader(s[0]); gl.shaderSource(o, s[1]); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); gl.attachShader(p, o); });
      gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p)); return p;
    }
    function buffer(type, arr) { var b = gl.createBuffer(); gl.bindBuffer(type, b); gl.bufferData(type, arr, gl.STATIC_DRAW); return b; }
    var FOG = 'uniform vec3 sky; uniform float fog; varying float vd; vec3 haze(vec3 c){ float f = 1.0 - exp(-pow(vd / fog, 1.6)); return mix(c, sky, clamp(f, 0.0, 1.0)); }';
    var land = program('attribute vec3 p; attribute vec2 uv; uniform mat4 m; uniform vec3 eye; varying vec2 vuv; varying vec2 vp; varying float vd; void main(){ vuv = uv; vp = p.xz; vd = distance(p, eye); gl_Position = m * vec4(p, 1.0); }',
      'precision highp float; uniform sampler2D photo; uniform vec4 hole; varying vec2 vuv; varying vec2 vp; ' + FOG + ' void main(){ if (vp.x > hole.x && vp.x < hole.z && vp.y > hole.y && vp.y < hole.w) discard; vec3 c = texture2D(photo, vuv).rgb; gl_FragColor = vec4(haze(c * 1.08 + 0.015), 1.0); }');
    var line = program('attribute vec3 p; attribute vec2 side; attribute float mile; uniform mat4 m; uniform vec3 eye; uniform float width; varying float vd; varying float vm; void main(){ vd = distance(p, eye); vm = mile; float w = max(width, vd * width * 0.00042); gl_Position = m * vec4(p + vec3(side.x, 0.0, side.y) * w, 1.0); }',
      'precision highp float; uniform vec3 color; uniform vec2 from; varying float vm; ' + FOG + ' void main(){ if (vm < from.x || vm > from.y) discard; gl_FragColor = vec4(mix(haze(color), color, 0.6), 1.0); }');

    function mesh(b, n, height, drop, skirt) { // skirt: the outer edge hangs down, so no gap shows where the two photos meet
      var v = new Float32Array(n * n * 5), ix = new Uint16Array((n - 1) * (n - 1) * 6), k = 0;
      for (var j = 0; j < n; j++) for (var i = 0; i < n; i++) { var u = i / (n - 1), w = j / (n - 1), x = X(b[0] + (b[2] - b[0]) * u), z = Z(b[3] - (b[3] - b[1]) * w); v[k++] = x; v[k++] = height(x, z) - drop - (skirt && (!i || !j || i === n - 1 || j === n - 1) ? 160 : 0); v[k++] = z; v[k++] = u; v[k++] = w; }
      k = 0; for (j = 0; j < n - 1; j++) for (i = 0; i < n - 1; i++) { var a = j * n + i; ix[k++] = a; ix[k++] = a + n; ix[k++] = a + 1; ix[k++] = a + 1; ix[k++] = a + n; ix[k++] = a + n + 1; }
      return { v: buffer(gl.ARRAY_BUFFER, v), i: buffer(gl.ELEMENT_ARRAY_BUFFER, ix), count: ix.length };
    }
    function texture(im) {
      var max = gl.getParameter(gl.MAX_TEXTURE_SIZE), side = Math.min(max, 4096, Math.pow(2, Math.round(Math.log2(Math.max(im.width, im.height))))), c = document.createElement('canvas'); c.width = c.height = side; c.getContext('2d').drawImage(im, 0, 0, side, side);
      var t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, c); gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      var an = gl.getExtension('EXT_texture_filter_anisotropic'); if (an) gl.texParameterf(gl.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(an.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
      return t;
    }
    var near = mesh(N, 250, function (x, z) { return sample(hN, N, x, z); }, 0, true), wide = mesh(W, 160, function (x, z) { return sample(hW, W, x, z); }, 4);
    var texN = texture(img[0]), texW = texture(img[1]);

    // ---------------------------------------------------------------- one course: line, camera path, pins
    function at(c, mi) { var k = c.coords, lo = 0, hi = k.length - 1; mi = Math.max(0, Math.min(k[hi][2], mi)); while (hi - lo > 1) { var m = (lo + hi) >> 1; if (k[m][2] < mi) lo = m; else hi = m; } var t = (mi - k[lo][2]) / ((k[hi][2] - k[lo][2]) || 1); return [X(mix(k[lo][0], k[hi][0], t)), Z(mix(k[lo][1], k[hi][1], t))]; }
    function elevation(c, mi) { var p = c.profile, i = 1; while (i < p.length - 1 && p[i][0] < mi) i++; var a = p[i - 1], b = p[i]; return mix(a[1], b[1], Math.max(0, Math.min(1, (mi - a[0]) / ((b[0] - a[0]) || 1)))); }
    var cache = {};
    function prepare(id) {
      if (cache[id]) return cache[id];
      var c = data.courses.filter(function (x) { return x.id === id; })[0]; if (!c) return null;
      var total = c.distanceMi, n = Math.ceil(total * 1609 / 10), v = [], i, pts = [];
      for (i = 0; i <= n; i++) { var mi = total * i / n, a = at(c, mi - 0.004), b = at(c, mi + 0.004), p = at(c, mi), dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1; pts.push(p); var y = Math.max(ground(p[0], p[1]), ground(p[0] - dz / l * 6, p[1] + dx / l * 6), ground(p[0] + dz / l * 6, p[1] - dx / l * 6)) + 5; v.push(p[0], y, p[1], -dz / l, dx / l, mi, p[0], y, p[1], dz / l, -dx / l, mi); }
      // camera path, worked out once: direction turns at most 42 degrees a second, so out-and-back turns stay gentle
      var secs = flying(c), steps = Math.round(secs / STEP), path = [], dir = null, pos = null;
      for (i = 0; i <= steps; i++) {
        var m = total * i / steps, q = at(c, m), f = at(c, m + 0.14), r = at(c, m - 0.05), want = Math.atan2(f[0] - r[0], f[1] - r[1]);
        if (dir == null) { dir = want; pos = q.slice(); }
        var d = ((want - dir + Math.PI * 3) % (Math.PI * 2)) - Math.PI, cap = 42 * Math.PI / 180 * STEP; dir += Math.max(-cap, Math.min(cap, d * 0.05));
        pos = [mix(pos[0], q[0], 0.08), mix(pos[1], q[1], 0.08)];
        path.push([pos[0], ground(pos[0], pos[1]), pos[1], dir]);
      }
      for (var pass = 0; pass < 3; pass++) for (i = 1; i < path.length - 1; i++) path[i][1] = (path[Math.max(0, i - 20)][1] + path[i][1] + path[Math.min(path.length - 1, i + 20)][1]) / 3;
      var xs = pts.map(function (p) { return p[0]; }), zs = pts.map(function (p) { return p[1]; }), x0 = Math.min.apply(0, xs), x1 = Math.max.apply(0, xs), z0 = Math.min.apply(0, zs), z1 = Math.max.apply(0, zs);
      var pins = [];
      c.points.forEach(function (p) {
        var q = p.lng != null ? [X(p.lng), Z(p.lat)] : p.mile != null ? at(c, p.mile) : null; if (!q) return;
        var name = LABEL[p.type] || p.name; if (pins.some(function (o) { return o.name === name && Math.hypot(o.x - q[0], o.z - q[1]) < 150; })) return;
        pins.push({ name: name, type: p.type, x: q[0], z: q[1], y: ground(q[0], q[1]) });
      });
      // start and finish side by side: one label
      var st = pins.filter(function (p) { return p.type === 'start'; })[0], fi = pins.filter(function (p) { return p.type === 'finish'; })[0];
      if (st && fi && Math.hypot(st.x - fi.x, st.z - fi.z) < 350) { pins.splice(pins.indexOf(st), 1); fi.name = 'Start and finish'; }
      return (cache[id] = { c: c, secs: secs, path: path, strip: buffer(gl.ARRAY_BUFFER, new Float32Array(v)), count: (n + 1) * 2, pins: pins,
        mid: [(x0 + x1) / 2, (z0 + z1) / 2], spanX: x1 - x0, spanZ: z1 - z0 });
    }
    var places = (data.places || []).map(function (p) { var x = X(p.lng), z = Z(p.lat); return { name: p.text, x: x, z: z, y: ground(x, z), place: true }; });

    // ---------------------------------------------------------------- camera at a moment
    function overview(k, aspect) { var d = Math.max(k.spanZ * 1.28, k.spanX / aspect * 1.45, 1500); return { eye: [k.mid[0], d, k.mid[1] + d * 0.84], look: [k.mid[0], 0, k.mid[1] + d * 0.1] }; } // the course sits above the bottom band
    function chase(k, i) { var p = k.path[Math.max(0, Math.min(k.path.length - 1, i))], s = Math.sin(p[3]), o = Math.cos(p[3]), e = [p[0] - s * BACK, p[1] + UP, p[2] - o * BACK]; e[1] = Math.max(e[1], ground(e[0], e[2]) + 90); return { eye: e, look: [p[0] + s * AHEAD, p[1], p[2] + o * AHEAD] }; }
    function moment(k, t, aspect) {
      var along = Math.max(0, Math.min(1, (t - INTRO) / k.secs)), fi = along * (k.path.length - 1), i = Math.floor(fi), a = chase(k, i), b = chase(k, i + 1), cam = { eye: mix3(a.eye, b.eye, fi - i), look: mix3(a.look, b.look, fi - i) };
      var o = overview(k, aspect), w = t < INTRO ? 1 - ease((t - 1.4) / (INTRO - 1.4)) : t > INTRO + k.secs ? ease((t - INTRO - k.secs) / 3) : 0;
      return { eye: mix3(cam.eye, o.eye, w), look: mix3(cam.look, o.look, w), along: along, wide: w };
    }

    // ---------------------------------------------------------------- draw
    function size() { var w = Math.max(2, box.clientWidth), h = Math.max(2, box.clientHeight), r = Math.min(window.devicePixelRatio || 1, 1920 / w, 2); r = Math.max(r, 0.25); w = Math.round(w * r); h = Math.round(h * r); if (scene.width !== w || scene.height !== h) { scene.width = over.width = w; scene.height = over.height = h; } }
    function attr(p, name, n, stride, off) { var l = gl.getAttribLocation(p, name); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, gl.FLOAT, false, stride * 4, off * 4); }
    function hex(h) { return [1, 3, 5].map(function (i) { return parseInt(h.slice(i, i + 2), 16) / 255; }); }
    function common(p, m, eye, fog) { gl.useProgram(p); gl.uniformMatrix4fv(gl.getUniformLocation(p, 'm'), false, m); gl.uniform3fv(gl.getUniformLocation(p, 'eye'), eye); gl.uniform3fv(gl.getUniformLocation(p, 'sky'), SKY); gl.uniform1f(gl.getUniformLocation(p, 'fog'), fog); }
    function draw(k, t) {
      size();
      var w = scene.width, h = scene.height, now = moment(k, t, w / h), fog = mix(9000, 26000, now.wide);
      var m = mul(perspective(0.82, w / h, 20, 60000), lookAt(now.eye, now.look)), miles = now.along * k.c.distanceMi;
      gl.viewport(0, 0, w, h); gl.clearColor(SKY[0], SKY[1], SKY[2], 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST);
      common(land, m, now.eye, fog);
      [[wide, texW, [X(N[0]) + 70, Z(N[3]) + 70, X(N[2]) - 70, Z(N[1]) - 70]], [near, texN, [1, 1, 0, 0]]].forEach(function (s) {
        gl.bindTexture(gl.TEXTURE_2D, s[1]); gl.uniform4fv(gl.getUniformLocation(land, 'hole'), s[2]); gl.bindBuffer(gl.ARRAY_BUFFER, s[0].v); attr(land, 'p', 3, 5, 0); attr(land, 'uv', 2, 5, 3); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, s[0].i); gl.drawElements(gl.TRIANGLES, s[0].count, gl.UNSIGNED_SHORT, 0);
      });
      common(line, m, now.eye, fog);
      gl.bindBuffer(gl.ARRAY_BUFFER, k.strip); attr(line, 'p', 3, 6, 0); attr(line, 'side', 2, 6, 3); attr(line, 'mile', 1, 6, 5);
      // white edge, then what's ahead in the race colour, then what's done in gold on top (out-and-back stretches overlap)
      [[8.5, [1, 1, 1], -1, 999, 1], [5.4, hex(k.c.color), t >= INTRO ? miles : -1, 999, -2], [5.4, hex('#F8B400'), -1, t >= INTRO ? miles : -1, -5]].forEach(function (s) { gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(s[4], s[4] * 6); gl.depthFunc(gl.LEQUAL); gl.uniform1f(gl.getUniformLocation(line, 'width'), s[0]); gl.uniform3fv(gl.getUniformLocation(line, 'color'), s[1]); gl.uniform2f(gl.getUniformLocation(line, 'from'), s[2], s[3]); gl.drawArrays(gl.TRIANGLE_STRIP, 0, k.count); });
      gl.disable(gl.POLYGON_OFFSET_FILL);
      words(k, t, now, m, miles, w, h);
    }

    // ---------------------------------------------------------------- words on top (sized for reading across a field)
    function words(k, t, now, m, miles, w, h) {
      var u = h / 1000, c = k.c; g.clearRect(0, 0, w, h); g.textBaseline = 'alphabetic'; g.textAlign = 'left';
      var project = function (p, y) { var q = [0, 1, 3].map(function (r) { return m[r] * p.x + m[4 + r] * y + m[8 + r] * p.z + m[12 + r]; }); return q[2] < 40 ? null : { x: (q[0] / q[2] + 1) / 2 * w, y: (1 - q[1] / q[2]) / 2 * h, d: q[2] }; };
      // pins and place names: nearest first, skipping any that would overlap
      var used = [[0, 0, 760 * u, 190 * u], [0, h - 190 * u, w, h]], far = now.wide > 0.5 ? 1e9 : 3600;
      k.pins.concat(places).map(function (p) { return { p: p, s: project(p, p.y + 4) }; }).filter(function (o) { return o.s && o.s.d < far; }).sort(function (a, b) { return (a.p.place ? 1 : 0) - (b.p.place ? 1 : 0) || a.s.d - b.s.d; }).forEach(function (o) {
        var big = !o.p.place, f = (big ? 34 : 27) * u, up = (big ? 74 : 30) * u; g.font = '600 ' + f + 'px ' + (big ? HEAD : BODY);
        var tw = g.measureText(o.p.name).width, pad = 14 * u, x0 = o.s.x - tw / 2 - pad, y0 = o.s.y - up - f * 1.45, b = [x0, y0, x0 + tw + pad * 2, y0 + f * 1.45];
        if (b[0] < 4 || b[2] > w - 4 || b[1] < 4 || used.some(function (q) { return b[0] < q[2] && b[2] > q[0] && b[1] < q[3] && b[3] > q[1]; })) return;
        used.push(b);
        if (big) { g.strokeStyle = '#fff'; g.lineWidth = 4 * u; g.beginPath(); g.moveTo(o.s.x, o.s.y); g.lineTo(o.s.x, b[3]); g.stroke(); g.fillStyle = o.p.type === 'aid' ? '#0369a1' : o.p.type === 'start' ? '#15803d' : '#001a33'; pill(b, 8 * u); g.fillStyle = '#fff'; } else { g.strokeStyle = 'rgba(0,26,51,.75)'; g.lineWidth = 6 * u; g.lineJoin = 'round'; g.strokeText(o.p.name, x0 + pad, y0 + f * 1.06); g.fillStyle = '#fff'; }
        g.fillText(o.p.name, x0 + pad, y0 + f * 1.06);
      });
      // the runner
      if (t >= INTRO - 1) { var r = at(c, miles), s = project({ x: r[0], z: r[1] }, ground(r[0], r[1]) + 6); if (s) { g.beginPath(); g.arc(s.x, s.y, 17 * u, 0, 7); g.fillStyle = '#fff'; g.fill(); g.beginPath(); g.arc(s.x, s.y, 12 * u, 0, 7); g.fillStyle = '#F8B400'; g.fill(); } }

      // race, plan and start time
      g.font = '600 78px ' + HEAD; var title = c.race.toUpperCase(), tw = g.measureText(title).width * u, sub = [c.plan ? 'Plan ' + c.plan + (data.planNames && data.planNames[c.plan] ? ': ' + data.planNames[c.plan] : '') : '', c.start ? 'Starts ' + clock12(c.start) : ''].filter(Boolean).join('  ·  ');
      g.font = '600 ' + 34 * u + 'px ' + BODY; tw = Math.max(tw, g.measureText(sub).width);
      g.fillStyle = 'rgba(0,26,51,.86)'; g.fillRect(0, 0, tw + 90 * u, 168 * u); g.fillStyle = c.color; g.fillRect(0, 0, 18 * u, 168 * u);
      g.fillStyle = '#fff'; g.font = '600 ' + 78 * u + 'px ' + HEAD; g.fillText(title, 48 * u, 88 * u); g.font = '600 ' + 34 * u + 'px ' + BODY; g.fillStyle = '#F8B400'; g.fillText(sub, 48 * u, 142 * u);

      // mile, elevation and profile
      var by = h - 178 * u; g.fillStyle = 'rgba(0,26,51,.9)'; g.fillRect(0, by, w, 178 * u);
      var ending = t > INTRO + k.secs, shown = t < INTRO ? 0 : miles;
      stat(48 * u, t < INTRO || ending ? 'Distance' : 'Mile', t < INTRO || ending ? c.distanceMi.toFixed(1) : shown.toFixed(1), t < INTRO || ending ? 'mi' : 'of ' + c.distanceMi.toFixed(1), u, by);
      stat(400 * u, t < INTRO || ending ? 'Climb' : 'Elevation', t < INTRO || ending ? Math.round(c.gainFt).toLocaleString('en-US') : String(Math.round(elevation(c, shown))), 'ft', u, by);
      var px = 730 * u, pw = w - px - 48 * u, py = by + 24 * u, ph = 112 * u, pr = c.profile, lo = Math.min.apply(0, pr.map(function (q) { return q[1]; })), hi = Math.max.apply(0, pr.map(function (q) { return q[1]; })); hi = Math.max(hi, lo + 90);
      var tx = function (mi) { return px + mi / c.distanceMi * pw; }, ty = function (ft) { return py + (1 - (ft - lo) / (hi - lo)) * ph; };
      var shape = function (to) { g.beginPath(); g.moveTo(px, py + ph); var last = 0; pr.forEach(function (q) { if (q[0] <= to) { g.lineTo(tx(q[0]), ty(q[1])); last = q[0]; } }); if (to > last) g.lineTo(tx(to), ty(elevation(c, to))); g.lineTo(tx(Math.max(to, last)), py + ph); g.closePath(); };
      g.fillStyle = 'rgba(255,255,255,.28)'; shape(c.distanceMi); g.fill(); if (t >= INTRO) { g.fillStyle = '#F8B400'; shape(miles); g.fill(); }
      g.fillStyle = 'rgba(255,255,255,.75)'; g.font = 18 * u + 'px ' + BODY; g.textAlign = 'right'; g.fillText('Aerial photos: USGS, USDA. Terrain: USGS 3DEP, Mapzen.', w - 48 * u, h - 12 * u); g.textAlign = 'left';
    }
    function stat(x, label, value, unit, u, by) { g.fillStyle = '#F8B400'; g.font = '600 ' + 28 * u + 'px ' + HEAD; g.fillText(label.toUpperCase(), x, by + 42 * u); g.fillStyle = '#fff'; g.font = '600 ' + 100 * u + 'px ' + HEAD; g.fillText(value, x, by + 142 * u); var vw = g.measureText(value).width; g.font = '600 ' + 34 * u + 'px ' + HEAD; g.fillText(unit, x + vw + 12 * u, by + 142 * u); }
    function pill(b, r) { g.beginPath(); g.moveTo(b[0] + r, b[1]); g.arcTo(b[2], b[1], b[2], b[3], r); g.arcTo(b[2], b[3], b[0], b[3], r); g.arcTo(b[0], b[3], b[0], b[1], r); g.arcTo(b[0], b[1], b[2], b[1], r); g.fill(); }

    // ---------------------------------------------------------------- play
    var raf = 0, lost = false, onLost = null;
    scene.addEventListener('webglcontextlost', function (e) { e.preventDefault(); lost = true; cancelAnimationFrame(raf); if (onLost) onLost(new Error('graphics lost')); });
    var api = {
      data: data,
      courses: function (plan) { return data.courses.filter(function (c) { return !data.hasPlans || c.plan === plan; }); },
      seconds: function (id) { var k = prepare(id); return k ? INTRO + k.secs + OUTRO : 0; },
      drawAt: function (id, t) { draw(prepare(id), t); },
      stop: function () { cancelAnimationFrame(raf); onLost = null; },
      close: function () { api.stop(); scene.remove(); over.remove(); var x = gl.getExtension('WEBGL_lose_context'); if (x && !lost) x.loseContext(); },
      // each: called after every frame (used for recording)
      play: function (id, done, failed, each) {
        api.stop(); var k = prepare(id), t0 = null, frames = 0, checked = false, end = INTRO + k.secs + OUTRO;
        if (lost) { if (failed) failed(new Error('graphics lost')); return; }
        onLost = failed || null;
        (function frame(ts) {
          raf = requestAnimationFrame(frame); if (ts == null) return; if (t0 == null) t0 = ts;
          var t = (ts - t0) / 1000;
          if (t >= end) { api.stop(); if (done) done(); return; }
          draw(k, t); frames++; if (each) each(t, scene, over);
          // under 12 frames a second looks broken on a big screen: hand over to the video
          if (!checked && t > 5) { checked = true; if (failed && !document.hidden && frames / t < 12) { api.stop(); failed(new Error('too slow: ' + (frames / t).toFixed(0) + ' frames a second')); } }
        })();
      },
    };
    return api;
  }
  window.Flyover = { open: open };
})();
