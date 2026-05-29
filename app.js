const STORAGE_KEY = 'crm_contacts';

const SEED = [
  { id: uid(), name: 'Alice Johnson', email: 'alice@acme.com', phone: '+1 555 100 2000', company: 'Acme Corp', status: 'active' },
  { id: uid(), name: 'Bob Martinez', email: 'bob@example.com', phone: '+1 555 300 4000', company: 'Example Inc', status: 'lead' },
  { id: uid(), name: 'Carol White', email: 'carol@widgets.io', phone: '', company: 'Widgets IO', status: 'inactive' },
];

function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2);
}

function loadContacts() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

function saveContacts(contacts) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(contacts));
}

let contacts = loadContacts() ?? [...SEED.map(c => ({ ...c, id: uid() }))];
saveContacts(contacts);

let searchTerm = '';
let pendingDeleteId = null;

// DOM refs
const tbody = document.getElementById('contacts-body');
const emptyState = document.getElementById('empty-state');
const countEl = document.getElementById('count');
const searchEl = document.getElementById('search');
const modalOverlay = document.getElementById('modal-overlay');
const deleteOverlay = document.getElementById('delete-overlay');
const form = document.getElementById('contact-form');
const modalTitle = document.getElementById('modal-title');
const deleteName = document.getElementById('delete-name');

function statusBadge(status) {
  const labels = { lead: 'Lead', active: 'Active', inactive: 'Inactive' };
  return `<span class="badge badge-${status}">${labels[status] ?? status}</span>`;
}

function renderTable() {
  const term = searchTerm.toLowerCase();
  const filtered = term
    ? contacts.filter(c =>
        c.name.toLowerCase().includes(term) ||
        c.email.toLowerCase().includes(term) ||
        (c.company || '').toLowerCase().includes(term)
      )
    : contacts;

  countEl.textContent = `${filtered.length} contact${filtered.length !== 1 ? 's' : ''}`;

  if (filtered.length === 0) {
    tbody.innerHTML = '';
    emptyState.classList.remove('hidden');
    return;
  }
  emptyState.classList.add('hidden');

  tbody.innerHTML = filtered.map(c => `
    <tr>
      <td><strong>${esc(c.name)}</strong></td>
      <td><a href="mailto:${esc(c.email)}">${esc(c.email)}</a></td>
      <td>${esc(c.phone || '—')}</td>
      <td>${esc(c.company || '—')}</td>
      <td>${statusBadge(c.status)}</td>
      <td>
        <button class="btn btn-secondary btn-sm" onclick="openEdit('${c.id}')">Edit</button>
        <button class="btn btn-danger btn-sm" style="margin-left:6px" onclick="openDelete('${c.id}')">Delete</button>
      </td>
    </tr>
  `).join('');
}

function esc(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function openAdd() {
  modalTitle.textContent = 'Add Contact';
  form.reset();
  document.getElementById('contact-id').value = '';
  modalOverlay.classList.remove('hidden');
  document.getElementById('field-name').focus();
}

function openEdit(id) {
  const c = contacts.find(x => x.id === id);
  if (!c) return;
  modalTitle.textContent = 'Edit Contact';
  document.getElementById('contact-id').value = c.id;
  document.getElementById('field-name').value = c.name;
  document.getElementById('field-email').value = c.email;
  document.getElementById('field-phone').value = c.phone;
  document.getElementById('field-company').value = c.company;
  document.getElementById('field-status').value = c.status;
  modalOverlay.classList.remove('hidden');
  document.getElementById('field-name').focus();
}

function closeModal() {
  modalOverlay.classList.add('hidden');
  clearErrors();
}

function openDelete(id) {
  const c = contacts.find(x => x.id === id);
  if (!c) return;
  pendingDeleteId = id;
  deleteName.textContent = c.name;
  deleteOverlay.classList.remove('hidden');
}

function closeDelete() {
  deleteOverlay.classList.add('hidden');
  pendingDeleteId = null;
}

function clearErrors() {
  document.querySelectorAll('input.error').forEach(el => el.classList.remove('error'));
}

form.addEventListener('submit', e => {
  e.preventDefault();
  clearErrors();

  const nameEl = document.getElementById('field-name');
  const emailEl = document.getElementById('field-email');
  let valid = true;

  if (!nameEl.value.trim()) { nameEl.classList.add('error'); valid = false; }
  if (!emailEl.value.trim() || !emailEl.checkValidity()) { emailEl.classList.add('error'); valid = false; }
  if (!valid) return;

  const id = document.getElementById('contact-id').value;
  const data = {
    name: nameEl.value.trim(),
    email: emailEl.value.trim(),
    phone: document.getElementById('field-phone').value.trim(),
    company: document.getElementById('field-company').value.trim(),
    status: document.getElementById('field-status').value,
  };

  if (id) {
    contacts = contacts.map(c => c.id === id ? { ...c, ...data } : c);
  } else {
    contacts.push({ id: uid(), ...data });
  }

  saveContacts(contacts);
  renderTable();
  closeModal();
});

document.getElementById('btn-add').addEventListener('click', openAdd);
document.getElementById('modal-close').addEventListener('click', closeModal);
document.getElementById('btn-cancel').addEventListener('click', closeModal);
document.getElementById('btn-delete-cancel').addEventListener('click', closeDelete);

document.getElementById('btn-delete-confirm').addEventListener('click', () => {
  if (!pendingDeleteId) return;
  contacts = contacts.filter(c => c.id !== pendingDeleteId);
  saveContacts(contacts);
  renderTable();
  closeDelete();
});

modalOverlay.addEventListener('click', e => { if (e.target === modalOverlay) closeModal(); });
deleteOverlay.addEventListener('click', e => { if (e.target === deleteOverlay) closeDelete(); });

searchEl.addEventListener('input', () => {
  searchTerm = searchEl.value;
  renderTable();
});

document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { closeModal(); closeDelete(); }
});

// expose for inline onclick
window.openEdit = openEdit;
window.openDelete = openDelete;

renderTable();
