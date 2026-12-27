<div align="center">

# Preview

**Interactive work, shared simply.**

Publish HTML experiences, share deliberate links and see a few honest signals.

[![CI](https://github.com/carlocaprini/preview/actions/workflows/ci.yml/badge.svg)](https://github.com/carlocaprini/preview/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-087c91.svg)](LICENSE)
[![Node.js 22.18+](https://img.shields.io/badge/node-%3E%3D22.18-087c91.svg)](package.json)

[See Preview in action](https://preview.carlocaprini.com/) · [Self-hosting guide](docs/self-hosting.md) · [MCP guide](docs/mcp.md) · [Documentation](#documentation)

</div>

Preview is a personal, single-owner tool for sharing interactive reports, prototypes and other HTML deliverables without deploying a separate website for each one. The source is public for people interested in how it works or running an independent instance.

> **Project status:** Used in personal production. Preview is a reference implementation, not a hosted service for third parties. There is no support SLA, compatibility promise or public roadmap.

![Synthetic owner library showing Active Docs with engagement metrics and Internal Docs with an update date](docs/assets/owner-library-synthetic.svg)

*The owner library, illustrated with synthetic data. Active Docs have a usable share link; Internal Docs have no links or only expired or revoked links.*

## What Preview does

1. **Publish** an interactive HTML file or package and update it without redeploying the Worker.
2. **Share** using independently labelled bearer links that can expire or be revoked. Existing links keep working when the HTML is updated. Optionally attach a PDF companion.
3. **Understand** aggregate displayed views, bounded visible time and completed PDF deliveries. These are not identified or unique readers, proof of reading or evidence of forwarding.

Manage publications and links through the owner interface or an authenticated MCP server. Only the latest HTML version is kept durably, with a bounded grace period for already-open viewers. After an HTML update, a retained PDF must be confirmed for the new version or replaced before recipients can access it.

## Work with an agent

The authenticated [Model Context Protocol integration](docs/mcp.md) lets compatible clients and agents publish and update content, manage share links and PDF companions, and inspect aggregate analytics. MCP is an owner interface; opening a shared link does not grant MCP access. The guide covers setup, credentials and file transfer.

## Architecture and security boundaries

```mermaid
flowchart LR
  Owner[Owner UI or MCP] -->|authenticated publishing| App[Worker on app origin]
  Reader[Share recipient] -->|bearer link| App
  App -->|metadata, assets, aggregates| D1[(D1)]
  App -->|sandboxed iframe URL| Browser[Recipient browser]
  Browser -->|untrusted HTML and assets| Content[Same Worker on content origin]
  Content --> D1
```

One Worker serves two explicit origins. The application origin owns the public shell, owner UI, API, MCP endpoint and authentication. The content origin serves uploaded HTML and assets from D1 inside a sandboxed iframe. The Worker rejects unknown hosts; `workers.dev` and preview URLs are disabled in production configuration.

Owner sessions use a signed, host-only cookie and exact-origin mutation checks. MCP uses an independent Bearer token. A share URL is a bearer capability: anyone holding a valid URL can use it until expiry or revocation. See [architecture and security boundaries](docs/architecture.md) and the [security policy](SECURITY.md).

## Self-hosting

Follow the [Cloudflare self-hosting guide](docs/self-hosting.md) to fork and configure an independent personal installation. It requires a Cloudflare account, a D1 database, two hostnames and private secrets; it is not a one-click installer. Independent forks must replace Carlo Caprini's name, domains, credentials, production identifiers and personal-site attribution, and must not imply affiliation or endorsement.

The pinned Cloudflare `cf` CLI is beta; commands and generated build output may change before a stable release. Free-tier eligibility depends on current account-wide Cloudflare limits and is not guaranteed.

## Local development and verification

Requirements: Node.js 22.18 or newer and npm.

```sh
npm ci
npm run check
npm run test:e2e
npx cf deploy --dry-run
```

Use `npm run dev` for local Worker development. Pull requests run type checks, tests, a production build, dependency audit and responsive Chromium acceptance tests without production credentials or deployment. Ordinary changes merged to `main` do not deploy. A separate version PR starts the publication workflow when merged; it repeats the gates, applies D1 migrations, deploys and verifies production boundaries. See [releases](docs/releases.md).

## Project boundaries

Preview is not a multi-user SaaS, a public directory, a reader-identification or profiling system, or a supported product with a guaranteed roadmap. The optional PDF companion is capped at 10 MiB. Automated tests cover its lifecycle and streaming with the repository's SQLite D1 adapter, but the near-cap path has not completed an isolated remote Cloudflare probe.

Preview was developed specification-first with AI-assisted implementation and review. Product decisions, deployment authority and final ownership remain human responsibilities.

## Documentation

- [Architecture and security boundaries](docs/architecture.md)
- [Operations, deployment, backup and limits](docs/operations.md)
- [Version releases and publication](docs/releases.md)
- [MCP publishing and transfer lifecycle](docs/mcp.md)
- [Cloudflare self-hosting guide](docs/self-hosting.md)
- [Historical product discovery](docs/product-definition.md)
- [Third-party notices](THIRD_PARTY_NOTICES.md)

## Contributing and support

Read the [contribution guide](CONTRIBUTING.md) and [support policy](SUPPORT.md) before opening an issue or pull request. Contributions are considered on a best-effort basis without an SLA or compatibility guarantee. Report vulnerabilities through the private process in the [security policy](SECURITY.md).

## License

Repository-owned code and documentation are available under the [MIT License](LICENSE). Third-party components retain their own terms; copied browser-delivered code is documented in [third-party notices](THIRD_PARTY_NOTICES.md).

Share links show a generic Preview card by default. Owners can opt in to show a document title and description on every active link. Anyone with a valid link can receive that text and shared content; messaging services may cache cards after edits, expiry or revocation. The common image is served from the configured application origin.
