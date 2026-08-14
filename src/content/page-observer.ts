export interface PageObservation {
  mutationCount: number;
  disconnect(): void;
}

export function createPageObserver(onChange: () => void): PageObservation {
  if (typeof MutationObserver === 'undefined' || typeof document === 'undefined') {
    return {
      mutationCount: 0,
      disconnect: () => undefined,
    };
  }

  let mutationCount = 0;
  const observer = new MutationObserver(() => {
    mutationCount += 1;
    onChange();
  });

  observer.observe(document, {
    subtree: true,
    childList: true,
    attributes: true,
    characterData: true,
  });

  return {
    get mutationCount(): number {
      return mutationCount;
    },
    disconnect: () => observer.disconnect(),
  };
}
