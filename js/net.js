/* ==========================================================================
   net.js — Conexión entre 2 celulares (modo 2 jugadores)
   Usa WebRTC punto a punto con PeerJS y su servidor público gratuito
   (sólo sirve para que los dos celulares se encuentren; el juego viaja
   directo entre ellos). Un jugador CREA una sala y recibe un código de
   4 números; el otro lo escribe para UNIRSE.
   La librería se descarga sólo cuando alguien usa el modo 2 jugadores,
   así el modo de 1 jugador sigue funcionando aunque no haya internet.
   ========================================================================== */
(function () {
  'use strict';

  var PEER_SRC = 'https://unpkg.com/peerjs@1.5.5/dist/peerjs.min.js';
  var PREFIX = 'backrooms-vr-jd-';
  var TIMEOUT_MS = 9000;   // sin mensajes durante este tiempo = desconectado

  // Opciones extra de PeerJS (sólo para pruebas con un servidor propio: window.BR_PEER_OPTS = {host, port, path}).
  function peerOpts() {
    var o = { debug: 0 }, x = window.BR_PEER_OPTS || {};
    for (var k in x) o[k] = x[k];
    return o;
  }

  var N = window.BRNet = { role: null, connected: false, code: '', peer: null, conn: null, lastMsg: 0 };
  var handlers = {};
  N.on = function (type, fn) { (handlers[type] = handlers[type] || []).push(fn); };
  function emit(type, data) { (handlers[type] || []).forEach(function (fn) { try { fn(data); } catch (e) { console.error(e); } }); }
  function status(state, text) { emit('status', { state: state, text: text }); }

  function loadLib(cb) {
    if (window.Peer) return cb();
    var s = document.createElement('script');
    s.src = PEER_SRC;
    s.onload = function () { cb(); };
    s.onerror = function () { cb(new Error('lib')); };
    document.head.appendChild(s);
  }

  function errorText(e) {
    var t = e && e.type;
    if (t === 'peer-unavailable') return 'No existe una sala con ese código. Revisa los 4 números.';
    if (t === 'browser-incompatible') return 'Este navegador no permite el modo 2 jugadores. Usa Chrome o Safari actualizados.';
    if (t === 'network' || t === 'server-error' || t === 'socket-error' || t === 'socket-closed') return 'No hay conexión con el servidor. Revisa tu internet e inténtalo otra vez.';
    return 'Error de conexión (' + (t || 'desconocido') + '). Inténtalo otra vez.';
  }

  function setupConn(c) {
    N.conn = c;
    c.on('open', function () {
      if (N.conn !== c) return;
      N.connected = true;
      N.lastMsg = performance.now();
      emit('connected');
    });
    c.on('data', function (d) {
      if (N.conn !== c || !d || typeof d !== 'object') return;
      N.lastMsg = performance.now();
      emit('msg', d);
    });
    c.on('close', function () { if (N.conn === c) dropped(); });
    c.on('error', function () { if (N.conn === c) dropped(); });
  }

  function dropped() {
    var was = N.connected;
    if (N.conn) { try { N.conn.close(); } catch (e) { /* noop */ } }
    N.conn = null;
    N.connected = false;
    if (was) emit('disconnected');
    if (N.role === 'host' && N.peer && !N.peer.destroyed) status('waiting', N.code);
  }

  /* ---------- Crear sala ---------- */
  N.host = function () {
    N.leave();
    N.role = 'host';
    status('loading', 'Creando sala…');
    loadLib(function (err) {
      if (err) { N.role = null; return status('error', 'No se pudo descargar el modo 2 jugadores. Revisa tu internet.'); }
      tryHost(0);
    });
  };
  function tryHost(attempt) {
    var code = String(1000 + Math.floor(Math.random() * 9000));
    var peer = new window.Peer(PREFIX + code, peerOpts());
    N.peer = peer;
    peer.on('open', function () { N.code = code; status('waiting', code); });
    peer.on('connection', function (c) {
      if (N.conn && N.connected) {
        // Sala llena: sólo 2 jugadores.
        c.on('open', function () { c.send({ t: 'full' }); setTimeout(function () { c.close(); }, 800); });
        return;
      }
      setupConn(c);
    });
    peer.on('error', function (e) {
      if (N.peer !== peer) return;
      if (e.type === 'unavailable-id' && attempt < 6) { peer.destroy(); tryHost(attempt + 1); return; }
      if (N.connected) return; // el juego sigue aunque el servidor falle
      status('error', errorText(e));
    });
    // Mantener la sala abierta en el servidor por si el amigo se reconecta.
    peer.on('disconnected', function () { if (N.peer === peer && !peer.destroyed) { try { peer.reconnect(); } catch (e) { /* noop */ } } });
  }

  /* ---------- Unirse con el código ---------- */
  N.join = function (code) {
    code = String(code || '').replace(/\D/g, '');
    if (code.length !== 4) return status('error', 'El código tiene 4 números.');
    N.leave();
    N.role = 'guest';
    N.code = code;
    status('loading', 'Buscando la sala ' + code + '…');
    loadLib(function (err) {
      if (err) { N.role = null; return status('error', 'No se pudo descargar el modo 2 jugadores. Revisa tu internet.'); }
      var peer = new window.Peer(peerOpts());
      N.peer = peer;
      peer.on('open', function () {
        setupConn(peer.connect(PREFIX + code, { reliable: true, serialization: 'json' }));
        setTimeout(function () {
          if (N.peer === peer && !N.connected) { status('error', 'No se pudo conectar con la sala ' + code + '. Prueben los dos en la misma red Wi-Fi.'); N.leave(); }
        }, 15000);
      });
      peer.on('error', function (e) {
        if (N.peer !== peer || N.connected) return;
        status('error', errorText(e));
        N.leave();
      });
    });
  };

  N.send = function (msg) {
    if (!N.conn || !N.connected) return;
    try { N.conn.send(msg); } catch (e) { /* noop */ }
  };

  // Detecta celulares que se quedaron sin señal (el evento "close" no siempre llega).
  N.check = function () {
    if (N.connected && performance.now() - N.lastMsg > TIMEOUT_MS) dropped();
  };

  N.leave = function () {
    var p = N.peer;
    N.peer = null;
    if (N.conn) { try { N.conn.close(); } catch (e) { /* noop */ } }
    N.conn = null;
    var was = N.connected;
    N.connected = false;
    N.role = null;
    N.code = '';
    if (p) { try { p.destroy(); } catch (e) { /* noop */ } }
    if (was) emit('disconnected');
  };
})();
