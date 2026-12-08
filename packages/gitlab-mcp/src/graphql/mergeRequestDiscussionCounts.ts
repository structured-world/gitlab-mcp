import { gql } from 'graphql-tag';
import { TypedDocumentNode } from '@graphql-typed-document-node/core';

/**
 * Resolvable and resolved user discussions of one merge request, counted by GitLab.
 *
 * `Query.mergeRequest(id:)` exists at GitLab 16.0; both counts were added in 17.7 and are
 * absent at v17.6.0-ee:
 * https://gitlab.com/gitlab-org/gitlab/-/blob/v17.7.0-ee/app/graphql/types/merge_request_type.rb
 */
export const MERGE_REQUEST_DISCUSSION_COUNTS: TypedDocumentNode<
  MergeRequestDiscussionCountsResult,
  { id: string }
> = gql`
  query mergeRequestDiscussionCounts($id: MergeRequestID!) {
    mergeRequest(id: $id) {
      resolvableDiscussionsCount
      resolvedDiscussionsCount
    }
  }
`;

export interface MergeRequestDiscussionCountsResult {
  mergeRequest: {
    resolvableDiscussionsCount: number | null;
    resolvedDiscussionsCount: number | null;
  } | null;
}
