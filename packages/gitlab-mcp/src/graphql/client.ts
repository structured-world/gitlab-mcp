import { ExecutionResult, print } from 'graphql';
import { TypedDocumentNode } from '@graphql-typed-document-node/core';
import { DEFAULT_HEADERS } from '../http-client';
import { enhancedFetch } from '../utils/fetch';
import type { SchemaFieldIndex } from '../services/SchemaIntrospector';
import { prepareDocument } from './prepare-document';
import { readBoundedJson } from '../utils/bounded-json';

export interface GraphQLClientOptions {
  endpoint: string;
  headers?: Record<string, string>;
}

/**
 * GraphQL errors in an answer, with the data that came alongside them. Data with a
 * mutation payload means the mutation ran; no data means the request was not executed.
 */
export class GraphQLResponseError extends Error {
  constructor(
    readonly messages: string[],
    readonly data: Record<string, unknown> | null | undefined,
  ) {
    super(`GraphQL errors: ${messages.join(', ')}`);
    this.name = 'GraphQLResponseError';
  }
}

/** The GraphQL endpoint answered with an HTTP failure; `status` tells denial from outage. */
export class GraphQLHttpError extends Error {
  constructor(
    readonly status: number,
    statusText: string,
  ) {
    super(`GraphQL request failed: ${status} ${statusText}`);
    this.name = 'GraphQLHttpError';
  }
}

export class GraphQLClient {
  private _endpoint: string;
  private defaultHeaders: Record<string, string>;
  private schemaIndexProvider: () => SchemaFieldIndex | undefined = () => undefined;

  constructor(endpoint: string, options?: { headers?: Record<string, string> }) {
    this._endpoint = endpoint;
    this.defaultHeaders = options?.headers ?? {};
  }

  /**
   * Source of the instance schema used to adapt each document before sending it
   * (see prepareDocument). Read per request, so it sees introspection results
   * that arrive after the client was created.
   */
  public setSchemaIndexProvider(provider: () => SchemaFieldIndex | undefined): void {
    this.schemaIndexProvider = provider;
  }

  public get endpoint(): string {
    return this._endpoint;
  }

  /**
   * Update the GraphQL endpoint.
   *
   * @deprecated Since multi-instance support (v1.x), prefer using per-instance
   * clients via InstanceConnectionPool.getGraphQLClient() instead of mutating
   * a shared client. This avoids race conditions in concurrent async scenarios.
   * Kept for backward compatibility with legacy single-instance usage.
   */
  public setEndpoint(endpoint: string): void {
    this._endpoint = endpoint;
  }

  async request<TResult = unknown, TVariables = Record<string, unknown>>(
    document: TypedDocumentNode<TResult, TVariables>,
    variables?: TVariables,
    requestHeaders?: Record<string, string>,
    responseByteLimit?: number,
  ): Promise<TResult> {
    const prepared = prepareDocument(document, this.schemaIndexProvider());
    const query = print(prepared.document);
    const sentVariables = Object.fromEntries(
      Object.entries((variables ?? {}) as Record<string, unknown>).filter(([name]) =>
        prepared.variableNames.has(name),
      ),
    );

    // Prepare headers with authentication (enhancedFetch handles cookies automatically)
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...DEFAULT_HEADERS,
      ...this.defaultHeaders,
      ...requestHeaders,
    };

    const response = await enhancedFetch(this.endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        query,
        variables: sentVariables,
      }),
    });

    if (!response.ok) {
      throw new GraphQLHttpError(response.status, response.statusText);
    }

    const result = (
      responseByteLimit === undefined
        ? await response.json()
        : await readBoundedJson(response, responseByteLimit)
    ) as ExecutionResult<TResult>;

    if (result.errors) {
      throw new GraphQLResponseError(
        result.errors.map((e) => e.message),
        result.data as Record<string, unknown> | null | undefined,
      );
    }

    if (!result.data) {
      throw new Error('GraphQL request returned no data');
    }

    return result.data;
  }

  setHeaders(headers: Record<string, string>): void {
    this.defaultHeaders = { ...this.defaultHeaders, ...headers };
  }

  setAuthToken(token: string): void {
    this.setHeaders({ Authorization: `Bearer ${token}` });
  }
}
