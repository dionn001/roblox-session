
const express = require('express');
const path = require('path');
const fs = require('fs');

const app = express();
const PORT = process.env.PORT || 10000;

// ==========================================
// SUPABASE CONFIGURATION
// ==========================================

const SUPABASE_URL = 'https://kdlbqyzxpsyutgszhezn.supabase.co';
const SUPABASE_KEY = 'sb_publishable_w4JgdmOuebmdvO6jJVEZnw_l9TWmkkw';

const SUPABASE = SUPABASE_URL.replace(/\/+$/, '');

const DATA_FILE = path.join(__dirname, 'data.json');

// ==========================================
// ROLES
// ==========================================

const ROLE_LEVELS = {
    member: 1,
    staff: 2,
    admin: 3
};

// ==========================================
// DEFAULT DATA
// ==========================================

const defaultData = {
    sessions: [],
    settings: {
        siteName: 'SessionBoard',
        username: 'Dionn001',
        maintenanceMode: false
    }
};

// ==========================================
// EXPRESS CONFIGURATION
// ==========================================

app.set('trust proxy', 1);

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));

// Public files only
app.use(express.static(path.join(__dirname, 'public')));

// ==========================================
// COOKIE HELPER
// ==========================================

function getCookie(req, name) {
    const raw = req.headers.cookie || '';

    const match = raw
        .split(';')
        .map(c => c.trim())
        .find(c => c.startsWith(name + '='));

    if (!match) return null;

    try {
        return decodeURIComponent(match.substring(name.length + 1));
    } catch {
        return null;
    }
}

// ==========================================
// SUPABASE CONFIGURATION CHECK
// ==========================================

function checkSupabaseConfig() {
    if (
        !SUPABASE_URL ||
        !SUPABASE_KEY ||
        SUPABASE.includes('YOUR_PROJECT_ID') ||
        SUPABASE_KEY.includes('YOUR_KEY')
    ) {
        throw new Error('Supabase is not configured.');
    }
}

// ==========================================
// SUPABASE AUTHENTICATION
// ==========================================

async function getAuthenticatedUser(req, suppliedToken = null) {
    const authHeader = req.headers.authorization || '';

    const token = suppliedToken || (
        authHeader.startsWith('Bearer ')
            ? authHeader.slice(7)
            : getCookie(req, 'sb_token')
    );

    if (!token) return null;

    checkSupabaseConfig();

    try {
        const userRes = await fetch(`${SUPABASE}/auth/v1/user`, {
            method: 'GET',
            headers: {
                Authorization: `Bearer ${token}`,
                apikey: SUPABASE_KEY
            },
            signal: AbortSignal.timeout(15000)
        });

        if (userRes.status === 401 || userRes.status === 403) {
            return null;
        }

        if (!userRes.ok) {
            throw new Error(`Supabase Auth error: HTTP ${userRes.status}`);
        }

        const user = await userRes.json();

        if (!user.id) return null;

        // Retrieve the user's own profile
        const profileURL = new URL(`${SUPABASE}/rest/v1/profiles`);

        profileURL.searchParams.set('id', `eq.${user.id}`);
        profileURL.searchParams.set(
            'select',
            'role,roblox_username,roblox_id'
        );

        const profileRes = await fetch(profileURL, {
            method: 'GET',
            headers: {
                Authorization: `Bearer ${token}`,
                apikey: SUPABASE_KEY
            },
            signal: AbortSignal.timeout(15000)
        });

        if (!profileRes.ok) {
            const errorText = await profileRes.text();

            console.error(
                'Supabase profile error:',
                profileRes.status,
                errorText
            );

            throw new Error(
                `Could not retrieve user profile: HTTP ${profileRes.status}`
            );
        }

        const profiles = await profileRes.json();

        const profile = profiles[0] || {
            role: 'member',
            roblox_username: null,
            roblox_id: null
        };

        const role = ROLE_LEVELS[profile.role]
            ? profile.role
            : 'member';

        return {
            ...user,
            role,
            roblox_username: profile.roblox_username || null,
            roblox_id: profile.roblox_id || null,
            token
        };

    } catch (error) {
        console.error(
            'Authentication request failed:',
            error.cause || error.message
        );

        throw error;
    }
}

// ==========================================
// PAGE PROTECTION
// ==========================================

function protectPage(minRole = 'member') {
    return async (req, res, next) => {
        try {
            const user = await getAuthenticatedUser(req);

            if (
                !user ||
                ROLE_LEVELS[user.role] < ROLE_LEVELS[minRole]
            ) {
                return res.redirect('/login');
            }

            req.user = user;
            next();

        } catch (error) {
            console.error('Page authentication failed:', error.message);

            res.status(503).send(
                'Authentication service unavailable. Please try again later.'
            );
        }
    };
}

// ==========================================
// API PROTECTION
// ==========================================

function protectApi(minRole = 'member') {
    return async (req, res, next) => {
        try {
            const user = await getAuthenticatedUser(req);

            if (!user) {
                return res.status(401).json({
                    success: false,
                    message: 'Login required'
                });
            }

            if (
                ROLE_LEVELS[user.role] < ROLE_LEVELS[minRole]
            ) {
                return res.status(403).json({
                    success: false,
                    message: `Requires ${minRole} role`
                });
            }

            req.user = user;
            next();

        } catch (error) {
            console.error('API authentication failed:', error.message);

            res.status(503).json({
                success: false,
                message: 'Authentication service unavailable'
            });
        }
    };
}

// ==========================================
// HEALTH CHECK
// ==========================================

app.get('/health', (req, res) => {
    res.json({
        success: true,
        service: 'SessionBoard',
        status: 'online',
        timestamp: new Date().toISOString()
    });
});

// ==========================================
// SUPABASE HEALTH CHECK
// ==========================================

app.get('/api/health/supabase', async (req, res) => {
    try {
        checkSupabaseConfig();

        const response = await fetch(
            `${SUPABASE}/auth/v1/health`,
            {
                headers: {
                    apikey: SUPABASE_KEY
                },
                signal: AbortSignal.timeout(10000)
            }
        );

        res.status(response.ok ? 200 : 503).json({
            success: response.ok,
            status: response.status,
            message: response.ok
                ? 'Supabase connection successful'
                : 'Supabase returned an error'
        });

    } catch (error) {
        console.error('Supabase health check failed:', error);

        res.status(503).json({
            success: false,
            message: 'Supabase connection failed'
        });
    }
});

// ==========================================
// PAGE ROUTES
// ==========================================

app.get('/', (req, res) => {
    res.redirect('/dashboard');
});

app.get('/login', (req, res) => {
    res.sendFile(
        path.join(__dirname, 'public', 'login.html')
    );
});

app.get('/dashboard', protectPage('member'), (req, res) => {
    res.sendFile(
        path.join(__dirname, 'private', 'dashboard.html')
    );
});

// ==========================================
// CREATE LOGIN SESSION
// ==========================================

app.post('/auth/session', async (req, res) => {
    try {
        const { access_token } = req.body;

        if (
            !access_token ||
            typeof access_token !== 'string'
        ) {
            return res.status(400).json({
                success: false,
                message: 'Access token is required'
            });
        }

        const user = await getAuthenticatedUser(
            req,
            access_token
        );

        if (!user) {
            return res.status(401).json({
                success: false,
                message: 'Invalid or expired access token'
            });
        }

        res.cookie('sb_token', access_token, {
            httpOnly: true,
            secure: req.secure,
            sameSite: 'lax',
            path: '/',
            maxAge: 7 * 24 * 60 * 60 * 1000
        });

        res.json({
            success: true,
            message: 'Login session created'
        });

    } catch (error) {
        console.error('Session creation failed:', error.message);

        res.status(503).json({
            success: false,
            message: 'Could not create login session'
        });
    }
});

// ==========================================
// LOGOUT
// ==========================================

app.post('/auth/logout', (req, res) => {
    res.clearCookie('sb_token', {
        httpOnly: true,
        secure: req.secure,
        sameSite: 'lax',
        path: '/'
    });

    res.json({
        success: true,
        message: 'Logged out successfully'
    });
});

// ==========================================
// CURRENT USER API
// ==========================================

app.get('/api/me', protectApi('member'), (req, res) => {
    res.json({
        id: req.user.id,
        email: req.user.email,
        role: req.user.role,
        level: ROLE_LEVELS[req.user.role],
        roblox_username: req.user.roblox_username,
        roblox_id: req.user.roblox_id
    });
});

// ==========================================
// GET OWN PROFILE
// ==========================================

app.get('/api/profile', protectApi('member'), (req, res) => {
    res.json({
        success: true,
        profile: {
            id: req.user.id,
            email: req.user.email,
            role: req.user.role,
            roblox_username: req.user.roblox_username,
            roblox_id: req.user.roblox_id
        }
    });
});

// ==========================================
// UPDATE OWN PROFILE
// ==========================================

app.patch('/api/profile', protectApi('member'), async (req, res) => {
    try {
        const { roblox_username } = req.body;

        if (typeof roblox_username !== 'string') {
            return res.status(400).json({
                success: false,
                message: 'Roblox username is required'
            });
        }

        const username = roblox_username.trim();

        if (!/^[a-zA-Z0-9_]{3,20}$/.test(username)) {
            return res.status(400).json({
                success: false,
                message: 'Username must be 3–20 characters and contain only letters, numbers or underscores'
            });
        }

        const profileURL = new URL(`${SUPABASE}/rest/v1/profiles`);

        profileURL.searchParams.set('id', `eq.${req.user.id}`);
        profileURL.searchParams.set(
            'select',
            'id,role,roblox_username,roblox_id'
        );

        const response = await fetch(profileURL, {
            method: 'PATCH',
            headers: {
                Authorization: `Bearer ${req.user.token}`,
                apikey: SUPABASE_KEY,
                'Content-Type': 'application/json',
                Prefer: 'return=representation'
            },
            body: JSON.stringify({
                roblox_username: username
            }),
            signal: AbortSignal.timeout(15000)
        });

        if (!response.ok) {
            const errorText = await response.text();

            console.error(
                'Profile update error:',
                response.status,
                errorText
            );

            return res.status(500).json({
                success: false,
                message: 'Could not update profile'
            });
        }

        const profiles = await response.json();

        if (!profiles.length) {
            return res.status(404).json({
                success: false,
                message: 'Profile not found'
            });
        }

        res.json({
            success: true,
            message: 'Profile updated successfully',
            profile: profiles[0]
        });

    } catch (error) {
        console.error('Profile update failed:', error);

        res.status(500).json({
            success: false,
            message: 'Internal server error'
        });
    }
});

// ==========================================
// DATA STORAGE
// ==========================================

function loadData() {
    try {
        if (fs.existsSync(DATA_FILE)) {
            const saved = JSON.parse(
                fs.readFileSync(DATA_FILE, 'utf8')
            );

            return {
                sessions: Array.isArray(saved.sessions)
                    ? saved.sessions
                    : [],

                settings: {
                    ...defaultData.settings,
                    ...(saved.settings || {})
                }
            };
        }
    } catch (error) {
        console.error('Failed to load data:', error);
    }

    return JSON.parse(JSON.stringify(defaultData));
}

let data = loadData();

function saveData() {
    try {
        fs.writeFileSync(
            DATA_FILE,
            JSON.stringify(data, null, 2)
        );

        return true;
    } catch (error) {
        console.error('Failed to save data:', error);
        return false;
    }
}

// ==========================================
// GET SESSIONS - MEMBERS
// ==========================================

app.get('/api/sessions', protectApi('member'), (req, res) => {
    res.json(data.sessions);
});

// ==========================================
// CREATE SESSION - STAFF
// ==========================================

app.post('/api/sessions', protectApi('staff'), (req, res) => {
    const { host, type, time, status } = req.body;

    if (
        typeof host !== 'string' ||
        !host.trim() ||
        typeof time !== 'string' ||
        !time.trim()
    ) {
        return res.status(400).json({
            success: false,
            message: 'Host and time are required'
        });
    }

    const session = {
        id: Date.now(),
        host: host.trim(),
        type: typeof type === 'string' ? type : 'Training',
        time: time.trim(),
        status: typeof status === 'string'
            ? status
            : 'Scheduled'
    };

    data.sessions.push(session);

    if (!saveData()) {
        data.sessions.pop();

        return res.status(500).json({
            success: false,
            message: 'Could not save session'
        });
    }

    res.status(201).json({
        success: true,
        session
    });
});

// ==========================================
// DELETE SESSION - STAFF
// ==========================================

app.delete('/api/sessions/:id', protectApi('staff'), (req, res) => {
    const id = Number(req.params.id);

    const index = data.sessions.findIndex(
        session => session.id === id
    );

    if (index === -1) {
        return res.status(404).json({
            success: false,
            message: 'Session not found'
        });
    }

    const removed = data.sessions.splice(index, 1)[0];

    if (!saveData()) {
        data.sessions.splice(index, 0, removed);

        return res.status(500).json({
            success: false,
            message: 'Could not delete session'
        });
    }

    res.json({
        success: true,
        message: 'Session deleted'
    });
});

// ==========================================
// GET SETTINGS - MEMBERS
// ==========================================

app.get('/api/settings', protectApi('member'), (req, res) => {
    res.json(data.settings);
});

// ==========================================
// UPDATE SETTINGS - ADMIN
// ==========================================

app.put('/api/settings', protectApi('admin'), (req, res) => {
    const oldSettings = { ...data.settings };

    const {
        siteName,
        username,
        maintenanceMode
    } = req.body;

    if (typeof siteName === 'string' && siteName.trim()) {
        data.settings.siteName = siteName.trim();
    }

    if (typeof username === 'string' && username.trim()) {
        data.settings.username = username.trim();
    }

    if (typeof maintenanceMode === 'boolean') {
        data.settings.maintenanceMode = maintenanceMode;
    }

    if (!saveData()) {
        data.settings = oldSettings;

        return res.status(500).json({
            success: false,
            message: 'Could not save settings'
        });
    }

    res.json({
        success: true,
        settings: data.settings
    });
});

// ==========================================
// 404 HANDLER
// ==========================================

app.use((req, res) => {
    res.status(404).json({
        success: false,
        message: 'Route not found'
    });
});

// ==========================================
// GLOBAL ERROR HANDLER
// ==========================================

app.use((error, req, res, next) => {
    console.error('Server error:', error);

    if (res.headersSent) {
        return next(error);
    }

    res.status(500).json({
        success: false,
        message: 'Internal server error'
    });
});

// ==========================================
// START SERVER
// ==========================================

app.listen(PORT, () => {
    console.log('===================================');
    console.log('       SESSIONBOARD SERVER');
    console.log('===================================');
    console.log('Status: RUNNING');
    console.log(`Port: ${PORT}`);
    console.log(`URL: http://localhost:${PORT}`);
    console.log('Supabase: CONFIGURED');
    console.log('===================================');
});
