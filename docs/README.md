# AegisWeb Documentation

This directory is the source of truth for AegisWeb architecture, security boundaries, development practices, contracts, testing, and delivery planning.

## Reading order

1. [Project overview](01-project-overview.md)
2. [System architecture](02-architecture.md)
3. [Repository structure](03-folder-structure.md)
4. [Security model](04-security-model.md)
5. [Development setup](05-development-setup.md)
6. [Shared contracts](06-contracts.md)
7. [Testing strategy](07-testing-strategy.md)
8. [Roadmap](08-roadmap.md)
9. [Team ownership](09-team-ownership.md)
10. [Git workflow](10-git-workflow.md)
11. [Dependency policy](11-dependency-policy.md)
12. [Demo plan](12-demo-plan.md)
13. [Person 3 security work plan](13-person-3-security-work-plan.md)
14. [Minimal runnable MVP report](14-minimal-runnable-mvp.md)
15. [Prompt-to-SLM runtime flow](16-prompt-slm-runtime-flow.md)

## Architecture Decision Records

- [ADR-0001: Local-first browser inference](adr/0001-local-first-inference.md)
- [ADR-0002: Deterministic capability gate](adr/0002-deterministic-capability-gate.md)
- [ADR-0003: Manifest V3 runtime boundaries](adr/0003-mv3-runtime-boundaries.md)

## Documentation rules

- Update documentation in the same pull request as an architectural or contract change.
- Use explicit labels such as **implemented**, **planned**, or **future**.
- Never describe a security control as implemented before automated tests verify it.
- Shared contract changes require agreement from all affected owners.
- Record major irreversible choices as ADRs instead of hiding them in code comments.
