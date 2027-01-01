/**
 * Session Storage Factory
 *
 * Creates and configures the appropriate storage backend based on configuration.
 */

import { SessionStorageBackend, StorageConfig } from './types';
import { MemoryStorageBackend } from './memory';
import { FileStorageBackend } from './file';
import { logInfo } from '../../logger';

/**
 * Create a storage backend based on configuration
 *
 * Configuration can come from:
 * 1. Explicit StorageConfig object
 * 2. Environment variables
 *
 * Environment variables:
 * - OAUTH_STORAGE_TYPE: "memory" | "file" (default: "memory")
 * - OAUTH_STORAGE_FILE_PATH: Path for file storage (default: ./data/oauth-sessions.json)
 */
export function createStorageBackend(config?: StorageConfig): SessionStorageBackend {
  return getStorageType(config) === 'file' ? createFileBackend(config) : createMemoryBackend();
}

/**
 * The configured storage type. An unsupported value is refused: falling back to memory
 * would drop every session at the next restart without anyone noticing.
 */
function getEnvStorageType(): StorageConfig['type'] {
  const type = process.env.OAUTH_STORAGE_TYPE?.toLowerCase();
  if (!type || type === 'memory') return 'memory';
  if (type === 'file') return 'file';
  throw new Error(
    `OAUTH_STORAGE_TYPE "${type}" is not supported. Use "file" to keep sessions across restarts, or "memory"`,
  );
}

function createMemoryBackend(): MemoryStorageBackend {
  logInfo('Using in-memory session storage (sessions will be lost on restart)');
  return new MemoryStorageBackend();
}

function createFileBackend(config?: StorageConfig): FileStorageBackend {
  const filePath =
    config?.file?.path ?? process.env.OAUTH_STORAGE_FILE_PATH ?? './data/oauth-sessions.json';

  const saveInterval =
    config?.file?.saveInterval ?? parseInt(process.env.OAUTH_STORAGE_SAVE_INTERVAL ?? '30000', 10);

  logInfo('Using file-based session storage', { filePath, saveInterval });

  return new FileStorageBackend({
    filePath,
    saveInterval,
  });
}

/**
 * Get storage type from environment or config
 */
export function getStorageType(config?: StorageConfig): StorageConfig['type'] {
  return config?.type ?? getEnvStorageType();
}

/**
 * Validate storage configuration
 */
export function validateStorageConfig(config?: StorageConfig): string[] {
  let type: StorageConfig['type'];
  try {
    type = getStorageType(config);
  } catch (error: unknown) {
    return [error instanceof Error ? error.message : String(error)];
  }

  // File path is optional - defaults to ./data/oauth-sessions.json
  const filePath = config?.file?.path ?? process.env.OAUTH_STORAGE_FILE_PATH;
  return type === 'file' && filePath?.includes('..')
    ? ["File storage path must not contain '..'"]
    : [];
}
