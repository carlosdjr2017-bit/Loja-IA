/**
 * ============================================================================
 * VITRINE PREMIUM - APPLE HIG + LIQUID GLASS + PAINEL ADMIN PROTEGIDO POR SENHA
 * ============================================================================
 * 1. Visão do Comprador Limpa: Apenas vitrine, seleção de tamanhos/itens,
 *    pré-check-in simples (Nome, Telefone, Endereço) e redirecionamento ao WhatsApp.
 * 2. Painel do Administrador Exclusivo com Senha Obrigatória (SHA-256 + AES-256-GCM):
 *    Somente o administrador com senha entra para cadastrar produtos, gerenciar o
 *    WhatsApp e personalizar cada detalhe da loja de forma 100% visual e intuitiva.
 * 3. Apple Liquid Glass (iOS/macOS 26 & 27):
 *    - Minimização inteligente da barra de navegação no scroll
 *    - Controles translúcidos com brilho especular na camada de navegação
 *    - Geometria concêntrica nos cards de produto (24px externo / 16px interno)
 */

const App = (() => {
  const ADMIN_PIN_HASH_KEY = 'hig_admin_pin_sha256';
  const LGPD_CONSENT_STATE_KEY = 'hig_lgpd_banner_accepted';
  const SAVED_CHECKIN_USER_KEY = 'hig_encrypted_checkin_profile';
  const BAG_STORAGE_KEY = 'hig_shopping_bag_v1';

  let isSubmittingOrder = false;
  let lastOrderMessageText = '';
  let lastOrderWhatsappUrl = '';

  function normalizeWhatsappPhone(raw) {
    const digits = String(raw || '').replace(/\D/g, '');
    if (!digits) return '';
    // Se tiver 10 ou 11 dígitos (DDD + número brasileiro sem código do país), adiciona 55 automaticamente
    if (digits.length === 10 || digits.length === 11) {
      return `55${digits}`;
    }
    return digits;
  }

  function isMobileDevice() {
    return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile/i.test(navigator.userAgent || '');
  }

  function withTimeout(promise, ms = 2500) {
    return Promise.race([
      Promise.resolve(promise).catch(() => null),
      new Promise(resolve => setTimeout(() => resolve(null), ms))
    ]);
  }

  function saveBagToStorage() {
    try {
      const compact = (state.bag || []).map(item => ({
        productId: item.product && item.product.id,
        size: item.size || 'Único',
        color: item.color && item.color.name ? { name: item.color.name, hex: item.color.hex || '#1C1C1E' } : null,
        qty: Math.max(1, Math.floor(Number(item.qty) || 1))
      })).filter(i => i.productId);
      localStorage.setItem(BAG_STORAGE_KEY, JSON.stringify(compact));
    } catch {
      // Modo privado restrito: mantém em memória sem quebrar o fluxo
    }
  }

  function loadBagFromStorage() {
    try {
      const raw = localStorage.getItem(BAG_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return;

      const restored = [];
      parsed.forEach(entry => {
        const product = state.products.find(p => p.id === entry.productId && p.active !== false);
        if (!product) return;
        const entryColor = entry.color && entry.color.name ? entry.color : null;
        const entrySize = entry.size || (product.sizes && product.sizes[0]) || 'Único';
        const maxStock = getMaxStockForSelection(product, entryColor, entrySize);
        if (maxStock <= 0) return;

        const safeQty = Math.min(Math.max(1, Math.floor(Number(entry.qty) || 1)), maxStock);
        restored.push({
          product,
          size: entrySize,
          color: entryColor,
          qty: safeQty
        });
      });

      state.bag = restored;
      saveBagToStorage();
    } catch {
      // Ignora erro de JSON/storage
    }
  }

  let state = {
    settings: {
      store_name: 'Vitrine Premium',
      store_subtitle: 'Chinelos & Roupas Exclusivas',
      logo_url: '',
      hero_badge: 'Coleção Exclusiva • Atendimento Rápido',
      hero_title: 'Estilo e conforto no seu passo.',
      hero_description: 'Escolha suas peças favoritas na vitrine, selecione sua numeração ou tamanho e confirme tudo direto pelo WhatsApp.',
      hero_bg_image: '',
      hero_align: 'center',
      show_hero_sides: true,
      hero_side_left: 'assets/hero-side-media.mp4',
      hero_side_right: 'assets/hero-side-media.mp4',
      whatsapp_number: '',
      whatsapp_greeting: 'Olá! Vi a vitrine online e gostaria de confirmar meu pedido:',
      instagram_url: '',
      store_hours: 'Seg a Sáb • 09h às 19h',
      store_city: 'Atendimento e entrega rápida',
      accent_color: '#007AFF',
      theme_mode: 'auto',
      bg_tint: 'default',
      font_style: 'apple',
      glass_intensity: 'medium',
      grid_columns: 'auto',
      photo_aspect: '1 / 1',
      card_radius: 'rounded',
      announcement_enabled: false,
      announcement_text: '✨ Novidades da semana • Peça direto pelo WhatsApp!',
      announcement_bg: 'accent',
      show_hero: true,
      show_search: true,
      show_category_bar: true,
      show_footer: true,
      show_prices: true,
      allow_multiple_items: true,
      categories: [
        { id: 'chinelos', name: 'Chinelos', icon: '🩴', sizeLabel: 'Numeração', defaultSizes: ['33/34', '35/36', '37/38', '39/40', '41/42', '43/44'] },
        { id: 'roupas', name: 'Roupas', icon: '👕', sizeLabel: 'Tamanho', defaultSizes: ['PP', 'P', 'M', 'G', 'GG', 'XG'] }
      ],
      dpo_contact: 'privacidade@loja.com.br'
    },
    products: [], // Começa sem produtos cadastrados conforme briefing
    activeCategory: 'todos',
    searchQuery: '',
    selectedSizes: {},
    selectedColors: {},
    activeImageIndex: {},
    detailProductId: null,
    detailImageIndex: 0,
    bag: [],
    adminUnlocked: false,
    adminTab: 'produtos', // 'produtos' | 'whatsapp' | 'personalizar' | 'seguranca'
    personalizeSubTab: 'identidade', // 'identidade' | 'visual' | 'estrutura' | 'categorias'
    editingProduct: null,
    formImages: [],
    formSizes: ['33/34', '35/36', '37/38', '39/40', '41/42', '43/44'],
    formColors: [],
    stockFormColors: []
  };

  const PRODUCT_COLOR_PALETTE = [
    { name: 'Preto', hex: '#111111' },
    { name: 'Branco', hex: '#FFFFFF' },
    { name: 'Off-White', hex: '#F5F0E6' },
    { name: 'Cinza Claro', hex: '#C7C7CC' },
    { name: 'Cinza Escuro', hex: '#48484A' },
    { name: 'Bege / Nude', hex: '#D8B998' },
    { name: 'Caramelo', hex: '#A66332' },
    { name: 'Marrom', hex: '#5C3A21' },
    { name: 'Vermelho', hex: '#D90429' },
    { name: 'Vinho', hex: '#7A1424' },
    { name: 'Rosa Claro', hex: '#F9B4C4' },
    { name: 'Rosa Pink', hex: '#FF2D75' },
    { name: 'Lilás', hex: '#B794F4' },
    { name: 'Roxo', hex: '#6B21A8' },
    { name: 'Azul Claro', hex: '#60A5FA' },
    { name: 'Azul Royal', hex: '#1D4ED8' },
    { name: 'Azul Marinho', hex: '#172554' },
    { name: 'Verde Menta', hex: '#6EE7B7' },
    { name: 'Verde', hex: '#16A34A' },
    { name: 'Verde Militar', hex: '#4B5320' },
    { name: 'Amarelo', hex: '#FACC15' },
    { name: 'Mostarda', hex: '#CA8A04' },
    { name: 'Laranja', hex: '#F97316' },
    { name: 'Dourado', hex: '#D4AF37' },
    { name: 'Prata', hex: '#A1A1AA' },
    { name: 'Estampado', hex: 'multicolor' }
  ];

  function getColorDotStyle(hex) {
    if (!hex || hex === 'multicolor') {
      return 'background: conic-gradient(#FF2D55, #FACC15, #22C55E, #3B82F6, #A855F7, #FF2D55);';
    }
    return `background-color: ${escapeHtml(hex)};`;
  }

  function colorUsesSizeStocks(colorObj) {
    return Boolean(
      colorObj &&
      colorObj.sizeStocks &&
      typeof colorObj.sizeStocks === 'object' &&
      !Array.isArray(colorObj.sizeStocks) &&
      Object.keys(colorObj.sizeStocks).length > 0
    );
  }

  function productUsesPerColorStock(product) {
    return Boolean(
      product &&
      Array.isArray(product.colors) &&
      product.colors.length > 0 &&
      product.colors.some(c => c && (colorUsesSizeStocks(c) || (typeof c.stock === 'number' && !isNaN(c.stock))))
    );
  }

  function getColorStockQty(colorObj) {
    if (!colorObj) return 0;
    if (colorUsesSizeStocks(colorObj)) {
      return Object.values(colorObj.sizeStocks).reduce((sum, v) => sum + Math.max(0, Math.floor(Number(v) || 0)), 0);
    }
    if (typeof colorObj.stock !== 'number' || isNaN(colorObj.stock)) return 0;
    return Math.max(0, Math.floor(colorObj.stock));
  }

  function getColorSizeStockQty(colorObj, size) {
    if (!colorObj) return 0;
    if (colorUsesSizeStocks(colorObj)) {
      return Math.max(0, Math.floor(Number(colorObj.sizeStocks[size]) || 0));
    }
    return getColorStockQty(colorObj);
  }

  function getEffectiveTotalStock(product) {
    if (!product) return 0;
    if (productUsesPerColorStock(product)) {
      return product.colors.reduce((sum, c) => sum + getColorStockQty(c), 0);
    }
    return typeof product.stock === 'number' && !isNaN(product.stock)
      ? Math.max(0, Math.floor(product.stock))
      : 0;
  }

  function getMaxStockForSelection(product, colorObj, size = '') {
    if (!product) return 0;
    if (productUsesPerColorStock(product)) {
      if (!colorObj || !colorObj.name) return getEffectiveTotalStock(product);
      const match = product.colors.find(c => c && c.name && c.name.toLowerCase() === colorObj.name.toLowerCase());
      if (!match) return 0;
      if (size && colorUsesSizeStocks(match)) {
        return getColorSizeStockQty(match, size);
      }
      return getColorStockQty(match);
    }
    const hasStockField = typeof product.stock === 'number' && !isNaN(product.stock);
    return hasStockField ? Math.max(0, Math.floor(product.stock)) : Infinity;
  }

  function resolveSelectedColorForProduct(product) {
    const colors = Array.isArray(product.colors) ? product.colors.filter(c => c && c.name) : [];
    if (colors.length === 0) {
      delete state.selectedColors[product.id];
      return null;
    }
    const perColor = productUsesPerColorStock(product);
    let current = state.selectedColors[product.id] || null;
    const matchedCurrent = current ? colors.find(c => c.name === current.name) : null;

    if (matchedCurrent && (!perColor || getColorStockQty(matchedCurrent) > 0)) {
      state.selectedColors[product.id] = matchedCurrent;
      return matchedCurrent;
    }

    const firstAvailable = perColor
      ? (colors.find(c => getColorStockQty(c) > 0) || colors[0])
      : colors[0];
    state.selectedColors[product.id] = firstAvailable;
    return firstAvailable;
  }

  function resolveSelectedSizeForProduct(product, selectedColor, sizes) {
    if (!Array.isArray(sizes) || sizes.length === 0) return 'Único';
    const current = state.selectedSizes[product.id];
    const hasSizeBreakdown = selectedColor && colorUsesSizeStocks(selectedColor);

    if (current && sizes.includes(current)) {
      if (!hasSizeBreakdown || getColorSizeStockQty(selectedColor, current) > 0) {
        return current;
      }
    }

    const chosen = hasSizeBreakdown
      ? (sizes.find(sz => getColorSizeStockQty(selectedColor, sz) > 0) || sizes[0])
      : (current && sizes.includes(current) ? current : sizes[0]);
    state.selectedSizes[product.id] = chosen;
    return chosen;
  }

  const COLOR_THEMES = [
    { name: 'Vermelho Di Gaspi', hex: '#D90429' },
    { name: 'Preto Luxo', hex: '#111111' },
    { name: 'Azul Apple', hex: '#007AFF' },
    { name: 'Verde Esmeralda', hex: '#20BD5A' },
    { name: 'Índigo Real', hex: '#5856D6' },
    { name: 'Rosa Boutique', hex: '#FF2D55' },
    { name: 'Laranja Solar', hex: '#FF6B00' }
  ];

  const CATEGORY_EMOJIS = ['🩴', '👕', '👟', '👗', '👜', '🧢', '🕶️', '🩳', '🧦', '💍', '🎁', '✨'];
  const BENEFIT_EMOJIS = ['💬', '👟', '🚚', '🛡️', '💳', '⚡', '🎁', '⭐', '🏷️', '❤️', '🔒', '✨'];

  const SYSTEM_ICONS_META = [
    { key: 'whatsapp', label: 'WhatsApp & Atendimento', where: 'Topo da vitrine, Rodapé e Menu Admin (Atendimento & Sistema)', defaultIcon: '💬' },
    { key: 'bag', label: 'Sacola / Carrinho', where: 'Topo da vitrine do cliente', defaultIcon: '🛍️' },
    { key: 'admin', label: 'Botão Admin (Acesso Restrito)', where: 'Topo da vitrine e Rodapé', defaultIcon: '🔒' },
    { key: 'instagram', label: 'Instagram da Loja', where: 'Rodapé (Atendimento & Privacidade)', defaultIcon: '📸' },
    { key: 'lgpd', label: 'Central LGPD & Criptografia', where: 'Rodapé (Atendimento & Privacidade)', defaultIcon: '🛡️' },
    { key: 'security', label: 'Senha & Nuvem', where: 'Menu lateral do Admin (Atendimento & Sistema)', defaultIcon: '🔐' }
  ];

  function getSystemIcons() {
    const saved = (state.settings && state.settings.system_icons && typeof state.settings.system_icons === 'object')
      ? state.settings.system_icons
      : {};
    const merged = {};
    SYSTEM_ICONS_META.forEach(meta => {
      const cur = saved[meta.key] || {};
      merged[meta.key] = {
        icon: cur.icon || meta.defaultIcon,
        image: cur.image || ''
      };
    });
    return merged;
  }

  function renderSystemIconInner(key) {
    const icons = getSystemIcons();
    const item = icons[key] || { icon: '✨', image: '' };
    if (item.image) {
      return `<img src="${escapeHtml(item.image)}" alt="" />`;
    }
    return escapeHtml(item.icon || '✨');
  }

  function applySystemIcons() {
    const s = state.settings;
    const shape = s.system_icon_shape || 'circle';
    const border = s.system_icon_border || 'soft';
    const size = s.system_icon_size || 'md';

    document.body.classList.remove(
      'sys-shape-circle', 'sys-shape-squircle', 'sys-shape-square', 'sys-shape-frameless',
      'sys-border-soft', 'sys-border-accent', 'sys-border-double', 'sys-border-glass', 'sys-border-none',
      'sys-size-sm', 'sys-size-md', 'sys-size-lg'
    );
    document.body.classList.add(`sys-shape-${shape}`, `sys-border-${border}`, `sys-size-${size}`);

    const domMap = [
      ['nav-whatsapp-icon', 'whatsapp'],
      ['nav-bag-icon', 'bag'],
      ['nav-admin-icon', 'admin'],
      ['footer-whatsapp-icon', 'whatsapp'],
      ['footer-instagram-icon', 'instagram'],
      ['footer-lgpd-icon', 'lgpd'],
      ['footer-admin-icon', 'admin']
    ];
    domMap.forEach(([elId, key]) => {
      const el = document.getElementById(elId);
      if (el) el.innerHTML = renderSystemIconInner(key);
    });
  }

  function getBenefits() {
    if (Array.isArray(state.settings.benefits_items) && state.settings.benefits_items.length > 0) {
      return state.settings.benefits_items;
    }
    return [
      { id: 'b1', icon: '💬', image: '', title: 'Pedido Fácil no WhatsApp', subtitle: 'Escolha aqui e confirme direto no chat', action: 'whatsapp' },
      { id: 'b2', icon: '👟', image: '', title: 'Numeração & Tamanho', subtitle: 'Reserve sua medida exata na vitrine', action: 'none' },
      { id: 'b3', icon: '🚚', image: '', title: 'Entrega Combinada', subtitle: state.settings.store_city || 'Atendimento e entrega rápida', action: 'none' },
      { id: 'b4', icon: '🛡️', image: '', title: 'LGPD & Criptografia AES-256', subtitle: 'Dados protegidos de ponta a ponta', action: 'lgpd' }
    ];
  }

  function renderBenefitsBar() {
    const grid = document.getElementById('benefits-grid');
    if (!grid) return;

    const s = state.settings;
    const cardStyle = s.benefits_card_style || 'card';
    const iconShape = s.benefits_icon_shape || 'circle';
    const iconBorder = s.benefits_icon_border || 'soft';
    const iconSize = s.benefits_icon_size || 'md';

    grid.className = `dg-benefits-grid card-style-${cardStyle} icon-shape-${iconShape} icon-border-${iconBorder} icon-size-${iconSize}`;

    const cleanPhone = normalizeWhatsappPhone(s.whatsapp_number);
    const waUrl = cleanPhone
      ? `https://wa.me/${cleanPhone}?text=${encodeURIComponent(`Olá! Estou visitando a vitrine da ${s.store_name} e gostaria de tirar uma dúvida.`)}`
      : '';

    const items = getBenefits();
    grid.innerHTML = items.map(item => {
      const visual = item.image
        ? `<img src="${escapeHtml(item.image)}" alt="${escapeHtml(item.title)}" />`
        : escapeHtml(item.icon || '✨');

      const inner = `
        <span class="dg-benefit-icon-frame">${visual}</span>
        <div>
          <div class="dg-benefit-title">${escapeHtml(item.title)}</div>
          ${item.subtitle ? `<div class="dg-benefit-sub">${escapeHtml(item.subtitle)}</div>` : ''}
        </div>
      `;

      if (item.action === 'lgpd') {
        return `<button type="button" class="dg-benefit-item dg-benefit-clickable" onclick="App.openLgpdModal()">${inner}</button>`;
      }
      if (item.action === 'whatsapp' && waUrl) {
        return `<a href="${escapeHtml(waUrl)}" target="_blank" rel="noopener noreferrer" class="dg-benefit-item dg-benefit-clickable">${inner}</a>`;
      }
      return `<div class="dg-benefit-item">${inner}</div>`;
    }).join('');
  }

  function hexToRgb(hex) {
    const clean = (hex || '#007AFF').replace('#', '').trim();
    const full = clean.length === 3
      ? clean.split('').map(c => c + c).join('')
      : clean.padEnd(6, '0').slice(0, 6);
    const num = parseInt(full, 16);
    if (isNaN(num)) return '0, 122, 255';
    return `${(num >> 16) & 255}, ${(num >> 8) & 255}, ${num & 255}`;
  }

  function getCategories() {
    if (Array.isArray(state.settings.categories) && state.settings.categories.length > 0) {
      return state.settings.categories;
    }
    return [
      { id: 'chinelos', name: 'Chinelos', icon: '🩴', sizeLabel: 'Numeração', defaultSizes: ['33/34', '35/36', '37/38', '39/40', '41/42', '43/44'] },
      { id: 'roupas', name: 'Roupas', icon: '👕', sizeLabel: 'Tamanho', defaultSizes: ['PP', 'P', 'M', 'G', 'GG', 'XG'] }
    ];
  }

  function getCategoryMeta(catId) {
    const cats = getCategories();
    const found = cats.find(c => c.id === catId);
    if (found) return found;
    return {
      id: catId || 'outros',
      name: catId ? catId.charAt(0).toUpperCase() + catId.slice(1) : 'Produto',
      icon: '🏷️',
      sizeLabel: 'Tamanho',
      defaultSizes: ['P', 'M', 'G']
    };
  }

  /**
   * Inicializa a aplicação
   */
  async function init() {
    await window.SupabaseService.init();
    state.settings = await window.SupabaseService.getSettings();
    state.products = await window.SupabaseService.getProducts();
    loadBagFromStorage();

    const firstCat = getCategories()[0];
    if (firstCat && Array.isArray(firstCat.defaultSizes)) {
      state.formSizes = [...firstCat.defaultSizes];
    }

    applyThemeAndBranding();
    renderCatalog();
    renderBagBar();
    initLgpdBanner();
    bindGlobalEvents();
  }

  /**
   * Renderiza a barra horizontal de departamentos (Di Gaspi),
   * os atalhos de departamento (com molduras e fotos personalizáveis) e o rodapé
   */
  function renderCategoryTabs() {
    const s = state.settings;
    const cats = getCategories();
    if (state.activeCategory !== 'todos' && !cats.some(c => c.id === state.activeCategory)) {
      state.activeCategory = 'todos';
    }

    // 1. Barra horizontal de departamentos no Header
    const seg = document.getElementById('category-segmented-control');
    if (seg) {
      seg.innerHTML = [
        `<button type="button" class="dg-dept-link ${state.activeCategory === 'todos' ? 'active' : ''}" data-category-btn="todos" onclick="App.setCategory('todos')" role="tab">Todos os Produtos</button>`,
        ...cats.map(cat => {
          const prefix = cat.image
            ? `<img src="${escapeHtml(cat.image)}" alt="" class="dg-dept-thumb" />`
            : `${escapeHtml(cat.icon || '🏷️')} `;
          return `
            <button
              type="button"
              class="dg-dept-link ${state.activeCategory === cat.id ? 'active' : ''}"
              data-category-btn="${escapeHtml(cat.id)}"
              onclick="App.setCategory('${escapeHtml(cat.id)}')"
              role="tab"
            >
              ${prefix}${escapeHtml(cat.name)}
            </button>
          `;
        })
      ].join('');
    }

    // 2. Atalhos de Departamento ("Navegue por Departamento") com Moldura + Fotos Personalizáveis
    const circlesGrid = document.getElementById('category-circles-grid');
    if (circlesGrid) {
      const shape = s.dept_frame_shape || 'circle';
      const border = s.dept_frame_border || 'solid';
      const size = s.dept_icon_size || 'md';
      circlesGrid.className = `dg-circles-grid shape-${shape} border-${border} size-${size}`;

      const allVisual = s.all_category_image
        ? `<img src="${escapeHtml(s.all_category_image)}" alt="Todos os produtos" />`
        : escapeHtml(s.all_category_icon || '🛍️');

      circlesGrid.innerHTML = [
        `
          <button type="button" class="dg-circle-card ${state.activeCategory === 'todos' ? 'active' : ''}" onclick="App.setCategory('todos', true)">
            <span class="dg-circle-ring">${allVisual}</span>
            <span class="dg-circle-label">Todos</span>
          </button>
        `,
        ...cats.map(cat => {
          const visual = cat.image
            ? `<img src="${escapeHtml(cat.image)}" alt="${escapeHtml(cat.name)}" />`
            : escapeHtml(cat.icon || '🏷️');
          return `
            <button type="button" class="dg-circle-card ${state.activeCategory === cat.id ? 'active' : ''}" onclick="App.setCategory('${escapeHtml(cat.id)}', true)">
              <span class="dg-circle-ring">${visual}</span>
              <span class="dg-circle-label">${escapeHtml(cat.name)}</span>
            </button>
          `;
        })
      ].join('');
    }

    // 3. Links de Departamentos no Rodapé Escuro
    const footerCats = document.getElementById('footer-categories-list');
    if (footerCats) {
      footerCats.innerHTML = [
        `<button type="button" class="dg-footer-link" onclick="App.setCategory('todos', true)">Todos os Produtos</button>`,
        ...cats.map(cat => `
          <button type="button" class="dg-footer-link" onclick="App.setCategory('${escapeHtml(cat.id)}', true)">
            ${escapeHtml(cat.icon || '🏷️')} ${escapeHtml(cat.name)}
          </button>
        `)
      ].join('');
    }
  }

  let sideVideoSyncTimer = null;
  let visibilitySyncBound = false;

  function isVideoMedia(src) {
    if (!src || typeof src !== 'string') return false;
    const lower = src.trim().toLowerCase();
    return (
      lower.startsWith('data:video/') ||
      /\.(mp4|webm|ogg|mov)(\?.*)?$/.test(lower)
    );
  }

  function buildSideMediaTag(src, altText = 'Destaque animado da loja', isMini = false) {
    if (!src || !src.trim()) return '';
    const safeSrc = escapeHtml(src.trim());
    const cls = isMini ? '' : 'dg-hero-side-asset';
    if (isVideoMedia(src)) {
      return `<video src="${safeSrc}" class="${cls}" preload="auto" autoplay loop muted playsinline disablepictureinpicture></video>`;
    }
    return `<img src="${safeSrc}" alt="${escapeHtml(altText)}" class="${cls}" loading="eager" decoding="sync" />`;
  }

  /**
   * Mantém vídeos e GIFs das laterais 100% sincronizados (início simultâneo,
   * correção contínua de atraso > 60ms e ressincronização ao voltar à aba).
   */
  function syncHeroSidePlayback() {
    if (sideVideoSyncTimer) {
      clearInterval(sideVideoSyncTimer);
      sideVideoSyncTimer = null;
    }

    const leftVid = document.querySelector('#hero-side-left video');
    const rightVid = document.querySelector('#hero-side-right video');
    const leftImg = document.querySelector('#hero-side-left img');
    const rightImg = document.querySelector('#hero-side-right img');

    // Caso 1: Dois vídeos (<video>) -> Sincronização quadro a quadro
    if (leftVid && rightVid) {
      [leftVid, rightVid].forEach(v => {
        v.muted = true;
        v.loop = true;
        v.playsInline = true;
      });

      const startBothTogether = () => {
        if (leftVid.readyState < 2 || rightVid.readyState < 2) return;
        try {
          leftVid.pause();
          rightVid.pause();
          leftVid.currentTime = 0;
          rightVid.currentTime = 0;
          Promise.all([
            leftVid.play().catch(() => {}),
            rightVid.play().catch(() => {})
          ]);
        } catch {
          // fallback
        }
      };

      if (leftVid.readyState >= 2 && rightVid.readyState >= 2) {
        startBothTogether();
      } else {
        leftVid.addEventListener('canplay', startBothTogether, { once: true });
        rightVid.addEventListener('canplay', startBothTogether, { once: true });
      }

      // Monitor contínuo de sincronia (corrige qualquer descompasso acima de 60ms)
      sideVideoSyncTimer = setInterval(() => {
        if (document.hidden) return;
        if (leftVid.readyState < 2 || rightVid.readyState < 2) return;

        if (leftVid.paused) leftVid.play().catch(() => {});
        if (rightVid.paused) rightVid.play().catch(() => {});

        const leftTime = leftVid.currentTime;
        const rightDur = rightVid.duration;
        if (!isFinite(rightDur) || rightDur <= 0) return;

        const targetRightTime = leftTime % rightDur;
        const drift = Math.abs(rightVid.currentTime - targetRightTime);
        if (drift > 0.06 && drift < rightDur - 0.12) {
          rightVid.currentTime = targetRightTime;
        }
      }, 250);

      if (!visibilitySyncBound) {
        visibilitySyncBound = true;
        document.addEventListener('visibilitychange', () => {
          if (!document.hidden) {
            const lv = document.querySelector('#hero-side-left video');
            const rv = document.querySelector('#hero-side-right video');
            if (lv && rv && lv.readyState >= 2 && rv.readyState >= 2 && isFinite(rv.duration) && rv.duration > 0) {
              rv.currentTime = lv.currentTime % rv.duration;
              lv.play().catch(() => {});
              rv.play().catch(() => {});
            }
          }
        });
      }
      return;
    }

    // Caso 2: Apenas um vídeo ativo
    const singleVid = leftVid || rightVid;
    if (singleVid) {
      singleVid.muted = true;
      singleVid.loop = true;
      singleVid.playsInline = true;
      singleVid.play().catch(() => {});
    }

    // Caso 3: Dois GIFs / imagens -> Reinício simultâneo no mesmo frame de renderização
    if (leftImg && rightImg) {
      const lSrc = leftImg.getAttribute('src');
      const rSrc = rightImg.getAttribute('src');
      if (lSrc && rSrc) {
        const preA = new Image();
        const preB = new Image();
        preA.src = lSrc;
        preB.src = rSrc;
        Promise.all([
          preA.decode ? preA.decode().catch(() => {}) : Promise.resolve(),
          preB.decode ? preB.decode().catch(() => {}) : Promise.resolve()
        ]).then(() => {
          requestAnimationFrame(() => {
            leftImg.src = '';
            rightImg.src = '';
            requestAnimationFrame(() => {
              leftImg.src = lSrc;
              rightImg.src = rSrc;
            });
          });
        });
      }
    }
  }

  function applyHeroSideMedia() {
    const s = state.settings;
    const banner = document.getElementById('hero-banner');
    const grid = document.getElementById('hero-inner-grid');
    const leftSlot = document.getElementById('hero-side-left');
    const rightSlot = document.getElementById('hero-side-right');
    if (!grid || !leftSlot || !rightSlot) return;

    const enabled = s.show_hero_sides !== false;
    const leftSrc = (s.hero_side_left || '').trim();
    const rightSrc = (s.hero_side_right || '').trim();

    if (!enabled || (!leftSrc && !rightSrc)) {
      if (sideVideoSyncTimer) {
        clearInterval(sideVideoSyncTimer);
        sideVideoSyncTimer = null;
      }
      if (banner) banner.classList.remove('has-side-media');
      grid.classList.remove('has-side-media');
      leftSlot.classList.add('hidden');
      rightSlot.classList.add('hidden');
      leftSlot.removeAttribute('data-current-src');
      rightSlot.removeAttribute('data-current-src');
      leftSlot.innerHTML = '';
      rightSlot.innerHTML = '';
      return;
    }

    if (banner) banner.classList.add('has-side-media');
    grid.classList.add('has-side-media');

    const leftChanged = leftSlot.getAttribute('data-current-src') !== leftSrc;
    const rightChanged = rightSlot.getAttribute('data-current-src') !== rightSrc;

    // Se qualquer lado mudou, remonta ambos juntos no mesmo instante para iniciar 100% sincronizado
    if (leftChanged || rightChanged) {
      if (leftSrc) {
        leftSlot.classList.remove('hidden');
        leftSlot.setAttribute('data-current-src', leftSrc);
        leftSlot.innerHTML = `<div class="dg-hero-side-frame">${buildSideMediaTag(leftSrc, 'Destaque esquerdo')}</div>`;
      } else {
        leftSlot.classList.add('hidden');
        leftSlot.removeAttribute('data-current-src');
        leftSlot.innerHTML = '';
      }

      if (rightSrc) {
        rightSlot.classList.remove('hidden');
        rightSlot.setAttribute('data-current-src', rightSrc);
        rightSlot.innerHTML = `<div class="dg-hero-side-frame">${buildSideMediaTag(rightSrc, 'Destaque direito')}</div>`;
      } else {
        rightSlot.classList.add('hidden');
        rightSlot.removeAttribute('data-current-src');
        rightSlot.innerHTML = '';
      }

      syncHeroSidePlayback();
    }
  }

  /**
   * Aplica TODAS as personalizações de aparência, tema, tipografia, vidro, capa e estrutura
   */
  function applyThemeAndBranding() {
    const s = state.settings;
    const root = document.documentElement;

    // 1. Cor Principal (Livre ou Pré-definida)
    const accentHex = (s.accent_color && /^#[0-9A-Fa-f]{3,6}$/.test(s.accent_color)) ? s.accent_color : '#D90429';
    const accentRgb = hexToRgb(accentHex);
    root.style.setProperty('--brand-accent', accentHex);
    root.style.setProperty('--brand-accent-rgb', accentRgb);
    root.style.setProperty('--brand-accent-soft', `rgba(${accentRgb}, 0.12)`);

    // 2. Modo de Tema (Claro / Escuro / Automático)
    if (s.theme_mode === 'light' || s.theme_mode === 'dark') {
      root.setAttribute('data-theme', s.theme_mode);
    } else {
      root.removeAttribute('data-theme');
    }

    // 3. Tom de Fundo, Fonte, Intensidade Liquid Glass e Cantos Concêntricos
    root.setAttribute('data-bg-tint', s.bg_tint || 'minimal');
    root.setAttribute('data-font', s.font_style || 'apple');
    root.setAttribute('data-glass', s.glass_intensity || 'medium');
    root.setAttribute('data-radius', s.card_radius || 'soft');
    root.style.setProperty('--product-photo-aspect', s.photo_aspect || '3 / 4');

    // 4. Faixa de Avisos no Topo
    const annBar = document.getElementById('announcement-bar');
    const annText = document.getElementById('announcement-text-display');
    if (annBar && annText) {
      if (s.announcement_enabled && s.announcement_text && s.announcement_text.trim()) {
        annBar.classList.remove('hidden', 'announcement-accent', 'announcement-dark', 'announcement-green');
        annBar.classList.add(`announcement-${s.announcement_bg || 'accent'}`);
        annText.textContent = s.announcement_text;
      } else {
        annBar.classList.add('hidden');
      }
    }

    document.title = `${s.store_name || 'Vitrine'} — Mostruário Oficial`;

    const nameEl = document.getElementById('store-name-display');
    const subEl = document.getElementById('store-subtitle-display');
    const logoBadge = document.getElementById('store-logo-badge');
    const heroBanner = document.getElementById('hero-banner');
    const heroBadge = document.getElementById('hero-badge-display');
    const heroTitle = document.getElementById('hero-store-title');
    const heroDesc = document.getElementById('hero-store-desc');
    const footerEl = document.getElementById('store-footer');
    const footerName = document.getElementById('footer-store-name');
    const infoPills = document.getElementById('store-info-pills');
    const navWhatsappBtn = document.getElementById('nav-whatsapp-direct');
    const toolbarFilters = document.getElementById('toolbar-filters');
    const catControl = document.getElementById('category-segmented-control');
    const searchWrap = document.getElementById('search-box-wrap');

    if (nameEl) nameEl.textContent = s.store_name || 'Vitrine Premium';
    if (subEl) subEl.textContent = s.store_subtitle || 'Chinelos & Roupas Exclusivas';
    if (footerName) footerName.textContent = s.store_name || 'Vitrine Premium';

    if (logoBadge) {
      if (s.logo_url && s.logo_url.trim()) {
        logoBadge.innerHTML = `<img src="${escapeHtml(s.logo_url)}" alt="${escapeHtml(s.store_name)}" />`;
      } else {
        logoBadge.textContent = (s.store_name || 'V').trim().charAt(0).toUpperCase();
      }
    }

    // 5. Banner / Capa (Visibilidade, Foto de Fundo e Alinhamento)
    if (heroBanner) {
      heroBanner.classList.toggle('hidden', s.show_hero === false);
      heroBanner.classList.toggle('align-center', s.hero_align === 'center');
      if (s.hero_bg_image && s.hero_bg_image.trim()) {
        heroBanner.classList.add('has-cover-image');
        heroBanner.style.backgroundImage = `url("${s.hero_bg_image}")`;
      } else {
        heroBanner.classList.remove('has-cover-image');
        heroBanner.style.backgroundImage = '';
      }
    }

    if (heroBadge) {
      if (s.hero_badge && s.hero_badge.trim()) {
        heroBadge.classList.remove('hidden');
        heroBadge.textContent = `✨ ${s.hero_badge}`;
      } else {
        heroBadge.classList.add('hidden');
      }
    }
    if (heroTitle) heroTitle.textContent = s.hero_title || s.store_name || 'Vitrine Premium';
    if (heroDesc) {
      heroDesc.textContent = s.hero_description || 'Escolha suas peças favoritas na vitrine, selecione sua numeração ou tamanho e confirme tudo direto pelo WhatsApp.';
    }

    // Mídias Laterais do Banner (GIF / Vídeo em loop / Imagem)
    applyHeroSideMedia();

    // 6. Visibilidade da Barra de Categorias, Busca, Benefícios, Círculos e Rodapé
    const benefitsBar = document.getElementById('benefits-bar');
    const benefitCity = document.getElementById('benefit-city-text');
    const circlesSection = document.getElementById('category-circles-section');
    const footerSub = document.getElementById('footer-store-subtitle');
    const footerMeta = document.getElementById('footer-store-meta');
    const footerWa = document.getElementById('footer-whatsapp-link');
    const footerIg = document.getElementById('footer-instagram-link');

    if (searchWrap) searchWrap.classList.toggle('hidden', s.show_search === false);
    if (toolbarFilters) toolbarFilters.classList.toggle('hidden', s.show_category_bar === false);
    if (benefitsBar) benefitsBar.classList.toggle('hidden', s.show_benefits_bar === false);
    renderBenefitsBar();
    applySystemIcons();
    if (circlesSection) circlesSection.classList.toggle('hidden', s.show_category_circles === false);
    if (footerEl) footerEl.classList.toggle('hidden', s.show_footer === false);

    if (footerSub) footerSub.textContent = s.store_subtitle || 'Moda dos pés à cabeça • Chinelos & Roupas Exclusivas';
    if (footerMeta) {
      const metaLines = [];
      if (s.store_hours) metaLines.push(`🕒 ${escapeHtml(s.store_hours)}`);
      if (s.store_city) metaLines.push(`📍 ${escapeHtml(s.store_city)}`);
      footerMeta.innerHTML = metaLines.join('<br/>');
    }

    // Atualiza as abas dinâmicas de categorias, círculos e rodapé
    renderCategoryTabs();

    // Pílulas de informações rápidas (Horário, Cidade/Entrega, Instagram)
    const igClean = s.instagram_url
      ? (s.instagram_url.startsWith('http') ? s.instagram_url : `https://instagram.com/${s.instagram_url.replace('@', '')}`)
      : '';

    if (infoPills) {
      const pills = [];
      if (s.store_hours) {
        pills.push(`<span class="info-chip">🕒 ${escapeHtml(s.store_hours)}</span>`);
      }
      if (s.store_city) {
        pills.push(`<span class="info-chip">📍 ${escapeHtml(s.store_city)}</span>`);
      }
      if (igClean) {
        pills.push(`<a href="${escapeHtml(igClean)}" target="_blank" rel="noopener noreferrer" class="info-chip">📸 Instagram</a>`);
      }
      infoPills.innerHTML = pills.join('');
    }

    if (footerIg) {
      if (igClean) {
        footerIg.classList.remove('hidden');
        footerIg.href = igClean;
      } else {
        footerIg.classList.add('hidden');
      }
    }

    // Botão rápido de dúvida no WhatsApp na barra do comprador e no rodapé
    const cleanPhone = normalizeWhatsappPhone(s.whatsapp_number);
    const directWaUrl = cleanPhone
      ? `https://wa.me/${cleanPhone}?text=${encodeURIComponent(`Olá! Estou visitando a vitrine da ${s.store_name} e gostaria de tirar uma dúvida.`)}`
      : '';

    if (navWhatsappBtn) {
      if (directWaUrl) {
        navWhatsappBtn.classList.remove('hidden');
        navWhatsappBtn.href = directWaUrl;
      } else {
        navWhatsappBtn.classList.add('hidden');
      }
    }
    if (footerWa) {
      if (directWaUrl) {
        footerWa.classList.remove('hidden');
        footerWa.href = directWaUrl;
      } else {
        footerWa.classList.add('hidden');
      }
    }
  }

  function formatCurrency(val) {
    if (val === null || val === undefined || val === '' || isNaN(Number(val))) return null;
    return Number(val).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  }

  /**
   * ==========================================================================
   * VITRINE DO COMPRADOR (EXPERIÊNCIA LIMPA E DIRETA)
   * ==========================================================================
   */
  function renderCatalog() {
    const container = document.getElementById('catalog-container');
    if (!container) return;

    const shelfHeading = document.getElementById('shelf-heading-title');
    const shelfCount = document.getElementById('shelf-product-count');
    if (shelfHeading) {
      shelfHeading.textContent = state.activeCategory === 'todos'
        ? 'Vitrine em Destaque'
        : getCategoryMeta(state.activeCategory).name;
    }

    const activeProducts = state.products.filter(p => p.active !== false);

    // Estado inicial sem produtos (Visão limpa para o comprador)
    if (activeProducts.length === 0) {
      if (shelfCount) shelfCount.textContent = '0 itens';
      container.innerHTML = `
        <div class="empty-showcase animate-fade-in">
          <div class="empty-icon-circle" aria-hidden="true">🛍️</div>
          <h2 class="text-title2" style="margin-bottom: var(--space-2);">Novidades chegando em breve!</h2>
          <p class="text-subhead text-secondary" style="max-width: 420px; margin: 0 auto;">
            Nossa vitrine de chinelos e roupas está sendo preparada com peças exclusivas para você.
          </p>
        </div>
      `;
      return;
    }

    const filtered = activeProducts.filter(product => {
      const matchesCat = state.activeCategory === 'todos' || product.category === state.activeCategory;
      const query = state.searchQuery.trim().toLowerCase();
      const matchesSearch = !query ||
        product.name.toLowerCase().includes(query) ||
        (product.description && product.description.toLowerCase().includes(query));
      return matchesCat && matchesSearch;
    });

    if (shelfCount) {
      shelfCount.textContent = `${filtered.length} ${filtered.length === 1 ? 'item disponível' : 'itens disponíveis'}`;
    }

    if (filtered.length === 0) {
      container.innerHTML = `
        <div class="empty-showcase animate-fade-in">
          <div class="empty-icon-circle" aria-hidden="true">🔍</div>
          <h3 class="text-title3" style="margin-bottom: var(--space-2);">Nenhum item encontrado</h3>
          <p class="text-subhead text-secondary" style="margin-bottom: var(--space-4);">
            Tente ver todas as categorias ou buscar por outro termo.
          </p>
          <button type="button" class="hig-btn hig-btn-secondary hig-btn-sm" onclick="App.setCategory('todos')">
            Ver Todos os Produtos
          </button>
        </div>
      `;
      return;
    }

    const cardsHtml = filtered.map(product => {
      const images = Array.isArray(product.images) && product.images.length > 0
        ? product.images
        : ['https://images.unsplash.com/photo-1523381210434-271e8be1f52b?auto=format&fit=crop&w=800&q=80'];
      const currentImgIdx = state.activeImageIndex[product.id] || 0;
      const currentImgUrl = images[currentImgIdx] || images[0];

      const catMeta = getCategoryMeta(product.category);
      const sizes = Array.isArray(product.sizes) && product.sizes.length > 0
        ? product.sizes
        : (catMeta.defaultSizes && catMeta.defaultSizes.length > 0 ? catMeta.defaultSizes : ['Único']);

      const colors = Array.isArray(product.colors) ? product.colors.filter(c => c && c.name) : [];
      const perColorStock = productUsesPerColorStock(product);
      const selectedColor = resolveSelectedColorForProduct(product);
      const selectedSize = resolveSelectedSizeForProduct(product, selectedColor, sizes);
      const hasSizeStocks = Boolean(selectedColor && colorUsesSizeStocks(selectedColor));

      const formattedPrice = state.settings.show_prices ? formatCurrency(product.price) : null;
      const categoryLabel = `${escapeHtml(catMeta.icon || '🏷️')} ${escapeHtml(catMeta.name)}`;
      const sizePromptLabel = `Escolha (${escapeHtml(catMeta.sizeLabel || 'Tamanho')}):`;

      const hasStockField = perColorStock || (typeof product.stock === 'number' && !isNaN(product.stock));
      const totalStockQty = getEffectiveTotalStock(product);
      const selectedColorStockQty = perColorStock && selectedColor ? getColorStockQty(selectedColor) : totalStockQty;
      const selectedComboStockQty = hasSizeStocks ? getColorSizeStockQty(selectedColor, selectedSize) : selectedColorStockQty;
      const isOutOfStock = hasStockField && totalStockQty <= 0;
      const isSelectedComboOut = perColorStock && selectedColor && selectedComboStockQty <= 0;

      let stockBadgeHtml = '';
      if (hasStockField) {
        if (totalStockQty <= 0) {
          stockBadgeHtml = `<span class="product-stock-pill out-of-stock">❌ Esgotado (0 disponíveis)</span>`;
        } else if (hasSizeStocks && selectedColor) {
          if (selectedComboStockQty <= 0) {
            stockBadgeHtml = `<span class="product-stock-pill out-of-stock">❌ ${escapeHtml(selectedColor.name)} Tam. ${escapeHtml(selectedSize)} esgotado</span>`;
          } else if (selectedComboStockQty <= 3) {
            stockBadgeHtml = `<span class="product-stock-pill low-stock">🔥 ${selectedComboStockQty} un. • ${escapeHtml(selectedColor.name)} • Tam. ${escapeHtml(selectedSize)}</span>`;
          } else {
            stockBadgeHtml = `<span class="product-stock-pill in-stock">📦 ${selectedComboStockQty} un. • ${escapeHtml(selectedColor.name)} • Tam. ${escapeHtml(selectedSize)}</span>`;
          }
        } else if (perColorStock && selectedColor) {
          if (selectedColorStockQty <= 0) {
            stockBadgeHtml = `<span class="product-stock-pill out-of-stock">❌ Cor ${escapeHtml(selectedColor.name)} esgotada (${totalStockQty} em outras cores)</span>`;
          } else if (selectedColorStockQty <= 3) {
            stockBadgeHtml = `<span class="product-stock-pill low-stock">🔥 ${selectedColorStockQty} un. em ${escapeHtml(selectedColor.name)} (${totalStockQty} no total)</span>`;
          } else {
            stockBadgeHtml = `<span class="product-stock-pill in-stock">📦 ${selectedColorStockQty} un. em ${escapeHtml(selectedColor.name)} (${totalStockQty} no total)</span>`;
          }
        } else if (totalStockQty <= 3) {
          stockBadgeHtml = `<span class="product-stock-pill low-stock">🔥 Últimas ${totalStockQty} ${totalStockQty === 1 ? 'unidade' : 'unidades'} em estoque!</span>`;
        } else {
          stockBadgeHtml = `<span class="product-stock-pill in-stock">📦 ${totalStockQty} unidades em estoque</span>`;
        }
      }

      return `
        <article class="product-card animate-fade-in ${isOutOfStock ? 'is-out-of-stock' : ''}" data-product-id="${product.id}">
          <div class="product-media" onclick="App.openProductDetail('${product.id}')" style="cursor: pointer;" title="Clique para ver fotos, cores e detalhes">
            <img src="${escapeHtml(currentImgUrl)}" alt="${escapeHtml(product.name)}" loading="lazy" />
            <span class="product-category-pill">${categoryLabel}</span>
            ${images.length > 1 ? `
              <span class="product-photos-badge">📷 ${images.length} fotos</span>
              <div class="gallery-dots" role="tablist" aria-label="Fotos do produto">
                ${images.map((_, idx) => `
                  <button
                    type="button"
                    class="gallery-dot ${idx === currentImgIdx ? 'active' : ''}"
                    onclick="event.stopPropagation(); App.changeProductImage('${product.id}', ${idx})"
                    aria-label="Foto ${idx + 1}"
                  ></button>
                `).join('')}
              </div>
            ` : ''}
          </div>

          <div class="product-body">
            <h3 class="product-title" onclick="App.openProductDetail('${product.id}')" style="cursor: pointer;">${escapeHtml(product.name)}</h3>
            ${stockBadgeHtml}
            ${product.description ? `<p class="product-desc" onclick="App.openProductDetail('${product.id}')" style="cursor: pointer;">${escapeHtml(product.description)}</p>` : ''}
            ${formattedPrice ? `
              <div class="product-price-block" onclick="App.openProductDetail('${product.id}')" style="cursor: pointer;">
                <div class="product-price-tag">${formattedPrice}</div>
                <div class="product-price-note">💬 Clique no produto para ver detalhes e fotos</div>
              </div>
            ` : ''}

            ${colors.length > 0 ? `
              <span class="sizes-label">Cor: <strong style="color: var(--label-primary);">${escapeHtml(selectedColor ? selectedColor.name : colors[0].name)}</strong></span>
              <div class="card-colors-row" role="radiogroup" aria-label="Escolha a cor">
                ${colors.map((col, colIdx) => {
                  const cQty = perColorStock ? getColorStockQty(col) : null;
                  const cOut = perColorStock && cQty <= 0;
                  return `
                    <button
                      type="button"
                      class="card-color-btn ${selectedColor && selectedColor.name === col.name ? 'selected' : ''} ${cOut ? 'out-of-stock' : ''}"
                      onclick="App.selectColor('${product.id}', ${colIdx}, false)"
                      aria-pressed="${selectedColor && selectedColor.name === col.name}"
                      ${isOutOfStock || cOut ? 'disabled' : ''}
                    >
                      <span class="color-swatch-dot is-sm" style="${getColorDotStyle(col.hex)}"></span>
                      <span>${escapeHtml(col.name)}</span>
                      ${perColorStock ? `<span class="color-qty-tag">${cOut ? '0' : `${cQty} un.`}</span>` : ''}
                    </button>
                  `;
                }).join('')}
              </div>
            ` : ''}

            <span class="sizes-label">${sizePromptLabel}</span>
            <div class="sizes-selector" role="radiogroup" aria-label="${sizePromptLabel}">
              ${sizes.map(size => {
                const szQty = hasSizeStocks ? getColorSizeStockQty(selectedColor, size) : null;
                const szOut = hasSizeStocks && szQty <= 0;
                return `
                  <button
                    type="button"
                    class="size-chip ${selectedSize === size ? 'selected' : ''} ${szOut ? 'out-of-stock' : ''}"
                    onclick="App.selectSize('${product.id}', '${escapeHtml(size)}')"
                    aria-pressed="${selectedSize === size}"
                    ${isOutOfStock || szOut ? 'disabled' : ''}
                  >
                    ${escapeHtml(size)}${hasSizeStocks ? `<span class="size-qty-sub">(${szQty})</span>` : ''}
                  </button>
                `;
              }).join('')}
            </div>

            <div class="product-actions">
              ${isOutOfStock || isSelectedComboOut ? `
                <button type="button" class="hig-btn hig-btn-ghost hig-btn-sm w-full" disabled>
                  ❌ ${isOutOfStock ? 'Produto Esgotado' : 'Combinação Esgotada'}
                </button>
              ` : `
                ${state.settings.allow_multiple_items ? `
                  <button
                    type="button"
                    class="hig-btn hig-btn-secondary hig-btn-sm"
                    style="flex: 1;"
                    onclick="App.addToBag('${product.id}', false)"
                  >
                    + Carrinho
                  </button>
                ` : ''}
                <button
                  type="button"
                  class="hig-btn hig-btn-primary hig-btn-sm"
                  style="flex: 1.35;"
                  onclick="App.addToBag('${product.id}', true)"
                >
                  Pedir no WhatsApp →
                </button>
              `}
            </div>
          </div>
        </article>
      `;
    }).join('');

    const gridClass = state.settings.grid_columns && state.settings.grid_columns !== 'auto'
      ? `cols-${state.settings.grid_columns}`
      : '';
    container.innerHTML = `<div class="products-grid ${gridClass}">${cardsHtml}</div>`;
  }

  const lastClickTrackMap = {};

  function trackProductInteraction(productId) {
    const product = state.products.find(p => p.id === productId);
    if (!product) return;
    const now = Date.now();
    if (lastClickTrackMap[productId] && now - lastClickTrackMap[productId] < 1200) {
      return; // Evita contagem duplicada em cliques múltiplos instantâneos
    }
    lastClickTrackMap[productId] = now;
    window.SupabaseService.recordProductClick(product).catch(() => {});
  }

  function selectSize(productId, size, fromModal = false) {
    const product = state.products.find(p => p.id === productId);
    if (product) {
      const selectedColor = resolveSelectedColorForProduct(product);
      if (selectedColor && colorUsesSizeStocks(selectedColor) && getColorSizeStockQty(selectedColor, size) <= 0) {
        showToast(`O tamanho ${size} está esgotado na cor "${selectedColor.name}".`);
        return;
      }
    }
    state.selectedSizes[productId] = size;
    trackProductInteraction(productId);
    renderCatalog();
    if (fromModal && state.detailProductId === productId) {
      renderProductDetailModal();
    }
  }

  function selectColor(productId, colorIndexOrName, fromModal = false) {
    const product = state.products.find(p => p.id === productId);
    if (!product || !Array.isArray(product.colors)) return;
    const validColors = product.colors.filter(c => c && c.name);
    const found = typeof colorIndexOrName === 'number'
      ? validColors[colorIndexOrName]
      : validColors.find(c => c.name === colorIndexOrName);
    if (!found) return;
    if (productUsesPerColorStock(product) && getColorStockQty(found) <= 0) {
      showToast(`A cor "${found.name}" está esgotada no momento.`);
      return;
    }
    state.selectedColors[productId] = found;
    // Ao trocar de cor, garante que o tamanho selecionado tenha estoque na nova cor
    const catMeta = getCategoryMeta(product.category);
    const sizes = Array.isArray(product.sizes) && product.sizes.length > 0
      ? product.sizes
      : (catMeta.defaultSizes && catMeta.defaultSizes.length > 0 ? catMeta.defaultSizes : ['Único']);
    resolveSelectedSizeForProduct(product, found, sizes);
    trackProductInteraction(productId);
    renderCatalog();
    if (fromModal && state.detailProductId === productId) {
      renderProductDetailModal();
    }
  }

  function changeProductImage(productId, imageIndex) {
    state.activeImageIndex[productId] = imageIndex;
    trackProductInteraction(productId);
    renderCatalog();
  }

  /**
   * ==========================================================================
   * MODAL SOBREPOSTO DE DETALHES DO PRODUTO (CARROSSEL HORIZONTAL + CORES + TAMANHOS)
   * ==========================================================================
   */
  let detailTouchStartX = 0;
  let detailTouchStartY = 0;

  function openProductDetail(productId) {
    const product = state.products.find(p => p.id === productId);
    if (!product) return;
    state.detailProductId = productId;
    state.detailImageIndex = state.activeImageIndex[productId] || 0;
    trackProductInteraction(productId);
    renderProductDetailModal();
    openModal('product-detail-modal');
  }

  function closeProductDetail() {
    state.detailProductId = null;
    closeModal('product-detail-modal');
  }

  function renderProductDetailModal() {
    const container = document.getElementById('product-detail-body');
    if (!container || !state.detailProductId) return;

    const product = state.products.find(p => p.id === state.detailProductId);
    if (!product) {
      closeProductDetail();
      return;
    }

    const images = Array.isArray(product.images) && product.images.length > 0
      ? product.images
      : ['https://images.unsplash.com/photo-1523381210434-271e8be1f52b?auto=format&fit=crop&w=800&q=80'];
    const imgIdx = Math.max(0, Math.min(state.detailImageIndex || 0, images.length - 1));
    state.detailImageIndex = imgIdx;

    const catMeta = getCategoryMeta(product.category);
    const sizes = Array.isArray(product.sizes) && product.sizes.length > 0
      ? product.sizes
      : (catMeta.defaultSizes && catMeta.defaultSizes.length > 0 ? catMeta.defaultSizes : ['Único']);
    const colors = Array.isArray(product.colors) ? product.colors.filter(c => c && c.name) : [];
    const perColorStock = productUsesPerColorStock(product);
    const selectedColor = resolveSelectedColorForProduct(product);
    const selectedSize = resolveSelectedSizeForProduct(product, selectedColor, sizes);
    const hasSizeStocks = Boolean(selectedColor && colorUsesSizeStocks(selectedColor));

    const formattedPrice = state.settings.show_prices ? formatCurrency(product.price) : null;
    const hasStockField = perColorStock || (typeof product.stock === 'number' && !isNaN(product.stock));
    const totalStockQty = getEffectiveTotalStock(product);
    const selectedColorStockQty = perColorStock && selectedColor ? getColorStockQty(selectedColor) : totalStockQty;
    const selectedComboStockQty = hasSizeStocks ? getColorSizeStockQty(selectedColor, selectedSize) : selectedColorStockQty;
    const isOutOfStock = hasStockField && totalStockQty <= 0;
    const isSelectedComboOut = perColorStock && selectedColor && selectedComboStockQty <= 0;

    let stockBadgeHtml = '';
    if (hasStockField) {
      if (totalStockQty <= 0) {
        stockBadgeHtml = `<span class="product-stock-pill out-of-stock" style="align-self: flex-start;">❌ Esgotado (0 disponíveis)</span>`;
      } else if (hasSizeStocks && selectedColor) {
        if (selectedComboStockQty <= 0) {
          stockBadgeHtml = `<span class="product-stock-pill out-of-stock" style="align-self: flex-start;">❌ ${escapeHtml(selectedColor.name)} Tam. ${escapeHtml(selectedSize)} esgotado</span>`;
        } else if (selectedComboStockQty <= 3) {
          stockBadgeHtml = `<span class="product-stock-pill low-stock" style="align-self: flex-start;">🔥 Restam ${selectedComboStockQty} ${selectedComboStockQty === 1 ? 'unidade' : 'unidades'} em ${escapeHtml(selectedColor.name)} • Tam. ${escapeHtml(selectedSize)} (${totalStockQty} no total)</span>`;
        } else {
          stockBadgeHtml = `<span class="product-stock-pill in-stock" style="align-self: flex-start;">📦 ${selectedComboStockQty} unidades em ${escapeHtml(selectedColor.name)} • Tam. ${escapeHtml(selectedSize)} (${totalStockQty} no total)</span>`;
        }
      } else if (perColorStock && selectedColor) {
        if (selectedColorStockQty <= 0) {
          stockBadgeHtml = `<span class="product-stock-pill out-of-stock" style="align-self: flex-start;">❌ Cor ${escapeHtml(selectedColor.name)} esgotada (${totalStockQty} disponíveis em outras cores)</span>`;
        } else if (selectedColorStockQty <= 3) {
          stockBadgeHtml = `<span class="product-stock-pill low-stock" style="align-self: flex-start;">🔥 Restam ${selectedColorStockQty} ${selectedColorStockQty === 1 ? 'unidade' : 'unidades'} na cor ${escapeHtml(selectedColor.name)} (${totalStockQty} no total)</span>`;
        } else {
          stockBadgeHtml = `<span class="product-stock-pill in-stock" style="align-self: flex-start;">📦 ${selectedColorStockQty} unidades na cor ${escapeHtml(selectedColor.name)} (${totalStockQty} no total)</span>`;
        }
      } else if (totalStockQty <= 3) {
        stockBadgeHtml = `<span class="product-stock-pill low-stock" style="align-self: flex-start;">🔥 Últimas ${totalStockQty} ${totalStockQty === 1 ? 'unidade' : 'unidades'} em estoque!</span>`;
      } else {
        stockBadgeHtml = `<span class="product-stock-pill in-stock" style="align-self: flex-start;">📦 ${totalStockQty} unidades em estoque</span>`;
      }
    }

    container.innerHTML = `
      <button type="button" class="pd-close-btn" onclick="App.closeProductDetail()" aria-label="Fechar janela do produto">
        ✕
      </button>

      <div class="pd-layout">
        <!-- Coluna Esquerda: Carrossel de Fotos Deslizável -->
        <div class="pd-gallery-col">
          <div
            class="pd-carousel-stage"
            ontouchstart="App.handleDetailTouchStart(event)"
            ontouchend="App.handleDetailTouchEnd(event)"
          >
            <div class="pd-carousel-track" id="pd-carousel-track" style="transform: translateX(-${imgIdx * 100}%);">
              ${images.map((src, i) => `
                <div class="pd-carousel-slide">
                  <img src="${escapeHtml(src)}" alt="${escapeHtml(product.name)} - Foto ${i + 1}" />
                </div>
              `).join('')}
            </div>

            ${images.length > 1 ? `
              <button type="button" class="pd-nav-btn pd-nav-prev" onclick="App.stepDetailImage(-1)" aria-label="Foto anterior">‹</button>
              <button type="button" class="pd-nav-btn pd-nav-next" onclick="App.stepDetailImage(1)" aria-label="Próxima foto">›</button>
              <span class="pd-swipe-hint">⇄ Deslize ou use as setas</span>
              <span class="pd-counter-pill" id="pd-counter-pill">${imgIdx + 1} / ${images.length}</span>
            ` : ''}
          </div>

          ${images.length > 1 ? `
            <div class="pd-thumbs" id="pd-thumbs" role="tablist" aria-label="Miniaturas das fotos">
              ${images.map((src, i) => `
                <button
                  type="button"
                  class="pd-thumb-btn ${i === imgIdx ? 'active' : ''}"
                  onclick="App.goToDetailImage(${i})"
                  aria-label="Ver foto ${i + 1}"
                >
                  <img src="${escapeHtml(src)}" alt="" />
                </button>
              `).join('')}
            </div>
          ` : ''}
        </div>

        <!-- Coluna Direita: Informações, Cor, Tamanho e Botões -->
        <div class="pd-info-col">
          <span class="pd-category-tag">${escapeHtml(catMeta.icon || '🏷️')} ${escapeHtml(catMeta.name)}</span>
          <h2 class="pd-title">${escapeHtml(product.name)}</h2>
          ${stockBadgeHtml}
          ${formattedPrice ? `<div class="pd-price">${formattedPrice}</div>` : ''}
          ${product.description ? `<p class="pd-desc">${escapeHtml(product.description)}</p>` : ''}

          <!-- Escolha de Cor (no mesmo estilo de Tamanho, com quantidade por cor) -->
          ${colors.length > 0 ? `
            <div class="pd-option-block">
              <div class="pd-option-label">
                <span>🎨 Escolha a Cor:</span>
                <span class="pd-selected-val">
                  ${escapeHtml(selectedColor ? selectedColor.name : colors[0].name)}${perColorStock && selectedColor ? ` (${selectedColorStockQty} ${selectedColorStockQty === 1 ? 'disponível' : 'disponíveis'})` : ''}
                </span>
              </div>
              <div class="colors-selector" role="radiogroup" aria-label="Escolha a cor">
                ${colors.map((col, colIdx) => {
                  const cQty = perColorStock ? getColorStockQty(col) : null;
                  const cOut = perColorStock && cQty <= 0;
                  return `
                    <button
                      type="button"
                      class="color-chip ${selectedColor && selectedColor.name === col.name ? 'selected' : ''} ${cOut ? 'out-of-stock' : ''}"
                      onclick="App.selectColor('${product.id}', ${colIdx}, true)"
                      aria-pressed="${selectedColor && selectedColor.name === col.name}"
                      ${isOutOfStock || cOut ? 'disabled' : ''}
                    >
                      <span class="color-swatch-dot" style="${getColorDotStyle(col.hex)}"></span>
                      <span>${escapeHtml(col.name)}</span>
                      ${perColorStock ? `<span class="color-qty-tag">${cOut ? 'Esgotada' : `${cQty} un.`}</span>` : ''}
                    </button>
                  `;
                }).join('')}
              </div>
            </div>
          ` : ''}

          <!-- Escolha de Tamanho / Numeração (com quantidade por tamanho na cor selecionada) -->
          <div class="pd-option-block">
            <div class="pd-option-label">
              <span>📏 Escolha (${escapeHtml(catMeta.sizeLabel || 'Tamanho')}):</span>
              <span class="pd-selected-val">
                ${escapeHtml(selectedSize)}${hasSizeStocks ? ` (${selectedComboStockQty} ${selectedComboStockQty === 1 ? 'disponível' : 'disponíveis'})` : ''}
              </span>
            </div>
            <div class="sizes-selector" role="radiogroup" aria-label="Escolha o tamanho">
              ${sizes.map(size => {
                const szQty = hasSizeStocks ? getColorSizeStockQty(selectedColor, size) : null;
                const szOut = hasSizeStocks && szQty <= 0;
                return `
                  <button
                    type="button"
                    class="size-chip ${selectedSize === size ? 'selected' : ''} ${szOut ? 'out-of-stock' : ''}"
                    onclick="App.selectSize('${product.id}', '${escapeHtml(size)}', true)"
                    aria-pressed="${selectedSize === size}"
                    ${isOutOfStock || szOut ? 'disabled' : ''}
                  >
                    ${escapeHtml(size)}${hasSizeStocks ? `<span class="size-qty-sub">(${szQty})</span>` : ''}
                  </button>
                `;
              }).join('')}
            </div>
          </div>

          <!-- Botões de Ação: Carrinho ou Direto pro WhatsApp -->
          <div class="pd-actions">
            ${isOutOfStock || isSelectedComboOut ? `
              <button type="button" class="hig-btn hig-btn-ghost" disabled>
                ❌ ${isOutOfStock ? 'Produto Esgotado no Momento' : 'Tamanho/Cor Esgotado — Escolha Outra Opção'}
              </button>
            ` : `
              ${state.settings.allow_multiple_items ? `
                <button type="button" class="hig-btn hig-btn-secondary" onclick="App.addToBagFromModal('${product.id}', false)">
                  🛒 Adicionar ao Carrinho
                </button>
              ` : ''}
              <button type="button" class="hig-btn hig-btn-whatsapp" onclick="App.addToBagFromModal('${product.id}', true)">
                💬 Enviar Direto para o WhatsApp →
              </button>
            `}
          </div>
        </div>
      </div>
    `;
  }

  function goToDetailImage(index) {
    const product = state.products.find(p => p.id === state.detailProductId);
    if (!product) return;
    const images = Array.isArray(product.images) && product.images.length > 0 ? product.images : [];
    if (images.length <= 1) return;

    const total = images.length;
    const nextIdx = ((index % total) + total) % total;
    state.detailImageIndex = nextIdx;
    state.activeImageIndex[product.id] = nextIdx;

    const track = document.getElementById('pd-carousel-track');
    if (track) {
      track.style.transform = `translateX(-${nextIdx * 100}%)`;
    }
    const counter = document.getElementById('pd-counter-pill');
    if (counter) {
      counter.textContent = `${nextIdx + 1} / ${total}`;
    }
    document.querySelectorAll('#pd-thumbs .pd-thumb-btn').forEach((btn, i) => {
      btn.classList.toggle('active', i === nextIdx);
    });
  }

  function stepDetailImage(delta) {
    goToDetailImage((state.detailImageIndex || 0) + delta);
  }

  function handleDetailTouchStart(event) {
    if (!event.touches || event.touches.length === 0) return;
    detailTouchStartX = event.touches[0].clientX;
    detailTouchStartY = event.touches[0].clientY;
  }

  function handleDetailTouchEnd(event) {
    if (!event.changedTouches || event.changedTouches.length === 0) return;
    const dx = event.changedTouches[0].clientX - detailTouchStartX;
    const dy = event.changedTouches[0].clientY - detailTouchStartY;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) {
      stepDetailImage(dx < 0 ? 1 : -1);
    }
  }

  function addToBagFromModal(productId, goDirectWhatsapp = false) {
    if (goDirectWhatsapp) {
      closeProductDetail();
      addToBag(productId, true);
    } else {
      addToBag(productId, false);
    }
  }

  function setCategory(category, scrollToShelf = false) {
    state.activeCategory = category;
    renderCategoryTabs();
    renderCatalog();
    if (scrollToShelf) {
      const shelf = document.getElementById('vitrine-produtos');
      if (shelf) shelf.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function addToBag(productId, openCheckinImmediately = false) {
    const product = state.products.find(p => p.id === productId);
    if (!product) return;

    trackProductInteraction(productId);

    const catMeta = getCategoryMeta(product.category);
    const sizes = Array.isArray(product.sizes) && product.sizes.length > 0
      ? product.sizes
      : (catMeta.defaultSizes && catMeta.defaultSizes.length > 0 ? catMeta.defaultSizes : ['Único']);
    const perColorStock = productUsesPerColorStock(product);
    const chosenColor = resolveSelectedColorForProduct(product);
    const chosenSize = resolveSelectedSizeForProduct(product, chosenColor, sizes);
    const hasSizeStocks = Boolean(chosenColor && colorUsesSizeStocks(chosenColor));
    const maxStock = getMaxStockForSelection(product, chosenColor, chosenSize);

    if (maxStock <= 0) {
      showToast(
        hasSizeStocks && chosenColor
          ? `A cor "${chosenColor.name}" no tamanho ${chosenSize} está esgotada no momento.`
          : (perColorStock && chosenColor
              ? `A cor "${chosenColor.name}" está esgotada no momento.`
              : 'Este produto está esgotado no momento.')
      );
      return;
    }

    if (!state.settings.allow_multiple_items) {
      state.bag = [{ product, size: chosenSize, color: chosenColor, qty: 1 }];
    } else {
      const chosenColorName = chosenColor ? chosenColor.name : '';
      const totalInBagForSelection = state.bag
        .filter(item => {
          if (item.product.id !== productId) return false;
          if (hasSizeStocks) {
            return ((item.color && item.color.name) || '').toLowerCase() === chosenColorName.toLowerCase() && item.size === chosenSize;
          }
          if (perColorStock) {
            return ((item.color && item.color.name) || '').toLowerCase() === chosenColorName.toLowerCase();
          }
          return true;
        })
        .reduce((acc, item) => acc + item.qty, 0);

      if (totalInBagForSelection >= maxStock) {
        if (openCheckinImmediately && totalInBagForSelection > 0) {
          openPreCheckinModal();
        } else {
          const suffix = hasSizeStocks && chosenColor
            ? ` na cor ${chosenColor.name} (Tam: ${chosenSize})`
            : (perColorStock && chosenColor ? ` na cor ${chosenColor.name}` : ' deste item');
          showToast(`Limite de estoque atingido: temos ${maxStock} ${maxStock === 1 ? 'unidade disponível' : 'unidades disponíveis'}${suffix}.`);
        }
        return;
      }

      const existingIndex = state.bag.findIndex(item =>
        item.product.id === productId &&
        item.size === chosenSize &&
        ((item.color && item.color.name) || '') === chosenColorName
      );
      if (existingIndex > -1) {
        state.bag[existingIndex].qty += 1;
      } else {
        state.bag.push({ product, size: chosenSize, color: chosenColor, qty: 1 });
      }
    }

    saveBagToStorage();
    renderBagBar();

    if (openCheckinImmediately) {
      openPreCheckinModal();
    } else {
      const colorPart = chosenColor ? ` • Cor: ${chosenColor.name}` : '';
      showToast(`"${product.name}" (Tam: ${chosenSize}${colorPart}) adicionado ao carrinho!`);
    }
  }

  function adjustBagItemQty(index, delta) {
    const item = state.bag[index];
    if (!item) return;

    if (delta < 0) {
      if (item.qty <= 1) {
        removeFromBag(index);
        return;
      }
      item.qty -= 1;
    } else {
      const liveProd = state.products.find(p => p.id === item.product.id) || item.product;
      const perColorStock = productUsesPerColorStock(liveProd);
      const itemColorName = (item.color && item.color.name) || '';
      const liveColor = perColorStock && Array.isArray(liveProd.colors)
        ? liveProd.colors.find(c => c && c.name && c.name.toLowerCase() === itemColorName.toLowerCase())
        : null;
      const hasSizeStocks = Boolean(liveColor && colorUsesSizeStocks(liveColor));
      const maxStock = getMaxStockForSelection(liveProd, item.color, item.size);

      const totalInBag = state.bag
        .filter(i => {
          if (i.product.id !== item.product.id) return false;
          if (hasSizeStocks) {
            return ((i.color && i.color.name) || '').toLowerCase() === itemColorName.toLowerCase() && i.size === item.size;
          }
          if (perColorStock) {
            return ((i.color && i.color.name) || '').toLowerCase() === itemColorName.toLowerCase();
          }
          return true;
        })
        .reduce((acc, i) => acc + i.qty, 0);

      if (totalInBag >= maxStock) {
        const suffix = hasSizeStocks && itemColorName
          ? ` na cor ${itemColorName} (Tam: ${item.size})`
          : (perColorStock && itemColorName ? ` na cor ${itemColorName}` : '');
        showToast(`Limite de estoque atingido (${maxStock} disponíveis${suffix}).`);
        return;
      }
      item.qty += 1;
    }

    saveBagToStorage();
    renderBagBar();
    renderPreCheckinItems();
  }

  function removeFromBag(index) {
    state.bag.splice(index, 1);
    saveBagToStorage();
    renderBagBar();
    renderPreCheckinItems();
    if (state.bag.length === 0) {
      closeModal('pre-checkin-modal');
    }
  }

  /**
   * Barra Flutuante Liquid Glass para o Comprador finalizar os itens selecionados
   */
  function renderBagBar() {
    const bar = document.getElementById('floating-bag-bar');
    const headerBadge = document.getElementById('header-bag-count');
    const totalItems = state.bag.reduce((acc, item) => acc + item.qty, 0);

    if (headerBadge) {
      headerBadge.textContent = String(totalItems);
      headerBadge.classList.toggle('hidden', totalItems === 0);
    }

    if (!bar) return;

    if (totalItems === 0) {
      bar.classList.add('hidden');
      return;
    }

    let totalValue = 0;
    let hasAllPrices = true;
    state.bag.forEach(item => {
      if (item.product.price !== null && item.product.price !== '') {
        totalValue += Number(item.product.price) * item.qty;
      } else {
        hasAllPrices = false;
      }
    });

    const priceText = (state.settings.show_prices && totalValue > 0)
      ? ` • ${formatCurrency(totalValue)}${!hasAllPrices ? '+' : ''}`
      : '';

    bar.classList.remove('hidden');
    bar.innerHTML = `
      <div>
        <div class="text-footnote font-semibold">🛍️ ${totalItems} ${totalItems === 1 ? 'item separado' : 'itens separados'}${priceText}</div>
        <div class="text-caption2 text-secondary">Confirme seus dados para enviar ao WhatsApp</div>
      </div>
      <div class="flex gap-2">
        <button type="button" class="hig-btn hig-btn-whatsapp hig-btn-sm" onclick="App.openPreCheckinModal()">
          Finalizar no WhatsApp →
        </button>
      </div>
    `;
  }

  /**
   * ==========================================================================
   * PRÉ-CHECK-IN DO COMPRADOR (DADOS + PAGAMENTO + TROCO + TOTAL -> WHATSAPP)
   * ==========================================================================
   */
  function calculateBagTotals() {
    let totalQty = 0;
    let totalValue = 0;
    let hasAllPrices = true;
    let unpricedCount = 0;

    state.bag.forEach(item => {
      totalQty += item.qty;
      const p = item.product.price;
      if (p !== null && p !== undefined && p !== '' && !isNaN(Number(p)) && Number(p) > 0) {
        totalValue += Number(p) * item.qty;
      } else {
        hasAllPrices = false;
        unpricedCount += item.qty;
      }
    });

    let totalLabel = 'Sob consulta';
    if (totalValue > 0 && hasAllPrices) {
      totalLabel = formatCurrency(totalValue);
    } else if (totalValue > 0 && !hasAllPrices) {
      totalLabel = `${formatCurrency(totalValue)} (+ ${unpricedCount} ${unpricedCount === 1 ? 'item' : 'itens'} sob consulta)`;
    }

    return { totalQty, totalValue, hasAllPrices, unpricedCount, totalLabel };
  }

  function resetPreCheckinPaymentUI() {
    const payInput = document.getElementById('checkin-payment-method');
    const needInput = document.getElementById('checkin-needs-change');
    const amountInput = document.getElementById('checkin-change-amount');
    const cashBox = document.getElementById('checkin-cash-change-box');
    const amountWrap = document.getElementById('checkin-change-amount-wrap');
    const preview = document.getElementById('checkin-change-preview');

    if (payInput) payInput.value = '';
    if (needInput) needInput.value = '';
    if (amountInput) amountInput.value = '';
    if (preview) preview.innerHTML = '';
    if (cashBox) cashBox.classList.add('hidden');
    if (amountWrap) amountWrap.classList.add('hidden');

    document.querySelectorAll('.payment-option-btn').forEach(btn => {
      btn.classList.remove('selected');
      btn.setAttribute('aria-pressed', 'false');
    });
    document.querySelectorAll('.change-choice-btn').forEach(btn => {
      btn.classList.remove('selected');
      btn.setAttribute('aria-pressed', 'false');
    });
  }

  function selectPaymentMethod(method) {
    const payInput = document.getElementById('checkin-payment-method');
    if (payInput) payInput.value = method;

    document.querySelectorAll('.payment-option-btn').forEach(btn => {
      const isSelected = btn.getAttribute('data-payment') === method;
      btn.classList.toggle('selected', isSelected);
      btn.setAttribute('aria-pressed', String(isSelected));
    });

    const cashBox = document.getElementById('checkin-cash-change-box');
    const amountWrap = document.getElementById('checkin-change-amount-wrap');
    const needInput = document.getElementById('checkin-needs-change');
    const amountInput = document.getElementById('checkin-change-amount');
    const preview = document.getElementById('checkin-change-preview');

    if (method === 'Dinheiro') {
      if (cashBox) cashBox.classList.remove('hidden');
    } else {
      if (cashBox) cashBox.classList.add('hidden');
      if (amountWrap) amountWrap.classList.add('hidden');
      if (needInput) needInput.value = '';
      if (amountInput) amountInput.value = '';
      if (preview) preview.innerHTML = '';
      document.querySelectorAll('.change-choice-btn').forEach(btn => {
        btn.classList.remove('selected');
        btn.setAttribute('aria-pressed', 'false');
      });
    }
  }

  function selectCashChangeNeed(choice) {
    const needInput = document.getElementById('checkin-needs-change');
    if (needInput) needInput.value = choice;

    document.querySelectorAll('.change-choice-btn').forEach(btn => {
      const isSelected = btn.getAttribute('data-change') === choice;
      btn.classList.toggle('selected', isSelected);
      btn.setAttribute('aria-pressed', String(isSelected));
    });

    const amountWrap = document.getElementById('checkin-change-amount-wrap');
    const amountInput = document.getElementById('checkin-change-amount');
    const preview = document.getElementById('checkin-change-preview');

    if (choice === 'sim') {
      if (amountWrap) amountWrap.classList.remove('hidden');
      if (amountInput) setTimeout(() => amountInput.focus(), 60);
      updateCashChangePreview();
    } else {
      if (amountWrap) amountWrap.classList.add('hidden');
      if (amountInput) amountInput.value = '';
      if (preview) preview.innerHTML = '';
    }
  }

  function updateCashChangePreview() {
    const amountInput = document.getElementById('checkin-change-amount');
    const preview = document.getElementById('checkin-change-preview');
    if (!amountInput || !preview) return;

    const raw = String(amountInput.value || '').replace(',', '.').trim();
    const val = Number(raw);
    if (!raw || isNaN(val) || val <= 0) {
      preview.innerHTML = '';
      return;
    }

    const totals = calculateBagTotals();
    if (totals.totalValue > 0) {
      if (val < totals.totalValue) {
        preview.innerHTML = `<span style="color: var(--system-red); font-weight: 700;">⚠️ O valor informado (${formatCurrency(val)}) é menor que o total da compra (${formatCurrency(totals.totalValue)}).</span>`;
      } else if (val === totals.totalValue) {
        preview.innerHTML = `<span style="color: var(--system-green); font-weight: 700;">✅ Valor exato — sem necessidade de troco.</span>`;
      } else {
        preview.innerHTML = `<span style="color: var(--system-green); font-weight: 700;">💵 Troco estimado a devolver: ${formatCurrency(val - totals.totalValue)}</span>`;
      }
    } else {
      preview.innerHTML = `<span class="text-secondary">💵 Troco solicitado para <strong>${formatCurrency(val)}</strong>.</span>`;
    }
  }

  async function openPreCheckinModal() {
    if (state.bag.length === 0) {
      showToast('Selecione pelo menos um produto na vitrine primeiro.');
      return;
    }

    const formView = document.getElementById('checkin-form-view');
    const successView = document.getElementById('checkin-success-view');
    const submitBtn = document.getElementById('checkin-submit-btn');
    if (formView) formView.classList.remove('hidden');
    if (successView) {
      successView.classList.add('hidden');
      successView.innerHTML = '';
    }
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.innerHTML = '<span>💬 Enviar Pedido para o WhatsApp Agora</span>';
    }

    isSubmittingOrder = false;
    resetPreCheckinPaymentUI();
    renderPreCheckinItems();

    try {
      const savedProfile = await window.CryptoEngine.getSecureStorage(SAVED_CHECKIN_USER_KEY, null);
      if (savedProfile) {
        const nameEl = document.getElementById('checkin-name');
        const phoneEl = document.getElementById('checkin-phone');
        const addrEl = document.getElementById('checkin-address');
        if (nameEl) nameEl.value = savedProfile.name || '';
        if (phoneEl) phoneEl.value = savedProfile.phone || '';
        if (addrEl) addrEl.value = savedProfile.address || '';
      }
    } catch {
      // Modo privado / storage indisponível: usuário preenche normalmente
    }

    openModal('pre-checkin-modal');
  }

  function renderPreCheckinItems() {
    const listContainer = document.getElementById('checkin-selected-items');
    if (!listContainer) return;

    listContainer.innerHTML = state.bag.map((item, idx) => {
      const priceStr = (item.product.price !== null && item.product.price !== undefined && item.product.price !== '' && !isNaN(Number(item.product.price)))
        ? ` • ${formatCurrency(Number(item.product.price) * item.qty)}`
        : '';
      const catMeta = getCategoryMeta(item.product.category);
      const sizeLabel = catMeta.sizeLabel || 'Tamanho';
      const colorHtml = item.color && item.color.name
        ? ` • Cor: <span class="color-swatch-dot is-sm" style="${getColorDotStyle(item.color.hex)} vertical-align: middle; margin-right: 3px;"></span><strong>${escapeHtml(item.color.name)}</strong>`
        : '';

      return `
        <div class="flex items-center justify-between gap-2 p-3 bg-secondary rounded-lg" style="margin-bottom: 8px;">
          <div style="min-width: 0; flex: 1;">
            <div class="text-subhead font-semibold">${escapeHtml(item.product.name)}</div>
            <div class="text-caption1 text-secondary">${sizeLabel}: <strong>${escapeHtml(item.size)}</strong>${colorHtml}${priceStr}</div>
          </div>
          <div class="bag-item-qty-controls">
            <button type="button" class="bag-qty-btn" onclick="App.adjustBagItemQty(${idx}, -1)" aria-label="Diminuir quantidade">−</button>
            <span class="text-footnote font-bold" style="min-width: 18px; text-align: center;">${item.qty}</span>
            <button type="button" class="bag-qty-btn" onclick="App.adjustBagItemQty(${idx}, 1)" aria-label="Aumentar quantidade">+</button>
            <button type="button" class="hig-btn hig-btn-destructive hig-btn-sm" style="margin-left: 4px;" onclick="App.removeFromBag(${idx})" aria-label="Remover item">
              ✕
            </button>
          </div>
        </div>
      `;
    }).join('');

    const totalBox = document.getElementById('checkin-total-summary');
    if (totalBox) {
      const totals = calculateBagTotals();
      totalBox.innerHTML = `
        <div>
          <div class="checkin-total-label">💰 Valor Total da Compra</div>
          <div class="checkin-total-sub">${totals.totalQty} ${totals.totalQty === 1 ? 'item selecionado' : 'itens selecionados'}</div>
        </div>
        <div class="checkin-total-value">${escapeHtml(totals.totalLabel)}</div>
      `;
    }

    updateCashChangePreview();
  }

  async function handlePreCheckinSubmit(event) {
    event.preventDefault();
    if (isSubmittingOrder) return;

    if (state.bag.length === 0) {
      showToast('Seu carrinho está vazio. Selecione um produto primeiro.');
      return;
    }

    const name = window.CryptoEngine.sanitizeInput(document.getElementById('checkin-name').value);
    const phone = window.CryptoEngine.sanitizeInput(document.getElementById('checkin-phone').value);
    const address = window.CryptoEngine.sanitizeInput(document.getElementById('checkin-address').value);
    const paymentMethod = (document.getElementById('checkin-payment-method')?.value || '').trim();
    const needsChange = (document.getElementById('checkin-needs-change')?.value || '').trim();
    const changeAmountRaw = String(document.getElementById('checkin-change-amount')?.value || '').replace(',', '.').trim();
    const lgpdConsent = document.getElementById('checkin-lgpd-consent').checked;

    if (!name || !phone || !address) {
      showToast('Preencha seu Nome, Telefone e Endereço para continuar.');
      return;
    }

    const allowedPayments = ['Crédito', 'Débito', 'Dinheiro', 'Pix'];
    if (!allowedPayments.includes(paymentMethod)) {
      showToast('Selecione a forma de pagamento (Crédito, Débito, Dinheiro ou Pix).');
      const payGroup = document.getElementById('checkin-payment-group');
      if (payGroup) payGroup.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    const totals = calculateBagTotals();
    let cashChangeLine = '';

    if (paymentMethod === 'Dinheiro') {
      if (needsChange !== 'sim' && needsChange !== 'nao') {
        showToast('Informe se precisa de troco (Sim ou Não) para pagamento em Dinheiro.');
        const cashBox = document.getElementById('checkin-cash-change-box');
        if (cashBox) cashBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }

      if (needsChange === 'nao') {
        cashChangeLine = `• *Troco:* Não precisa de troco`;
      } else {
        const changeVal = Number(changeAmountRaw);
        if (!changeAmountRaw || isNaN(changeVal) || changeVal <= 0) {
          showToast('Informe para quanto precisa de troco (em R$).');
          const amountEl = document.getElementById('checkin-change-amount');
          if (amountEl) amountEl.focus();
          return;
        }
        if (totals.totalValue > 0 && changeVal < totals.totalValue) {
          showToast(`O valor para troco deve ser maior ou igual ao total da compra (${formatCurrency(totals.totalValue)}).`);
          const amountEl = document.getElementById('checkin-change-amount');
          if (amountEl) amountEl.focus();
          return;
        }
        const diffPart = totals.totalValue > 0 && changeVal > totals.totalValue
          ? ` (Troco a devolver: ${formatCurrency(changeVal - totals.totalValue)})`
          : '';
        cashChangeLine = `• *Troco:* Sim, troco para *${formatCurrency(changeVal)}*${diffPart}`;
      }
    }

    if (!lgpdConsent) {
      showToast('Marque a confirmação de proteção de dados (LGPD) para enviar.');
      return;
    }

    isSubmittingOrder = true;
    const submitBtn = document.getElementById('checkin-submit-btn');
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.innerHTML = '<span>⏳ Preparando seu pedido...</span>';
    }

    // 1. Gera protocolo criptográfico com fallback seguro (nunca trava ou falha no celular)
    let protocol = {
      shortCode: Date.now().toString(16).toUpperCase().slice(-8),
      fullHash: `fallback-${Date.now()}`
    };
    try {
      const generated = await withTimeout(
        window.CryptoEngine.generateOrderProtocol({
          itemsCount: state.bag.length,
          timestamp: Date.now()
        }),
        1500
      );
      if (generated && generated.shortCode) protocol = generated;
    } catch (err) {
      console.warn('[Checkout] Fallback de protocolo usado:', err);
    }

    // 2. Monta a mensagem completa do pedido antes de qualquer rede
    const orderedBagSnapshot = [...state.bag];
    const itemsLines = orderedBagSnapshot.map((item, i) => {
      const catMeta = getCategoryMeta(item.product.category);
      const catType = catMeta.sizeLabel || 'Tamanho';
      const colorPart = item.color && item.color.name
        ? ` | Cor: *${item.color.name}*`
        : '';
      const hasPrice = item.product.price !== null && item.product.price !== undefined && item.product.price !== '' && !isNaN(Number(item.product.price));
      const pricePart = hasPrice
        ? ` | Valor: ${formatCurrency(Number(item.product.price) * item.qty)}`
        : '';
      return `${i + 1}. *${item.product.name}* (${item.qty}x)\n   • ${catType}: *${item.size}*${colorPart}${pricePart}`;
    }).join('\n\n');

    const greeting = state.settings.whatsapp_greeting || `Olá! Gostaria de confirmar meu pedido na *${state.settings.store_name}*:`;

    const paymentLines = [`💳 *FORMA DE PAGAMENTO:* *${paymentMethod}*`];
    if (cashChangeLine) {
      paymentLines.push(cashChangeLine);
    }

    const fullMessageText = [
      greeting,
      ``,
      `🛍️ *ITENS ESCOLHIDOS:*`,
      itemsLines,
      ``,
      `💰 *VALOR TOTAL DA COMPRA:* *${totals.totalLabel}*`,
      ``,
      ...paymentLines,
      ``,
      `📋 *MEUS DADOS DE PRÉ-CHECK-IN:*`,
      `• *Nome:* ${name}`,
      `• *Telefone:* ${phone}`,
      `• *Endereço:* ${address}`,
      ``,
      `🔒 _Protocolo Criptográfico LGPD: #${protocol.shortCode}_`
    ].join('\n');

    const encodedMessage = encodeURIComponent(fullMessageText);
    const cleanTargetPhone = normalizeWhatsappPhone(state.settings.whatsapp_number);

    const whatsappUrl = cleanTargetPhone
      ? `https://wa.me/${cleanTargetPhone}?text=${encodedMessage}`
      : `https://api.whatsapp.com/send?text=${encodedMessage}`;

    lastOrderMessageText = fullMessageText;
    lastOrderWhatsappUrl = whatsappUrl;

    // 3. Registra consentimento LGPD, perfil local, baixa de estoque e métricas (em paralelo com timeout de 2.5s)
    try {
      const results = await withTimeout(
        Promise.allSettled([
          window.SupabaseService.recordLgpdConsent(protocol.fullHash, 'pre_checkin_whatsapp'),
          window.CryptoEngine.setSecureStorage(SAVED_CHECKIN_USER_KEY, { name, phone, address }),
          window.SupabaseService.decrementStockBatch(orderedBagSnapshot),
          window.SupabaseService.recordOrderMetrics(orderedBagSnapshot)
        ]),
        2500
      );

      if (Array.isArray(results) && results[2] && results[2].status === 'fulfilled' && Array.isArray(results[2].value)) {
        state.products = results[2].value;
      }
    } catch (err) {
      console.warn('[Checkout] Aviso ao sincronizar estoque/métricas:', err);
    }

    // 4. Atualiza carrinho/vitrine e mostra tela de confirmação com botão direto para o WhatsApp
    resetPreCheckinPaymentUI();
    state.bag = [];
    saveBagToStorage();
    renderBagBar();
    renderCatalog();

    const mobile = isMobileDevice();
    const formView = document.getElementById('checkin-form-view');
    const successView = document.getElementById('checkin-success-view');
    if (formView) formView.classList.add('hidden');
    if (successView) {
      successView.innerHTML = `
        <div class="checkin-success-icon" aria-hidden="true">✅</div>
        <div>
          <h3 class="text-title3" style="margin-bottom: 4px;">Pedido Pronto para o WhatsApp!</h3>
          <p class="text-subhead text-secondary">
            Total: <strong>${escapeHtml(totals.totalLabel)}</strong> • Pagamento: <strong>${escapeHtml(paymentMethod)}</strong>
          </p>
          <p class="text-caption1 text-tertiary" style="margin-top: 4px;">
            Protocolo LGPD: #${escapeHtml(protocol.shortCode)}
          </p>
        </div>

        <a
          id="direct-whatsapp-launch-link"
          href="${escapeHtml(whatsappUrl)}"
          target="${mobile ? '_self' : '_blank'}"
          rel="noopener noreferrer"
          class="hig-btn hig-btn-whatsapp w-full"
          style="text-decoration: none;"
        >
          <span>💬 Abrir WhatsApp e Enviar Pedido →</span>
        </a>

        <button type="button" class="hig-btn hig-btn-secondary w-full" onclick="App.copyLastOrderMessage()">
          📋 Copiar Mensagem do Pedido
        </button>

        <button type="button" class="hig-btn hig-btn-ghost hig-btn-sm" onclick="App.closeModal('pre-checkin-modal')">
          Voltar para a Vitrine
        </button>
      `;
      successView.classList.remove('hidden');
    }

    isSubmittingOrder = false;

    // 5. Redireciona automaticamente: no celular usa location.href (nunca bloqueado por popup blocker!); no PC abre nova aba
    if (mobile) {
      window.location.href = whatsappUrl;
    } else {
      const opened = window.open(whatsappUrl, '_blank', 'noopener,noreferrer');
      if (!opened) {
        showToast('Clique no botão verde "Abrir WhatsApp" para concluir o envio.');
      }
    }
  }

  async function copyLastOrderMessage() {
    if (!lastOrderMessageText) return;
    try {
      await navigator.clipboard.writeText(lastOrderMessageText);
      showToast('Mensagem do pedido copiada! Agora basta colar no WhatsApp.');
    } catch {
      const ta = document.createElement('textarea');
      ta.value = lastOrderMessageText;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      showToast('Mensagem do pedido copiada! Agora basta colar no WhatsApp.');
    }
  }

  /**
   * ==========================================================================
   * ÁREA DO ADMINISTRADOR COM SENHA OBRIGATÓRIA (SHA-256 SINCRONIZADO NA NUVEM)
   * ==========================================================================
   */
  function getStoredAdminPinHash() {
    return (state.settings && state.settings.admin_pin_hash) || localStorage.getItem(ADMIN_PIN_HASH_KEY) || '';
  }

  function toggleAdminPasswordVisibility(inputIds, checked) {
    inputIds.forEach(id => {
      const el = document.getElementById(id);
      if (el) el.type = checked ? 'text' : 'password';
    });
  }

  function openAdminModal() {
    openModal('admin-modal');
    const savedPinHash = getStoredAdminPinHash();

    if (!savedPinHash) {
      renderAdminFirstTimeSetup();
      return;
    }

    if (!state.adminUnlocked) {
      renderAdminLoginScreen();
      return;
    }

    renderAdminDashboard();
  }

  function renderAdminFirstTimeSetup() {
    const content = document.getElementById('admin-modal-body');
    if (!content) return;

    content.innerHTML = `
      <div class="admin-auth-page">
        <div class="admin-auth-card">
          <div class="empty-icon-circle" style="margin-bottom: var(--space-3);">🔐</div>
          <h3 class="text-title2" style="margin-bottom: var(--space-2);">Criar Senha do Administrador</h3>
          <p class="text-subhead text-secondary" style="margin-bottom: var(--space-5);">
            Defina uma senha para que <strong>somente você (administrador)</strong> possa gerenciar produtos, estoque, métricas e aparência da loja.
          </p>
          <form onsubmit="App.handleCreateInitialPassword(event)" style="text-align: left;">
            <div class="form-group">
              <label class="form-label" for="init-admin-pass">Crie sua Senha de Administrador *</label>
              <input
                type="password"
                id="init-admin-pass"
                class="form-input"
                placeholder="Mínimo de 4 dígitos ou letras"
                required
                autofocus
              />
            </div>
            <div class="form-group">
              <label class="form-label" for="init-admin-pass-confirm">Confirme a Senha *</label>
              <input
                type="password"
                id="init-admin-pass-confirm"
                class="form-input"
                placeholder="Repita a senha"
                required
              />
            </div>
            <label class="flex items-center gap-2 cursor-pointer" style="margin-bottom: var(--space-4); font-size: 13px; color: var(--label-secondary);">
              <input type="checkbox" onchange="App.toggleAdminPasswordVisibility(['init-admin-pass', 'init-admin-pass-confirm'], this.checked)" style="width: 18px; height: 18px; -webkit-appearance: checkbox; appearance: auto;" />
              <span>Mostrar senha digitada</span>
            </label>
            <div id="admin-auth-error" class="hidden" style="color: var(--system-red); font-size: 13px; font-weight: 600; margin-bottom: var(--space-3); text-align: center;"></div>
            <button type="submit" class="hig-btn hig-btn-primary w-full">
              🔒 Salvar Senha e Entrar no Painel
            </button>
          </form>
          <div style="margin-top: var(--space-4);">
            <button type="button" class="hig-btn hig-btn-ghost hig-btn-sm" onclick="App.closeModal('admin-modal')">
              ← Voltar para a Loja
            </button>
          </div>
        </div>
      </div>
    `;
  }

  async function handleCreateInitialPassword(event) {
    event.preventDefault();
    const errEl = document.getElementById('admin-auth-error');
    const p1 = (document.getElementById('init-admin-pass')?.value || '').trim();
    const p2 = (document.getElementById('init-admin-pass-confirm')?.value || '').trim();

    if (!p1 || p1.length < 4) {
      if (errEl) { errEl.textContent = 'A senha deve ter pelo menos 4 caracteres.'; errEl.classList.remove('hidden'); }
      showToast('A senha deve ter pelo menos 4 caracteres.');
      return;
    }
    if (p1 !== p2) {
      if (errEl) { errEl.textContent = 'As senhas digitadas não conferem.'; errEl.classList.remove('hidden'); }
      showToast('As senhas digitadas não conferem.');
      return;
    }

    try {
      const hash = await window.CryptoEngine.sha256(p1);
      localStorage.setItem(ADMIN_PIN_HASH_KEY, hash);
      state.settings.admin_pin_hash = hash;
      await window.SupabaseService.updateSettings(state.settings);
      state.adminUnlocked = true;
      showToast('Senha do Administrador criada e salva com sucesso!');
      renderAdminDashboard();
    } catch (err) {
      console.error('[AdminAuth] Erro ao salvar senha:', err);
      if (errEl) { errEl.textContent = 'Erro ao salvar senha. Tente novamente.'; errEl.classList.remove('hidden'); }
      showToast('Erro ao salvar senha. Tente novamente.');
    }
  }

  function renderAdminLoginScreen() {
    const content = document.getElementById('admin-modal-body');
    if (!content) return;

    content.innerHTML = `
      <div class="admin-auth-page">
        <div class="admin-auth-card">
          <div class="empty-icon-circle" style="margin-bottom: var(--space-3);">🔒</div>
          <h3 class="text-title2" style="margin-bottom: var(--space-2);">Área Restrita do Administrador</h3>
          <p class="text-subhead text-secondary" style="margin-bottom: var(--space-5);">
            Digite sua senha de administrador para abrir o painel completo em tela cheia.
          </p>
          <form onsubmit="App.verifyAdminPin(event)">
            <div class="form-group">
              <input
                type="password"
                id="admin-pin-input"
                class="form-input text-center"
                placeholder="Digite sua senha de administrador"
                required
                autofocus
              />
            </div>
            <label class="flex items-center justify-center gap-2 cursor-pointer" style="margin-bottom: var(--space-4); font-size: 13px; color: var(--label-secondary);">
              <input type="checkbox" onchange="App.toggleAdminPasswordVisibility(['admin-pin-input'], this.checked)" style="width: 18px; height: 18px; -webkit-appearance: checkbox; appearance: auto;" />
              <span>Mostrar senha</span>
            </label>
            <div id="admin-auth-error" class="hidden" style="color: var(--system-red); font-size: 13px; font-weight: 600; margin-bottom: var(--space-3);"></div>
            <button type="submit" class="hig-btn hig-btn-primary w-full">
              Entrar no Painel Completo
            </button>
          </form>

          <div class="flex flex-col gap-2" style="margin-top: var(--space-4);">
            <button
              type="button"
              class="hig-btn hig-btn-ghost hig-btn-sm"
              onclick="App.renderAdminResetScreen()"
              style="font-size: 12px; color: var(--label-secondary);"
            >
              🔑 Esqueci minha senha / Redefinir
            </button>
            <button type="button" class="hig-btn hig-btn-ghost hig-btn-sm" onclick="App.closeModal('admin-modal')">
              ← Voltar para a Loja
            </button>
          </div>
        </div>
      </div>
    `;
  }

  function renderAdminResetScreen() {
    const content = document.getElementById('admin-modal-body');
    if (!content) return;

    content.innerHTML = `
      <div class="admin-auth-page">
        <div class="admin-auth-card">
          <div class="empty-icon-circle" style="margin-bottom: var(--space-3);">🔑</div>
          <h3 class="text-title2" style="margin-bottom: var(--space-2);">Redefinir Senha do Administrador</h3>
          <p class="text-subhead text-secondary" style="margin-bottom: var(--space-5);">
            Por segurança, digite o <strong>Project ID do seu Firebase</strong> e escolha sua nova senha.
          </p>
          <form onsubmit="App.handleConfirmAdminReset(event)" style="text-align: left;">
            <div class="form-group">
              <label class="form-label" for="reset-recovery-code">Código de Recuperação (Project ID do Firebase) *</label>
              <input
                type="text"
                id="reset-recovery-code"
                class="form-input"
                placeholder="Ex: vitrine-loja-..."
                required
                autofocus
              />
            </div>
            <div class="form-group">
              <label class="form-label" for="reset-new-pass">Nova Senha de Administrador *</label>
              <input
                type="password"
                id="reset-new-pass"
                class="form-input"
                placeholder="Mínimo de 4 dígitos ou letras"
                required
              />
            </div>
            <div class="form-group">
              <label class="form-label" for="reset-new-pass-confirm">Confirme a Nova Senha *</label>
              <input
                type="password"
                id="reset-new-pass-confirm"
                class="form-input"
                placeholder="Repita a nova senha"
                required
              />
            </div>
            <label class="flex items-center gap-2 cursor-pointer" style="margin-bottom: var(--space-4); font-size: 13px; color: var(--label-secondary);">
              <input type="checkbox" onchange="App.toggleAdminPasswordVisibility(['reset-new-pass', 'reset-new-pass-confirm'], this.checked)" style="width: 18px; height: 18px; -webkit-appearance: checkbox; appearance: auto;" />
              <span>Mostrar nova senha</span>
            </label>
            <div id="admin-reset-error" class="hidden" style="color: var(--system-red); font-size: 13px; font-weight: 600; margin-bottom: var(--space-3); text-align: center;"></div>
            <div class="flex gap-2">
              <button type="button" class="hig-btn hig-btn-ghost" onclick="App.openAdminModal()">
                Voltar
              </button>
              <button type="submit" class="hig-btn hig-btn-primary" style="flex: 1;">
                ✅ Salvar Nova Senha e Entrar
              </button>
            </div>
          </form>
        </div>
      </div>
    `;
  }

  async function handleConfirmAdminReset(event) {
    event.preventDefault();
    const errEl = document.getElementById('admin-reset-error');
    const code = (document.getElementById('reset-recovery-code')?.value || '').trim().toLowerCase();
    const p1 = (document.getElementById('reset-new-pass')?.value || '').trim();
    const p2 = (document.getElementById('reset-new-pass-confirm')?.value || '').trim();

    const fbCreds = window.SupabaseService.getFirebaseCredentials();
    const expectedCode = (fbCreds.projectId || 'vitrine-loja-fb269').trim().toLowerCase();

    if (code !== expectedCode) {
      if (errEl) {
        errEl.textContent = '❌ Código de recuperação incorreto. Use o Project ID do seu Firebase.';
        errEl.classList.remove('hidden');
      }
      return;
    }

    if (!p1 || p1.length < 4) {
      if (errEl) {
        errEl.textContent = 'A nova senha deve ter pelo menos 4 caracteres.';
        errEl.classList.remove('hidden');
      }
      return;
    }

    if (p1 !== p2) {
      if (errEl) {
        errEl.textContent = 'As novas senhas digitadas não conferem.';
        errEl.classList.remove('hidden');
      }
      return;
    }

    try {
      const newHash = await window.CryptoEngine.sha256(p1);
      localStorage.setItem(ADMIN_PIN_HASH_KEY, newHash);
      state.settings.admin_pin_hash = newHash;
      await window.SupabaseService.updateSettings(state.settings);
      state.adminUnlocked = true;
      showToast('✅ Senha redefinida e sincronizada com sucesso!');
      renderAdminDashboard();
    } catch (err) {
      console.error('[AdminReset] Erro ao redefinir senha:', err);
      if (errEl) {
        errEl.textContent = 'Erro ao salvar a nova senha. Tente novamente.';
        errEl.classList.remove('hidden');
      }
    }
  }

  async function verifyAdminPin(event) {
    event.preventDefault();
    const errEl = document.getElementById('admin-auth-error');
    const rawInput = document.getElementById('admin-pin-input')?.value || '';
    const trimmedInput = rawInput.trim();

    try {
      const cloudHash = state.settings?.admin_pin_hash || '';
      const localHash = localStorage.getItem(ADMIN_PIN_HASH_KEY) || '';
      const rawHash = await window.CryptoEngine.sha256(rawInput);
      const trimmedHash = await window.CryptoEngine.sha256(trimmedInput);

      const matchesCloud = cloudHash && (rawHash === cloudHash || trimmedHash === cloudHash);
      const matchesLocal = localHash && (rawHash === localHash || trimmedHash === localHash);

      if (matchesCloud || matchesLocal) {
        state.adminUnlocked = true;
        // Garante sincronização do hash entre nuvem e aparelho local
        const activeHash = cloudHash || localHash;
        localStorage.setItem(ADMIN_PIN_HASH_KEY, activeHash);
        if (!cloudHash && activeHash) {
          state.settings.admin_pin_hash = activeHash;
          window.SupabaseService.updateSettings(state.settings).catch(() => {});
        }
        showToast('Bem-vindo ao Painel do Administrador!');
        renderAdminDashboard();
      } else {
        if (errEl) {
          errEl.textContent = '❌ Senha incorreta. Verifique se há letras maiúsculas ou espaços.';
          errEl.classList.remove('hidden');
        }
        showToast('Senha incorreta. Tente novamente.');
      }
    } catch (err) {
      console.error('[AdminAuth] Erro ao verificar senha:', err);
      if (errEl) {
        errEl.textContent = 'Erro ao verificar senha. Recarregue a página e tente novamente.';
        errEl.classList.remove('hidden');
      }
    }
  }

  function lockAdminSession() {
    state.adminUnlocked = false;
    closeModal('admin-modal');
    showToast('Sessão de administrador bloqueada com segurança.');
  }

  const PERSONALIZE_TABS = ['identidade', 'visual', 'estrutura', 'categorias', 'beneficios', 'system_icons'];

  const ADMIN_PAGE_META = {
    produtos: { icon: '📦', title: 'Produtos da Vitrine', sub: 'Cadastre, edite, organize fotos, tamanhos, preços e estoque dos produtos' },
    estoque: { icon: '📋', title: 'Controle de Estoque', sub: 'Gerencie quantidades disponíveis e adicione novos itens com baixa automática no WhatsApp' },
    metricas: { icon: '📈', title: 'Métricas & Rankings (Top 10)', sub: 'Acompanhe os 10 produtos mais pedidos no WhatsApp e os 10 mais visualizados/clicados' },
    identidade: { icon: '🖼️', title: 'Identidade, Capa & GIFs Laterais', sub: 'Nome da loja, logo, foto de capa, textos e GIFs/vídeos nas laterais' },
    visual: { icon: '🎨', title: 'Cores, Tema, Fonte & Liquid Glass', sub: 'Tema Claro/Escuro, cor livre, tom de fundo, tipografia e intensidade do vidro' },
    estrutura: { icon: '📐', title: 'Estrutura da Vitrine & Avisos', sub: 'Colunas da grade, formato das fotos, cantos, faixa de avisos e exibição de seções' },
    categorias: { icon: '🏷️', title: 'Departamentos, Molduras & Fotos', sub: 'Crie ou renomeie categorias e personalize molduras e fotos dos ícones' },
    beneficios: { icon: '✨', title: 'Faixa de Benefícios & Vantagens', sub: 'Personalize cartões, molduras, fotos, textos e ações dos benefícios da loja' },
    system_icons: { icon: '🎛️', title: 'Ícones de Atendimento & Sistema', sub: 'Personalize molduras, bordas, tamanhos e fotos dos ícones da vitrine e do menu Admin' },
    whatsapp: { icon: '💬', title: 'WhatsApp & Informações de Contato', sub: 'Número de recebimento de pedidos, frase inicial, horário, cidade e Instagram' },
    seguranca: { icon: '🔐', title: 'Senha, Backup AES-256 & Nuvem', sub: 'Alteração de senha do administrador, Firebase, cópia de segurança e armazenamento' }
  };

  function switchAdminTab(tab) {
    if (tab === 'personalizar') tab = state.personalizeSubTab || 'identidade';
    state.adminTab = tab;
    if (PERSONALIZE_TABS.includes(tab)) {
      state.personalizeSubTab = tab;
    }
    renderAdminDashboard();
    // Fecha menu lateral automaticamente em telas menores e rola para o topo da tela cheia
    toggleAdminMobileMenu(false);
    const canvas = document.getElementById('admin-canvas');
    if (canvas) canvas.scrollTop = 0;
  }

  function toggleAdminMobileMenu(forceState) {
    const sidebar = document.getElementById('admin-sidebar');
    const backdrop = document.getElementById('admin-sidebar-backdrop');
    if (!sidebar) return;
    const shouldOpen = typeof forceState === 'boolean' ? forceState : !sidebar.classList.contains('is-open');
    sidebar.classList.toggle('is-open', shouldOpen);
    if (backdrop) backdrop.classList.toggle('is-open', shouldOpen);
  }

  /**
   * Renderiza o Painel do Administrador em TELA CHEIA com Menu Lateral Esquerdo
   */
  function renderAdminDashboard() {
    const content = document.getElementById('admin-modal-body');
    if (!content) return;

    if (state.adminTab === 'personalizar') {
      state.adminTab = state.personalizeSubTab || 'identidade';
    }
    if (PERSONALIZE_TABS.includes(state.adminTab)) {
      state.personalizeSubTab = state.adminTab;
    }

    const s = state.settings;
    const supCreds = window.SupabaseService.getCredentials();
    const categories = getCategories();
    const benefits = getBenefits();
    const totalUnits = (state.products || []).reduce((sum, p) => sum + (typeof p.stock === 'number' && !isNaN(p.stock) ? Math.max(0, Math.floor(p.stock)) : 0), 0);
    const activeMeta = ADMIN_PAGE_META[state.adminTab] || ADMIN_PAGE_META.produtos;

    const logoHtml = s.logo_url && s.logo_url.trim()
      ? `<img src="${escapeHtml(s.logo_url)}" alt="${escapeHtml(s.store_name)}" />`
      : escapeHtml((s.store_name || 'A').trim().charAt(0).toUpperCase());

    const navItem = (id, icon, label, badge = '') => `
      <button type="button" class="admin-nav-item ${state.adminTab === id ? 'active' : ''}" onclick="App.switchAdminTab('${id}')">
        <span class="admin-nav-item-left">
          <span>${icon}</span>
          <span>${label}</span>
        </span>
        ${badge !== '' ? `<span class="admin-nav-badge">${badge}</span>` : ''}
      </button>
    `;

    let pageContentHtml = '';
    if (state.adminTab === 'produtos') pageContentHtml = renderAdminProductsTab();
    else if (state.adminTab === 'estoque') pageContentHtml = renderAdminStockTab();
    else if (state.adminTab === 'metricas') pageContentHtml = renderAdminMetricsTab();
    else if (PERSONALIZE_TABS.includes(state.adminTab)) pageContentHtml = renderAdminPersonalizeTab(true);
    else if (state.adminTab === 'whatsapp') pageContentHtml = renderAdminWhatsappTab();
    else if (state.adminTab === 'seguranca') pageContentHtml = renderAdminSecurityAndCloudTab(supCreds);

    content.innerHTML = `
      <div class="admin-shell">
        <div id="admin-sidebar-backdrop" class="admin-sidebar-backdrop" onclick="App.toggleAdminMobileMenu(false)"></div>

        <!-- MENU LATERAL ESQUERDO COM TODAS AS OPÇÕES DO ADMINISTRADOR -->
        <aside id="admin-sidebar" class="admin-sidebar" aria-label="Menu do Administrador">
          <div class="admin-sidebar-header">
            <div class="admin-sidebar-brand">
              <div class="admin-sidebar-logo">${logoHtml}</div>
              <div style="min-width: 0;">
                <div class="text-footnote font-bold" style="white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escapeHtml(s.store_name || 'Minha Loja')}</div>
                <div class="text-caption2 text-secondary">Painel Administrador</div>
              </div>
            </div>
            <button type="button" class="admin-mobile-menu-btn" onclick="App.toggleAdminMobileMenu(false)" aria-label="Fechar menu">✕</button>
          </div>

          <nav class="admin-sidebar-nav">
            <div>
              <div class="admin-nav-group-title">Catálogo &amp; Vendas</div>
              <div class="admin-nav-list">
                ${navItem('produtos', '📦', 'Produtos', state.products.length)}
                ${navItem('estoque', '📋', 'Estoque', `${totalUnits} un.`)}
                ${navItem('metricas', '📈', 'Métricas Top 10')}
              </div>
            </div>

            <div>
              <div class="admin-nav-group-title">Aparência &amp; Estrutura</div>
              <div class="admin-nav-list">
                ${navItem('identidade', '🖼️', 'Identidade & Capa')}
                ${navItem('visual', '🎨', 'Cores, Tema & Vidro')}
                ${navItem('estrutura', '📐', 'Estrutura & Avisos')}
                ${navItem('categorias', '🏷️', 'Departamentos', categories.length)}
                ${navItem('beneficios', '✨', 'Faixa de Benefícios', benefits.length)}
                ${navItem('system_icons', '🎛️', 'Ícones & Molduras')}
              </div>
            </div>

            <div>
              <div class="admin-nav-group-title">Atendimento &amp; Sistema</div>
              <div class="admin-nav-list">
                ${navItem('whatsapp', `<span class="sys-icon-frame">${renderSystemIconInner('whatsapp')}</span>`, 'WhatsApp & Contato')}
                ${navItem('seguranca', `<span class="sys-icon-frame">${renderSystemIconInner('security')}</span>`, 'Senha & Nuvem')}
              </div>
            </div>
          </nav>

          <div class="admin-sidebar-footer">
            <button type="button" class="hig-btn hig-btn-secondary hig-btn-sm w-full" onclick="App.closeModal('admin-modal')">
              👁️ Ver Vitrine (Voltar à Loja)
            </button>
            <button type="button" class="hig-btn hig-btn-destructive hig-btn-sm w-full" onclick="App.lockAdminSession()">
              🔒 Sair / Bloquear Senha
            </button>
          </div>
        </aside>

        <!-- ÁREA PRINCIPAL EM TELA CHEIA -->
        <section class="admin-workspace" aria-live="polite">
          <header class="admin-topbar">
            <div class="admin-topbar-left">
              <button type="button" class="admin-mobile-menu-btn" onclick="App.toggleAdminMobileMenu()" aria-label="Abrir menu lateral">
                ☰
              </button>
              <div>
                <h2 class="admin-topbar-title">${activeMeta.icon} ${activeMeta.title}</h2>
                <div class="admin-topbar-sub">${activeMeta.sub}</div>
              </div>
            </div>

            <div class="flex items-center gap-2">
              <button type="button" class="hig-btn hig-btn-ghost hig-btn-sm" onclick="App.closeModal('admin-modal')">
                👁️ Ver Loja
              </button>
              <button type="button" class="hig-btn hig-btn-destructive hig-btn-sm" onclick="App.lockAdminSession()">
                🔒 Sair
              </button>
            </div>
          </header>

          <div id="admin-canvas" class="admin-canvas">
            <div class="admin-canvas-inner">
              ${pageContentHtml}
            </div>
          </div>
        </section>
      </div>
    `;

    if (state.adminTab === 'seguranca') {
      refreshStorageDiagnostics();
    }
    if (state.adminTab === 'metricas') {
      refreshMetricsTab();
    }
  }

  /**
   * ==========================================================================
   * TÓPICO DE ESTOQUE (CONTROLE DE QUANTIDADES + ADIÇÃO RÁPIDA + BAIXA AUTOMÁTICA)
   * ==========================================================================
   */
  function renderAdminStockTab() {
    const categories = getCategories();
    const products = state.products || [];
    const totalUnits = products.reduce((sum, p) => sum + getEffectiveTotalStock(p), 0);
    const lowStockCount = products.filter(p => { const s = getEffectiveTotalStock(p); return s > 0 && s <= 3; }).length;
    const outOfStockCount = products.filter(p => getEffectiveTotalStock(p) <= 0).length;

    return `
      <div class="flex flex-col gap-4">
        <!-- Resumo do Estoque -->
        <div class="stock-kpi-grid">
          <div class="stock-kpi-card">
            <div class="stock-kpi-value">${products.length}</div>
            <div class="stock-kpi-label">Produtos Cadastrados</div>
          </div>
          <div class="stock-kpi-card">
            <div class="stock-kpi-value" style="color: var(--system-green);">${totalUnits}</div>
            <div class="stock-kpi-label">Unidades em Estoque</div>
          </div>
          <div class="stock-kpi-card">
            <div class="stock-kpi-value" style="color: var(--system-orange);">${lowStockCount}</div>
            <div class="stock-kpi-label">Estoque Baixo (1-3)</div>
          </div>
          <div class="stock-kpi-card">
            <div class="stock-kpi-value" style="color: var(--system-red);">${outOfStockCount}</div>
            <div class="stock-kpi-label">Esgotados (0)</div>
          </div>
        </div>

        <div class="admin-grid">
          <!-- Adicionar Novo Produto Direto no Estoque -->
          <div class="admin-card">
            <h4 class="text-title3" style="margin-bottom: 4px;">➕ Entrada Rápida de Novo Produto no Estoque</h4>
            <p class="text-caption1 text-secondary" style="margin-bottom: var(--space-4);">
              Cadastre um produto novo já com a quantidade inicial em estoque (ou use a aba <strong>Produtos</strong> para adicionar várias fotos).
            </p>
            <form onsubmit="App.handleQuickAddStockProduct(event)">
              <div class="form-group">
                <label class="form-label" for="stock-new-name">Nome do Produto *</label>
                <input type="text" id="stock-new-name" class="form-input" placeholder="Ex: Chinelo Slide Nuvem Preto" required />
              </div>

              <div class="grid" style="grid-template-columns: 1fr 1fr; gap: var(--space-3);">
                <div class="form-group">
                  <label class="form-label" for="stock-new-cat">Departamento *</label>
                  <select id="stock-new-cat" class="form-select" onchange="App.syncQuickStockCategory(this.value)">
                    ${categories.map(cat => `<option value="${escapeHtml(cat.id)}">${escapeHtml(cat.icon || '🏷️')} ${escapeHtml(cat.name)}</option>`).join('')}
                  </select>
                </div>

                <div class="form-group">
                  <label class="form-label" for="stock-new-qty">Quantidade Inicial (por cor/item) *</label>
                  <input type="number" id="stock-new-qty" class="form-input" min="0" step="1" value="6" required />
                </div>
              </div>

              <div class="form-group">
                <label class="form-label" for="stock-new-sizes">Tamanhos / Numerações (separados por vírgula) *</label>
                <input
                  type="text"
                  id="stock-new-sizes"
                  class="form-input"
                  value="${escapeHtml(((categories[0] && categories[0].defaultSizes) || ['P', 'M', 'G', 'GG']).join(', '))}"
                  placeholder="Ex: P, M, G, GG ou 33/34, 35/36, 37/38"
                  required
                />
              </div>

              <div class="form-group">
                <label class="form-label">Cores Disponíveis (Toque para marcar)</label>
                <div class="admin-color-palette-grid" id="stock-quick-color-palette">
                  ${PRODUCT_COLOR_PALETTE.slice(0, 16).map(col => {
                    const isSel = (state.stockFormColors || []).some(c => c.name.toLowerCase() === col.name.toLowerCase());
                    return `
                      <button
                        type="button"
                        class="admin-palette-btn ${isSel ? 'selected' : ''}"
                        onclick="App.toggleQuickStockColor('${escapeHtml(col.name)}', '${escapeHtml(col.hex)}')"
                        title="${escapeHtml(col.name)}"
                      >
                        <span class="color-swatch-dot is-sm" style="${getColorDotStyle(col.hex)}"></span>
                        <span class="admin-palette-name">${escapeHtml(col.name)}</span>
                      </button>
                    `;
                  }).join('')}
                </div>
                <div class="form-helper">
                  Após publicar, você pode ajustar a quantidade exata de cada <strong>Cor + Tamanho</strong> na lista ao lado.
                </div>
              </div>

              <div class="grid" style="grid-template-columns: 1fr 1fr; gap: var(--space-3);">
                <div class="form-group">
                  <label class="form-label" for="stock-new-price">Preço R$ (Opcional)</label>
                  <input type="number" id="stock-new-price" class="form-input" min="0" step="0.01" placeholder="Ex: 79.90" />
                </div>

                <div class="form-group">
                  <label class="form-label" for="stock-new-photo">Foto Principal (Opcional)</label>
                  <input type="file" id="stock-new-photo" accept="image/*" class="form-input" style="padding: 8px;" />
                </div>
              </div>

              <button type="submit" class="hig-btn hig-btn-primary w-full">
                📦 Adicionar ao Estoque e Publicar
              </button>
            </form>
          </div>

          <!-- Controle de Quantidade de Todos os Produtos -->
          <div class="admin-card">
            <h4 class="text-title3" style="margin-bottom: 4px;">📋 Controle de Quantidades (${products.length})</h4>
            <p class="text-caption1 text-secondary" style="margin-bottom: var(--space-4);">
              Sempre que um cliente finalizar um pedido para o WhatsApp, a quantidade abaixo diminui automaticamente e fica visível na vitrine.
            </p>

            ${products.length === 0 ? `
              <div class="text-center p-6 text-secondary" style="background: var(--bg-tertiary); border-radius: 16px;">
                <p class="text-subhead font-semibold">Nenhum produto no estoque ainda.</p>
                <p class="text-caption1">Cadastre um produto ao lado ou na aba Produtos.</p>
              </div>
            ` : `
              <div style="max-height: 560px; overflow-y: auto;">
                ${products.map(prod => {
                  const thumb = (prod.images && prod.images[0]) || 'https://images.unsplash.com/photo-1523381210434-271e8be1f52b?auto=format&fit=crop&w=200&q=60';
                  const qty = getEffectiveTotalStock(prod);
                  const statusClass = qty <= 0 ? 'out-of-stock' : qty <= 3 ? 'low-stock' : 'in-stock';
                  const statusTxt = qty <= 0 ? 'Esgotado' : qty <= 3 ? 'Últimas un.' : 'Disponível';
                  const prodColors = Array.isArray(prod.colors) ? prod.colors.filter(c => c && c.name) : [];
                  const hasPerColor = prodColors.length > 0;
                  return `
                    <div class="admin-product-row" style="flex-wrap: wrap;">
                      <div class="flex items-center gap-3" style="min-width: 0; flex: 1;">
                        <img src="${escapeHtml(thumb)}" alt="" class="admin-product-thumb" />
                        <div style="min-width: 0;">
                          <div class="text-subhead font-semibold" style="white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">
                            ${escapeHtml(prod.name)}
                          </div>
                          <span class="product-stock-pill ${statusClass}" style="margin-bottom: 0; margin-top: 3px;">
                            ${statusTxt}: ${qty} un.${hasPerColor ? ' (soma das cores)' : ''}
                          </span>
                        </div>
                      </div>

                      ${!hasPerColor ? `
                        <div class="flex items-center gap-2 flex-wrap">
                          <div class="stock-stepper">
                            <button type="button" class="stock-stepper-btn" onclick="App.adjustProductStock('${prod.id}', -1)" title="Diminuir 1">−</button>
                            <input
                              type="number"
                              min="0"
                              class="stock-stepper-input"
                              value="${qty}"
                              onchange="App.setProductStockDirect('${prod.id}', this.value)"
                              aria-label="Quantidade em estoque de ${escapeHtml(prod.name)}"
                            />
                            <button type="button" class="stock-stepper-btn" onclick="App.adjustProductStock('${prod.id}', 1)" title="Adicionar 1">+</button>
                          </div>
                          <button type="button" class="hig-btn hig-btn-secondary hig-btn-sm" onclick="App.startEditProduct('${prod.id}')" title="Definir cores e tamanhos desta peça">
                            🎨 Cores & Tamanhos
                          </button>
                        </div>
                      ` : `
                        <div class="admin-stock-colors-list">
                          ${prodColors.map((col, cIdx) => {
                            const cQty = getColorStockQty(col);
                            const catMeta = getCategoryMeta(prod.category);
                            const prodSizes = Array.isArray(prod.sizes) && prod.sizes.length > 0
                              ? prod.sizes
                              : (catMeta.defaultSizes && catMeta.defaultSizes.length > 0 ? catMeta.defaultSizes : ['Único']);
                            const hasSizeMap = colorUsesSizeStocks(col);
                            return `
                              <div class="admin-stock-color-item">
                                <div class="admin-color-card-header">
                                  <div class="flex items-center gap-2" style="min-width: 0;">
                                    <span class="color-swatch-dot is-sm" style="${getColorDotStyle(col.hex)}"></span>
                                    <span class="text-footnote font-bold">${escapeHtml(col.name)}</span>
                                    <span class="text-caption2 text-secondary">(${cQty} un.)</span>
                                  </div>
                                  ${!hasSizeMap ? `
                                    <div class="stock-stepper">
                                      <button type="button" class="stock-stepper-btn" onclick="App.adjustColorStock('${prod.id}', ${cIdx}, -1)" title="Diminuir 1 unidade de ${escapeHtml(col.name)}">−</button>
                                      <input
                                        type="number"
                                        min="0"
                                        class="stock-stepper-input"
                                        value="${cQty}"
                                        onchange="App.setColorStockDirect('${prod.id}', ${cIdx}, this.value)"
                                        aria-label="Quantidade de ${escapeHtml(prod.name)} na cor ${escapeHtml(col.name)}"
                                      />
                                      <button type="button" class="stock-stepper-btn" onclick="App.adjustColorStock('${prod.id}', ${cIdx}, 1)" title="Adicionar 1 unidade de ${escapeHtml(col.name)}">+</button>
                                    </div>
                                  ` : `
                                    <span class="text-caption2 font-semibold" style="color: var(--brand-accent);">Por tamanho ↓</span>
                                  `}
                                </div>

                                <div class="admin-color-sizes-grid">
                                  ${prodSizes.map(sz => {
                                    const szQty = hasSizeMap ? getColorSizeStockQty(col, sz) : 0;
                                    return `
                                      <div class="admin-color-size-cell" title="Cor ${escapeHtml(col.name)} • Tamanho ${escapeHtml(sz)}">
                                        <span class="admin-color-size-label">${escapeHtml(sz)}</span>
                                        <button type="button" class="admin-color-size-btn" onclick="App.adjustColorSizeStock('${prod.id}', ${cIdx}, '${escapeHtml(sz)}', -1)">−</button>
                                        <input
                                          type="number"
                                          min="0"
                                          step="1"
                                          class="admin-color-size-input"
                                          value="${szQty}"
                                          onchange="App.setColorSizeStockDirect('${prod.id}', ${cIdx}, '${escapeHtml(sz)}', this.value)"
                                          aria-label="${escapeHtml(prod.name)} cor ${escapeHtml(col.name)} tamanho ${escapeHtml(sz)}"
                                        />
                                        <button type="button" class="admin-color-size-btn" onclick="App.adjustColorSizeStock('${prod.id}', ${cIdx}, '${escapeHtml(sz)}', 1)">+</button>
                                      </div>
                                    `;
                                  }).join('')}
                                </div>
                              </div>
                            `;
                          }).join('')}
                        </div>
                      `}
                    </div>
                  `;
                }).join('')}
              </div>
            `}
          </div>
        </div>
      </div>
    `;
  }

  /**
   * ==========================================================================
   * TÓPICO DE MÉTRICAS (TOP 10 PEDIDOS WHATSAPP + TOP 10 MAIS CLICADOS/VISTOS)
   * ==========================================================================
   */
  function renderAdminMetricsTab() {
    return `
      <div class="flex flex-col gap-4">
        <div class="flex items-center justify-between flex-wrap gap-2">
          <div>
            <h4 class="text-title3" style="margin-bottom: 2px;">📈 Métricas & Rankings da Vitrine</h4>
            <p class="text-caption1 text-secondary">
              Acompanhe em tempo real os produtos mais pedidos no WhatsApp e os mais clicados/visualizados pelos clientes.
            </p>
          </div>
          <div class="flex gap-2">
            <button type="button" class="hig-btn hig-btn-secondary hig-btn-sm" onclick="App.refreshMetricsTab()">
              🔄 Atualizar Dados
            </button>
            <button type="button" class="hig-btn hig-btn-destructive hig-btn-sm" onclick="App.handleResetMetrics()">
              🗑️ Zerar Métricas
            </button>
          </div>
        </div>

        <div id="metrics-dashboard-content">
          <div class="admin-card text-center p-6 text-secondary">
            Carregando métricas sincronizadas...
          </div>
        </div>
      </div>
    `;
  }

  async function refreshMetricsTab() {
    const container = document.getElementById('metrics-dashboard-content');
    if (!container) return;

    try {
      const metrics = await window.SupabaseService.getMetrics();
      const entries = Object.values(metrics.products || {});

      // Top 10 Pedidos Finalizados para o WhatsApp
      const topOrders = entries
        .filter(e => (Number(e.orders) || 0) > 0)
        .sort((a, b) => (Number(b.orders) || 0) - (Number(a.orders) || 0) || (Number(b.units) || 0) - (Number(a.units) || 0))
        .slice(0, 10);

      // Top 10 Mais Selecionados / Clicados / Visualizados
      const topClicks = entries
        .filter(e => (Number(e.clicks) || 0) > 0)
        .sort((a, b) => (Number(b.clicks) || 0) - (Number(a.clicks) || 0))
        .slice(0, 10);

      const maxOrders = topOrders.length > 0 ? Math.max(1, Number(topOrders[0].orders) || 1) : 1;
      const maxClicks = topClicks.length > 0 ? Math.max(1, Number(topClicks[0].clicks) || 1) : 1;

      const medalFor = idx => (idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `#${idx + 1}`);

      const findThumb = itemId => {
        const prod = state.products.find(p => p.id === itemId);
        return (prod && prod.images && prod.images[0]) || 'https://images.unsplash.com/photo-1523381210434-271e8be1f52b?auto=format&fit=crop&w=200&q=60';
      };

      container.innerHTML = `
        <div class="stock-kpi-grid">
          <div class="stock-kpi-card">
            <div class="stock-kpi-value" style="color: #20BD5A;">${Number(metrics.total_whatsapp_orders) || 0}</div>
            <div class="stock-kpi-label">Pedidos Enviados p/ WhatsApp</div>
          </div>
          <div class="stock-kpi-card">
            <div class="stock-kpi-value" style="color: var(--brand-accent);">${Number(metrics.total_clicks) || 0}</div>
            <div class="stock-kpi-label">Cliques & Visualizações na Vitrine</div>
          </div>
          <div class="stock-kpi-card">
            <div class="stock-kpi-value">${topOrders.length}</div>
            <div class="stock-kpi-label">Produtos no Top Pedidos</div>
          </div>
          <div class="stock-kpi-card">
            <div class="stock-kpi-value">${topClicks.length}</div>
            <div class="stock-kpi-label">Produtos Mais Vistos</div>
          </div>
        </div>

        <div class="admin-grid">
          <!-- TOP 10 PEDIDOS FINALIZADOS PARA O WHATSAPP -->
          <div class="admin-card">
            <h4 class="text-headline" style="margin-bottom: 4px;">🏆 Top 10 — Pedidos Finalizados no WhatsApp</h4>
            <p class="text-caption1 text-secondary" style="margin-bottom: var(--space-3);">
              Os 10 itens que os clientes mais concluíram e enviaram para o seu WhatsApp.
            </p>
            ${topOrders.length === 0 ? `
              <div class="text-center p-6 text-secondary" style="background: var(--bg-tertiary); border-radius: 14px;">
                Nenhum pedido finalizado para o WhatsApp ainda. Assim que os clientes enviarem pedidos, o Top 10 aparecerá aqui!
              </div>
            ` : topOrders.map((item, idx) => {
              const pct = Math.round(((Number(item.orders) || 0) / maxOrders) * 100);
              return `
                <div class="metrics-rank-row">
                  <span class="metrics-medal">${medalFor(idx)}</span>
                  <img src="${escapeHtml(findThumb(item.id))}" alt="" class="admin-product-thumb" style="width: 44px; height: 44px;" />
                  <div style="flex: 1; min-width: 0;">
                    <div class="flex items-center justify-between gap-2">
                      <span class="text-footnote font-semibold" style="white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escapeHtml(item.name)}</span>
                      <span class="text-caption1 font-bold" style="color: #168A3E; white-space: nowrap;">${item.orders} ${item.orders === 1 ? 'pedido' : 'pedidos'} (${item.units || item.orders} un.)</span>
                    </div>
                    <div class="metrics-bar-track">
                      <div class="metrics-bar-fill whatsapp" style="width: ${pct}%;"></div>
                    </div>
                  </div>
                </div>
              `;
            }).join('')}
          </div>

          <!-- TOP 10 MAIS SELECIONADOS / CLICADOS / VISUALIZADOS -->
          <div class="admin-card">
            <h4 class="text-headline" style="margin-bottom: 4px;">👀 Top 10 — Mais Selecionados, Clicados & Vistos</h4>
            <p class="text-caption1 text-secondary" style="margin-bottom: var(--space-3);">
              Os 10 produtos que mais chamaram atenção (cliques nas fotos, escolha de tamanho e adição à sacola).
            </p>
            ${topClicks.length === 0 ? `
              <div class="text-center p-6 text-secondary" style="background: var(--bg-tertiary); border-radius: 14px;">
                Nenhuma interação registrada ainda. Os cliques e seleções dos clientes na vitrine aparecerão automaticamente aqui!
              </div>
            ` : topClicks.map((item, idx) => {
              const pct = Math.round(((Number(item.clicks) || 0) / maxClicks) * 100);
              return `
                <div class="metrics-rank-row">
                  <span class="metrics-medal">${medalFor(idx)}</span>
                  <img src="${escapeHtml(findThumb(item.id))}" alt="" class="admin-product-thumb" style="width: 44px; height: 44px;" />
                  <div style="flex: 1; min-width: 0;">
                    <div class="flex items-center justify-between gap-2">
                      <span class="text-footnote font-semibold" style="white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escapeHtml(item.name)}</span>
                      <span class="text-caption1 font-bold" style="color: var(--brand-accent); white-space: nowrap;">${item.clicks} ${item.clicks === 1 ? 'clique' : 'cliques'}</span>
                    </div>
                    <div class="metrics-bar-track">
                      <div class="metrics-bar-fill" style="width: ${pct}%;"></div>
                    </div>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        </div>
      `;
    } catch (err) {
      container.innerHTML = `<div class="admin-card text-center p-6 text-secondary">Não foi possível carregar as métricas no momento.</div>`;
    }
  }

  async function refreshStorageDiagnostics() {
    const box = document.getElementById('storage-diagnostics-box');
    if (!box || !window.CryptoEngine || !window.CryptoEngine.getStorageStats) return;
    try {
      const stats = await window.CryptoEngine.getStorageStats();
      const fmt = b => (b >= 1024 * 1024 ? `${(b / (1024 * 1024)).toFixed(2)} MB` : `${(b / 1024).toFixed(1)} KB`);
      const settingsBytes = stats.idbSizes['hig_store_settings_enc'] || stats.lsSizes['hig_store_settings_enc'] || 0;
      const productsBytes = stats.idbSizes['hig_catalog_products_enc'] || stats.lsSizes['hig_catalog_products_enc'] || 0;
      box.innerHTML = `
        <strong>Motor ativo:</strong> ${escapeHtml(stats.engine)}<br/>
        • <strong>Configurações da loja:</strong> ${fmt(settingsBytes)}<br/>
        • <strong>Catálogo de produtos:</strong> ${fmt(productsBytes)}<br/>
        • <strong>Uso no localStorage:</strong> ${fmt(stats.lsTotalBytes)} (protegido contra limite de 5 MB)
      `;
    } catch {
      box.textContent = 'Cofre criptografado ativo.';
    }
  }

  /**
   * ABA 1: Cadastro Super Simples e Intuitivo de Produtos (Dinâmico por Categorias)
   */
  function renderAdminProductsTab() {
    const categories = getCategories();
    const firstCat = categories[0];

    const editing = state.editingProduct || {
      id: '',
      name: '',
      category: firstCat.id,
      description: '',
      price: '',
      stock: 10
    };

    const currentCategory = categories.some(c => c.id === editing.category) ? editing.category : firstCat.id;
    const currentCatMeta = getCategoryMeta(currentCategory);
    const presets = Array.isArray(currentCatMeta.defaultSizes) && currentCatMeta.defaultSizes.length > 0
      ? currentCatMeta.defaultSizes
      : ['P', 'M', 'G'];

    return `
      <div class="admin-grid">
        <!-- Passo a Passo Simples para Adicionar ou Editar Produto -->
        <div class="admin-card">
          <h4 class="text-title3" style="margin-bottom: 4px;">
            ${editing.id ? '✏️ Editando Produto' : '➕ Adicionar Novo Produto'}
          </h4>
          <p class="text-caption1 text-secondary" style="margin-bottom: var(--space-4);">
            Preencha os campos abaixo. É simples como postar uma foto no celular!
          </p>

          <form onsubmit="App.handleSaveProduct(event)">
            <input type="hidden" id="prod-id" value="${escapeHtml(editing.id)}" />

            <!-- Passo 1: Categoria do Produto (Dinâmica) -->
            <div class="form-group">
              <label class="form-label">1. Em qual categoria este produto entra? *</label>
              <div class="flex flex-wrap gap-2">
                ${categories.map(cat => `
                  <button
                    type="button"
                    class="hig-btn hig-btn-sm ${currentCategory === cat.id ? 'hig-btn-primary' : 'hig-btn-ghost'}"
                    style="flex: 1 1 130px;"
                    onclick="App.handleCategoryChangeInForm('${escapeHtml(cat.id)}')"
                  >
                    ${escapeHtml(cat.icon || '🏷️')} ${escapeHtml(cat.name)}
                  </button>
                `).join('')}
              </div>
              <input type="hidden" id="prod-category" value="${escapeHtml(currentCategory)}" />
            </div>

            <!-- Passo 2: Nome, Preço e Estoque -->
            <div class="form-group">
              <label class="form-label" for="prod-name">2. Nome da Peça *</label>
              <input
                type="text"
                id="prod-name"
                class="form-input"
                placeholder="Ex: Chinelo Nuvem Confort"
                value="${escapeHtml(editing.name)}"
                required
              />
            </div>

            <div class="grid" style="grid-template-columns: 1fr 1fr; gap: var(--space-3);">
              <div class="form-group">
                <label class="form-label" for="prod-price">Preço R$ (Opcional)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  id="prod-price"
                  class="form-input"
                  placeholder="Ex: 69.90"
                  value="${editing.price !== null && editing.price !== undefined ? editing.price : ''}"
                />
              </div>

              <div class="form-group">
                <label class="form-label" for="prod-stock">Quantidade em Estoque *</label>
                <input
                  type="number"
                  step="1"
                  min="0"
                  id="prod-stock"
                  class="form-input"
                  placeholder="Ex: 10"
                  value="${state.formColors.length > 0 ? state.formColors.reduce((sum, c) => sum + Math.max(0, Math.floor(Number(c.stock) || 0)), 0) : (editing.stock !== null && editing.stock !== undefined ? editing.stock : 10)}"
                  ${state.formColors.length > 0 ? 'readonly style="opacity: 0.85; cursor: not-allowed;"' : ''}
                  required
                />
                <div id="prod-stock-auto-note" class="form-helper" style="display: ${state.formColors.length > 0 ? 'block' : 'none'};">
                  Calculado automaticamente pela soma das cores abaixo (Passo 5).
                </div>
              </div>
            </div>

            <!-- Passo 3: Fotos do Produto (Visual com Miniaturas) -->
            <div class="form-group">
              <label class="form-label">3. Fotos do Produto *</label>
              <label class="photo-upload-dropzone" style="display: block;">
                <div style="font-size: 26px; margin-bottom: 4px;">📸</div>
                <div class="text-subhead font-semibold" style="color: var(--brand-accent);">
                  Clique aqui para escolher fotos do celular ou computador
                </div>
                <div class="text-caption1 text-secondary">
                  Você pode selecionar 1 ou várias fotos de uma só vez
                </div>
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  style="display: none;"
                  onchange="App.handleImageUpload(event)"
                />
              </label>

              <!-- Miniaturas das fotos adicionadas (reordenáveis) -->
              <div class="uploaded-photos-strip" id="admin-photos-preview">
                ${state.formImages.map((imgSrc, idx) => `
                  <div class="uploaded-photo-item">
                    <img src="${escapeHtml(imgSrc)}" alt="Foto ${idx + 1}" />
                    <span class="uploaded-photo-badge">${idx === 0 ? 'Capa' : `#${idx + 1}`}</span>
                    <button type="button" class="uploaded-photo-remove" onclick="App.removeFormImage(${idx})" title="Remover foto">✕</button>
                    ${state.formImages.length > 1 ? `
                      <div class="uploaded-photo-move">
                        ${idx > 0 ? `<button type="button" onclick="App.moveFormImage(${idx}, -1)" title="Mover para esquerda">‹</button>` : ''}
                        ${idx < state.formImages.length - 1 ? `<button type="button" onclick="App.moveFormImage(${idx}, 1)" title="Mover para direita">›</button>` : ''}
                      </div>
                    ` : ''}
                  </div>
                `).join('')}
              </div>
            </div>

            <!-- Passo 4: Tamanhos / Numerações com 1 clique -->
            <div class="form-group">
              <label class="form-label">
                4. Toque nos tamanhos disponíveis para marcar/desmarcar *
              </label>
              <div class="flex flex-wrap gap-2" style="margin-bottom: 8px;" id="admin-size-chips">
                ${presets.map(sz => {
                  const isSelected = state.formSizes.includes(sz);
                  return `
                    <button
                      type="button"
                      class="size-chip ${isSelected ? 'selected' : ''}"
                      onclick="App.toggleAdminSize('${sz}')"
                    >
                      ${sz}
                    </button>
                  `;
                }).join('')}
              </div>
              <input
                type="text"
                id="prod-custom-sizes"
                class="form-input"
                placeholder="Tamanhos selecionados (ex: 35/36, 37/38, 39/40)"
                value="${escapeHtml(state.formSizes.join(', '))}"
                oninput="App.syncCustomSizesInput(this.value)"
              />
            </div>

            <!-- Passo 5: Paleta de Cores Disponíveis (Múltipla Escolha + Cor Personalizada) -->
            <div class="form-group">
              <label class="form-label">
                5. Paleta de Cores do Produto (Toque para selecionar todas as cores disponíveis)
              </label>
              <div class="admin-color-palette-grid" id="admin-color-palette">
                ${PRODUCT_COLOR_PALETTE.map(col => {
                  const isSelected = state.formColors.some(c => c.name.toLowerCase() === col.name.toLowerCase());
                  return `
                    <button
                      type="button"
                      class="admin-palette-btn ${isSelected ? 'selected' : ''}"
                      onclick="App.toggleAdminColor('${escapeHtml(col.name)}', '${escapeHtml(col.hex)}')"
                      title="${escapeHtml(col.name)}"
                    >
                      <span class="color-swatch-dot is-sm" style="${getColorDotStyle(col.hex)}"></span>
                      <span class="admin-palette-name">${escapeHtml(col.name)}</span>
                    </button>
                  `;
                }).join('')}
              </div>

              <!-- Adicionar qualquer cor personalizada -->
              <div class="admin-custom-color-row">
                <input
                  type="color"
                  id="prod-custom-color-hex"
                  class="admin-custom-color-picker"
                  value="#FF4D8D"
                  title="Escolher tom personalizado"
                />
                <input
                  type="text"
                  id="prod-custom-color-name"
                  class="form-input"
                  style="flex: 1; min-width: 140px;"
                  placeholder="Outra cor? Digite o nome (ex: Terracota, Marsala...)"
                />
                <button type="button" class="hig-btn hig-btn-secondary hig-btn-sm" onclick="App.addCustomAdminColor()">
                  + Adicionar Cor
                </button>
              </div>

              <!-- Cores já selecionadas com quantidade por Cor + Tamanho -->
              <div class="admin-color-qty-list" id="admin-selected-colors-strip">
                ${renderAdminColorQtyListHtml()}
              </div>
            </div>

            <!-- Passo 6: Descrição curta -->
            <div class="form-group">
              <label class="form-label" for="prod-desc">6. Descrição Curta (Opcional)</label>
              <textarea
                id="prod-desc"
                class="form-textarea"
                rows="2"
                placeholder="Ex: Macio, antiderrapante, disponível para pronta entrega..."
              >${escapeHtml(editing.description || '')}</textarea>
            </div>

            <div class="flex gap-2">
              <button type="submit" class="hig-btn hig-btn-primary" style="flex: 1;">
                ${editing.id ? '✅ Salvar Alterações' : '✨ Publicar Produto na Vitrine'}
              </button>
              ${editing.id ? `
                <button type="button" class="hig-btn hig-btn-ghost" onclick="App.cancelEditProduct()">
                  Cancelar
                </button>
              ` : ''}
            </div>
          </form>
        </div>

        <!-- Lista Visual de Produtos já cadastrados -->
        <div class="admin-card">
          <h4 class="text-title3" style="margin-bottom: 4px;">Vitrine Atual (${state.products.length})</h4>
          <p class="text-caption1 text-secondary" style="margin-bottom: var(--space-4);">
            Aqui estão os itens que seus clientes veem na loja.
          </p>

          ${state.products.length === 0 ? `
            <div class="text-center p-6 text-secondary" style="background: var(--bg-tertiary); border-radius: 16px;">
              <div style="font-size: 32px; margin-bottom: 8px;">🩴👕</div>
              <p class="text-subhead font-semibold" style="margin-bottom: 4px;">Sua vitrine ainda está vazia</p>
              <p class="text-caption1">Use o quadro ao lado para publicar seu primeiro chinelo ou roupa!</p>
            </div>
          ` : `
            <div style="max-height: 520px; overflow-y: auto;">
              ${state.products.map(prod => {
                const thumb = (prod.images && prod.images[0]) || 'https://images.unsplash.com/photo-1523381210434-271e8be1f52b?auto=format&fit=crop&w=200&q=60';
                const priceTxt = formatCurrency(prod.price) || 'Sem preço exibido';
                const catMeta = getCategoryMeta(prod.category);
                return `
                  <div class="admin-product-row">
                    <div class="flex items-center gap-3" style="min-width: 0;">
                      <img src="${escapeHtml(thumb)}" alt="" class="admin-product-thumb" />
                      <div style="min-width: 0;">
                        <div class="text-subhead font-semibold" style="white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">
                          ${escapeHtml(prod.name)}
                        </div>
                        <div class="text-caption1 text-secondary">
                          ${escapeHtml(catMeta.icon || '🏷️')} ${escapeHtml(catMeta.name)} • ${priceTxt} • <strong>Estoque: ${getEffectiveTotalStock(prod)}</strong>
                        </div>
                        <div class="text-caption2 text-tertiary">
                          Tam: ${(prod.sizes || []).join(', ')}${Array.isArray(prod.images) && prod.images.length > 1 ? ` • 📷 ${prod.images.length} fotos` : ''}
                        </div>
                        ${Array.isArray(prod.colors) && prod.colors.length > 0 ? `
                          <div class="flex items-center flex-wrap gap-1" style="margin-top: 4px;">
                            ${prod.colors.map(col => {
                              let summaryTxt = escapeHtml(col.name);
                              if (colorUsesSizeStocks(col)) {
                                const parts = Object.keys(col.sizeStocks)
                                  .filter(sz => Number(col.sizeStocks[sz]) > 0)
                                  .map(sz => `${escapeHtml(sz)}:${Math.floor(Number(col.sizeStocks[sz]))}`);
                                summaryTxt += parts.length > 0 ? ` (${parts.join(', ')})` : ': 0';
                              } else if (typeof col.stock === 'number' && !isNaN(col.stock)) {
                                summaryTxt += `: ${Math.max(0, Math.floor(col.stock))}`;
                              }
                              return `
                                <span class="admin-selected-color-pill" style="padding: 2px 7px 2px 5px; font-size: 11px;">
                                  <span class="color-swatch-dot is-sm" style="${getColorDotStyle(col.hex)}"></span>
                                  <span>${summaryTxt}</span>
                                </span>
                              `;
                            }).join('')}
                          </div>
                        ` : ''}
                      </div>
                    </div>
                    <div class="flex gap-1">
                      <button type="button" class="hig-btn hig-btn-secondary hig-btn-sm" onclick="App.startEditProduct('${prod.id}')">
                        Editar
                      </button>
                      <button type="button" class="hig-btn hig-btn-destructive hig-btn-sm" onclick="App.handleDeleteProduct('${prod.id}')">
                        Apagar
                      </button>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          `}
        </div>
      </div>
    `;
  }

  /**
   * ABA 2: Gerenciador Dedicado de WhatsApp e Informações de Contato (Requisito 2)
   */
  function renderAdminWhatsappTab() {
    const s = state.settings;
    return `
      <div class="admin-grid">
        <div class="admin-card">
          <h4 class="text-title3" style="margin-bottom: 4px;">💬 Configurar WhatsApp de Pedidos</h4>
          <p class="text-caption1 text-secondary" style="margin-bottom: var(--space-4);">
            Defina para qual número os pedidos dos clientes serão enviados automaticamente após o pré-check-in.
          </p>

          <form onsubmit="App.handleSaveWhatsappSettings(event)">
            <div class="form-group">
              <label class="form-label" for="wa-number">Número do WhatsApp com DDD *</label>
              <input
                type="tel"
                id="wa-number"
                class="form-input"
                placeholder="Ex: 5511999999999"
                value="${escapeHtml(s.whatsapp_number || '')}"
                required
              />
              <div class="form-helper">
                Digite apenas números com o código do Brasil (55) + DDD + Número. Exemplo: <strong>5511987654321</strong>
              </div>
            </div>

            <div class="form-group">
              <label class="form-label" for="wa-greeting">Frase Inicial da Mensagem no WhatsApp</label>
              <input
                type="text"
                id="wa-greeting"
                class="form-input"
                placeholder="Olá! Vi a vitrine online e gostaria de confirmar meu pedido:"
                value="${escapeHtml(s.whatsapp_greeting || 'Olá! Vi a vitrine online e gostaria de confirmar meu pedido:')}"
              />
              <div class="form-helper">
                Essa frase aparece no topo da mensagem que chega para você junto com os itens e endereço do cliente.
              </div>
            </div>

            <div class="form-group">
              <label class="form-label" for="wa-hours">Horário de Atendimento (Opcional)</label>
              <input
                type="text"
                id="wa-hours"
                class="form-input"
                placeholder="Ex: Seg a Sáb • 09h às 19h"
                value="${escapeHtml(s.store_hours || '')}"
              />
            </div>

            <div class="form-group">
              <label class="form-label" for="wa-city">Informação de Entrega / Região (Opcional)</label>
              <input
                type="text"
                id="wa-city"
                class="form-input"
                placeholder="Ex: Entregamos em toda a região"
                value="${escapeHtml(s.store_city || '')}"
              />
            </div>

            <div class="form-group">
              <label class="form-label" for="wa-instagram">Instagram da Loja (Opcional)</label>
              <input
                type="text"
                id="wa-instagram"
                class="form-input"
                placeholder="Ex: @sualoja"
                value="${escapeHtml(s.instagram_url || '')}"
              />
            </div>

            <div class="flex gap-2 flex-wrap">
              <button type="submit" class="hig-btn hig-btn-primary" style="flex: 1;">
                💾 Salvar Contato & WhatsApp
              </button>
              <button type="button" class="hig-btn hig-btn-whatsapp" onclick="App.testWhatsappConnection()">
                📲 Testar Meu WhatsApp Agora
              </button>
            </div>
          </form>
        </div>

        <!-- Prévia em Tempo Real de como a mensagem chega no WhatsApp -->
        <div class="admin-card">
          <h4 class="text-title3" style="margin-bottom: 4px;">📱 Como o Pedido Chega no Seu Celular</h4>
          <p class="text-caption1 text-secondary" style="margin-bottom: var(--space-4);">
            Veja um exemplo de como você receberá a mensagem pronta do comprador:
          </p>

          <div style="background: #DCF8C6; color: #111; padding: 16px; border-radius: 16px; font-size: 14px; line-height: 1.5; box-shadow: var(--shadow-sm);">
            <strong>${escapeHtml(s.whatsapp_greeting || 'Olá! Vi a vitrine online e gostaria de confirmar meu pedido:')}</strong><br/><br/>
            🛍️ <strong>ITENS ESCOLHIDOS:</strong><br/>
            1. <strong>Chinelo Nuvem Slide</strong> (2x)<br/>
            &nbsp;&nbsp;&nbsp;• Numeração: <strong>39/40</strong> | Cor: <strong>Preto</strong> | Valor: R$ 139,80<br/><br/>
            💰 <strong>VALOR TOTAL DA COMPRA:</strong> <strong>R$ 139,80</strong><br/><br/>
            💳 <strong>FORMA DE PAGAMENTO:</strong> <strong>Dinheiro</strong><br/>
            • <strong>Troco:</strong> Sim, troco para <strong>R$ 150,00</strong> (Troco a devolver: R$ 10,20)<br/><br/>
            📋 <strong>MEUS DADOS DE PRÉ-CHECK-IN:</strong><br/>
            • <strong>Nome:</strong> Maria Silva<br/>
            • <strong>Telefone:</strong> (11) 99999-0000<br/>
            • <strong>Endereço:</strong> Rua das Flores, 123 - Centro<br/><br/>
            <span style="font-size: 12px; color: #555;">🔒 <em>Protocolo Criptográfico LGPD: #A9F42C10</em></span>
          </div>
        </div>
      </div>
    `;
  }

  /**
   * ABA 3: Editor Visual Completo de Estrutura & Aparência (100% Intuitivo)
   */
  function renderAdminPersonalizeTab(hideSubTabs = false) {
    const s = state.settings;
    const sub = state.personalizeSubTab || 'identidade';
    const categories = getCategories();
    const benefits = getBenefits();

    return `
      <div class="admin-card">
        <div class="flex items-center justify-between flex-wrap gap-3" style="margin-bottom: var(--space-4);">
          <div>
            <p class="text-footnote text-secondary">
              As mudanças são aplicadas em tempo real na vitrine. Ao terminar, clique em <strong>Salvar Todas as Alterações</strong> no final da página.
            </p>
          </div>
          <button type="button" class="hig-btn hig-btn-ghost hig-btn-sm" onclick="App.resetAppearanceDefaults()">
            ↺ Restaurar Padrão
          </button>
        </div>

        ${hideSubTabs ? '' : `
          <div class="sub-tabs" role="tablist">
            <button type="button" class="sub-tab-btn ${sub === 'identidade' ? 'active' : ''}" onclick="App.switchAdminTab('identidade')">
              🖼️ Identidade & Capa
            </button>
            <button type="button" class="sub-tab-btn ${sub === 'visual' ? 'active' : ''}" onclick="App.switchAdminTab('visual')">
              🎨 Cores, Tema & Vidro
            </button>
            <button type="button" class="sub-tab-btn ${sub === 'estrutura' ? 'active' : ''}" onclick="App.switchAdminTab('estrutura')">
              📐 Estrutura & Avisos
            </button>
            <button type="button" class="sub-tab-btn ${sub === 'categorias' ? 'active' : ''}" onclick="App.switchAdminTab('categorias')">
              🏷️ Categorias (${categories.length})
            </button>
            <button type="button" class="sub-tab-btn ${sub === 'beneficios' ? 'active' : ''}" onclick="App.switchAdminTab('beneficios')">
              ✨ Benefícios (${benefits.length})
            </button>
          </div>
        `}

        <!-- SUB-ABA 1: IDENTIDADE & CAPA (BANNER) -->
        ${sub === 'identidade' ? `
          <div class="flex flex-col gap-3">
            <div class="grid" style="grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: var(--space-3);">
              <div class="form-group">
                <label class="form-label" for="pers-store-name">Nome da Sua Loja *</label>
                <input
                  type="text"
                  id="pers-store-name"
                  class="form-input"
                  value="${escapeHtml(s.store_name)}"
                  oninput="App.previewSetting('store_name', this.value)"
                />
              </div>

              <div class="form-group">
                <label class="form-label" for="pers-store-sub">Slogan / Subtítulo Curto</label>
                <input
                  type="text"
                  id="pers-store-sub"
                  class="form-input"
                  value="${escapeHtml(s.store_subtitle)}"
                  oninput="App.previewSetting('store_subtitle', this.value)"
                />
              </div>
            </div>

            <!-- Upload fácil de Logo -->
            <div class="form-group">
              <label class="form-label">Logo da Loja (Opcional)</label>
              <div class="flex items-center gap-3 flex-wrap">
                <label class="hig-btn hig-btn-secondary hig-btn-sm cursor-pointer">
                  🖼️ Escolher Logo do Aparelho
                  <input type="file" accept="image/*" style="display: none;" onchange="App.handleLogoUpload(event)" />
                </label>
                ${s.logo_url ? `
                  <button type="button" class="hig-btn hig-btn-destructive hig-btn-sm" onclick="App.clearLogo()">
                    Remover Logo
                  </button>
                ` : ''}
              </div>
            </div>

            <!-- Foto de Capa do Banner (Hero) -->
            <div class="form-group">
              <label class="form-label">Foto de Fundo da Capa / Banner (Opcional)</label>
              <div
                class="cover-preview-box"
                style="${s.hero_bg_image ? `background-image: linear-gradient(rgba(0,0,0,0.45), rgba(0,0,0,0.45)), url('${escapeHtml(s.hero_bg_image)}'); color: #fff;` : ''}"
              >
                <span class="text-footnote font-semibold">
                  ${s.hero_bg_image ? '✅ Foto de capa ativa no topo do site' : 'Sem foto de fundo (usando visual limpo Apple HIG)'}
                </span>
              </div>
              <div class="flex items-center gap-2 flex-wrap">
                <label class="hig-btn hig-btn-secondary hig-btn-sm cursor-pointer">
                  📷 Escolher Foto de Capa
                  <input type="file" accept="image/*" style="display: none;" onchange="App.handleHeroCoverUpload(event)" />
                </label>
                ${s.hero_bg_image ? `
                  <button type="button" class="hig-btn hig-btn-destructive hig-btn-sm" onclick="App.clearHeroCover()">
                    Remover Foto de Capa
                  </button>
                ` : ''}
              </div>
            </div>

            <!-- Mídias Laterais do Texto Principal (GIF / Vídeo em Loop / Imagem) -->
            <div class="p-4 bg-tertiary rounded-xl" style="border: 1px solid var(--separator); margin-bottom: var(--space-4);">
              <label class="flex items-center justify-between cursor-pointer" style="margin-bottom: 12px;">
                <div>
                  <div class="text-subhead font-semibold">🎬 GIF / Vídeo / Imagem nas Laterais do Texto Principal</div>
                  <div class="text-caption1 text-secondary">Fica rodando continuamente em loop nas laterais da capa sem atrapalhar a leitura.</div>
                </div>
                <input
                  type="checkbox"
                  ${s.show_hero_sides !== false ? 'checked' : ''}
                  onchange="App.previewSetting('show_hero_sides', this.checked, true)"
                  style="width: 22px; height: 22px; accent-color: var(--brand-accent); -webkit-appearance: checkbox; appearance: auto;"
                />
              </label>

              ${s.show_hero_sides !== false ? `
                <div class="side-media-admin-grid">
                  <!-- Lado Esquerdo -->
                  <div class="side-media-admin-box">
                    <div class="text-footnote font-semibold">⬅️ Mídia da Lateral Esquerda</div>
                    <div class="side-media-preview-mini">
                      ${s.hero_side_left ? buildSideMediaTag(s.hero_side_left, 'Prévia esquerda', true) : '<span>Sem mídia selecionada</span>'}
                    </div>
                    <label class="hig-btn hig-btn-secondary hig-btn-sm cursor-pointer w-full">
                      📁 Trocar (GIF, Vídeo ou Foto)
                      <input type="file" accept="image/*,video/mp4,video/webm,video/quicktime" style="display: none;" onchange="App.handleHeroSideMediaUpload(event, 'left')" />
                    </label>
                    <input
                      type="url"
                      class="form-input"
                      style="min-height: 36px; font-size: 12px;"
                      placeholder="Ou cole o link de um GIF / Vídeo / Foto"
                      value="${(s.hero_side_left || '').startsWith('data:') ? '' : escapeHtml(s.hero_side_left || '')}"
                      onchange="App.previewSetting('hero_side_left', this.value.trim(), true)"
                    />
                    <div class="flex gap-1">
                      <button type="button" class="hig-btn hig-btn-ghost hig-btn-sm" style="flex: 1;" onclick="App.mirrorHeroSideMedia('left')">
                        Espelhar nos 2 lados
                      </button>
                      ${s.hero_side_left ? `
                        <button type="button" class="hig-btn hig-btn-destructive hig-btn-sm" onclick="App.clearHeroSideMedia('left')">
                          Remover
                        </button>
                      ` : ''}
                    </div>
                  </div>

                  <!-- Lado Direito -->
                  <div class="side-media-admin-box">
                    <div class="text-footnote font-semibold">➡️ Mídia da Lateral Direita</div>
                    <div class="side-media-preview-mini">
                      ${s.hero_side_right ? buildSideMediaTag(s.hero_side_right, 'Prévia direita', true) : '<span>Sem mídia selecionada</span>'}
                    </div>
                    <label class="hig-btn hig-btn-secondary hig-btn-sm cursor-pointer w-full">
                      📁 Trocar (GIF, Vídeo ou Foto)
                      <input type="file" accept="image/*,video/mp4,video/webm,video/quicktime" style="display: none;" onchange="App.handleHeroSideMediaUpload(event, 'right')" />
                    </label>
                    <input
                      type="url"
                      class="form-input"
                      style="min-height: 36px; font-size: 12px;"
                      placeholder="Ou cole o link de um GIF / Vídeo / Foto"
                      value="${(s.hero_side_right || '').startsWith('data:') ? '' : escapeHtml(s.hero_side_right || '')}"
                      onchange="App.previewSetting('hero_side_right', this.value.trim(), true)"
                    />
                    <div class="flex gap-1">
                      <button type="button" class="hig-btn hig-btn-ghost hig-btn-sm" style="flex: 1;" onclick="App.mirrorHeroSideMedia('right')">
                        Espelhar nos 2 lados
                      </button>
                      ${s.hero_side_right ? `
                        <button type="button" class="hig-btn hig-btn-destructive hig-btn-sm" onclick="App.clearHeroSideMedia('right')">
                          Remover
                        </button>
                      ` : ''}
                    </div>
                  </div>
                </div>

                <div style="margin-top: 10px; display: flex; justify-content: flex-end;">
                  <button type="button" class="hig-btn hig-btn-ghost hig-btn-sm" onclick="App.restoreDefaultHeroSideMedia()">
                    ↺ Restaurar GIF Padrão da Loja
                  </button>
                </div>
              ` : ''}
            </div>

            <!-- Alinhamento da Capa -->
            <div class="form-group">
              <label class="form-label">Alinhamento dos Textos da Capa</label>
              <div class="option-tile-grid">
                <button type="button" class="option-tile ${(s.hero_align || 'left') === 'left' ? 'active' : ''}" onclick="App.previewSetting('hero_align', 'left', true)">
                  <span class="option-tile-icon">⬅️</span>
                  <span class="option-tile-title">À Esquerda</span>
                  <span class="option-tile-desc">Clássico moderno</span>
                </button>
                <button type="button" class="option-tile ${s.hero_align === 'center' ? 'active' : ''}" onclick="App.previewSetting('hero_align', 'center', true)">
                  <span class="option-tile-icon">↔️</span>
                  <span class="option-tile-title">Centralizado</span>
                  <span class="option-tile-desc">Estilo vitrine/boutique</span>
                </button>
              </div>
            </div>

            <div class="form-group">
              <label class="form-label" for="pers-hero-badge">Selo de Destaque no Topo</label>
              <input
                type="text"
                id="pers-hero-badge"
                class="form-input"
                placeholder="Deixe vazio para ocultar o selo"
                value="${escapeHtml(s.hero_badge || '')}"
                oninput="App.previewSetting('hero_badge', this.value)"
              />
            </div>

            <div class="form-group">
              <label class="form-label" for="pers-hero-title">Frase Principal de Boas-Vindas</label>
              <input
                type="text"
                id="pers-hero-title"
                class="form-input"
                value="${escapeHtml(s.hero_title || '')}"
                oninput="App.previewSetting('hero_title', this.value)"
              />
            </div>

            <div class="form-group">
              <label class="form-label" for="pers-hero-desc">Texto Explicativo da Vitrine</label>
              <textarea
                id="pers-hero-desc"
                class="form-textarea"
                rows="2"
                oninput="App.previewSetting('hero_description', this.value)"
              >${escapeHtml(s.hero_description || '')}</textarea>
            </div>
          </div>
        ` : ''}

        <!-- SUB-ABA 2: CORES, TEMA, FONTE & LIQUID GLASS -->
        ${sub === 'visual' ? `
          <div class="flex flex-col gap-4">
            <!-- Modo de Tema -->
            <div class="form-group">
              <label class="form-label">1. Tema do Site (Claro / Escuro)</label>
              <div class="option-tile-grid">
                <button type="button" class="option-tile ${(s.theme_mode || 'auto') === 'auto' ? 'active' : ''}" onclick="App.previewSetting('theme_mode', 'auto', true)">
                  <span class="option-tile-icon">🌗</span>
                  <span class="option-tile-title">Automático</span>
                  <span class="option-tile-desc">Segue o celular</span>
                </button>
                <button type="button" class="option-tile ${s.theme_mode === 'light' ? 'active' : ''}" onclick="App.previewSetting('theme_mode', 'light', true)">
                  <span class="option-tile-icon">☀️</span>
                  <span class="option-tile-title">Sempre Claro</span>
                  <span class="option-tile-desc">Limpo e luminoso</span>
                </button>
                <button type="button" class="option-tile ${s.theme_mode === 'dark' ? 'active' : ''}" onclick="App.previewSetting('theme_mode', 'dark', true)">
                  <span class="option-tile-icon">🌙</span>
                  <span class="option-tile-title">Sempre Escuro</span>
                  <span class="option-tile-desc">Sofisticado</span>
                </button>
              </div>
            </div>

            <!-- Cor Principal + Seletor Livre -->
            <div class="form-group">
              <label class="form-label">2. Cor Principal dos Botões e Destaques</label>
              <div class="color-swatch-grid">
                ${COLOR_THEMES.map(c => `
                  <button
                    type="button"
                    class="color-swatch-btn ${(s.accent_color || '#007AFF').toLowerCase() === c.hex.toLowerCase() ? 'active' : ''}"
                    onclick="App.previewSetting('accent_color', '${c.hex}', true)"
                  >
                    <span class="swatch-dot" style="background: ${c.hex};"></span>
                    <span>${c.name}</span>
                  </button>
                `).join('')}

                <label class="color-picker-pill" title="Escolher qualquer cor personalizada">
                  <input
                    type="color"
                    value="${escapeHtml(s.accent_color || '#007AFF')}"
                    oninput="App.previewSetting('accent_color', this.value, false)"
                    onchange="App.previewSetting('accent_color', this.value, true)"
                  />
                  <span>🎨 Cor Livre</span>
                </label>
              </div>
            </div>

            <!-- Tom de Fundo da Página -->
            <div class="form-group">
              <label class="form-label">3. Tom do Fundo da Página</label>
              <div class="option-tile-grid">
                <button type="button" class="option-tile ${(s.bg_tint || 'default') === 'default' ? 'active' : ''}" onclick="App.previewSetting('bg_tint', 'default', true)">
                  <span class="option-tile-icon">⚪</span>
                  <span class="option-tile-title">Padrão Apple</span>
                </button>
                <button type="button" class="option-tile ${s.bg_tint === 'warm' ? 'active' : ''}" onclick="App.previewSetting('bg_tint', 'warm', true)">
                  <span class="option-tile-icon">🏜️</span>
                  <span class="option-tile-title">Areia / Creme</span>
                </button>
                <button type="button" class="option-tile ${s.bg_tint === 'cool' ? 'active' : ''}" onclick="App.previewSetting('bg_tint', 'cool', true)">
                  <span class="option-tile-icon">❄️</span>
                  <span class="option-tile-title">Gelo Azulado</span>
                </button>
                <button type="button" class="option-tile ${s.bg_tint === 'rose' ? 'active' : ''}" onclick="App.previewSetting('bg_tint', 'rose', true)">
                  <span class="option-tile-icon">🌸</span>
                  <span class="option-tile-title">Rosé Suave</span>
                </button>
                <button type="button" class="option-tile ${s.bg_tint === 'minimal' ? 'active' : ''}" onclick="App.previewSetting('bg_tint', 'minimal', true)">
                  <span class="option-tile-icon">◻️</span>
                  <span class="option-tile-title">Puro Minimal</span>
                </button>
              </div>
            </div>

            <!-- Tipografia / Estilo de Letra -->
            <div class="form-group">
              <label class="form-label">4. Estilo da Fonte (Letras do Site)</label>
              <div class="option-tile-grid">
                <button type="button" class="option-tile ${(s.font_style || 'apple') === 'apple' ? 'active' : ''}" onclick="App.previewSetting('font_style', 'apple', true)">
                  <span class="option-tile-icon" style="font-family: var(--font-system); font-weight: 700;">Aa</span>
                  <span class="option-tile-title">Moderna Apple</span>
                  <span class="option-tile-desc">Limpa e direta</span>
                </button>
                <button type="button" class="option-tile ${s.font_style === 'editorial' ? 'active' : ''}" onclick="App.previewSetting('font_style', 'editorial', true)">
                  <span class="option-tile-icon" style="font-family: Georgia, serif; font-weight: 700;">Aa</span>
                  <span class="option-tile-title">Elegante Boutique</span>
                  <span class="option-tile-desc">Títulos com serifa</span>
                </button>
                <button type="button" class="option-tile ${s.font_style === 'rounded' ? 'active' : ''}" onclick="App.previewSetting('font_style', 'rounded', true)">
                  <span class="option-tile-icon" style="font-family: var(--font-rounded); font-weight: 700;">Aa</span>
                  <span class="option-tile-title">Arredondada</span>
                  <span class="option-tile-desc">Leve e amigável</span>
                </button>
              </div>
            </div>

            <!-- Intensidade do Liquid Glass -->
            <div class="form-group">
              <label class="form-label">5. Intensidade do Efeito Apple Liquid Glass (Vidro)</label>
              <div class="option-tile-grid">
                <button type="button" class="option-tile ${s.glass_intensity === 'low' ? 'active' : ''}" onclick="App.previewSetting('glass_intensity', 'low', true)">
                  <span class="option-tile-icon">🧊</span>
                  <span class="option-tile-title">Sutil</span>
                  <span class="option-tile-desc">Mais sólido</span>
                </button>
                <button type="button" class="option-tile ${(s.glass_intensity || 'medium') === 'medium' ? 'active' : ''}" onclick="App.previewSetting('glass_intensity', 'medium', true)">
                  <span class="option-tile-icon">💧</span>
                  <span class="option-tile-title">Equilibrado</span>
                  <span class="option-tile-desc">Padrão iOS 26</span>
                </button>
                <button type="button" class="option-tile ${s.glass_intensity === 'high' ? 'active' : ''}" onclick="App.previewSetting('glass_intensity', 'high', true)">
                  <span class="option-tile-icon">✨</span>
                  <span class="option-tile-title">Intenso</span>
                  <span class="option-tile-desc">Bem translúcido</span>
                </button>
              </div>
            </div>
          </div>
        ` : ''}

        <!-- SUB-ABA 3: ESTRUTURA DA VITRINE, FAIXA DE AVISOS & SEÇÕES -->
        ${sub === 'estrutura' ? `
          <div class="flex flex-col gap-4">
            <!-- Layout dos Produtos -->
            <div class="form-group">
              <label class="form-label">1. Formato da Grade de Produtos</label>
              <div class="option-tile-grid">
                <button type="button" class="option-tile ${(s.grid_columns || 'auto') === 'auto' ? 'active' : ''}" onclick="App.previewSetting('grid_columns', 'auto', true)">
                  <span class="option-tile-icon">⊞</span>
                  <span class="option-tile-title">Automático</span>
                  <span class="option-tile-desc">Adapta à tela</span>
                </button>
                <button type="button" class="option-tile ${s.grid_columns === '2' ? 'active' : ''}" onclick="App.previewSetting('grid_columns', '2', true)">
                  <span class="option-tile-icon">◫</span>
                  <span class="option-tile-title">2 por Linha</span>
                  <span class="option-tile-desc">Fotos maiores</span>
                </button>
                <button type="button" class="option-tile ${s.grid_columns === '3' ? 'active' : ''}" onclick="App.previewSetting('grid_columns', '3', true)">
                  <span class="option-tile-icon">▦</span>
                  <span class="option-tile-title">3 por Linha</span>
                  <span class="option-tile-desc">Vitrine equilibrada</span>
                </button>
                <button type="button" class="option-tile ${s.grid_columns === '4' ? 'active' : ''}" onclick="App.previewSetting('grid_columns', '4', true)">
                  <span class="option-tile-icon">▤</span>
                  <span class="option-tile-title">4 por Linha</span>
                  <span class="option-tile-desc">Mais itens na tela</span>
                </button>
                <button type="button" class="option-tile ${s.grid_columns === 'list' ? 'active' : ''}" onclick="App.previewSetting('grid_columns', 'list', true)">
                  <span class="option-tile-icon">☰</span>
                  <span class="option-tile-title">Modo Lista</span>
                  <span class="option-tile-desc">Cartão horizontal</span>
                </button>
              </div>
            </div>

            <!-- Formato das Fotos -->
            <div class="form-group">
              <label class="form-label">2. Proporção das Fotos dos Produtos</label>
              <div class="option-tile-grid">
                <button type="button" class="option-tile ${(s.photo_aspect || '1 / 1') === '1 / 1' ? 'active' : ''}" onclick="App.previewSetting('photo_aspect', '1 / 1', true)">
                  <span class="option-tile-icon">⬜</span>
                  <span class="option-tile-title">Quadrada (1:1)</span>
                  <span class="option-tile-desc">Padrão Instagram</span>
                </button>
                <button type="button" class="option-tile ${s.photo_aspect === '3 / 4' ? 'active' : ''}" onclick="App.previewSetting('photo_aspect', '3 / 4', true)">
                  <span class="option-tile-icon">📱</span>
                  <span class="option-tile-title">Retrato (3:4)</span>
                  <span class="option-tile-desc">Ideal para roupas</span>
                </button>
                <button type="button" class="option-tile ${s.photo_aspect === '4 / 3' ? 'active' : ''}" onclick="App.previewSetting('photo_aspect', '4 / 3', true)">
                  <span class="option-tile-icon">🖼️</span>
                  <span class="option-tile-title">Paisagem (4:3)</span>
                  <span class="option-tile-desc">Ótimo p/ chinelos</span>
                </button>
              </div>
            </div>

            <!-- Estilo dos Cantos -->
            <div class="form-group">
              <label class="form-label">3. Estilo dos Cantos (Cartões e Banner)</label>
              <div class="option-tile-grid">
                <button type="button" class="option-tile ${(s.card_radius || 'rounded') === 'rounded' ? 'active' : ''}" onclick="App.previewSetting('card_radius', 'rounded', true)">
                  <span class="option-tile-icon">⚪</span>
                  <span class="option-tile-title">Arredondado</span>
                  <span class="option-tile-desc">Padrão Apple</span>
                </button>
                <button type="button" class="option-tile ${s.card_radius === 'soft' ? 'active' : ''}" onclick="App.previewSetting('card_radius', 'soft', true)">
                  <span class="option-tile-icon">▢</span>
                  <span class="option-tile-title">Suave</span>
                  <span class="option-tile-desc">Bordas discretas</span>
                </button>
                <button type="button" class="option-tile ${s.card_radius === 'sharp' ? 'active' : ''}" onclick="App.previewSetting('card_radius', 'sharp', true)">
                  <span class="option-tile-icon">⬛</span>
                  <span class="option-tile-title">Reto Editorial</span>
                  <span class="option-tile-desc">Visual revista</span>
                </button>
              </div>
            </div>

            <!-- Faixa de Avisos no Topo -->
            <div class="p-4 bg-tertiary rounded-xl" style="border: 1px solid var(--separator);">
              <label class="flex items-center justify-between cursor-pointer" style="margin-bottom: 10px;">
                <div>
                  <div class="text-subhead font-semibold">📢 Faixa de Avisos no Topo do Site</div>
                  <div class="text-caption1 text-secondary">Exiba promoções, frete grátis ou novidades bem no topo.</div>
                </div>
                <input
                  type="checkbox"
                  ${s.announcement_enabled ? 'checked' : ''}
                  onchange="App.previewSetting('announcement_enabled', this.checked, true)"
                  style="width: 22px; height: 22px; accent-color: var(--brand-accent); -webkit-appearance: checkbox; appearance: auto;"
                />
              </label>

              ${s.announcement_enabled ? `
                <div class="form-group" style="margin-bottom: 10px;">
                  <input
                    type="text"
                    class="form-input"
                    placeholder="Ex: ✨ Frete grátis acima de R$ 150 • Peça no WhatsApp!"
                    value="${escapeHtml(s.announcement_text || '')}"
                    oninput="App.previewSetting('announcement_text', this.value)"
                  />
                </div>
                <div class="flex gap-2 flex-wrap">
                  <button type="button" class="hig-btn hig-btn-sm ${(s.announcement_bg || 'accent') === 'accent' ? 'hig-btn-primary' : 'hig-btn-ghost'}" onclick="App.previewSetting('announcement_bg', 'accent', true)">
                    Cor da Loja
                  </button>
                  <button type="button" class="hig-btn hig-btn-sm ${s.announcement_bg === 'dark' ? 'hig-btn-primary' : 'hig-btn-ghost'}" onclick="App.previewSetting('announcement_bg', 'dark', true)">
                    Preto Elegante
                  </button>
                  <button type="button" class="hig-btn hig-btn-sm ${s.announcement_bg === 'green' ? 'hig-btn-primary' : 'hig-btn-ghost'}" onclick="App.previewSetting('announcement_bg', 'green', true)">
                    Verde Destaque
                  </button>
                </div>
              ` : ''}
            </div>

            <!-- Ligar/Desligar Seções e Comportamentos -->
            <div>
              <label class="form-label">4. Mostrar ou Ocultar Partes do Site</label>

              <label class="toggle-switch-row">
                <div>
                  <div class="text-subhead font-semibold">Mostrar Banner / Capa de Boas-Vindas</div>
                  <div class="text-caption1 text-secondary">Desative se quiser ir direto para os produtos</div>
                </div>
                <input type="checkbox" ${s.show_hero !== false ? 'checked' : ''} onchange="App.previewSetting('show_hero', this.checked, true)" />
              </label>

              <label class="toggle-switch-row">
                <div>
                  <div class="text-subhead font-semibold">Mostrar Faixa de Benefícios (WhatsApp, Entrega, LGPD)</div>
                  <div class="text-caption1 text-secondary">Barra de vantagens logo abaixo da capa</div>
                </div>
                <input type="checkbox" ${s.show_benefits_bar !== false ? 'checked' : ''} onchange="App.previewSetting('show_benefits_bar', this.checked, true)" />
              </label>

              <label class="toggle-switch-row">
                <div>
                  <div class="text-subhead font-semibold">Mostrar Atalhos Circulares de Departamentos</div>
                  <div class="text-caption1 text-secondary">Círculos "Navegue por Departamento" acima da vitrine</div>
                </div>
                <input type="checkbox" ${s.show_category_circles !== false ? 'checked' : ''} onchange="App.previewSetting('show_category_circles', this.checked, true)" />
              </label>

              <label class="toggle-switch-row">
                <div>
                  <div class="text-subhead font-semibold">Mostrar Barra de Busca</div>
                  <div class="text-caption1 text-secondary">Permite ao cliente pesquisar o nome do produto</div>
                </div>
                <input type="checkbox" ${s.show_search !== false ? 'checked' : ''} onchange="App.previewSetting('show_search', this.checked, true)" />
              </label>

              <label class="toggle-switch-row">
                <div>
                  <div class="text-subhead font-semibold">Mostrar Botões de Categorias</div>
                  <div class="text-caption1 text-secondary">Filtro rápido entre categorias da loja</div>
                </div>
                <input type="checkbox" ${s.show_category_bar !== false ? 'checked' : ''} onchange="App.previewSetting('show_category_bar', this.checked, true)" />
              </label>

              <label class="toggle-switch-row">
                <div>
                  <div class="text-subhead font-semibold">Mostrar Rodapé no Final da Página</div>
                  <div class="text-caption1 text-secondary">Nome da loja e botão de privacidade LGPD no fim da página</div>
                </div>
                <input type="checkbox" ${s.show_footer !== false ? 'checked' : ''} onchange="App.previewSetting('show_footer', this.checked, true)" />
              </label>

              <label class="toggle-switch-row">
                <div>
                  <div class="text-subhead font-semibold">Mostrar Preços na Vitrine</div>
                  <div class="text-caption1 text-secondary">Se desmarcar, os produtos ficam "sob consulta"</div>
                </div>
                <input type="checkbox" ${s.show_prices !== false ? 'checked' : ''} onchange="App.previewSetting('show_prices', this.checked, true)" />
              </label>

              <label class="toggle-switch-row">
                <div>
                  <div class="text-subhead font-semibold">Permitir Sacola com Vários Itens</div>
                  <div class="text-caption1 text-secondary">O cliente pode escolher mais de 1 peça no mesmo pedido</div>
                </div>
                <input type="checkbox" ${s.allow_multiple_items !== false ? 'checked' : ''} onchange="App.previewSetting('allow_multiple_items', this.checked, true)" />
              </label>
            </div>
          </div>
        ` : ''}

        <!-- SUB-ABA 4: CATEGORIAS, MOLDURAS E FOTOS DE DEPARTAMENTO -->
        ${sub === 'categorias' ? `
          <div class="flex flex-col gap-4">
            <!-- 1. Estilo da Moldura dos Ícones de Departamento -->
            <div class="p-4 bg-tertiary rounded-xl" style="border: 1px solid var(--separator);">
              <div class="text-subhead font-semibold" style="margin-bottom: 4px;">🖼️ Moldura & Estilo dos Ícones de Departamento</div>
              <p class="text-caption1 text-secondary" style="margin-bottom: 14px;">
                Escolha o formato da moldura, o estilo da borda e o tamanho dos ícones de "Navegue por Departamento".
              </p>

              <!-- Formato da Moldura -->
              <div class="form-group">
                <label class="form-label">1. Formato da Moldura</label>
                <div class="option-tile-grid">
                  <button type="button" class="option-tile ${(s.dept_frame_shape || 'circle') === 'circle' ? 'active' : ''}" onclick="App.previewSetting('dept_frame_shape', 'circle', true)">
                    <span class="option-tile-icon">⭕</span>
                    <span class="option-tile-title">Redondo</span>
                    <span class="option-tile-desc">Estilo Stories</span>
                  </button>
                  <button type="button" class="option-tile ${s.dept_frame_shape === 'squircle' ? 'active' : ''}" onclick="App.previewSetting('dept_frame_shape', 'squircle', true)">
                    <span class="option-tile-icon">🔲</span>
                    <span class="option-tile-title">Arredondado</span>
                    <span class="option-tile-desc">Apple Squircle</span>
                  </button>
                  <button type="button" class="option-tile ${s.dept_frame_shape === 'square' ? 'active' : ''}" onclick="App.previewSetting('dept_frame_shape', 'square', true)">
                    <span class="option-tile-icon">⬛</span>
                    <span class="option-tile-title">Quadrado</span>
                    <span class="option-tile-desc">Editorial reto</span>
                  </button>
                  <button type="button" class="option-tile ${s.dept_frame_shape === 'portrait' ? 'active' : ''}" onclick="App.previewSetting('dept_frame_shape', 'portrait', true)">
                    <span class="option-tile-icon">📱</span>
                    <span class="option-tile-title">Retrato 3:4</span>
                    <span class="option-tile-desc">Lookbook vertical</span>
                  </button>
                  <button type="button" class="option-tile ${s.dept_frame_shape === 'frameless' ? 'active' : ''}" onclick="App.previewSetting('dept_frame_shape', 'frameless', true)">
                    <span class="option-tile-icon">✨</span>
                    <span class="option-tile-title">Sem Moldura</span>
                    <span class="option-tile-desc">Livre / aberto</span>
                  </button>
                </div>
              </div>

              <!-- Estilo da Borda -->
              <div class="form-group">
                <label class="form-label">2. Estilo da Borda</label>
                <div class="option-tile-grid">
                  <button type="button" class="option-tile ${(s.dept_frame_border || 'solid') === 'solid' ? 'active' : ''}" onclick="App.previewSetting('dept_frame_border', 'solid', true)">
                    <span class="option-tile-icon">○</span>
                    <span class="option-tile-title">Sólida Limpa</span>
                  </button>
                  <button type="button" class="option-tile ${s.dept_frame_border === 'accent' ? 'active' : ''}" onclick="App.previewSetting('dept_frame_border', 'accent', true)">
                    <span class="option-tile-icon">🔴</span>
                    <span class="option-tile-title">Cor da Loja</span>
                  </button>
                  <button type="button" class="option-tile ${s.dept_frame_border === 'double' ? 'active' : ''}" onclick="App.previewSetting('dept_frame_border', 'double', true)">
                    <span class="option-tile-icon">◎</span>
                    <span class="option-tile-title">Aro Duplo</span>
                  </button>
                  <button type="button" class="option-tile ${s.dept_frame_border === 'glass' ? 'active' : ''}" onclick="App.previewSetting('dept_frame_border', 'glass', true)">
                    <span class="option-tile-icon">💧</span>
                    <span class="option-tile-title">Liquid Glass</span>
                  </button>
                  <button type="button" class="option-tile ${s.dept_frame_border === 'none' ? 'active' : ''}" onclick="App.previewSetting('dept_frame_border', 'none', true)">
                    <span class="option-tile-icon">◌</span>
                    <span class="option-tile-title">Sem Borda</span>
                  </button>
                </div>
              </div>

              <!-- Tamanho dos Ícones -->
              <div class="form-group" style="margin-bottom: 0;">
                <label class="form-label">3. Tamanho dos Ícones</label>
                <div class="option-tile-grid">
                  <button type="button" class="option-tile ${s.dept_icon_size === 'sm' ? 'active' : ''}" onclick="App.previewSetting('dept_icon_size', 'sm', true)">
                    <span class="option-tile-title">Compacto</span>
                    <span class="option-tile-desc">68 px</span>
                  </button>
                  <button type="button" class="option-tile ${(s.dept_icon_size || 'md') === 'md' ? 'active' : ''}" onclick="App.previewSetting('dept_icon_size', 'md', true)">
                    <span class="option-tile-title">Médio (Padrão)</span>
                    <span class="option-tile-desc">86 px</span>
                  </button>
                  <button type="button" class="option-tile ${s.dept_icon_size === 'lg' ? 'active' : ''}" onclick="App.previewSetting('dept_icon_size', 'lg', true)">
                    <span class="option-tile-title">Grande Destaque</span>
                    <span class="option-tile-desc">112 px</span>
                  </button>
                </div>
              </div>
            </div>

            <!-- 2. Foto / Ícone do Departamento "Todos" -->
            <div class="category-edit-row">
              <div class="flex items-center gap-3 flex-wrap">
                <div class="cat-admin-media-preview">
                  ${s.all_category_image
                    ? `<img src="${escapeHtml(s.all_category_image)}" alt="Todos" />`
                    : escapeHtml(s.all_category_icon || '🛍️')}
                </div>
                <div style="flex: 1; min-width: 180px;">
                  <div class="text-subhead font-semibold">Departamento "Todos os Produtos"</div>
                  <div class="text-caption1 text-secondary">Coloque uma foto da loja ou escolha um emoji.</div>
                </div>
                <div class="flex items-center gap-2 flex-wrap">
                  <input
                    type="text"
                    class="form-input text-center"
                    style="width: 58px; min-height: 36px; padding: 4px;"
                    value="${escapeHtml(s.all_category_icon || '🛍️')}"
                    title="Emoji padrão"
                    onchange="App.previewSetting('all_category_icon', this.value.trim() || '🛍️', true)"
                  />
                  <label class="hig-btn hig-btn-secondary hig-btn-sm cursor-pointer">
                    📷 Foto
                    <input type="file" accept="image/*" style="display: none;" onchange="App.handleAllCategoryImageUpload(event)" />
                  </label>
                  ${s.all_category_image ? `
                    <button type="button" class="hig-btn hig-btn-destructive hig-btn-sm" onclick="App.clearAllCategoryImage()">
                      Remover Foto
                    </button>
                  ` : ''}
                </div>
              </div>
            </div>

            <!-- 3. Lista de Categorias Existentes (com Foto, Ícone, Nome e Tamanhos) -->
            <div>
              <label class="form-label">Departamentos da Loja (Toque em 📷 Foto para trocar o ícone por uma imagem)</label>
              ${categories.map((cat, idx) => `
                <div class="category-edit-row">
                  <div class="flex items-center gap-3 flex-wrap" style="margin-bottom: 10px;">
                    <div class="cat-admin-media-preview">
                      ${cat.image
                        ? `<img src="${escapeHtml(cat.image)}" alt="${escapeHtml(cat.name)}" />`
                        : escapeHtml(cat.icon || '🏷️')}
                    </div>
                    <div class="flex items-center gap-2 flex-wrap" style="flex: 1;">
                      <label class="hig-btn hig-btn-secondary hig-btn-sm cursor-pointer">
                        📷 ${cat.image ? 'Trocar Foto' : 'Colocar Foto'}
                        <input type="file" accept="image/*" style="display: none;" onchange="App.handleCategoryImageUpload(event, ${idx})" />
                      </label>
                      ${cat.image ? `
                        <button type="button" class="hig-btn hig-btn-destructive hig-btn-sm" onclick="App.clearCategoryImage(${idx})">
                          Usar Emoji
                        </button>
                      ` : ''}
                    </div>
                  </div>

                  <div class="grid" style="grid-template-columns: 74px 1fr 1fr; gap: 8px; margin-bottom: 8px;">
                    <div>
                      <label class="form-label" style="font-size: 11px;">Emoji</label>
                      <input
                        type="text"
                        class="form-input text-center"
                        value="${escapeHtml(cat.icon || '🏷️')}"
                        onchange="App.updateCategoryField(${idx}, 'icon', this.value)"
                      />
                    </div>
                    <div>
                      <label class="form-label" style="font-size: 11px;">Nome da Categoria</label>
                      <input
                        type="text"
                        class="form-input"
                        value="${escapeHtml(cat.name)}"
                        onchange="App.updateCategoryField(${idx}, 'name', this.value)"
                      />
                    </div>
                    <div>
                      <label class="form-label" style="font-size: 11px;">Tipo de Medida</label>
                      <input
                        type="text"
                        class="form-input"
                        placeholder="Ex: Tamanho / Numeração"
                        value="${escapeHtml(cat.sizeLabel || 'Tamanho')}"
                        onchange="App.updateCategoryField(${idx}, 'sizeLabel', this.value)"
                      />
                    </div>
                  </div>
                  <div class="flex items-end gap-2" style="margin-bottom: 10px;">
                    <div style="flex: 1;">
                      <label class="form-label" style="font-size: 11px;">Tamanhos / Numerações Padrão (separados por vírgula)</label>
                      <input
                        type="text"
                        class="form-input"
                        value="${escapeHtml((cat.defaultSizes || []).join(', '))}"
                        onchange="App.updateCategorySizes(${idx}, this.value)"
                      />
                      <div class="flex flex-wrap gap-1" style="margin-top: 6px;">
                        <button type="button" class="hig-btn hig-btn-ghost hig-btn-sm" style="min-height: 26px; padding: 2px 8px; font-size: 11px;" onclick="App.applyCategorySizePreset(${idx}, 'roupas')">👕 PP a XG</button>
                        <button type="button" class="hig-btn hig-btn-ghost hig-btn-sm" style="min-height: 26px; padding: 2px 8px; font-size: 11px;" onclick="App.applyCategorySizePreset(${idx}, 'calcados')">🩴 33/34 a 43/44</button>
                        <button type="button" class="hig-btn hig-btn-ghost hig-btn-sm" style="min-height: 26px; padding: 2px 8px; font-size: 11px;" onclick="App.applyCategorySizePreset(${idx}, 'unico')">🏷️ Único</button>
                      </div>
                    </div>
                    ${categories.length > 1 ? `
                      <button type="button" class="hig-btn hig-btn-destructive hig-btn-sm" onclick="App.deleteCategory(${idx})" title="Remover categoria">
                        Apagar
                      </button>
                    ` : ''}
                  </div>

                  <!-- Cores Padrão da Categoria (opcional — ativa em todas as categorias) -->
                  <div>
                    <label class="form-label" style="font-size: 11px; margin-bottom: 6px;">🎨 Cores Padrão da Categoria (Opcional — pré-carregadas ao cadastrar itens)</label>
                    <div class="flex flex-wrap gap-1">
                      ${PRODUCT_COLOR_PALETTE.slice(0, 14).map(col => {
                        const isCatCol = Array.isArray(cat.defaultColors) && cat.defaultColors.some(c => (c.name || c).toLowerCase() === col.name.toLowerCase());
                        return `
                          <button
                            type="button"
                            class="card-color-btn ${isCatCol ? 'selected' : ''}"
                            onclick="App.toggleCategoryDefaultColor(${idx}, '${escapeHtml(col.name)}', '${escapeHtml(col.hex)}')"
                            title="${escapeHtml(col.name)}"
                          >
                            <span class="color-swatch-dot is-sm" style="${getColorDotStyle(col.hex)}"></span>
                            <span>${escapeHtml(col.name)}</span>
                          </button>
                        `;
                      }).join('')}
                    </div>
                  </div>
                </div>
              `).join('')}
            </div>

            <!-- 4. Adicionar Nova Categoria (já com Cor + Tamanho completos) -->
            <div class="p-4 bg-tertiary rounded-xl" style="border: 1px dashed var(--separator-opaque);">
              <div class="text-subhead font-semibold" style="margin-bottom: 4px;">➕ Criar Nova Categoria</div>
              <p class="text-caption1 text-secondary" style="margin-bottom: 10px;">
                Toda nova categoria já nasce com seleção completa de <strong>Cores + Tamanhos + Estoque por Cor e Tamanho</strong>.
              </p>
              <div class="grid" style="grid-template-columns: 74px 1fr 1fr; gap: 8px; margin-bottom: 8px;">
                <div>
                  <label class="form-label" style="font-size: 11px;">Emoji</label>
                  <input type="text" id="new-cat-icon" class="form-input text-center" value="👗" />
                </div>
                <div>
                  <label class="form-label" style="font-size: 11px;">Nome *</label>
                  <input type="text" id="new-cat-name" class="form-input" placeholder="Ex: Moda Praia, Bolsas, Lingerie" />
                </div>
                <div>
                  <label class="form-label" style="font-size: 11px;">Medida</label>
                  <input type="text" id="new-cat-sizelabel" class="form-input" placeholder="Ex: Tamanho ou Numeração" value="Tamanho" />
                </div>
              </div>
              <div class="form-group" style="margin-bottom: 10px;">
                <label class="form-label" style="font-size: 11px;">Tamanhos / Numerações Padrão (separados por vírgula)</label>
                <input type="text" id="new-cat-sizes" class="form-input" value="PP, P, M, G, GG, XG" placeholder="Ex: PP, P, M, G, GG ou 33/34, 35/36, 37/38" />
                <div class="flex flex-wrap gap-1" style="margin-top: 6px;">
                  <button type="button" class="hig-btn hig-btn-ghost hig-btn-sm" style="min-height: 26px; padding: 2px 8px; font-size: 11px;" onclick="App.applyNewCategorySizePreset('roupas')">👕 PP a XG</button>
                  <button type="button" class="hig-btn hig-btn-ghost hig-btn-sm" style="min-height: 26px; padding: 2px 8px; font-size: 11px;" onclick="App.applyNewCategorySizePreset('calcados')">🩴 33/34 a 43/44</button>
                  <button type="button" class="hig-btn hig-btn-ghost hig-btn-sm" style="min-height: 26px; padding: 2px 8px; font-size: 11px;" onclick="App.applyNewCategorySizePreset('unico')">🏷️ Único</button>
                </div>
              </div>
              <div class="form-group" style="margin-bottom: 10px;">
                <label class="form-label" style="font-size: 11px; margin-bottom: 6px;">🎨 Cores Padrão da Nova Categoria (Opcional)</label>
                <div class="flex flex-wrap gap-1" id="new-cat-colors-picker">
                  ${PRODUCT_COLOR_PALETTE.slice(0, 14).map(col => {
                    const isSel = pendingNewCategoryColors.some(c => c.name.toLowerCase() === col.name.toLowerCase());
                    return `
                      <button
                        type="button"
                        class="card-color-btn ${isSel ? 'selected' : ''}"
                        onclick="App.toggleNewCategoryColor('${escapeHtml(col.name)}', '${escapeHtml(col.hex)}')"
                        title="${escapeHtml(col.name)}"
                      >
                        <span class="color-swatch-dot is-sm" style="${getColorDotStyle(col.hex)}"></span>
                        <span>${escapeHtml(col.name)}</span>
                      </button>
                    `;
                  }).join('')}
                </div>
              </div>
              <div class="flex items-center gap-2 flex-wrap" style="margin-bottom: 10px;">
                <label class="hig-btn hig-btn-ghost hig-btn-sm cursor-pointer">
                  📷 Anexar Foto do Departamento (Opcional)
                  <input type="file" accept="image/*" style="display: none;" onchange="App.handleNewCategoryImageUpload(event)" />
                </label>
                <span id="new-cat-photo-status" class="text-caption1 text-secondary"></span>
              </div>
              <div style="margin-bottom: 12px;">
                <span class="text-caption2 text-secondary">Ou toque para escolher um emoji rápido:</span>
                <div class="emoji-picker-strip">
                  ${CATEGORY_EMOJIS.map(em => `
                    <button type="button" class="emoji-btn" onclick="App.pickNewCategoryEmoji('${em}')">${em}</button>
                  `).join('')}
                </div>
              </div>
              <button type="button" class="hig-btn hig-btn-secondary hig-btn-sm w-full" onclick="App.addNewCategory()">
                + Adicionar Categoria à Loja
              </button>
            </div>
          </div>
        ` : ''}

        <!-- SUB-ABA 5: FAIXA DE BENEFÍCIOS (MOLDURAS, FOTOS E TEXTOS) -->
        ${sub === 'beneficios' ? `
          <div class="flex flex-col gap-4">
            <!-- Ativar/Desativar Faixa de Benefícios -->
            <label class="toggle-switch-row" style="margin-bottom: 0;">
              <div>
                <div class="text-subhead font-semibold">Mostrar Faixa de Benefícios abaixo do Banner</div>
                <div class="text-caption1 text-secondary">Ative ou oculte os cartões de vantagens da loja</div>
              </div>
              <input type="checkbox" ${s.show_benefits_bar !== false ? 'checked' : ''} onchange="App.previewSetting('show_benefits_bar', this.checked, true)" />
            </label>

            <!-- 1. Estilo dos Cartões e Molduras dos Ícones -->
            <div class="p-4 bg-tertiary rounded-xl" style="border: 1px solid var(--separator);">
              <div class="text-subhead font-semibold" style="margin-bottom: 4px;">🖼️ Moldura & Aparência dos Cartões de Benefícios</div>
              <p class="text-caption1 text-secondary" style="margin-bottom: 14px;">
                Personalize o visual dos cartões, a moldura dos ícones/fotos e o tamanho com prévia em tempo real.
              </p>

              <!-- Estilo do Cartão -->
              <div class="form-group">
                <label class="form-label">1. Estilo do Cartão</label>
                <div class="option-tile-grid">
                  <button type="button" class="option-tile ${(s.benefits_card_style || 'card') === 'card' ? 'active' : ''}" onclick="App.previewSetting('benefits_card_style', 'card', true)">
                    <span class="option-tile-icon">▭</span>
                    <span class="option-tile-title">Cartão Limpo</span>
                    <span class="option-tile-desc">Sólido padrão</span>
                  </button>
                  <button type="button" class="option-tile ${s.benefits_card_style === 'glass' ? 'active' : ''}" onclick="App.previewSetting('benefits_card_style', 'glass', true)">
                    <span class="option-tile-icon">💧</span>
                    <span class="option-tile-title">Liquid Glass</span>
                    <span class="option-tile-desc">Vidro translúcido</span>
                  </button>
                  <button type="button" class="option-tile ${s.benefits_card_style === 'accent' ? 'active' : ''}" onclick="App.previewSetting('benefits_card_style', 'accent', true)">
                    <span class="option-tile-icon">🔴</span>
                    <span class="option-tile-title">Borda Colorida</span>
                    <span class="option-tile-desc">Cor da loja</span>
                  </button>
                  <button type="button" class="option-tile ${s.benefits_card_style === 'minimal' ? 'active' : ''}" onclick="App.previewSetting('benefits_card_style', 'minimal', true)">
                    <span class="option-tile-icon">✨</span>
                    <span class="option-tile-title">Sem Cartão</span>
                    <span class="option-tile-desc">Livre na faixa</span>
                  </button>
                </div>
              </div>

              <!-- Formato da Moldura do Ícone -->
              <div class="form-group">
                <label class="form-label">2. Formato da Moldura do Ícone / Foto</label>
                <div class="option-tile-grid">
                  <button type="button" class="option-tile ${(s.benefits_icon_shape || 'circle') === 'circle' ? 'active' : ''}" onclick="App.previewSetting('benefits_icon_shape', 'circle', true)">
                    <span class="option-tile-icon">⭕</span>
                    <span class="option-tile-title">Redondo</span>
                  </button>
                  <button type="button" class="option-tile ${s.benefits_icon_shape === 'squircle' ? 'active' : ''}" onclick="App.previewSetting('benefits_icon_shape', 'squircle', true)">
                    <span class="option-tile-icon">🔲</span>
                    <span class="option-tile-title">Arredondado</span>
                  </button>
                  <button type="button" class="option-tile ${s.benefits_icon_shape === 'square' ? 'active' : ''}" onclick="App.previewSetting('benefits_icon_shape', 'square', true)">
                    <span class="option-tile-icon">⬛</span>
                    <span class="option-tile-title">Quadrado</span>
                  </button>
                  <button type="button" class="option-tile ${s.benefits_icon_shape === 'frameless' ? 'active' : ''}" onclick="App.previewSetting('benefits_icon_shape', 'frameless', true)">
                    <span class="option-tile-icon">✨</span>
                    <span class="option-tile-title">Sem Moldura</span>
                  </button>
                </div>
              </div>

              <!-- Estilo da Borda do Ícone -->
              <div class="form-group">
                <label class="form-label">3. Borda da Moldura do Ícone</label>
                <div class="option-tile-grid">
                  <button type="button" class="option-tile ${(s.benefits_icon_border || 'soft') === 'soft' ? 'active' : ''}" onclick="App.previewSetting('benefits_icon_border', 'soft', true)">
                    <span class="option-tile-icon">○</span>
                    <span class="option-tile-title">Suave</span>
                  </button>
                  <button type="button" class="option-tile ${s.benefits_icon_border === 'accent' ? 'active' : ''}" onclick="App.previewSetting('benefits_icon_border', 'accent', true)">
                    <span class="option-tile-icon">🔴</span>
                    <span class="option-tile-title">Cor da Loja</span>
                  </button>
                  <button type="button" class="option-tile ${s.benefits_icon_border === 'double' ? 'active' : ''}" onclick="App.previewSetting('benefits_icon_border', 'double', true)">
                    <span class="option-tile-icon">◎</span>
                    <span class="option-tile-title">Aro Duplo</span>
                  </button>
                  <button type="button" class="option-tile ${s.benefits_icon_border === 'glass' ? 'active' : ''}" onclick="App.previewSetting('benefits_icon_border', 'glass', true)">
                    <span class="option-tile-icon">💧</span>
                    <span class="option-tile-title">Liquid Glass</span>
                  </button>
                  <button type="button" class="option-tile ${s.benefits_icon_border === 'none' ? 'active' : ''}" onclick="App.previewSetting('benefits_icon_border', 'none', true)">
                    <span class="option-tile-icon">◌</span>
                    <span class="option-tile-title">Sem Borda</span>
                  </button>
                </div>
              </div>

              <!-- Tamanho do Ícone -->
              <div class="form-group" style="margin-bottom: 0;">
                <label class="form-label">4. Tamanho do Ícone / Foto</label>
                <div class="option-tile-grid">
                  <button type="button" class="option-tile ${s.benefits_icon_size === 'sm' ? 'active' : ''}" onclick="App.previewSetting('benefits_icon_size', 'sm', true)">
                    <span class="option-tile-title">Compacto</span>
                    <span class="option-tile-desc">36 px</span>
                  </button>
                  <button type="button" class="option-tile ${(s.benefits_icon_size || 'md') === 'md' ? 'active' : ''}" onclick="App.previewSetting('benefits_icon_size', 'md', true)">
                    <span class="option-tile-title">Médio (Padrão)</span>
                    <span class="option-tile-desc">46 px</span>
                  </button>
                  <button type="button" class="option-tile ${s.benefits_icon_size === 'lg' ? 'active' : ''}" onclick="App.previewSetting('benefits_icon_size', 'lg', true)">
                    <span class="option-tile-title">Grande</span>
                    <span class="option-tile-desc">58 px</span>
                  </button>
                </div>
              </div>
            </div>

            <!-- 2. Editar Itens da Faixa de Benefícios (Foto, Emoji, Título, Subtítulo) -->
            <div>
              <label class="form-label">Cartões de Benefícios Ativos (Troque fotos, emojis e textos)</label>
              ${benefits.map((ben, idx) => `
                <div class="category-edit-row">
                  <div class="flex items-center gap-3 flex-wrap" style="margin-bottom: 10px;">
                    <div class="cat-admin-media-preview">
                      ${ben.image
                        ? `<img src="${escapeHtml(ben.image)}" alt="${escapeHtml(ben.title)}" />`
                        : escapeHtml(ben.icon || '✨')}
                    </div>
                    <div class="flex items-center gap-2 flex-wrap" style="flex: 1;">
                      <label class="hig-btn hig-btn-secondary hig-btn-sm cursor-pointer">
                        📷 ${ben.image ? 'Trocar Foto' : 'Colocar Foto'}
                        <input type="file" accept="image/*" style="display: none;" onchange="App.handleBenefitImageUpload(event, ${idx})" />
                      </label>
                      ${ben.image ? `
                        <button type="button" class="hig-btn hig-btn-destructive hig-btn-sm" onclick="App.clearBenefitImage(${idx})">
                          Usar Emoji
                        </button>
                      ` : ''}
                      ${benefits.length > 1 ? `
                        <button type="button" class="hig-btn hig-btn-ghost hig-btn-sm" onclick="App.deleteBenefit(${idx})" title="Apagar cartão">
                          🗑️ Apagar
                        </button>
                      ` : ''}
                    </div>
                  </div>

                  <div class="grid" style="grid-template-columns: 74px 1fr 1fr; gap: 8px; margin-bottom: 8px;">
                    <div>
                      <label class="form-label" style="font-size: 11px;">Emoji</label>
                      <input
                        type="text"
                        class="form-input text-center"
                        value="${escapeHtml(ben.icon || '✨')}"
                        onchange="App.updateBenefitField(${idx}, 'icon', this.value)"
                      />
                    </div>
                    <div>
                      <label class="form-label" style="font-size: 11px;">Título</label>
                      <input
                        type="text"
                        class="form-input"
                        value="${escapeHtml(ben.title)}"
                        oninput="App.updateBenefitField(${idx}, 'title', this.value)"
                      />
                    </div>
                    <div>
                      <label class="form-label" style="font-size: 11px;">Ação ao clicar</label>
                      <select class="form-select" onchange="App.updateBenefitField(${idx}, 'action', this.value)">
                        <option value="none" ${(ben.action || 'none') === 'none' ? 'selected' : ''}>Apenas informativo</option>
                        <option value="whatsapp" ${ben.action === 'whatsapp' ? 'selected' : ''}>Abrir WhatsApp</option>
                        <option value="lgpd" ${ben.action === 'lgpd' ? 'selected' : ''}>Abrir Central LGPD</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label class="form-label" style="font-size: 11px;">Subtítulo / Descrição Curta</label>
                    <input
                      type="text"
                      class="form-input"
                      value="${escapeHtml(ben.subtitle || '')}"
                      oninput="App.updateBenefitField(${idx}, 'subtitle', this.value)"
                    />
                  </div>
                </div>
              `).join('')}
            </div>

            <!-- 3. Adicionar Novo Cartão de Benefício -->
            <div class="p-4 bg-tertiary rounded-xl" style="border: 1px dashed var(--separator-opaque);">
              <div class="text-subhead font-semibold" style="margin-bottom: 10px;">➕ Adicionar Novo Benefício / Destaque</div>
              <div class="grid" style="grid-template-columns: 74px 1fr; gap: 8px; margin-bottom: 8px;">
                <div>
                  <label class="form-label" style="font-size: 11px;">Emoji</label>
                  <input type="text" id="new-ben-icon" class="form-input text-center" value="🎁" />
                </div>
                <div>
                  <label class="form-label" style="font-size: 11px;">Título *</label>
                  <input type="text" id="new-ben-title" class="form-input" placeholder="Ex: Troca Garantida ou Desconto no Pix" />
                </div>
              </div>
              <div class="form-group" style="margin-bottom: 8px;">
                <label class="form-label" style="font-size: 11px;">Descrição Curta</label>
                <input type="text" id="new-ben-sub" class="form-input" placeholder="Ex: Consulte condições no WhatsApp" />
              </div>
              <div class="flex items-center gap-2 flex-wrap" style="margin-bottom: 10px;">
                <label class="hig-btn hig-btn-ghost hig-btn-sm cursor-pointer">
                  📷 Anexar Foto / Ícone (Opcional)
                  <input type="file" accept="image/*" style="display: none;" onchange="App.handleNewBenefitImageUpload(event)" />
                </label>
                <span id="new-ben-photo-status" class="text-caption1 text-secondary"></span>
              </div>
              <div style="margin-bottom: 12px;">
                <span class="text-caption2 text-secondary">Ou toque para escolher um emoji rápido:</span>
                <div class="emoji-picker-strip">
                  ${BENEFIT_EMOJIS.map(em => `
                    <button type="button" class="emoji-btn" onclick="App.pickNewBenefitEmoji('${em}')">${em}</button>
                  `).join('')}
                </div>
              </div>
              <button type="button" class="hig-btn hig-btn-secondary hig-btn-sm w-full" onclick="App.addNewBenefit()">
                + Adicionar Cartão de Benefício
              </button>
            </div>
          </div>
        ` : ''}

        <!-- SUB-ABA 6: MOLDURAS & FOTOS DOS ÍCONES DE ATENDIMENTO & SISTEMA (VITRINE + ADMIN) -->
        ${sub === 'system_icons' ? (() => {
          const sysIcons = getSystemIcons();
          return `
            <div class="flex flex-col gap-4">
              <!-- Prévia em Tempo Real -->
              <div class="p-4 bg-tertiary rounded-xl" style="border: 1px solid var(--separator);">
                <div class="text-subhead font-semibold" style="margin-bottom: 4px;">👁️ Prévia em Tempo Real</div>
                <p class="text-caption1 text-secondary" style="margin-bottom: 12px;">
                  Veja como os ícones aparecem no topo/rodapé da vitrine e na barra lateral em <strong>Atendimento &amp; Sistema</strong>:
                </p>
                <div class="sys-icons-preview-bar">
                  ${SYSTEM_ICONS_META.map(meta => `
                    <div class="sys-icons-preview-pill">
                      <span class="sys-icon-frame">${renderSystemIconInner(meta.key)}</span>
                      <span>${escapeHtml(meta.label.split(' ')[0])}</span>
                    </div>
                  `).join('')}
                </div>
              </div>

              <!-- 1. Moldura, Borda e Tamanho dos Ícones -->
              <div class="p-4 bg-tertiary rounded-xl" style="border: 1px solid var(--separator);">
                <div class="text-subhead font-semibold" style="margin-bottom: 4px;">🖼️ Moldura &amp; Aparência dos Ícones</div>
                <p class="text-caption1 text-secondary" style="margin-bottom: 14px;">
                  Escolha o formato da moldura, o estilo da borda e o tamanho. As mudanças aparecem na hora!
                </p>

                <!-- Formato da Moldura -->
                <div class="form-group">
                  <label class="form-label">1. Formato da Moldura</label>
                  <div class="option-tile-grid">
                    <button type="button" class="option-tile ${(s.system_icon_shape || 'circle') === 'circle' ? 'active' : ''}" onclick="App.previewSetting('system_icon_shape', 'circle', true)">
                      <span class="option-tile-icon">⭕</span>
                      <span class="option-tile-title">Redondo</span>
                      <span class="option-tile-desc">Círculo clássico</span>
                    </button>
                    <button type="button" class="option-tile ${s.system_icon_shape === 'squircle' ? 'active' : ''}" onclick="App.previewSetting('system_icon_shape', 'squircle', true)">
                      <span class="option-tile-icon">🟦</span>
                      <span class="option-tile-title">Arredondado</span>
                      <span class="option-tile-desc">Estilo ícone Apple</span>
                    </button>
                    <button type="button" class="option-tile ${s.system_icon_shape === 'square' ? 'active' : ''}" onclick="App.previewSetting('system_icon_shape', 'square', true)">
                      <span class="option-tile-icon">⬜</span>
                      <span class="option-tile-title">Quadrado</span>
                      <span class="option-tile-desc">Cantos retos</span>
                    </button>
                    <button type="button" class="option-tile ${s.system_icon_shape === 'frameless' ? 'active' : ''}" onclick="App.previewSetting('system_icon_shape', 'frameless', true)">
                      <span class="option-tile-icon">✨</span>
                      <span class="option-tile-title">Sem Moldura</span>
                      <span class="option-tile-desc">Livre, sem caixa</span>
                    </button>
                  </div>
                </div>

                <!-- Estilo da Borda -->
                <div class="form-group">
                  <label class="form-label">2. Estilo da Borda / Moldura</label>
                  <div class="option-tile-grid">
                    <button type="button" class="option-tile ${(s.system_icon_border || 'soft') === 'soft' ? 'active' : ''}" onclick="App.previewSetting('system_icon_border', 'soft', true)">
                      <span class="option-tile-icon">🔘</span>
                      <span class="option-tile-title">Borda Sutil</span>
                      <span class="option-tile-desc">Limpa padrão</span>
                    </button>
                    <button type="button" class="option-tile ${s.system_icon_border === 'accent' ? 'active' : ''}" onclick="App.previewSetting('system_icon_border', 'accent', true)">
                      <span class="option-tile-icon">🔴</span>
                      <span class="option-tile-title">Cor da Loja</span>
                      <span class="option-tile-desc">Destaque colorido</span>
                    </button>
                    <button type="button" class="option-tile ${s.system_icon_border === 'double' ? 'active' : ''}" onclick="App.previewSetting('system_icon_border', 'double', true)">
                      <span class="option-tile-icon">◎</span>
                      <span class="option-tile-title">Borda Dupla</span>
                      <span class="option-tile-desc">Anel estilo Story</span>
                    </button>
                    <button type="button" class="option-tile ${s.system_icon_border === 'glass' ? 'active' : ''}" onclick="App.previewSetting('system_icon_border', 'glass', true)">
                      <span class="option-tile-icon">💧</span>
                      <span class="option-tile-title">Liquid Glass</span>
                      <span class="option-tile-desc">Vidro translúcido</span>
                    </button>
                    <button type="button" class="option-tile ${s.system_icon_border === 'none' ? 'active' : ''}" onclick="App.previewSetting('system_icon_border', 'none', true)">
                      <span class="option-tile-icon">🚫</span>
                      <span class="option-tile-title">Sem Borda</span>
                      <span class="option-tile-desc">Apenas imagem/ícone</span>
                    </button>
                  </div>
                </div>

                <!-- Tamanho dos Ícones -->
                <div class="form-group" style="margin-bottom: 0;">
                  <label class="form-label">3. Tamanho dos Ícones</label>
                  <div class="option-tile-grid">
                    <button type="button" class="option-tile ${s.system_icon_size === 'sm' ? 'active' : ''}" onclick="App.previewSetting('system_icon_size', 'sm', true)">
                      <span class="option-tile-title">Pequeno</span>
                      <span class="option-tile-desc">Discreto (22px)</span>
                    </button>
                    <button type="button" class="option-tile ${(s.system_icon_size || 'md') === 'md' ? 'active' : ''}" onclick="App.previewSetting('system_icon_size', 'md', true)">
                      <span class="option-tile-title">Médio</span>
                      <span class="option-tile-desc">Equilibrado (26px)</span>
                    </button>
                    <button type="button" class="option-tile ${s.system_icon_size === 'lg' ? 'active' : ''}" onclick="App.previewSetting('system_icon_size', 'lg', true)">
                      <span class="option-tile-title">Grande</span>
                      <span class="option-tile-desc">Destaque (32px)</span>
                    </button>
                  </div>
                </div>
              </div>

              <!-- 2. Fotos e Emojis de Cada Ícone (Vitrine + Menu Admin) -->
              <div class="flex flex-col gap-2">
                <div class="text-subhead font-semibold">📷 Fotos e Emojis de Cada Ícone (Vitrine + Admin)</div>
                ${SYSTEM_ICONS_META.map(meta => {
                  const item = sysIcons[meta.key] || { icon: meta.defaultIcon, image: '' };
                  return `
                    <div class="p-3 bg-tertiary rounded-xl" style="border: 1px solid var(--separator);">
                      <div class="flex items-center gap-3 flex-wrap">
                        <div class="cat-admin-media-preview">
                          ${item.image
                            ? `<img src="${escapeHtml(item.image)}" alt="${escapeHtml(meta.label)}" />`
                            : escapeHtml(item.icon || meta.defaultIcon)}
                        </div>
                        <div style="flex: 1; min-width: 180px;">
                          <div class="text-subhead font-semibold">${escapeHtml(meta.label)}</div>
                          <div class="text-caption1 text-secondary" style="margin-bottom: 8px;">Aparece em: ${escapeHtml(meta.where)}</div>
                          <div class="flex items-center gap-2 flex-wrap">
                            <label class="hig-btn hig-btn-secondary hig-btn-sm cursor-pointer">
                              📷 ${item.image ? 'Trocar Foto' : 'Colocar Foto'}
                              <input type="file" accept="image/*" style="display: none;" onchange="App.handleSystemIconImageUpload(event, '${meta.key}')" />
                            </label>
                            ${item.image ? `
                              <button type="button" class="hig-btn hig-btn-destructive hig-btn-sm" onclick="App.clearSystemIconImage('${meta.key}')">
                                Usar Emoji
                              </button>
                            ` : ''}
                            <div class="flex items-center gap-1">
                              <span class="text-caption2 text-secondary">Emoji:</span>
                              <input
                                type="text"
                                class="form-input text-center"
                                style="width: 56px; min-height: 34px; padding: 4px;"
                                value="${escapeHtml(item.icon || meta.defaultIcon)}"
                                onchange="App.updateSystemIconEmoji('${meta.key}', this.value)"
                                aria-label="Emoji para ${escapeHtml(meta.label)}"
                              />
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  `;
                }).join('')}
              </div>
            </div>
          `;
        })() : ''}

        <!-- Botão Global de Salvar -->
        <div style="margin-top: var(--space-5); padding-top: var(--space-4); border-top: 1px solid var(--separator);">
          <button type="button" class="hig-btn hig-btn-primary w-full" onclick="App.handleSavePersonalization()">
            ✨ Salvar Todas as Alterações de Aparência e Estrutura
          </button>
        </div>
      </div>
    `;
  }

  /**
   * ABA 4: Senha do Administrador, Backup, Firebase Firestore e Cloudflare
   */
  function renderAdminSecurityAndCloudTab(supCreds) {
    const fbCreds = window.SupabaseService.getFirebaseCredentials();
    return `
      <div class="admin-grid">
        <!-- Conexão Direta com Firebase Firestore -->
        <div class="admin-card">
          <h4 class="text-title3" style="margin-bottom: 4px;">
            🔥 1. Banco em Nuvem Firebase ${fbCreds.connected ? '✅ Conectado' : ''}
          </h4>
          <p class="text-caption1 text-secondary" style="margin-bottom: var(--space-4);">
            Conecte seu projeto do <strong>Google Firebase (Cloud Firestore)</strong> para sincronizar seus produtos e configurações em tempo real. Suas chaves ficam criptografadas com AES-256-GCM.
          </p>

          <form onsubmit="App.handleSaveFirebaseConfig(event)">
            <div class="form-group">
              <label class="form-label" for="fb-project-id">Firebase Project ID *</label>
              <input
                type="text"
                id="fb-project-id"
                class="form-input"
                placeholder="Ex: minha-vitrine-12345"
                value="${escapeHtml(fbCreds.projectId || '')}"
                required
              />
            </div>

            <div class="form-group">
              <label class="form-label" for="fb-api-key">Firebase Web API Key *</label>
              <input
                type="password"
                id="fb-api-key"
                class="form-input"
                placeholder="AIzaSy..."
                value="${escapeHtml(fbCreds.apiKey || '')}"
                required
              />
            </div>

            <div class="flex gap-2" style="margin-bottom: var(--space-3);">
              <button type="submit" class="hig-btn hig-btn-primary" style="flex: 1;">
                🔥 Conectar e Sincronizar Firebase
              </button>
              ${fbCreds.connected ? `
                <button type="button" class="hig-btn hig-btn-destructive" onclick="App.disconnectFirebase()">
                  Desconectar
                </button>
              ` : ''}
            </div>
          </form>

          <details style="margin-top: var(--space-2);">
            <summary class="text-footnote font-semibold cursor-pointer" style="color: var(--brand-accent);">
              📜 Regras de Segurança do Firestore (firestore.rules)
            </summary>
            <div style="margin-top: 8px;">
              <pre class="code-block-sql" id="firestore-rules-preview">rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /store_settings/{docId} {
      allow read, write: if true;
    }
    match /products/{productId} {
      allow read, write: if true;
    }
    match /lgpd_consent_logs/{logId} {
      allow create, read: if true;
      allow update, delete: if false;
    }
  }
}</pre>
            </div>
          </details>
        </div>

        <!-- Alterar Senha do Administrador & Backup Criptografado -->
        <div class="admin-card">
          <h4 class="text-title3" style="margin-bottom: 4px;">🔑 2. Senha do Administrador & Backup</h4>
          <p class="text-caption1 text-secondary" style="margin-bottom: var(--space-4);">
            Altere quando quiser a senha que protege a entrada neste painel administrativo (protegida com hash SHA-256).
          </p>

          <form onsubmit="App.handleUpdateAdminPin(event)" style="margin-bottom: var(--space-5);">
            <div class="form-group">
              <label class="form-label" for="new-admin-pin">Nova Senha de Administrador</label>
              <input type="password" id="new-admin-pin" class="form-input" placeholder="Digite a nova senha" required />
            </div>
            <button type="submit" class="hig-btn hig-btn-primary w-full">
              Atualizar Senha do Administrador
            </button>
          </form>

          <hr style="border: none; border-top: 1px solid var(--separator); margin: var(--space-4) 0;" />

          <h4 class="text-headline" style="margin-bottom: 4px;">🛡️ Cópia de Segurança Criptografada (AES-256)</h4>
          <p class="text-caption1 text-secondary" style="margin-bottom: var(--space-3);">
            Baixe ou restaure todo o catálogo de produtos e configurações em arquivo blindado.
          </p>
          <div class="flex flex-col gap-2">
            <button type="button" class="hig-btn hig-btn-secondary w-full" onclick="App.exportEncryptedCatalog()">
              ⬇️ Baixar Cópia de Segurança (.enc.json)
            </button>
            <label class="hig-btn hig-btn-ghost w-full cursor-pointer" style="text-align: center;">
              ⬆️ Restaurar Cópia de Segurança
              <input type="file" accept=".json" style="display: none;" onchange="App.importEncryptedCatalog(event)" />
            </label>
          </div>

          <hr style="border: none; border-top: 1px solid var(--separator); margin: var(--space-4) 0;" />

          <h4 class="text-headline" style="margin-bottom: 4px;">📊 Armazenamento Local Criptografado</h4>
          <div id="storage-diagnostics-box" class="p-3 bg-tertiary rounded-lg text-caption1 text-secondary" style="border: 1px solid var(--separator);">
            Verificando cofre IndexedDB...
          </div>
        </div>
      </div>
    `;
  }

  /**
   * ==========================================================================
   * AÇÕES INTUITIVAS DO PAINEL DE PRODUTOS E CONFIGURAÇÕES
   * ==========================================================================
   */
  function handleCategoryChangeInForm(newCat) {
    const stockVal = document.getElementById('prod-stock') ? document.getElementById('prod-stock').value : 10;
    if (!state.editingProduct) {
      state.editingProduct = {
        id: '',
        name: document.getElementById('prod-name') ? document.getElementById('prod-name').value : '',
        category: newCat,
        description: document.getElementById('prod-desc') ? document.getElementById('prod-desc').value : '',
        price: document.getElementById('prod-price') ? document.getElementById('prod-price').value : '',
        stock: stockVal
      };
    } else {
      state.editingProduct.category = newCat;
      state.editingProduct.stock = stockVal;
    }

    const catMeta = getCategoryMeta(newCat);
    state.formSizes = Array.isArray(catMeta.defaultSizes) && catMeta.defaultSizes.length > 0
      ? [...catMeta.defaultSizes]
      : ['PP', 'P', 'M', 'G', 'GG', 'XG'];

    // Se a categoria tiver cores padrão e nenhuma cor tiver sido marcada ainda, pré-carrega automaticamente
    if (state.formColors.length === 0 && Array.isArray(catMeta.defaultColors) && catMeta.defaultColors.length > 0) {
      state.formColors = catMeta.defaultColors
        .filter(c => c && c.name)
        .map(c => {
          const sizeStocks = buildInitialSizeStocks(state.formSizes, null);
          const total = Object.values(sizeStocks).reduce((s, v) => s + v, 0);
          return { name: c.name, hex: c.hex || '#1C1C1E', stock: total, sizeStocks };
        });
    } else if (state.formColors.length > 0) {
      state.formColors.forEach(col => syncColorSizeStocks(col));
    }
    renderAdminDashboard();
  }

  function toggleAdminSize(sizeVal) {
    if (state.formSizes.includes(sizeVal)) {
      state.formSizes = state.formSizes.filter(s => s !== sizeVal);
    } else {
      state.formSizes.push(sizeVal);
    }

    const customInput = document.getElementById('prod-custom-sizes');
    if (customInput) customInput.value = state.formSizes.join(', ');

    document.querySelectorAll('#admin-size-chips .size-chip').forEach(btn => {
      if (btn.textContent.trim() === sizeVal) {
        btn.classList.toggle('selected', state.formSizes.includes(sizeVal));
      }
    });

    if (state.formColors.length > 0) {
      refreshAdminColorsUI();
    }
  }

  function syncCustomSizesInput(rawVal) {
    state.formSizes = rawVal.split(',').map(s => s.trim()).filter(Boolean);
    if (state.formColors.length > 0) {
      refreshAdminColorsUI();
    }
  }

  function buildInitialSizeStocks(sizes, totalToDistribute = null) {
    const activeSizes = Array.isArray(sizes) && sizes.length > 0 ? sizes : ['Único'];
    const map = {};
    if (totalToDistribute === null) {
      // Cor recém-adicionada: começa com 1 un. no primeiro tamanho (ou em cada) -> 1 un. por tamanho fica super fácil de ajustar
      activeSizes.forEach(sz => { map[sz] = 1; });
      return map;
    }
    const safeTotal = Math.max(0, Math.floor(Number(totalToDistribute) || 0));
    const base = Math.floor(safeTotal / activeSizes.length);
    let rem = safeTotal % activeSizes.length;
    activeSizes.forEach(sz => {
      map[sz] = base + (rem > 0 ? 1 : 0);
      if (rem > 0) rem -= 1;
    });
    return map;
  }

  function syncColorSizeStocks(col) {
    const activeSizes = Array.isArray(state.formSizes) && state.formSizes.length > 0 ? state.formSizes : ['Único'];
    const prev = col.sizeStocks && typeof col.sizeStocks === 'object' ? col.sizeStocks : null;
    const next = {};
    let total = 0;
    activeSizes.forEach(sz => {
      const val = prev && prev[sz] !== undefined ? Math.max(0, Math.floor(Number(prev[sz]) || 0)) : 0;
      next[sz] = val;
      total += val;
    });
    col.sizeStocks = next;
    col.stock = total;
    return col;
  }

  function renderAdminColorQtyListHtml() {
    if (state.formColors.length === 0) {
      return `<span class="text-caption1 text-tertiary">Nenhuma cor marcada (opcional — ao marcar cores, você escolhe a quantidade de cada tamanho para aquela cor).</span>`;
    }

    const activeSizes = Array.isArray(state.formSizes) && state.formSizes.length > 0 ? state.formSizes : ['Único'];

    return state.formColors.map((col, idx) => {
      if (!col.sizeStocks || typeof col.sizeStocks !== 'object') {
        col.sizeStocks = buildInitialSizeStocks(activeSizes, typeof col.stock === 'number' ? col.stock : null);
      }
      syncColorSizeStocks(col);

      return `
        <div class="admin-color-qty-row" style="flex-direction: column; align-items: stretch;">
          <div class="admin-color-card-header">
            <div class="admin-color-qty-info">
              <span class="color-swatch-dot is-sm" style="${getColorDotStyle(col.hex)}"></span>
              <span>${escapeHtml(col.name)}</span>
              <span class="text-caption1 text-secondary" id="admin-color-total-${idx}">• Total: <strong>${col.stock} un.</strong></span>
            </div>
            <button type="button" class="admin-selected-color-remove" onclick="App.removeAdminColor(${idx})" title="Remover cor">✕</button>
          </div>

          <div class="admin-color-sizes-grid">
            ${activeSizes.map(sz => {
              const szQty = Math.max(0, Math.floor(Number(col.sizeStocks[sz]) || 0));
              return `
                <div class="admin-color-size-cell" title="Cor ${escapeHtml(col.name)} • Tamanho ${escapeHtml(sz)}">
                  <span class="admin-color-size-label">${escapeHtml(sz)}</span>
                  <button type="button" class="admin-color-size-btn" onclick="App.adjustAdminColorSizeStock(${idx}, '${escapeHtml(sz)}', -1)" title="Diminuir 1">−</button>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    class="admin-color-size-input"
                    value="${szQty}"
                    oninput="App.setAdminColorSizeStock(${idx}, '${escapeHtml(sz)}', this.value)"
                    aria-label="Quantidade cor ${escapeHtml(col.name)} tamanho ${escapeHtml(sz)}"
                  />
                  <button type="button" class="admin-color-size-btn" onclick="App.adjustAdminColorSizeStock(${idx}, '${escapeHtml(sz)}', 1)" title="Adicionar 1">+</button>
                </div>
              `;
            }).join('')}
          </div>
        </div>
      `;
    }).join('');
  }

  async function handleImageUpload(event) {
    const files = Array.from(event.target.files || []);
    if (files.length === 0) return;

    for (const file of files) {
      try {
        const compressedDataUrl = await compressImageFile(file, 800, 0.78);
        state.formImages.push(compressedDataUrl);
      } catch (err) {
        console.error('Erro ao processar foto:', err);
      }
    }

    refreshPhotosPreviewStrip();
    showToast(`${files.length} foto(s) adicionada(s)!`);
  }

  function removeFormImage(idx) {
    state.formImages.splice(idx, 1);
    refreshPhotosPreviewStrip();
  }

  function moveFormImage(idx, dir) {
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= state.formImages.length) return;
    const temp = state.formImages[idx];
    state.formImages[idx] = state.formImages[nextIdx];
    state.formImages[nextIdx] = temp;
    refreshPhotosPreviewStrip();
  }

  function refreshPhotosPreviewStrip() {
    const strip = document.getElementById('admin-photos-preview');
    if (!strip) return;
    strip.innerHTML = state.formImages.map((imgSrc, idx) => `
      <div class="uploaded-photo-item">
        <img src="${escapeHtml(imgSrc)}" alt="Foto ${idx + 1}" />
        <span class="uploaded-photo-badge">${idx === 0 ? 'Capa' : `#${idx + 1}`}</span>
        <button type="button" class="uploaded-photo-remove" onclick="App.removeFormImage(${idx})" title="Remover foto">✕</button>
        ${state.formImages.length > 1 ? `
          <div class="uploaded-photo-move">
            ${idx > 0 ? `<button type="button" onclick="App.moveFormImage(${idx}, -1)" title="Mover para esquerda">‹</button>` : ''}
            ${idx < state.formImages.length - 1 ? `<button type="button" onclick="App.moveFormImage(${idx}, 1)" title="Mover para direita">›</button>` : ''}
          </div>
        ` : ''}
      </div>
    `).join('');
  }

  function toggleAdminColor(name, hex) {
    const existingIdx = state.formColors.findIndex(c => c.name.toLowerCase() === name.toLowerCase());
    if (existingIdx > -1) {
      state.formColors.splice(existingIdx, 1);
    } else {
      const sizeStocks = buildInitialSizeStocks(state.formSizes, null);
      const total = Object.values(sizeStocks).reduce((s, v) => s + v, 0);
      state.formColors.push({ name, hex, stock: total, sizeStocks });
    }
    refreshAdminColorsUI();
  }

  function addCustomAdminColor() {
    const hexInput = document.getElementById('prod-custom-color-hex');
    const nameInput = document.getElementById('prod-custom-color-name');
    if (!nameInput || !hexInput) return;

    const cleanName = window.CryptoEngine.sanitizeInput(nameInput.value).trim();
    const cleanHex = hexInput.value || '#1C1C1E';

    if (!cleanName) {
      showToast('Digite um nome para a cor personalizada (ex: Terracota, Azul Bebê).');
      nameInput.focus();
      return;
    }

    const exists = state.formColors.some(c => c.name.toLowerCase() === cleanName.toLowerCase());
    if (exists) {
      showToast(`A cor "${cleanName}" já está selecionada.`);
      return;
    }

    const sizeStocks = buildInitialSizeStocks(state.formSizes, null);
    const total = Object.values(sizeStocks).reduce((s, v) => s + v, 0);
    state.formColors.push({ name: cleanName, hex: cleanHex, stock: total, sizeStocks });
    nameInput.value = '';
    refreshAdminColorsUI();
    showToast(`Cor "${cleanName}" adicionada! Defina as quantidades por tamanho abaixo.`);
  }

  function removeAdminColor(idx) {
    state.formColors.splice(idx, 1);
    refreshAdminColorsUI();
  }

  function adjustAdminColorStock(idx, delta) {
    if (!state.formColors[idx]) return;
    const cur = typeof state.formColors[idx].stock === 'number' && !isNaN(state.formColors[idx].stock)
      ? Math.max(0, Math.floor(state.formColors[idx].stock))
      : 0;
    state.formColors[idx].stock = Math.max(0, cur + delta);
    refreshAdminColorsUI();
  }

  function setAdminColorStock(idx, rawQty) {
    if (!state.formColors[idx]) return;
    const parsed = rawQty === '' ? 0 : Math.max(0, Math.floor(Number(rawQty) || 0));
    state.formColors[idx].stock = parsed;
    syncTotalStockFromColors();
  }

  function adjustAdminColorSizeStock(colorIdx, size, delta) {
    const col = state.formColors[colorIdx];
    if (!col) return;
    if (!col.sizeStocks || typeof col.sizeStocks !== 'object') {
      col.sizeStocks = buildInitialSizeStocks(state.formSizes, col.stock);
    }
    const cur = Math.max(0, Math.floor(Number(col.sizeStocks[size]) || 0));
    col.sizeStocks[size] = Math.max(0, cur + delta);
    syncColorSizeStocks(col);
    refreshAdminColorsUI();
  }

  function setAdminColorSizeStock(colorIdx, size, rawQty) {
    const col = state.formColors[colorIdx];
    if (!col) return;
    if (!col.sizeStocks || typeof col.sizeStocks !== 'object') {
      col.sizeStocks = buildInitialSizeStocks(state.formSizes, col.stock);
    }
    col.sizeStocks[size] = rawQty === '' ? 0 : Math.max(0, Math.floor(Number(rawQty) || 0));
    syncColorSizeStocks(col);
    const totalBadge = document.getElementById(`admin-color-total-${colorIdx}`);
    if (totalBadge) totalBadge.innerHTML = `• Total: <strong>${col.stock} un.</strong>`;
    syncTotalStockFromColors();
  }

  function syncTotalStockFromColors() {
    const stockInput = document.getElementById('prod-stock');
    const autoNote = document.getElementById('prod-stock-auto-note');
    if (!stockInput) return;

    if (state.formColors.length > 0) {
      const total = state.formColors.reduce((sum, c) => sum + getColorStockQty(c), 0);
      stockInput.value = String(total);
      stockInput.readOnly = true;
      stockInput.style.opacity = '0.85';
      stockInput.style.cursor = 'not-allowed';
      if (autoNote) autoNote.style.display = 'block';
    } else {
      stockInput.readOnly = false;
      stockInput.style.opacity = '';
      stockInput.style.cursor = '';
      if (autoNote) autoNote.style.display = 'none';
    }
  }

  function refreshAdminColorsUI() {
    document.querySelectorAll('#admin-color-palette .admin-palette-btn').forEach(btn => {
      const colName = btn.getAttribute('title') || '';
      const isSelected = state.formColors.some(c => c.name.toLowerCase() === colName.toLowerCase());
      btn.classList.toggle('selected', isSelected);
    });

    const strip = document.getElementById('admin-selected-colors-strip');
    if (strip) {
      strip.innerHTML = renderAdminColorQtyListHtml();
    }

    syncTotalStockFromColors();
  }

  function compressImageFile(file, maxWidth = 800, quality = 0.78) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = e => {
        const img = new Image();
        img.onload = () => {
          const scale = Math.min(1, maxWidth / img.width);
          const canvas = document.createElement('canvas');
          canvas.width = Math.round(img.width * scale);
          canvas.height = Math.round(img.height * scale);
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL('image/jpeg', quality));
        };
        img.onerror = reject;
        img.src = e.target.result;
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  async function handleSaveProduct(event) {
    event.preventDefault();

    const id = document.getElementById('prod-id').value.trim();
    const name = document.getElementById('prod-name').value.trim();
    const category = document.getElementById('prod-category').value;
    const priceRaw = document.getElementById('prod-price').value.trim();
    const stockRaw = document.getElementById('prod-stock')?.value.trim();
    const description = document.getElementById('prod-desc').value.trim();
    const sizesRaw = document.getElementById('prod-custom-sizes').value;

    const sizes = sizesRaw.split(',').map(s => s.trim()).filter(Boolean);
    const normalizedFormColors = state.formColors.map(c => {
      const cleanSizeStocks = {};
      let sumSz = 0;
      sizes.forEach(sz => {
        const q = c.sizeStocks && c.sizeStocks[sz] !== undefined
          ? Math.max(0, Math.floor(Number(c.sizeStocks[sz]) || 0))
          : 0;
        cleanSizeStocks[sz] = q;
        sumSz += q;
      });
      return {
        name: c.name,
        hex: c.hex || '#1C1C1E',
        stock: sizes.length > 0 ? sumSz : (typeof c.stock === 'number' && !isNaN(c.stock) ? Math.max(0, Math.floor(c.stock)) : 0),
        sizeStocks: sizes.length > 0 ? cleanSizeStocks : undefined
      };
    });

    const stock = normalizedFormColors.length > 0
      ? normalizedFormColors.reduce((sum, c) => sum + c.stock, 0)
      : (stockRaw !== '' && stockRaw !== undefined && !isNaN(Number(stockRaw))
          ? Math.max(0, Math.floor(Number(stockRaw)))
          : 0);

    if (!name) {
      showToast('Digite o nome do produto.');
      return;
    }

    if (sizes.length === 0) {
      showToast('Selecione pelo menos um tamanho ou numeração.');
      return;
    }

    try {
      await window.SupabaseService.saveProduct({
        id: id || undefined,
        name,
        category,
        description,
        price: priceRaw !== '' ? Number(priceRaw) : null,
        stock,
        sizes,
        colors: normalizedFormColors,
        images: [...state.formImages]
      });

      state.editingProduct = null;
      state.formImages = [];
      state.formColors = [];
      const firstCat = getCategories()[0];
      state.formSizes = [...(firstCat.defaultSizes || ['P', 'M', 'G'])];
      state.products = await window.SupabaseService.getProducts();
      renderCatalog();
      renderAdminDashboard();
      showToast(id ? 'Produto atualizado na vitrine!' : 'Produto publicado na vitrine com sucesso!');
    } catch (err) {
      showToast(err.message || 'Erro ao salvar produto.');
    }
  }

  function startEditProduct(productId) {
    const prod = state.products.find(p => p.id === productId);
    if (!prod) return;
    state.adminTab = 'produtos';
    state.editingProduct = JSON.parse(JSON.stringify(prod));
    state.formImages = Array.isArray(prod.images) ? [...prod.images] : [];
    const catMeta = getCategoryMeta(prod.category);
    state.formSizes = Array.isArray(prod.sizes) && prod.sizes.length > 0
      ? [...prod.sizes]
      : [...(catMeta.defaultSizes || ['P', 'M', 'G'])];

    const rawColors = Array.isArray(prod.colors) ? JSON.parse(JSON.stringify(prod.colors)) : [];
    const alreadyHasPerColor = rawColors.some(c => c && (colorUsesSizeStocks(c) || (typeof c.stock === 'number' && !isNaN(c.stock))));
    const fallbackPerColor = rawColors.length > 0 && !alreadyHasPerColor
      ? Math.max(1, Math.floor((Number(prod.stock) || 0) / rawColors.length))
      : 1;
    state.formColors = rawColors
      .filter(c => c && (typeof c === 'string' || c.name))
      .map(c => {
        if (typeof c === 'string') {
          const sizeStocks = buildInitialSizeStocks(state.formSizes, fallbackPerColor);
          return { name: c, hex: '#1C1C1E', stock: fallbackPerColor, sizeStocks };
        }
        const cStock = typeof c.stock === 'number' && !isNaN(c.stock) ? Math.max(0, Math.floor(c.stock)) : fallbackPerColor;
        const sizeStocks = colorUsesSizeStocks(c)
          ? { ...c.sizeStocks }
          : buildInitialSizeStocks(state.formSizes, cStock);
        const colObj = {
          name: c.name,
          hex: c.hex || '#1C1C1E',
          stock: cStock,
          sizeStocks
        };
        return syncColorSizeStocks(colObj);
      });
    renderAdminDashboard();
  }

  function cancelEditProduct() {
    state.editingProduct = null;
    state.formImages = [];
    state.formColors = [];
    const firstCat = getCategories()[0];
    state.formSizes = [...(firstCat.defaultSizes || ['P', 'M', 'G'])];
    renderAdminDashboard();
  }

  async function handleDeleteProduct(productId) {
    if (!confirm('Deseja realmente apagar este produto da vitrine?')) return;
    try {
      await window.SupabaseService.deleteProduct(productId);
      state.products = await window.SupabaseService.getProducts();
      renderCatalog();
      renderAdminDashboard();
      showToast('Produto removido da vitrine.');
    } catch (err) {
      showToast(err.message || 'Erro ao remover produto.');
    }
  }

  /**
   * ==========================================================================
   * AÇÕES DE ESTOQUE & MÉTRICAS (PAINEL ADMIN)
   * ==========================================================================
   */
  async function adjustProductStock(productId, delta) {
    const prod = state.products.find(p => p.id === productId);
    if (!prod) return;
    const current = typeof prod.stock === 'number' && !isNaN(prod.stock) ? prod.stock : 0;
    const nextQty = Math.max(0, current + delta);
    await setProductStockDirect(productId, nextQty);
  }

  async function setProductStockDirect(productId, rawQty) {
    const safeQty = Math.max(0, Math.floor(Number(rawQty) || 0));
    try {
      await window.SupabaseService.updateProductStock(productId, safeQty);
      state.products = await window.SupabaseService.getProducts();
      renderCatalog();
      renderAdminDashboard();
      showToast(`Estoque atualizado para ${safeQty} ${safeQty === 1 ? 'unidade' : 'unidades'}!`);
    } catch (err) {
      showToast(err.message || 'Erro ao atualizar estoque.');
    }
  }

  async function adjustColorStock(productId, colorIndex, delta) {
    const prod = state.products.find(p => p.id === productId);
    if (!prod || !Array.isArray(prod.colors) || !prod.colors[colorIndex]) return;
    const cur = getColorStockQty(prod.colors[colorIndex]);
    const nextQty = Math.max(0, cur + delta);
    await setColorStockDirect(productId, colorIndex, nextQty);
  }

  async function setColorStockDirect(productId, colorIndex, rawQty) {
    const prod = state.products.find(p => p.id === productId);
    const colorName = prod && Array.isArray(prod.colors) && prod.colors[colorIndex]
      ? prod.colors[colorIndex].name
      : 'cor';
    const safeQty = Math.max(0, Math.floor(Number(rawQty) || 0));
    try {
      await window.SupabaseService.updateColorStock(productId, colorIndex, safeQty);
      state.products = await window.SupabaseService.getProducts();
      renderCatalog();
      renderAdminDashboard();
      showToast(`Estoque da cor ${colorName} atualizado para ${safeQty} ${safeQty === 1 ? 'unidade' : 'unidades'}!`);
    } catch (err) {
      showToast(err.message || 'Erro ao atualizar estoque da cor.');
    }
  }

  async function adjustColorSizeStock(productId, colorIndex, size, delta) {
    const prod = state.products.find(p => p.id === productId);
    if (!prod || !Array.isArray(prod.colors) || !prod.colors[colorIndex]) return;
    const col = prod.colors[colorIndex];
    const cur = colorUsesSizeStocks(col) ? getColorSizeStockQty(col, size) : 0;
    const nextQty = Math.max(0, cur + delta);
    await setColorSizeStockDirect(productId, colorIndex, size, nextQty);
  }

  async function setColorSizeStockDirect(productId, colorIndex, size, rawQty) {
    const prod = state.products.find(p => p.id === productId);
    const colorName = prod && Array.isArray(prod.colors) && prod.colors[colorIndex]
      ? prod.colors[colorIndex].name
      : 'cor';
    const safeQty = Math.max(0, Math.floor(Number(rawQty) || 0));
    try {
      await window.SupabaseService.updateColorSizeStock(productId, colorIndex, size, safeQty);
      state.products = await window.SupabaseService.getProducts();
      renderCatalog();
      renderAdminDashboard();
      showToast(`${colorName} (Tam. ${size}): atualizado para ${safeQty} ${safeQty === 1 ? 'unidade' : 'unidades'}!`);
    } catch (err) {
      showToast(err.message || 'Erro ao atualizar estoque por cor e tamanho.');
    }
  }

  function syncQuickStockCategory(catId) {
    const catMeta = getCategoryMeta(catId);
    const sizesEl = document.getElementById('stock-new-sizes');
    if (sizesEl) {
      const defSizes = Array.isArray(catMeta.defaultSizes) && catMeta.defaultSizes.length > 0
        ? catMeta.defaultSizes
        : ['PP', 'P', 'M', 'G', 'GG', 'XG'];
      sizesEl.value = defSizes.join(', ');
    }
    if (Array.isArray(catMeta.defaultColors) && catMeta.defaultColors.length > 0 && state.stockFormColors.length === 0) {
      state.stockFormColors = catMeta.defaultColors.map(c => ({ name: c.name, hex: c.hex || '#1C1C1E' }));
      document.querySelectorAll('#stock-quick-color-palette .admin-palette-btn').forEach(btn => {
        const colName = btn.getAttribute('title') || '';
        btn.classList.toggle('selected', state.stockFormColors.some(c => c.name.toLowerCase() === colName.toLowerCase()));
      });
    }
  }

  function toggleQuickStockColor(name, hex) {
    const idx = state.stockFormColors.findIndex(c => c.name.toLowerCase() === name.toLowerCase());
    if (idx > -1) {
      state.stockFormColors.splice(idx, 1);
    } else {
      state.stockFormColors.push({ name, hex });
    }
    document.querySelectorAll('#stock-quick-color-palette .admin-palette-btn').forEach(btn => {
      const colName = btn.getAttribute('title') || '';
      btn.classList.toggle('selected', state.stockFormColors.some(c => c.name.toLowerCase() === colName.toLowerCase()));
    });
  }

  async function handleQuickAddStockProduct(event) {
    event.preventDefault();
    const name = (document.getElementById('stock-new-name')?.value || '').trim();
    const category = document.getElementById('stock-new-cat')?.value || getCategories()[0].id;
    const qtyRaw = document.getElementById('stock-new-qty')?.value;
    const sizesRaw = (document.getElementById('stock-new-sizes')?.value || '').trim();
    const priceRaw = (document.getElementById('stock-new-price')?.value || '').trim();
    const photoInput = document.getElementById('stock-new-photo');

    if (!name) {
      showToast('Digite o nome do produto.');
      return;
    }

    const baseQty = Math.max(0, Math.floor(Number(qtyRaw) || 0));
    const catMeta = getCategoryMeta(category);
    const parsedSizes = sizesRaw.split(',').map(s => s.trim()).filter(Boolean);
    const defaultSizes = parsedSizes.length > 0
      ? parsedSizes
      : (Array.isArray(catMeta.defaultSizes) && catMeta.defaultSizes.length > 0 ? [...catMeta.defaultSizes] : ['Único']);

    const colorsPayload = (state.stockFormColors || []).map(c => {
      const sizeStocks = buildInitialSizeStocks(defaultSizes, baseQty);
      const colTotal = Object.values(sizeStocks).reduce((s, v) => s + v, 0);
      return { name: c.name, hex: c.hex || '#1C1C1E', stock: colTotal, sizeStocks };
    });

    const totalStock = colorsPayload.length > 0
      ? colorsPayload.reduce((sum, c) => sum + c.stock, 0)
      : baseQty;

    const images = [];
    if (photoInput && photoInput.files && photoInput.files[0]) {
      try {
        const compressed = await compressImageFile(photoInput.files[0], 800, 0.78);
        images.push(compressed);
      } catch {
        // segue sem foto se falhar
      }
    }

    try {
      await window.SupabaseService.saveProduct({
        name,
        category,
        description: '',
        price: priceRaw !== '' ? Number(priceRaw) : null,
        stock: totalStock,
        sizes: defaultSizes,
        colors: colorsPayload,
        images
      });

      state.stockFormColors = [];
      state.products = await window.SupabaseService.getProducts();
      renderCatalog();
      renderAdminDashboard();
      showToast(`"${name}" adicionado ao estoque (${totalStock} un.) e publicado na vitrine!`);
    } catch (err) {
      showToast(err.message || 'Erro ao adicionar produto no estoque.');
    }
  }

  async function handleResetMetrics() {
    if (!confirm('Deseja zerar os contadores de métricas (Top 10 Pedidos e Top 10 Cliques)? Seus produtos e estoque NÃO serão alterados.')) {
      return;
    }
    try {
      await window.SupabaseService.resetMetrics();
      await refreshMetricsTab();
      showToast('Métricas zeradas com sucesso!');
    } catch {
      showToast('Erro ao zerar métricas.');
    }
  }

  /**
   * Salvar configurações de WhatsApp e Contato (Aba 2)
   */
  async function handleSaveWhatsappSettings(event) {
    event.preventDefault();
    const updated = {
      ...state.settings,
      whatsapp_number: document.getElementById('wa-number').value.trim(),
      whatsapp_greeting: document.getElementById('wa-greeting').value.trim(),
      store_hours: document.getElementById('wa-hours').value.trim(),
      store_city: document.getElementById('wa-city').value.trim(),
      instagram_url: document.getElementById('wa-instagram').value.trim()
    };

    try {
      state.settings = await window.SupabaseService.updateSettings(updated);
      applyThemeAndBranding();
      renderAdminDashboard();
      showToast('Número de WhatsApp e contatos salvos com sucesso!');
    } catch (err) {
      showToast(err.message || 'Erro ao salvar contato.');
    }
  }

  function testWhatsappConnection() {
    const rawNum = document.getElementById('wa-number')
      ? document.getElementById('wa-number').value.trim()
      : state.settings.whatsapp_number;
    const cleanPhone = normalizeWhatsappPhone(rawNum);
    if (!cleanPhone) {
      showToast('Digite seu número de WhatsApp com DDD primeiro para testar.');
      return;
    }
    const testMsg = encodeURIComponent(`✅ Teste de conexão da vitrine *${state.settings.store_name}*: Seu WhatsApp está pronto para receber os pedidos dos clientes!`);
    window.open(`https://wa.me/${cleanPhone}?text=${testMsg}`, '_blank', 'noopener,noreferrer');
  }

  /**
   * ==========================================================================
   * EDITOR VISUAL DE APARÊNCIA, ESTRUTURA & CATEGORIAS (ABA 3 - COM PRÉVIA AO VIVO)
   * ==========================================================================
   */
  function switchPersonalizeSubTab(subTab) {
    state.personalizeSubTab = subTab;
    switchAdminTab(subTab);
  }

  function previewSetting(key, value, rerenderPanel = false) {
    state.settings[key] = value;
    applyThemeAndBranding();
    renderCatalog();
    renderBagBar();
    if (rerenderPanel) {
      renderAdminDashboard();
    }
  }

  async function handleLogoUpload(event) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    try {
      const dataUrl = await compressImageFile(file, 300, 0.85);
      state.settings.logo_url = dataUrl;
      applyThemeAndBranding();
      renderAdminDashboard();
      showToast('Logo aplicada na prévia! Clique em "Salvar Todas as Alterações".');
    } catch (err) {
      showToast('Erro ao carregar imagem da logo.');
    }
  }

  function clearLogo() {
    state.settings.logo_url = '';
    applyThemeAndBranding();
    renderAdminDashboard();
    showToast('Logo removida.');
  }

  async function handleHeroCoverUpload(event) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    try {
      const dataUrl = await compressImageFile(file, 1100, 0.78);
      state.settings.hero_bg_image = dataUrl;
      applyThemeAndBranding();
      renderAdminDashboard();
      showToast('Foto de capa aplicada! Clique em "Salvar Todas as Alterações" para fixar.');
    } catch (err) {
      showToast('Erro ao carregar foto de capa.');
    }
  }

  function clearHeroCover() {
    state.settings.hero_bg_image = '';
    applyThemeAndBranding();
    renderAdminDashboard();
    showToast('Foto de capa removida.');
  }

  async function handleHeroSideMediaUpload(event, side) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;

    const fieldKey = side === 'right' ? 'hero_side_right' : 'hero_side_left';
    const isVideo = file.type.startsWith('video/');
    const isGif = file.type === 'image/gif';

    try {
      let resultSrc = '';

      if (isVideo || isGif) {
        // Preserva 100% da animação de GIFs e Vídeos MP4/WebM (sincronizados em blocos na nuvem Firebase)
        if (file.size > 6 * 1024 * 1024) {
          showToast('Arquivo muito grande (> 6 MB). Para abertura mais rápida no celular, prefira GIFs/vídeos curtos de até 5 MB.');
        }
        resultSrc = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = e => resolve(e.target.result);
          reader.onerror = reject;
          reader.readAsDataURL(file);
        });
      } else {
        // Otimiza fotos estáticas (JPG/PNG/WebP) mantendo alta nitidez
        resultSrc = await compressImageFile(file, 720, 0.84);
      }

      state.settings[fieldKey] = resultSrc;
      state.settings.show_hero_sides = true;
      applyThemeAndBranding();
      renderAdminDashboard();
      showToast(`Mídia da lateral ${side === 'right' ? 'direita' : 'esquerda'} atualizada! Clique em "Salvar Todas as Alterações".`);
    } catch (err) {
      console.error('[SideMedia] Erro ao carregar mídia:', err);
      showToast('Erro ao carregar o arquivo selecionado.');
    }
  }

  function clearHeroSideMedia(side) {
    const fieldKey = side === 'right' ? 'hero_side_right' : 'hero_side_left';
    state.settings[fieldKey] = '';
    applyThemeAndBranding();
    renderAdminDashboard();
    showToast('Mídia lateral removida.');
  }

  function mirrorHeroSideMedia(sourceSide) {
    const src = sourceSide === 'right' ? state.settings.hero_side_right : state.settings.hero_side_left;
    if (!src) {
      showToast('Adicione uma mídia primeiro para espelhar nos dois lados.');
      return;
    }
    state.settings.hero_side_left = src;
    state.settings.hero_side_right = src;
    state.settings.show_hero_sides = true;
    applyThemeAndBranding();
    renderAdminDashboard();
    showToast('Mesma mídia aplicada nos dois lados do banner!');
  }

  function restoreDefaultHeroSideMedia() {
    state.settings.hero_side_left = 'assets/hero-side-media.mp4';
    state.settings.hero_side_right = 'assets/hero-side-media.mp4';
    state.settings.show_hero_sides = true;
    applyThemeAndBranding();
    renderAdminDashboard();
    showToast('GIF/vídeo padrão restaurado nas duas laterais!');
  }

  let pendingNewCategoryImage = '';

  async function handleAllCategoryImageUpload(event) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    try {
      const dataUrl = await compressImageFile(file, 320, 0.82);
      state.settings.all_category_image = dataUrl;
      applyThemeAndBranding();
      renderAdminDashboard();
      showToast('Foto do departamento "Todos" atualizada! Clique em Salvar para fixar.');
    } catch {
      showToast('Erro ao carregar foto do departamento.');
    }
  }

  function clearAllCategoryImage() {
    state.settings.all_category_image = '';
    applyThemeAndBranding();
    renderAdminDashboard();
    showToast('Foto removida. Voltando ao emoji.');
  }

  async function handleCategoryImageUpload(event, idx) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    try {
      const dataUrl = await compressImageFile(file, 320, 0.82);
      const cats = [...getCategories()];
      if (!cats[idx]) return;
      cats[idx] = { ...cats[idx], image: dataUrl };
      state.settings.categories = cats;
      applyThemeAndBranding();
      renderCatalog();
      renderAdminDashboard();
      showToast(`Foto de "${cats[idx].name}" aplicada! Clique em Salvar para fixar.`);
    } catch {
      showToast('Erro ao carregar foto da categoria.');
    }
  }

  function clearCategoryImage(idx) {
    const cats = [...getCategories()];
    if (!cats[idx]) return;
    cats[idx] = { ...cats[idx], image: '' };
    state.settings.categories = cats;
    applyThemeAndBranding();
    renderCatalog();
    renderAdminDashboard();
    showToast(`Foto de "${cats[idx].name}" removida.`);
  }

  let pendingNewCategoryColors = [];

  async function handleNewCategoryImageUpload(event) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    try {
      pendingNewCategoryImage = await compressImageFile(file, 320, 0.82);
      const statusEl = document.getElementById('new-cat-photo-status');
      if (statusEl) statusEl.textContent = '✅ Foto anexada!';
      showToast('Foto pronta! Agora clique em "+ Adicionar Categoria à Loja".');
    } catch {
      showToast('Erro ao carregar foto da nova categoria.');
    }
  }

  function updateCategoryField(idx, field, val) {
    const cats = [...getCategories()];
    if (!cats[idx]) return;
    cats[idx] = { ...cats[idx], [field]: val.trim() || cats[idx][field] };
    state.settings.categories = cats;
    applyThemeAndBranding();
    renderCatalog();
  }

  function updateCategorySizes(idx, rawSizes) {
    const cats = [...getCategories()];
    if (!cats[idx]) return;
    const parsed = rawSizes.split(',').map(s => s.trim()).filter(Boolean);
    cats[idx] = { ...cats[idx], defaultSizes: parsed.length > 0 ? parsed : ['PP', 'P', 'M', 'G', 'GG', 'XG'] };
    state.settings.categories = cats;
  }

  function applyCategorySizePreset(idx, presetType) {
    const cats = [...getCategories()];
    if (!cats[idx]) return;
    const map = {
      roupas: { label: 'Tamanho', sizes: ['PP', 'P', 'M', 'G', 'GG', 'XG'] },
      calcados: { label: 'Numeração', sizes: ['33/34', '35/36', '37/38', '39/40', '41/42', '43/44'] },
      unico: { label: 'Tamanho', sizes: ['Único'] }
    };
    const chosen = map[presetType] || map.roupas;
    cats[idx] = { ...cats[idx], sizeLabel: chosen.label, defaultSizes: [...chosen.sizes] };
    state.settings.categories = cats;
    renderAdminDashboard();
  }

  function applyNewCategorySizePreset(presetType) {
    const map = {
      roupas: { label: 'Tamanho', sizes: 'PP, P, M, G, GG, XG' },
      calcados: { label: 'Numeração', sizes: '33/34, 35/36, 37/38, 39/40, 41/42, 43/44' },
      unico: { label: 'Tamanho', sizes: 'Único' }
    };
    const chosen = map[presetType] || map.roupas;
    const labelEl = document.getElementById('new-cat-sizelabel');
    const sizesEl = document.getElementById('new-cat-sizes');
    if (labelEl) labelEl.value = chosen.label;
    if (sizesEl) sizesEl.value = chosen.sizes;
  }

  function toggleCategoryDefaultColor(idx, name, hex) {
    const cats = [...getCategories()];
    if (!cats[idx]) return;
    const current = Array.isArray(cats[idx].defaultColors) ? [...cats[idx].defaultColors] : [];
    const existsIdx = current.findIndex(c => (c.name || c).toLowerCase() === name.toLowerCase());
    if (existsIdx > -1) {
      current.splice(existsIdx, 1);
    } else {
      current.push({ name, hex });
    }
    cats[idx] = { ...cats[idx], defaultColors: current, enableColors: true, enableSizes: true };
    state.settings.categories = cats;
    renderAdminDashboard();
  }

  function toggleNewCategoryColor(name, hex) {
    const existsIdx = pendingNewCategoryColors.findIndex(c => c.name.toLowerCase() === name.toLowerCase());
    if (existsIdx > -1) {
      pendingNewCategoryColors.splice(existsIdx, 1);
    } else {
      pendingNewCategoryColors.push({ name, hex });
    }
    document.querySelectorAll('#new-cat-colors-picker .card-color-btn').forEach(btn => {
      const colName = btn.getAttribute('title') || '';
      btn.classList.toggle('selected', pendingNewCategoryColors.some(c => c.name.toLowerCase() === colName.toLowerCase()));
    });
  }

  function pickNewCategoryEmoji(emoji) {
    const el = document.getElementById('new-cat-icon');
    if (el) el.value = emoji;
  }

  function addNewCategory() {
    const icon = (document.getElementById('new-cat-icon')?.value || '🏷️').trim();
    const name = (document.getElementById('new-cat-name')?.value || '').trim();
    const sizeLabel = (document.getElementById('new-cat-sizelabel')?.value || 'Tamanho').trim();
    const sizesRaw = document.getElementById('new-cat-sizes')?.value || 'PP, P, M, G, GG, XG';

    if (!name) {
      showToast('Digite um nome para a nova categoria.');
      return;
    }

    const slug = name
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || `cat-${Date.now()}`;

    const cats = [...getCategories()];
    const uniqueId = cats.some(c => c.id === slug) ? `${slug}-${Date.now().toString().slice(-3)}` : slug;
    const defaultSizes = sizesRaw.split(',').map(s => s.trim()).filter(Boolean);

    cats.push({
      id: uniqueId,
      name,
      icon: icon || '🏷️',
      image: pendingNewCategoryImage || '',
      sizeLabel: sizeLabel || 'Tamanho',
      defaultSizes: defaultSizes.length > 0 ? defaultSizes : ['PP', 'P', 'M', 'G', 'GG', 'XG'],
      defaultColors: [...pendingNewCategoryColors],
      enableColors: true,
      enableSizes: true
    });

    pendingNewCategoryImage = '';
    pendingNewCategoryColors = [];
    state.settings.categories = cats;
    applyThemeAndBranding();
    renderCatalog();
    renderAdminDashboard();
    showToast(`Categoria "${name}" criada com Cor + Tamanho! Clique em "Salvar Todas as Alterações" para gravar.`);
  }

  function deleteCategory(idx) {
    const cats = [...getCategories()];
    if (cats.length <= 1) {
      showToast('A loja precisa ter pelo menos 1 categoria.');
      return;
    }
    const removed = cats[idx];
    if (!confirm(`Remover a categoria "${removed.name}"?`)) return;
    cats.splice(idx, 1);
    state.settings.categories = cats;
    applyThemeAndBranding();
    renderCatalog();
    renderAdminDashboard();
    showToast(`Categoria "${removed.name}" removida.`);
  }

  let pendingNewBenefitImage = '';

  async function handleBenefitImageUpload(event, idx) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    try {
      const dataUrl = await compressImageFile(file, 240, 0.84);
      const list = [...getBenefits()];
      if (!list[idx]) return;
      list[idx] = { ...list[idx], image: dataUrl };
      state.settings.benefits_items = list;
      renderBenefitsBar();
      renderAdminDashboard();
      showToast(`Foto de "${list[idx].title}" aplicada! Clique em Salvar para fixar.`);
    } catch {
      showToast('Erro ao carregar foto do benefício.');
    }
  }

  function clearBenefitImage(idx) {
    const list = [...getBenefits()];
    if (!list[idx]) return;
    list[idx] = { ...list[idx], image: '' };
    state.settings.benefits_items = list;
    renderBenefitsBar();
    renderAdminDashboard();
    showToast('Foto removida. Voltando ao emoji.');
  }

  function updateBenefitField(idx, field, val) {
    const list = [...getBenefits()];
    if (!list[idx]) return;
    list[idx] = { ...list[idx], [field]: typeof val === 'string' ? val : list[idx][field] };
    state.settings.benefits_items = list;
    renderBenefitsBar();
  }

  function deleteBenefit(idx) {
    const list = [...getBenefits()];
    if (list.length <= 1) {
      showToast('Mantenha pelo menos 1 benefício (ou oculte a faixa inteira acima).');
      return;
    }
    const removed = list[idx];
    if (!confirm(`Apagar o cartão "${removed.title}"?`)) return;
    list.splice(idx, 1);
    state.settings.benefits_items = list;
    renderBenefitsBar();
    renderAdminDashboard();
    showToast(`Cartão "${removed.title}" apagado.`);
  }

  async function handleNewBenefitImageUpload(event) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    try {
      pendingNewBenefitImage = await compressImageFile(file, 240, 0.84);
      const statusEl = document.getElementById('new-ben-photo-status');
      if (statusEl) statusEl.textContent = '✅ Foto anexada!';
      showToast('Foto pronta! Agora clique em "+ Adicionar Cartão de Benefício".');
    } catch {
      showToast('Erro ao carregar foto.');
    }
  }

  function pickNewBenefitEmoji(emoji) {
    const el = document.getElementById('new-ben-icon');
    if (el) el.value = emoji;
  }

  function addNewBenefit() {
    const icon = (document.getElementById('new-ben-icon')?.value || '✨').trim();
    const title = (document.getElementById('new-ben-title')?.value || '').trim();
    const subtitle = (document.getElementById('new-ben-sub')?.value || '').trim();

    if (!title) {
      showToast('Digite um título para o novo benefício.');
      return;
    }

    const list = [...getBenefits()];
    list.push({
      id: `ben-${Date.now()}`,
      icon: icon || '✨',
      image: pendingNewBenefitImage || '',
      title,
      subtitle,
      action: 'none'
    });

    pendingNewBenefitImage = '';
    state.settings.benefits_items = list;
    renderBenefitsBar();
    renderAdminDashboard();
    showToast(`Benefício "${title}" adicionado! Clique em "Salvar Todas as Alterações" para gravar.`);
  }

  async function handleSystemIconImageUpload(event, key) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    try {
      const dataUrl = await compressImageFile(file, 180, 0.80);
      const icons = getSystemIcons();
      icons[key] = { ...(icons[key] || { icon: '✨' }), image: dataUrl };
      state.settings.system_icons = icons;
      applySystemIcons();
      renderAdminDashboard();
      showToast('Foto do ícone atualizada! Clique em "Salvar Todas as Alterações" no final para gravar.');
    } catch {
      showToast('Erro ao carregar foto do ícone.');
    }
  }

  function clearSystemIconImage(key) {
    const icons = getSystemIcons();
    icons[key] = { ...(icons[key] || { icon: '✨' }), image: '' };
    state.settings.system_icons = icons;
    applySystemIcons();
    renderAdminDashboard();
    showToast('Foto removida! Voltando ao emoji.');
  }

  function updateSystemIconEmoji(key, val) {
    const icons = getSystemIcons();
    const meta = SYSTEM_ICONS_META.find(m => m.key === key);
    icons[key] = { ...(icons[key] || {}), icon: (val || '').trim() || (meta ? meta.defaultIcon : '✨') };
    state.settings.system_icons = icons;
    applySystemIcons();
    renderAdminDashboard();
  }

  async function resetAppearanceDefaults() {
    if (!confirm('Deseja restaurar as cores, layout, fontes e aparência para o padrão inicial Apple HIG? (Seu WhatsApp e seus produtos cadastrados serão mantidos!)')) {
      return;
    }
    const defaults = window.SupabaseService.getDefaultSettings();
    const preserved = {
      ...defaults,
      store_name: state.settings.store_name,
      store_subtitle: state.settings.store_subtitle,
      whatsapp_number: state.settings.whatsapp_number,
      whatsapp_greeting: state.settings.whatsapp_greeting,
      instagram_url: state.settings.instagram_url,
      store_hours: state.settings.store_hours,
      store_city: state.settings.store_city,
      admin_pin_hash: state.settings.admin_pin_hash || localStorage.getItem(ADMIN_PIN_HASH_KEY) || '',
      dpo_contact: state.settings.dpo_contact
    };
    try {
      state.settings = await window.SupabaseService.updateSettings(preserved);
      applyThemeAndBranding();
      renderCatalog();
      renderBagBar();
      renderAdminDashboard();
      showToast('Aparência e estrutura restauradas para o padrão Apple HIG!');
    } catch (err) {
      showToast(err.message || 'Erro ao restaurar padrão.');
    }
  }

  async function handleSavePersonalization(event) {
    if (event && event.preventDefault) event.preventDefault();

    const updated = {
      ...state.settings,
      store_name: (state.settings.store_name || 'Vitrine Premium').trim() || 'Vitrine Premium'
    };

    try {
      const saved = await window.SupabaseService.updateSettings(updated);
      const hadHeavyMediaNote = Boolean(saved._cloudMediaNote);
      delete saved._cloudMediaNote;
      state.settings = saved;
      applyThemeAndBranding();
      renderCatalog();
      renderBagBar();
      showToast(
        hadHeavyMediaNote
          ? '✅ Salvo! Configurações sincronizadas na nuvem e mídia pesada guardada no cofre de alta capacidade.'
          : '✨ Aparência e estrutura do site salvas e sincronizadas na nuvem!'
      );
    } catch (err) {
      showToast(err.message || 'Erro ao salvar personalização.');
    }
  }

  /**
   * Segurança e Nuvem (Aba 4)
   */
  async function handleUpdateAdminPin(event) {
    event.preventDefault();
    const pin = (document.getElementById('new-admin-pin')?.value || '').trim();
    if (!pin || pin.length < 4) {
      showToast('A senha deve ter pelo menos 4 caracteres.');
      return;
    }
    try {
      const hash = await window.CryptoEngine.sha256(pin);
      localStorage.setItem(ADMIN_PIN_HASH_KEY, hash);
      state.settings.admin_pin_hash = hash;
      await window.SupabaseService.updateSettings(state.settings);
      document.getElementById('new-admin-pin').value = '';
      showToast('Senha do Administrador atualizada e sincronizada em todos os aparelhos!');
    } catch (err) {
      showToast('Erro ao atualizar senha.');
    }
  }

  async function handleSaveFirebaseConfig(event) {
    event.preventDefault();
    const projectId = document.getElementById('fb-project-id').value.trim();
    const apiKey = document.getElementById('fb-api-key').value.trim();

    const result = await window.SupabaseService.saveFirebaseCredentials(projectId, apiKey);
    if (result.ok) {
      state.settings = await window.SupabaseService.getSettings();
      state.products = await window.SupabaseService.getProducts();
      applyThemeAndBranding();
      renderCatalog();
      renderAdminDashboard();
      showToast('🔥 Conectado e sincronizado com o Firebase Firestore!');
    } else {
      showToast(result.message || 'Erro ao conectar ao Firebase.');
      renderAdminDashboard();
    }
  }

  async function disconnectFirebase() {
    await window.SupabaseService.saveFirebaseCredentials('', '');
    renderAdminDashboard();
    showToast('Desconectado do Firebase.');
  }

  async function handleSaveSupabaseConfig(event) {
    event.preventDefault();
    const url = document.getElementById('sup-url').value.trim();
    const key = document.getElementById('sup-key').value.trim();

    const result = await window.SupabaseService.saveCredentials(url, key);
    if (result.ok) {
      state.settings = await window.SupabaseService.getSettings();
      state.products = await window.SupabaseService.getProducts();
      applyThemeAndBranding();
      renderCatalog();
      renderAdminDashboard();
      showToast(result.mode === 'cloud' ? 'Conectado ao Supabase com sucesso!' : 'Operando no Cofre Local.');
    } else {
      showToast(result.message || 'Verifique as credenciais ou execute o Script SQL no Supabase.');
      renderAdminDashboard();
    }
  }

  async function disconnectSupabase() {
    await window.SupabaseService.saveCredentials('', '');
    renderAdminDashboard();
    showToast('Desconectado da nuvem.');
  }

  function copySqlSchema() {
    const sqlEl = document.getElementById('sql-schema-preview');
    if (!sqlEl) return;
    navigator.clipboard.writeText(sqlEl.textContent);
    showToast('Script SQL copiado!');
  }

  async function exportEncryptedCatalog() {
    const payload = {
      exportedAt: new Date().toISOString(),
      settings: state.settings,
      products: state.products
    };
    const encrypted = await window.CryptoEngine.encryptData(payload, 'vitrine-backup-key-v1');
    const blob = new Blob([JSON.stringify({ cipher: 'AES-256-GCM', payload: encrypted }, null, 2)], {
      type: 'application/json'
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `backup-vitrine-aes256.enc.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Cópia de segurança criptografada baixada!');
  }

  async function importEncryptedCatalog(event) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;

    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const decrypted = await window.CryptoEngine.decryptData(parsed.payload, 'vitrine-backup-key-v1');

      if (decrypted && Array.isArray(decrypted.products)) {
        if (decrypted.settings) {
          state.settings = await window.SupabaseService.updateSettings(decrypted.settings);
        }
        for (const prod of decrypted.products) {
          await window.SupabaseService.saveProduct(prod);
        }
        state.products = await window.SupabaseService.getProducts();
        applyThemeAndBranding();
        renderCatalog();
        renderAdminDashboard();
        showToast('Backup restaurado com sucesso!');
      }
    } catch (err) {
      showToast('Arquivo de backup inválido.');
    }
  }

  /**
   * ==========================================================================
   * CENTRAL DE PRIVACIDADE LGPD (DIREITOS DO TITULAR)
   * ==========================================================================
   */
  function initLgpdBanner() {
    const accepted = localStorage.getItem(LGPD_CONSENT_STATE_KEY);
    const banner = document.getElementById('lgpd-consent-banner');
    if (banner && !accepted) {
      banner.classList.remove('hidden');
    }
  }

  function acceptLgpdBanner() {
    localStorage.setItem(LGPD_CONSENT_STATE_KEY, new Date().toISOString());
    const banner = document.getElementById('lgpd-consent-banner');
    if (banner) banner.classList.add('hidden');
  }

  async function openLgpdModal() {
    const savedUser = await window.CryptoEngine.getSecureStorage(SAVED_CHECKIN_USER_KEY, null);
    const dpoEmail = document.getElementById('lgpd-dpo-display');
    if (dpoEmail) dpoEmail.textContent = state.settings.dpo_contact || 'privacidade@loja.com.br';

    const statusBox = document.getElementById('lgpd-user-data-status');
    if (statusBox) {
      if (savedUser) {
        statusBox.innerHTML = `
          <div class="p-3 bg-secondary rounded-lg text-footnote">
            <strong>Dados de Pré-Check-in salvos neste aparelho (Cifrados com AES-256-GCM):</strong><br/>
            • Nome: ${escapeHtml(savedUser.name)}<br/>
            • Telefone: ${escapeHtml(savedUser.phone)}<br/>
            • Endereço: ${escapeHtml(savedUser.address)}
          </div>
        `;
      } else {
        statusBox.innerHTML = `
          <div class="p-3 bg-secondary rounded-lg text-footnote text-secondary">
            Nenhum dado pessoal de pré-check-in está armazenado neste dispositivo.
          </div>
        `;
      }
    }

    openModal('lgpd-modal');
  }

  async function exportMyPersonalData() {
    const savedUser = await window.CryptoEngine.getSecureStorage(SAVED_CHECKIN_USER_KEY, null);
    const report = {
      lei_aplicavel: 'Lei Geral de Proteção de Dados Pessoais (Lei nº 13.709/2018)',
      data_exportacao: new Date().toISOString(),
      criptografia: 'AES-256-GCM + PBKDF2-HMAC-SHA256',
      dados_titular: savedUser || 'Nenhum dado armazenado.'
    };

    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'meus-dados-lgpd.json';
    a.click();
    URL.revokeObjectURL(url);
    showToast('Arquivo de portabilidade LGPD baixado.');
  }

  async function deleteMyPersonalData() {
    await window.CryptoEngine.removeSecureStorage(SAVED_CHECKIN_USER_KEY);
    localStorage.removeItem(LGPD_CONSENT_STATE_KEY);
    ['checkin-name', 'checkin-phone', 'checkin-address'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.value = '';
    });
    openLgpdModal();
    showToast('Seus dados foram apagados deste aparelho imediatamente.');
  }

  function openModal(modalId) {
    const el = document.getElementById(modalId);
    if (el) {
      el.classList.remove('hidden');
      document.body.style.overflow = 'hidden';
    }
  }

  function closeModal(modalId) {
    const el = document.getElementById(modalId);
    if (el) {
      el.classList.add('hidden');
      document.body.style.overflow = '';
    }
  }

  function showToast(message) {
    const existing = document.getElementById('active-toast');
    if (existing) existing.remove();

    const toast = document.createElement('div');
    toast.id = 'active-toast';
    toast.className = 'toast-notification';
    toast.textContent = message;
    document.body.appendChild(toast);

    setTimeout(() => {
      if (toast.parentNode) toast.remove();
    }, 3500);
  }

  function escapeHtml(str) {
    if (typeof str !== 'string') return '';
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  function bindGlobalEvents() {
    const searchInput = document.getElementById('catalog-search-input');
    if (searchInput) {
      searchInput.addEventListener('input', e => {
        state.searchQuery = e.target.value;
        renderCatalog();
      });
    }

    // Apple Liquid Glass (iOS 27): toolbarMinimizationBehavior on scroll
    const navbar = document.querySelector('.hig-navbar');
    if (navbar) {
      window.addEventListener('scroll', () => {
        navbar.classList.toggle('is-minimized', window.scrollY > 36);
      }, { passive: true });
    }

    // Fechar modais com tecla Escape e navegar fotos do produto com setas
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        if (state.detailProductId) closeProductDetail();
        ['pre-checkin-modal', 'lgpd-modal'].forEach(closeModal);
      } else if (state.detailProductId && e.key === 'ArrowLeft') {
        stepDetailImage(-1);
      } else if (state.detailProductId && e.key === 'ArrowRight') {
        stepDetailImage(1);
      }
    });

    // Fechar modais flutuantes ao clicar no fundo escuro (backdrop)
    ['product-detail-modal', 'pre-checkin-modal', 'lgpd-modal'].forEach(id => {
      const modalEl = document.getElementById(id);
      if (modalEl) {
        modalEl.addEventListener('click', e => {
          if (e.target === modalEl) {
            if (id === 'product-detail-modal') {
              closeProductDetail();
            } else {
              closeModal(id);
            }
          }
        });
      }
    });
  }

  return {
    init,
    setCategory,
    trackProductInteraction,
    selectSize,
    selectColor,
    changeProductImage,
    openProductDetail,
    closeProductDetail,
    stepDetailImage,
    goToDetailImage,
    handleDetailTouchStart,
    handleDetailTouchEnd,
    addToBagFromModal,
    addToBag,
    adjustBagItemQty,
    removeFromBag,
    openPreCheckinModal,
    selectPaymentMethod,
    selectCashChangeNeed,
    updateCashChangePreview,
    handlePreCheckinSubmit,
    copyLastOrderMessage,
    openAdminModal,
    toggleAdminPasswordVisibility,
    renderAdminResetScreen,
    handleConfirmAdminReset,
    handleCreateInitialPassword,
    verifyAdminPin,
    lockAdminSession,
    switchAdminTab,
    toggleAdminMobileMenu,
    handleCategoryChangeInForm,
    toggleAdminSize,
    syncCustomSizesInput,
    handleImageUpload,
    removeFormImage,
    moveFormImage,
    toggleAdminColor,
    addCustomAdminColor,
    removeAdminColor,
    adjustAdminColorStock,
    setAdminColorStock,
    adjustAdminColorSizeStock,
    setAdminColorSizeStock,
    handleSaveProduct,
    startEditProduct,
    cancelEditProduct,
    handleDeleteProduct,
    adjustProductStock,
    setProductStockDirect,
    adjustColorStock,
    setColorStockDirect,
    adjustColorSizeStock,
    setColorSizeStockDirect,
    syncQuickStockCategory,
    toggleQuickStockColor,
    handleQuickAddStockProduct,
    refreshMetricsTab,
    handleResetMetrics,
    handleSaveWhatsappSettings,
    testWhatsappConnection,
    switchPersonalizeSubTab,
    previewSetting,
    handleLogoUpload,
    clearLogo,
    handleHeroCoverUpload,
    clearHeroCover,
    handleHeroSideMediaUpload,
    clearHeroSideMedia,
    mirrorHeroSideMedia,
    restoreDefaultHeroSideMedia,
    handleAllCategoryImageUpload,
    clearAllCategoryImage,
    handleCategoryImageUpload,
    clearCategoryImage,
    handleNewCategoryImageUpload,
    updateCategoryField,
    updateCategorySizes,
    applyCategorySizePreset,
    applyNewCategorySizePreset,
    toggleCategoryDefaultColor,
    toggleNewCategoryColor,
    pickNewCategoryEmoji,
    addNewCategory,
    deleteCategory,
    handleBenefitImageUpload,
    clearBenefitImage,
    updateBenefitField,
    deleteBenefit,
    handleNewBenefitImageUpload,
    pickNewBenefitEmoji,
    addNewBenefit,
    handleSystemIconImageUpload,
    clearSystemIconImage,
    updateSystemIconEmoji,
    resetAppearanceDefaults,
    handleSavePersonalization,
    handleUpdateAdminPin,
    handleSaveFirebaseConfig,
    disconnectFirebase,
    handleSaveSupabaseConfig,
    disconnectSupabase,
    copySqlSchema,
    exportEncryptedCatalog,
    importEncryptedCatalog,
    acceptLgpdBanner,
    openLgpdModal,
    exportMyPersonalData,
    deleteMyPersonalData,
    closeModal
  };
})();

window.App = App;
document.addEventListener('DOMContentLoaded', () => App.init());
