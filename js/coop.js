/* ==========================================================================
   coop.js — Modo 2 jugadores (cooperativo)
   • El que CREA la sala es el anfitrión: elige el nivel y su celular manda
     en la entidad (la IA corre sólo ahí y persigue al jugador más cercano).
   • Los dos usan la misma semilla => mismo laberinto, mismas notas y pilas.
   • Cada uno ve al otro como un personaje con la skin que eligió.
   • Las notas son compartidas: cualquiera que junte la última abre la salida.
   Mensajes (JSON):
     hello {skin} · cfg {level, entity, seed, picked} · st {x,z,y,yaw,pitch,f,n,v,pl,e?}
     pick {i} · caught {who} · won · restart {level, entity, seed} · reqRestart
   ========================================================================== */
(function () {
  'use strict';

  var LEVEL_NAMES = { level0: 'Nivel 0 · El Vestíbulo', pools: 'Las Piscinas', warehouse: 'Nivel 1 · La Bodega' };
  var SEND_MS = 80; // ~12 veces por segundo

  var C = window.BRCoop = { avatar: null, remote: null, enemy: null, cfg: null, seed: 0, skin: 'hazmat', friendSkin: null };

  function $(id) { return document.getElementById(id); }
  function newSeed() { return ((Math.random() * 1e9) | 0) || 1; }

  C.connected = function () { return BRNet.connected; };
  C.isGuest = function () { return BRNet.connected && BRNet.role === 'guest'; };
  C.isHost = function () { return BRNet.connected && BRNet.role === 'host'; };
  C.send = function (m) { BRNet.send(m); };
  // ¿El amigo está dentro del laberinto (no en el menú ni en la pantalla final)?
  C.remotePlaying = function () { return BRNet.connected && C.remote && C.remote.pl; };

  /* ---------- Qué nivel / semilla usar al construir ---------- */
  C.levelChoice = function (prefs) {
    if (BRNet.role === 'guest' && C.cfg) return { level: C.cfg.level, entity: C.cfg.entity, seed: C.cfg.seed };
    if (BRNet.role === 'host') return { level: prefs.level, entity: prefs.entity, seed: C.seed };
    return { level: prefs.level, entity: prefs.entity, seed: 0 };
  };
  // Al reiniciar: el anfitrión inventa una semilla nueva y se la manda al amigo.
  C.restartChoice = function () {
    var G = window.BRGame;
    if (BRNet.role === 'host') {
      C.seed = newSeed();
      C.send({ t: 'restart', level: G.level, entity: G.withEntity, seed: C.seed });
      return C.seed;
    }
    if (BRNet.role === 'guest' && C.cfg) return C.cfg.seed;
    return 0;
  };

  /* ---------- Menú ---------- */
  C.init = function (game) {
    C.game = game;
    try { C.skin = localStorage.getItem('br-skin') || 'hazmat'; } catch (e) { /* noop */ }
    if (!BRAvatar.SKINS[C.skin]) C.skin = 'hazmat';

    // Botones de skins.
    var wrap = $('mp-skins');
    Object.keys(BRAvatar.SKINS).forEach(function (id) {
      var s = BRAvatar.SKINS[id], b = document.createElement('button');
      b.type = 'button'; b.className = 'skin ui'; b.dataset.skin = id;
      b.innerHTML = '<span class="skin-emoji">' + s.emoji + '</span><small>' + s.name + '</small>';
      b.style.setProperty('--skin', s.tag);
      b.addEventListener('click', function () {
        C.skin = id;
        try { localStorage.setItem('br-skin', id); } catch (e) { /* noop */ }
        paintSkins();
        C.send({ t: 'hello', skin: C.skin });
      });
      wrap.appendChild(b);
    });
    function paintSkins() {
      wrap.querySelectorAll('.skin').forEach(function (b) { b.classList.toggle('sel', b.dataset.skin === C.skin); });
    }
    paintSkins();

    $('btn-host').addEventListener('click', function () {
      C.seed = newSeed();
      $('mp-join').classList.add('hidden');
      BRNet.host();
    });
    $('btn-join-open').addEventListener('click', function () {
      $('mp-join').classList.remove('hidden');
      $('mp-code').focus();
    });
    $('btn-join').addEventListener('click', function () { BRNet.join($('mp-code').value); });
    $('mp-code').addEventListener('keydown', function (e) { if (e.key === 'Enter') BRNet.join($('mp-code').value); });
    $('btn-mp-leave').addEventListener('click', function () {
      BRNet.leave();
      C.cfg = null;
      document.body.classList.remove('mp-guest', 'mp-on');
      setStatus('', '');
    });

    BRNet.on('status', function (s) {
      document.body.classList.toggle('mp-on', s.state !== 'error' || BRNet.connected);
      if (s.state === 'waiting') setStatus('Código de tu sala: <b class="mp-code">' + s.text + '</b><br>Dile a tu amigo que toque UNIRME y escriba este código.', 'wait');
      else if (s.state === 'loading') setStatus(s.text, 'wait');
      else if (s.state === 'error') { setStatus(s.text, 'err'); document.body.classList.remove('mp-on', 'mp-guest'); }
    });
    BRNet.on('connected', onConnected);
    BRNet.on('disconnected', onDisconnected);
    BRNet.on('msg', onMsg);

    setInterval(sendState, SEND_MS);
  };

  function setStatus(html, cls) {
    var el = $('mp-status');
    el.innerHTML = html;
    el.className = cls || '';
  }

  function menuStatus() {
    if (!BRNet.connected) return;
    if (BRNet.role === 'host') {
      setStatus('✅ ¡Tu amigo se unió! (sala ' + BRNet.code + ')<br>Elige el nivel y toquen ENTRAR los dos.', 'ok');
    } else {
      var lv = C.cfg ? LEVEL_NAMES[C.cfg.level] || C.cfg.level : '…';
      setStatus('✅ Conectado a la sala ' + BRNet.code + '.<br>Nivel elegido por tu amigo: <b>' + lv + '</b>' +
        (C.cfg && !C.cfg.entity ? ' (sin entidad)' : '') + '<br>Toca ENTRAR o ENTRAR EN MODO VR BOX.', 'ok');
    }
  }

  // El anfitrión cambió de nivel en el menú.
  C.onPrefs = function () { if (C.isHost()) sendCfg(); };
  function sendCfg() {
    var G = window.BRGame, prefs = C.game.prefs;
    var picked = [];
    // Si el anfitrión ya está jugando, manda el nivel actual y lo que ya se recogió.
    if (G.maze) {
      (BRItems.items || []).forEach(function (it, i) { if (!it.alive) picked.push(i); });
      C.send({ t: 'cfg', level: G.level, entity: G.withEntity, seed: G.maze.seed, picked: picked });
    } else {
      C.send({ t: 'cfg', level: prefs.level, entity: prefs.entity, seed: C.seed, picked: picked });
    }
  }

  function onConnected() {
    document.body.classList.add('mp-on');
    document.body.classList.toggle('mp-guest', BRNet.role === 'guest');
    C.send({ t: 'hello', skin: C.skin });
    if (BRNet.role === 'host') sendCfg();
    menuStatus();
    toast('👥 Conectado con tu amigo');
  }

  function onDisconnected() {
    C.remote = null;
    C.enemy = null;
    if (C.avatar) C.avatar.hide();
    document.body.classList.remove('mp-guest');
    toast('Tu amigo se desconectó');
    if (window.BRItems) BRItems.say('Tu amigo se desconectó');
    if (BRNet.role === 'guest') {
      setStatus('Se perdió la conexión con la sala. Puedes jugar solo o volver a unirte.', 'err');
      document.body.classList.remove('mp-on');
    }
  }

  function toast(text) {
    var el = $('pad-status');
    if (!el) return;
    el.textContent = text;
    el.classList.add('show');
    clearTimeout(C.toastT);
    C.toastT = setTimeout(function () { el.classList.remove('show'); }, 4000);
  }

  function ensureAvatar(skin) {
    if (C.avatar && C.friendSkin === skin) return;
    if (C.avatar) C.avatar.dispose();
    C.friendSkin = skin;
    C.avatar = BRAvatar.create(C.game.el.object3D, skin);
  }

  /* ---------- Mensajes recibidos ---------- */
  function onMsg(m) {
    var G = window.BRGame, game = C.game;
    switch (m.t) {
      case 'hello':
        ensureAvatar(BRAvatar.SKINS[m.skin] ? m.skin : 'hazmat');
        break;
      case 'full':
        setStatus('Esa sala ya tiene 2 jugadores.', 'err');
        BRNet.leave();
        break;
      case 'cfg':
        if (BRNet.role !== 'guest') break;
        C.cfg = m;
        menuStatus();
        // Ya estaba dentro con otro mapa: cambiar al del anfitrión.
        if (G.maze && G.maze.seed !== m.seed) {
          game.buildLevel(m.level, m.entity, m.seed);
          if (G.state !== 'menu') { BRAudio.restoreHum(); game.startGame(); }
        }
        if (G.maze && G.maze.seed === m.seed) (m.picked || []).forEach(function (i) { BRItems.remotePick(i, G.maze, true); });
        break;
      case 'st':
        C.remote = m;
        if (!C.avatar) ensureAvatar('hazmat');
        var sameMap = G.maze && m.seed === G.maze.seed;
        if (m.pl && sameMap && G.state !== 'menu') { C.avatar.setTarget(m.x, m.z, m.y, m.yaw, m.pitch); C.avatar.setFlash(!!m.f); }
        else C.avatar.hide();
        if (m.e) C.enemy = { x: m.e[0], z: m.e[1], yaw: m.e[2], state: m.e[3] };
        break;
      case 'pick':
        if (G.maze && G.maze.seed === m.seed && BRItems.remotePick(m.i, G.maze)) BRAudio.unlock();
        break;
      case 'caught':
        if (G.state !== 'playing') break;
        if (m.who === 'guest') game.caught(); else game.friendCaught();
        break;
      case 'won':
        if (G.state === 'playing' && G.maze && G.maze.seed === m.seed) game.win(true);
        break;
      case 'restart':
        if (BRNet.role !== 'guest') break;
        C.cfg = { level: m.level, entity: m.entity, seed: m.seed, picked: [] };
        if (G.maze && G.state !== 'menu') game.restart(true);
        break;
      case 'reqRestart':
        if (BRNet.role === 'host' && (G.state === 'caught' || G.state === 'won')) game.restart();
        break;
    }
  }

  // Avisos del propio juego.
  C.onLocalPick = function (i) { C.send({ t: 'pick', i: i, seed: window.BRGame.maze.seed }); };
  C.onLocalWin = function () { C.send({ t: 'won', seed: window.BRGame.maze.seed }); };

  /* ---------- Enviar mi posición (y la entidad si soy anfitrión) ---------- */
  function sendState() {
    BRNet.check();
    if (!BRNet.connected || !C.game) return;
    var G = window.BRGame, game = C.game;
    var m = { t: 'st', pl: G.state === 'playing' && !!G.maze, seed: G.maze ? G.maze.seed : 0 };
    if (G.maze && game.camWorld) {
      var d = game.camDir;
      m.x = round(game.rig.object3D.position.x); m.z = round(game.rig.object3D.position.z);
      m.y = round(game.camWorld.y - game.rig.object3D.position.y);
      m.yaw = round(Math.atan2(-d.x, -d.z)); m.pitch = round(Math.asin(Math.max(-1, Math.min(1, d.y))));
      m.f = BRItems.on ? 1 : 0;
      m.n = BRControls.noise;
      m.v = BRItems.on || !G.maze.isDark(m.x, m.z) ? 1 : 0;
      if (BRNet.role === 'host' && G.entity) m.e = [round(G.entity.pos.x), round(G.entity.pos.z), round(G.entity.yaw), G.entity.state];
    }
    BRNet.send(m);
  }
  function round(v) { return Math.round(v * 1000) / 1000; }

  C.update = function (dt) { if (C.avatar) C.avatar.update(dt); };
})();
