// Runs in the page's own JavaScript world so it can read the data YouTube
// attaches to its elements. Removal is done by clicking YouTube's own
// "Remove from Watch Later" menu item, so the list updates natively.
(() => {
  const ROW = 'ytd-playlist-video-renderer';
  const LABEL = 'Remove from Watch Later';

  const selected = new Set(); // setVideoId of each ticked video
  let anchor = null; // last ticked video, for shift-click ranges
  let bulk = null; // { done, total, stop } while a bulk removal runs
  let armed = false; // true after the first click on the bulk Remove button
  let armTimer = 0;
  let notice = '';
  let bar = null;

  const onWatchLater = () =>
    location.pathname === '/playlist' &&
    new URLSearchParams(location.search).get('list') === 'WL';

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  async function waitFor(find, timeout = 2000) {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      const result = find();
      if (result) return result;
      await sleep(25);
    }
    return null;
  }

  // Rows left over from a previous page stay in the DOM but hidden.
  const rows = () => [...document.querySelectorAll(ROW)].filter((r) => !r.closest('[hidden]'));
  const idOf = (row) => row.data?.setVideoId;
  const rowFor = (id) => rows().find((row) => idOf(row) === id);

  // The popup menu is shared by all rows, so match on setVideoId to be sure
  // the item belongs to this row and not to a previously opened one.
  function findRemoveItem(setVideoId) {
    const items = document.querySelectorAll('ytd-popup-container ytd-menu-service-item-renderer');
    return [...items].find((item) =>
      item.data?.serviceEndpoint?.playlistEditEndpoint?.actions?.some(
        (a) => a.action === 'ACTION_REMOVE_VIDEO' && a.setVideoId === setVideoId
      )
    );
  }

  function closeMenu() {
    document.querySelector('ytd-popup-container tp-yt-iron-dropdown:not([aria-hidden="true"])')?.close?.();
  }

  async function remove(row) {
    const setVideoId = idOf(row);
    const menuButton = row.querySelector('#menu button');
    if (!setVideoId || !menuButton) throw new Error('Row menu not found');

    document.documentElement.classList.add('wlr-busy');
    try {
      menuButton.click();
      const item = await waitFor(() => findRemoveItem(setVideoId));
      if (!item) throw new Error('Remove item not found in menu');
      item.click();
      await sleep(100);
    } finally {
      closeMenu();
      // Let the menu finish closing before it becomes visible again.
      await sleep(150);
      document.documentElement.classList.remove('wlr-busy');
    }
    // YouTube drops the row once the removal goes through.
    if (!(await waitFor(() => !rowFor(setVideoId), 5000))) {
      throw new Error('Video is still in the list');
    }
    selected.delete(setVideoId);
  }

  // Only one menu can be open at a time, so removals are queued.
  let queue = Promise.resolve();

  function enqueue(id) {
    const result = queue.then(() => {
      const row = rowFor(id);
      if (!row) throw new Error('Video is no longer in the list');
      return remove(row);
    });
    queue = result.catch((error) => console.warn('[Watch Later Remover]', error));
    return result;
  }

  async function removeSelected() {
    // Take the ids in list order.
    const ids = rows().map(idOf).filter((id) => selected.has(id));
    bulk = { done: 0, total: ids.length, stop: false };
    notice = '';
    let removed = 0;
    let failuresInARow = 0;
    render();

    for (const id of ids) {
      // Stop if asked, if the user left the page, or if something is broken.
      if (bulk.stop || !onWatchLater() || failuresInARow === 2) break;
      try {
        await enqueue(id);
        removed++;
        failuresInARow = 0;
      } catch {
        failuresInARow++;
      }
      bulk.done++;
      render();
    }

    if (removed < ids.length) notice = `Removed ${removed} of ${ids.length}`;
    bulk = null;
    render();
  }

  function toggle(row, checked, range) {
    const id = idOf(row);
    if (!id) return;
    const ids = rows().map(idOf);
    const from = range ? ids.indexOf(anchor) : -1;
    const to = ids.indexOf(id);
    const targets = from < 0 ? [id] : ids.slice(Math.min(from, to), Math.max(from, to) + 1);
    for (const target of targets) {
      if (checked) selected.add(target);
      else selected.delete(target);
    }
    anchor = id;
    notice = '';
    disarm();
    render();
  }

  function disarm() {
    armed = false;
    clearTimeout(armTimer);
  }

  function clearSelection() {
    selected.clear();
    anchor = null;
    notice = '';
    disarm();
    render();
  }

  function createRemoveButton(row) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'wlr-button';
    button.title = LABEL;
    button.setAttribute('aria-label', LABEL);

    button.addEventListener('click', async (event) => {
      event.preventDefault();
      event.stopPropagation();
      button.disabled = true;
      try {
        // YouTube reuses row elements, so read the video at click time.
        await enqueue(idOf(row));
        button.title = LABEL;
      } catch {
        button.title = 'Could not remove. Try the 3-dot menu.';
      } finally {
        button.disabled = false;
        render();
      }
    });

    return button;
  }

  function createCheckbox(row) {
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.className = 'wlr-check';
    box.title = 'Select (shift-click for a range)';
    box.setAttribute('aria-label', 'Select video');
    box.addEventListener('click', (event) => {
      event.stopPropagation();
      toggle(row, box.checked, event.shiftKey);
    });
    return box;
  }

  function createBar() {
    const element = document.createElement('div');
    element.className = 'wlr-bar';
    element.setAttribute('role', 'toolbar');

    const status = document.createElement('span');
    status.setAttribute('aria-live', 'polite');
    element.append(status);

    const add = (name, onClick) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `wlr-${name}`;
      button.addEventListener('click', (event) => {
        event.stopPropagation();
        onClick();
      });
      element.append(button);
      return button;
    };

    const all = add('all', () => {
      rows().forEach((row) => idOf(row) && selected.add(idOf(row)));
      disarm();
      render();
    });
    const clear = add('clear', clearSelection);
    const stop = add('stop', () => {
      bulk.stop = true;
      render();
    });
    // Bulk removal needs a second click, so one stray click cannot do it.
    const go = add('remove', () => {
      if (armed) {
        disarm();
        removeSelected();
        return;
      }
      armed = true;
      armTimer = setTimeout(() => {
        armed = false;
        render();
      }, 4000);
      render();
    });

    clear.textContent = 'Clear';
    document.body.append(element);
    return { element, status, all, clear, stop, go };
  }

  // Only write when the value differs, so the observer does not loop.
  const set = (node, key, value) => {
    if (node[key] !== value) node[key] = value;
  };

  function render() {
    for (const row of rows()) {
      const box = row.querySelector(':scope > .wlr-check');
      if (!box) continue;
      set(box, 'checked', selected.has(idOf(row)));
      set(box, 'disabled', !!bulk);
    }

    const visible = onWatchLater() && (selected.size > 0 || !!bulk || !!notice);
    if (!bar) {
      if (!visible) return;
      bar = createBar();
    }
    set(bar.element, 'hidden', !visible);

    const loaded = rows().length;
    set(
      bar.status,
      'textContent',
      bulk
        ? bulk.stop
          ? 'Stopping…'
          : `Removing ${Math.min(bulk.done + 1, bulk.total)} of ${bulk.total}…`
        : notice || `${selected.size} selected`
    );
    set(bar.all, 'textContent', `Select all ${loaded} loaded`);
    set(bar.all, 'hidden', !!bulk || selected.size >= loaded);
    set(bar.clear, 'hidden', !!bulk);
    set(bar.stop, 'textContent', 'Stop');
    set(bar.stop, 'hidden', !bulk);
    set(bar.go, 'textContent', armed ? `Confirm: remove ${selected.size}` : 'Remove');
    set(bar.go, 'hidden', !!bulk || selected.size === 0);
  }

  function sync() {
    if (!onWatchLater()) {
      document.querySelectorAll('.wlr-button, .wlr-check').forEach((node) => node.remove());
      if (bulk) bulk.stop = true;
      if (selected.size || notice) clearSelection();
      else render();
      return;
    }

    const current = rows();
    for (const row of current) {
      const menu = row.querySelector(':scope > #menu');
      if (!menu || row.querySelector(':scope > .wlr-button')) continue;

      const button = createRemoveButton(row);
      menu.before(createCheckbox(row), button);

      // YouTube's own trash glyph, the same one its menu uses.
      const icon = document.createElement('yt-icon');
      button.append(icon);
      icon.icon = 'delete';
    }

    // Drop ticks for videos that left the list, for example after re-sorting.
    if (!bulk && current.length) {
      const ids = new Set(current.map(idOf));
      selected.forEach((id) => ids.has(id) || selected.delete(id));
    }
    render();
  }

  let scheduled = false;
  function scheduleSync() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      sync();
    });
  }

  new MutationObserver(scheduleSync).observe(document.documentElement, {
    childList: true,
    subtree: true,
  });
  document.addEventListener('yt-navigate-finish', scheduleSync);
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !bulk && selected.size) clearSelection();
  });
  sync();
})();
