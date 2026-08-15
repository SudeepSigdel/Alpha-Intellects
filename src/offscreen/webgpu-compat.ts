function isWindowsPlatform(): boolean {
  const navigatorWithUserAgentData = globalThis.navigator as Navigator & {
    userAgentData?: { platform?: string };
  };
  const userAgentDataPlatform = navigatorWithUserAgentData.userAgentData?.platform;
  if (typeof userAgentDataPlatform === 'string' && userAgentDataPlatform.length > 0) {
    return userAgentDataPlatform.toLowerCase() === 'windows';
  }

  const userAgent = globalThis.navigator?.userAgent ?? '';
  if (/windows/i.test(userAgent)) {
    return true;
  }

  const platform = globalThis.navigator?.platform ?? '';
  return /win/i.test(platform);
}

export function installWindowsWebGPUCompatibility(): void {
  if (!isWindowsPlatform()) {
    return;
  }

  const gpu = globalThis.navigator?.gpu;
  if (!gpu || typeof gpu.requestAdapter !== 'function') {
    return;
  }

  const patchedGpu = gpu as typeof gpu & { __aegisRequestAdapterPatched?: boolean };
  if (patchedGpu.__aegisRequestAdapterPatched) {
    return;
  }

  const originalRequestAdapter = gpu.requestAdapter.bind(gpu);
  gpu.requestAdapter = ((options?: GPURequestAdapterOptions) => {
    if (options && typeof options === 'object' && 'powerPreference' in options) {
      const { powerPreference, ...rest } = options as GPURequestAdapterOptions & {
        powerPreference?: GPUPowerPreference;
      };
      void powerPreference;
      return originalRequestAdapter(Object.keys(rest).length > 0 ? rest : undefined);
    }

    return originalRequestAdapter(options);
  }) as typeof gpu.requestAdapter;

  patchedGpu.__aegisRequestAdapterPatched = true;
}
