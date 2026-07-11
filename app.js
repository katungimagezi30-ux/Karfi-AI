document.addEventListener('DOMContentLoaded', () => {
(function () {
    // ── Supabase ──────────────────────────────────────────────────────
    const { createClient } = supabase;
    const db = createClient(
        "https://uhmoljjjmbtdcdpklctx.supabase.co",
        "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVobW9sampqbWJ0ZGNkcGtsY3R4Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODAwNzMxMDksImV4cCI6MjA5NTY0OTEwOX0.V2cdUp-_QoveNxsVeCEB0A5J6zD8isCqGnJxApaMByw"
    );
    const EDGE_URL = 'https://uhmoljjjmbtdcdpklctx.supabase.co/functions/v1/karfi-chat';

    // ── State ─────────────────────────────────────────────────────────
    let currentUser         = null;
    let currentSession      = null;
    let currentConvId       = null;
    let conversationHistory = [];
    let isGenerating        = false;
    let selectedModel       = 'deepseek';
    let sidebarCollapsed    = sessionStorage.getItem('karfi-sidebar-collapsed') !== null
        ? sessionStorage.getItem('karfi-sidebar-collapsed') === 'true'
        : window.innerWidth <= 768;
    let chatModeActive      = false;
    let pendingAttachments  = [];
    // ── Typewriter placeholder state (moved here to avoid TDZ) ──────
    let loopIdx = 0, charIdx = 0, deleting = false, speed = 30, timer = null, stopped = false;

    // ── DOM ───────────────────────────────────────────────────────────
    // First, grab all elements we'll need
    const omnibar            = document.getElementById('omnibar');
    const sendBtn            = document.getElementById('send-btn');
    const btnText            = document.getElementById('btn-text');
    const sidebar            = document.getElementById('sidebar');
    const layout             = document.getElementById('page-layout');
    const authArea           = document.getElementById('auth-area');
    const heroTitle          = document.getElementById('hero-title');
    const reminder           = document.getElementById('login-reminder');
    const heroSection        = document.getElementById('hero-section');
    const chipsArea          = document.getElementById('chips-area');
    const inputWrapper       = document.getElementById('input-bar-wrapper');
    const chatArea           = document.getElementById('chat-thread-area');
    const thread             = document.getElementById('karfi-thread');
    const attachmentPreviews = document.getElementById('attachment-previews');
    const imageInput         = document.getElementById('image-input');
    const fileInput          = document.getElementById('file-input');
    const voiceBtn           = document.getElementById('voice-btn');
    const voiceIndicator     = document.getElementById('voice-indicator');
    const backdrop           = document.getElementById('sidebar-backdrop');
    const mobileToggleBtn    = document.getElementById('mobile-toggle-btn');
    const attachPlusBtn      = document.getElementById('attach-plus-btn');
    const attachMenu         = document.getElementById('attach-menu');

    // ── DOM sanity check ─────────────────────────────────────────────
    // Log a warning for any critical element that's missing, so future
    // mismatches between HTML and JS are visible immediately.
    const criticalIds = [
        'omnibar', 'send-btn', 'btn-text', 'sidebar', 'page-layout', 'auth-area',
        'hero-title', 'login-reminder', 'hero-section', 'chips-area', 'input-bar-wrapper',
        'chat-thread-area', 'karfi-thread', 'attachment-previews', 'image-input',
        'file-input', 'voice-btn', 'voice-indicator', 'sidebar-backdrop',
        'mobile-toggle-btn', 'attach-plus-btn', 'attach-menu',
        'engine-dropdown-btn', 'engine-menu', 'engine-label'
    ];
    criticalIds.forEach(id => {
        if (!document.getElementById(id)) {
            console.warn(`⚠️ Critical DOM element "#${id}" not found — check index.html`);
        }
    });

    // ── Helpers ───────────────────────────────────────────────────────
    function escapeHtml(str) {
        return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }

    function scrollToBottom() { chatArea.scrollTop = chatArea.scrollHeight; }

    function getFirstName(user) {
        const name = user.user_metadata?.full_name || user.email.split('@')[0];
        return name.split(' ')[0];
    }

    function isMobileView() {
        return window.innerWidth <= 768;
    }

    // ── Chat mode ─────────────────────────────────────────────────────
    function activateCompactSendBtn() {
        sendBtn.classList.add('compact-mode');
    }

    function enterChatMode() {
        if (chatModeActive) return;
        chatModeActive = true;
        heroSection.classList.add('hidden-hero');
        chipsArea.classList.add('hidden-chips');
        chatArea.classList.add('active');
        layout.classList.add('chat-active');
        inputWrapper.classList.add('chat-mode');
        syncInputOffset();
    }

    function exitChatMode() {
        chatModeActive = false;
        heroSection.classList.remove('hidden-hero');
        chipsArea.classList.remove('hidden-chips');
        chatArea.classList.remove('active');
        layout.classList.remove('chat-active');
        inputWrapper.classList.remove('chat-mode');
        inputWrapper.style.left = '';
        inputWrapper.style.right = '';
        inputWrapper.style.width = '';
        thread.innerHTML = '';
        sendBtn.classList.remove('compact-mode');
    }

    function syncInputOffset() {
        if (!chatModeActive) return;
        const sbWidth = currentUser ? (sidebarCollapsed ? 52 : 240) : 0;
        inputWrapper.style.left  = sbWidth + 'px';
        inputWrapper.style.right = '0px';
        inputWrapper.style.width = 'auto';
    }

    // ── Auth ──────────────────────────────────────────────────────────
    db.auth.onAuthStateChange((event, session) => {
        if (event === 'SIGNED_IN' && session) {
            window.history.replaceState({}, document.title, window.location.pathname);
            currentUser = session.user; currentSession = session; onSignedIn();
        }
        if (event === 'SIGNED_OUT') { currentUser = null; currentSession = null; onSignedOut(); }
    });

    db.auth.getSession().then(({ data: { session } }) => {
        if (session) { currentUser = session.user; currentSession = session; onSignedIn(); }
        else { onSignedOut(); }
    });

    function onSignedIn() {
        authArea.innerHTML = '';
        const firstName = getFirstName(currentUser);
        heroTitle.innerHTML = `Hey, <span class="animated-gradient-name">${firstName}</span>`;
        populateSidebar(currentUser);
        sidebar.classList.remove('hidden');
        mobileToggleBtn?.classList.remove('hidden-force');
        applySidebarState();
        stopPlaceholder();
        hideReminder();
        loadHistory();
    }

    function onSignedOut() {
        authArea.innerHTML = `
            <a href="#" class="hidden sm:inline-block text-xs font-semibold text-karfi-text-teal px-4 py-2 rounded-lg border border-karfi-text-teal hover:bg-karfi-text-teal/5 transition">Contact Sales</a>
            <a href="login.html" class="bg-karfi-text-teal text-white font-semibold text-xs px-4 py-2 rounded-lg hover:opacity-90 shadow-sm transition">Get Started</a>`;
        heroTitle.innerHTML = `Meet Your <span class="text-transparent bg-clip-text bg-gradient-to-r from-karfi-accent-orange to-karfi-accent-teal">Thinking Partner</span>`;
        sidebar.classList.add('hidden');
        layout.style.paddingLeft = '0px';
        mobileToggleBtn?.classList.add('hidden-force');
        startPlaceholder();
        setTimeout(() => {
            if (!sessionStorage.getItem('karfi-login-reminder-dismissed')) showReminder();
        }, 2500);
    }

    window.handleSignOut = async () => { await db.auth.signOut(); };

    // ── Sidebar ───────────────────────────────────────────────────────
    function populateSidebar(user) {
        const firstName = getFirstName(user);
        const avatar = user.user_metadata?.avatar_url || user.user_metadata?.picture || '';
        document.getElementById('sidebar-avatar-wrap').innerHTML = avatar
            ? `<img src="${avatar}" class="h-8 w-8 rounded-full object-cover border border-karfi-text-teal/20" alt="avatar">`
            : `<div style="width:32px;height:32px;border-radius:50%;background:#0C8F8F;color:white;font-size:0.8rem;font-weight:700;display:flex;align-items:center;justify-content:center;flex-shrink:0;">${firstName.charAt(0).toUpperCase()}</div>`;
        document.getElementById('sidebar-user-name').textContent  = user.user_metadata?.full_name || firstName;
        document.getElementById('sidebar-user-email').textContent = user.email;
    }

    // ── FIX: mobile toggle now fades when sidebar is open ───────────
    function applySidebarState() {
        if (!sidebar || !layout) return;

        if (isMobileView()) {
            layout.style.paddingLeft = '0px';
            if (sidebarCollapsed) {
                sidebar.classList.add('collapsed');
                if (backdrop) backdrop.classList.remove('active');
                mobileToggleBtn?.classList.remove('toggle-fade-hidden');   // sidebar closed → show hamburger
            } else {
                sidebar.classList.remove('collapsed');
                if (backdrop) backdrop.classList.add('active');
                mobileToggleBtn?.classList.add('toggle-fade-hidden');      // sidebar open → hide hamburger
            }
        } else {
            if (backdrop) backdrop.classList.remove('active');
            mobileToggleBtn?.classList.remove('toggle-fade-hidden');       // desktop: irrelevant, CSS hides it anyway
            if (sidebarCollapsed) {
                sidebar.classList.add('collapsed');
                layout.style.paddingLeft = '52px';
            } else {
                sidebar.classList.remove('collapsed');
                layout.style.paddingLeft = '240px';
            }
        }
        syncInputOffset();
    }

    // Desktop toggle
    document.getElementById('sidebar-toggle').addEventListener('click', () => {
        sidebarCollapsed = !sidebarCollapsed;
        sessionStorage.setItem('karfi-sidebar-collapsed', sidebarCollapsed);
        applySidebarState();
    });

    // Mobile toggle (outside sidebar)
    mobileToggleBtn?.addEventListener('click', () => {
        sidebarCollapsed = !sidebarCollapsed;
        sessionStorage.setItem('karfi-sidebar-collapsed', sidebarCollapsed);
        applySidebarState();
    });

    document.getElementById('collapsed-pinned-btn')?.addEventListener('click', () => {
        sidebarCollapsed = false;
        sessionStorage.setItem('karfi-sidebar-collapsed', sidebarCollapsed);
        applySidebarState();
    });

    document.getElementById('collapsed-history-btn')?.addEventListener('click', () => {
        sidebarCollapsed = false;
        sessionStorage.setItem('karfi-sidebar-collapsed', sidebarCollapsed);
        applySidebarState();
    });

    if (backdrop) {
        backdrop.addEventListener('click', () => {
            sidebarCollapsed = true;
            sessionStorage.setItem('karfi-sidebar-collapsed', sidebarCollapsed);
            applySidebarState();
        });
    }

    window.addEventListener('resize', () => {
        applySidebarState();
    });

    document.getElementById('new-analysis-btn').addEventListener('click', () => {
        currentConvId = null;
        conversationHistory = [];
        exitChatMode();
        omnibar.focus();
        document.querySelectorAll('.sidebar-history-item').forEach(el => el.classList.remove('active'));
    });

    // ── Engine dropdown ───────────────────────────────────────────────
    const engineBtn   = document.getElementById('engine-dropdown-btn');
    const engineMenu  = document.getElementById('engine-menu');
    const engineLabel = document.getElementById('engine-label');

    engineBtn.addEventListener('click', (e) => { e.stopPropagation(); engineMenu.classList.toggle('hidden'); });
    document.querySelectorAll('.engine-option').forEach(opt => {
        opt.addEventListener('click', () => {
            selectedModel = opt.dataset.model;
            // engineLabel.textContent = opt.textContent.trim(); // removed to keep label static as "Models"
            document.querySelectorAll('.engine-option').forEach(o => o.classList.remove('active'));
            opt.classList.add('active');
            engineMenu.classList.add('hidden');
        });
    });
    document.addEventListener('click', () => engineMenu.classList.add('hidden'));

    // ── Attach "+" menu ──────────────────────────────────────────────
    function closeAttachMenu() {
        attachMenu.classList.add('hidden');
        attachPlusBtn.classList.remove('menu-open');
    }

    attachPlusBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const isOpen = !attachMenu.classList.contains('hidden');
        attachMenu.classList.toggle('hidden');
        attachPlusBtn.classList.toggle('menu-open', !isOpen);
    });
    document.addEventListener('click', () => {
        attachMenu.classList.add('hidden');
        attachPlusBtn.classList.remove('menu-open');
    });
    attachMenu.addEventListener('click', (e) => e.stopPropagation());

    // ── Attachments ───────────────────────────────────────────────────
    document.getElementById('attach-image-btn').addEventListener('click', () => {
        imageInput.click();
        closeAttachMenu();
    });
    imageInput.addEventListener('change', async () => {
        for (const file of imageInput.files) {
            if (pendingAttachments.length >= 5) break;
            const base64 = await fileToBase64(file);
            const previewUrl = URL.createObjectURL(file);
            pendingAttachments.push({ type: 'image', mediaType: file.type, data: base64, name: file.name, previewUrl });
            renderAttachmentChip(pendingAttachments.length - 1, 'image', file.name, previewUrl);
        }
        imageInput.value = '';
    });

    document.getElementById('attach-file-btn').addEventListener('click', () => {
        fileInput.click();
        closeAttachMenu();
    });
    fileInput.addEventListener('change', async () => {
        for (const file of fileInput.files) {
            if (pendingAttachments.length >= 5) break;
            if (file.type === 'application/pdf') {
                const base64 = await fileToBase64(file);
                pendingAttachments.push({ type: 'file', mediaType: 'application/pdf', data: base64, name: file.name });
            } else {
                const text = await fileToText(file);
                pendingAttachments.push({ type: 'file', mediaType: file.type || 'text/plain', name: file.name, text });
            }
            renderAttachmentChip(pendingAttachments.length - 1, 'file', file.name, null);
        }
        fileInput.value = '';
    });

    function renderAttachmentChip(idx, type, name, previewUrl) {
        const chip = document.createElement('div');
        chip.className = 'attachment-chip';
        chip.dataset.idx = idx;
        const displayName = name.length > 18 ? name.substring(0, 15) + '…' : name;
        if (type === 'image' && previewUrl) {
            chip.innerHTML = `<img src="${previewUrl}" alt="${name}"><span class="chip-name">${displayName}</span><button class="chip-remove" data-idx="${idx}">✕</button>`;
        } else {
            chip.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#0C8F8F" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><polyline points="14 2 14 8 20 8"/></svg><span class="chip-name">${displayName}</span><button class="chip-remove" data-idx="${idx}">✕</button>`;
        }
        chip.querySelector('.chip-remove').addEventListener('click', () => removeAttachment(idx));
        attachmentPreviews.appendChild(chip);
    }

    function removeAttachment(idx) {
        pendingAttachments.splice(idx, 1);
        attachmentPreviews.innerHTML = '';
        pendingAttachments.forEach((att, i) => renderAttachmentChip(i, att.type, att.name, att.previewUrl || null));
    }

    function fileToBase64(file) {
        return new Promise((resolve, reject) => {
            const r = new FileReader();
            r.onload = () => resolve(r.result.split(',')[1]);
            r.onerror = reject;
            r.readAsDataURL(file);
        });
    }

    function fileToText(file) {
        return new Promise((resolve, reject) => {
            const r = new FileReader();
            r.onload = () => resolve(r.result);
            r.onerror = reject;
            r.readAsText(file);
        });
    }

    // ── Voice ─────────────────────────────────────────────────────────
    (function setupVoice() {
        const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (!SR) {
            voiceBtn.style.opacity = '0.4';
            voiceBtn.disabled = true;
            voiceBtn.title = 'Voice not supported (use Chrome)';
            return;
        }
        const recognition = new SR();
        recognition.continuous = false;
        recognition.interimResults = true;
        recognition.lang = 'en-US';
        let live = false;

        voiceBtn.addEventListener('click', () => {
            if (live) {
                recognition.stop();
                return;
            }
            recognition.start();
            live = true;
            voiceBtn.classList.add('recording-active');
            voiceIndicator.classList.add('active');
            closeAttachMenu();
        });

        // Click on voice indicator to stop recording
        voiceIndicator.addEventListener('click', () => {
            if (live) recognition.stop();
        });

        recognition.onresult = (e) => {
            let t = '';
            for (let i = e.resultIndex; i < e.results.length; i++) {
                t += e.results[i][0].transcript;
            }
            omnibar.value = t;
            omnibar.dispatchEvent(new Event('input'));
        };

        recognition.onend = () => {
            live = false;
            voiceBtn.classList.remove('recording-active');
            voiceIndicator.classList.remove('active');
        };

        recognition.onerror = (e) => {
            live = false;
            voiceBtn.classList.remove('recording-active');
            voiceIndicator.classList.remove('active');
            if (e.error !== 'no-speech') console.error('Speech error:', e.error);
        };
    })();

    // ── History ───────────────────────────────────────────────────────
    async function loadHistory() {
        if (!currentUser) return;
        const container = document.getElementById('sidebar-history-container');
        container.innerHTML = '';
        try {
            const { data: convos, error } = await db
                .from('conversations').select('id, title, updated_at, pinned')
                .order('pinned', { ascending: false })
                .order('updated_at', { ascending: false }).limit(50);
            if (error) throw error;

            if (!convos || convos.length === 0) {
                const label = document.createElement('div');
                label.className = 'sidebar-section-label'; label.textContent = 'Recent';
                container.appendChild(label);
                const empty = document.createElement('p');
                empty.className = 'text-[11px] text-karfi-text-muted/60 px-2 py-1 italic';
                empty.textContent = 'No sessions yet';
                container.appendChild(empty);
                return;
            }

            const pinned = convos.filter(c => c.pinned === true);
            const recent = convos.filter(c => c.pinned !== true);

            function appendSection(labelText, items) {
                const label = document.createElement('div');
                label.className = 'sidebar-section-label'; label.textContent = labelText;
                container.appendChild(label);
                if (items.length === 0) {
                    const empty = document.createElement('p');
                    empty.className = 'text-[11px] text-karfi-text-muted/60 px-2 py-1 italic';
                    empty.textContent = 'No sessions yet';
                    container.appendChild(empty);
                } else {
                    items.forEach(c => container.appendChild(buildHistoryItem(c)));
                }
            }

            if (pinned.length > 0) appendSection('Pinned', pinned);
            appendSection('Recent', recent);
        } catch (err) { console.error('History load error:', err); }
    }

    function buildHistoryItem(c) {
        const item = document.createElement('div');
        item.className = `sidebar-history-item${currentConvId === c.id ? ' active' : ''}`;
        item.dataset.id = c.id;
        item.innerHTML = `
            <svg class="flex-shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="pointer-events:none;">
                <path d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z"/>
            </svg>
            <span class="flex-1 truncate" style="pointer-events:none;">${escapeHtml(c.title)}</span>
            ${c.pinned ? '<svg class="pin-icon flex-shrink-0" width="10" height="10" viewBox="0 0 24 24" fill="#0C8F8F" stroke="none" style="pointer-events:none;"><path d="M12 2l2.4 6.4L21 9.3l-5 4.9 1.2 6.8L12 18l-5.2 3 1.2-6.8-5-4.9 6.6-.9z"/></svg>' : ''}
            <button class="history-menu-btn flex-shrink-0" data-id="${c.id}" title="Options">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" style="pointer-events:none;">
                    <circle cx="12" cy="5" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="12" cy="19" r="1.5"/>
                </svg>
            </button>`;
        item.addEventListener('click', (e) => { if (e.target.closest('.history-menu-btn')) return; loadConversation(c.id); });
        item.querySelector('.history-menu-btn').addEventListener('click', (e) => { e.stopPropagation(); showHistoryMenu(e.currentTarget, c); });
        return item;
    }

    function showHistoryMenu(btn, convo) {
        document.getElementById('history-ctx-menu')?.remove();
        const menu = document.createElement('div');
        menu.id = 'history-ctx-menu';
        menu.innerHTML = `
            <button data-action="pin"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2l2.4 6.4L21 9.3l-5 4.9 1.2 6.8L12 18l-5.2 3 1.2-6.8-5-4.9 6.6-.9z"/></svg>${convo.pinned ? 'Unpin' : 'Pin'}</button>
            <button data-action="rename"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>Rename</button>
            <button data-action="delete" class="danger"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 011-1h4a1 1 0 011 1v2"/></svg>Delete</button>`;
        const rect = btn.getBoundingClientRect();
        menu.style.cssText = `position:fixed;top:${rect.bottom+4}px;left:${rect.left-120}px;z-index:9999;background:white;border:1px solid rgba(0,0,0,0.1);border-radius:10px;padding:4px;min-width:140px;box-shadow:0 8px 24px rgba(0,0,0,0.12);`;
        menu.querySelectorAll('button').forEach(b => {
            b.style.cssText = `display:flex;align-items:center;gap:8px;width:100%;padding:8px 10px;border:none;background:transparent;border-radius:7px;font-size:0.75rem;font-weight:600;color:#33332D;cursor:pointer;font-family:'Plus Jakarta Sans',sans-serif;transition:background 0.12s;`;
            b.addEventListener('mouseenter', () => b.style.background = 'rgba(12,143,143,0.07)');
            b.addEventListener('mouseleave', () => b.style.background = 'transparent');
        });
        const db2 = menu.querySelector('.danger');
        db2.style.color = '#ef4444';
        db2.addEventListener('mouseenter', () => db2.style.background = 'rgba(239,68,68,0.07)');
        db2.addEventListener('mouseleave', () => db2.style.background = 'transparent');

        menu.querySelector('[data-action="pin"]').addEventListener('click', async () => {
            menu.remove();
            await db.from('conversations').update({ pinned: !convo.pinned }).eq('id', convo.id);
            await loadHistory();
        });
        menu.querySelector('[data-action="rename"]').addEventListener('click', () => { menu.remove(); startRename(convo); });
        menu.querySelector('[data-action="delete"]').addEventListener('click', async () => {
            menu.remove();
            if (!confirm(`Delete "${convo.title}"? This cannot be undone.`)) return;
            await db.from('conversations').delete().eq('id', convo.id);
            if (currentConvId === convo.id) { currentConvId = null; conversationHistory = []; exitChatMode(); }
            await loadHistory();
        });
        document.body.appendChild(menu);
        setTimeout(() => document.addEventListener('click', () => menu.remove(), { once: true }), 0);
    }

    function startRename(convo) {
        const item = document.querySelector(`.sidebar-history-item[data-id="${convo.id}"]`);
        if (!item) return;
        const span = item.querySelector('span');
        const input = document.createElement('input');
        input.value = convo.title;
        input.style.cssText = `flex:1;min-width:0;background:rgba(12,143,143,0.08);border:1px solid rgba(12,143,143,0.3);border-radius:5px;padding:2px 6px;font-size:0.75rem;font-family:'Plus Jakarta Sans',sans-serif;color:#33332D;outline:none;`;
        span.replaceWith(input);
        input.focus(); input.select();
        async function commit() {
            const newTitle = input.value.trim() || convo.title;
            const newSpan = document.createElement('span');
            newSpan.className = 'flex-1 truncate'; newSpan.textContent = newTitle;
            input.replaceWith(newSpan);
            if (newTitle !== convo.title) {
                await db.from('conversations').update({ title: newTitle }).eq('id', convo.id);
                await loadHistory();
            }
        }
        input.addEventListener('blur', commit);
        input.addEventListener('keydown', e => {
            if (e.key === 'Enter') { e.preventDefault(); input.blur(); }
            if (e.key === 'Escape') { input.value = convo.title; input.blur(); }
        });
    }

    async function loadConversation(convId) {
        currentConvId = convId; conversationHistory = [];
        document.querySelectorAll('.sidebar-history-item').forEach(el => el.classList.toggle('active', el.dataset.id === convId));
        enterChatMode();
        thread.innerHTML = `<p class="text-xs text-karfi-text-muted animate-pulse px-1">Loading conversation...</p>`;
        try {
            const { data: msgs, error } = await db.from('messages').select('role, content')
                .eq('conversation_id', convId).order('created_at', { ascending: true });
            if (error) throw error;
            thread.innerHTML = '';
            activateCompactSendBtn();
            msgs.forEach(m => {
                conversationHistory.push({ role: m.role, parts: [{ text: m.content }] });
                thread.appendChild(buildBubble(m.role, m.content));
            });
            scrollToBottom();
        } catch (err) {
            thread.innerHTML = `<p class="text-red-500 text-xs">Failed to load conversation.</p>`;
        }
    }

    // ── Syntax highlighter ────────────────────────────────────────────
    function syntaxTint(escaped, lang) {
        if (!lang) return escaped;
        const l = lang.toLowerCase();
        if (['js','javascript','ts','typescript','jsx','tsx'].includes(l)) {
            return escaped
                .replace(/\/\/[^\n]*/g, m => `<span class="tok-cmt">${m}</span>`)
                .replace(/\/\*[\s\S]*?\*\//g, m => `<span class="tok-cmt">${m}</span>`)
                .replace(/(&quot;|&#39;|`)([^]*?)\1/g, (_,q,c) => `<span class="tok-str">${q}${c}${q}</span>`)
                .replace(/\b(const|let|var|function|return|if|else|for|while|class|import|export|from|default|async|await|new|typeof|instanceof|try|catch|throw|this|=>)\b/g, '<span class="tok-kw">$1</span>')
                .replace(/\b([A-Z][a-zA-Z0-9_]*)\s*\(/g, '<span class="tok-fn">$1</span>(')
                .replace(/\b(\d+\.?\d*)\b/g, '<span class="tok-num">$1</span>');
        }
        if (['html','xml','svg'].includes(l)) {
            return escaped
                .replace(/(&lt;!--[\s\S]*?--&gt;)/g, '<span class="tok-cmt">$1</span>')
                .replace(/(&lt;\/?)([\w-]+)/g, (_, bracket, tag) => `${bracket}<span class="tok-tag">${tag}</span>`)
                .replace(/([\w-]+)(=)/g, '<span class="tok-attr">$1</span>$2')
                .replace(/=(&quot;[^&]*&quot;|&#39;[^&]*&#39;)/g, m => `=<span class="tok-val">${m.slice(1)}</span>`);
        }
        if (['css','scss'].includes(l)) {
            return escaped
                .replace(/\/\*[\s\S]*?\*\//g, m => `<span class="tok-cmt">${m}</span>`)
                .replace(/([\w-]+)\s*:/g, '<span class="tok-attr">$1</span>:')
                .replace(/:\s*([^;{}\n]+)/g, (m, v) => `: <span class="tok-val">${v}</span>`);
        }
        if (['python','py'].includes(l)) {
            return escaped
                .replace(/#[^\n]*/g, m => `<span class="tok-cmt">${m}</span>`)
                .replace(/(&quot;[^&]*&quot;|&#39;[^&]*&#39;)/g, m => `<span class="tok-str">${m}</span>`)
                .replace(/\b(def|class|import|from|return|if|elif|else|for|while|in|not|and|or|True|False|None|async|await|with|as|try|except|raise|lambda)\b/g, '<span class="tok-kw">$1</span>')
                .replace(/\b(\d+\.?\d*)\b/g, '<span class="tok-num">$1</span>');
        }
        if (l === 'json') {
            return escaped
                .replace(/(&quot;[^&]*&quot;)\s*:/g, m => `<span class="tok-attr">${m}</span>`)
                .replace(/:\s*(&quot;[^&]*&quot;)/g, (_, v) => `: <span class="tok-str">${v}</span>`)
                .replace(/\b(true|false|null)\b/g, '<span class="tok-kw">$1</span>')
                .replace(/\b(\d+\.?\d*)\b/g, '<span class="tok-num">$1</span>');
        }
        return escaped;
    }

    // ── Math rendering (KaTeX) ────────────────────────────────────────
    function renderMath(el) {
        if (typeof renderMathInElement === 'undefined') return;
        try {
            renderMathInElement(el, {
                delimiters: [
                    { left: '\\[', right: '\\]', display: true },
                    { left: '\\(', right: '\\)', display: false },
                ],
                throwOnError: false,
            });
        } catch (e) {
            console.error('KaTeX render error:', e);
        }
    }

    // ── autoFenceStrayCode ────────────────────────────────────────────
    function autoFenceStrayCode(text) {
        const segments = text.split(/(```[\s\S]*?```)/g);

        return segments.map(segment => {
            if (segment.startsWith('```')) return segment;

            const lines = segment.split('\n');
            const codeLineRegex = /^(\s{4,}|\t)|^(const|let|var|function|def|class|import|export|if\s*\(|for\s*\(|while\s*\(|return\s|<\/?[a-z]+.*>|\{|\}|;\s*$)/;

            let inStrayBlock = false;
            let buffer = [];
            let output = [];

            function flush() {
                if (buffer.length > 0) {
                    output.push('```\n' + buffer.join('\n') + '\n```');
                    buffer = [];
                }
            }

            for (const line of lines) {
                const looksLikeCode = codeLineRegex.test(line) && line.trim() !== '';
                if (looksLikeCode) {
                    inStrayBlock = true;
                    buffer.push(line);
                } else {
                    if (inStrayBlock && buffer.length >= 2) {
                        flush();
                    } else {
                        buffer = [];
                    }
                    inStrayBlock = false;
                    output.push(line);
                }
            }
            if (inStrayBlock && buffer.length >= 2) flush();

            return output.join('\n');
        }).join('');
    }

    // ── renderMarkdown ────────────────────────────────────────────────
    function renderMarkdown(text) {
        text = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');

        const codeBlocks = [];
        text = text.replace(/```([a-zA-Z0-9_+\-]*)\n?([\s\S]*?)```/g, (_match, lang, code) => {
            const idx = codeBlocks.length;
            codeBlocks.push({ lang: lang.trim(), code: code.trimEnd() });
            return `XKFCBX${idx}XKFCBX`;
        });

        const tableBlocks = [];
        text = text.replace(
            /^(\|.+\|[ \t]*\n)((?:\|[ \t]*[-:]+[-| \t:]*\n))((?:\|.+\|[ \t]*\n?)+)/gm,
            (_match, headerRow, _sep, bodyRows) => {
                const parseRow = (row) =>
                    row.split('|').map(c => c.trim())
                       .filter((c, i, a) => !(i === 0 && c === '') && !(i === a.length - 1 && c === ''));
                const headers = parseRow(headerRow).map(h => `<th>${escapeHtml(h)}</th>`).join('');
                const rows = bodyRows.trim().split('\n')
                    .filter(r => r.trim() && r.includes('|'))
                    .map(r => `<tr>${parseRow(r).map(c => `<td>${escapeHtml(c)}</td>`).join('')}</tr>`)
                    .join('');
                const html = `<div class="karfi-table-wrap"><table class="karfi-table"><thead><tr>${headers}</tr></thead><tbody>${rows}</tbody></table></div>`;
                const idx = tableBlocks.length;
                tableBlocks.push(html);
                return `XKFTBX${idx}XKFTBX`;
            }
        );

        // ── Extract math expressions ──────────────────────────────────
        const mathBlocks = [];
        text = text.replace(/\\\[([\s\S]+?)\\\]/g, (_match, expr) => {
            const idx = mathBlocks.length;
            mathBlocks.push({ expr, display: true });
            return `XKFMBX${idx}XKFMBX`;
        });
        text = text.replace(/\$\$([\s\S]+?)\$\$/g, (_match, expr) => {
            const idx = mathBlocks.length;
            mathBlocks.push({ expr, display: true });
            return `XKFMBX${idx}XKFMBX`;
        });
        text = text.replace(/\\\(([\s\S]+?)\\\)/g, (_match, expr) => {
            const idx = mathBlocks.length;
            mathBlocks.push({ expr, display: false });
            return `XKFMBX${idx}XKFMBX`;
        });

        text = escapeHtml(text);

        text = text.replace(/^[ \t]*[-*]{3,}[ \t]*$/gm, '<hr>');
        text = text
            .replace(/^#### (.+)$/gm, '<h4>$1</h4>')
            .replace(/^### (.+)$/gm,  '<h3>$1</h3>')
            .replace(/^## (.+)$/gm,   '<h2>$1</h2>')
            .replace(/^# (.+)$/gm,    '<h1>$1</h1>');
        text = text.replace(/^&gt; (.+)$/gm, '<blockquote><p>$1</p></blockquote>');
        text = text.replace(/((?:^[*\-+] .+\n?)+)/gm, (block) => {
            const items = block.trim().split('\n').map(l => `<li>${l.replace(/^[*\-+] /, '')}</li>`).join('');
            return `<ul>${items}</ul>\n`;
        });
        text = text.replace(/((?:^\d+\. .+\n?)+)/gm, (block) => {
            const items = block.trim().split('\n').map(l => `<li>${l.replace(/^\d+\. /, '')}</li>`).join('');
            return `<ol>${items}</ol>\n`;
        });
        text = text
            .replace(/\*\*\*(.+?)\*\*\*/g, '<strong><em>$1</em></strong>')
            .replace(/\*\*(.+?)\*\*/g,     '<strong>$1</strong>')
            .replace(/\*(.+?)\*/g,         '<em>$1</em>')
            .replace(/_(.+?)_/g,           '<em>$1</em>')
            .replace(/`([^`]+)`/g,         '<code>$1</code>');

        const blockTags = /^<(h[1-4]|ul|ol|li|blockquote|hr|div|table)/;
        text = text.split(/\n{2,}/)
            .map(chunk => {
                chunk = chunk.trim();
                if (!chunk) return '';
                if (blockTags.test(chunk)) return chunk;
                return `<p>${chunk.replace(/\n/g, '<br>')}</p>`;
            })
            .filter(Boolean)
            .join('\n');

        text = text.replace(/XKFTBX(\d+)XKFTBX/g, (_, idx) => tableBlocks[parseInt(idx)]);

        text = text.replace(/XKFCBX(\d+)XKFCBX/g, (_, idx) => {
            const { lang, code } = codeBlocks[parseInt(idx)];
            const label = lang || 'code';
            const escapedCode = code
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;');
            const highlighted = syntaxTint(escapedCode, lang);
            return `<div class="code-block-wrap">
  <div class="code-block-header">
    <span class="code-block-lang">${escapeHtml(label)}</span>
    <button class="code-block-copy" onclick="copyCodeBlock(this)" data-code="${encodeURIComponent(code)}">
      <svg viewBox="0 0 24 24"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"/></svg>
      Copy
    </button>
  </div>
  <div class="code-block-body"><pre>${highlighted}</pre></div>
</div>`;
        });

        // ── Restore math placeholders ──────────────────────────────────
        text = text.replace(/XKFMBX(\d+)XKFMBX/g, (_, idx) => {
            const { expr, display } = mathBlocks[parseInt(idx)];
            const escapedExpr = expr
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;');
            return display ? `\\[${escapedExpr}\\]` : `\\(${escapedExpr}\\)`;
        });

        return text;
    }

    // ── Copy code block ───────────────────────────────────────────────
    window.copyCodeBlock = function(btn) {
        const code = decodeURIComponent(btn.dataset.code);
        navigator.clipboard.writeText(code).then(() => {
            btn.classList.add('copied');
            btn.innerHTML = `<svg viewBox="0 0 24 24" style="width:11px;height:11px;stroke:currentColor;fill:none;stroke-width:2;stroke-linecap:round;stroke-linejoin:round"><polyline points="20 6 9 17 4 12"/></svg> Copied!`;
            setTimeout(() => {
                btn.classList.remove('copied');
                btn.innerHTML = `<svg viewBox="0 0 24 24" style="width:11px;height:11px;stroke:currentColor;fill:none;stroke-width:2;stroke-linecap:round;stroke-linejoin:round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"/></svg> Copy`;
            }, 2000);
        });
    };

    // ── Smooth text streaming ─────────────────────────────────────────
    function streamTextIntoElement(el, html, onDone) {
        const WORDS_PER_TICK = 3;
        const TICK_MS        = 28;

        const staging = document.createElement('div');
        staging.innerHTML = html;

        const live = staging.cloneNode(true);

        const pairs = [];
        const stageWalker = document.createTreeWalker(staging, NodeFilter.SHOW_TEXT);
        const liveWalker  = document.createTreeWalker(live,    NodeFilter.SHOW_TEXT);
        let sn, ln;
        while ((sn = stageWalker.nextNode()) && (ln = liveWalker.nextNode())) {
            if (sn.nodeValue.trim()) {
                ln.nodeValue = '';
                pairs.push({ staging: sn, live: ln, full: sn.nodeValue });
            }
        }

        el.innerHTML = '';
        el.appendChild(live);

        if (pairs.length === 0) {
            el.innerHTML = html;
            onDone && onDone();
            return;
        }

        const cursor = document.createElement('span');
        cursor.className = 'streaming-cursor';
        el.appendChild(cursor);

        const wordQueue = [];
        pairs.forEach((pair, pairIdx) => {
            const tokens = pair.full.split(/(\s+)/);
            tokens.forEach(tok => {
                if (tok !== '') wordQueue.push({ pairIdx, tok });
            });
        });

        let qIdx = 0;
        const written = new Array(pairs.length).fill('');

        function tick() {
            if (qIdx >= wordQueue.length) {
                pairs.forEach(p => { p.live.nodeValue = p.full; });
                cursor.remove();
                onDone && onDone();
                return;
            }

            try {
                const currentPair = pairs[wordQueue[Math.min(qIdx, wordQueue.length - 1)].pairIdx];
                if (currentPair && currentPair.live.parentNode) {
                    currentPair.live.parentNode.insertBefore(cursor, currentPair.live.nextSibling);
                }
            } catch(e) {}

            let wordsThisTick = 0;
            while (qIdx < wordQueue.length && wordsThisTick < WORDS_PER_TICK) {
                const { pairIdx, tok } = wordQueue[qIdx];
                written[pairIdx] += tok;
                pairs[pairIdx].live.nodeValue = written[pairIdx];
                qIdx++;
                if (tok.trim()) wordsThisTick++;
            }

            scrollToBottom();
            setTimeout(tick, TICK_MS);
        }

        tick();
    }

    // ── Bubbles & actions ─────────────────────────────────────────────
    function buildResponseActions(aiText, lastUserQuery) {
        const wrap = document.createElement('div');
        wrap.className = 'response-actions';

        const copyBtn = document.createElement('button');
        copyBtn.className = 'action-btn'; copyBtn.setAttribute('data-tip', 'Copy');
        copyBtn.innerHTML = `<svg viewBox="0 0 24 24"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"/></svg>`;
        copyBtn.addEventListener('click', () => {
            navigator.clipboard.writeText(aiText).then(() => {
                copyBtn.classList.add('copied'); copyBtn.setAttribute('data-tip', 'Copied!');
                copyBtn.innerHTML = `<svg viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>`;
                setTimeout(() => {
                    copyBtn.classList.remove('copied'); copyBtn.setAttribute('data-tip', 'Copy');
                    copyBtn.innerHTML = `<svg viewBox="0 0 24 24"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"/></svg>`;
                }, 2000);
            });
        });

        const retryBtn = document.createElement('button');
        retryBtn.className = 'action-btn'; retryBtn.setAttribute('data-tip', 'Retry');
        retryBtn.innerHTML = `<svg viewBox="0 0 24 24"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 102.13-9.36L1 10"/></svg>`;
        retryBtn.addEventListener('click', () => {
            omnibar.value = lastUserQuery; omnibar.style.height = 'auto';
            omnibar.style.height = Math.min(omnibar.scrollHeight, 192) + 'px'; omnibar.focus();
            inputWrapper.style.boxShadow = '0 0 0 3px rgba(20,184,166,0.25)';
            setTimeout(() => { inputWrapper.style.boxShadow = ''; }, 1200);
        });

        const likeBtn = document.createElement('button');
        likeBtn.className = 'action-btn'; likeBtn.setAttribute('data-tip', 'Good response');
        likeBtn.innerHTML = `<svg viewBox="0 0 24 24"><path d="M14 9V5a3 3 0 00-3-3l-4 9v11h11.28a2 2 0 002-1.7l1.38-9a2 2 0 00-2-2.3H14z"/><path d="M7 22H4a2 2 0 01-2-2v-7a2 2 0 012-2h3"/></svg>`;

        const dislikeBtn = document.createElement('button');
        dislikeBtn.className = 'action-btn'; dislikeBtn.setAttribute('data-tip', 'Bad response');
        dislikeBtn.innerHTML = `<svg viewBox="0 0 24 24"><path d="M10 15v4a3 3 0 003 3l4-9V2H5.72a2 2 0 00-2 1.7l-1.38 9a2 2 0 002 2.3H10z"/><path d="M17 2h2.67A2.31 2.31 0 0122 4v7a2.31 2.31 0 01-2.33 2H17"/></svg>`;

        likeBtn.addEventListener('click', () => {
            if (likeBtn.classList.contains('liked')) { likeBtn.classList.remove('liked'); likeBtn.setAttribute('data-tip', 'Good response'); }
            else { likeBtn.classList.add('liked'); likeBtn.setAttribute('data-tip', 'Liked!'); dislikeBtn.classList.remove('disliked'); dislikeBtn.setAttribute('data-tip', 'Bad response'); }
        });
        dislikeBtn.addEventListener('click', () => {
            if (dislikeBtn.classList.contains('disliked')) { dislikeBtn.classList.remove('disliked'); dislikeBtn.setAttribute('data-tip', 'Bad response'); }
            else { dislikeBtn.classList.add('disliked'); dislikeBtn.setAttribute('data-tip', 'Disliked'); likeBtn.classList.remove('liked'); likeBtn.setAttribute('data-tip', 'Good response'); }
        });

        wrap.appendChild(copyBtn); wrap.appendChild(retryBtn);
        wrap.appendChild(likeBtn); wrap.appendChild(dislikeBtn);
        return wrap;
    }

    // ── buildBubble ───────────────────────────────────────────────────
    function buildBubble(role, content) {
        const div = document.createElement('div');
        div.classList.add('bubble-enter');
        if (role === 'user') {
            div.style.cssText = 'display:flex;justify-content:flex-end;margin-bottom:8px;';
            div.innerHTML = `<div style="background:#f0f9f7;border:1px solid rgba(20,184,166,0.15);border-radius:18px 18px 4px 18px;padding:12px 18px;max-width:75%;text-align:left;"><p style="font-size:0.95rem;line-height:1.6;margin:0;color:#33332D;font-weight:400;">${escapeHtml(content)}</p></div>`;
        } else {
            const formatted = renderMarkdown(autoFenceStrayCode(content));
            div.style.cssText = 'margin-bottom:24px;padding:0 4px;';
            div.innerHTML = `<div class="ai-content" style="font-size:0.97rem;color:#33332D;font-weight:300;line-height:1.75;">${formatted}</div>`;
            div.appendChild(buildResponseActions(content, ''));
            // Render math in the freshly added content
            renderMath(div.querySelector('.ai-content'));
        }
        return div;
    }

    // ── Generate ──────────────────────────────────────────────────────
    async function handleGenerate() {
        if (isGenerating) return;
        const query = omnibar.value.trim();
        if (!query && pendingAttachments.length === 0) return;
        if (!currentUser) { alert('Please log in to use Sovereign Intelligence.'); return; }

        enterChatMode();
        isGenerating = true;
        sendBtn.disabled = true;
        btnText.innerHTML = `<span class="flex items-center gap-1">&#9889; Generating<span class="loading-wave ml-1"><span></span><span></span><span></span></span></span>`;

        const attachmentsToSend = [...pendingAttachments];
        pendingAttachments = [];
        attachmentPreviews.innerHTML = '';
        omnibar.value = ''; omnibar.style.height = '';
        const displayQuery = query || '(attached file/image)';

        try {
            if (!currentConvId) {
                const title = displayQuery.length > 40 ? displayQuery.substring(0, 40) + '…' : displayQuery;
                const { data: newConv, error: convErr } = await db
                    .from('conversations').insert([{ user_id: currentUser.id, title }]).select().single();
                if (convErr) throw convErr;
                currentConvId = newConv.id;
            }

            await db.from('messages').insert([{ conversation_id: currentConvId, role: 'user', content: displayQuery }]);
            conversationHistory.push({ role: 'user', parts: [{ text: displayQuery }] });

            // User bubble
            const userBubble = document.createElement('div');
            userBubble.classList.add('bubble-enter');
            userBubble.style.cssText = 'display:flex;justify-content:flex-end;margin-bottom:8px;';
            let attachmentHtml = '';
            attachmentsToSend.forEach(att => {
                if (att.type === 'image' && att.previewUrl) attachmentHtml += `<img src="${att.previewUrl}" class="user-attachment-img" alt="${escapeHtml(att.name)}">`;
                else attachmentHtml += `<div class="user-attachment-file"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><polyline points="14 2 14 8 20 8"/></svg> ${escapeHtml(att.name)}</div>`;
            });
            userBubble.innerHTML = `<div style="background:#f0f9f7;border:1px solid rgba(20,184,166,0.15);border-radius:18px 18px 4px 18px;padding:12px 18px;max-width:75%;text-align:left;">${attachmentHtml}${query ? `<p style="font-size:0.95rem;line-height:1.6;margin:0;color:#33332D;font-weight:400;">${escapeHtml(query)}</p>` : ''}</div>`;
            thread.appendChild(userBubble);
            activateCompactSendBtn();
            scrollToBottom();

            // AI bubble with loading dots
            const aiBubble = document.createElement('div');
            aiBubble.classList.add('bubble-enter');
            aiBubble.style.cssText = 'margin-bottom:24px;padding:0 4px;';
            aiBubble.innerHTML = `<div class="three-dot-loader"><span></span><span></span><span></span></div><div class="ai-content" style="display:none;font-size:0.97rem;color:#33332D;font-weight:300;line-height:1.75;"></div>`;
            thread.appendChild(aiBubble);
            scrollToBottom();

            const [response] = await Promise.all([
                fetch(EDGE_URL, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${currentSession.access_token}` },
                    body: JSON.stringify({
                        model: selectedModel,
                        messages: conversationHistory,
                        attachments: attachmentsToSend.map(a => ({
                            type: a.type, mediaType: a.mediaType, data: a.data || null,
                            name: a.name, text: a.text || null,
                        }))
                    })
                }),
                new Promise(resolve => setTimeout(resolve, 3000))
            ]);

            const loader    = aiBubble.querySelector('.three-dot-loader');
            const aiContent = aiBubble.querySelector('.ai-content');

            if (!response.ok) {
                loader.remove(); aiContent.style.display = 'block';
                const errData = await response.json().catch(() => ({}));
                aiContent.innerHTML = `<span style="color:#ef4444;">Pipeline error: ${escapeHtml(errData.error || response.statusText)}</span>`;
                return;
            }

            const data = await response.json();
            if (data.error) {
                loader.remove(); aiContent.style.display = 'block';
                const msg = typeof data.error === 'object' ? (data.error.message || JSON.stringify(data.error)) : data.error;
                aiContent.innerHTML = `<span style="color:#ef4444;">Pipeline error: ${escapeHtml(msg)}</span>`;
                return;
            }

            const aiText   = data.result || 'No response returned.';
            const preFenced = autoFenceStrayCode(aiText);
            const rendered  = renderMarkdown(preFenced);

            loader.style.transition = 'opacity 0.3s'; loader.style.opacity = '0';
            await new Promise(r => setTimeout(r, 300));
            loader.remove();

            aiContent.style.display = 'block';
            aiContent.style.opacity = '1';

            await new Promise(resolve => {
                streamTextIntoElement(aiContent, rendered, resolve);
            });

            // ── Render math after streaming finishes ──────────────────
            renderMath(aiContent);

            aiBubble.appendChild(buildResponseActions(aiText, query));
            scrollToBottom();

            await db.from('messages').insert([{ conversation_id: currentConvId, role: 'model', content: aiText }]);
            conversationHistory.push({ role: 'model', parts: [{ text: aiText }] });
            await loadHistory();

        } catch (err) {
            console.error('Generation fault:', err);
        } finally {
            btnText.innerText = 'Generate Sovereign Intelligence';
            sendBtn.disabled = false;
            isGenerating = false;
        }
    }

    // ── Input events ──────────────────────────────────────────────────
    sendBtn.addEventListener('click', handleGenerate);
    omnibar.addEventListener('keydown', e => {
        if (e.key === 'Enter') {
            if (e.altKey) {
                e.preventDefault();
                const start = omnibar.selectionStart;
                const end = omnibar.selectionEnd;
                omnibar.value = omnibar.value.substring(0, start) + '\n' + omnibar.value.substring(end);
                omnibar.selectionStart = omnibar.selectionEnd = start + 1;
                omnibar.dispatchEvent(new Event('input'));
            } else if (!e.shiftKey && !e.ctrlKey && !e.metaKey) {
                e.preventDefault();
                handleGenerate();
            }
        }
    });
    omnibar.addEventListener('input', () => {
        omnibar.style.height = 'auto';
        omnibar.style.height = Math.min(omnibar.scrollHeight, 192) + 'px';
    });
    document.querySelectorAll('[data-prompt]').forEach(chip => {
        chip.addEventListener('click', () => { omnibar.value = chip.getAttribute('data-prompt'); omnibar.focus(); });
    });

    // ── Placeholder typewriter ────────────────────────────────────────
    // NOTE: loopIdx, charIdx, deleting, speed, timer, stopped are now declared at the top (see State section)

    const phrases = [
        "Ex: Plan a sustainable solar irrigation project for a small-scale farm near Kisumu, Kenya, accounting for localized rainfall and trade dynamics.",
        "Ex: Build a high-performance TypeScript microservice to handle ultra-low latency mobile money settlement pipelines securely.",
        "Ex: Generate a structural manufacturing account statement and multi-column ledger tracking seasonal revenue fluctuations.",
        "Ex: Craft a compelling long-form narrative exploring the philosophical intersections of digital sovereignty and local networks."
    ];

    function typeTick() {
        if (stopped) return;
        const phrase = phrases[loopIdx];
        if (deleting) { omnibar.placeholder = phrase.substring(0, --charIdx); speed = 15; }
        else          { omnibar.placeholder = phrase.substring(0, ++charIdx); speed = 35; }
        if (!deleting && charIdx === phrase.length) { speed = 3500; deleting = true; }
        else if (deleting && charIdx === 0) { deleting = false; loopIdx = (loopIdx + 1) % phrases.length; speed = 600; }
        timer = setTimeout(typeTick, speed);
    }
    function stopPlaceholder() { stopped = true; clearTimeout(timer); omnibar.placeholder = 'Ask anything — what would you like to analyse today?'; }
    function startPlaceholder() { stopped = false; loopIdx = 0; charIdx = 0; deleting = false; timer = setTimeout(typeTick, 1200); }

    // ── Reminder toast ────────────────────────────────────────────────
    function hideReminder() { reminder.classList.add('translate-y-40', 'opacity-0', 'pointer-events-none'); }
    function showReminder() { reminder.classList.remove('translate-y-40', 'opacity-0', 'pointer-events-none'); }
    document.getElementById('dismiss-reminder-btn').addEventListener('click', () => {
        hideReminder(); sessionStorage.setItem('karfi-login-reminder-dismissed', 'true');
    });

})();
});