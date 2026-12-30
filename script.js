
    // ==================== PWA MANIFEST (Dynamic Blob URL) ====================
    (function setupPWA() {
      try {
        const svgIcon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="120" fill="#090D16"/><rect x="48" y="48" width="416" height="416" rx="96" fill="#0F172A" stroke="#10B981" stroke-width="18"/><text x="256" y="310" font-family="sans-serif" font-size="180" font-weight="bold" fill="#10B981" text-anchor="middle">ح</text></svg>`;
        const iconUrl = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgIcon);
        const manifest = {
          name: 'حسابي - إدارة حسابات العملاء',
          short_name: 'حسابي',
          description: 'نظام محاسبي شخصي سريع لإدارة حسابات العملاء والدفعات والمصروفات',
          start_url: '.',
          display: 'standalone',
          orientation: 'portrait',
          background_color: '#090D16',
          theme_color: '#090D16',
          lang: 'ar',
          dir: 'rtl',
          icons: [
            { src: iconUrl, sizes: '192x192', type: 'image/svg+xml' },
            { src: iconUrl, sizes: '512x512', type: 'image/svg+xml' }
          ]
        };
        const blob = new Blob([JSON.stringify(manifest)], { type: 'application/json' });
        const link = document.createElement('link');
        link.rel = 'manifest';
        link.href = URL.createObjectURL(blob);
        document.head.appendChild(link);

        const appleIcon = document.createElement('link');
        appleIcon.rel = 'apple-touch-icon';
        appleIcon.href = iconUrl;
        document.head.appendChild(appleIcon);
      } catch (e) {
        console.warn('PWA setup skipped:', e);
      }
    })();

    // ==================== STATE & STORAGE ====================
    const STORAGE_KEY = 'hesabi_app_data_v1';

    function getTodayISO() {
      const now = new Date();
      const offset = now.getTimezoneOffset() * 60000;
      return new Date(now - offset).toISOString().slice(0, 10);
    }

    function daysAgoISO(days) {
      const d = new Date();
      d.setDate(d.getDate() - days);
      const offset = d.getTimezoneOffset() * 60000;
      return new Date(d - offset).toISOString().slice(0, 10);
    }

    const FALLBACK_CATEGORY = 'أخرى';
    const DEFAULT_CATEGORIES = ['مواد بناء', 'نقل', 'يومية عمال', 'مصاريف تشغيل', FALLBACK_CATEGORY];

    const MAX_ATTACHMENTS = 4;
    const MAX_ATTACHMENT_DATAURL = 480000; // ~360KB per compressed image

    const DEFAULT_DATA = {
      categories: [...DEFAULT_CATEGORIES],
      clients: [
        { id: 'c1', name: 'م. أحمد محمود', phone: '01012345678', createdAt: daysAgoISO(20) },
        { id: 'c2', name: 'الحاج سيد عبد الله', phone: '01198765432', createdAt: daysAgoISO(12) },
        { id: 'c3', name: 'أ. كريم فتحي', phone: '01234567890', createdAt: daysAgoISO(5) }
      ],
      transactions: [
        { id: 't1', type: 'income', clientId: 'c1', amount: 25000, date: daysAgoISO(0), category: 'دفعة', note: 'دفعة تحت حساب أعمال التشطيب', createdAt: Date.now() - 100000 },
        { id: 't2', type: 'expense', clientId: 'c1', amount: 4200, date: daysAgoISO(0), category: 'مواد بناء', note: 'أسمنت ورمل وطوب', createdAt: Date.now() - 200000 },
        { id: 't3', type: 'expense', clientId: 'c1', amount: 1500, date: daysAgoISO(1), category: 'يومية عمال', note: 'يوميات 3 عمال محارة', createdAt: Date.now() - 300000 },
        { id: 't4', type: 'income', clientId: 'c2', amount: 18000, date: daysAgoISO(2), category: 'دفعة', note: 'دفعة مقدمة', createdAt: Date.now() - 400000 },
        { id: 't5', type: 'expense', clientId: '', amount: 650, date: daysAgoISO(3), category: 'نقل', note: 'مشوار نقل خامات ومعدات', createdAt: Date.now() - 500000 },
        { id: 't6', type: 'expense', clientId: 'c2', amount: 3400, date: daysAgoISO(5), category: 'مواد بناء', note: 'مواسير سباكة ووصلات', createdAt: Date.now() - 600000 },
        { id: 't7', type: 'income', clientId: 'c3', amount: 9500, date: daysAgoISO(9), category: 'دفعة', note: 'دفعة استلام مرحلة أولى', createdAt: Date.now() - 700000 }
      ]
    };

    let state = loadState();
    let activeTab = 'dashboard';
    let dashFilter = 'all';
    let clientFilter = 'all';
    let selectedClientId = null;
    let pendingDeleteTxConfirm = false;
    let pendingDeleteCategory = null;
    let resetConfirmStep = 0;

    // Pending / working attachments per form (base64 data URLs stored on the transaction)
    const attachmentState = {
      income: [],
      expense: [],
      'edit-tx': []
    };

    function normalizeState(parsed) {
      const safe = parsed && typeof parsed === 'object' ? parsed : {};
      const clients = Array.isArray(safe.clients) ? safe.clients : [];

      let categories;
      if (Array.isArray(safe.categories) && safe.categories.length > 0) {
        categories = [];
        const seen = new Set();
        safe.categories.forEach(c => {
          if (typeof c !== 'string') return;
          const name = c.trim();
          if (!name) return;
          const key = name.toLowerCase();
          if (seen.has(key)) return;
          seen.add(key);
          categories.push(name);
        });
      } else {
        categories = [...DEFAULT_CATEGORIES];
      }
      if (!categories.includes(FALLBACK_CATEGORY)) categories.push(FALLBACK_CATEGORY);

      const transactions = (Array.isArray(safe.transactions) ? safe.transactions : []).map(tx => {
        const clean = { ...tx };
        clean.attachments = Array.isArray(tx.attachments)
          ? tx.attachments.filter(a => a && typeof a.data === 'string' && a.data)
          : [];
        return clean;
      });

      return { clients, transactions, categories };
    }

    function loadState() {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) {
          const initial = normalizeState(structuredClone(DEFAULT_DATA));
          localStorage.setItem(STORAGE_KEY, JSON.stringify(initial));
          return initial;
        }
        const parsed = JSON.parse(raw);
        if (!parsed || !Array.isArray(parsed.clients) || !Array.isArray(parsed.transactions)) {
          return normalizeState(structuredClone(DEFAULT_DATA));
        }
        return normalizeState(parsed);
      } catch (e) {
        return normalizeState(structuredClone(DEFAULT_DATA));
      }
    }

    function saveState() {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
        return true;
      } catch (e) {
        showToast('تعذّر الحفظ: المساحة التخزينية ممتلئة، احذف بعض الصور المرفقة وحاول مرة أخرى', 'error');
        return false;
      }
    }

    function uid(prefix = 'id') {
      return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    }

    // ==================== HELPERS ====================
    function formatNum(num) {
      const n = Number(num) || 0;
      return n.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
    }

    function formatDateAr(iso) {
      if (!iso) return '';
      const today = getTodayISO();
      const yesterday = daysAgoISO(1);
      if (iso === today) return 'اليوم';
      if (iso === yesterday) return 'أمس';
      const [y, m, d] = iso.split('-');
      return `${d}/${m}/${y}`;
    }

    function getClientById(id) {
      return state.clients.find(c => c.id === id) || null;
    }

    function matchesDateFilter(dateStr, filter) {
      if (filter === 'all') return true;
      const today = getTodayISO();
      if (filter === 'today') return dateStr === today;
      if (filter === 'week') {
        return dateStr >= daysAgoISO(6) && dateStr <= today;
      }
      if (filter === 'month') {
        return dateStr.slice(0, 7) === today.slice(0, 7);
      }
      return true;
    }

    function getPeriodLabel(filter) {
      return { today: 'اليوم', week: 'الأسبوع ده', month: 'الشهر ده', all: 'كل الفترات' }[filter] || 'كل الفترات';
    }

    function showToast(text, type = 'success') {
      const container = document.getElementById('toast-container');
      const icon = document.getElementById('toast-icon');
      const textEl = document.getElementById('toast-text');
      const box = document.getElementById('toast-box');

      textEl.textContent = text;
      if (type === 'success') {
        icon.innerHTML = `<span class="text-emerald-400">✔</span>`;
        box.className = 'toast-anim glass-strong px-4 py-2.5 rounded-2xl shadow-2xl flex items-center gap-2 text-sm font-bold text-emerald-300 border border-emerald-400/30';
      } else if (type === 'error') {
        icon.innerHTML = `<span class="text-rose-400">✕</span>`;
        box.className = 'toast-anim glass-strong px-4 py-2.5 rounded-2xl shadow-2xl flex items-center gap-2 text-sm font-bold text-rose-300 border border-rose-400/30';
      } else {
        icon.innerHTML = `<span class="text-sky-400">ℹ</span>`;
        box.className = 'toast-anim glass-strong px-4 py-2.5 rounded-2xl shadow-2xl flex items-center gap-2 text-sm font-bold text-sky-300 border border-sky-400/30';
      }

      container.classList.remove('hidden');
      clearTimeout(window._toastTimer);
      window._toastTimer = setTimeout(() => {
        container.classList.add('hidden');
      }, 2400);
    }

    function openModal(id) {
      document.getElementById(id).classList.remove('hidden');
      if (id === 'settings-modal') {
        resetConfirmStep = 0;
        const btn = document.getElementById('btn-reset-all');
        btn.textContent = 'مسح جميع البيانات';
      }
    }

    function closeModal(id) {
      document.getElementById(id).classList.add('hidden');
      pendingDeleteTxConfirm = false;
      const delBtn = document.getElementById('btn-delete-tx');
      if (delBtn) delBtn.textContent = 'حذف';
      if (id === 'edit-tx-modal') {
        attachmentState['edit-tx'] = [];
        renderAttachmentPreviews('edit-tx');
      }
      if (id === 'attachment-viewer-modal') {
        const img = document.getElementById('viewer-img');
        if (img) img.removeAttribute('src');
      }
      if (id === 'statement-modal') {
        statementRunId++;
        statementPdf = null;
        const host = document.getElementById('stmt-render-host');
        if (host) host.innerHTML = '';
        const preview = document.getElementById('stmt-preview');
        if (preview) preview.innerHTML = '';
        const loading = document.getElementById('stmt-loading');
        if (loading) loading.classList.add('hidden');
        setStatementButtons(false);
      }
    }

    // ==================== NAVIGATION ====================
    function switchTab(tab) {
      activeTab = tab;
      document.querySelectorAll('main > section').forEach(sec => sec.classList.add('hidden'));
      document.querySelectorAll('.nav-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.tab === tab);
      });

      const titleEl = document.getElementById('header-title');
      const subEl = document.getElementById('header-subtitle');

      if (tab === 'dashboard') {
        document.getElementById('view-dashboard').classList.remove('hidden');
        titleEl.textContent = 'حسابي';
        subEl.textContent = 'أهلاً بك 👋 متابعة سريعة لحساباتك';
        renderDashboard();
      } else if (tab === 'income') {
        document.getElementById('view-income').classList.remove('hidden');
        titleEl.textContent = 'استلام دفعة';
        subEl.textContent = 'تسجيل قبض جديد لحساب عميل';
      } else if (tab === 'expense') {
        document.getElementById('view-expense').classList.remove('hidden');
        titleEl.textContent = 'تسجيل مصروف';
        subEl.textContent = 'صرف عام أو مخصوم من عميل';
        renderExpenseCategoryChips();
      } else if (tab === 'categories') {
        pendingDeleteCategory = null;
        document.getElementById('view-categories').classList.remove('hidden');
        titleEl.textContent = 'إدارة التصنيفات';
        subEl.textContent = `${state.categories.length} تصنيف متاح للاختيار السريع`;
        renderCategories();
      } else if (tab === 'clients') {
        document.getElementById('view-clients').classList.remove('hidden');
        titleEl.textContent = 'العملاء وكشف الحساب';
        subEl.textContent = `${state.clients.length} عميل مسجّل`;
        renderClients();
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    document.querySelectorAll('.nav-btn').forEach(btn => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    // ==================== RENDER: DASHBOARD ====================
    function renderDashboard() {
      const filtered = state.transactions
        .filter(tx => matchesDateFilter(tx.date, dashFilter))
        .sort((a, b) => (b.date.localeCompare(a.date)) || (b.createdAt - a.createdAt));

      const totalIncome = filtered.filter(t => t.type === 'income').reduce((s, t) => s + Number(t.amount), 0);
      const totalExpense = filtered.filter(t => t.type === 'expense').reduce((s, t) => s + Number(t.amount), 0);
      const net = totalIncome - totalExpense;

      document.getElementById('dash-income').textContent = `${formatNum(totalIncome)} ج.م`;
      document.getElementById('dash-expense').textContent = `${formatNum(totalExpense)} ج.م`;
      document.getElementById('dash-net').textContent = formatNum(net);
      document.getElementById('dash-period-label').textContent = getPeriodLabel(dashFilter);

      const listEl = document.getElementById('dash-recent-list');
      const recent = filtered.slice(0, 10);

      if (recent.length === 0) {
        listEl.innerHTML = `
          <div class="col-span-full glass rounded-2xl p-6 text-center text-slate-400 text-xs">
            مفيش حركات مالية في الفترة دي حالياً.
          </div>
        `;
        return;
      }

      listEl.innerHTML = recent.map(tx => renderTxCard(tx, true)).join('');
    }

    function renderTxCard(tx, showClientName = true) {
      const isIncome = tx.type === 'income';
      const client = tx.clientId ? getClientById(tx.clientId) : null;
      const clientLabel = client ? client.name : (isIncome ? 'عميل غير محدد' : 'مصروف عام');
      const subtitle = isIncome
        ? (tx.note || 'دفعة مستلمة')
        : `${tx.category || 'مصروف'}${tx.note ? ' • ' + tx.note : ''}`;
      const attCount = Array.isArray(tx.attachments) ? tx.attachments.length : 0;
      const attBadge = attCount
        ? `<button
            type="button"
            onclick="event.stopPropagation(); openTxAttachmentViewer('${tx.id}', 0)"
            class="inline-flex items-center gap-0.5 text-[10px] font-bold text-sky-400 bg-sky-500/10 border border-sky-400/20 px-1.5 py-0.5 rounded-md hover:bg-sky-500/20 transition shrink-0"
            title="عرض الصور المرفقة"
          >
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>
            ${attCount}
          </button>`
        : '';

      return `
        <div
          onclick="openEditTxModal('${tx.id}')"
          class="glass rounded-2xl p-3 flex items-center justify-between gap-3 cursor-pointer hover:bg-white/[0.07] transition active:scale-[0.99]"
        >
          <div class="flex items-center gap-3 min-w-0">
            <div class="w-10 h-10 rounded-2xl shrink-0 flex items-center justify-center ${isIncome ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/20' : 'bg-orange-500/15 text-orange-400 border border-orange-500/20'}">
              ${isIncome
                ? `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14"/><path d="m19 12-7 7-7-7"/></svg>`
                : `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5"/><path d="m5 12 7-7 7 7"/></svg>`
              }
            </div>
            <div class="min-w-0">
              <div class="text-sm font-bold text-white truncate">${showClientName ? escapeHtml(clientLabel) : escapeHtml(subtitle)}</div>
              <div class="text-[11px] text-slate-400 mt-0.5 flex items-center gap-1.5 min-w-0">
                <span class="truncate">${showClientName ? escapeHtml(subtitle) + ' • ' : ''}${formatDateAr(tx.date)}</span>
                ${attBadge}
              </div>
            </div>
          </div>
          <div class="text-left shrink-0">
            <div class="text-sm font-extrabold tabular-nums ${isIncome ? 'text-emerald-400' : 'text-orange-400'}">
              ${isIncome ? '+' : '-'}${formatNum(tx.amount)}
            </div>
            <div class="text-[10px] text-slate-500 font-medium">ج.م</div>
          </div>
        </div>
      `;
    }

    function escapeHtml(str) {
      return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
    }

    // Dashboard Date Filter Chips
    document.querySelectorAll('#dash-date-filters .date-chip').forEach(chip => {
      chip.addEventListener('click', () => {
        dashFilter = chip.dataset.filter;
        document.querySelectorAll('#dash-date-filters .date-chip').forEach(c => {
          c.className = 'date-chip shrink-0 px-3.5 py-1.5 rounded-full text-xs font-bold glass text-slate-300 transition active:scale-95';
        });
        chip.className = 'date-chip shrink-0 px-3.5 py-1.5 rounded-full text-xs font-bold bg-sky-500/20 text-sky-400 border border-sky-400/30 transition active:scale-95';
        renderDashboard();
      });
    });

    // ==================== SEARCHABLE CLIENT PICKERS ====================
    function setupClientAutocomplete(inputId, hiddenId, dropdownId, allowGeneral = false, onSelectCallback = null) {
      const input = document.getElementById(inputId);
      const hidden = document.getElementById(hiddenId);
      const dropdown = document.getElementById(dropdownId);

      function renderDropdown(query) {
        const q = (query || '').trim().toLowerCase();
        const matches = state.clients.filter(c => c.name.toLowerCase().includes(q));
        let html = '';

        if (allowGeneral) {
          html += `
            <button type="button" data-id="" data-name="" class="w-full px-4 py-2.5 text-right text-xs font-bold text-slate-300 hover:bg-white/10 flex items-center justify-between">
              <span>مصروف عام (غير مرتبط بعميل)</span>
              <span class="text-orange-400 text-[10px]">عام</span>
            </button>
          `;
        }

        matches.forEach(c => {
          html += `
            <button type="button" data-id="${c.id}" data-name="${escapeHtml(c.name)}" class="w-full px-4 py-2.5 text-right text-sm text-white hover:bg-white/10 flex items-center justify-between">
              <span class="font-bold">${escapeHtml(c.name)}</span>
              ${c.phone ? `<span class="text-[11px] text-slate-400 tabular-nums">${escapeHtml(c.phone)}</span>` : ''}
            </button>
          `;
        });

        const exactExists = state.clients.some(c => c.name.trim().toLowerCase() === q);
        if (q && !exactExists) {
          html += `
            <button type="button" data-new-name="${escapeHtml(query.trim())}" class="w-full px-4 py-2.5 text-right text-xs font-bold text-emerald-400 hover:bg-emerald-500/10 flex items-center gap-2">
              <span>+ إضافة عميل جديد: "${escapeHtml(query.trim())}"</span>
            </button>
          `;
        }

        if (!html) {
          html = `<div class="px-4 py-3 text-xs text-slate-400 text-center">لا توجد نتائج</div>`;
        }

        dropdown.innerHTML = html;
        dropdown.classList.remove('hidden');

        dropdown.querySelectorAll('button').forEach(btn => {
          btn.addEventListener('mousedown', (e) => {
            e.preventDefault();
            if (btn.dataset.newName !== undefined) {
              openAddClientModal(btn.dataset.newName, (newClient) => {
                input.value = newClient.name;
                hidden.value = newClient.id;
                dropdown.classList.add('hidden');
                if (onSelectCallback) onSelectCallback(newClient);
              });
            } else {
              input.value = btn.dataset.name;
              hidden.value = btn.dataset.id;
              dropdown.classList.add('hidden');
              if (onSelectCallback) onSelectCallback(btn.dataset.id ? { id: btn.dataset.id, name: btn.dataset.name } : null);
            }
          });
        });
      }

      input.addEventListener('focus', () => renderDropdown(input.value));
      input.addEventListener('input', () => {
        hidden.value = '';
        renderDropdown(input.value);
      });
      input.addEventListener('blur', () => {
        setTimeout(() => dropdown.classList.add('hidden'), 150);
      });
    }

    setupClientAutocomplete('income-client-input', 'income-client-id', 'income-client-dropdown', false);
    setupClientAutocomplete('expense-client-input', 'expense-client-id', 'expense-client-dropdown', true, (selected) => {
      document.getElementById('expense-client-clear').classList.toggle('hidden', !selected);
    });

    document.getElementById('expense-client-clear').addEventListener('click', () => {
      document.getElementById('expense-client-input').value = '';
      document.getElementById('expense-client-id').value = '';
      document.getElementById('expense-client-clear').classList.add('hidden');
    });

    // ==================== ADD CLIENT MODAL ====================
    let addClientCallback = null;
    function openAddClientModal(prefillName = '', cb = null) {
      addClientCallback = cb;
      document.getElementById('new-client-name').value = prefillName;
      document.getElementById('new-client-phone').value = '';
      openModal('add-client-modal');
      setTimeout(() => document.getElementById('new-client-name').focus(), 100);
    }

    document.getElementById('form-add-client').addEventListener('submit', (e) => {
      e.preventDefault();
      const name = document.getElementById('new-client-name').value.trim();
      const phone = document.getElementById('new-client-phone').value.trim();
      if (!name) return;

      const newClient = {
        id: uid('c'),
        name,
        phone,
        createdAt: getTodayISO()
      };
      state.clients.unshift(newClient);
      saveState();
      closeModal('add-client-modal');
      showToast(`تمت إضافة العميل: ${name}`, 'success');

      if (addClientCallback) {
        addClientCallback(newClient);
        addClientCallback = null;
      }
      if (activeTab === 'clients') renderClients();
    });

    // ==================== ATTACHMENTS (CAMERA / GALLERY) ====================
    let viewerAttachment = null;

    function readFileAsDataURL(file) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error('read failed'));
        reader.readAsDataURL(file);
      });
    }

    function loadImageFromDataUrl(src) {
      return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('decode failed'));
        img.src = src;
      });
    }

    // Compress & resize image on the client so attachments fit in localStorage
    async function compressImageFile(file) {
      if (!file.type || !file.type.startsWith('image/')) {
        throw new Error('unsupported type');
      }
      const rawDataUrl = await readFileAsDataURL(file);
      const img = await loadImageFromDataUrl(rawDataUrl);
      const srcW = img.naturalWidth || img.width;
      const srcH = img.naturalHeight || img.height;
      if (!srcW || !srcH) throw new Error('invalid image');

      const attempts = [
        { max: 1000, quality: 0.72 },
        { max: 800, quality: 0.62 },
        { max: 640, quality: 0.55 }
      ];
      let best = '';
      for (const attempt of attempts) {
        const scale = Math.min(1, attempt.max / Math.max(srcW, srcH));
        const w = Math.max(1, Math.round(srcW * scale));
        const h = Math.max(1, Math.round(srcH * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('canvas unavailable');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        best = canvas.toDataURL('image/jpeg', attempt.quality);
        if (best.length <= MAX_ATTACHMENT_DATAURL) break;
      }

      const base64 = best.split(',')[1] || '';
      return {
        id: uid('att'),
        name: file.name || 'صورة.jpg',
        type: 'image/jpeg',
        size: Math.round(base64.length * 3 / 4),
        data: best
      };
    }

    async function handleAttachmentFiles(prefix, fileList) {
      const list = attachmentState[prefix];
      if (!list) return;
      const files = Array.from(fileList || []);
      if (!files.length) return;

      let added = 0;
      let limitHit = false;
      for (const file of files) {
        if (list.length >= MAX_ATTACHMENTS) {
          limitHit = true;
          break;
        }
        if (!file.type || !file.type.startsWith('image/')) {
          showToast('اختر صور فقط (JPG / PNG / WEBP)', 'error');
          continue;
        }
        try {
          const att = await compressImageFile(file);
          list.push(att);
          added++;
        } catch (err) {
          showToast('تعذّر قراءة الصورة: ' + (file.name || ''), 'error');
        }
      }

      renderAttachmentPreviews(prefix);
      if (added > 0) {
        const baseMsg = added === 1 ? 'تم إرفاق الصورة بنجاح' : `تم إرفاق ${added} صور بنجاح`;
        showToast(limitHit ? `${baseMsg} (الحد الأقصى ${MAX_ATTACHMENTS} صور لكل حركة)` : baseMsg, 'success');
      } else if (limitHit) {
        showToast(`الحد الأقصى ${MAX_ATTACHMENTS} صور لكل حركة`, 'error');
      }
    }

    function renderAttachmentPreviews(prefix) {
      const wrap = document.getElementById(`${prefix}-attachments-preview`);
      if (!wrap) return;
      const list = attachmentState[prefix] || [];
      if (!list.length) {
        wrap.innerHTML = '';
        wrap.classList.add('hidden');
        return;
      }
      wrap.classList.remove('hidden');
      wrap.innerHTML = list.map((att, idx) => `
        <div class="relative aspect-square rounded-xl overflow-hidden border border-white/10 bg-white/5">
          <img
            src="${escapeHtml(att.data)}"
            alt="${escapeHtml(att.name || 'صورة مرفقة')}"
            class="w-full h-full object-cover cursor-pointer"
            onclick="openAttachmentViewer('${prefix}', ${idx})"
          />
          <button
            type="button"
            onclick="removeAttachment('${prefix}', ${idx})"
            aria-label="حذف الصورة"
            title="حذف الصورة"
            class="absolute top-1 right-1 w-6 h-6 rounded-full bg-black/75 text-white text-[11px] flex items-center justify-center hover:bg-rose-500/90 transition"
          >✕</button>
        </div>
      `).join('');
    }

    function removeAttachment(prefix, idx) {
      const list = attachmentState[prefix];
      if (!list || !list[idx]) return;
      list.splice(idx, 1);
      renderAttachmentPreviews(prefix);
    }

    function showAttachmentViewer(att) {
      if (!att) return;
      viewerAttachment = att;
      document.getElementById('viewer-img').src = att.data;
      document.getElementById('viewer-title').textContent = att.name || 'صورة مرفقة';
      openModal('attachment-viewer-modal');
    }

    function openAttachmentViewer(prefix, idx) {
      const list = attachmentState[prefix] || [];
      showAttachmentViewer(list[idx]);
    }

    function openTxAttachmentViewer(txId, idx) {
      const tx = state.transactions.find(t => t.id === txId);
      if (!tx || !Array.isArray(tx.attachments)) return;
      showAttachmentViewer(tx.attachments[idx]);
    }

    ['income', 'expense', 'edit-tx'].forEach(prefix => {
      const cameraInput = document.getElementById(`${prefix}-camera-input`);
      const galleryInput = document.getElementById(`${prefix}-gallery-input`);
      if (cameraInput) {
        cameraInput.addEventListener('change', (e) => {
          handleAttachmentFiles(prefix, e.target.files);
          e.target.value = '';
        });
      }
      if (galleryInput) {
        galleryInput.addEventListener('change', (e) => {
          handleAttachmentFiles(prefix, e.target.files);
          e.target.value = '';
        });
      }
    });

    document.getElementById('viewer-download').addEventListener('click', () => {
      if (!viewerAttachment) return;
      const a = document.createElement('a');
      a.href = viewerAttachment.data;
      a.download = viewerAttachment.name || 'attachment.jpg';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    });

    // ==================== FORM: INCOME ====================
    document.getElementById('income-date').value = getTodayISO();
    document.getElementById('form-income').addEventListener('submit', (e) => {
      e.preventDefault();
      const nameInput = document.getElementById('income-client-input').value.trim();
      let clientId = document.getElementById('income-client-id').value;
      const amount = parseFloat(document.getElementById('income-amount').value);
      const date = document.getElementById('income-date').value || getTodayISO();
      const note = document.getElementById('income-note').value.trim();

      if (!nameInput) {
        showToast('اكتب أو اختار اسم العميل الأول', 'error');
        return;
      }
      if (isNaN(amount) || amount <= 0) {
        showToast('أدخل مبلغ صحيح أكبر من صفر', 'error');
        return;
      }

      let createdClient = null;
      if (!clientId) {
        const existing = state.clients.find(c => c.name.trim().toLowerCase() === nameInput.toLowerCase());
        if (existing) {
          clientId = existing.id;
        } else {
          const newClient = { id: uid('c'), name: nameInput, phone: '', createdAt: getTodayISO() };
          state.clients.unshift(newClient);
          clientId = newClient.id;
          createdClient = newClient;
        }
      }

      const newTx = {
        id: uid('t'),
        type: 'income',
        clientId,
        amount,
        date,
        category: 'دفعة',
        note,
        attachments: attachmentState.income.map(a => ({ ...a })),
        createdAt: Date.now()
      };
      state.transactions.unshift(newTx);
      if (!saveState()) {
        state.transactions.shift();
        if (createdClient) {
          state.clients = state.clients.filter(c => c.id !== createdClient.id);
        }
        return;
      }

      document.getElementById('form-income').reset();
      document.getElementById('income-client-id').value = '';
      document.getElementById('income-date').value = getTodayISO();
      attachmentState.income = [];
      renderAttachmentPreviews('income');
      showToast('تم حفظ الدفعة بنجاح ✔', 'success');
      renderDashboard();
    });

    // ==================== FORM: EXPENSE ====================
    document.getElementById('expense-date').value = getTodayISO();

    function renderExpenseCategoryChips() {
      const wrap = document.getElementById('expense-categories');
      const hidden = document.getElementById('expense-category');
      if (!wrap || !hidden) return;

      if (!state.categories.includes(hidden.value)) {
        hidden.value = state.categories[0] || FALLBACK_CATEGORY;
      }
      const selected = hidden.value;

      wrap.innerHTML = state.categories.map(cat => {
        const active = cat === selected;
        const cls = active
          ? 'bg-orange-500/20 text-orange-400 border border-orange-400/40'
          : 'glass text-slate-300';
        return `<button type="button" data-cat="${escapeHtml(cat)}" class="cat-chip px-3 py-1.5 rounded-xl text-xs font-bold transition active:scale-95 ${cls}">${escapeHtml(cat)}</button>`;
      }).join('');
    }

    document.getElementById('expense-categories').addEventListener('click', (e) => {
      const chip = e.target.closest('.cat-chip');
      if (!chip) return;
      const cat = chip.dataset.cat;
      if (!state.categories.includes(cat)) return;
      document.getElementById('expense-category').value = cat;
      renderExpenseCategoryChips();
    });

    document.getElementById('form-expense').addEventListener('submit', (e) => {
      e.preventDefault();
      const category = document.getElementById('expense-category').value || FALLBACK_CATEGORY;
      const amount = parseFloat(document.getElementById('expense-amount').value);
      const date = document.getElementById('expense-date').value || getTodayISO();
      const clientId = document.getElementById('expense-client-id').value || '';
      const note = document.getElementById('expense-note').value.trim();

      if (isNaN(amount) || amount <= 0) {
        showToast('أدخل مبلغ صحيح أكبر من صفر', 'error');
        return;
      }

      const newTx = {
        id: uid('t'),
        type: 'expense',
        clientId,
        amount,
        date,
        category,
        note,
        attachments: attachmentState.expense.map(a => ({ ...a })),
        createdAt: Date.now()
      };
      state.transactions.unshift(newTx);
      if (!saveState()) {
        state.transactions.shift();
        return;
      }

      document.getElementById('form-expense').reset();
      document.getElementById('expense-client-id').value = '';
      document.getElementById('expense-client-clear').classList.add('hidden');
      document.getElementById('expense-date').value = getTodayISO();
      attachmentState.expense = [];
      renderAttachmentPreviews('expense');
      renderExpenseCategoryChips();
      showToast('تم تسجيل المصروف بنجاح ✔', 'success');
      renderDashboard();
    });

    // ==================== CATEGORIES MANAGEMENT ====================
    document.getElementById('form-add-category').addEventListener('submit', (e) => {
      e.preventDefault();
      const input = document.getElementById('new-category-name');
      if (addCategory(input.value)) {
        input.value = '';
        input.focus();
      }
    });

    function addCategory(rawName) {
      const name = String(rawName || '').trim().replace(/\s+/g, ' ');
      if (!name) {
        showToast('اكتب اسم التصنيف الأول', 'error');
        return false;
      }
      if (name.length > 40) {
        showToast('اسم التصنيف طويل جداً (40 حرف كحد أقصى)', 'error');
        return false;
      }
      if (state.categories.some(c => c.toLowerCase() === name.toLowerCase())) {
        showToast('التصنيف ده موجود بالفعل', 'error');
        return false;
      }
      state.categories.push(name);
      if (!saveState()) {
        state.categories.pop();
        return false;
      }
      pendingDeleteCategory = null;
      renderCategories();
      renderExpenseCategoryChips();
      showToast(`تمت إضافة التصنيف: ${name}`, 'success');
      return true;
    }

    function renderCategories() {
      const listEl = document.getElementById('categories-list');
      if (!listEl) return;

      if (pendingDeleteCategory && !state.categories.includes(pendingDeleteCategory)) {
        pendingDeleteCategory = null;
      }

      if (activeTab === 'categories') {
        const subEl = document.getElementById('header-subtitle');
        if (subEl) subEl.textContent = `${state.categories.length} تصنيف متاح للاختيار السريع`;
      }

      const usage = {};
      state.transactions.forEach(tx => {
        if (tx.type !== 'expense') return;
        const cat = tx.category || FALLBACK_CATEGORY;
        if (!usage[cat]) usage[cat] = { count: 0, total: 0 };
        usage[cat].count += 1;
        usage[cat].total += Number(tx.amount) || 0;
      });

      const tagIcon = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z"/><circle cx="7.5" cy="7.5" r=".5" fill="currentColor"/></svg>`;

      listEl.innerHTML = state.categories.map((cat, idx) => {
        const st = usage[cat] || { count: 0, total: 0 };
        const isFallback = cat === FALLBACK_CATEGORY;
        const isPendingDelete = pendingDeleteCategory === cat;
        return `
          <div class="glass rounded-2xl p-3 flex items-center justify-between gap-2">
            <div class="flex items-center gap-2.5 min-w-0">
              <div class="w-9 h-9 rounded-xl bg-orange-500/10 border border-orange-500/20 text-orange-400 flex items-center justify-center shrink-0">
                ${tagIcon}
              </div>
              <div class="min-w-0">
                <div class="flex items-center gap-1.5 min-w-0">
                  <span class="text-sm font-bold text-white truncate">${escapeHtml(cat)}</span>
                  ${isFallback ? `<span class="text-[9px] px-1.5 py-0.5 rounded-full bg-sky-500/15 text-sky-400 border border-sky-400/20 font-bold shrink-0">أساسي</span>` : ''}
                </div>
                <div class="text-[11px] text-slate-400 mt-0.5">
                  ${st.count ? `${st.count} مصروف • ${formatNum(st.total)} ج.م` : 'لم يُستخدم في أي مصروف بعد'}
                </div>
              </div>
            </div>
            ${isFallback ? '' : `
              <div class="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onclick="openEditCategoryModal(${idx})"
                  class="px-2.5 py-1.5 rounded-xl glass text-[11px] font-bold text-slate-200 hover:bg-white/10 transition active:scale-95"
                >تعديل</button>
                <button
                  type="button"
                  onclick="requestDeleteCategory(${idx})"
                  class="px-2.5 py-1.5 rounded-xl text-[11px] font-bold transition active:scale-95 ${isPendingDelete ? 'bg-rose-500 text-white' : 'bg-rose-500/15 border border-rose-500/30 text-rose-400 hover:bg-rose-500/25'}"
                >${isPendingDelete ? 'تأكيد؟' : 'حذف'}</button>
              </div>
            `}
          </div>
        `;
      }).join('');
    }

    function openEditCategoryModal(idx) {
      const cat = state.categories[idx];
      if (!cat || cat === FALLBACK_CATEGORY) return;
      document.getElementById('edit-category-old').value = cat;
      const input = document.getElementById('edit-category-name');
      input.value = cat;
      openModal('edit-category-modal');
      setTimeout(() => {
        input.focus();
        input.select();
      }, 80);
    }

    document.getElementById('form-edit-category').addEventListener('submit', (e) => {
      e.preventDefault();
      const oldName = document.getElementById('edit-category-old').value;
      const newName = document.getElementById('edit-category-name').value.trim().replace(/\s+/g, ' ');
      if (!oldName || oldName === FALLBACK_CATEGORY) return;
      if (!newName) {
        showToast('اكتب اسم التصنيف', 'error');
        return;
      }
      if (newName.length > 40) {
        showToast('اسم التصنيف طويل جداً (40 حرف كحد أقصى)', 'error');
        return;
      }
      const idx = state.categories.indexOf(oldName);
      if (idx === -1) {
        closeModal('edit-category-modal');
        renderCategories();
        return;
      }
      if (state.categories.some(c => c !== oldName && c.toLowerCase() === newName.toLowerCase())) {
        showToast('فيه تصنيف تاني بنفس الاسم', 'error');
        return;
      }
      if (newName === oldName) {
        closeModal('edit-category-modal');
        return;
      }

      const prevCategories = [...state.categories];
      const changedTxs = [];
      state.categories[idx] = newName;
      state.transactions.forEach(tx => {
        if (tx.type === 'expense' && tx.category === oldName) {
          changedTxs.push(tx);
          tx.category = newName;
        }
      });
      if (!saveState()) {
        state.categories = prevCategories;
        changedTxs.forEach(tx => { tx.category = oldName; });
        return;
      }

      if (document.getElementById('expense-category').value === oldName) {
        document.getElementById('expense-category').value = newName;
      }
      closeModal('edit-category-modal');
      renderCategories();
      renderExpenseCategoryChips();
      showToast('تم تعديل التصنيف وتحديث المصروفات المرتبطة به', 'success');
    });

    function requestDeleteCategory(idx) {
      const cat = state.categories[idx];
      if (!cat) return;
      if (cat === FALLBACK_CATEGORY) {
        showToast('تصنيف «أخرى» أساسي ولا يمكن حذفه', 'info');
        return;
      }
      if (pendingDeleteCategory === cat) {
        deleteCategory(cat);
        return;
      }
      pendingDeleteCategory = cat;
      renderCategories();
    }

    function deleteCategory(cat) {
      const idx = state.categories.indexOf(cat);
      if (idx === -1 || cat === FALLBACK_CATEGORY) return;

      const prevCategories = [...state.categories];
      state.categories.splice(idx, 1);
      if (!state.categories.includes(FALLBACK_CATEGORY)) state.categories.push(FALLBACK_CATEGORY);
      if (!saveState()) {
        state.categories = prevCategories;
        return;
      }

      pendingDeleteCategory = null;
      if (document.getElementById('expense-category').value === cat) {
        document.getElementById('expense-category').value = '';
      }
      renderCategories();
      renderExpenseCategoryChips();
      showToast(`تم حذف التصنيف: ${cat}`, 'info');
    }

    // ==================== CLIENTS LIST & DETAIL ====================
    document.getElementById('clients-search').addEventListener('input', renderClients);

    function getClientStats(clientId, filter = 'all') {
      const txs = state.transactions
        .filter(t => t.clientId === clientId && matchesDateFilter(t.date, filter))
        .sort((a, b) => (b.date.localeCompare(a.date)) || (b.createdAt - a.createdAt));
      const income = txs.filter(t => t.type === 'income').reduce((s, t) => s + Number(t.amount), 0);
      const expense = txs.filter(t => t.type === 'expense').reduce((s, t) => s + Number(t.amount), 0);
      return { txs, income, expense, balance: income - expense };
    }

    function renderClients() {
      const query = (document.getElementById('clients-search').value || '').trim().toLowerCase();
      const filtered = state.clients.filter(c =>
        c.name.toLowerCase().includes(query) || (c.phone && c.phone.includes(query))
      );

      const listEl = document.getElementById('clients-list');
      if (filtered.length === 0) {
        listEl.innerHTML = `<div class="col-span-full glass rounded-2xl p-6 text-center text-slate-400 text-xs">لا يوجد عملاء مطابقون للبحث.</div>`;
        return;
      }

      listEl.innerHTML = filtered.map(c => {
        const stats = getClientStats(c.id, 'all');
        const statusText = stats.balance > 0 ? 'متبقي له' : stats.balance < 0 ? 'عليه' : 'خالص';
        const statusColor = stats.balance > 0 ? 'text-emerald-400' : stats.balance < 0 ? 'text-rose-400' : 'text-slate-400';

        return `
          <div
            onclick="openClientDetail('${c.id}')"
            class="glass rounded-2xl p-3.5 flex items-center justify-between gap-3 cursor-pointer hover:bg-white/[0.07] transition active:scale-[0.99]"
          >
            <div class="flex items-center gap-3 min-w-0">
              <div class="w-11 h-11 rounded-2xl bg-gradient-to-br from-sky-500/20 to-emerald-500/20 border border-white/10 flex items-center justify-center text-sky-300 font-extrabold text-base shrink-0">
                ${escapeHtml(c.name.charAt(0))}
              </div>
              <div class="min-w-0">
                <div class="text-sm font-bold text-white truncate">${escapeHtml(c.name)}</div>
                <div class="text-[11px] text-slate-400 tabular-nums mt-0.5">${c.phone ? escapeHtml(c.phone) : `${stats.txs.length} حركة مسجلة`}</div>
              </div>
            </div>
            <div class="text-left shrink-0">
              <div class="text-sm font-extrabold tabular-nums ${statusColor}">${formatNum(Math.abs(stats.balance))}</div>
              <div class="text-[10px] font-bold ${statusColor} opacity-80">${statusText}</div>
            </div>
          </div>
        `;
      }).join('');
    }

    function openClientDetail(clientId) {
      selectedClientId = clientId;
      clientFilter = 'all';
      document.querySelectorAll('#client-date-filters .c-date-chip').forEach(c => {
        c.className = c.dataset.filter === 'all'
          ? 'c-date-chip shrink-0 px-3.5 py-1.5 rounded-full text-xs font-bold bg-sky-500/20 text-sky-400 border border-sky-400/30 transition active:scale-95'
          : 'c-date-chip shrink-0 px-3.5 py-1.5 rounded-full text-xs font-bold glass text-slate-300 transition active:scale-95';
      });

      document.getElementById('view-clients').classList.add('hidden');
      document.getElementById('view-client-detail').classList.remove('hidden');
      renderClientDetail();
    }

    function backToClients() {
      selectedClientId = null;
      document.getElementById('view-client-detail').classList.add('hidden');
      document.getElementById('view-clients').classList.remove('hidden');
      renderClients();
    }

    document.querySelectorAll('#client-date-filters .c-date-chip').forEach(chip => {
      chip.addEventListener('click', () => {
        clientFilter = chip.dataset.filter;
        document.querySelectorAll('#client-date-filters .c-date-chip').forEach(c => {
          c.className = 'c-date-chip shrink-0 px-3.5 py-1.5 rounded-full text-xs font-bold glass text-slate-300 transition active:scale-95';
        });
        chip.className = 'c-date-chip shrink-0 px-3.5 py-1.5 rounded-full text-xs font-bold bg-sky-500/20 text-sky-400 border border-sky-400/30 transition active:scale-95';
        renderClientDetail();
      });
    });

    function renderClientDetail() {
      const client = getClientById(selectedClientId);
      if (!client) return backToClients();

      const stats = getClientStats(client.id, clientFilter);
      document.getElementById('detail-client-name').textContent = client.name;
      document.getElementById('detail-client-phone').textContent = client.phone || 'بدون رقم هاتف مسجّل';
      document.getElementById('detail-income').textContent = formatNum(stats.income);
      document.getElementById('detail-expense').textContent = formatNum(stats.expense);
      document.getElementById('detail-balance').textContent = formatNum(stats.balance);

      const badge = document.getElementById('detail-status-badge');
      if (stats.balance > 0) {
        badge.textContent = 'متبقي له';
        badge.className = 'px-3 py-1 rounded-full text-xs font-bold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30';
      } else if (stats.balance < 0) {
        badge.textContent = 'عليه';
        badge.className = 'px-3 py-1 rounded-full text-xs font-bold bg-rose-500/15 text-rose-400 border border-rose-500/30';
      } else {
        badge.textContent = 'الحساب خالص';
        badge.className = 'px-3 py-1 rounded-full text-xs font-bold bg-slate-500/15 text-slate-300 border border-slate-500/30';
      }

      const timeline = document.getElementById('detail-timeline');
      if (stats.txs.length === 0) {
        timeline.innerHTML = `<div class="col-span-full glass rounded-2xl p-6 text-center text-slate-400 text-xs">مفيش حركات للعميل ده في الفترة المختارة.</div>`;
        return;
      }

      timeline.innerHTML = stats.txs.map(tx => renderTxCard(tx, false)).join('');
    }

    // ==================== WHATSAPP STATEMENT ====================
    function sendWhatsAppStatement() {
      const client = getClientById(selectedClientId);
      if (!client) return;
      const stats = getClientStats(client.id, clientFilter);
      const lastTx = stats.txs[0];

      let msg = `أهلاً ${client.name}،\n`;
      msg += `ملخص كشف الحساب (${getPeriodLabel(clientFilter)}):\n`;
      msg += `• إجمالي الدفعات المستلمة: ${formatNum(stats.income)} ج.م\n`;
      msg += `• إجمالي المصروفات/الخصومات: ${formatNum(stats.expense)} ج.م\n`;
      msg += `• الصافي المتبقي: ${formatNum(stats.balance)} ج.م\n`;
      if (lastTx) {
        msg += `\nآخر حركة:\n${lastTx.type === 'income' ? 'استلام دفعة' : 'مصروف (' + (lastTx.category || 'عام') + ')'} بمبلغ ${formatNum(lastTx.amount)} ج.م بتاريخ ${lastTx.date}${lastTx.note ? ' - ' + lastTx.note : ''}`;
      }

      let phone = (client.phone || '').replace(/\D/g, '');
      if (phone.startsWith('01') && phone.length === 11) {
        phone = '2' + phone;
      }
      const url = phone
        ? `https://wa.me/${phone}?text=${encodeURIComponent(msg)}`
        : `https://wa.me/?text=${encodeURIComponent(msg)}`;
      window.open(url, '_blank', 'noopener,noreferrer');
    }

    // ==================== EDIT / DELETE TRANSACTION ====================
    function populateEditCategorySelect(selected) {
      const sel = document.getElementById('edit-tx-category');
      const cats = [...state.categories];
      const current = selected || FALLBACK_CATEGORY;
      if (!cats.includes(current)) cats.push(current);
      sel.innerHTML = cats.map(c => {
        const suffix = state.categories.includes(c) ? '' : ' (محذوف)';
        return `<option value="${escapeHtml(c)}">${escapeHtml(c)}${suffix}</option>`;
      }).join('');
      sel.value = current;
    }

    function openEditTxModal(txId) {
      const tx = state.transactions.find(t => t.id === txId);
      if (!tx) return;

      pendingDeleteTxConfirm = false;
      document.getElementById('btn-delete-tx').textContent = 'حذف';
      document.getElementById('edit-tx-id').value = tx.id;
      document.getElementById('edit-tx-title').textContent = tx.type === 'income' ? 'تعديل دفعة مستلمة' : 'تعديل مصروف';
      document.getElementById('edit-tx-amount').value = tx.amount;
      document.getElementById('edit-tx-date').value = tx.date;
      document.getElementById('edit-tx-note').value = tx.note || '';

      const catWrap = document.getElementById('edit-tx-cat-wrap');
      if (tx.type === 'expense') {
        catWrap.classList.remove('hidden');
        populateEditCategorySelect(tx.category || FALLBACK_CATEGORY);
      } else {
        catWrap.classList.add('hidden');
      }

      attachmentState['edit-tx'] = (tx.attachments || []).map(a => ({ ...a }));
      renderAttachmentPreviews('edit-tx');

      openModal('edit-tx-modal');
    }

    document.getElementById('form-edit-tx').addEventListener('submit', (e) => {
      e.preventDefault();
      const id = document.getElementById('edit-tx-id').value;
      const tx = state.transactions.find(t => t.id === id);
      if (!tx) return;

      const amount = parseFloat(document.getElementById('edit-tx-amount').value);
      if (isNaN(amount) || amount <= 0) {
        showToast('أدخل مبلغ صحيح', 'error');
        return;
      }

      const prev = {
        amount: tx.amount,
        date: tx.date,
        note: tx.note,
        category: tx.category,
        attachments: tx.attachments
      };

      tx.amount = amount;
      tx.date = document.getElementById('edit-tx-date').value || tx.date;
      tx.note = document.getElementById('edit-tx-note').value.trim();
      if (tx.type === 'expense') {
        tx.category = document.getElementById('edit-tx-category').value || FALLBACK_CATEGORY;
      }
      tx.attachments = attachmentState['edit-tx'].map(a => ({ ...a }));

      if (!saveState()) {
        Object.assign(tx, prev);
        return;
      }

      closeModal('edit-tx-modal');
      showToast('تم تعديل الحركة بنجاح', 'success');
      renderDashboard();
      if (selectedClientId) renderClientDetail();
      if (activeTab === 'clients' && !selectedClientId) renderClients();
      if (activeTab === 'categories') renderCategories();
    });

    document.getElementById('btn-delete-tx').addEventListener('click', () => {
      const btn = document.getElementById('btn-delete-tx');
      if (!pendingDeleteTxConfirm) {
        pendingDeleteTxConfirm = true;
        btn.textContent = 'تأكيد الحذف؟';
        return;
      }
      const id = document.getElementById('edit-tx-id').value;
      state.transactions = state.transactions.filter(t => t.id !== id);
      saveState();
      closeModal('edit-tx-modal');
      showToast('تم حذف الحركة', 'info');
      renderDashboard();
      if (selectedClientId) renderClientDetail();
      if (activeTab === 'clients' && !selectedClientId) renderClients();
    });

    // ==================== PDF STATEMENT ====================
    const STMT_PAGE_W = 794;
    const STMT_PAGE_H = 1123;
    const STMT_FILTERS = [
      { key: 'all', label: 'كل الفترات' },
      { key: 'today', label: 'اليوم' },
      { key: 'week', label: 'الأسبوع ده' },
      { key: 'month', label: 'الشهر ده' }
    ];
    const STMT_SECTIONS = {
      income: { key: 'income', title: 'صادر (الدفعات)', empty: 'لا توجد دفعات مسجلة خلال هذه الفترة', cls: 'stmt-section-income' },
      expense: { key: 'expense', title: 'وارد (الصرف)', empty: 'لا توجد مصروفات مسجلة خلال هذه الفترة', cls: 'stmt-section-expense' }
    };

    let statementFilter = 'all';
    let statementPdf = null;
    let statementRunId = 0;
    let stmtLibsPromise = null;

    function stmtEl(tag, className, html) {
      const node = document.createElement(tag);
      if (className) node.className = className;
      if (html !== undefined && html !== null) node.innerHTML = html;
      return node;
    }

    function formatDateNum(iso) {
      if (!iso) return '';
      const [y, m, d] = iso.split('-');
      return `${d}/${m}/${y}`;
    }

    function sanitizeFileName(name) {
      return String(name || '').replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim();
    }

    function ensureStatementLibs() {
      if (window.html2canvas && window.jspdf && window.jspdf.jsPDF) return Promise.resolve(true);
      if (stmtLibsPromise) return stmtLibsPromise;
      const urls = [
        'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js',
        'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js'
      ];
      stmtLibsPromise = urls.reduce((chain, src) => chain.then(() => new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = src;
        s.onload = resolve;
        s.onerror = () => reject(new Error('script load failed'));
        document.head.appendChild(s);
      })), Promise.resolve())
        .then(() => !!(window.html2canvas && window.jspdf && window.jspdf.jsPDF))
        .catch(() => false);
      return stmtLibsPromise;
    }

    function getStatementBalanceStatus(balance) {
      if (balance > 0) return { cls: 'positive', text: 'متبقي له', pill: 'stmt-pill-positive' };
      if (balance < 0) return { cls: 'negative', text: 'عليه', pill: 'stmt-pill-negative' };
      return { cls: 'zero', text: 'الحساب خالص', pill: 'stmt-pill-zero' };
    }

    function getStatementPeriodLabel(filter, txs) {
      const today = getTodayISO();
      if (filter === 'today') return `اليوم ${formatDateNum(today)}`;
      if (filter === 'week') return `من ${formatDateNum(daysAgoISO(6))} إلى ${formatDateNum(today)}`;
      if (filter === 'month') return `من ${formatDateNum(today.slice(0, 7) + '-01')} إلى ${formatDateNum(today)}`;
      if (txs.length) {
        const dates = txs.map(t => t.date).sort();
        return `من ${formatDateNum(dates[0])} إلى ${formatDateNum(dates[dates.length - 1])}`;
      }
      return 'كل الفترات';
    }

    function getStatementData(clientId, filter) {
      const client = getClientById(clientId);
      const txs = state.transactions
        .filter(t => t.clientId === clientId && matchesDateFilter(t.date, filter))
        .sort((a, b) => (a.date.localeCompare(b.date)) || ((a.createdAt || 0) - (b.createdAt || 0)));
      const incomeTxs = txs.filter(t => t.type === 'income');
      const expenseTxs = txs.filter(t => t.type === 'expense');
      const income = incomeTxs.reduce((s, t) => s + (Number(t.amount) || 0), 0);
      const expense = expenseTxs.reduce((s, t) => s + (Number(t.amount) || 0), 0);
      return { client, txs, incomeTxs, expenseTxs, income, expense, balance: income - expense };
    }

    function stmtMoneyParts(amount, sign = '') {
      const n = Number(amount) || 0;
      const isZero = Math.abs(n) < 0.005;
      return `<span class="num" dir="ltr">${isZero ? '' : sign}${formatNum(isZero ? 0 : n)}</span><span class="cur">ج.م</span>`;
    }

    function stmtMoneyHtml(amount, sign = '') {
      return `<span class="stmt-money">${stmtMoneyParts(amount, sign)}</span>`;
    }

    function createStatementPage(client, info, data, isFirst, compact = false) {
      const status = getStatementBalanceStatus(data.balance);
      const page = stmtEl('div', 'stmt-page' + (compact ? ' stmt-compact' : ''));
      const footer = `
        <div class="stmt-footer">
          <span>كشف حساب: ${escapeHtml(client.name)}</span>
          <span>تطبيق حسابي</span>
          <span class="stmt-page-num"></span>
        </div>`;

      if (isFirst) {
        const avatarChar = escapeHtml((client.name || 'ع').trim().charAt(0));
        page.innerHTML = `
          <div class="stmt-header">
            <div class="stmt-brand">
              <div class="stmt-logo">ح</div>
              <div>
                <div class="stmt-brand-name">حسابي</div>
                <div class="stmt-brand-sub">إدارة حسابات العملاء</div>
              </div>
            </div>
            <div class="stmt-header-title">
              <div class="main">كشف حساب عميل</div>
              <div class="sub">كشف تفصيلي بالدفعات والمصروفات</div>
            </div>
            <div class="stmt-header-meta">
              <div>رقم الكشف: <b>${escapeHtml(info.statementNo)}</b></div>
              <div>تاريخ الإصدار: <b>${escapeHtml(info.issueDate)} - ${escapeHtml(info.issueTime)}</b></div>
            </div>
          </div>
          <div class="stmt-clientbar">
            <div class="stmt-client-left">
              <div class="stmt-client-avatar">${avatarChar}</div>
              <div>
                <div class="stmt-client-name">${escapeHtml(client.name)}</div>
                <div class="stmt-client-phone">${client.phone ? `هاتف: <span dir="ltr">${escapeHtml(client.phone)}</span>` : 'بدون رقم هاتف مسجّل'}</div>
              </div>
            </div>
            <div class="stmt-client-period">
              فترة الكشف
              <b>${escapeHtml(info.periodLabel)}</b>
            </div>
            <div class="stmt-status-pill ${status.pill}">${status.text}</div>
          </div>
          <div class="stmt-summary">
            <div class="stmt-sum-card stmt-sum-income">
              <div class="stmt-sum-label">إجمالي صادر (الدفعات)</div>
              <div class="stmt-sum-value">${stmtMoneyParts(data.income, '+')}</div>
              <div class="stmt-sum-sub">${data.incomeTxs.length} حركة</div>
            </div>
            <div class="stmt-sum-card stmt-sum-expense">
              <div class="stmt-sum-label">إجمالي وارد (الصرف)</div>
              <div class="stmt-sum-value">${stmtMoneyParts(data.expense, '-')}</div>
              <div class="stmt-sum-sub">${data.expenseTxs.length} حركة</div>
            </div>
            <div class="stmt-sum-card stmt-sum-balance ${status.cls}">
              <div class="stmt-sum-label">صافي الرصيد</div>
              <div class="stmt-sum-value">${stmtMoneyParts(data.balance)}</div>
              <div class="stmt-sum-sub">${status.text}</div>
            </div>
          </div>
          <div class="stmt-body"></div>
          ${footer}
        `;
      } else {
        page.innerHTML = `
          <div class="stmt-cont-header">
            <div><span class="brand">حسابي</span> • كشف حساب عميل</div>
            <div>${escapeHtml(client.name)}</div>
            <div>${escapeHtml(info.periodLabel)}</div>
          </div>
          <div class="stmt-body"></div>
          ${footer}
        `;
      }
      return page;
    }

    function createStatementSectionChunk(def, meta) {
      const wrap = stmtEl('div', `stmt-section ${def.cls}`);
      const head = stmtEl('div', 'stmt-section-head', `
        <div class="stmt-sec-title">
          <span>${def.title}</span>
          <span class="count">${meta.count} حركة</span>
        </div>
        <div class="total">${stmtMoneyParts(meta.total, meta.sign)}</div>
      `);
      const tableWrap = stmtEl('div', 'stmt-table-wrap');
      const table = stmtEl('table', 'stmt-table');
      table.innerHTML = `
        <colgroup>
          <col style="width:34px" />
          <col style="width:82px" />
          <col />
          <col style="width:112px" />
          <col style="width:52px" />
          <col style="width:100px" />
        </colgroup>
        <thead>
          <tr>
            <th style="text-align:center">#</th>
            <th style="text-align:center">التاريخ</th>
            <th>البيان / الوصف</th>
            <th>التصنيف</th>
            <th style="text-align:center">مرفقات</th>
            <th style="text-align:left">المبلغ (ج.م)</th>
          </tr>
        </thead>
        <tbody></tbody>
      `;
      tableWrap.appendChild(table);
      wrap.appendChild(head);
      wrap.appendChild(tableWrap);
      return { wrap, tbody: table.querySelector('tbody') };
    }

    const STMT_FONT_CAT = '700 9.5px "Tajawal", system-ui, sans-serif';
    let stmtMeasureCtx = null;

    // Shorten a label so it always fits its pill/box (avoids overflowing/ellipsis
    // artifacts in the rendered PDF). Width-aware, not char-count based.
    function fitTextToWidth(text, maxWidth, font = STMT_FONT_CAT) {
      const s = String(text == null ? '' : text).trim();
      if (!s) return '';
      if (!stmtMeasureCtx) stmtMeasureCtx = document.createElement('canvas').getContext('2d');
      stmtMeasureCtx.font = font;
      if (stmtMeasureCtx.measureText(s).width <= maxWidth) return s;
      const chars = Array.from(s);
      let lo = 0;
      let hi = chars.length;
      while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2);
        const candidate = chars.slice(0, mid).join('').trim() + '…';
        if (stmtMeasureCtx.measureText(candidate).width <= maxWidth) lo = mid;
        else hi = mid - 1;
      }
      return (lo > 0 ? chars.slice(0, lo).join('').trim() : '') + '…';
    }

    function buildStatementRow(tx, idx, type) {
      const isIncome = type === 'income';
      // Category cell has 112px width: minus cell padding (16) and pill padding/border (18) => 76px for the label.
      const cat = isIncome ? 'دفعة' : fitTextToWidth(tx.category || FALLBACK_CATEGORY, 76);
      let desc = isIncome ? (tx.note || 'دفعة مستلمة') : (tx.note || 'مصروف');
      if (desc.length > 110) desc = desc.slice(0, 108) + '…';
      const attCount = Array.isArray(tx.attachments) ? tx.attachments.length : 0;
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td class="col-idx">${idx + 1}</td>
        <td class="col-date"><span dir="ltr">${formatDateNum(tx.date)}</span></td>
        <td class="col-desc">${escapeHtml(desc)}</td>
        <td class="col-cat"><span class="stmt-cat-pill">${escapeHtml(cat)}</span></td>
        <td class="col-att">${attCount ? `<span class="stmt-att-badge">${attCount}</span>` : '<span class="stmt-att-none">—</span>'}</td>
        <td class="col-amount ${isIncome ? 'is-income' : 'is-expense'}">${stmtMoneyHtml(tx.amount, isIncome ? '+' : '-')}</td>
      `;
      return tr;
    }

    function buildStatementSubtotalRow(type, total) {
      const isIncome = type === 'income';
      const tr = document.createElement('tr');
      tr.className = 'stmt-subtotal';
      tr.innerHTML = `
        <td colspan="4">إجمالي ${isIncome ? 'صادر (الدفعات)' : 'وارد (الصرف)'}</td>
        <td></td>
        <td class="col-amount ${isIncome ? 'is-income' : 'is-expense'}">${stmtMoneyHtml(total, isIncome ? '+' : '-')}</td>
      `;
      return tr;
    }

    function buildStatementFinal(data, status) {
      const wrap = stmtEl('div', 'stmt-final');
      wrap.innerHTML = `
        <div class="stmt-final-head">الخلاصة النهائية</div>
        <div class="stmt-final-body">
          <div class="stmt-final-row">
            <span>إجمالي صادر (الدفعات) — ${data.incomeTxs.length} حركة</span>
            <span class="val is-income">${stmtMoneyHtml(data.income, '+')}</span>
          </div>
          <div class="stmt-final-row">
            <span>إجمالي وارد (الصرف) — ${data.expenseTxs.length} حركة</span>
            <span class="val is-expense">${stmtMoneyHtml(data.expense, '-')}</span>
          </div>
        </div>
        <div class="stmt-final-net ${status.cls}">
          <div class="net-label">صافي الرصيد <span class="net-pill">${status.text}</span></div>
          <div class="net-val">${stmtMoneyHtml(data.balance)}</div>
        </div>
      `;
      return wrap;
    }

    function buildStatementBreakdown(data) {
      const totals = new Map();
      data.expenseTxs.forEach(t => {
        const raw = String(t.category || '').trim() || FALLBACK_CATEGORY;
        const cur = totals.get(raw) || { cat: raw, count: 0, total: 0 };
        cur.count += 1;
        cur.total += Number(t.amount) || 0;
        totals.set(raw, cur);
      });
      let items = Array.from(totals.values()).sort((a, b) => b.total - a.total);
      if (items.length > 6) {
        const rest = items.slice(5);
        items = items.slice(0, 5).concat([{
          cat: 'تصنيفات أخرى',
          count: rest.reduce((s, i) => s + i.count, 0),
          total: rest.reduce((s, i) => s + i.total, 0)
        }]).sort((a, b) => b.total - a.total);
      }
      const base = data.expense > 0 ? data.expense : 1;
      const cards = items.map(item => {
        const exactPct = (item.total / base) * 100;
        const barPct = Math.max(3, Math.min(100, Math.round(exactPct)));
        const label = fitTextToWidth(item.cat, 210);
        return `
          <div class="stmt-bd-item">
            <div class="stmt-bd-card">
              <div class="stmt-bd-top">
                <span class="stmt-cat-pill">${escapeHtml(label)}</span>
                <span class="stmt-bd-amt">${stmtMoneyHtml(item.total)}</span>
              </div>
              <div class="stmt-bd-sub">
                <div class="stmt-bd-bar"><span style="width:${barPct}%"></span></div>
                <span class="stmt-bd-meta">${item.count} حركة • ${Math.round(exactPct)}%</span>
              </div>
            </div>
          </div>`;
      }).join('');
      const wrap = stmtEl('div', 'stmt-breakdown');
      wrap.innerHTML = `
        <div class="stmt-breakdown-head">
          <div class="title"><span class="dot"></span>توزيع المصروفات حسب التصنيف</div>
          <div class="sub">${data.expenseTxs.length} حركة • ${stmtMoneyHtml(data.expense)}</div>
        </div>
        <div class="stmt-bd-grid">${cards}</div>
      `;
      return wrap;
    }

    function buildStatementSign(client) {
      const wrap = stmtEl('div', 'stmt-sign');
      wrap.innerHTML = `
        <div class="stmt-sign-box">
          <div class="stmt-sign-lbl">توقيع المستلم</div>
          <div class="stmt-sign-line"></div>
          <div class="stmt-sign-who">${escapeHtml(client.name)}</div>
          <div class="stmt-sign-hint">${client.phone ? `<span dir="ltr">${escapeHtml(client.phone)}</span>` : '&nbsp;'}</div>
        </div>
        <div class="stmt-sign-box">
          <div class="stmt-sign-lbl">إعداد الحساب</div>
          <div class="stmt-sign-line"></div>
          <div class="stmt-sign-who">حسابي — إدارة حسابات العملاء</div>
          <div class="stmt-sign-hint">تاريخ الإعداد: ${escapeHtml(formatDateNum(getTodayISO()))}</div>
        </div>
      `;
      return wrap;
    }

    function buildStatementPages(client, data, info) {
      const host = document.getElementById('stmt-render-host');

      const layout = (compact) => {
        host.innerHTML = '';
        const status = getStatementBalanceStatus(data.balance);
        const pages = [];

        let page = createStatementPage(client, info, data, true, compact);
        host.appendChild(page);
        pages.push(page);
        let body = page.querySelector('.stmt-body');

        // Layout-based pagination: measure the real rendered bottom of blocks/rows
        // instead of summing estimated heights (avoids rounding drift / clipping).
        const avail = () => Math.max(0, body.clientHeight - 14);
        const blockBottom = (node) => node.offsetTop + node.offsetHeight + (parseFloat(getComputedStyle(node).marginBottom) || 0);
        const fits = (node) => blockBottom(node) <= avail();

        const startNewPage = () => {
          page = createStatementPage(client, info, data, false, compact);
          host.appendChild(page);
          pages.push(page);
          body = page.querySelector('.stmt-body');
        };

        const appendBlock = (block) => {
          body.appendChild(block);
          if (body.children.length > 1 && !fits(block)) {
            body.removeChild(block);
            startNewPage();
            body.appendChild(block);
          }
        };

        const renderSection = (def, txs, total, sign) => {
          const meta = { count: txs.length, total, sign };
          let chunk = null;

          const ensureChunk = () => {
            chunk = createStatementSectionChunk(def, meta);
            appendBlock(chunk.wrap);
          };

          const addRow = (row) => {
            chunk.tbody.appendChild(row);
            if (fits(chunk.wrap)) return;

            if (chunk.tbody.children.length <= 1) {
              // The section header + first row itself doesn't fit: push the whole
              // section to a fresh page (unless it's already alone on the page).
              if (body.children.length > 1) {
                body.removeChild(chunk.wrap);
                startNewPage();
                body.appendChild(chunk.wrap);
              }
              return;
            }

            chunk.tbody.removeChild(row);
            startNewPage();
            ensureChunk();
            chunk.tbody.appendChild(row);
          };

          ensureChunk();
          if (txs.length === 0) {
            const emptyRow = stmtEl('tr', 'stmt-empty-row');
            emptyRow.innerHTML = `<td colspan="6">${def.empty}</td>`;
            addRow(emptyRow);
          } else {
            txs.forEach((tx, i) => addRow(buildStatementRow(tx, i, def.key)));
          }
          addRow(buildStatementSubtotalRow(def.key, total));
        };

        renderSection(STMT_SECTIONS.income, data.incomeTxs, data.income, '+');
        renderSection(STMT_SECTIONS.expense, data.expenseTxs, data.expense, '-');
        appendBlock(buildStatementFinal(data, status));
        if (data.expenseTxs.length > 0) appendBlock(buildStatementBreakdown(data));
        appendBlock(buildStatementSign(client));

        return pages;
      };

      let pages = layout(false);

      // If the final page only holds closing blocks (summary / breakdown / signatures),
      // retry with the compact spacing variant so short statements stay on one page.
      if (pages.length > 1) {
        const lastBody = pages[pages.length - 1].querySelector('.stmt-body');
        const onlyClosing = lastBody && !lastBody.querySelector('.stmt-section');
        if (onlyClosing) {
          const compactPages = layout(true);
          pages = compactPages.length < pages.length ? compactPages : layout(false);
        }
      }

      pages.forEach((p, i) => {
        const numEl = p.querySelector('.stmt-page-num');
        if (numEl) numEl.textContent = `صفحة ${i + 1} من ${pages.length}`;
      });

      return pages;
    }

    function layoutStatementPreview() {
      const preview = document.getElementById('stmt-preview');
      if (!preview) return;
      const items = preview.querySelectorAll('.stmt-preview-item');
      if (!items.length) return;
      const width = preview.clientWidth;
      if (!width) return;
      const scale = width / STMT_PAGE_W;
      items.forEach(item => {
        item.style.height = `${Math.round(STMT_PAGE_H * scale)}px`;
        const pageEl = item.querySelector('.stmt-page');
        if (pageEl) pageEl.style.transform = `scale(${scale})`;
      });
    }

    function setStatementButtons(enabled) {
      ['stmt-btn-share', 'stmt-btn-download'].forEach(id => {
        const btn = document.getElementById(id);
        if (btn) btn.disabled = !enabled;
      });
    }

    function renderStatementFilterChips() {
      const wrap = document.getElementById('stmt-filters');
      if (!wrap) return;
      wrap.innerHTML = STMT_FILTERS.map(f => {
        const active = f.key === statementFilter;
        const cls = active
          ? 'bg-sky-500/20 text-sky-400 border border-sky-400/30'
          : 'glass text-slate-300';
        return `<button type="button" data-stmt-filter="${f.key}" class="shrink-0 px-3.5 py-1.5 rounded-full text-[11px] font-bold transition active:scale-95 ${cls}">${f.label}</button>`;
      }).join('');
    }

    function openStatementModal() {
      const client = getClientById(selectedClientId);
      if (!client) {
        showToast('اختر عميل أولاً', 'error');
        return;
      }
      statementFilter = clientFilter || 'all';
      document.getElementById('stmt-client-label').textContent =
        `العميل: ${client.name}${client.phone ? ' • ' + client.phone : ''}`;
      renderStatementFilterChips();
      openModal('statement-modal');
      prepareStatement();
    }

    async function prepareStatement() {
      const client = getClientById(selectedClientId);
      if (!client) return;
      const runId = ++statementRunId;
      statementPdf = null;
      setStatementButtons(false);

      const loading = document.getElementById('stmt-loading');
      const preview = document.getElementById('stmt-preview');
      loading.classList.remove('hidden');
      preview.innerHTML = '';

      const libsOk = await ensureStatementLibs();
      if (runId !== statementRunId) return;
      if (!libsOk) {
        loading.classList.add('hidden');
        showToast('تعذّر تحميل مكتبة إنشاء PDF', 'error');
        return;
      }
      if (document.fonts && document.fonts.ready) {
        try { await document.fonts.ready; } catch (e) {}
      }
      if (runId !== statementRunId) return;

      const data = getStatementData(client.id, statementFilter);
      const info = {
        statementNo: `ST-${getTodayISO().replace(/-/g, '')}-${String(Math.floor(1000 + Math.random() * 9000))}`,
        issueDate: formatDateNum(getTodayISO()),
        issueTime: new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
        periodLabel: getStatementPeriodLabel(statementFilter, data.txs)
      };

      const pages = buildStatementPages(client, data, info);
      if (runId !== statementRunId) return;

      pages.forEach(p => {
        const item = stmtEl('div', 'stmt-preview-item');
        item.appendChild(p.cloneNode(true));
        preview.appendChild(item);
      });
      layoutStatementPreview();

      try {
        const { jsPDF } = window.jspdf;
        const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
        const pdfW = 210;
        const pdfH = 297;
        for (let i = 0; i < pages.length; i++) {
          if (runId !== statementRunId) return;
          const canvas = await html2canvas(pages[i], {
            scale: 2,
            backgroundColor: '#ffffff',
            logging: false,
            useCORS: true
          });
          const imgData = canvas.toDataURL('image/jpeg', 0.93);
          if (i > 0) pdf.addPage();
          pdf.addImage(imgData, 'JPEG', 0, 0, pdfW, pdfH, undefined, 'FAST');
          canvas.width = 0;
          canvas.height = 0;
        }
        if (runId !== statementRunId) return;

        const blob = pdf.output('blob');
        const safeName = sanitizeFileName(client.name) || 'عميل';
        const filename = `كشف حساب - ${safeName} - ${getTodayISO()}.pdf`;
        const file = new File([blob], filename, { type: 'application/pdf' });
        statementPdf = { blob, file, filename };
        setStatementButtons(true);
        loading.classList.add('hidden');
      } catch (err) {
        console.error('Statement PDF error:', err);
        if (runId === statementRunId) {
          loading.classList.add('hidden');
          showToast('حصل خطأ أثناء إنشاء ملف PDF', 'error');
        }
      }
    }

    function downloadStatementPdf(silent = false) {
      if (!statementPdf) {
        if (!silent) showToast('الملف لسه بيتجهز، استنى لحظة', 'info');
        return false;
      }
      const url = URL.createObjectURL(statementPdf.blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = statementPdf.filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      if (!silent) showToast('تم تحميل كشف الحساب PDF', 'success');
      return true;
    }

    async function shareStatementPdf() {
      if (!statementPdf) {
        showToast('الملف لسه بيتجهز، استنى لحظة', 'info');
        return;
      }
      const client = getClientById(selectedClientId);
      const file = statementPdf.file;
      const shareText = client ? `كشف حساب ${client.name}` : 'كشف حساب';

      try {
        if (navigator.share && (!navigator.canShare || navigator.canShare({ files: [file] }))) {
          await navigator.share({ files: [file], title: statementPdf.filename, text: shareText });
          return;
        }
      } catch (err) {
        if (err && err.name === 'AbortError') return;
        // fall through to fallback (download + open WhatsApp chat)
      }

      downloadStatementPdf(true);
      const msg = client
        ? `أهلاً ${client.name}، مرفق كشف الحساب بصيغة PDF.`
        : 'مرفق كشف الحساب بصيغة PDF.';
      let phone = (client && client.phone ? client.phone : '').replace(/\D/g, '');
      if (phone.startsWith('01') && phone.length === 11) phone = '2' + phone;
      const url = phone
        ? `https://wa.me/${phone}?text=${encodeURIComponent(msg)}`
        : `https://wa.me/?text=${encodeURIComponent(msg)}`;
      window.open(url, '_blank', 'noopener,noreferrer');
      showToast('تم تحميل الملف، أرفقه في محادثة واتساب', 'info');
    }

    document.getElementById('stmt-filters').addEventListener('click', (e) => {
      const chip = e.target.closest('[data-stmt-filter]');
      if (!chip) return;
      const next = chip.dataset.stmtFilter;
      if (next === statementFilter) return;
      statementFilter = next;
      renderStatementFilterChips();
      prepareStatement();
    });

    window.addEventListener('resize', () => {
      const modal = document.getElementById('statement-modal');
      if (modal && !modal.classList.contains('hidden')) layoutStatementPreview();
    });

    // ==================== BACKUP: EXPORT / IMPORT / RESET ====================
    function downloadBlob(content, filename, mimeType) {
      const blob = new Blob([content], { type: mimeType });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }

    function exportJSON() {
      const filename = `hesabi-backup-${getTodayISO()}.json`;
      downloadBlob(JSON.stringify(state, null, 2), filename, 'application/json;charset=utf-8');
      showToast('تم تصدير النسخة الاحتياطية JSON', 'success');
    }

    function exportCSV() {
      const headers = ['النوع', 'العميل', 'التصنيف', 'المبلغ', 'التاريخ', 'البيان', 'المرفقات'];
      const rows = state.transactions.map(tx => {
        const client = tx.clientId ? getClientById(tx.clientId) : null;
        const attachments = (tx.attachments || []).map(a => a.name || 'صورة').join(' | ');
        return [
          tx.type === 'income' ? 'قبض' : 'صرف',
          client ? client.name : (tx.type === 'income' ? 'غير محدد' : 'مصروف عام'),
          tx.category || '',
          tx.amount,
          tx.date,
          tx.note || '',
          attachments
        ].map(v => `"${String(v).replace(/"/g, '""')}"`).join(',');
      });
      const csv = '\uFEFF' + [headers.join(','), ...rows].join('\n');
      downloadBlob(csv, `hesabi-report-${getTodayISO()}.csv`, 'text/csv;charset=utf-8;');
      showToast('تم تصدير ملف Excel / CSV', 'success');
    }

    document.getElementById('import-json-input').addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (ev) => {
        try {
          const parsed = JSON.parse(ev.target.result);
          if (!parsed || !Array.isArray(parsed.clients) || !Array.isArray(parsed.transactions)) {
            throw new Error('Invalid format');
          }
          const prevState = state;
          state = normalizeState(parsed);
          if (!saveState()) {
            state = prevState;
            return;
          }
          closeModal('settings-modal');
          renderDashboard();
          renderExpenseCategoryChips();
          if (activeTab === 'clients') renderClients();
          if (activeTab === 'categories') renderCategories();
          showToast('تم استيراد البيانات بنجاح ✔', 'success');
        } catch (err) {
          showToast('الملف غير صالح، تأكد من اختيار ملف JSON صحيح', 'error');
        }
      };
      reader.readAsText(file);
      e.target.value = '';
    });

    function handleResetData() {
      const btn = document.getElementById('btn-reset-all');
      if (resetConfirmStep === 0) {
        resetConfirmStep = 1;
        btn.textContent = 'اضغط مرة أخرى لتأكيد مسح كل البيانات نهائياً';
        return;
      }
      state = { clients: [], transactions: [], categories: [...DEFAULT_CATEGORIES] };
      saveState();
      resetConfirmStep = 0;
      closeModal('settings-modal');
      selectedClientId = null;
      pendingDeleteCategory = null;
      ['income', 'expense', 'edit-tx'].forEach(prefix => {
        attachmentState[prefix] = [];
        renderAttachmentPreviews(prefix);
      });
      document.getElementById('expense-category').value = '';
      renderExpenseCategoryChips();
      switchTab('dashboard');
      showToast('تم مسح جميع البيانات', 'info');
    }

    // ==================== INIT ====================
    renderExpenseCategoryChips();
    renderDashboard();
  
