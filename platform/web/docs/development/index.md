# Development

Here you should find everything useful to work on the AllPeep Community Server.

## Getting Started

- [General Principles](/docs/development/general-principles) - Core development principles and guidelines
- [Glossary](/docs/glossary) - Terminology and definitions

## Architecture

- [Architecture Overview](/docs/development/architecture) - System architecture overview
- [Architecture Diagram](/docs/development/architecture/diagram) - Runtime, request path, and package graph
- [Frontend Architecture](/docs/development/architecture/frontend) - Frontend components and structure
  - [Primary Web Interface](/docs/development/architecture/frontend/primary-web-interface) - Layout and responsive design
- [Backend Architecture](/docs/development/architecture/backend) - Backend components and patterns
- [Realtime Architecture](/docs/development/architecture/realtime) - HTTP, LiveKit, SSE, BullMQ/Redis, push

## Development Guides

- [Code Style](/docs/development/code-style) - Coding standards and conventions
- [Routes](/docs/development/routes) - URL structure and routing patterns
- [Data Storage](/docs/development/data-storage) - PostgreSQL and Redis usage
  - [AI data plane and pgvector](/docs/development/data-storage#postgresql) - Vectors, embeddings, and the `vector` extension
- [Roles and Capabilities](/docs/development/capabilities) - Capability strings, wildcards, and gating features by capability
- [Notifications](/docs/development/notifications) - Notification system development guide

## Extensibility

- [Plugins](/docs/development/plugins) - Plugin system documentation
  - [Front end](/docs/development/plugins/frontend) - Slots, bundles, and theming
  - [Back end](/docs/development/plugins/backend) - Server module: events, routes, config, and locales
- [MCP for operators](/docs/admin/mcp) - Community and ops MCP endpoints (member guide: [Connect an AI assistant](/docs/user/mcp))
