/**
 * Unit tests for server-setup flow
 */

import * as p from '@clack/prompts';

jest.mock('@clack/prompts', () => ({
  confirm: jest.fn(),
  text: jest.fn(),
  spinner: jest.fn(() => ({
    start: jest.fn(),
    stop: jest.fn(),
  })),
  log: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    success: jest.fn(),
  },
  note: jest.fn(),
  isCancel: jest.fn().mockReturnValue(false),
  CANCEL_SYMBOL: Symbol('clack:cancel'),
}));

jest.mock('../../../../../src/cli/docker/docker-utils', () => ({
  initDockerConfig: jest.fn(),
  startContainer: jest.fn().mockReturnValue({ success: true }),
}));

jest.mock('../../../../../src/cli/docker/container-runtime', () => ({
  getContainerRuntime: jest.fn().mockReturnValue({
    runtime: 'docker',
    runtimeCmd: 'docker',
    runtimeAvailable: true,
    composeCmd: ['docker', 'compose'],
    runtimeVersion: '24.0.7',
  }),
}));

jest.mock('../../../../../src/cli/docker/types', () => ({
  DEFAULT_DOCKER_CONFIG: { port: 3333, image: 'ghcr.io/structured-world/gitlab-mcp:latest' },
}));

jest.mock('../../../../../src/cli/setup/flows/tool-selection', () => ({
  runToolSelectionFlow: jest
    .fn()
    .mockResolvedValue({ mode: 'preset', preset: 'developer', enabledCategories: ['core'] }),
  applyManualCategories: jest.fn(),
}));

import { runServerSetupFlow } from '../../../../../src/cli/setup/flows/server-setup';
import { DiscoveryResult } from '../../../../../src/cli/setup/types';
import { initDockerConfig, startContainer } from '../../../../../src/cli/docker/docker-utils';
import {
  runToolSelectionFlow,
  applyManualCategories,
} from '../../../../../src/cli/setup/flows/tool-selection';

const mockConfirm = p.confirm as jest.MockedFunction<typeof p.confirm>;
const mockText = p.text as jest.MockedFunction<typeof p.text>;
const mockIsCancel = p.isCancel as jest.MockedFunction<typeof p.isCancel>;

const dockerReadyDiscovery: DiscoveryResult = {
  clients: { detected: [], configured: [], unconfigured: [] },
  docker: { dockerInstalled: true, dockerRunning: true, composeInstalled: true, instances: [] },
  summary: {
    hasExistingSetup: false,
    clientCount: 0,
    configuredCount: 0,
    dockerRunning: true,
    containerExists: false,
  },
};

describe('flows/server-setup', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockIsCancel.mockReturnValue(false);
  });

  it('should fail when Docker is not installed', async () => {
    const discovery: DiscoveryResult = {
      ...dockerReadyDiscovery,
      docker: { ...dockerReadyDiscovery.docker, dockerInstalled: false },
    };

    const result = await runServerSetupFlow(discovery);

    expect(result.success).toBe(false);
    expect(result.error).toBe('Container runtime not installed');
  });

  it('should fail when Docker Compose is not installed', async () => {
    const discovery: DiscoveryResult = {
      ...dockerReadyDiscovery,
      docker: { ...dockerReadyDiscovery.docker, composeInstalled: false },
    };

    const result = await runServerSetupFlow(discovery);

    expect(result.success).toBe(false);
    expect(result.error).toBe('Compose tool not installed');
  });

  it('should return cancelled when port is cancelled', async () => {
    mockText.mockResolvedValueOnce(p.CANCEL_SYMBOL);
    mockIsCancel.mockReturnValueOnce(true);

    const result = await runServerSetupFlow(dockerReadyDiscovery);

    expect(result.success).toBe(false);
    expect(result.error).toBe('Cancelled');
  });

  it('should return cancelled when OAuth confirm is cancelled', async () => {
    mockText.mockResolvedValueOnce('3333');
    mockConfirm.mockResolvedValueOnce(p.CANCEL_SYMBOL);
    mockIsCancel
      .mockReturnValueOnce(false) // port
      .mockReturnValueOnce(true); // oauth cancel

    const result = await runServerSetupFlow(dockerReadyDiscovery);

    expect(result.success).toBe(false);
    expect(result.error).toBe('Cancelled');
  });

  it('should return cancelled when tool selection returns null', async () => {
    mockText.mockResolvedValueOnce('3333');
    mockConfirm.mockResolvedValueOnce(false); // no oauth
    (runToolSelectionFlow as jest.Mock).mockResolvedValueOnce(null);

    const result = await runServerSetupFlow(dockerReadyDiscovery);

    expect(result.success).toBe(false);
    expect(result.error).toBe('Cancelled');
  });

  it('should complete setup without OAuth', async () => {
    mockText.mockResolvedValueOnce('3333');
    mockConfirm
      .mockResolvedValueOnce(false) // no oauth
      .mockResolvedValueOnce(true); // start now

    const result = await runServerSetupFlow(dockerReadyDiscovery);

    expect(initDockerConfig).toHaveBeenCalled();
    expect(startContainer).toHaveBeenCalled();
    expect(result.success).toBe(true);
    expect(result.dockerConfig!.port).toBe(3333);
  });

  it('should apply tool config env to Docker config', async () => {
    mockText.mockResolvedValueOnce('4000');
    mockConfirm
      .mockResolvedValueOnce(false) // no oauth
      .mockResolvedValueOnce(false); // don't start

    await runServerSetupFlow(dockerReadyDiscovery);

    const configArg = (initDockerConfig as jest.Mock).mock.calls[0][0];
    expect(configArg.environment.GITLAB_PROFILE).toBe('developer');
  });

  it('should handle initDockerConfig error', async () => {
    mockText.mockResolvedValueOnce('3333');
    mockConfirm.mockResolvedValueOnce(false);
    (initDockerConfig as jest.Mock).mockImplementationOnce(() => {
      throw new Error('Permission denied');
    });

    const result = await runServerSetupFlow(dockerReadyDiscovery);

    expect(result.success).toBe(false);
    expect(result.error).toBe('Permission denied');
  });

  it('should handle container start failure', async () => {
    mockText.mockResolvedValueOnce('3333');
    mockConfirm.mockResolvedValueOnce(false).mockResolvedValueOnce(true); // start now
    (startContainer as jest.Mock).mockReturnValueOnce({ success: false, error: 'Port in use' });

    const result = await runServerSetupFlow(dockerReadyDiscovery);

    expect(result.success).toBe(true); // Setup still successful, container just didn't start
    expect(p.log.error).toHaveBeenCalledWith('Port in use');
  });

  it('should apply advanced envOverrides to Docker config', async () => {
    (runToolSelectionFlow as jest.Mock).mockResolvedValueOnce({
      mode: 'advanced',
      envOverrides: { LOG_LEVEL: 'debug', GITLAB_READ_ONLY_MODE: 'true' },
    });
    mockText.mockResolvedValueOnce('3333');
    mockConfirm
      .mockResolvedValueOnce(false) // no oauth
      .mockResolvedValueOnce(false); // don't start

    await runServerSetupFlow(dockerReadyDiscovery);

    const configArg = (initDockerConfig as jest.Mock).mock.calls[0][0];
    expect(configArg.environment.LOG_LEVEL).toBe('debug');
    expect(configArg.environment.GITLAB_READ_ONLY_MODE).toBe('true');
  });

  it('should apply manual categories to Docker config', async () => {
    (runToolSelectionFlow as jest.Mock).mockResolvedValueOnce({
      mode: 'manual',
      enabledCategories: ['merge-requests'],
    });
    mockText.mockResolvedValueOnce('3333');
    mockConfirm
      .mockResolvedValueOnce(false) // no oauth
      .mockResolvedValueOnce(false); // don't start

    await runServerSetupFlow(dockerReadyDiscovery);

    expect(applyManualCategories).toHaveBeenCalledWith(['merge-requests'], expect.any(Object));
  });

  it('should validate port number', async () => {
    // Provide valid port after validation would reject invalid
    mockText.mockResolvedValueOnce('3333');
    mockConfirm.mockResolvedValueOnce(false).mockResolvedValueOnce(false);

    await runServerSetupFlow(dockerReadyDiscovery);

    // Verify text was called with validate function
    const textCall = (mockText.mock.calls[0] as unknown[])[0] as {
      validate: (v: string) => string | undefined;
    };
    expect(textCall.validate('0')).toBe('Port must be between 1 and 65535');
    expect(textCall.validate('99999')).toBe('Port must be between 1 and 65535');
    expect(textCall.validate('abc')).toBe('Port must be between 1 and 65535');
    expect(textCall.validate('3333')).toBeUndefined();
  });

  // The issuer is the URL clients reach and the base of the GitLab callback: a silent
  // localhost value made every remote sign-in fail until the file was edited by hand.
  it('asks for the public URL clients connect to and passes it on', async () => {
    mockText
      .mockResolvedValueOnce('3333') // port
      .mockResolvedValueOnce('https://mcp.example.com'); // public URL
    mockConfirm
      .mockResolvedValueOnce(true) // enable oauth
      .mockResolvedValueOnce(false); // don't start

    const result = await runServerSetupFlow(dockerReadyDiscovery);

    expect(result.success).toBe(true);
    const issuerPrompt = (mockText.mock.calls[1] as unknown[])[0] as {
      initialValue: string;
      validate: (v: string) => string | undefined;
    };
    expect(issuerPrompt.initialValue).toBe('http://localhost:3333');
    expect(issuerPrompt.validate('https://mcp.example.com')).toBeUndefined();
    expect(issuerPrompt.validate('http://localhost:3333')).toBeUndefined();
    expect(issuerPrompt.validate('http://mcp.example.com')).toBe(
      'OAUTH_ISSUER must use https (http is allowed only for localhost)',
    );
    expect(issuerPrompt.validate('not a url')).toBe('OAUTH_ISSUER must be an absolute URL');
    // The prompt passes no value for a cleared field: refused like an empty URL.
    expect(issuerPrompt.validate(undefined as unknown as string)).toBe(
      'OAUTH_ISSUER must be an absolute URL',
    );
    const configArg = (initDockerConfig as jest.Mock).mock.calls[0][0];
    expect(configArg.oauthEnabled).toBe(true);
    expect(configArg.oauthSessionSecret).toEqual(expect.any(String));
    expect(configArg.oauthIssuer).toBe('https://mcp.example.com');
  });

  it('should return cancelled when the public URL is cancelled', async () => {
    mockText.mockResolvedValueOnce('3333').mockResolvedValueOnce(p.CANCEL_SYMBOL);
    mockConfirm.mockResolvedValueOnce(true); // enable oauth
    mockIsCancel
      .mockReturnValueOnce(false) // port
      .mockReturnValueOnce(false) // oauth
      .mockReturnValueOnce(true); // public URL cancel

    const result = await runServerSetupFlow(dockerReadyDiscovery);

    expect(result.success).toBe(false);
    expect(result.error).toBe('Cancelled');
    expect(initDockerConfig).not.toHaveBeenCalled();
  });
});
