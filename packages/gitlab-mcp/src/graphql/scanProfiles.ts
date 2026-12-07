import { gql } from 'graphql-tag';
import { TypedDocumentNode } from '@graphql-typed-document-node/core';

/**
 * GraphQL documents for security scan profiles (Ultimate, licensed feature
 * `security_scan_profiles`). `Project.securityScanProfiles` (18.7),
 * `Group.availableSecurityScanProfiles` (18.8) and the `securityScanProfileAttach` /
 * `securityScanProfileDetach` mutations (18.9) are experiments; the attach mutation took
 * `mode` later, and without it only adds a profile.
 */

const PROFILE_FIELDS = `
  id
  name
  scanType
  gitlabRecommended
`;

export interface ScanProfileNode {
  /** A default profile not yet stored has its preset key as ID, e.g. `.../ScanProfile/sast`. */
  id: string | null;
  name: string;
  scanType: string;
  gitlabRecommended: boolean;
}

export interface ScanProfileStateResult {
  project: { id: string; fullPath: string; securityScanProfiles: ScanProfileNode[] | null } | null;
  group: { availableSecurityScanProfiles: ScanProfileNode[] | null } | null;
}

/** The project's attached profiles and those its top-level group offers. */
export const SCAN_PROFILE_STATE: TypedDocumentNode<
  ScanProfileStateResult,
  { project: string; group: string }
> = gql`
  query ScanProfileState($project: ID!, $group: ID!) {
    project(fullPath: $project) {
      id
      fullPath
      securityScanProfiles { ${PROFILE_FIELDS} }
    }
    group(fullPath: $group) {
      availableSecurityScanProfiles { ${PROFILE_FIELDS} }
    }
  }
`;

export interface ProjectScanProfilesResult {
  project: { securityScanProfiles: ScanProfileNode[] | null } | null;
}

export const PROJECT_SCAN_PROFILES: TypedDocumentNode<
  ProjectScanProfilesResult,
  { project: string }
> = gql`
  query ProjectScanProfiles($project: ID!) {
    project(fullPath: $project) {
      securityScanProfiles { ${PROFILE_FIELDS} }
    }
  }
`;

export interface ScanProfileMutationResult {
  securityScanProfileAttach?: { errors: string[] } | null;
  securityScanProfileDetach?: { errors: string[] } | null;
}

export const ATTACH_SCAN_PROFILE: TypedDocumentNode<
  ScanProfileMutationResult,
  { profile: string; project: string; mode: 'APPEND' | 'SET' }
> = gql`
  mutation AttachScanProfile(
    $profile: SecurityScanProfileID!
    $project: ProjectID!
    $mode: SecurityScanProfileAttachMode
  ) {
    securityScanProfileAttach(
      input: { securityScanProfileId: $profile, projectIds: [$project], mode: $mode }
    ) {
      errors
    }
  }
`;

/** For schemas whose attach takes no mode: it then only adds the profile. */
export const ATTACH_SCAN_PROFILE_WITHOUT_MODE: TypedDocumentNode<
  ScanProfileMutationResult,
  { profile: string; project: string }
> = gql`
  mutation AttachScanProfileWithoutMode($profile: SecurityScanProfileID!, $project: ProjectID!) {
    securityScanProfileAttach(input: { securityScanProfileId: $profile, projectIds: [$project] }) {
      errors
    }
  }
`;

export const DETACH_SCAN_PROFILE: TypedDocumentNode<
  ScanProfileMutationResult,
  { profile: string; project: string }
> = gql`
  mutation DetachScanProfile($profile: SecurityScanProfileID!, $project: ProjectID!) {
    securityScanProfileDetach(input: { securityScanProfileId: $profile, projectIds: [$project] }) {
      errors
    }
  }
`;
