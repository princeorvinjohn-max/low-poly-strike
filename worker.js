import page from './index.html';

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const m = url.pathname.match(/^\/room\/([a-z0-9]{1,12})$/);
    if (m) {
      const origin = req.headers.get('Origin');
      if (req.headers.get('Upgrade') !== 'websocket' || !origin || new URL(origin).host !== url.host)
        return new Response('Forbidden', { status: 403 });
      return env.ROOMS.get(env.ROOMS.idFromName(m[1])).fetch(req);
    }
    if (url.pathname !== '/') return new Response('Not found', { status: 404 });
    return new Response(page, { headers: { 'content-type': 'text/html; charset=utf-8' } });
  }
};

// One Room per game, plus one called "lobby" for the server list
export class Room {
  constructor(state) { this.state = state; }

  async fetch(req) {
    const lobby = req.url.endsWith('/lobby');
    const others = this.state.getWebSockets();
    if (others.length >= (lobby ? 100 : 4)) return new Response('Full', { status: 503 });
    const [client, server] = Object.values(new WebSocketPair());
    const id = crypto.randomUUID().slice(0, 8);
    this.state.acceptWebSocket(server);
    server.serializeAttachment({ id, d: {} });
    server.send(JSON.stringify({ t: 'w', id, peers: others.map(w => { const a = w.deserializeAttachment(); return [a.id, a.d]; }) }));
    return new Response(null, { status: 101, webSocket: client });
  }

  send(from, msg) {
    const s = JSON.stringify(msg);
    for (const w of this.state.getWebSockets()) if (w !== from) try { w.send(s); } catch {}
  }

  webSocketMessage(ws, raw) {
    if (typeof raw !== 'string' || raw.length > 16000) return;
    let m; try { m = JSON.parse(raw); } catch { return; }
    const { id } = ws.deserializeAttachment();
    if (m.t === 'p' && m.d && typeof m.d === 'object' && raw.length < 1800) {
      ws.serializeAttachment({ id, d: m.d });
      this.send(ws, { t: 'u', id, d: m.d });
    } else if (m.t === 'e') this.send(ws, { t: 'e', id, n: String(m.n), d: m.d });
  }

  webSocketClose(ws) { this.drop(ws); }
  webSocketError(ws) { this.drop(ws); }
  drop(ws) {
    this.send(ws, { t: 'l', id: ws.deserializeAttachment().id });
    try { ws.close(1000); } catch {}
  }
}
