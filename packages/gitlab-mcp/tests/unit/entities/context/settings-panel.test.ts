/**
 * The settings panel, run in a DOM against a simulated MCP Apps host. The host answers
 * ui/initialize and proxies tools/call to fake tools, as a real host proxies them to the
 * server. The panel must show GitLab strings as text only, report success only from the
 * state the server returns, and say what to do when sign-in expired or GitLab is down.
 */

import { JSDOM } from 'jsdom';
import { settingsPanelHtml } from '../../../../src/entities/context/settings-panel';

type ToolHandler = (args: Record<string, unknown>) => unknown;

interface PanelOptions {
  tools?: Record<string, ToolHandler>;
  hostCapabilities?: Record<string, unknown>;
  hostContext?: Record<string, unknown>;
}

interface Message {
  jsonrpc: '2.0';
  id?: number;
  method?: string;
  params?: Record<string, unknown>;
  result?: unknown;
}

const SETTINGS = {
  schema: {
    type: 'object',
    properties: {
      preset: { type: 'string', title: 'Working preset' },
      tools_wiki: { type: 'boolean', title: 'Wiki' },
    },
  },
  values: { preset: 'none', scope: '', scopeIncludeSubgroups: true, tools_wiki: true },
  layout: [],
};

const HEALTH = {
  account: 'alice',
  instance: 'https://gitlab.example.com',
  gitlabVersion: '17.4.0',
  tier: 'premium',
  authenticated: true,
  reachable: true,
  readOnly: false,
  preset: null,
  scope: null,
  availableTools: 42,
  warnings: [],
  recommendations: [],
};

const ACCOUNTS = [
  {
    id: 'own',
    label: 'alice @ Corporate',
    instanceUrl: 'https://gitlab.example.com',
    primary: true,
  },
  { id: 'hobby', label: 'alice @ GitLab.com', instanceUrl: 'https://gitlab.com', primary: false },
];

/** Whether a call reads only, as opposed to changing settings or accounts. */
const isRead = (call: { name: string; arguments: Record<string, unknown> }): boolean =>
  call.name !== 'update_settings' &&
  !(
    call.name === 'manage_context' &&
    !['show', 'list_accounts'].includes(String(call.arguments.action))
  );

/**
 * Fake tools of a connection with two accounts, each with its own settings: every call
 * must name the account, as the panel does once it knows there are several.
 */
function twoAccountTools(): Record<string, ToolHandler> {
  const perAccount: Record<string, Record<string, ToolHandler>> = {
    own: defaultTools(),
    hobby: defaultTools(),
  };
  const routed =
    (name: string): ToolHandler =>
    (args) => {
      const account = String(args.account);
      if (!perAccount[account]) throw new Error(`no account ${account}`);
      const { account: _named, ...rest } = args;
      return perAccount[account][name](rest);
    };
  return {
    get_settings: routed('get_settings'),
    update_settings: routed('update_settings'),
    check_connection: (args) => ({ ...HEALTH, account: `user-of-${String(args.account)}` }),
    find_scope_targets: routed('find_scope_targets'),
    manage_context: (args) =>
      args.action === 'list_accounts'
        ? { action: 'list_accounts', data: ACCOUNTS }
        : routed('manage_context')(args),
  };
}

/** Fake server tools: update_settings keeps the account's values, which show reports. */
function defaultTools(): Record<string, ToolHandler> {
  let values: Record<string, unknown> = { ...SETTINGS.values };
  const scope = () =>
    values.scope
      ? {
          type: String(values.scope).includes('/') ? 'project' : 'group',
          path: values.scope,
          includeSubgroups: values.scopeIncludeSubgroups === true,
          detected: true,
        }
      : undefined;
  return {
    get_settings: () => ({ ...SETTINGS, values }),
    update_settings: (args) => {
      values = { ...values, ...(args.set as Record<string, unknown>) };
      return { values };
    },
    manage_context: (args) =>
      args.action === 'list_accounts'
        ? { action: 'list_accounts', data: [ACCOUNTS[0]] }
        : { action: 'show', data: { readOnly: false, presetName: undefined, scope: scope() } },
    check_connection: () => HEALTH,
    find_scope_targets: () => ({
      targets: [
        { type: 'group', path: 'team', name: 'Team' },
        { type: 'project', path: 'team/app', name: 'Team / App' },
      ],
    }),
  };
}

/** Closed after each test, which also stops the panel's pending request timers. */
const openWindows: JSDOM[] = [];

afterEach(() => {
  for (const dom of openWindows.splice(0)) dom.window.close();
});

/** Run the panel with a simulated host; returns the DOM and what the host received. */
function startPanel(options: PanelOptions = {}) {
  const tools = { ...defaultTools(), ...options.tools };
  const received: Message[] = [];
  const toolCalls: Array<{ name: string; arguments: Record<string, unknown> }> = [];
  let panelWindow: JSDOM['window'];

  // Requests the host still owes an answer to; the panel is idle when there are none.
  let unanswered = 0;

  const reply = (message: Message) => {
    setTimeout(() => {
      panelWindow.dispatchEvent(
        new panelWindow.MessageEvent('message', { data: message, source: host as never }),
      );
      if (message.method === undefined) unanswered -= 1;
    }, 0);
  };

  const host = {
    postMessage(message: Message) {
      received.push(message);
      if (message.id !== undefined && message.method !== undefined) unanswered += 1;
      if (message.method === 'ui/initialize' && message.id !== undefined) {
        reply({
          jsonrpc: '2.0',
          id: message.id,
          result: {
            protocolVersion: '2026-01-26',
            hostInfo: { name: 'test-host', version: '1' },
            hostCapabilities: options.hostCapabilities ?? { serverTools: {} },
            hostContext: options.hostContext ?? {},
          },
        });
      }
      if (message.method === 'tools/call' && message.id !== undefined) {
        const params = message.params as { name: string; arguments: Record<string, unknown> };
        toolCalls.push(params);
        const id = message.id;
        // A tool may answer later (a promise), as a real server does.
        Promise.resolve()
          .then(() => tools[params.name](params.arguments))
          .then(
            (structuredContent) => ({
              content: [{ type: 'text', text: JSON.stringify(structuredContent) }],
              structuredContent,
            }),
            (error: Error) => ({ isError: true, content: [{ type: 'text', text: error.message }] }),
          )
          .then((result) => reply({ jsonrpc: '2.0', id, result }));
      }
    },
  };

  const dom = new JSDOM(settingsPanelHtml(), {
    runScripts: 'dangerously',
    beforeParse(window) {
      panelWindow = window;
      Object.defineProperty(window, 'parent', { value: host, configurable: true });
    },
  });
  openWindows.push(dom);
  const document = dom.window.document;
  return {
    dom,
    document,
    received,
    toolCalls,
    host,
    byId: (id: string) => document.getElementById(id) as HTMLElement,
    hostSends: reply,
    /** Resolves once the panel started and every request it made has been answered. */
    idle: () => waitFor(() => received.length > 0 && unanswered === 0),
  };
}

/** Polls instead of sleeping a fixed time, so a loaded machine cannot make it flaky. */
async function waitFor(condition: () => boolean, timeoutMs = 5000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let held = 0;
  while (held < 2) {
    if (Date.now() > deadline) throw new Error('Timed out waiting for the panel');
    await new Promise((resolve) => setTimeout(resolve, 5));
    held = condition() ? held + 1 : 0;
  }
}

async function typeSearch(panel: ReturnType<typeof startPanel>, value: string): Promise<void> {
  const searches = () => panel.toolCalls.filter((c) => c.name === 'find_scope_targets').length;
  const before = searches();
  const input = panel.byId('search') as HTMLInputElement;
  input.value = value;
  input.dispatchEvent(new panel.dom.window.Event('input'));
  if (value.trim().length >= 2) await waitFor(() => searches() > before);
  await panel.idle();
}

describe('settings panel', () => {
  it('initializes with the host before calling any tool and shows the server state', async () => {
    const panel = startPanel();
    await panel.idle();

    expect(panel.received[0]).toMatchObject({
      method: 'ui/initialize',
      params: {
        protocolVersion: '2026-01-26',
        appInfo: { name: 'gitlab-mcp-settings' },
        appCapabilities: {},
      },
    });
    const initializedAt = panel.received.findIndex(
      (m) => m.method === 'ui/notifications/initialized',
    );
    const firstCallAt = panel.received.findIndex((m) => m.method === 'tools/call');
    expect(initializedAt).toBeGreaterThan(0);
    expect(firstCallAt).toBeGreaterThan(initializedAt);
    expect(panel.byId('main').hidden).toBe(false);
    expect(panel.byId('account-scope').textContent).toBe('Everywhere you have access');
    expect(panel.byId('health-status').textContent).toBe('Connected');
    expect(panel.byId('health-tools').textContent).toBe('42');
  });

  // A preset can turn groups off that the account left on: the preview shows what the
  // chats actually have, not only the account's own choices.
  it('shows the tool groups that are off, also by the preset', async () => {
    const panel = startPanel({
      tools: {
        manage_context: () => ({
          action: 'show',
          data: { readOnly: false, presetName: 'ci', disabledToolGroups: ['wiki', 'runners'] },
        }),
      },
    });
    await panel.idle();

    expect(panel.byId('access-groups').textContent).toBe('Wiki, runners');
  });

  it('says all groups are on when none is off', async () => {
    const panel = startPanel();
    await panel.idle();

    expect(panel.byId('access-groups').textContent).toBe('All offered groups are on');
  });

  it('applies the host theme and style variables', async () => {
    const panel = startPanel({
      hostContext: {
        theme: 'dark',
        styles: { variables: { '--color-text-primary': 'rgb(1, 2, 3)', notAVariable: 'x' } },
      },
    });
    await panel.idle();

    const root = panel.document.documentElement;
    expect(root.getAttribute('data-theme')).toBe('dark');
    expect(root.style.getPropertyValue('--color-text-primary')).toBe('rgb(1, 2, 3)');
    expect(root.style.getPropertyValue('notAVariable')).toBe('');
  });

  it('follows a theme change of the host', async () => {
    const panel = startPanel({ hostContext: { theme: 'dark' } });
    await panel.idle();

    panel.hostSends({
      jsonrpc: '2.0',
      method: 'ui/notifications/host-context-changed',
      params: { theme: 'light' },
    });
    await panel.idle();

    expect(panel.document.documentElement.getAttribute('data-theme')).toBe('light');
  });

  it('explains instead of failing when the host cannot call server tools', async () => {
    const panel = startPanel({ hostCapabilities: {} });
    await panel.idle();

    expect(panel.toolCalls).toHaveLength(0);
    expect(panel.byId('main').hidden).toBe(true);
    expect(panel.byId('notice').textContent).toContain('cannot reach the GitLab server');
  });

  it('ignores messages that do not come from its host', async () => {
    const panel = startPanel();
    await panel.idle();

    panel.dom.window.dispatchEvent(
      new panel.dom.window.MessageEvent('message', {
        data: {
          jsonrpc: '2.0',
          method: 'ui/notifications/host-context-changed',
          params: { theme: 'light' },
        },
        source: panel.dom.window as never,
      }),
    );
    await panel.idle();

    expect(panel.document.documentElement.getAttribute('data-theme')).toBeNull();
  });

  // GitLab names and server messages are untrusted: they must never become markup.
  it('shows malicious names and messages as text only', async () => {
    const markup = '<img src=x onerror="window.__pwned=1">';
    const panel = startPanel({
      tools: {
        find_scope_targets: () => ({ targets: [{ type: 'group', path: 'evil', name: markup }] }),
        check_connection: () => ({ ...HEALTH, account: markup, warnings: [markup] }),
      },
    });
    await panel.idle();
    await typeSearch(panel, 'ev');

    expect(panel.document.querySelector('img')).toBeNull();
    expect(panel.byId('results').textContent).toContain(markup);
    expect(panel.byId('health-account').textContent).toBe(markup);
    expect((panel.dom.window as unknown as { __pwned?: number }).__pwned).toBeUndefined();
  });

  it('searches only from two characters on, after typing pauses', async () => {
    const panel = startPanel();
    await panel.idle();

    await typeSearch(panel, 't');
    expect(panel.toolCalls.filter((c) => c.name === 'find_scope_targets')).toHaveLength(0);

    await typeSearch(panel, 'te');
    expect(panel.toolCalls.filter((c) => c.name === 'find_scope_targets')).toEqual([
      { name: 'find_scope_targets', arguments: { query: 'te' } },
    ]);
    const options = panel.byId('results').querySelectorAll('[role="option"]');
    expect(options).toHaveLength(2);
  });

  // An older search that fails after a newer one succeeded must not clear its results or
  // show its error.
  it('ignores a superseded search that fails late', async () => {
    let failOlder: (error: Error) => void = () => {};
    const panel = startPanel({
      tools: {
        find_scope_targets: (args) =>
          args.query === 'te'
            ? new Promise((_resolve, reject) => {
                failOlder = reject;
              })
            : { targets: [{ type: 'group', path: 'team', name: 'Team' }] },
      },
    });
    await panel.idle();
    const input = panel.byId('search') as HTMLInputElement;
    input.value = 'te';
    input.dispatchEvent(new panel.dom.window.Event('input'));
    await waitFor(() => panel.toolCalls.some((c) => c.name === 'find_scope_targets'));

    // The older search is still open, so the panel is not idle: wait for the newer result.
    input.value = 'tea';
    input.dispatchEvent(new panel.dom.window.Event('input'));
    await waitFor(() => (panel.byId('results').textContent ?? '').includes('Team'));
    failOlder(new Error('search failed'));
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(panel.byId('results').textContent).toContain('Team');
    expect(panel.byId('notice').className).not.toBe('status-error');
  });

  it('says so when nothing matches', async () => {
    const panel = startPanel({ tools: { find_scope_targets: () => ({ targets: [] }) } });
    await panel.idle();

    await typeSearch(panel, 'zz');

    expect(panel.byId('results').textContent).toContain('No project or group matches');
  });

  it('selects a result with the keyboard and offers subgroups for a group', async () => {
    const panel = startPanel();
    await panel.idle();
    await typeSearch(panel, 'te');

    const first = panel.byId('result-0');
    first.dispatchEvent(new panel.dom.window.KeyboardEvent('keydown', { key: 'Enter' }));

    expect(panel.byId('result-0').getAttribute('aria-selected')).toBe('true');
    expect(panel.byId('subgroups-row').hidden).toBe(false);
    expect((panel.byId('save-scope') as HTMLButtonElement).disabled).toBe(false);
    expect(panel.byId('preview').textContent).toBe('Selected: Group team and its subgroups');
  });

  // A request carries no chat identity: the place to work is the account's setting, saved
  // with update_settings and confirmed from what the server then reports.
  it("saves the account's scope and confirms it from the server state", async () => {
    const panel = startPanel();
    await panel.idle();
    await typeSearch(panel, 'te');
    panel.byId('result-0').click();

    panel.byId('save-scope').click();
    await panel.idle();

    expect(panel.toolCalls).toContainEqual({
      name: 'update_settings',
      arguments: { set: { scope: 'team', scopeIncludeSubgroups: true } },
    });
    expect(panel.toolCalls.filter((c) => !isRead(c))).toEqual([
      {
        name: 'update_settings',
        arguments: { set: { scope: 'team', scopeIncludeSubgroups: true } },
      },
    ]);
    expect(panel.byId('notice').textContent).toBe(
      'Your chats now work in Group team and its subgroups.',
    );
    expect(panel.byId('account-scope').textContent).toBe('Group team and its subgroups');
  });

  // A search that ends, or is cleared, while a save is in flight must not re-enable the
  // save buttons: a second save could then finish out of order with the first.
  it('keeps the save buttons off until the save finishes, whatever the search does', async () => {
    const tools = defaultTools();
    let finishSave: () => void = () => {};
    let finishSearch: () => void = () => {};
    const panel = startPanel({
      tools: {
        // One set of fakes: the delayed save lands in the state the panel reads back.
        get_settings: tools.get_settings,
        manage_context: tools.manage_context,
        update_settings: (args) =>
          new Promise((resolve) => {
            finishSave = () => resolve(tools.update_settings(args));
          }),
        find_scope_targets: (args) =>
          args.query === 'tea'
            ? new Promise((resolve) => {
                finishSearch = () => resolve({ targets: [] });
              })
            : tools.find_scope_targets(args),
      },
    });
    await panel.idle();
    await typeSearch(panel, 'te');
    panel.byId('result-0').click();
    const input = panel.byId('search') as HTMLInputElement;
    input.value = 'tea';
    input.dispatchEvent(new panel.dom.window.Event('input'));
    await waitFor(() =>
      panel.toolCalls.some((c) => c.name === 'find_scope_targets' && c.arguments.query === 'tea'),
    );

    panel.byId('save-scope').click();
    await waitFor(() => panel.toolCalls.some((c) => c.name === 'update_settings'));
    finishSearch();
    await waitFor(() => (panel.byId('results').textContent ?? '').includes('No project'));
    expect((panel.byId('save-scope') as HTMLButtonElement).disabled).toBe(true);
    expect((panel.byId('work-everywhere') as HTMLButtonElement).disabled).toBe(true);

    input.value = 't';
    input.dispatchEvent(new panel.dom.window.Event('input'));
    expect((panel.byId('save-scope') as HTMLButtonElement).disabled).toBe(true);

    finishSave();
    await panel.idle();
    expect(panel.byId('notice').textContent).toBe(
      'Your chats now work in Group team and its subgroups.',
    );
  });

  // The request "succeeded" but the server holds something else: no false success.
  it('reports a change the server did not keep', async () => {
    const panel = startPanel({
      tools: { update_settings: () => ({ values: SETTINGS.values }) },
    });
    await panel.idle();
    await typeSearch(panel, 'te');
    panel.byId('result-0').click();

    panel.byId('save-scope').click();
    await panel.idle();

    expect(panel.byId('notice').textContent).toBe(
      'The server did not keep this change. Check the settings and try again.',
    );
  });

  it('saves a project scope without its subgroups choice', async () => {
    const panel = startPanel();
    await panel.idle();
    await typeSearch(panel, 'te');
    panel.byId('result-1').click();

    panel.byId('save-scope').click();
    await panel.idle();

    expect(panel.toolCalls).toContainEqual({
      name: 'update_settings',
      arguments: { set: { scope: 'team/app', scopeIncludeSubgroups: false } },
    });
    expect(panel.byId('notice').textContent).toBe('Your chats now work in Project team/app.');
  });

  // Working everywhere clears the account's scope only: its preset and read-only mode stay.
  it("clears only the account's scope when working everywhere", async () => {
    const panel = startPanel();
    await panel.idle();

    panel.byId('work-everywhere').click();
    await panel.idle();

    expect(panel.toolCalls.filter((c) => !isRead(c))).toEqual([
      { name: 'update_settings', arguments: { set: { scope: '' } } },
    ]);
    expect(panel.byId('notice').textContent).toBe('Your chats work everywhere you have access.');
  });

  // A preset's own scope is not the account's to clear: the panel says it still applies.
  it('warns when a preset still limits where the chats work', async () => {
    const tools = defaultTools();
    const panel = startPanel({
      tools: {
        manage_context: () => ({
          action: 'show',
          data: { readOnly: false, scope: { type: 'group', path: 'preset-team', detected: false } },
        }),
        update_settings: tools.update_settings,
      },
    });
    await panel.idle();

    panel.byId('work-everywhere').click();
    await panel.idle();

    expect(panel.byId('notice').textContent).toBe('A preset still limits where your chats work.');
  });

  it('cancels a selection without saving', async () => {
    const panel = startPanel();
    await panel.idle();
    await typeSearch(panel, 'te');
    panel.byId('result-0').click();

    panel.byId('cancel').click();

    expect(panel.byId('preview').textContent).toBe('Choose a project or group to work in.');
    expect(panel.toolCalls.some((c) => c.name === 'update_settings')).toBe(false);
  });

  it('tells the user to reconnect when the sign-in expired', async () => {
    const panel = startPanel({
      tools: {
        manage_context: () => {
          throw new Error('invalid_token: GitLab token refresh failed. Please re-authenticate.');
        },
      },
    });
    await panel.idle();

    expect(panel.byId('notice').textContent).toBe(
      'Your GitLab sign-in expired or was revoked. Reconnect GitLab from the app’s connection settings, then open this panel again.',
    );
  });

  it('says GitLab is unreachable and recovers with Check again', async () => {
    let down = true;
    const panel = startPanel({
      tools: {
        check_connection: () => {
          if (down) throw new Error('CONNECTION_FAILED: instance unreachable');
          return HEALTH;
        },
      },
    });
    await panel.idle();
    expect(panel.byId('health-status').textContent).toBe(
      'GitLab is not reachable right now. Your saved settings still apply; try again in a moment.',
    );

    down = false;
    panel.byId('check-again').click();
    await panel.idle();

    expect(panel.byId('health-status').textContent).toBe('Connected');
  });

  // The check answered, but GitLab did not answer its account lookup: an outage, so the
  // panel does not claim the sign-in was refused.
  it('reports an outage, not a refused sign-in, when GitLab did not answer the check', async () => {
    const panel = startPanel({
      tools: {
        check_connection: () => ({ ...HEALTH, authenticated: false, reachable: false }),
      },
    });
    await panel.idle();

    expect(panel.byId('health-status').textContent).toBe(
      'GitLab is not reachable right now. Your saved settings still apply; try again in a moment.',
    );
    expect(panel.byId('health-status').className).toBe('status-error');
  });

  it('lists warnings and recommendations as what to check', async () => {
    const panel = startPanel({
      tools: {
        check_connection: () => ({
          ...HEALTH,
          authenticated: false,
          warnings: ['Token expires today!'],
          recommendations: ['Create a new token'],
        }),
      },
    });
    await panel.idle();

    expect(panel.byId('health-status').textContent).toBe(
      'GitLab did not accept the current sign-in',
    );
    expect(panel.byId('health-advice-block').hidden).toBe(false);
    expect(
      [...panel.byId('health-advice').querySelectorAll('li')].map((li) => li.textContent),
    ).toEqual(['Token expires today!', 'Create a new token']);
  });

  it('answers a teardown request from the host', async () => {
    const panel = startPanel();
    await panel.idle();

    panel.hostSends({ jsonrpc: '2.0', id: 99, method: 'ui/resource-teardown', params: {} });
    await panel.idle();

    expect(panel.received).toContainEqual({ jsonrpc: '2.0', id: 99, result: {} });
  });

  it('reports its size to the host when it changes', async () => {
    let observed: (() => void) | undefined;
    const received: Message[] = [];
    const dom = new JSDOM(settingsPanelHtml(), {
      runScripts: 'dangerously',
      beforeParse(window) {
        Object.defineProperty(window, 'parent', {
          value: { postMessage: (m: Message) => received.push(m) },
          configurable: true,
        });
        (window as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
          constructor(callback: () => void) {
            observed = callback;
          }
          observe() {}
        };
      },
    });
    openWindows.push(dom);
    expect(dom.window.document.title).toBe('GitLab connection');
    await waitFor(() => observed !== undefined);

    observed?.();

    expect(received).toContainEqual({
      jsonrpc: '2.0',
      method: 'ui/notifications/size-changed',
      params: { height: expect.any(Number) },
    });
  });

  describe('several accounts', () => {
    // With one account there is nothing to choose: no selector, and calls name no account.
    it('shows no account choice for a single account', async () => {
      const panel = startPanel();
      await panel.idle();

      expect(panel.byId('account-row').hidden).toBe(true);
      expect(panel.toolCalls.some((c) => 'account' in c.arguments)).toBe(false);
    });

    // Each account has its own settings: every call of the panel names the one it shows,
    // the connection's own by default.
    it("configures the connection's own account first and names it in every call", async () => {
      const panel = startPanel({ tools: twoAccountTools() });
      await panel.idle();

      expect(panel.byId('account-row').hidden).toBe(false);
      const picker = panel.byId('account') as HTMLSelectElement;
      expect([...picker.options].map((o) => o.textContent)).toEqual([
        'alice @ Corporate',
        'alice @ GitLab.com',
      ]);
      expect(picker.value).toBe('own');
      const calls = panel.toolCalls.filter((c) => c.arguments.action !== 'list_accounts');
      expect(calls.map((c) => c.name).sort()).toEqual([
        'check_connection',
        'get_settings',
        'manage_context',
      ]);
      expect(calls.every((c) => c.arguments.account === 'own')).toBe(true);
      expect(panel.byId('health-account').textContent).toBe('user-of-own');
    });

    // Switching shows and changes the other account only: its scope, its search, its check.
    it('switches to another account and saves its scope, not the first one', async () => {
      const panel = startPanel({ tools: twoAccountTools() });
      await panel.idle();
      await typeSearch(panel, 'te');
      panel.byId('result-0').click();

      const picker = panel.byId('account') as HTMLSelectElement;
      picker.value = 'hobby';
      picker.dispatchEvent(new panel.dom.window.Event('change'));
      await panel.idle();

      // The selection and results of the previous account are gone.
      expect((panel.byId('search') as HTMLInputElement).value).toBe('');
      expect(panel.byId('results').childNodes).toHaveLength(0);
      expect((panel.byId('save-scope') as HTMLButtonElement).disabled).toBe(true);
      expect(panel.byId('health-account').textContent).toBe('user-of-hobby');

      await typeSearch(panel, 'te');
      panel.byId('result-1').click();
      panel.byId('save-scope').click();
      await panel.idle();

      expect(panel.toolCalls.filter((c) => !isRead(c))).toEqual([
        {
          name: 'update_settings',
          arguments: { set: { scope: 'team/app', scopeIncludeSubgroups: false }, account: 'hobby' },
        },
      ]);
      expect(panel.toolCalls).toContainEqual({
        name: 'find_scope_targets',
        arguments: { query: 'te', account: 'hobby' },
      });
      expect(panel.byId('account-scope').textContent).toBe('Project team/app');

      // The first account kept its own settings.
      picker.value = 'own';
      picker.dispatchEvent(new panel.dom.window.Event('change'));
      await panel.idle();
      expect(panel.byId('account-scope').textContent).toBe('Everywhere you have access');
    });

    // A panel opened for a named account starts on it.
    it('starts on the account the panel was opened for', async () => {
      const panel = startPanel({ tools: twoAccountTools() });
      panel.hostSends({
        jsonrpc: '2.0',
        method: 'ui/notifications/tool-input',
        params: { arguments: { account: 'hobby' } },
      });
      await panel.idle();

      expect((panel.byId('account') as HTMLSelectElement).value).toBe('hobby');
      const calls = panel.toolCalls.filter((c) => c.arguments.action !== 'list_accounts');
      expect(calls.every((c) => c.arguments.account === 'hobby')).toBe(true);
    });

    // The host may send the call's arguments after the panel loaded.
    it('moves to the account named after the panel loaded', async () => {
      const panel = startPanel({ tools: twoAccountTools() });
      await panel.idle();

      panel.hostSends({
        jsonrpc: '2.0',
        method: 'ui/notifications/tool-input',
        params: { arguments: { account: 'hobby' } },
      });
      await panel.idle();

      expect((panel.byId('account') as HTMLSelectElement).value).toBe('hobby');
      expect(panel.byId('health-account').textContent).toBe('user-of-hobby');
    });

    // A name the connection does not have changes nothing.
    it('ignores an account the connection does not have', async () => {
      const panel = startPanel({ tools: twoAccountTools() });
      panel.hostSends({
        jsonrpc: '2.0',
        method: 'ui/notifications/tool-input',
        params: { arguments: { account: 'gone' } },
      });
      await panel.idle();

      expect((panel.byId('account') as HTMLSelectElement).value).toBe('own');
      expect(panel.toolCalls.some((c) => c.arguments.account === 'gone')).toBe(false);
    });

    // A slow answer for the account left behind must not overwrite the one now shown.
    it('drops a late answer for the previous account', async () => {
      const tools = twoAccountTools();
      let finishOwnCheck: () => void = () => {};
      const panel = startPanel({
        tools: {
          ...tools,
          check_connection: (args) =>
            args.account === 'own'
              ? new Promise((resolve) => {
                  finishOwnCheck = () => resolve(tools.check_connection(args));
                })
              : tools.check_connection(args),
        },
      });
      await waitFor(() =>
        panel.toolCalls.some((c) => c.name === 'check_connection' && c.arguments.account === 'own'),
      );

      const picker = panel.byId('account') as HTMLSelectElement;
      picker.value = 'hobby';
      picker.dispatchEvent(new panel.dom.window.Event('change'));
      await waitFor(() => panel.byId('health-account').textContent === 'user-of-hobby');
      finishOwnCheck();
      await panel.idle();

      expect(panel.byId('health-account').textContent).toBe('user-of-hobby');
    });

    // Without the account list the panel still configures the connection's own account.
    it('works on the own account when the accounts cannot be listed', async () => {
      const tools = defaultTools();
      const panel = startPanel({
        tools: {
          manage_context: (args) => {
            if (args.action === 'list_accounts') throw new Error('database down');
            return tools.manage_context(args);
          },
        },
      });
      await panel.idle();

      expect(panel.byId('account-row').hidden).toBe(true);
      expect(panel.byId('account-scope').textContent).toBe('Everywhere you have access');
      expect(panel.byId('notice').textContent).toBe('');
    });

    // Until the account is chosen a change would land on the connection's own account,
    // whichever account the panel was opened for: nothing can be changed before that.
    it('allows no change before the account is chosen', async () => {
      const tools = twoAccountTools();
      let answerAccounts: () => void = () => {};
      const panel = startPanel({
        tools: {
          ...tools,
          manage_context: (args) =>
            args.action === 'list_accounts'
              ? new Promise((resolve) => {
                  answerAccounts = () => resolve(tools.manage_context(args));
                })
              : tools.manage_context(args),
        },
      });
      panel.hostSends({
        jsonrpc: '2.0',
        method: 'ui/notifications/tool-input',
        params: { arguments: { account: 'hobby' } },
      });
      await waitFor(() => panel.toolCalls.some((c) => c.arguments.action === 'list_accounts'));

      expect((panel.byId('work-everywhere') as HTMLButtonElement).disabled).toBe(true);
      panel.byId('work-everywhere').click();
      expect(panel.toolCalls.some((c) => c.name === 'update_settings')).toBe(false);

      answerAccounts();
      await panel.idle();
      expect((panel.byId('work-everywhere') as HTMLButtonElement).disabled).toBe(false);
      panel.byId('work-everywhere').click();
      await panel.idle();
      expect(panel.toolCalls.filter((c) => !isRead(c))).toEqual([
        { name: 'update_settings', arguments: { set: { scope: '' }, account: 'hobby' } },
      ]);
    });

    // A search made before the account is chosen ran on the connection's own account: its
    // results are dropped once the account is chosen, so none of them is saved to another.
    it('drops a search made before the account was chosen', async () => {
      const tools = twoAccountTools();
      let answerAccounts: () => void = () => {};
      const panel = startPanel({
        tools: {
          ...tools,
          find_scope_targets: (args) => tools.find_scope_targets({ ...args, account: 'own' }),
          manage_context: (args) =>
            args.action === 'list_accounts'
              ? new Promise((resolve) => {
                  answerAccounts = () => resolve(tools.manage_context(args));
                })
              : tools.manage_context(args),
        },
      });
      panel.hostSends({
        jsonrpc: '2.0',
        method: 'ui/notifications/tool-input',
        params: { arguments: { account: 'hobby' } },
      });
      await waitFor(() => panel.toolCalls.some((c) => c.arguments.action === 'list_accounts'));
      const input = panel.byId('search') as HTMLInputElement;
      input.value = 'te';
      input.dispatchEvent(new panel.dom.window.Event('input'));
      await waitFor(() => (panel.byId('results').textContent ?? '').includes('Team'));

      answerAccounts();
      await panel.idle();

      expect((panel.byId('account') as HTMLSelectElement).value).toBe('hobby');
      expect(input.value).toBe('');
      expect(panel.byId('results').childNodes).toHaveLength(0);
      expect((panel.byId('save-scope') as HTMLButtonElement).disabled).toBe(true);
    });

    // A panel opened for an account it cannot resolve must not change another one instead.
    it('allows no change when the requested account cannot be resolved', async () => {
      const tools = twoAccountTools();
      const panel = startPanel({
        tools: {
          ...tools,
          manage_context: (args) => {
            if (args.action === 'list_accounts') throw new Error('database down');
            return tools.manage_context(args);
          },
        },
      });
      panel.hostSends({
        jsonrpc: '2.0',
        method: 'ui/notifications/tool-input',
        params: { arguments: { account: 'hobby' } },
      });
      await panel.idle();

      expect((panel.byId('work-everywhere') as HTMLButtonElement).disabled).toBe(true);
      panel.byId('work-everywhere').click();
      await panel.idle();
      expect(panel.toolCalls.some((c) => c.name === 'update_settings')).toBe(false);
      expect(panel.byId('notice').className).toBe('status-error');
      expect(panel.byId('notice').textContent).toContain('could not be listed');
    });

    // A request that arrives while a change is being saved is applied once the save ends.
    it('moves to an account requested during a save once the save ends', async () => {
      const tools = twoAccountTools();
      let finishSave: () => void = () => {};
      const panel = startPanel({
        tools: {
          ...tools,
          update_settings: (args) =>
            new Promise((resolve) => {
              finishSave = () => resolve(tools.update_settings(args));
            }),
        },
      });
      await panel.idle();
      panel.byId('work-everywhere').click();
      await waitFor(() => panel.toolCalls.some((c) => c.name === 'update_settings'));

      panel.hostSends({
        jsonrpc: '2.0',
        method: 'ui/notifications/tool-input',
        params: { arguments: { account: 'hobby' } },
      });
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect((panel.byId('account') as HTMLSelectElement).value).toBe('own');

      finishSave();
      await panel.idle();
      expect((panel.byId('account') as HTMLSelectElement).value).toBe('hobby');
      expect(panel.byId('health-account').textContent).toBe('user-of-hobby');
    });
  });

  it('labels its controls for assistive technology', () => {
    const { document } = startPanel();

    expect(document.querySelector('label[for="search"]')?.textContent).toBe(
      'Find a project or group',
    );
    expect(document.getElementById('results')?.getAttribute('role')).toBe('listbox');
    expect(document.getElementById('notice')?.getAttribute('aria-live')).toBe('polite');
    for (const button of document.querySelectorAll('button')) {
      expect(button.getAttribute('type')).toBe('button');
      expect(button.textContent?.trim()).not.toBe('');
    }
  });
});
