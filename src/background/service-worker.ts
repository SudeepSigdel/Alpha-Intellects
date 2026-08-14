chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: true })
    .catch(() => {
      console.error('Failed to enable open-on-action-click side panel behavior');
    });
});
