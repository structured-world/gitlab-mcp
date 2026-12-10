# Changelog

## [14.0.0](https://github.com/structured-world/gitlab-mcp/compare/gitlab-mcp-db-v13.8.0...gitlab-mcp-db-v14.0.0) (2026-12-10)


### ⚠ BREAKING CHANGES

* **security:** USE_VULNERABILITIES is replaced by USE_SECURITY and the preset feature key vulnerabilities by security; the old names are refused.
* **context:** the HTTP+SSE endpoints GET /sse and POST /messages are removed; clients connect over Streamable HTTP at /mcp.

### Features

* **ci:** inventory pipeline artifacts and downstream targets ([#837](https://github.com/structured-world/gitlab-mcp/issues/837)) ([b65b855](https://github.com/structured-world/gitlab-mcp/commit/b65b855dc6d6ee695449090f5b9eac483127b017))
* **context:** serve MCP 2026-07-28 over HTTP with account-level context ([#820](https://github.com/structured-world/gitlab-mcp/issues/820)) ([f227608](https://github.com/structured-world/gitlab-mcp/commit/f2276081ebbd96c1cb2c8c655337b9514ca8cba4))
* **core:** read user contribution events and commit comments ([#827](https://github.com/structured-world/gitlab-mcp/issues/827)) ([4dbe9e8](https://github.com/structured-world/gitlab-mcp/commit/4dbe9e8991579625c825f94da6a7e7450af8acb3))
* **files:** commit exact-fragment edits of several files at once ([#825](https://github.com/structured-world/gitlab-mcp/issues/825)) ([804bb59](https://github.com/structured-world/gitlab-mcp/commit/804bb59e1b250dde4bd735437a9c60615a66a6cb))
* **projects:** create projects from explicit GitLab templates ([#839](https://github.com/structured-world/gitlab-mcp/issues/839)) ([fe11f1d](https://github.com/structured-world/gitlab-mcp/commit/fe11f1df475d4b61d12295d26665cbe1575b9c62))
* **search:** add semantic code search and work_items scope ([#824](https://github.com/structured-world/gitlab-mcp/issues/824)) ([0d17d5a](https://github.com/structured-world/gitlab-mcp/commit/0d17d5a7fefe562214d818cdbbf414f51d9d7755))
* **security:** attach a GitLab scan profile to one project ([#828](https://github.com/structured-world/gitlab-mcp/issues/828)) ([4f24a0b](https://github.com/structured-world/gitlab-mcp/commit/4f24a0b04581f455ecf893d6f68ce37a366098bd))
* **security:** override severity, create linked issues ([#831](https://github.com/structured-world/gitlab-mcp/issues/831)) ([7a6d28f](https://github.com/structured-world/gitlab-mcp/commit/7a6d28f835900f8c79180a7f1a558074d32de4b0))
* **workitems:** comment on, reply to and resolve work item threads ([#826](https://github.com/structured-world/gitlab-mcp/issues/826)) ([02e6337](https://github.com/structured-world/gitlab-mcp/commit/02e6337694ac18985f940f1b4e8a33a52159a0d7))
* **workitems:** edit description fragments, list related MRs ([#829](https://github.com/structured-world/gitlab-mcp/issues/829)) ([7d3a8d5](https://github.com/structured-world/gitlab-mcp/commit/7d3a8d5f645bb9bae004529118b50b17cc5b0d15))


### Bug Fixes

* **deps:** update minor-and-patch dependencies with jmespath 1.6.0 ([#816](https://github.com/structured-world/gitlab-mcp/issues/816)) ([b922753](https://github.com/structured-world/gitlab-mcp/commit/b922753c8e996515dc9cd402039d067ff2cd96fc))


### Dependencies

* The following workspace dependencies were updated
  * devDependencies
    * @structured-world/gitlab-mcp bumped to 14.0.0

## [13.8.0](https://github.com/structured-world/gitlab-mcp/compare/gitlab-mcp-db-v13.7.0...gitlab-mcp-db-v13.8.0) (2026-11-30)


### Features

* **ci:** inspect pipeline schedules and rename pipelines ([#811](https://github.com/structured-world/gitlab-mcp/issues/811)) ([d7a8e93](https://github.com/structured-world/gitlab-mcp/commit/d7a8e93f827e3ddc47b9652b9a4eef20da3940cb))


### Dependencies

* The following workspace dependencies were updated
  * devDependencies
    * @structured-world/gitlab-mcp bumped to 13.8.0

## [13.7.0](https://github.com/structured-world/gitlab-mcp/compare/gitlab-mcp-db-v13.6.0...gitlab-mcp-db-v13.7.0) (2026-11-29)


### Features

* **mrs:** post a batch review anchored to the reviewed head ([#805](https://github.com/structured-world/gitlab-mcp/issues/805)) ([6fe5b5a](https://github.com/structured-world/gitlab-mcp/commit/6fe5b5ab80f407592b4f3d157a6cf25646f67c60)), closes [#785](https://github.com/structured-world/gitlab-mcp/issues/785)
* **workitems:** filter lists on the server and list types ([#802](https://github.com/structured-world/gitlab-mcp/issues/802)) ([5a7c15d](https://github.com/structured-world/gitlab-mcp/commit/5a7c15dee44394f05bea6949e37ff2df9f9e1bd2)), closes [#783](https://github.com/structured-world/gitlab-mcp/issues/783)
* **workitems:** read saved work item views ([#804](https://github.com/structured-world/gitlab-mcp/issues/804)) ([fe03489](https://github.com/structured-world/gitlab-mcp/commit/fe03489738d396be56d2065e5e859b4c3d335a72)), closes [#784](https://github.com/structured-world/gitlab-mcp/issues/784)


### Dependencies

* The following workspace dependencies were updated
  * devDependencies
    * @structured-world/gitlab-mcp bumped to 13.7.0

## [13.6.0](https://github.com/structured-world/gitlab-mcp/compare/gitlab-mcp-db-v13.5.0...gitlab-mcp-db-v13.6.0) (2026-11-26)


### Features

* **mrs:** read conflicting files for a merge request ([#800](https://github.com/structured-world/gitlab-mcp/issues/800)) ([f88c263](https://github.com/structured-world/gitlab-mcp/commit/f88c2635d3f0538bab200d8dc37494c3188703a3))


### Dependencies

* The following workspace dependencies were updated
  * devDependencies
    * @structured-world/gitlab-mcp bumped to 13.6.0

## [13.5.0](https://github.com/structured-world/gitlab-mcp/compare/gitlab-mcp-db-v13.4.0...gitlab-mcp-db-v13.5.0) (2026-11-23)


### Features

* **files:** edit a repository file in place with conflict refusal ([#778](https://github.com/structured-world/gitlab-mcp/issues/778)) ([8750351](https://github.com/structured-world/gitlab-mcp/commit/875035193a27893a4174df7cb207806a49f2666f))
* **pipelines:** grep artifact files with RE2 patterns ([#774](https://github.com/structured-world/gitlab-mcp/issues/774)) ([7b88981](https://github.com/structured-world/gitlab-mcp/commit/7b88981602812de1d468df9c79dff443466a2a85))


### Dependencies

* The following workspace dependencies were updated
  * devDependencies
    * @structured-world/gitlab-mcp bumped to 13.5.0

## [13.4.0](https://github.com/structured-world/gitlab-mcp/compare/gitlab-mcp-db-v13.3.1...gitlab-mcp-db-v13.4.0) (2026-11-21)


### Features

* **pipelines:** grep job logs with RE2 patterns ([#768](https://github.com/structured-world/gitlab-mcp/issues/768)) ([7f78b31](https://github.com/structured-world/gitlab-mcp/commit/7f78b31054b31343db04c68f60da47d99d79dd33))
* **pipelines:** list job log sections and read within one ([#772](https://github.com/structured-world/gitlab-mcp/issues/772)) ([338b3fb](https://github.com/structured-world/gitlab-mcp/commit/338b3fb3878e8baefe1ddf897b2019ae73f5054b))


### Dependencies

* The following workspace dependencies were updated
  * devDependencies
    * @structured-world/gitlab-mcp bumped to 13.4.0

## [13.3.1](https://github.com/structured-world/gitlab-mcp/compare/gitlab-mcp-db-v13.3.0...gitlab-mcp-db-v13.3.1) (2026-11-14)


### Chores

* **gitlab-mcp-db:** Synchronize gitlab-mcp versions


### Dependencies

* The following workspace dependencies were updated
  * devDependencies
    * @structured-world/gitlab-mcp bumped to 13.3.1

## [13.3.0](https://github.com/structured-world/gitlab-mcp/compare/gitlab-mcp-db-v13.2.1...gitlab-mcp-db-v13.3.0) (2026-11-09)


### Features

* **workitems:** read discussion pages ([#751](https://github.com/structured-world/gitlab-mcp/issues/751)) ([e8d4978](https://github.com/structured-world/gitlab-mcp/commit/e8d49786bfbf4e983207b217b410761c099d0e1e))


### Dependencies

* The following workspace dependencies were updated
  * devDependencies
    * @structured-world/gitlab-mcp bumped to 13.3.0

## [13.2.1](https://github.com/structured-world/gitlab-mcp/compare/gitlab-mcp-db-v13.2.0...gitlab-mcp-db-v13.2.1) (2026-11-05)


### Bug Fixes

* **deps:** update vulnerable transitive packages ([#747](https://github.com/structured-world/gitlab-mcp/issues/747)) ([499a8e1](https://github.com/structured-world/gitlab-mcp/commit/499a8e1659d4540b37491b186a2b5a8593a652b5))


### Dependencies

* The following workspace dependencies were updated
  * devDependencies
    * @structured-world/gitlab-mcp bumped to 13.2.1

## [13.2.0](https://github.com/structured-world/gitlab-mcp/compare/gitlab-mcp-db-v13.1.0...gitlab-mcp-db-v13.2.0) (2026-11-04)


### Features

* **duo:** add asynchronous session lifecycle ([#737](https://github.com/structured-world/gitlab-mcp/issues/737)) ([c2551c7](https://github.com/structured-world/gitlab-mcp/commit/c2551c715f5abc9088c85f894b14498a2b133f16))


### Bug Fixes

* **docs:** derive metrics from the tool catalog ([#742](https://github.com/structured-world/gitlab-mcp/issues/742)) ([d648a6a](https://github.com/structured-world/gitlab-mcp/commit/d648a6ac8027c37c8e1f69f59f9155cefd362485))


### Dependencies

* The following workspace dependencies were updated
  * devDependencies
    * @structured-world/gitlab-mcp bumped to 13.2.0

## [13.1.0](https://github.com/structured-world/gitlab-mcp/compare/gitlab-mcp-db-v13.0.0...gitlab-mcp-db-v13.1.0) (2026-11-01)


### Chores

* **gitlab-mcp-db:** Synchronize gitlab-mcp versions


### Dependencies

* The following workspace dependencies were updated
  * devDependencies
    * @structured-world/gitlab-mcp bumped to 13.1.0

## [13.0.0](https://github.com/structured-world/gitlab-mcp/compare/gitlab-mcp-db-v12.1.0...gitlab-mcp-db-v13.0.0) (2026-10-30)


### ⚠ BREAKING CHANGES

* **codex:** Remove gitlab-mcp plugin build. Install the released plugin and configure its connection in the plugin settings.

### Features

* **codex:** install a configurable local plugin ([#730](https://github.com/structured-world/gitlab-mcp/issues/730)) ([1618361](https://github.com/structured-world/gitlab-mcp/commit/1618361abdf68c2172eda21530bc9707435ad239)), closes [#729](https://github.com/structured-world/gitlab-mcp/issues/729)


### Dependencies

* The following workspace dependencies were updated
  * devDependencies
    * @structured-world/gitlab-mcp bumped to 13.0.0

## [12.1.0](https://github.com/structured-world/gitlab-mcp/compare/gitlab-mcp-db-v12.0.3...gitlab-mcp-db-v12.1.0) (2026-10-30)


### Chores

* **gitlab-mcp-db:** Synchronize gitlab-mcp versions


### Dependencies

* The following workspace dependencies were updated
  * devDependencies
    * @structured-world/gitlab-mcp bumped to 12.1.0

## [12.0.3](https://github.com/structured-world/gitlab-mcp/compare/gitlab-mcp-db-v12.0.2...gitlab-mcp-db-v12.0.3) (2026-10-28)


### Chores

* **gitlab-mcp-db:** Synchronize gitlab-mcp versions


### Dependencies

* The following workspace dependencies were updated
  * devDependencies
    * @structured-world/gitlab-mcp bumped to 12.0.3

## [12.0.2](https://github.com/structured-world/gitlab-mcp/compare/gitlab-mcp-db-v12.0.1...gitlab-mcp-db-v12.0.2) (2026-10-27)


### Chores

* **gitlab-mcp-db:** Synchronize gitlab-mcp versions


### Dependencies

* The following workspace dependencies were updated
  * devDependencies
    * @structured-world/gitlab-mcp bumped to 12.0.2

## [12.0.1](https://github.com/structured-world/gitlab-mcp/compare/gitlab-mcp-db-v12.0.0...gitlab-mcp-db-v12.0.1) (2026-10-25)


### Bug Fixes

* **security:** enforce project boundaries ([#701](https://github.com/structured-world/gitlab-mcp/issues/701)) ([caf5b8b](https://github.com/structured-world/gitlab-mcp/commit/caf5b8b49f6771cb33f57846bc1a913daff5b0e8))


### Dependencies

* The following workspace dependencies were updated
  * devDependencies
    * @structured-world/gitlab-mcp bumped to 12.0.1

## [12.0.0](https://github.com/structured-world/gitlab-mcp/compare/gitlab-mcp-db-v11.0.0...gitlab-mcp-db-v12.0.0) (2026-10-24)


### ⚠ BREAKING CHANGES

* **context:** link several GitLab accounts in one connection ([#693](https://github.com/structured-world/gitlab-mcp/issues/693))

### Features

* **context:** link several GitLab accounts in one connection ([#693](https://github.com/structured-world/gitlab-mcp/issues/693)) ([9517f31](https://github.com/structured-world/gitlab-mcp/commit/9517f31c39ad995f560a65410ac1081911904ea9)), closes [#681](https://github.com/structured-world/gitlab-mcp/issues/681)


### Dependencies

* The following workspace dependencies were updated
  * devDependencies
    * @structured-world/gitlab-mcp bumped to 12.0.0

## [11.0.0](https://github.com/structured-world/gitlab-mcp/compare/gitlab-mcp-db-v10.1.0...gitlab-mcp-db-v11.0.0) (2026-10-16)


### ⚠ BREAKING CHANGES

* **settings:** manage_context no longer offers list_profiles and switch_profile, and its show and whoami results no longer carry profileName and activeProfile. Closes #637

### Features

* **mcp:** add Codex contracts and workflow skills ([#640](https://github.com/structured-world/gitlab-mcp/issues/640)) ([dada1b2](https://github.com/structured-world/gitlab-mcp/commit/dada1b2f5168d0cb044d5ef55c5b3bf854132b4e))
* **oauth:** complete Codex account linking and durable OAuth ([#656](https://github.com/structured-world/gitlab-mcp/issues/656)) ([f86ee6a](https://github.com/structured-world/gitlab-mcp/commit/f86ee6ae6a76ac6982b827dd1afb8f2dcbb063fe)), closes [#636](https://github.com/structured-world/gitlab-mcp/issues/636)
* **settings:** add per-account settings, native settings page and connection panel ([#674](https://github.com/structured-world/gitlab-mcp/issues/674)) ([80341bf](https://github.com/structured-world/gitlab-mcp/commit/80341bfd2fde8d00456a0abf65e7bb7eff035fd6))


### Dependencies

* The following workspace dependencies were updated
  * devDependencies
    * @structured-world/gitlab-mcp bumped to 11.0.0

## [10.1.0](https://github.com/structured-world/gitlab-mcp/compare/gitlab-mcp-db-v10.0.1...gitlab-mcp-db-v10.1.0) (2026-10-08)


### Chores

* **gitlab-mcp-db:** Synchronize gitlab-mcp versions


### Dependencies

* The following workspace dependencies were updated
  * devDependencies
    * @structured-world/gitlab-mcp bumped to 10.1.0

## [10.0.1](https://github.com/structured-world/gitlab-mcp/compare/gitlab-mcp-db-v10.0.0...gitlab-mcp-db-v10.0.1) (2026-09-25)


### Bug Fixes

* **docs:** use absolute URLs for images and links in the npm READMEs ([#613](https://github.com/structured-world/gitlab-mcp/issues/613)) ([af1ec62](https://github.com/structured-world/gitlab-mcp/commit/af1ec621718d7c83bdf52a9b9458d92fd442ef45)), closes [#612](https://github.com/structured-world/gitlab-mcp/issues/612)


### Dependencies

* The following workspace dependencies were updated
  * devDependencies
    * @structured-world/gitlab-mcp bumped to 10.0.1

## [10.0.0](https://github.com/structured-world/gitlab-mcp/compare/gitlab-mcp-db-v9.1.4...gitlab-mcp-db-v10.0.0) (2026-09-24)


### Chores

* **gitlab-mcp-db:** Synchronize gitlab-mcp versions


### Dependencies

* The following workspace dependencies were updated
  * devDependencies
    * @structured-world/gitlab-mcp bumped to 10.0.0

## [9.1.4](https://github.com/structured-world/gitlab-mcp/compare/gitlab-mcp-db-v9.1.3...gitlab-mcp-db-v9.1.4) (2026-09-05)


### Chores

* **gitlab-mcp-db:** Synchronize gitlab-mcp versions


### Dependencies

* The following workspace dependencies were updated
  * devDependencies
    * @structured-world/gitlab-mcp bumped to 9.1.4

## [9.1.3](https://github.com/structured-world/gitlab-mcp/compare/gitlab-mcp-db-v9.1.2...gitlab-mcp-db-v9.1.3) (2026-08-31)


### Chores

* **gitlab-mcp-db:** Synchronize gitlab-mcp versions


### Dependencies

* The following workspace dependencies were updated
  * devDependencies
    * @structured-world/gitlab-mcp bumped to 9.1.3

## [9.1.2](https://github.com/structured-world/gitlab-mcp/compare/gitlab-mcp-db-v9.1.1...gitlab-mcp-db-v9.1.2) (2026-08-08)


### Bug Fixes

* **logging:** never write logs to stdout in stdio mode ([#571](https://github.com/structured-world/gitlab-mcp/issues/571)) ([2e8e836](https://github.com/structured-world/gitlab-mcp/commit/2e8e83633fe5a27236f7a3bce7066b0238da5ad8))


### Dependencies

* The following workspace dependencies were updated
  * devDependencies
    * @structured-world/gitlab-mcp bumped to 9.1.2

## [9.1.1](https://github.com/structured-world/gitlab-mcp/compare/gitlab-mcp-db-v9.1.0...gitlab-mcp-db-v9.1.1) (2026-06-22)


### Bug Fixes

* **runners:** send job status filter as a GitLab list argument ([#536](https://github.com/structured-world/gitlab-mcp/issues/536)) ([c1b37f9](https://github.com/structured-world/gitlab-mcp/commit/c1b37f98cb95f56dae750fc5ef273ca8832c5823))


### Dependencies

* The following workspace dependencies were updated
  * devDependencies
    * @structured-world/gitlab-mcp bumped to 9.1.1

## [9.1.0](https://github.com/structured-world/gitlab-mcp/compare/gitlab-mcp-db-v9.0.1...gitlab-mcp-db-v9.1.0) (2026-06-07)


### Chores

* **gitlab-mcp-db:** Synchronize gitlab-mcp versions


### Dependencies

* The following workspace dependencies were updated
  * devDependencies
    * @structured-world/gitlab-mcp bumped to 9.1.0

## [9.0.1](https://github.com/structured-world/gitlab-mcp/compare/gitlab-mcp-db-v9.0.0...gitlab-mcp-db-v9.0.1) (2026-06-07)


### Bug Fixes

* **db:** add repository field for npm provenance ([#507](https://github.com/structured-world/gitlab-mcp/issues/507)) ([bc52381](https://github.com/structured-world/gitlab-mcp/commit/bc52381b861b45cf2cc19ed8662c99293289ed05)), closes [#506](https://github.com/structured-world/gitlab-mcp/issues/506)


### Dependencies

* The following workspace dependencies were updated
  * devDependencies
    * @structured-world/gitlab-mcp bumped to 9.0.1

## [9.0.0](https://github.com/structured-world/gitlab-mcp/compare/gitlab-mcp-db-v8.0.0...gitlab-mcp-db-v9.0.0) (2026-06-07)


### ⚠ BREAKING CHANGES

* OAuth deployments must rename GITLAB_OAUTH_CLIENT_ID, GITLAB_OAUTH_CLIENT_SECRET, and GITLAB_OAUTH_SCOPES to their OAUTH_ equivalents.

### Refactoring

* nx monorepo with optional gitlab-mcp-db package ([#493](https://github.com/structured-world/gitlab-mcp/issues/493)) ([b18085d](https://github.com/structured-world/gitlab-mcp/commit/b18085da9f0d17efc3d440dd3d2fd8d27d0e3a66))


### Dependencies

* The following workspace dependencies were updated
  * devDependencies
    * @structured-world/gitlab-mcp bumped to 9.0.0
