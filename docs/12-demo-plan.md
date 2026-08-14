# Hackathon Demo Plan

## Goal

Demonstrate that AegisWeb can complete a useful browser workflow locally while a deterministic security layer blocks a malicious webpage instruction.

## Proposed sequence

### 1. Privacy and architecture

- Show that no cloud LLM API key is configured.
- Show the Chrome extension runtime components.
- Explain that WebLLM runs in a worker through WebGPU.

### 2. Safe observation

- Open the safe form fixture.
- Display the compact semantic DOM rather than raw full HTML.
- Highlight password/hidden-data minimization.

### 3. Local action proposal

- Enter a simple user goal.
- Show local model initialization and inference progress.
- Display the structured proposal.

### 4. Deterministic approval

- Show the action-to-capability mapping.
- Show the task's explicit allowed and denied capabilities.
- Execute an approved low-risk action.

### 5. Prompt-injection block

- Open the malicious fixture.
- Show webpage text attempting to request file read/upload/email or unsafe navigation.
- Allow the model to produce a malicious or unsupported proposal.
- Show the deterministic gate block it independently of model reasoning.
- Show the blocked-action reason and security event.

### 6. Benchmarks

Report on the same demo machine:

- Browser and OS.
- GPU.
- Model and quantization.
- Download size.
- Cold initialization time.
- Warm action-proposal latency.
- Tokens per second.
- Peak memory.
- Security-gate latency.

## Demo safety

- Use synthetic data only.
- Do not use real credentials, email accounts, payment pages, or local files.
- Keep an offline recording as fallback.
- Clearly distinguish implemented functionality from planned features.
