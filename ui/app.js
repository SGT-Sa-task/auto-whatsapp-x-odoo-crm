const invoke =
  window.__TAURI__ && window.__TAURI__.core
    ? window.__TAURI__.core.invoke
    : async () => {
        throw new Error('Tauri IPC is unavailable outside the Desktop Shell.');
      };

const listen =
  window.__TAURI__ && window.__TAURI__.event
    ? window.__TAURI__.event.listen
    : async () => () => {};

const el = (id) => document.getElementById(id);

let isAuthenticated = false;

function setFeedback(text, isError = false) {
  const banner = el('conn-feedback');
  if (!text) {
    banner.classList.add('hidden');
    return;
  }
  banner.textContent = text;
  banner.classList.toggle('error', isError);
  banner.classList.remove('hidden');
}

function renderStatus(status) {
  isAuthenticated = Boolean(status.connected && status.authenticated);
  const pill = el('status-pill');
  pill.className = 'pill';

  if (isAuthenticated) {
    pill.classList.add('pill-ready');
    pill.textContent = `Connected (${status.profile_name})`;
  } else if (status.connected) {
    pill.classList.add('pill-warn');
    pill.textContent = 'Reachable (Check API Key)';
  } else {
    pill.classList.add('pill-error');
    pill.textContent = 'Disconnected';
  }

  el('metric-conn').textContent = status.message || (isAuthenticated ? 'Connected' : 'Disconnected');
  el('metric-version').textContent = status.server_version ? `v${status.server_version}` : '--';
  el('meta-latency').textContent =
    typeof status.latency_ms === 'number' ? `${status.latency_ms} ms` : '--';

  if (status.paths) {
    el('path-config').textContent = status.paths.config_dir || '--';
    el('path-logs').textContent = status.paths.logs_dir || '--';
  }
}

async function loadConfig() {
  try {
    const cfg = await invoke('get_connection_config');
    el('cfg-env').value = cfg.environment || 'local-docker';
    el('cfg-profile').value = cfg.profile_name || 'Local Docker';
    el('cfg-url').value = cfg.server_url || 'http://127.0.0.1:8080';
    el('cfg-key').value = cfg.api_key || '';
  } catch (err) {
    setFeedback(`Failed to load connection config: ${err}`, true);
  }
}

async function refreshStatus() {
  try {
    const status = await invoke('get_client_status');
    renderStatus(status);
    if (status.connected && status.authenticated) {
      await refreshInstances();
    }
  } catch (err) {
    setFeedback(String(err), true);
  }
}

async function runTestConnection() {
  setFeedback('Testing connection to Evolution API...');
  try {
    const res = await invoke('test_connection');
    await refreshStatus();
    setFeedback(res.message, !res.authenticated);
    await refreshLogs();
  } catch (err) {
    setFeedback(String(err), true);
  }
}

function normalizeInstances(raw) {
  if (Array.isArray(raw)) return raw;
  if (raw && Array.isArray(raw.instances)) return raw.instances;
  return [];
}

function getInstanceName(item) {
  return (
    item.name ||
    item.instanceName ||
    (item.instance && item.instance.instanceName) ||
    'unknown'
  );
}

function getInstanceState(item) {
  return (
    item.connectionStatus ||
    item.state ||
    (item.instance && item.instance.status) ||
    'unknown'
  );
}

async function refreshInstances() {
  const container = el('instances-list');
  if (!isAuthenticated) {
    container.innerHTML = '<p class="muted">Connect and authenticate to manage instances.</p>';
    return;
  }

  try {
    const raw = await invoke('list_instances');
    const list = normalizeInstances(raw);
    if (list.length === 0) {
      container.innerHTML =
        '<p class="muted">No WhatsApp instances found. Create one above to get a QR code.</p>';
      return;
    }

    container.innerHTML = '';
    for (const item of list) {
      const name = getInstanceName(item);
      const state = getInstanceState(item);

      if (!el('msg-instance').value.trim()) {
        el('msg-instance').value = name;
      }

      const row = document.createElement('div');
      row.className = 'instance-item';

      const meta = document.createElement('div');
      meta.className = 'instance-meta';
      const title = document.createElement('strong');
      title.textContent = name;
      const sub = document.createElement('span');
      sub.className = 'muted';
      sub.textContent = `State: ${state}`;
      meta.appendChild(title);
      meta.appendChild(sub);

      const actions = document.createElement('div');
      actions.className = 'instance-actions';

      const btnConnect = document.createElement('button');
      btnConnect.className = 'btn btn-primary';
      btnConnect.textContent = 'QR / Connect';
      btnConnect.onclick = () => connectAndShowQr(name);

      const btnState = document.createElement('button');
      btnState.className = 'btn btn-secondary';
      btnState.textContent = 'Check';
      btnState.onclick = () => checkInstanceState(name);

      const btnLogout = document.createElement('button');
      btnLogout.className = 'btn btn-secondary';
      btnLogout.textContent = 'Logout';
      btnLogout.onclick = () => logoutInstance(name);

      const btnDelete = document.createElement('button');
      btnDelete.className = 'btn btn-danger';
      btnDelete.textContent = 'Delete';
      btnDelete.onclick = () => deleteInstance(name);

      actions.appendChild(btnConnect);
      actions.appendChild(btnState);
      actions.appendChild(btnLogout);
      actions.appendChild(btnDelete);

      row.appendChild(meta);
      row.appendChild(actions);
      container.appendChild(row);
    }
  } catch (err) {
    container.innerHTML = `<p class="muted">Unable to fetch instances: ${String(err)}</p>`;
  }
}

async function connectAndShowQr(instanceName) {
  const qrPanel = el('qr-panel');
  const qrImg = el('qr-image');
  const qrText = el('qr-code-text');
  const qrHint = el('qr-hint');

  el('qr-title').textContent = `Connect Instance: ${instanceName}`;
  el('msg-instance').value = instanceName;
  qrPanel.classList.remove('hidden');
  qrImg.classList.add('hidden');
  qrText.classList.add('hidden');
  qrHint.textContent = 'Requesting QR / pairing status from Evolution API...';

  try {
    const res = await invoke('connect_instance', { instanceName });
    const base64 = res.base64 || (res.qrcode && res.qrcode.base64);
    const pairingCode = res.pairingCode;
    const code = res.code;

    if (base64) {
      qrImg.src = base64.startsWith('data:') ? base64 : `data:image/png;base64,${base64}`;
      qrImg.classList.remove('hidden');
      qrHint.textContent = 'Open WhatsApp > Linked Devices > Link a Device and scan this QR code.';
    } else if (pairingCode || code) {
      qrText.textContent = pairingCode ? `Pairing Code: ${pairingCode}` : `Code: ${code}`;
      qrText.classList.remove('hidden');
      qrHint.textContent = 'Use the pairing code above or check connection state.';
    } else {
      qrText.textContent = JSON.stringify(res, null, 2);
      qrText.classList.remove('hidden');
      qrHint.textContent = 'Instance response received.';
    }
  } catch (err) {
    qrHint.textContent = `Failed to connect instance: ${err}`;
  }
}

async function checkInstanceState(instanceName) {
  try {
    const res = await invoke('get_instance_status', { instanceName });
    const state = (res.instance && res.instance.state) || JSON.stringify(res);
    el('qr-panel').classList.remove('hidden');
    el('qr-title').textContent = `Status: ${instanceName}`;
    el('qr-image').classList.add('hidden');
    el('qr-code-text').textContent = `Connection State: ${state}`;
    el('qr-code-text').classList.remove('hidden');
    el('qr-hint').textContent = '';
    await refreshInstances();
  } catch (err) {
    setFeedback(`Failed to check state: ${err}`, true);
  }
}

async function logoutInstance(instanceName) {
  try {
    await invoke('logout_instance', { instanceName });
    await refreshInstances();
  } catch (err) {
    setFeedback(`Failed to logout instance: ${err}`, true);
  }
}

async function deleteInstance(instanceName) {
  try {
    await invoke('delete_instance', { instanceName });
    el('qr-panel').classList.add('hidden');
    await refreshInstances();
  } catch (err) {
    setFeedback(`Failed to delete instance: ${err}`, true);
  }
}

async function refreshLogs() {
  try {
    const logs = await invoke('get_recent_logs', { maxLines: 120 });
    const viewer = el('log-viewer');
    viewer.textContent = logs.shell || '(no log lines yet)';
    viewer.scrollTop = viewer.scrollHeight;
  } catch (err) {
    el('log-viewer').textContent = `Failed to load logs: ${err}`;
  }
}

el('cfg-env').addEventListener('change', (e) => {
  if (e.target.value === 'local-docker') {
    el('cfg-profile').value = 'Local Docker';
    if (!el('cfg-url').value || el('cfg-url').value.startsWith('https://')) {
      el('cfg-url').value = 'http://127.0.0.1:8080';
    }
  } else {
    el('cfg-profile').value = 'VPS Caddy HTTPS';
    if (el('cfg-url').value === 'http://127.0.0.1:8080') {
      el('cfg-url').value = 'https://';
    }
  }
});

el('btn-toggle-key').addEventListener('click', () => {
  const input = el('cfg-key');
  const isPwd = input.type === 'password';
  input.type = isPwd ? 'text' : 'password';
  el('btn-toggle-key').textContent = isPwd ? 'Hide' : 'Show';
});

el('config-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = el('btn-save-test');
  btn.disabled = true;
  try {
    const saved = await invoke('save_connection_config', {
      config: {
        environment: el('cfg-env').value,
        profile_name: el('cfg-profile').value.trim(),
        server_url: el('cfg-url').value.trim(),
        api_key: el('cfg-key').value.trim(),
      },
    });
    el('cfg-url').value = saved.server_url;
    await runTestConnection();
  } catch (err) {
    setFeedback(String(err), true);
  } finally {
    btn.disabled = false;
  }
});

el('create-instance-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = el('instance-name-input');
  const instanceName = input.value.trim();
  if (!instanceName) return;

  const btn = el('btn-create-instance');
  btn.disabled = true;
  try {
    const res = await invoke('create_instance', { instanceName, qrcode: true });
    input.value = '';
    el('msg-instance').value = instanceName;
    await refreshInstances();
    if (res && res.qrcode && res.qrcode.base64) {
      el('qr-panel').classList.remove('hidden');
      el('qr-title').textContent = `Connect Instance: ${instanceName}`;
      el('qr-image').src = res.qrcode.base64.startsWith('data:')
        ? res.qrcode.base64
        : `data:image/png;base64,${res.qrcode.base64}`;
      el('qr-image').classList.remove('hidden');
      el('qr-code-text').classList.add('hidden');
      el('qr-hint').textContent = 'Scan QR code with WhatsApp Linked Devices.';
    } else {
      await connectAndShowQr(instanceName);
    }
  } catch (err) {
    setFeedback(`Create instance failed: ${err}`, true);
  } finally {
    btn.disabled = false;
  }
});

el('send-msg-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = el('btn-send-msg');
  const output = el('msg-result');
  btn.disabled = true;
  output.classList.remove('hidden');
  output.textContent = 'Sending message...';

  try {
    const res = await invoke('send_test_message', {
      instanceName: el('msg-instance').value.trim(),
      number: el('msg-number').value.trim(),
      text: el('msg-text').value.trim(),
    });
    output.textContent = JSON.stringify(res, null, 2);
    await refreshLogs();
  } catch (err) {
    output.textContent = `Error: ${err}`;
  } finally {
    btn.disabled = false;
  }
});

el('btn-test-conn-top').addEventListener('click', runTestConnection);
el('btn-refresh-instances').addEventListener('click', refreshInstances);
el('btn-refresh-logs').addEventListener('click', refreshLogs);
el('btn-close-qr').addEventListener('click', () => el('qr-panel').classList.add('hidden'));
el('btn-open-logs').addEventListener('click', () => invoke('open_logs_folder'));
el('btn-quit').addEventListener('click', () => invoke('quit_app'));

listen('client-status', (event) => {
  if (event && event.payload) {
    renderStatus(event.payload);
    if (event.payload.connected && event.payload.authenticated) {
      refreshInstances();
    }
  }
});

loadConfig().then(refreshStatus);
refreshLogs();
setInterval(refreshLogs, 8000);
