// Starts the picker on the current tab and opens the images it finds.

// Clicking the icon (or Alt+Shift+E) injects the picker. Running it again on
// the same page stops it, because content.js toggles itself.
chrome.action.onClicked.addListener(async (tab) => {
  if (!tab?.id) return;
  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
  } catch (e) {
    // Chrome blocks extensions on its own pages (chrome://, the Web Store, etc.).
    flash(tab.id, '✕');
    console.warn('Media Extractor cannot run on this page:', e.message);
  }
});

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  const tab = sender.tab;
  if (!tab) return;

  if (msg.type === 'state') {
    chrome.action.setBadgeBackgroundColor({ tabId: tab.id, color: '#2347E8' });
    chrome.action.setBadgeText({ tabId: tab.id, text: msg.active ? 'ON' : '' });
  }

  if (msg.type === 'open') {
    chrome.tabs.create({ url: msg.url, index: tab.index + 1, openerTabId: tab.id });
  }

  // data: and blob: images can't be opened as a normal tab, so they go to a
  // tiny viewer page inside the extension that shows just the image.
  if (msg.type === 'open-data') {
    const id = crypto.randomUUID();
    chrome.storage.session.set({ [id]: msg.url }).then(
      () => chrome.tabs.create({ url: `viewer.html#${id}`, index: tab.index + 1, openerTabId: tab.id }),
      (e) => console.warn('Image too large to hand to the viewer:', e.message)
    );
  }
});

function flash(tabId, text) {
  chrome.action.setBadgeBackgroundColor({ tabId, color: '#C62828' });
  chrome.action.setBadgeText({ tabId, text });
  setTimeout(() => chrome.action.setBadgeText({ tabId, text: '' }), 1500);
}
