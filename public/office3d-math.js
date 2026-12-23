/* Self-contained 3D camera, projection, layout, and hit-test math. */
(function (root) {
  var MIN_DISTANCE = 4.4;
  var MAX_DISTANCE = 46;
  var MIN_PITCH = 0.16;
  var MAX_PITCH = 1.46;
  var EMPTY_DESKS = 4;

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function cloneCamera(camera) {
    return {
      yaw: camera.yaw,
      pitch: camera.pitch,
      distance: camera.distance,
      targetX: camera.targetX,
      targetY: camera.targetY,
      targetZ: camera.targetZ,
      fov: camera.fov,
    };
  }

  function presetCamera(name) {
    if (name === 'topdown') {
      return { yaw: 0.02, pitch: 1.32, distance: 18, targetX: 0, targetY: 0.2, targetZ: 0, fov: 0.94 };
    }
    if (name === 'isometric') {
      return { yaw: Math.PI / 4, pitch: 0.7, distance: 16.5, targetX: 0, targetY: 0.55, targetZ: 0, fov: 0.86 };
    }
    return { yaw: 0.64, pitch: 0.56, distance: 15.8, targetX: 0, targetY: 0.7, targetZ: 0, fov: 0.9 };
  }

  function createCamera(preset) {
    return presetCamera(preset || 'overview');
  }

  function zoomCamera(camera, factor) {
    var next = cloneCamera(camera);
    var scale = Number(factor);
    if (!Number.isFinite(scale) || scale <= 0) scale = 1;
    next.distance = clamp(camera.distance / scale, MIN_DISTANCE, MAX_DISTANCE);
    return next;
  }

  function orbitCamera(camera, deltaYaw, deltaPitch) {
    var next = cloneCamera(camera);
    next.yaw = camera.yaw + (Number(deltaYaw) || 0);
    next.pitch = clamp(camera.pitch + (Number(deltaPitch) || 0), MIN_PITCH, MAX_PITCH);
    return next;
  }

  function eyePosition(camera) {
    var cp = Math.cos(camera.pitch);
    var sp = Math.sin(camera.pitch);
    return {
      x: camera.targetX + camera.distance * cp * Math.sin(camera.yaw),
      y: camera.targetY + camera.distance * sp,
      z: camera.targetZ + camera.distance * cp * Math.cos(camera.yaw),
    };
  }

  function cameraBasis(camera) {
    var eye = eyePosition(camera);
    var fx = camera.targetX - eye.x;
    var fy = camera.targetY - eye.y;
    var fz = camera.targetZ - eye.z;
    var fl = Math.hypot(fx, fy, fz) || 1;
    fx /= fl;
    fy /= fl;
    fz /= fl;
    var rx = Math.cos(camera.yaw);
    var ry = 0;
    var rz = -Math.sin(camera.yaw);
    var ux = ry * fz - rz * fy;
    var uy = rz * fx - rx * fz;
    var uz = rx * fy - ry * fx;
    var ul = Math.hypot(ux, uy, uz) || 1;
    ux /= ul;
    uy /= ul;
    uz /= ul;
    return { eye: eye, fx: fx, fy: fy, fz: fz, rx: rx, ry: ry, rz: rz, ux: ux, uy: uy, uz: uz };
  }

  function panCamera(camera, screenDx, screenDy, viewHeight) {
    var next = cloneCamera(camera);
    var basis = cameraBasis(camera);
    var height = Math.max(1, Number(viewHeight) || 1);
    var scale = camera.distance / height;
    var dx = Number(screenDx) || 0;
    var dy = Number(screenDy) || 0;
    next.targetX -= basis.rx * dx * scale;
    next.targetZ -= basis.rz * dx * scale;
    next.targetX += basis.fx * dy * scale;
    next.targetZ += basis.fz * dy * scale;
    next.targetX = clamp(next.targetX, -18, 18);
    next.targetZ = clamp(next.targetZ, -18, 18);
    return next;
  }

  function lerpCamera(from, to, t) {
    var u = clamp(Number(t) || 0, 0, 1);
    return {
      yaw: from.yaw + (to.yaw - from.yaw) * u,
      pitch: from.pitch + (to.pitch - from.pitch) * u,
      distance: from.distance + (to.distance - from.distance) * u,
      targetX: from.targetX + (to.targetX - from.targetX) * u,
      targetY: from.targetY + (to.targetY - from.targetY) * u,
      targetZ: from.targetZ + (to.targetZ - from.targetZ) * u,
      fov: from.fov + (to.fov - from.fov) * u,
    };
  }

  function project(camera, point, view) {
    var basis = cameraBasis(camera);
    var dx = point.x - basis.eye.x;
    var dy = point.y - basis.eye.y;
    var dz = point.z - basis.eye.z;
    var cx = dx * basis.rx + dy * basis.ry + dz * basis.rz;
    var cy = dx * basis.ux + dy * basis.uy + dz * basis.uz;
    var cz = dx * basis.fx + dy * basis.fy + dz * basis.fz;
    if (cz <= 0.08) return { x: 0, y: 0, z: cz, visible: false, scale: 0 };
    var width = Math.max(1, view.width);
    var height = Math.max(1, view.height);
    var focal = (height / 2) / Math.tan(camera.fov / 2);
    return {
      x: width / 2 + (cx / cz) * focal,
      y: height / 2 - (cy / cz) * focal,
      z: cz,
      visible: true,
      scale: focal / cz,
    };
  }

  function layoutDesks(count) {
    var n = Math.max(0, count | 0);
    var seats = n === 0 ? EMPTY_DESKS : n;
    var desks = [];
    var ring = n <= 8 ? 5.4 : n <= 16 ? 6.6 : 7.8;
    if (n > 16) {
      var cols = Math.ceil(Math.sqrt(seats));
      var rows = Math.ceil(seats / cols);
      var gapX = 2.5;
      var gapZ = 2.7;
      var originX = -((cols - 1) * gapX) / 2;
      var originZ = -((rows - 1) * gapZ) / 2 + 0.4;
      for (var i = 0; i < seats; i += 1) {
        var col = i % cols;
        var row = Math.floor(i / cols);
        desks.push({
          seat: i,
          x: originX + col * gapX,
          y: 0,
          z: originZ + row * gapZ,
          yaw: 0,
          empty: n === 0,
        });
      }
    } else {
      for (var s = 0; s < seats; s += 1) {
        var angle = -Math.PI / 2 + (s / seats) * Math.PI * 2;
        desks.push({
          seat: s,
          x: Math.cos(angle) * ring,
          y: 0,
          z: Math.sin(angle) * ring,
          yaw: angle + Math.PI / 2,
          empty: n === 0,
        });
      }
    }
    var floor = Math.max(16, ring * 2 + 8, n > 16 ? Math.ceil(Math.sqrt(seats)) * 2.7 + 8 : 16);
    return { desks: desks, floor: floor, hub: { x: 0, y: 0, z: 0 }, empty: n === 0 };
  }

  function arcPoint(from, hub, to, t) {
    var u = clamp(Number(t) || 0, 0, 1);
    var mid = {
      x: hub.x,
      y: Math.max(from.y, to.y, hub.y) + 1.8,
      z: hub.z,
    };
    var first = u < 0.5;
    var local = first ? u * 2 : (u - 0.5) * 2;
    var a = first ? from : mid;
    var b = first ? mid : to;
    var v = 1 - local;
    return {
      x: v * v * a.x + 2 * v * local * ((a.x + b.x) / 2) + local * local * b.x,
      y: v * v * a.y + 2 * v * local * (Math.max(a.y, b.y) + 1.1) + local * local * b.y,
      z: v * v * a.z + 2 * v * local * ((a.z + b.z) / 2) + local * local * b.z,
    };
  }

  function hitTest(points, x, y, radius) {
    var best = null;
    var bestDist = radius;
    for (var i = 0; i < points.length; i += 1) {
      var point = points[i];
      if (!point || point.visible === false) continue;
      var dist = Math.hypot(point.x - x, point.y - y);
      var reach = point.radius || radius;
      if (dist <= reach && dist <= bestDist) {
        best = point;
        bestDist = dist;
      }
    }
    return best;
  }

  function pinchScale(startDist, currentDist) {
    if (!(startDist > 0) || !(currentDist > 0)) return 1;
    return currentDist / startDist;
  }

  root.BotOffice3DMath = {
    MIN_DISTANCE: MIN_DISTANCE,
    MAX_DISTANCE: MAX_DISTANCE,
    MIN_PITCH: MIN_PITCH,
    MAX_PITCH: MAX_PITCH,
    clamp: clamp,
    cloneCamera: cloneCamera,
    presetCamera: presetCamera,
    createCamera: createCamera,
    zoomCamera: zoomCamera,
    orbitCamera: orbitCamera,
    panCamera: panCamera,
    lerpCamera: lerpCamera,
    eyePosition: eyePosition,
    cameraBasis: cameraBasis,
    project: project,
    layoutDesks: layoutDesks,
    arcPoint: arcPoint,
    hitTest: hitTest,
    pinchScale: pinchScale,
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
