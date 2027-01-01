// Shows one image handed over by background.js (used for data: and blob: images).
(async () => {
  const id = location.hash.slice(1);
  const data = await chrome.storage.session.get(id);
  const url = data[id];
  if (!url) {
    document.body.innerHTML = '<p>This image is no longer available. Pick it again on the page.</p>';
    return;
  }
  // Keep it for a reload of this tab, but don't let old images pile up.
  setTimeout(() => chrome.storage.session.remove(id), 60_000);

  const img = document.createElement('img');
  img.src = url;
  img.addEventListener('click', () => img.classList.toggle('full'));
  document.body.append(img);
})();
