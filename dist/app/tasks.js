/*
 * 6.13.0 进度终端. Work that can take long (opening a song to edit or play, exporting, importing, reading
 * the storage details, converting a file) runs through DCTask.run: a terminal lists each step with its
 * time, a bar shows the progress, and 停止 ends it at any moment. Work that ends within 300 ms never shows
 * the terminal.
 *
 * Stopping aborts t.signal and DCTask.run resolves at once with { stopped: true }; the work itself may go
 * on until its next t.check(), which throws, so it never applies a result after the stop.
 *
 * For diagnosis, the task that is running is noted in localStorage while it runs. If the page ends in the
 * middle (the system closing the app for lack of memory, a crash), the next start reports which task and
 * step it was, and the last 30 tasks with their steps and times are listed in 应用设置 → 更新与诊断 → 运行记录.
 */
'use strict';
const DCTask = (() => {
  const RUNNING = 'dc-studio-task-running',
    HISTORY = 'dc-studio-task-log',
    KEEP = 30;
  let active = null;

  function read(key, fallback) {
    try {
      return JSON.parse(localStorage.getItem(key)) ?? fallback;
    } catch {
      return fallback;
    }
  }
  function write(key, value) {
    try {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, JSON.stringify(value));
    } catch {}
  }
  function remember(entry) {
    const list = read(HISTORY, []);
    write(HISTORY, [entry, ...(Array.isArray(list) ? list : [])].slice(0, KEEP));
  }
  /** The task the last page was in when it ended, once (then it is moved to the history). */
  function interrupted() {
    const running = read(RUNNING, null);
    if (!running) return null;
    write(RUNNING, null);
    remember({ ...running, result: 'interrupted' });
    return running;
  }
  const history = () => read(HISTORY, []);
  /** A line of its own in 运行记录 (the Android app reopening the page). */
  const note = (title) => remember({ title, at: Date.now(), steps: [], result: 'interrupted' });

  function dialog() {
    let box = $('taskDialog');
    if (box) return box;
    box = document.createElement('dialog');
    box.id = 'taskDialog';
    box.className = 'task-dialog';
    box.innerHTML =
      '<div class="modal-heading"><h3 id="taskTitle"></h3></div><pre id="taskLog" class="terminal" aria-live="polite"></pre><progress id="taskBar" max="1" value="0"></progress><div class="modal-actions"><button type="button" id="taskStop" class="danger-text">停止</button><button type="button" id="taskClose" hidden>关闭</button></div>';
    // Esc stops the task instead of only hiding the terminal.
    box.addEventListener('cancel', (event) => {
      event.preventDefault();
      if (active) active.stop();
      else box.close();
    });
    document.body.append(box);
    return box;
  }

  /**
   * Runs work(t). t: { signal, log(text, kind), step(text), progress(fraction, text), check() }.
   * Resolves to { ok: true, value } | { stopped: true } | { error }. Errors are shown in the terminal,
   * which then stays open with 关闭.
   */
  function run(title, work, { delay = 300, keepOpen = false } = {}) {
    if (active) {
      toast('请等待“' + active.title + '”完成，或先停止它');
      return Promise.resolve({ busy: true });
    }
    const controller = new AbortController(),
      started = performance.now(),
      steps = [],
      entry = { title, at: Date.now(), steps },
      box = dialog(),
      logBox = box.querySelector('#taskLog'),
      bar = box.querySelector('#taskBar');
    let shown = false,
      asking = 0,
      locked = false,
      settle;
    const finished = new Promise((resolve) => (settle = resolve));
    const time = () => ((performance.now() - started) / 1000).toFixed(1).padStart(5) + 's';
    function line(text, kind = '') {
      const row = document.createElement('span');
      if (kind) row.className = kind;
      row.textContent = '[' + time() + '] ' + text + '\n';
      logBox.append(row);
      logBox.scrollTop = logBox.scrollHeight;
    }
    function show(always = false) {
      if (shown || asking || (!active && !always)) return;
      shown = true;
      box.querySelector('#taskTitle').textContent = title;
      box.querySelector('#taskStop').hidden = false;
      lockStop(locked);
      box.querySelector('#taskClose').hidden = true;
      if (!box.open) box.showModal();
    }
    const t = {
      signal: controller.signal,
      log: line,
      step(text) {
        steps.push([text, Math.round(performance.now() - started)]);
        write(RUNNING, { title, step: text, at: entry.at });
        line(text);
      },
      progress(fraction, text) {
        if (Number.isFinite(fraction)) bar.value = Math.max(0, Math.min(1, fraction));
        else bar.removeAttribute('value');
        if (text) line(text);
      },
      check() {
        if (controller.signal.aborted) throw new DOMException('已停止', 'AbortError');
      },
      /** From here on the work cannot be stopped halfway (it writes the library). */
      commit() {
        t.check();
        locked = true;
        lockStop(true);
      },
    };
    /* 6.14.0: a phase that cannot be stopped shows a grey button that says so. */
    function lockStop(on) {
      const b = box.querySelector('#taskStop');
      b.disabled = on;
      b.classList.toggle('locked', on);
      b.textContent = on ? '正在写入，不能停止' : '停止';
      b.title = on ? '这一步写入本机曲库，中途停止会只写一半' : '随时停止';
    }
    logBox.textContent = '';
    bar.value = 0;
    lockStop(false);
    active = {
      title,
      /* A question to the user (a dialog of its own) while the task waits: the terminal steps aside. */
      async aside(promise) {
        const was = shown;
        asking++;
        if (box.open) box.close();
        shown = false;
        try {
          return await promise;
        } finally {
          asking--;
          if (was && active) show();
        }
      },
      stop() {
        if (controller.signal.aborted || locked) return;
        controller.abort();
        line('已停止', 'warn');
        end({ stopped: true }, 'stopped');
      },
    };
    box.querySelector('#taskStop').onclick = () => active?.stop();
    box.querySelector('#taskClose').onclick = () => box.close();
    write(RUNNING, { title, step: '', at: entry.at });
    const timer = setTimeout(show, delay);
    function end(result, kind) {
      if (!active) return;
      clearTimeout(timer);
      active = null;
      write(RUNNING, null);
      remember({ ...entry, ms: Math.round(performance.now() - started), result: kind });
      if (kind === 'error' || keepOpen) {
        show(true);
        box.querySelector('#taskStop').hidden = true;
        box.querySelector('#taskClose').hidden = false;
      } else if (shown) setTimeout(() => !active && box.close(), kind === 'ok' ? 250 : 0);
      settle(result);
    }
    Promise.resolve()
      .then(() => work(t))
      .then(
        (value) => {
          if (controller.signal.aborted) return;
          bar.value = 1;
          line('完成', 'ok');
          end({ ok: true, value }, 'ok');
        },
        (error) => {
          if (controller.signal.aborted || error?.name === 'AbortError')
            return end({ stopped: true }, 'stopped');
          entry.error = String(error?.message || error).slice(0, 300);
          line('失败：' + entry.error, 'bad');
          end({ error }, 'error');
        },
      );
    return finished;
  }

  /** 应用设置 → 运行记录: the last tasks, their steps and times. */
  function historyModal() {
    const label = { ok: '完成', stopped: '已停止', error: '失败', interrupted: '应用在此中断' },
      rows = history();
    openModal(
      header('运行记录') +
        `<div class="modal-content"><p class="modal-copy">最近 ${KEEP} 次较长的操作（打开歌曲、导出、导入、存储明细、格式转换），以及每一步开始的时间。标为“应用在此中断”的一项，说明应用在这一步被关闭或崩溃，可截图发给开发者。</p>${
          rows.length
            ? `<ol class="task-history">${rows
                .map(
                  (r) =>
                    `<li class="${esc(r.result || '')}"><b>${esc(r.title)}</b><small>${new Date(r.at).toLocaleString()} · ${esc(label[r.result] || '')}${r.ms ? ' · ' + (r.ms / 1000).toFixed(1) + ' 秒' : ''}${r.step ? ' · 停在：' + esc(r.step) : ''}${r.error ? ' · ' + esc(r.error) : ''}</small>${
                      r.steps?.length
                        ? `<span>${r.steps.map(([s, ms]) => esc((ms / 1000).toFixed(1) + 's ' + s)).join('<br>')}</span>`
                        : ''
                    }</li>`,
                )
                .join('')}</ol>`
            : '<p class="field-hint">还没有记录。</p>'
        }<div class="modal-actions"><button type="button" id="taskHistoryClear" ${rows.length ? '' : 'disabled'}>清空记录</button></div></div>`,
    );
    $('taskHistoryClear').onclick = () => {
      write(HISTORY, null);
      historyModal();
    };
  }

  return {
    run,
    interrupted,
    history,
    note,
    historyModal,
    get busy() {
      return !!active;
    },
    stop: () => active?.stop(),
    /** Waits for a dialog that asks the user something, with the terminal out of the way. */
    aside: (promise) => (active ? active.aside(promise) : promise),
  };
})();
window.DCTask = DCTask;
