import { afterEach, expect, test, vi } from 'vitest';

import { installWindowsWebGPUCompatibility } from '../../src/offscreen/webgpu-compat';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test('strips powerPreference from requestAdapter on Windows', async () => {
  const requestAdapter = vi.fn(async (options?: GPURequestAdapterOptions) => options);
  vi.stubGlobal('navigator', {
    userAgentData: { platform: 'Windows' },
    gpu: { requestAdapter },
  });

  installWindowsWebGPUCompatibility();

  const result = await navigator.gpu.requestAdapter({
    powerPreference: 'high-performance',
    forceFallbackAdapter: true,
  });

  expect(requestAdapter).toHaveBeenCalledOnce();
  expect(requestAdapter).toHaveBeenCalledWith({ forceFallbackAdapter: true });
  expect(result).toEqual({ forceFallbackAdapter: true });
});

test('leaves requestAdapter options untouched on non-Windows platforms', async () => {
  const requestAdapter = vi.fn(async (options?: GPURequestAdapterOptions) => options);
  vi.stubGlobal('navigator', {
    userAgentData: { platform: 'macOS' },
    gpu: { requestAdapter },
  });

  installWindowsWebGPUCompatibility();

  const result = await navigator.gpu.requestAdapter({
    powerPreference: 'high-performance',
    forceFallbackAdapter: true,
  });

  expect(requestAdapter).toHaveBeenCalledOnce();
  expect(requestAdapter).toHaveBeenCalledWith({
    powerPreference: 'high-performance',
    forceFallbackAdapter: true,
  });
  expect(result).toEqual({
    powerPreference: 'high-performance',
    forceFallbackAdapter: true,
  });
});
