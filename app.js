/* ============================================================
   FAROL — app.js
   Full logic: auth, CRUD, import xlsx, column config, drag & drop
   ============================================================ */

// ---- CONSTANTS ----
const ALL_COLUMNS = [
  { key: 'placa',    label: 'Placa' },
  { key: 'tipo',     label: 'Manutenção' },
  { key: 'oficina',  label: 'Oficina' },
  { key: 'processo', label: 'Status' },
  { key: 'checkin',  label: 'Data Check-in' },
  { key: 'tempo',    label: 'Tempo (Dias)' },
];

const STATUS_LIST = [
  { id: 'check-in', label: 'Check-in' },
  { id: 'orcamento', label: 'Orçamento' },
  { id: 'analise_unidas', label: 'Em Análise Unidas' },
  { id: 'aprovacao_cliente', label: 'Em Aprovação do Cliente' },
  { id: 'orcamento_aprovado', label: 'Orçamento Aprovado' },
  { id: 'execucao', label: 'Em Execução do Serviço' },
  { id: 'liberado', label: 'Liberado' }
];

const MAINTENANCE_TYPES = [
  'Manutenção Corretiva',
  'Manutenção Preventiva',
  'Manutenção Mecânica'
];

// ---- STATE ----
let state = loadState();
let currentUser   = null;
let editingIndex  = null;
let deleteIndex   = null;
let importBuffer  = [];
let sortableInstance = null;

// ---- PERSISTENCE ----
function loadState() {
  try {
    const raw = localStorage.getItem('farol_state');
    if (raw) {
        const parsed = JSON.parse(raw);
        // Migração de status antigos para os novos se necessário
        if (parsed.vehicles) {
            parsed.vehicles.forEach(v => {
                if (!STATUS_LIST.find(s => s.id === v.processo)) {
                    v.processo = 'check-in';
                }
            });
        }
        return parsed;
    }
  } catch (e) {}
  return {
    vehicles: getSampleData(),
    visibleColumns: ['placa', 'tipo', 'oficina', 'processo', 'tempo'],
    users: [{ username: 'unidas', password: '1973', role: 'admin', name: 'Unidas' }]
  };
}

function saveState() {
  localStorage.setItem('farol_state', JSON.stringify(state));
}

function getSampleData() {
  const today = new Date().toISOString().split('T')[0];
  return [
    { placa: 'ABC-1234', tipo: 'Manutenção Corretiva', oficina: 'Oficina A', processo: 'check-in', checkin: today, tempo: 0 },
    { placa: 'XYZ-5678', tipo: 'Manutenção Preventiva', oficina: 'Oficina B', processo: 'check-in', checkin: today, tempo: 0 },
  ];
}

// ---- UTILS ----
function calculateDays(checkinDate) {
    if (!checkinDate) return 0;
    const start = new Date(checkinDate);
    const today = new Date('2026-04-16'); // Usando a data fixa solicitada: 16/04/2026
    
    // Zerar horas para comparar apenas datas
    start.setHours(0,0,0,0);
    today.setHours(0,0,0,0);
    
    const diffTime = today - start;
    const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));
    
    return diffDays < 0 ? 0 : diffDays;
}

function updateAllVehicleTimes() {
    state.vehicles.forEach(v => {
        v.tempo = calculateDays(v.checkin);
    });
}

// ---- AUTH ----
function doLogin() {
  const u = document.getElementById('loginUser').value.trim();
  const p = document.getElementById('loginPass').value;
    const user = (state.users || []).find(x => x.username === u && x.password === p);
  if (!user) {
    document.getElementById('loginError').classList.remove('hidden');
    return;
  }
  currentUser = user;
  document.getElementById('loginError').classList.add('hidden');
  document.getElementById('loginScreen').classList.remove('active');
  document.getElementById('appScreen').classList.add('active');
  document.getElementById('sidebarUserName').textContent = user.name;
  document.getElementById('sidebarUserRole').textContent = user.role.toUpperCase();

  document.querySelectorAll('.admin-only').forEach(el => {
    el.style.display = user.role === 'admin' ? 'flex' : 'none';
  });

  updateAllVehicleTimes();
  switchView('dashboard');
}

function doLogout() {
  currentUser = null;
  document.getElementById('appScreen').classList.remove('active');
  document.getElementById('loginScreen').classList.add('active');
}

// ---- NAVIGATION ----
function switchView(name) {
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
  document.getElementById('view-' + name).classList.add('active');
  document.querySelector(`[data-view="${name}"]`)?.classList.add('active');

  if (name === 'dashboard')  renderDashboard();
  if (name === 'vehicles')   renderVehiclesTable();
  if (name === 'manage')     renderManageTable();
  if (name === 'columns')    renderColumnsConfig();
}

// ---- DASHBOARD ----
function renderDashboard() {
  const vehicles = state.vehicles;
  const statsGrid = document.getElementById('dashboardStats');
  
  let html = `
    <div class="stat-card stat-total">
      <div class="stat-label">Total de Veículos</div>
      <div class="stat-value">${vehicles.length}</div>
    </div>
  `;

  STATUS_LIST.forEach(status => {
    const count = vehicles.filter(v => v.processo === status.id).length;
    html += `
      <div class="stat-card stat-${status.id}">
        <div class="stat-label">${status.label}</div>
        <div class="stat-value">${count}</div>
      </div>
    `;
  });

  statsGrid.innerHTML = html;
  document.getElementById('recentTable').innerHTML = buildTable(vehicles.slice(-5).reverse(), false);
}

// ---- VEHICLES TABLE ----
function renderVehiclesTable(filter = '') {
  const vehicles = filter
    ? state.vehicles.filter(v =>
        Object.values(v).some(val => String(val).toLowerCase().includes(filter.toLowerCase()))
      )
    : state.vehicles;
  document.getElementById('vehiclesTable').innerHTML = buildTable(vehicles, false);
}

function filterVehicles() {
  renderVehiclesTable(document.getElementById('searchInput').value);
}

function clearSearch() {
  document.getElementById('searchInput').value = '';
  renderVehiclesTable();
}

// ---- TABLE BUILDER ----
function buildTable(data, isAdmin = false) {
  if (!data || data.length === 0) {
    return `<div class="empty-state"><div class="empty-icon">◈</div><p>Nenhum registro encontrado</p></div>`;
  }

  const colsKeys = state.visibleColumns;
  const colDefs = colsKeys.map(key => ALL_COLUMNS.find(c => c.key === key)).filter(Boolean);

  let html = '<table><thead><tr>';
  colDefs.forEach(c => { html += `<th>${c.label}</th>`; });
  if (isAdmin) html += '<th>Ações</th>';
  html += '</tr></thead><tbody>';

  data.forEach((v, i) => {
    const realIndex = state.vehicles.indexOf(v);
    html += '<tr>';
    colDefs.forEach(c => {
      let val = v[c.key];
      if (c.key === 'placa') {
        html += `<td class="plate-cell">${esc(val || '—')}</td>`;
      } else if (c.key === 'processo') {
        const s = STATUS_LIST.find(st => st.id === val) || STATUS_LIST[0];
        html += `<td><span class="status-badge status-${s.id}">${s.label}</span></td>`;
      } else if (c.key === 'tempo') {
        html += `<td>${val} dias</td>`;
      } else if (c.key === 'checkin' && val) {
        const [y, m, d] = val.split('-');
        html += `<td>${d}/${m}/${y}</td>`;
      } else {
        html += `<td>${esc(val || '—')}</td>`;
      }
    });
    if (isAdmin) {
      html += `<td>
        <button class="action-btn" onclick="openEditModal(${realIndex})">Editar</button>
        <button class="action-btn del" onclick="askDelete(${realIndex})">Remover</button>
      </td>`;
    }
    html += '</tr>';
  });

  html += '</tbody></table>';
  return html;
}

function esc(str) {
  return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}

// ---- PRINT ----
function printFilteredData() {
    const filter = document.getElementById('searchInput').value;
    const vehicles = filter
      ? state.vehicles.filter(v =>
          Object.values(v).some(val => String(val).toLowerCase().includes(filter.toLowerCase()))
        )
      : state.vehicles;

    const printWindow = window.open('', '_blank');
    const colsKeys = state.visibleColumns;
    const colDefs = colsKeys.map(key => ALL_COLUMNS.find(c => c.key === key)).filter(Boolean);

    let tableHtml = '<table border="1" style="width:100%; border-collapse: collapse; font-family: sans-serif;"><thead><tr>';
    colDefs.forEach(c => { tableHtml += `<th style="padding: 8px; background: #eee;">${c.label}</th>`; });
    tableHtml += '</tr></thead><tbody>';

    vehicles.forEach(v => {
        tableHtml += '<tr>';
        colDefs.forEach(c => {
            let val = v[c.key];
            if (c.key === 'processo') {
                val = (STATUS_LIST.find(st => st.id === val) || STATUS_LIST[0]).label;
            } else if (c.key === 'tempo') {
                val = val + ' dias';
            } else if (c.key === 'checkin' && val) {
                const [y, m, d] = val.split('-');
                val = `${d}/${m}/${y}`;
            }
            tableHtml += `<td style="padding: 8px;">${val || '—'}</td>`;
        });
        tableHtml += '</tr>';
    });
    tableHtml += '</tbody></table>';

    printWindow.document.write(`
        <html>
            <head><title>Relatório de Veículos - FAROL</title></head>
            <body>
                <h1>Relatório de Veículos</h1>
                <p>Data de geração: ${new Date().toLocaleString()}</p>
                ${tableHtml}
                <script>window.onload = function() { window.print(); window.close(); }</script>
            </body>
        </html>
    `);
    printWindow.document.close();
}

// ---- MANAGE ----
function renderManageTable() {
  document.getElementById('manageTable').innerHTML = buildTable(state.vehicles, true);
}

function openAddModal() {
  editingIndex = null;
  document.getElementById('modalTitle').textContent = 'Novo Veículo';
  document.getElementById('modalBody').innerHTML = buildForm({});
  document.getElementById('modal').classList.remove('hidden');
}

function openEditModal(idx) {
  editingIndex = idx;
  document.getElementById('modalTitle').textContent = 'Editar Veículo';
  document.getElementById('modalBody').innerHTML = buildForm(state.vehicles[idx]);
  document.getElementById('modal').classList.remove('hidden');
}

function buildForm(v) {
  const today = new Date().toISOString().split('T')[0];
  return `
    <div class="form-group">
      <label>Placa</label>
      <input type="text" id="f_placa" value="${esc(v.placa || '')}" placeholder="ABC-1234" />
    </div>
    <div class="form-group">
      <label>Manutenção</label>
      <select id="f_tipo">
        ${MAINTENANCE_TYPES.map(t => `<option value="${t}" ${v.tipo === t ? 'selected' : ''}>${t}</option>`).join('')}
      </select>
    </div>
    <div class="form-group">
      <label>Oficina</label>
      <input type="text" id="f_oficina" value="${esc(v.oficina || '')}" placeholder="Nome da oficina" />
    </div>
    <div class="form-group">
      <label>Status</label>
      <select id="f_processo">
        ${STATUS_LIST.map(s => `<option value="${s.id}" ${v.processo === s.id ? 'selected' : ''}>${s.label}</option>`).join('')}
      </select>
    </div>
    <div class="form-group">
      <label>Data Check-in</label>
      <input type="date" id="f_checkin" value="${v.checkin || today}" />
    </div>
  `;
}

function saveRecord() {
  const placa = document.getElementById('f_placa').value.trim();
  if (!placa) { showToast('Placa é obrigatória.', 'error'); return; }

  const checkin = document.getElementById('f_checkin').value;
  const record = {
    placa:    placa,
    tipo:     document.getElementById('f_tipo').value.trim(),
    oficina:  document.getElementById('f_oficina').value.trim(),
    processo: document.getElementById('f_processo').value,
    checkin:  checkin,
    tempo:    calculateDays(checkin)
  };

  if (editingIndex !== null) {
    state.vehicles[editingIndex] = record;
    showToast('Registro atualizado.', 'success');
  } else {
    state.vehicles.push(record);
    showToast('Veículo adicionado.', 'success');
  }

  saveState();
  closeModal();
  renderManageTable();
}

function closeModal() {
  document.getElementById('modal').classList.add('hidden');
}

// ---- DELETE ----
function askDelete(idx) {
  deleteIndex = idx;
  document.getElementById('confirmModal').classList.remove('hidden');
}

function executeDelete() {
  if (deleteIndex !== null) {
    state.vehicles.splice(deleteIndex, 1);
    saveState();
    renderManageTable();
    showToast('Veículo removido.', 'success');
    deleteIndex = null;
  }
  closeConfirm();
}

function closeConfirm() {
  document.getElementById('confirmModal').classList.add('hidden');
}

// ---- IMPORT ----
function onDragOver(e) { e.preventDefault(); document.getElementById('importZone').classList.add('dragover'); }
function onDrop(e) {
  e.preventDefault();
  document.getElementById('importZone').classList.remove('dragover');
  const file = e.dataTransfer.files[0];
  if (file) processXlsxFile(file);
}
function handleFileImport(e) {
  const file = e.target.files[0];
  if (file) processXlsxFile(file);
  e.target.value = '';
}

function processXlsxFile(file) {
  const reader = new FileReader();
  reader.onload = function(e) {
    try {
      const wb = XLSX.read(e.target.result, { type: 'array' });
      const sheet = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json(sheet);

      importBuffer = rows.map(row => {
        const normalized = {};
        Object.keys(row).forEach(k => {
          const kl = k.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
          if (kl.includes('placa')) normalized.placa = String(row[k]);
          else if (kl.includes('tipo') || kl.includes('modelo')) normalized.tipo = String(row[k]);
          else if (kl.includes('ofic')) normalized.oficina = String(row[k]);
          else if (kl.includes('proc') || kl.includes('status')) {
              const val = String(row[k]).toLowerCase();
              const found = STATUS_LIST.find(s => s.label.toLowerCase().includes(val) || s.id.includes(val));
              normalized.processo = found ? found.id : 'check-in';
          }
          else if (kl.includes('check-in') || kl.includes('abertura')) {
              let d = row[k];
              if (typeof d === 'number') { // Excel date
                const date = new Date(Math.round((d - 25569) * 86400 * 1000));
                normalized.checkin = date.toISOString().split('T')[0];
              } else {
                normalized.checkin = String(d);
              }
          }
        });
        const checkin = normalized.checkin || new Date().toISOString().split('T')[0];
        return {
            placa: normalized.placa || '',
            tipo: normalized.tipo || 'Manutenção Corretiva',
            oficina: normalized.oficina || '',
            processo: normalized.processo || 'check-in',
            checkin: checkin,
            tempo: calculateDays(checkin)
        };
      });

      document.getElementById('importPreview').innerHTML = `<h4>${importBuffer.length} registros encontrados</h4>` + buildTable(importBuffer.slice(0, 5), false);
      document.getElementById('importPreview').classList.remove('hidden');
      document.getElementById('importActions').classList.remove('hidden');
    } catch (err) {
      showToast('Erro ao ler o arquivo.', 'error');
    }
  };
  reader.readAsArrayBuffer(file);
}

function confirmImport(mode) {
  if (mode === 'replace') state.vehicles = importBuffer.slice();
  else state.vehicles = state.vehicles.concat(importBuffer);
  saveState();
  importBuffer = [];
  document.getElementById('importPreview').classList.add('hidden');
  document.getElementById('importActions').classList.add('hidden');
  showToast('Importação concluída.', 'success');
}

// ---- COLUMNS CONFIG (DRAG & DROP) ----
function renderColumnsConfig() {
  const activeKeys = state.visibleColumns;
  const grid = document.getElementById('columnsGrid');
  
  // Criar lista de todas as colunas na ordem salva ou padrão
  const allOrdered = [...activeKeys];
  ALL_COLUMNS.forEach(c => { if(!allOrdered.includes(c.key)) allOrdered.push(c.key); });

  grid.innerHTML = allOrdered.map(key => {
    const c = ALL_COLUMNS.find(col => col.key === key);
    const isActive = activeKeys.includes(key);
    return `
      <div class="col-toggle ${isActive ? 'active' : ''}" data-key="${key}" onclick="toggleColumn('${key}')">
        <div class="toggle-box">${isActive ? '✓' : ''}</div>
        <span class="col-name">${c.label}</span>
        <span class="drag-handle" style="margin-left:auto; cursor:move;">☰</span>
      </div>
    `;
  }).join('');

  if (sortableInstance) sortableInstance.destroy();
  sortableInstance = new Sortable(grid, {
    handle: '.drag-handle',
    animation: 150,
    onEnd: () => {
        const newOrder = Array.from(grid.querySelectorAll('.col-toggle'))
                             .filter(el => el.classList.contains('active'))
                             .map(el => el.dataset.key);
        state.visibleColumns = newOrder;
    }
  });
}

function toggleColumn(key) {
  const idx = state.visibleColumns.indexOf(key);
  if (idx >= 0) {
    if (state.visibleColumns.length <= 1) { showToast('Mantenha ao menos uma coluna ativa.', 'error'); return; }
    state.visibleColumns.splice(idx, 1);
  } else {
    // Adicionar ao final da ordem atual
    state.visibleColumns.push(key);
  }
  renderColumnsConfig();
}

function saveColumnsConfig() {
  saveState();
  showToast('Configuração salva.', 'success');
}

// ---- TOAST ----
function showToast(msg, type = '') {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.className = `toast ${type}`;
  t.classList.remove('hidden');
  clearTimeout(window._toastTimer);
  window._toastTimer = setTimeout(() => t.classList.add('hidden'), 3000);
}

// ---- INIT ----
document.addEventListener('DOMContentLoaded', () => {
    const toggleBtn = document.getElementById('toggleSidebar');
    const sidebar = document.querySelector('.sidebar');
    
    if (toggleBtn) {
        toggleBtn.addEventListener('click', () => {
            sidebar.classList.toggle('collapsed');
            toggleBtn.innerHTML = sidebar.classList.contains('collapsed') ? '☰' : '✕';
        });
    }
});

document.addEventListener('keydown', e => {
  if (e.key === 'Enter' && document.getElementById('loginScreen').classList.contains('active')) doLogin();
});
