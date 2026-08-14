# ADR-0002: Deterministic Capability Gate

- **Status:** Accepted
- **Date:** 2026-08-14

## Context

Webpages can contain prompt injection. Model output is probabilistic and may be malformed, manipulated, or unsafe. A system prompt cannot be treated as a security boundary.

## Decision

The model may only propose a strict structured action. Independent deterministic code will parse, validate, normalize, map the action to a capability, apply task policy and risk checks, and return allow/block. The gate will not call a model and will not execute DOM operations.

## Consequences

- Prompt injection cannot directly grant a capability.
- Security behavior is unit-testable and explainable.
- New actions require explicit schema, capability, policy, executor, and test changes.
- The MVP supports fewer operations but has clearer containment.

## Rejected alternatives

- Model-generated JavaScript.
- Prompt-only safety controls.
- Letting the executor infer authorization from the action.
