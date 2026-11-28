
const API = '/api';

let sessions = [];

let settings = {
    siteName: 'SessionBoard',
    username: 'Dionn001',
    maintenanceMode: false
};

let currentUser = null;

// ==========================================
// HELPERS
// ==========================================

function escapeHTML(value) {
    return String(value ?? '').replace(/[&<>"']/g, char => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    })[char]);
}

async function apiRequest(endpoint, options = {}) {
    const response = await fetch(`${API}${endpoint}`, {
        credentials: 'same-origin',
        ...options,
        headers: {
            ...(options.headers || {})
        }
    });

    if (response.status === 401) {
        window.location.replace('/login');
        throw new Error('Your session has expired. Please log in again.');
    }

    return response;
}

async function getErrorMessage(response, fallback) {
    try {
        const data = await response.json();
        return data.message || data.error || fallback;
    } catch {
        return fallback;
    }
}

// ==========================================
// MODAL
// ==========================================

function openModal() {
    const modal = document.getElementById('scheduleModal');

    if (modal) {
        modal.style.display = 'flex';
    }
}

function closeModal() {
    const modal = document.getElementById('scheduleModal');

    if (modal) {
        modal.style.display = 'none';
    }
}

// ==========================================
// NAVIGATION
// ==========================================

function showPage(page) {
    const target = document.getElementById(page);

    if (!target) return;

    // Do not allow navigation to admin pages for non-admins.
    if (page === 'settings' &&
        currentUser?.role !== 'admin') {
        return;
    }

    document.querySelectorAll('.page').forEach(element => {
        element.classList.remove('active');
    });

    target.classList.add('active');

    document.querySelectorAll('.menu li').forEach(item => {
        item.classList.toggle(
            'active',
            item.dataset.page === page
        );
    });

    const searchInput = document.getElementById('searchInput');

    if (searchInput) {
        searchInput.value = '';
    }

    renderSessions();
}

function initializeNavigation() {
    document.querySelectorAll('.menu li').forEach(item => {
        item.addEventListener('click', () => {
            showPage(item.dataset.page);
        });
    });

    const searchInput = document.getElementById('searchInput');

    if (searchInput) {
        searchInput.addEventListener('input', renderSessions);
    }
}

// ==========================================
// CURRENT USER / PROFILE
// ==========================================

async function loadProfile() {
    try {
        const response = await apiRequest('/me');

        if (!response.ok) {
            throw new Error(
                await getErrorMessage(
                    response,
                    'Could not load account information.'
                )
            );
        }

        currentUser = await response.json();

        // Account display
        const profileName =
            currentUser.roblox_username ||
            currentUser.email ||
            'User';

        const userProfile = document.getElementById('userProfile');
        const roleBadge = document.getElementById('roleBadge');

        if (userProfile) {
            userProfile.textContent = profileName;
        }

        if (roleBadge) {
            roleBadge.textContent =
                (currentUser.role || 'member').toUpperCase();
        }

        // Profile fields
        const emailInput = document.getElementById('profileEmail');
        const robloxInput = document.getElementById('profileRobloxUsername');
        const roleInput = document.getElementById('profileRole');
        const robloxIdInput = document.getElementById('profileRobloxId');

        if (emailInput) {
            emailInput.value = currentUser.email || '';
        }

        if (robloxInput) {
            robloxInput.value = currentUser.roblox_username || '';
        }

        if (roleInput) {
            roleInput.value = currentUser.role || 'member';
        }

        if (robloxIdInput) {
            robloxIdInput.value = currentUser.roblox_id || 'Not linked';
        }

        // Permission-based interface
    const isStaff = ['staff', 'admin'].includes(currentUser.role);
const isAdmin = currentUser.role === 'admin';

// Staff controls
document.querySelectorAll('.staff-only').forEach(element => {
    element.style.display = isStaff ? '' : 'none';
});

// Admin settings only
document.querySelectorAll('.admin-only').forEach(element => {
    element.style.display = isAdmin ? '' : 'none';
});

        renderSessions();

    } catch (error) {
        console.error('Profile loading failed:', error);

        currentUser = null;

        if (error.message !== 'Login required') {
            alert('Could not load your account. Please log in again.');
            window.location.replace('/login');
        }
    }
}

// ==========================================
// SAVE PROFILE
// ==========================================

async function saveProfile() {
    if (!currentUser) {
        alert('Please log in first.');
        return;
    }

    const input = document.getElementById('profileRobloxUsername');

    if (!input) return;

    const roblox_username = input.value.trim();

    if (!/^[a-zA-Z0-9_]{3,20}$/.test(roblox_username)) {
        alert(
            'Roblox username must be 3–20 characters and contain only letters, numbers or underscores.'
        );
        return;
    }

    try {
        const response = await apiRequest('/profile', {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ roblox_username })
        });

        if (!response.ok) {
            throw new Error(
                await getErrorMessage(response, 'Could not save profile.')
            );
        }

        const data = await response.json();

        const updatedProfile = data.profile || data;

        currentUser.roblox_username =
            updatedProfile.roblox_username || roblox_username;

        const userProfile = document.getElementById('userProfile');

        if (userProfile) {
            userProfile.textContent =
                currentUser.roblox_username;
        }

        alert('Profile updated successfully!');

    } catch (error) {
        console.error('Profile update failed:', error);
        alert(error.message);
    }
}

// ==========================================
// LOGOUT
// ==========================================

async function logout() {
    if (!confirm('Are you sure you want to log out?')) {
        return;
    }

    try {
        const response = await fetch('/auth/logout', {
            method: 'POST',
            credentials: 'same-origin'
        });

        if (!response.ok) {
            throw new Error('Logout failed.');
        }

        window.location.replace('/login');

    } catch (error) {
        console.error('Logout failed:', error);
        alert('Could not log out. Please try again.');
    }
}

// ==========================================
// LOAD SESSIONS
// ==========================================

async function loadSessions() {
    try {
        const response = await apiRequest('/sessions');

        if (!response.ok) {
            throw new Error(
                await getErrorMessage(response, 'Could not load sessions.')
            );
        }

        const data = await response.json();

        sessions = Array.isArray(data)
            ? data
            : (data.sessions || []);

        renderSessions();

    } catch (error) {
        console.error('Session loading failed:', error);

        const dashboard = document.getElementById('dashboardSessions');
        const all = document.getElementById('allSessions');

        if (dashboard) {
            dashboard.textContent = 'Could not load sessions.';
        }

        if (all) {
            all.textContent = 'Could not load sessions.';
        }
    }
}

// ==========================================
// SESSION CARDS
// ==========================================

function sessionCard(session) {
    const id = Number(session.id);

    const canManage = currentUser &&
        ['staff', 'admin'].includes(currentUser.role);

    const deleteButton = canManage && Number.isFinite(id)
        ? `
            <button
                class="btn-delete"
                onclick="deleteSession(${id})">
                Delete
            </button>
        `
        : '';

    return `
        <div class="session-item">
            <div>
                <h4>${escapeHTML(session.type)}</h4>
                <p>Host: ${escapeHTML(session.host)}</p>
                <p>Status: ${escapeHTML(session.status)}</p>
            </div>

            <div class="session-actions">
                <strong>${escapeHTML(session.time)}</strong>
                ${deleteButton}
            </div>
        </div>
    `;
}

function renderList(items, target) {
    const container = document.getElementById(target);

    if (!container) return;

    if (!items.length) {
        const canManage = currentUser &&
            ['staff', 'admin'].includes(currentUser.role);

        container.innerHTML = `
            <div class="empty-card">
                <div class="empty-icon">📅</div>
                <p>No sessions found.</p>

                ${canManage
                    ? '<button class="btn" onclick="openModal()">+ Schedule One</button>'
                    : ''
                }
            </div>
        `;

        return;
    }

    container.innerHTML = `
        <div class="session-list">
            ${items.map(sessionCard).join('')}
        </div>
    `;
}

// ==========================================
// RENDER SESSIONS
// ==========================================

function renderSessions() {
    const searchInput = document.getElementById('searchInput');

    const search = searchInput
        ? searchInput.value.trim().toLowerCase()
        : '';

    const filtered = sessions.filter(session =>
        [
            session.host,
            session.type,
            session.time,
            session.status
        ].some(value =>
            String(value ?? '').toLowerCase().includes(search)
        )
    );

    const total = document.getElementById('totalSessions');
    const scheduled = document.getElementById('scheduledSessions');
    const types = document.getElementById('sessionTypes');

    if (total) {
        total.textContent = sessions.length;
    }

    if (scheduled) {
        scheduled.textContent = sessions.filter(
            session => session.status === 'Scheduled'
        ).length;
    }

    if (types) {
        types.textContent = new Set(
            sessions.map(session => session.type).filter(Boolean)
        ).size;
    }

    renderList(
        filtered.slice().reverse().slice(0, 5),
        'dashboardSessions'
    );

    renderList(filtered, 'allSessions');
}

// ==========================================
// CREATE SESSION - STAFF
// ==========================================

async function submitSession() {
    if (!currentUser ||
        !['staff', 'admin'].includes(currentUser.role)) {
        alert('You do not have permission to create sessions.');
        return;
    }

    const hostInput = document.getElementById('hostInput');
    const typeInput = document.getElementById('typeInput');
    const timeInput = document.getElementById('timeInput');

    const host = hostInput.value.trim();
    const type = typeInput.value;
    const time = timeInput.value.trim();

    if (!host || !time) {
        alert('Please fill in all fields!');
        return;
    }

    try {
        const response = await apiRequest('/sessions', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ host, type, time })
        });

        if (!response.ok) {
            throw new Error(
                await getErrorMessage(response, 'Could not create session.')
            );
        }

        closeModal();

        hostInput.value = '';
        timeInput.value = '';

        await loadSessions();

    } catch (error) {
        console.error('Session creation failed:', error);
        alert(error.message);
    }
}

// ==========================================
// DELETE SESSION - STAFF
// ==========================================

async function deleteSession(id) {
    if (!currentUser ||
        !['staff', 'admin'].includes(currentUser.role)) {
        alert('You do not have permission to delete sessions.');
        return;
    }

    if (!confirm('Are you sure you want to delete this session?')) {
        return;
    }

    try {
        const response = await apiRequest(`/sessions/${id}`, {
            method: 'DELETE'
        });

        if (!response.ok) {
            throw new Error(
                await getErrorMessage(response, 'Could not delete session.')
            );
        }

        await loadSessions();

    } catch (error) {
        console.error('Session deletion failed:', error);
        alert(error.message);
    }
}

// ==========================================
// LOAD GLOBAL SETTINGS
// ==========================================

async function loadSettings() {
    try {
        const response = await apiRequest('/settings');

        if (!response.ok) {
            throw new Error(
                await getErrorMessage(response, 'Could not load settings.')
            );
        }

        const data = await response.json();

        settings = {
            ...settings,
            ...(data.settings || data)
        };

        const siteName = document.getElementById('siteName');
        const username = document.getElementById('username');
        const maintenance = document.getElementById('maintenanceMode');

        if (siteName) {
            siteName.value = settings.siteName || 'SessionBoard';
        }

        if (username) {
            username.value = settings.username || 'Dionn001';
        }

        if (maintenance) {
            maintenance.checked = Boolean(settings.maintenanceMode);
        }

        updateSettingsUI();

    } catch (error) {
        console.error('Settings loading failed:', error);
    }
}

// ==========================================
// UPDATE DASHBOARD BRANDING
// ==========================================

function updateSettingsUI() {
    const brand = document.getElementById('brandName');
    const user = document.getElementById('userProfile');
    const notice = document.getElementById('maintenanceNotice');
    const roleBadge = document.getElementById('roleBadge');

    if (brand) {
        brand.textContent = settings.siteName || 'SessionBoard';
    }

    if (user) {
        user.textContent =
            currentUser?.roblox_username ||
            currentUser?.email ||
            'User';
    }

    if (roleBadge) {
        roleBadge.textContent =
            (currentUser?.role || 'member').toUpperCase();
    }

    if (notice) {
        notice.style.display =
            settings.maintenanceMode ? 'block' : 'none';
    }

    document.title = settings.siteName || 'SessionBoard';
}

// ==========================================
// SAVE GLOBAL SETTINGS - ADMIN
// ==========================================

async function saveSettings() {
    if (!currentUser || currentUser.role !== 'admin') {
        alert('Only administrators can change global settings.');
        return;
    }

    const siteNameInput = document.getElementById('siteName');
    const usernameInput = document.getElementById('username');
    const maintenanceInput = document.getElementById('maintenanceMode');

    const newSettings = {
        siteName: siteNameInput.value.trim(),
        username: usernameInput.value.trim(),
        maintenanceMode: maintenanceInput.checked
    };

    if (!newSettings.siteName || !newSettings.username) {
        alert('Please fill in all fields!');
        return;
    }

    try {
        const response = await apiRequest('/settings', {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(newSettings)
        });

        if (!response.ok) {
            throw new Error(
                await getErrorMessage(response, 'Could not save settings.')
            );
        }

        const data = await response.json();

        settings = {
            ...settings,
            ...(data.settings || data)
        };

        updateSettingsUI();

        alert('Settings saved successfully!');

    } catch (error) {
        console.error('Settings save failed:', error);
        alert(error.message);
    }
}

// ==========================================
// INITIALIZE DASHBOARD
// ==========================================

async function init() {
    initializeNavigation();

    await loadProfile();

    if (!currentUser) {
        return;
    }

    await Promise.all([
        loadSessions(),
        loadSettings()
    ]);
}

document.addEventListener('DOMContentLoaded', init);
