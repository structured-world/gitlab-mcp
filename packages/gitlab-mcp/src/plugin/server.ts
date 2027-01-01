import {
  ListResourcesRequestSchema,
  ListResourcesResultSchema,
  ListResourceTemplatesRequestSchema,
  ListResourceTemplatesResultSchema,
  ReadResourceRequestSchema,
  ResourceSchema,
  ResourceTemplateSchema,
  ResultSchema,
} from '@modelcontextprotocol/core';
import { SdkHttpError, type RequestOptions } from '@modelcontextprotocol/client';
// ResourceNotFoundError answers -32602 on every protocol revision (SEP-2164).
import {
  ProtocolError,
  ProtocolErrorCode,
  ResourceNotFoundError,
  Server,
} from '@modelcontextprotocol/server';
import type { Request, Result, ServerContext, Tool } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { Connections, type Backend } from './connections';
import {
  connectionPanel,
  CONNECTION_PANEL_META,
  CONNECTION_PANEL_URI,
  CONNECTION_PANEL_NAMESPACE,
} from './panel';
import { MCP_APPS_EXTENSION } from '../mcp-apps';

const PREFIX = 'gitlab_plugin_';
const { protocol: LOCAL_RESOURCE_PROTOCOL, host: LOCAL_RESOURCE_AUTHORITY } = new URL(
  CONNECTION_PANEL_NAMESPACE,
);
const LOCAL_RESOURCE_SCHEME = LOCAL_RESOURCE_PROTOCOL + '//';
// Preserve provider extension fields while validating the resources merged into our catalog.
const ResourceCatalogSchema = ListResourcesResultSchema.extend({
  resources: z.array(ResourceSchema.loose()),
});
const ResourceTemplateCatalogSchema = ListResourceTemplatesResultSchema.extend({
  resourceTemplates: z.array(ResourceTemplateSchema.loose()),
});
const EMPTY_INPUT = { type: 'object' as const, properties: {}, additionalProperties: false };
const OBJECT_OUTPUT = { type: 'object' as const, additionalProperties: true };
const ConnectionAction = z.object({
  action: z.enum(['status', 'connect', 'reconnect', 'cancel', 'disconnect']),
  revision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  connection: z.unknown().optional(),
});
const tools: Tool[] = [
  {
    name: PREFIX + 'open_connection',
    description:
      'Open private GitLab connection setup. Choose local GitLab or an existing MCP server.',
    inputSchema: EMPTY_INPUT,
    _meta: { ui: { resourceUri: CONNECTION_PANEL_URI } },
  },
  {
    name: PREFIX + 'connection',
    description: 'Manage this plugin connection from the private setup panel.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { enum: [...ConnectionAction.shape.action.options] },
        revision: { type: 'integer', minimum: 0, maximum: Number.MAX_SAFE_INTEGER },
        connection: { type: 'object' },
      },
      required: ['action', 'revision'],
      additionalProperties: false,
    },
    outputSchema: OBJECT_OUTPUT,
    _meta: { ui: { visibility: ['app'] } },
  },
  {
    name: PREFIX + 'get_settings',
    description: 'Read plugin connection and backend account settings.',
    inputSchema: EMPTY_INPUT,
    outputSchema: OBJECT_OUTPUT,
  },
  {
    name: PREFIX + 'update_settings',
    description: 'Update backend account settings.',
    inputSchema: { type: 'object', properties: { set: { type: 'object' } }, required: ['set'] },
    outputSchema: OBJECT_OUTPUT,
  },
];

// Requests the protocol defines as queries. A tool call is a read only if the tool says so.
const READ_METHODS = new Set([
  'tools/list',
  'resources/list',
  'resources/templates/list',
  'resources/read',
  'prompts/list',
  'prompts/get',
  'completion/complete',
]);

/** A failure of the plugin's own connection, as opposed to an error the backend answered. */
class ConnectionFailure extends ProtocolError {
  constructor(
    code: ProtocolErrorCode,
    message: string,
    /** The connection broke under the request, so a read can be asked again. */
    readonly lost = false,
  ) {
    super(code, message);
  }
}

function notConnected(connections: Connections): ConnectionFailure {
  const { message } = connections.status();
  return new ConnectionFailure(
    ProtocolErrorCode.InvalidRequest,
    `GitLab is not connected. ${typeof message === 'string' ? `${message} ` : ''}Open GitLab connection settings to connect or reconnect.`,
  );
}

/** Hosts may show only the number of a protocol error, while the text of a tool result is read. */
async function explained(calling: Promise<Result>): Promise<Result> {
  try {
    return await calling;
  } catch (error) {
    if (!(error instanceof ConnectionFailure)) throw error;
    return { content: [{ type: 'text', text: error.message }], isError: true };
  }
}

const result = (value: Record<string, unknown>): Result => ({
  content: [{ type: 'text', text: JSON.stringify(value) }],
  structuredContent: value,
});

function resourceRequest<T extends Request>(schema: z.ZodType<T>, request: Request): T {
  const parsed = schema.safeParse(request);
  if (!parsed.success)
    throw new ProtocolError(
      ProtocolErrorCode.InvalidParams,
      'Invalid resource request parameters.',
    );
  return parsed.data;
}

function localResourcePathOffset(uri: string): number | null {
  // https://www.rfc-editor.org/rfc/rfc3986#section-6.2.2.2
  // Normalize authority aliases without rewriting the path or reserved delimiters.
  if (uri.slice(0, LOCAL_RESOURCE_SCHEME.length).toLowerCase() !== LOCAL_RESOURCE_SCHEME)
    return null;
  // Each ASCII authority character expands to at most three URI characters.
  const prefix = uri.slice(
    LOCAL_RESOURCE_SCHEME.length,
    LOCAL_RESOURCE_SCHEME.length + LOCAL_RESOURCE_AUTHORITY.length * 3 + 1,
  );
  const end = prefix.indexOf('/');
  if (end < 0) return null;
  try {
    const authority = decodeURI(prefix.slice(0, end)).toLowerCase();
    return authority === LOCAL_RESOURCE_AUTHORITY ? LOCAL_RESOURCE_SCHEME.length + end + 1 : null;
  } catch {
    // Malformed percent encoding cannot identify the local authority.
    return null;
  }
}

function hasLocalResourceContent(response: Result): boolean {
  return (
    Array.isArray(response.contents) &&
    response.contents.some(
      (content: unknown) =>
        typeof content === 'object' &&
        content !== null &&
        'uri' in content &&
        typeof content.uri === 'string' &&
        localResourcePathOffset(content.uri) !== null,
    )
  );
}

async function readResource(
  request: z.infer<typeof ReadResourceRequestSchema>,
  extra: ServerContext,
  connections: Connections,
): Promise<Result> {
  const uri = request.params.uri;
  const localPathOffset = localResourcePathOffset(uri);
  if (
    localPathOffset !== null &&
    uri.slice(localPathOffset) === CONNECTION_PANEL_URI.slice(CONNECTION_PANEL_NAMESPACE.length)
  )
    return {
      contents: [
        {
          uri,
          mimeType: 'text/html;profile=mcp-app',
          text: connectionPanel(),
          _meta: CONNECTION_PANEL_META,
        },
      ],
    };
  if (localPathOffset === null) {
    const backend = await connections.ready();
    if (backend?.client.getServerCapabilities()?.resources) {
      const response = await forward(backend, request, extra, connections, ResultSchema);
      if (hasLocalResourceContent(response))
        throw new ProtocolError(
          ProtocolErrorCode.InvalidRequest,
          'Backend read result uses reserved plugin resource URIs.',
        );
      return response;
    }
  }
  throw new ResourceNotFoundError(uri);
}

async function resourceTemplates(
  request: Request,
  extra: ServerContext,
  connections: Connections,
): Promise<Result> {
  const backend = await connections.ready();
  if (!backend?.client.getServerCapabilities()?.resources) return { resourceTemplates: [] };
  try {
    const response = await forward(
      backend,
      request,
      extra,
      connections,
      ResourceTemplateCatalogSchema,
    );
    // Broad templates remain available; concrete local URI ownership is enforced on reads.
    // Only an explicit local namespace declaration conflicts with this catalog.
    if (
      (response.resourceTemplates as z.infer<typeof ResourceTemplateSchema>[]).some(
        (template) => localResourcePathOffset(template.uriTemplate) !== null,
      )
    )
      throw new ProtocolError(
        ProtocolErrorCode.InvalidRequest,
        'Backend uses reserved plugin resource templates.',
      );
    return response;
  } catch (error) {
    if (!(error instanceof ProtocolError) || error.code !== ProtocolErrorCode.MethodNotFound)
      throw error;
    // Static-resource servers may omit templates; this is not an authorization failure.
    assertCurrentBackend(backend, connections);
    return { resourceTemplates: [] };
  }
}

/** Public MCP bridge; GitLab behavior and account authority stay at the selected backend. */
export function createPluginServer(connections: Connections): Server {
  const server = new Server(
    { name: 'gitlab-mcp-plugin', version: '1.0.0' },
    {
      capabilities: {
        tools: { listChanged: true },
        resources: { listChanged: true },
        extensions: MCP_APPS_EXTENSION,
        prompts: { listChanged: true },
        logging: {},
        experimental: {
          'openai/settings': {
            readTool: PREFIX + 'get_settings',
            updateTool: PREFIX + 'update_settings',
          },
        },
      },
      instructions:
        'Use gitlab_plugin_open_connection to configure or reconnect GitLab. Credentials belong only in the private connection panel, never in chat. GitLab tools appear after connecting.',
    },
  );
  connections.changed = () => {
    void server.notification({ method: 'notifications/tools/list_changed' }).catch(() => {});
    void server.notification({ method: 'notifications/resources/list_changed' }).catch(() => {});
    void server.notification({ method: 'notifications/prompts/list_changed' }).catch(() => {});
  };
  connections.wire = (backend) => {
    backend.client.fallbackRequestHandler = (request, ctx) => {
      if (connections.active !== backend)
        throw new ProtocolError(
          ProtocolErrorCode.InvalidRequest,
          'The connection is no longer active.',
        );
      return server.request(request, ResultSchema, { signal: ctx.mcpReq.signal });
    };
    backend.client.fallbackNotificationHandler = async (notification) => {
      if (connections.active === backend) await server.notification(notification);
    };
  };
  server.oninitialized = () => {
    connections.capabilities = server.getClientCapabilities() ?? {};
  };
  server.setRequestHandler('logging/setLevel', async (request, ctx) => {
    const backend = await connections.ready();
    return backend?.client.getServerCapabilities()?.logging
      ? forward(backend, request, ctx, connections, ResultSchema)
      : {};
  });
  server.fallbackNotificationHandler = async (notification) => {
    const backend = await connections.ready();
    if (backend) await backend.client.notification(notification);
  };
  server.fallbackRequestHandler = async (request, ctx) => {
    if (request.method === 'resources/subscribe' || request.method === 'resources/unsubscribe')
      throw new ProtocolError(
        ProtocolErrorCode.MethodNotFound,
        'Resource subscriptions are not supported.',
      );
    if (request.method === 'resources/read')
      return readResource(resourceRequest(ReadResourceRequestSchema, request), ctx, connections);
    if (request.method === 'resources/list') {
      const validated = resourceRequest(ListResourcesRequestSchema, request);
      return resourceListing(await connections.ready(), validated, ctx, connections);
    }
    if (request.method === 'resources/templates/list')
      return resourceTemplates(
        resourceRequest(ListResourceTemplatesRequestSchema, request),
        ctx,
        connections,
      );
    const params = request.params ?? {};
    if (
      request.method === 'tools/call' &&
      typeof params.name === 'string' &&
      params.name.startsWith(PREFIX)
    ) {
      return explained(localTool(params.name, params.arguments, connections, ctx));
    }
    const backend = await connections.ready();
    if (request.method === 'tools/list') return toolListing(backend, request, ctx, connections);
    if (request.method === 'prompts/list' && !backend?.client.getServerCapabilities()?.prompts)
      return { prompts: [] };
    const answer = backend
      ? forward(backend, request, ctx, connections, ResultSchema)
      : Promise.reject(notConnected(connections));
    return request.method === 'tools/call' ? explained(answer) : answer;
  };
  return server;
}

async function toolListing(
  backend: Backend | undefined,
  request: Request,
  extra: ServerContext,
  connections: Connections,
): Promise<Result> {
  const response = backend
    ? await forward(backend, request, extra, connections, ResultSchema)
    : { tools: [] };
  const offered = response.tools as Tool[];
  if (offered.some((tool) => tool.name.startsWith(PREFIX)))
    throw new ProtocolError(
      ProtocolErrorCode.InvalidRequest,
      'Backend uses reserved plugin tool names.',
    );
  return {
    ...response,
    tools: request.params?.cursor !== undefined ? offered : [...tools, ...offered],
  };
}

async function resourceListing(
  backend: Backend | undefined,
  request: Request,
  extra: ServerContext,
  connections: Connections,
): Promise<Result> {
  const response = backend?.client.getServerCapabilities()?.resources
    ? await forward(backend, request, extra, connections, ResourceCatalogSchema)
    : { resources: [] };
  // The local UI authority belongs to this plugin, never to a connected provider.
  if (
    (response.resources as z.infer<typeof ResourceSchema>[]).some(
      (resource) => localResourcePathOffset(resource.uri) !== null,
    )
  )
    throw new ProtocolError(
      ProtocolErrorCode.InvalidRequest,
      'Backend uses reserved plugin resource URIs.',
    );
  return {
    ...response,
    resources:
      request.params?.cursor !== undefined
        ? response.resources
        : [
            {
              uri: CONNECTION_PANEL_URI,
              name: 'GitLab connection',
              mimeType: 'text/html;profile=mcp-app',
              _meta: CONNECTION_PANEL_META,
            },
            ...(response.resources as unknown[]),
          ],
  };
}

type ForwardedSchema =
  typeof ResultSchema | typeof ResourceCatalogSchema | typeof ResourceTemplateCatalogSchema;

/** Ask the backend; a read whose connection broke is asked once more on a working one. */
async function forward(
  backend: Backend,
  request: Request,
  extra: ServerContext,
  connections: Connections,
  schema: ForwardedSchema,
): Promise<Result> {
  const { signal } = extra.mcpReq;
  const token = request.params?._meta?.progressToken;
  let reported = -Infinity;
  const options: RequestOptions = {
    signal,
    ...(token !== undefined
      ? {
          onprogress: (progress) => {
            // Progress must increase with each notification, also when a read starts over.
            // https://modelcontextprotocol.io/specification/2025-11-25/basic/utilities/progress
            if (progress.progress <= reported) return;
            reported = progress.progress;
            void extra.mcpReq
              .notify({
                method: 'notifications/progress',
                params: { ...progress, progressToken: token },
              })
              .catch(() => {});
          },
        }
      : {}),
  };
  try {
    return await ask(backend, request, options, connections, schema);
  } catch (error) {
    if (!(error instanceof ConnectionFailure) || !error.lost || signal.aborted) throw error;
    const successor = await readableBackend(request, backend, connections, signal);
    if (!successor) throw error;
    return ask(successor, request, options, connections, schema);
  }
}

/** The backend to repeat a broken request on; undefined unless the request only reads. */
async function readableBackend(
  request: Request,
  broken: Backend,
  connections: Connections,
  signal: AbortSignal,
): Promise<Backend | undefined> {
  const call = request.method === 'tools/call';
  if (!call && !READ_METHODS.has(request.method)) return undefined;
  const backend = await connections.ready();
  if (backend?.snapshot.revision !== broken.snapshot.revision) return undefined;
  if (!call) return backend;
  try {
    // Without a cursor the SDK client follows nextCursor itself and returns the whole catalog.
    const { tools: offered } = await backend.client.listTools(undefined, { signal });
    const tool = offered.find(({ name }) => name === request.params?.name);
    return tool?.annotations?.readOnlyHint === true ? backend : undefined;
  } catch {
    // Without the listing nothing shows that the call only reads; the first failure stands.
    return undefined;
  }
}

async function ask(
  backend: Backend,
  request: Request,
  options: RequestOptions,
  connections: Connections,
  schema: ForwardedSchema,
): Promise<Result> {
  const response = await backend.client
    .request(request, schema, options)
    .catch(async (error: unknown) => {
      // JSON-RPC errors belong to the backend contract. Transport errors can quote HTTP bodies or credentials.
      if (error instanceof ProtocolError) throw error;
      // A backend closed by a connection change rejects its requests locally; that change is
      // the reason to report.
      assertCurrentBackend(backend, connections);
      // HTTP 404 for a request with a session ID ends that session; a new one must be started.
      // https://modelcontextprotocol.io/specification/2025-11-25/basic/transports#session-management
      if (
        error instanceof SdkHttpError &&
        error.status === 404 &&
        backend.client.transport?.sessionId !== undefined
      )
        await backend.client.close();
      throw new ConnectionFailure(
        ProtocolErrorCode.InternalError,
        'The GitLab connection failed before an answer arrived. If this request changes anything, it may already have been applied: check in GitLab before repeating it. A request that only reads is safe to repeat.',
        // fetch reports a network failure as a TypeError and leaves the HTTP transport open.
        // https://fetch.spec.whatwg.org/#fetch-method
        backend.client.transport === undefined || error instanceof TypeError,
      );
    });
  assertCurrentBackend(backend, connections);
  return response;
}

function assertCurrentBackend(backend: Backend, connections: Connections): void {
  // Another request may have reopened the same selection meanwhile; that is not a change.
  const { revision } = backend.snapshot;
  if (
    connections.active?.snapshot.revision !== revision ||
    connections.store.revision() !== revision
  ) {
    throw new ConnectionFailure(
      ProtocolErrorCode.InvalidRequest,
      'The GitLab connection changed while this request was running. If this request changes anything, it may already have been applied: check in GitLab before repeating it.',
    );
  }
}

async function connectionAction(raw: unknown, connections: Connections): Promise<Result> {
  const parsed = ConnectionAction.safeParse(raw);
  if (!parsed.success) {
    const revision = parsed.error.issues.some(
      (issue) => issue.path.length === 0 || issue.path[0] === 'revision',
    );
    throw new ProtocolError(
      ProtocolErrorCode.InvalidParams,
      revision ? 'Invalid connection revision.' : 'Unknown connection action.',
    );
  }
  const args = parsed.data;
  switch (args.action) {
    case 'status':
      await connections.ready();
      break;
    case 'connect':
      return result(await connections.connect(args.connection, args.revision));
    case 'reconnect': {
      const saved = connections.store.read();
      if (!saved.connection)
        throw new ProtocolError(ProtocolErrorCode.InvalidParams, 'Configure a connection first.');
      const { authorization: _authorization, ...input } = saved.connection;
      return result(await connections.connect(input, args.revision));
    }
    case 'disconnect':
      await connections.disconnect(args.revision);
      break;
    case 'cancel':
      await connections.cancel();
      break;
  }
  return result(connections.status());
}

async function connectionSettings(
  backend: Backend | undefined,
  connections: Connections,
  extra: ServerContext,
): Promise<Result> {
  let unavailable = false;
  let page: Record<string, unknown> = {
    schema: { type: 'object', properties: {}, required: [] },
    values: {},
    layout: [],
  };
  if (backend) {
    try {
      const response = await forward(
        backend,
        { method: 'tools/call', params: { name: 'get_settings', arguments: {} } },
        extra,
        connections,
        ResultSchema,
      );
      if (response.isError) unavailable = true;
      else if (response.structuredContent)
        page = response.structuredContent as Record<string, unknown>;
    } catch {
      // Local reconnection controls remain available when backend settings cannot be read.
      unavailable = true;
    }
  }
  return result({
    ...page,
    layout: [
      {
        kind: 'group',
        title: 'Connection',
        items: [
          {
            kind: 'tool',
            tool: PREFIX + 'open_connection',
            description: unavailable
              ? 'Backend account settings are unavailable. Set up, change or reconnect GitLab.'
              : 'Set up, change or reconnect GitLab',
          },
        ],
      },
      ...(page.layout as unknown[]),
    ],
  });
}

async function localTool(
  name: string,
  raw: unknown,
  connections: Connections,
  extra: ServerContext,
): Promise<Result> {
  if (name === PREFIX + 'open_connection')
    return {
      content: [{ type: 'text', text: 'Configure your connection in the private panel.' }],
      _meta: { ui: { resourceUri: CONNECTION_PANEL_URI } },
    };
  if (name === PREFIX + 'connection') return connectionAction(raw, connections);
  const backend = await connections.ready();
  if (name === PREFIX + 'get_settings') return connectionSettings(backend, connections, extra);
  if (name === PREFIX + 'update_settings' && backend)
    return forward(
      backend,
      {
        method: 'tools/call',
        params: { name: 'update_settings', arguments: raw as Record<string, unknown> },
      },
      extra,
      connections,
      ResultSchema,
    );
  throw notConnected(connections);
}
