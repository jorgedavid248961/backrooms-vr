/* ==========================================================================
   avatar.js — Personaje visible del otro jugador (modo 2 jugadores)
   Modelos low-poly hechos con piezas simples (ligeros para el celular).
   Skins: traje hazmat, oficinista, explorador y robot.
   El avatar se mueve suavemente hacia la última posición recibida por red,
   gira la cabeza hacia donde mira tu amigo y lleva su propia linterna.
   ========================================================================== */
(function () {
  'use strict';
  var THREE = AFRAME.THREE;

  var SKINS = {
    hazmat:     { name: 'Hazmat',      emoji: '☢️', tag: '#f3dc7a', suit: 0xe8c21e, pants: 0xe8c21e, skin: 0x1a1a1a, hair: null,     extra: 'mask' },
    oficinista: { name: 'Oficinista',  emoji: '👔', tag: '#9fd0ff', suit: 0xf1efe8, pants: 0x2b2e38, skin: 0xd9a77e, hair: 0x3a2414, extra: 'tie' },
    explorador: { name: 'Explorador',  emoji: '🎒', tag: '#8fe08a', suit: 0x4c6b34, pants: 0xb39a6a, skin: 0xc68a5e, hair: 0x4a3524, extra: 'pack' },
    robot:      { name: 'Robot',       emoji: '🤖', tag: '#7ff3ff', suit: 0x8a96a0, pants: 0x5b646c, skin: 0xa9b4bc, hair: null,     extra: 'robot' }
  };

  function mat(color, glow) {
    var m = new THREE.MeshLambertMaterial({ color: color });
    // Un poco de brillo propio para que se distinga en las zonas oscuras.
    m.emissive = new THREE.Color(color).multiplyScalar(glow || 0.12);
    return m;
  }
  function box(w, h, d, m) { return new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); }
  // Pieza que gira desde su extremo superior (brazos y piernas).
  function limb(w, len, d, m) {
    var g = new THREE.BoxGeometry(w, len, d);
    g.translate(0, -len / 2, 0);
    return new THREE.Mesh(g, m);
  }

  function nameTag(text, color) {
    var c = document.createElement('canvas');
    c.width = 256; c.height = 64;
    var ctx = c.getContext('2d');
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(0, 8, 256, 48);
    ctx.font = 'bold 34px Arial, Helvetica, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(text, 128, 33);
    var tex = new THREE.CanvasTexture(c);
    if ('colorSpace' in tex) tex.colorSpace = THREE.SRGBColorSpace;
    var sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, fog: false, toneMapped: false }));
    sp.scale.set(0.6, 0.15, 1);
    return sp;
  }

  function create(parent, skinId) {
    var S = SKINS[skinId] || SKINS.hazmat;
    var A = { skin: skinId, x: 0, z: 0, y: 1.6, yaw: 0, pitch: 0, bodyYaw: 0, tx: 0, tz: 0, ty: 1.6, tyaw: 0, tpitch: 0, walk: 0, ready: false };
    var root = new THREE.Group();
    var suit = mat(S.suit), pants = mat(S.pants), skin = mat(S.skin), dark = mat(0x151515, 0.05);

    // Cuerpo (la cadera queda a 0.95 m).
    var body = new THREE.Group();
    root.add(body);
    var torso = box(0.42, 0.58, 0.24, suit); torso.position.y = 1.22; body.add(torso);
    var hips = box(0.38, 0.14, 0.22, pants); hips.position.y = 0.88; body.add(hips);
    var legL = limb(0.15, 0.82, 0.17, pants); legL.position.set(-0.1, 0.84, 0); body.add(legL);
    var legR = limb(0.15, 0.82, 0.17, pants); legR.position.set(0.1, 0.84, 0); body.add(legR);
    [legL, legR].forEach(function (l) { var b = box(0.17, 0.08, 0.26, dark); b.position.set(0, -0.79, -0.04); l.add(b); });
    var armL = limb(0.12, 0.62, 0.13, suit); armL.position.set(-0.28, 1.48, 0); body.add(armL);
    var armR = limb(0.12, 0.62, 0.13, suit); armR.position.set(0.28, 1.48, 0); body.add(armR);
    [armL, armR].forEach(function (a) { var h = box(0.1, 0.1, 0.1, S.extra === 'mask' ? dark : skin); h.position.y = -0.66; a.add(h); });

    // Cabeza (gira con la vista del amigo). Pivote en el cuello.
    var head = new THREE.Group();
    head.position.y = 1.56;
    body.add(head);
    var skull = box(0.26, 0.28, 0.26, S.extra === 'mask' ? suit : skin); skull.position.y = 0.16; head.add(skull);

    if (S.extra === 'mask') {
      // Traje hazmat: visor negro y filtro de la máscara.
      var visor = box(0.22, 0.12, 0.02, mat(0x0c1418, 0.02)); visor.position.set(0, 0.2, -0.135); head.add(visor);
      var filt = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.07, 10), mat(0x2e2e2e, 0.04));
      filt.rotation.x = Math.PI / 2; filt.position.set(0, 0.07, -0.16); head.add(filt);
      var hood = box(0.3, 0.06, 0.3, suit); hood.position.y = 0.32; head.add(hood);
      var stripe = box(0.43, 0.05, 0.25, mat(0x9aa0a6, 0.1)); stripe.position.y = 1.02; body.add(stripe);
    } else if (S.extra === 'tie') {
      var tie = box(0.06, 0.34, 0.02, mat(0x2349a8)); tie.position.set(0, 1.3, -0.125); body.add(tie);
      var hairO = box(0.28, 0.08, 0.28, mat(S.hair)); hairO.position.y = 0.32; head.add(hairO);
      var glasses = box(0.22, 0.04, 0.02, dark); glasses.position.set(0, 0.2, -0.135); head.add(glasses);
    } else if (S.extra === 'pack') {
      var pack = box(0.34, 0.44, 0.16, mat(0x7a4a22)); pack.position.set(0, 1.2, 0.2); body.add(pack);
      var cap = box(0.28, 0.07, 0.28, mat(0xb8402a)); cap.position.y = 0.33; head.add(cap);
      var brim = box(0.24, 0.025, 0.12, mat(0xb8402a)); brim.position.set(0, 0.3, -0.18); head.add(brim);
    } else if (S.extra === 'robot') {
      var eyeM = new THREE.MeshBasicMaterial({ color: 0x5ff6ff, toneMapped: false });
      [-0.06, 0.06].forEach(function (ex) { var e = box(0.06, 0.04, 0.02, eyeM); e.position.set(ex, 0.19, -0.135); head.add(e); });
      var ant = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.14, 5), dark); ant.position.y = 0.37; head.add(ant);
      var bulb = new THREE.Mesh(new THREE.SphereGeometry(0.025, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff4040, toneMapped: false }));
      bulb.position.y = 0.45; head.add(bulb);
      var chest = box(0.16, 0.12, 0.02, eyeM); chest.position.set(0, 1.3, -0.125); body.add(chest);
    }
    if (S.extra !== 'mask' && S.extra !== 'robot') {
      // Ojos sencillos.
      [-0.06, 0.06].forEach(function (ex) { var e = box(0.035, 0.035, 0.02, dark); e.position.set(ex, 0.18, -0.13); head.add(e); });
    }

    // Linterna del amigo: se ve el haz en las zonas oscuras.
    var lamp = box(0.05, 0.05, 0.16, dark); lamp.position.set(0, -0.62, -0.07); armR.add(lamp);
    var spot = new THREE.SpotLight(0xfff1d8, 0, 14, 0.42, 0.55, 1.3);
    spot.position.set(0.12, 0.05, -0.1);
    var tgt = new THREE.Object3D(); tgt.position.set(0, -0.2, -4);
    head.add(spot); head.add(tgt); spot.target = tgt;

    var tag = nameTag(S.emoji + ' AMIGO', S.tag);
    tag.position.y = 2.15;
    root.add(tag);

    root.visible = false;
    parent.add(root);
    A.object = root;

    // Pose recibida por red (la cabeza: posición de los ojos y hacia dónde mira).
    A.setTarget = function (x, z, y, yaw, pitch) {
      A.tx = x; A.tz = z; A.ty = y; A.tyaw = yaw; A.tpitch = pitch;
      if (!A.ready) { A.x = x; A.z = z; A.y = y; A.yaw = yaw; A.bodyYaw = yaw; A.pitch = pitch; A.ready = true; }
      root.visible = true;
    };
    A.setFlash = function (on) { spot.intensity = on ? 7 : 0; };
    A.hide = function () { root.visible = false; A.ready = false; spot.intensity = 0; };

    function angLerp(a, b, k) {
      var d = b - a;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      return a + d * k;
    }

    A.update = function (dt) {
      if (!A.ready) return;
      var k = Math.min(1, dt * 10);
      var ox = A.x, oz = A.z;
      // Si se atrasó mucho (p. ej. reinicio), salta directo.
      if (Math.abs(A.tx - A.x) + Math.abs(A.tz - A.z) > 4) { A.x = A.tx; A.z = A.tz; }
      A.x += (A.tx - A.x) * k; A.z += (A.tz - A.z) * k; A.y += (A.ty - A.y) * k;
      A.yaw = angLerp(A.yaw, A.tyaw, k);
      A.pitch += (A.tpitch - A.pitch) * k;
      var speed = Math.sqrt((A.x - ox) * (A.x - ox) + (A.z - oz) * (A.z - oz)) / Math.max(dt, 0.001);
      var moving = speed > 0.3;
      // El cuerpo sigue a la cabeza al caminar o si gira mucho el cuello.
      var neck = A.yaw - A.bodyYaw;
      while (neck > Math.PI) neck -= Math.PI * 2;
      while (neck < -Math.PI) neck += Math.PI * 2;
      if (moving || Math.abs(neck) > 0.9) A.bodyYaw = angLerp(A.bodyYaw, A.yaw, Math.min(1, dt * (moving ? 6 : 3)));
      root.position.set(A.x, 0, A.z);
      body.position.y = A.y - 1.6 + 0.04; // agacharse en el agua de las piscinas
      body.rotation.y = A.bodyYaw;
      neck = A.yaw - A.bodyYaw;
      while (neck > Math.PI) neck -= Math.PI * 2;
      while (neck < -Math.PI) neck += Math.PI * 2;
      head.rotation.set(Math.max(-1, Math.min(1, A.pitch)), neck, 0, 'YXZ');
      // Caminar.
      A.walk = moving ? A.walk + dt * Math.min(speed, 4) * 3.4 : A.walk * 0.85;
      var sw = moving ? Math.sin(A.walk) : 0;
      legL.rotation.x = sw * 0.6; legR.rotation.x = -sw * 0.6;
      armL.rotation.x = -sw * 0.5; armR.rotation.x = 0.9 + sw * 0.15; // brazo derecho apunta la linterna
      body.position.y += moving ? Math.abs(Math.cos(A.walk)) * 0.03 : 0;
    };

    A.dispose = function () {
      parent.remove(root);
      root.traverse(function (o) {
        if (o.geometry) o.geometry.dispose();
        if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); }
      });
    };
    return A;
  }

  window.BRAvatar = { SKINS: SKINS, create: create };
})();
