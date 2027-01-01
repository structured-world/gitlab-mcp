const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { mkdtempSync, rmSync } = require('node:fs');
const { createServer } = require('node:http');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { setImmediate } = require('node:timers');
const { runtimeRequire } = require('./runtime.cjs');
const { Client, InMemoryTransport } = runtimeRequire('@modelcontextprotocol/client');
const { ResultSchema } = runtimeRequire('@modelcontextprotocol/core');
const { Server } = runtimeRequire('@modelcontextprotocol/server');
const { NodeStreamableHTTPServerTransport } = runtimeRequire('@modelcontextprotocol/node');
const { ConnectionStore } = runtimeRequire('./connection-store.js');
const { Connections } = runtimeRequire('./connections.js');
const { createPluginServer } = runtimeRequire('./server.js');

const TARGET = { mode: 'remote', url: 'https://fixture.invalid/mcp', authentication: 'none' };
const SECRET = 'synthetic-transport-secret';
const UNANSWERED = /may already have been applied.*only reads is safe to repeat/;

/** Holds calls of one tool until `release`, so that a test can close the backend meanwhile. */
const createGate = (holds) => ({
  holds,
  started: Promise.withResolvers(),
  release: Promise.withResolvers(),
});

/**
 * An MCP server with an account, a tool marked read-only and a tool without any marking. The
 * read-only tool is on the last catalog page: whether a call reads must not depend on the page.
 */
function fixtureServer(calls, gate, pages = 2) {
  const server = new Server({ name: 'fixture', version: '1' }, { capabilities: { tools: {} } });
  server.fallbackRequestHandler = async (request, ctx) => {
    if (request.method === 'tools/list') {
      const page = Number(request.params?.cursor ?? 1);
      const last = page === pages;
      const names = page === 1 ? ['get_profile', 'write_fixture'] : [`filler_${page}`];
      return {
        tools: (last ? ['read_fixture'] : names).map((name) => ({
          name,
          description: name,
          inputSchema: { type: 'object' },
          ...(last ? { annotations: { readOnlyHint: true } } : {}),
        })),
        ...(last ? {} : { nextCursor: String(page + 1) }),
      };
    }
    const { name } = request.params;
    if (name === 'get_profile') return { content: [], structuredContent: { id: 'fixture' } };
    calls.push(name);
    const progressToken = request.params._meta?.progressToken;
    const report = async (progress) => {
      if (progressToken !== undefined)
        await ctx.mcpReq.notify({
          method: 'notifications/progress',
          params: { progressToken, progress },
        });
    };
    await report(1);
    if (name === gate.holds) {
      gate.started.resolve();
      await gate.release.promise;
    }
    await report(2);
    return { content: [{ type: 'text', text: 'done' }] };
  };
  return server;
}

/** A host connected to the plugin, whose saved selection opens in-memory backends. */
async function pluginFixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'gitlab-plugin-recovery-'));
  const store = new ConnectionStore(dir);
  const saved = store.commit(0, TARGET);
  const connections = new Connections(store);
  // File notifications would reopen the connection on their own and hide what a request does.
  connections.watcher.close();
  const fixture = {
    store,
    saved,
    connections,
    available: true,
    backends: [],
    calls: [],
    notices: 0,
    gate: createGate('write_fixture'),
  };
  connections.make = async (snapshot) => {
    if (!fixture.available) throw new Error(`ECONNREFUSED ${SECRET}`);
    const [near, far] = InMemoryTransport.createLinkedPair();
    const server = fixtureServer(fixture.calls, fixture.gate);
    await server.connect(far);
    const client = new Client({ name: 'plugin-fixture', version: '1' });
    const backend = { client, transport: near, snapshot };
    connections.wire(backend);
    fixture.backends.push({ backend, server });
    return backend;
  };
  const plugin = createPluginServer(connections);
  const announce = connections.changed;
  connections.changed = () => {
    fixture.notices++;
    announce();
  };
  const [front, back] = InMemoryTransport.createLinkedPair();
  const host = new Client({ name: 'host', version: '1' });
  await plugin.connect(back);
  await host.connect(front);
  t.after(async () => {
    fixture.gate.release.resolve();
    await host.close();
    await plugin.close();
    await connections.close();
    for (const { server } of fixture.backends) await server.close();
    rmSync(dir, { recursive: true, force: true });
  });
  fixture.host = host;
  fixture.call = (name) => callTool(host, name);
  return fixture;
}

function callTool(host, name) {
  return host.request({ method: 'tools/call', params: { name, arguments: {} } }, ResultSchema);
}

/** A failed tool call answers with text: hosts may show only the number of a protocol error. */
async function assertExplained(calling, explanation) {
  const response = await calling;
  assert.equal(response.isError, true);
  assert.equal(response.content.length, 1);
  assert.match(response.content[0].text, explanation);
  assert.doesNotMatch(response.content[0].text, /-32\d{3}/);
  assert(!JSON.stringify(response).includes(SECRET));
}

test('a closed backend stops reporting connected and the next read reopens it', async (t) => {
  // The saved selection is still valid, so a lost transport must not need a host restart.
  const f = await pluginFixture(t);
  await f.call('read_fixture');
  assert.equal(f.connections.status().state, 'connected');
  assert.deepEqual(f.connections.status().identity, { id: 'fixture' });

  await f.backends[0].server.close();
  assert.equal(f.connections.status().state, 'connecting');
  assert.equal(f.connections.status().identity, null);

  await f.call('read_fixture');
  assert.equal(f.backends.length, 2);
  assert.deepEqual(f.calls, ['read_fixture', 'read_fixture']);
  assert.equal(f.connections.status().state, 'connected');
  assert.deepEqual(f.connections.status().identity, { id: 'fixture' });
  assert.equal(f.store.revision(), f.saved.revision);
});

test('concurrent reads after a close share one reopened backend', async (t) => {
  // Several chats can notice the loss at once; each must not start its own local process.
  const f = await pluginFixture(t);
  await f.call('read_fixture');
  await f.backends[0].server.close();
  await Promise.all([f.call('read_fixture'), f.call('read_fixture'), f.call('read_fixture')]);
  assert.equal(f.backends.length, 2);
  assert.equal(f.calls.length, 4);
});

test('a backend that is still unavailable is tried again by a later read', async (t) => {
  // One failed reopening must not latch the selection as broken, nor make the host relist forever.
  const f = await pluginFixture(t);
  await f.call('read_fixture');
  const before = f.notices;
  await f.backends[0].server.close();
  f.available = false;

  await assertExplained(
    f.call('read_fixture'),
    /The server is unreachable.*Open GitLab connection settings/,
  );
  const status = f.connections.status();
  assert.equal(status.state, 'failed');
  assert.equal(status.identity, null);
  assert.match(status.message, /The server is unreachable/);
  assert(!JSON.stringify(status).includes(SECRET));
  assert.equal(f.notices, before + 1);

  // A host answers the announcement by listing tools; that attempt must not announce again.
  const offered = (await f.host.listTools()).tools.map((tool) => tool.name);
  assert(offered.includes('gitlab_plugin_open_connection'));
  assert(!offered.includes('read_fixture'));
  assert.equal(f.notices, before + 1);

  f.available = true;
  await f.call('read_fixture');
  assert.equal(f.backends.length, 2);
  assert.equal(f.notices, before + 2);
  assert.equal(f.connections.status().state, 'connected');
  assert.equal(f.connections.status().message, null);
});

test('a write cut off by the close is reported as unknown and never repeated', async (t) => {
  // GitLab may have applied the write, so only the caller can decide to send it again. The
  // tool has no read-only marking: a missing one must count as a write.
  const f = await pluginFixture(t);
  const writing = assertExplained(f.call('write_fixture'), UNANSWERED);
  await f.gate.started.promise;
  await f.backends[0].server.close();
  await writing;
  await f.call('read_fixture');
  assert.deepEqual(f.calls, ['write_fixture', 'read_fixture']);
});

test('a read cut off by the close is answered by the reopened backend', async (t) => {
  // Repeating a read changes nothing in GitLab, so the caller need not notice the loss.
  const f = await pluginFixture(t);
  f.gate.holds = 'read_fixture';
  const reading = f.call('read_fixture');
  await f.gate.started.promise;
  f.gate.holds = undefined;
  await f.backends[0].server.close();
  assert.deepEqual((await reading).content, [{ type: 'text', text: 'done' }]);
  assert.deepEqual(f.calls, ['read_fixture', 'read_fixture']);
  assert.equal(f.backends.length, 2);
});

test('a read is repeated only once', async (t) => {
  // A read that brings its backend down must not restart it forever.
  const f = await pluginFixture(t);
  f.gate.holds = 'read_fixture';
  const reading = assertExplained(f.call('read_fixture'), UNANSWERED);
  for (const attempt of [0, 1]) {
    await f.gate.started.promise;
    f.gate.started = Promise.withResolvers();
    await f.backends[attempt].server.close();
  }
  await reading;
  assert.deepEqual(f.calls, ['read_fixture', 'read_fixture']);
  assert.equal(f.backends.length, 2);
});

test('a read cut off while the backend stays unavailable is explained', async (t) => {
  const f = await pluginFixture(t);
  f.gate.holds = 'read_fixture';
  const reading = assertExplained(f.call('read_fixture'), UNANSWERED);
  await f.gate.started.promise;
  f.available = false;
  await f.backends[0].server.close();
  await reading;
  assert.deepEqual(f.calls, ['read_fixture']);
});

test('a read is not repeated when the reopened backend cannot say that it is one', async (t) => {
  const f = await pluginFixture(t);
  f.gate.holds = 'read_fixture';
  const reading = assertExplained(f.call('read_fixture'), UNANSWERED);
  await f.gate.started.promise;
  const make = f.connections.make;
  f.connections.make = async (snapshot) => {
    const backend = await make(snapshot);
    const list = backend.client.listTools.bind(backend.client);
    // The first listing belongs to opening the connection, the next one to the repeated read.
    backend.client.listTools = async (...args) => {
      backend.client.listTools = async () => {
        throw new Error(SECRET);
      };
      return list(...args);
    };
    return backend;
  };
  await f.backends[0].server.close();
  await reading;
  assert.deepEqual(f.calls, ['read_fixture']);
});

test('a repeated read never reports its progress backwards', async (t) => {
  // MCP requires the progress value to increase with each notification of one request.
  const f = await pluginFixture(t);
  f.gate.holds = 'read_fixture';
  const progress = [];
  const reading = f.host.request(
    { method: 'tools/call', params: { name: 'read_fixture', arguments: {} } },
    ResultSchema,
    { onprogress: (value) => progress.push(value.progress) },
  );
  await f.gate.started.promise;
  f.gate.holds = undefined;
  await f.backends[0].server.close();
  await reading;
  assert.deepEqual(f.calls, ['read_fixture', 'read_fixture']);
  assert.deepEqual(progress, [1, 2]);
});

test('a read is not repeated on a selection made meanwhile', async (t) => {
  // The new selection may be another GitLab: its answer would not belong to this request.
  const f = await pluginFixture(t);
  f.gate.holds = 'read_fixture';
  const reading = assertExplained(f.call('read_fixture'), UNANSWERED);
  await f.gate.started.promise;
  const make = f.connections.make;
  f.connections.make = async (snapshot) => {
    f.connections.make = make;
    f.store.commit(f.saved.revision, { ...TARGET, url: 'https://other.invalid/mcp' });
    return make(snapshot);
  };
  await f.backends[0].server.close();
  await reading;
  assert.deepEqual(f.calls, ['read_fixture']);
  assert.equal(f.connections.status().url, 'https://other.invalid/mcp');
});

test('a cancelled read is not repeated', async (t) => {
  // Nobody waits for the answer any more, so reopening and asking again would be wasted.
  const f = await pluginFixture(t);
  f.gate.holds = 'read_fixture';
  const cancel = new AbortController();
  const reading = assert.rejects(
    f.host.request(
      { method: 'tools/call', params: { name: 'read_fixture', arguments: {} } },
      ResultSchema,
      { signal: cancel.signal },
    ),
  );
  await f.gate.started.promise;
  cancel.abort();
  await f.backends[0].server.close();
  await reading;
  await new Promise(setImmediate);
  assert.deepEqual(f.calls, ['read_fixture']);
  assert.equal(f.backends.length, 1);
});

test('a late close from a replaced backend leaves the current one selected', async (t) => {
  // A replaced child process can exit long after its successor was accepted.
  const f = await pluginFixture(t);
  await f.call('read_fixture');
  const [replaced] = f.backends;
  replaced.backend.client.close = async () => {};
  await f.connections.connect(TARGET, f.saved.revision);
  const notices = f.notices;

  await replaced.server.close();
  assert.equal(f.connections.active, f.backends[1].backend);
  assert.equal(f.connections.status().state, 'connected');
  await f.call('read_fixture');
  assert.equal(f.backends.length, 2);
  assert.equal(f.notices, notices);
});

test('cancelling setup does not report a closed backend as connected', async (t) => {
  const f = await pluginFixture(t);
  await f.call('read_fixture');
  await f.backends[0].server.close();
  await f.connections.cancel();
  assert.equal(f.connections.status().state, 'connecting');
  await f.call('read_fixture');
  assert.equal(f.connections.status().state, 'connected');
});

test('a store notification does not reopen a closed backend', async (t) => {
  // A failed OAuth attempt writes to the store itself: reopening on that write would never stop.
  const f = await pluginFixture(t);
  await f.call('read_fixture');
  await f.backends[0].server.close();
  await f.connections.refresh();
  assert.equal(f.backends.length, 1);
  await f.call('read_fixture');
  assert.equal(f.backends.length, 2);
});

test('a selection removed after the close is not reopened', async (t) => {
  // Another plugin process may disconnect while this one holds a closed backend.
  const f = await pluginFixture(t);
  await f.call('read_fixture');
  await f.backends[0].server.close();
  f.store.commit(f.saved.revision, null);
  await assertExplained(f.call('read_fixture'), /Open GitLab connection settings/);
  assert.equal(f.backends.length, 1);
  assert.equal(f.connections.status().state, 'unconfigured');
});

/** An HTTP MCP server that can forget its sessions, as a restart does. */
async function httpFixture(t, { sessions, pages }) {
  const calls = [];
  const gate = createGate();
  const open = new Map();
  const fixture = { calls, open, initialized: 0, missing: false, drops: 0 };
  const http = createServer(async (req, res) => {
    if (req.method !== 'POST') return res.writeHead(405).end();
    if (fixture.drops > 0) {
      fixture.drops--;
      return req.socket.destroy();
    }
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    const id = req.headers['mcp-session-id'];
    if (fixture.missing || (id !== undefined && !open.has(id)))
      return res.writeHead(404).end(SECRET);
    let transport = open.get(id);
    if (!transport) {
      if (body.method === 'initialize') fixture.initialized++;
      transport = new NodeStreamableHTTPServerTransport({
        sessionIdGenerator: sessions ? randomUUID : undefined,
        enableJsonResponse: true,
        onsessioninitialized: (session) => open.set(session, transport),
      });
      await fixtureServer(calls, gate, pages).connect(transport);
    }
    await transport.handleRequest(req, res, body);
  });
  await new Promise((resolve) => http.listen(0, '127.0.0.1', resolve));
  const dir = mkdtempSync(join(tmpdir(), 'gitlab-plugin-session-'));
  const store = new ConnectionStore(dir);
  store.commit(0, { ...TARGET, url: `http://127.0.0.1:${http.address().port}/mcp` });
  const connections = new Connections(store);
  connections.watcher.close();
  const plugin = createPluginServer(connections);
  const [front, back] = InMemoryTransport.createLinkedPair();
  const host = new Client({ name: 'host', version: '1' });
  await plugin.connect(back);
  await host.connect(front);
  t.after(async () => {
    await host.close();
    await plugin.close();
    await connections.close();
    http.closeAllConnections();
    await new Promise((resolve) => http.close(resolve));
    rmSync(dir, { recursive: true, force: true });
  });
  return Object.assign(fixture, { connections, host, call: (name) => callTool(host, name) });
}

test('a session the server forgot is replaced by a new one', async (t) => {
  // A 404 for a known session means the server no longer has it: the client starts a new one.
  // https://modelcontextprotocol.io/specification/2025-11-25/basic/transports#session-management
  const f = await httpFixture(t, { sessions: true });
  await f.call('read_fixture');
  assert.equal(f.initialized, 1);
  f.open.clear();

  assert.notEqual((await f.call('read_fixture')).isError, true);
  assert.equal(f.initialized, 2);
  f.open.clear();
  await assertExplained(f.call('write_fixture'), UNANSWERED);
  await f.call('read_fixture');
  assert.equal(f.initialized, 3);
  assert.deepEqual(f.calls, ['read_fixture', 'read_fixture', 'read_fixture']);
  assert.equal(f.connections.status().state, 'connected');
});

test('a broken HTTP request is repeated for reads only', async (t) => {
  // The connection object survives a dropped socket, so this loss shows only in the request.
  const f = await httpFixture(t, { sessions: false });
  await f.call('read_fixture');
  const { active } = f.connections;

  f.drops = 1;
  assert.notEqual((await f.call('read_fixture')).isError, true);
  f.drops = 1;
  const offered = (await f.host.listTools()).tools.map((tool) => tool.name);
  assert(offered.includes('read_fixture'));
  f.drops = 1;
  await assertExplained(f.call('write_fixture'), UNANSWERED);

  assert.deepEqual(f.calls, ['read_fixture', 'read_fixture']);
  assert.equal(f.connections.active, active);
});

test('the number of catalog pages limits neither connecting nor repeating a read', async (t) => {
  // The SDK client stops after 64 pages by default; the setup deadline is the intended bound.
  const f = await httpFixture(t, { sessions: false, pages: 70 });
  assert.notEqual((await f.call('read_fixture')).isError, true);
  f.drops = 1;
  assert.notEqual((await f.call('read_fixture')).isError, true);
  assert.deepEqual(f.calls, ['read_fixture', 'read_fixture']);
});

test('a 404 without a session keeps the backend selected', async (t) => {
  // Without a session there is nothing to restart; the failure belongs to that one request.
  const f = await httpFixture(t, { sessions: false });
  await f.call('read_fixture');
  const { active } = f.connections;
  f.missing = true;
  await assertExplained(f.call('read_fixture'), UNANSWERED);
  assert.equal(f.connections.status().state, 'connected');
  f.missing = false;
  await f.call('read_fixture');
  assert.equal(f.connections.active, active);
});
