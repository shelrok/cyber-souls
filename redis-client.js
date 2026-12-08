'use strict';

// Minimal Redis (RESP2) client used for room persistence.
// No external dependency so the game still runs if Redis is unavailable.

const net = require('net');

function encode(args) {
  let out = `*${args.length}\r\n`;
  for (const arg of args) {
    const s = String(arg);
    out += `$${Buffer.byteLength(s)}\r\n${s}\r\n`;
  }
  return Buffer.from(out);
}

function parse(buf, off) {
  if (off >= buf.length) return null;
  const type = buf[off];
  const lineEnd = buf.indexOf('\r\n', off + 1);
  if (lineEnd === -1) return null;
  const line = buf.toString('utf8', off + 1, lineEnd);
  let next = lineEnd + 2;

  if (type === 0x2b) return [line, next]; // simple string
  if (type === 0x2d) return [new Error(line), next]; // error
  if (type === 0x3a) return [Number(line), next]; // integer
  if (type === 0x24) { // bulk string
    const len = Number(line);
    if (len === -1) return [null, next];
    if (buf.length < next + len + 2) return null;
    return [buf.toString('utf8', next, next + len), next + len + 2];
  }
  if (type === 0x2a) { // array
    const count = Number(line);
    if (count === -1) return [null, next];
    const arr = [];
    for (let i = 0; i < count; i++) {
      const part = parse(buf, next);
      if (!part) return null;
      arr.push(part[0]);
      next = part[1];
    }
    return [arr, next];
  }
  return [null, next];
}

class RedisKV {
  constructor(url) {
    this.url = new URL(url);
    this.socket = null;
    this.buffer = Buffer.alloc(0);
    this.pending = [];
    this.connecting = null;
    this.ready = false;
    this.closed = false;
  }

  connect(timeoutMs = 4000) {
    if (this.ready) return Promise.resolve();
    if (this.connecting) return this.connecting;

    this.connecting = new Promise((resolve, reject) => {
      const socket = net.createConnection(
        { host: this.url.hostname, port: Number(this.url.port || 6379) },
        () => {
          this.ready = true;
          clearTimeout(timer);
          resolve();
        }
      );
      this.socket = socket;
      socket.setNoDelay(true);
      socket.on('data', (chunk) => this._onData(chunk));
      socket.on('error', (err) => {
        if (!this.ready) reject(err);
      });
      socket.on('close', () => {
        this.ready = false;
        this.connecting = null;
        this._failPending(new Error('redis connection closed'));
        if (!this.closed) setTimeout(() => this.connect().catch(() => {}), 2000);
      });
      const timer = setTimeout(() => {
        if (!this.ready) reject(new Error('redis connection timeout'));
        socket.destroy();
      }, timeoutMs);
    });

    return this.connecting;
  }

  _onData(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    while (this.pending.length) {
      const parsed = parse(this.buffer, 0);
      if (!parsed) return;
      const [value, next] = parsed;
      this.buffer = this.buffer.subarray(next);
      const p = this.pending.shift();
      if (value instanceof Error) p.reject(value);
      else p.resolve(value);
    }
  }

  _failPending(err) {
    for (const p of this.pending) p.reject(err);
    this.pending = [];
  }

  cmd(...args) {
    return new Promise((resolve, reject) => {
      if (!this.ready || !this.socket) {
        reject(new Error('redis not ready'));
        return;
      }
      this.pending.push({ resolve, reject });
      this.socket.write(encode(args));
    });
  }

  get(key) { return this.cmd('GET', key); }
  set(key, value) { return this.cmd('SET', key, value); }
  sadd(key, value) { return this.cmd('SADD', key, value); }
  srem(key, value) { return this.cmd('SREM', key, value); }
  smembers(key) { return this.cmd('SMEMBERS', key); }
  del(key) { return this.cmd('DEL', key); }
  ping() { return this.cmd('PING'); }

  close() {
    this.closed = true;
    if (this.socket) this.socket.destroy();
  }
}

module.exports = RedisKV;
