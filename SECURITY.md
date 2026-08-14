# Security Policy

## Reporting

Do not disclose an exploitable vulnerability in a public issue before the team has had an opportunity to evaluate it. Contact the repository maintainers through the private security-reporting method configured for the GitHub organization or directly through the team channel.

Include:

- A concise vulnerability description.
- Affected component and commit.
- Reproduction steps using synthetic data.
- Expected and actual behavior.
- Security impact.
- Suggested mitigation, if known.

Never include real credentials, tokens, local files, or private webpage data in a report.

## Mandatory design constraints

The following are security requirements, not style preferences:

- No model-generated arbitrary JavaScript execution.
- No `eval` or `new Function`.
- No runtime remote script loading.
- No cloud LLM API in the MVP inference path.
- No model-controlled authorization decision.
- No executor call before deterministic approval.
- No implicit grant of file read, upload, payment, or email capabilities.
- No logging of passwords, authentication tokens, or full sensitive page contents.

## Current status

The repository currently contains a documented scaffold. Security modules are placeholders and must not yet be represented as production-ready controls.
