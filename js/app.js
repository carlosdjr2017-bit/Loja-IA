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
    activeImageIndex: {},
    bag: [],
    adminUnlocked: false,
    adminTab: 'produtos', // 'produtos' | 'whatsapp' | 'personalizar' | 'seguranca'
    personalizeSubTab: 'identidade', // 'identidade' | 'visual' | 'estrutura' | 'categorias'
    editingProduct: null,
    formImages: [],
    formSizes: ['33/34', '35/36', '37/38', '39/40', '41/42', '43/44']
  };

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
   * os atalhos circulares de departamento e os links do rodapé
   */
  function renderCategoryTabs() {
    const cats = getCategories();
    if (state.activeCategory !== 'todos' && !cats.some(c => c.id === state.activeCategory)) {
      state.activeCategory = 'todos';
    }

    // 1. Barra horizontal de departamentos no Header
    const seg = document.getElementById('category-segmented-control');
    if (seg) {
      seg.innerHTML = [
        `<button type="button" class="dg-dept-link ${state.activeCategory === 'todos' ? 'active' : ''}" data-category-btn="todos" onclick="App.setCategory('todos')" role="tab">Todos os Produtos</button>`,
        ...cats.map(cat => `
          <button
            type="button"
            class="dg-dept-link ${state.activeCategory === cat.id ? 'active' : ''}"
            data-category-btn="${escapeHtml(cat.id)}"
            onclick="App.setCategory('${escapeHtml(cat.id)}')"
            role="tab"
          >
            ${escapeHtml(cat.icon || '🏷️')} ${escapeHtml(cat.name)}
          </button>
        `)
      ].join('');
    }

    // 2. Atalhos Circulares ("Navegue por Departamento")
    const circlesGrid = document.getElementById('category-circles-grid');
    if (circlesGrid) {
      circlesGrid.innerHTML = [
        `
          <button type="button" class="dg-circle-card ${state.activeCategory === 'todos' ? 'active' : ''}" onclick="App.setCategory('todos', true)">
            <span class="dg-circle-ring">🛍️</span>
            <span class="dg-circle-label">Todos</span>
          </button>
        `,
        ...cats.map(cat => `
          <button type="button" class="dg-circle-card ${state.activeCategory === cat.id ? 'active' : ''}" onclick="App.setCategory('${escapeHtml(cat.id)}', true)">
            <span class="dg-circle-ring">${escapeHtml(cat.icon || '🏷️')}</span>
            <span class="dg-circle-label">${escapeHtml(cat.name)}</span>
          </button>
        `)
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
      return `<video src="${safeSrc}" class="${cls}" autoplay loop muted playsinline disablepictureinpicture></video>`;
    }
    return `<img src="${safeSrc}" alt="${escapeHtml(altText)}" class="${cls}" loading="eager" />`;
  }

  function applyHeroSideMedia() {
    const s = state.settings;
    const grid = document.getElementById('hero-inner-grid');
    const leftSlot = document.getElementById('hero-side-left');
    const rightSlot = document.getElementById('hero-side-right');
    if (!grid || !leftSlot || !rightSlot) return;

    const enabled = s.show_hero_sides !== false;
    const leftSrc = (s.hero_side_left || '').trim();
    const rightSrc = (s.hero_side_right || '').trim();

    if (!enabled || (!leftSrc && !rightSrc)) {
      grid.classList.remove('has-side-media');
      leftSlot.classList.add('hidden');
      rightSlot.classList.add('hidden');
      leftSlot.innerHTML = '';
      rightSlot.innerHTML = '';
      return;
    }

    grid.classList.add('has-side-media');

    if (leftSrc) {
      leftSlot.classList.remove('hidden');
      if (leftSlot.getAttribute('data-current-src') !== leftSrc) {
        leftSlot.setAttribute('data-current-src', leftSrc);
        leftSlot.innerHTML = `<div class="dg-hero-side-frame">${buildSideMediaTag(leftSrc, 'Destaque esquerdo')}</div>`;
      }
    } else {
      leftSlot.classList.add('hidden');
      leftSlot.removeAttribute('data-current-src');
      leftSlot.innerHTML = '';
    }

    if (rightSrc) {
      rightSlot.classList.remove('hidden');
      if (rightSlot.getAttribute('data-current-src') !== rightSrc) {
        rightSlot.setAttribute('data-current-src', rightSrc);
        rightSlot.innerHTML = `<div class="dg-hero-side-frame">${buildSideMediaTag(rightSrc, 'Destaque direito')}</div>`;
      }
    } else {
      rightSlot.classList.add('hidden');
      rightSlot.removeAttribute('data-current-src');
      rightSlot.innerHTML = '';
    }

    // Garante reprodução contínua imediata (modo GIF) em todos os navegadores
    grid.querySelectorAll('video').forEach(vid => {
      vid.muted = true;
      vid.loop = true;
      vid.playsInline = true;
      const playPromise = vid.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {});
      }
    });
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
    if (benefitCity) benefitCity.textContent = s.store_city || 'Atendimento e entrega rápida';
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
    const cleanPhone = (s.whatsapp_number || '').replace(/\D/g, '');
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

      const selectedSize = state.selectedSizes[product.id] || sizes[0];
      state.selectedSizes[product.id] = selectedSize;

      const formattedPrice = state.settings.show_prices ? formatCurrency(product.price) : null;
      const categoryLabel = `${escapeHtml(catMeta.icon || '🏷️')} ${escapeHtml(catMeta.name)}`;
      const sizePromptLabel = `1. Escolha (${escapeHtml(catMeta.sizeLabel || 'Tamanho')}):`;

      return `
        <article class="product-card animate-fade-in" data-product-id="${product.id}">
          <div class="product-media">
            <img src="${escapeHtml(currentImgUrl)}" alt="${escapeHtml(product.name)}" loading="lazy" />
            <span class="product-category-pill">${categoryLabel}</span>
            ${images.length > 1 ? `
              <div class="gallery-dots" role="tablist" aria-label="Fotos do produto">
                ${images.map((_, idx) => `
                  <button
                    type="button"
                    class="gallery-dot ${idx === currentImgIdx ? 'active' : ''}"
                    onclick="App.changeProductImage('${product.id}', ${idx})"
                    aria-label="Foto ${idx + 1}"
                  ></button>
                `).join('')}
              </div>
            ` : ''}
          </div>

          <div class="product-body">
            <h3 class="product-title">${escapeHtml(product.name)}</h3>
            ${product.description ? `<p class="product-desc">${escapeHtml(product.description)}</p>` : ''}
            ${formattedPrice ? `
              <div class="product-price-block">
                <div class="product-price-tag">${formattedPrice}</div>
                <div class="product-price-note">💬 Confirmar pedido no WhatsApp</div>
              </div>
            ` : ''}

            <span class="sizes-label">${sizePromptLabel}</span>
            <div class="sizes-selector" role="radiogroup" aria-label="${sizePromptLabel}">
              ${sizes.map(size => `
                <button
                  type="button"
                  class="size-chip ${selectedSize === size ? 'selected' : ''}"
                  onclick="App.selectSize('${product.id}', '${escapeHtml(size)}')"
                  aria-pressed="${selectedSize === size}"
                >
                  ${escapeHtml(size)}
                </button>
              `).join('')}
            </div>

            <div class="product-actions">
              ${state.settings.allow_multiple_items ? `
                <button
                  type="button"
                  class="hig-btn hig-btn-secondary hig-btn-sm"
                  style="flex: 1;"
                  onclick="App.addToBag('${product.id}', false)"
                >
                  + Adicionar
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

  function selectSize(productId, size) {
    state.selectedSizes[productId] = size;
    renderCatalog();
  }

  function changeProductImage(productId, imageIndex) {
    state.activeImageIndex[productId] = imageIndex;
    renderCatalog();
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

    const chosenSize = state.selectedSizes[productId] || (product.sizes && product.sizes[0]) || 'Único';

    if (!state.settings.allow_multiple_items) {
      state.bag = [{ product, size: chosenSize, qty: 1 }];
    } else {
      const existingIndex = state.bag.findIndex(item => item.product.id === productId && item.size === chosenSize);
      if (existingIndex > -1) {
        state.bag[existingIndex].qty += 1;
      } else {
        state.bag.push({ product, size: chosenSize, qty: 1 });
      }
    }

    renderBagBar();

    if (openCheckinImmediately) {
      openPreCheckinModal();
    } else {
      showToast(`"${product.name}" (Tam: ${chosenSize}) adicionado! Selecione mais itens ou clique em Finalizar.`);
    }
  }

  function removeFromBag(index) {
    state.bag.splice(index, 1);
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
   * PRÉ-CHECK-IN DO COMPRADOR (APENAS NOME, TELEFONE E ENDEREÇO -> WHATSAPP)
   * ==========================================================================
   */
  async function openPreCheckinModal() {
    if (state.bag.length === 0) {
      showToast('Selecione pelo menos um produto na vitrine primeiro.');
      return;
    }

    renderPreCheckinItems();

    const savedProfile = await window.CryptoEngine.getSecureStorage(SAVED_CHECKIN_USER_KEY, null);
    if (savedProfile) {
      document.getElementById('checkin-name').value = savedProfile.name || '';
      document.getElementById('checkin-phone').value = savedProfile.phone || '';
      document.getElementById('checkin-address').value = savedProfile.address || '';
    }

    openModal('pre-checkin-modal');
  }

  function renderPreCheckinItems() {
    const listContainer = document.getElementById('checkin-selected-items');
    if (!listContainer) return;

    listContainer.innerHTML = state.bag.map((item, idx) => {
      const priceStr = (state.settings.show_prices && item.product.price)
        ? ` • ${formatCurrency(item.product.price * item.qty)}`
        : '';
      const catMeta = getCategoryMeta(item.product.category);
      const sizeLabel = catMeta.sizeLabel || 'Tamanho';

      return `
        <div class="flex items-center justify-between p-3 bg-secondary rounded-lg" style="margin-bottom: 8px;">
          <div>
            <div class="text-subhead font-semibold">${escapeHtml(item.product.name)} ${item.qty > 1 ? `(x${item.qty})` : ''}</div>
            <div class="text-caption1 text-secondary">${sizeLabel}: <strong>${escapeHtml(item.size)}</strong>${priceStr}</div>
          </div>
          <button type="button" class="hig-btn hig-btn-destructive hig-btn-sm" onclick="App.removeFromBag(${idx})" aria-label="Remover item">
            ✕
          </button>
        </div>
      `;
    }).join('');
  }

  async function handlePreCheckinSubmit(event) {
    event.preventDefault();

    const name = window.CryptoEngine.sanitizeInput(document.getElementById('checkin-name').value);
    const phone = window.CryptoEngine.sanitizeInput(document.getElementById('checkin-phone').value);
    const address = window.CryptoEngine.sanitizeInput(document.getElementById('checkin-address').value);
    const lgpdConsent = document.getElementById('checkin-lgpd-consent').checked;

    if (!name || !phone || !address) {
      showToast('Preencha seu Nome, Telefone e Endereço para continuar.');
      return;
    }

    if (!lgpdConsent) {
      showToast('Marque a confirmação de proteção de dados (LGPD) para enviar.');
      return;
    }

    const protocol = await window.CryptoEngine.generateOrderProtocol({
      itemsCount: state.bag.length,
      timestamp: Date.now()
    });

    await window.SupabaseService.recordLgpdConsent(protocol.fullHash, 'pre_checkin_whatsapp');
    await window.CryptoEngine.setSecureStorage(SAVED_CHECKIN_USER_KEY, { name, phone, address });

    const itemsLines = state.bag.map((item, i) => {
      const catMeta = getCategoryMeta(item.product.category);
      const catType = catMeta.sizeLabel || 'Tamanho';
      const pricePart = (state.settings.show_prices && item.product.price)
        ? ` | Valor: ${formatCurrency(item.product.price * item.qty)}`
        : '';
      return `${i + 1}. *${item.product.name}* (${item.qty}x)\n   • ${catType}: *${item.size}*${pricePart}`;
    }).join('\n\n');

    const greeting = state.settings.whatsapp_greeting || `Olá! Gostaria de confirmar meu pedido na *${state.settings.store_name}*:`;

    const messageLines = [
      greeting,
      ``,
      `🛍️ *ITENS ESCOLHIDOS:*`,
      itemsLines,
      ``,
      `📋 *MEUS DADOS DE PRÉ-CHECK-IN:*`,
      `• *Nome:* ${name}`,
      `• *Telefone:* ${phone}`,
      `• *Endereço:* ${address}`,
      ``,
      `🔒 _Protocolo Criptográfico LGPD: #${protocol.shortCode}_`
    ];

    const encodedMessage = encodeURIComponent(messageLines.join('\n'));
    const cleanTargetPhone = (state.settings.whatsapp_number || '').replace(/\D/g, '');

    const whatsappUrl = cleanTargetPhone
      ? `https://wa.me/${cleanTargetPhone}?text=${encodedMessage}`
      : `https://api.whatsapp.com/send?text=${encodedMessage}`;

    closeModal('pre-checkin-modal');
    state.bag = [];
    renderBagBar();

    window.open(whatsappUrl, '_blank', 'noopener,noreferrer');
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
      <div style="max-width: 420px; margin: var(--space-4) auto; text-align: center;">
        <div class="empty-icon-circle" style="margin-bottom: var(--space-3);">🔐</div>
        <h3 class="text-title2" style="margin-bottom: var(--space-2);">Criar Senha do Administrador</h3>
        <p class="text-subhead text-secondary" style="margin-bottom: var(--space-5);">
          Defina uma senha para que <strong>somente você (administrador)</strong> possa cadastrar produtos e alterar o site em qualquer aparelho.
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
      <div style="max-width: 380px; margin: var(--space-6) auto; text-align: center;">
        <div class="empty-icon-circle" style="margin-bottom: var(--space-3);">🔒</div>
        <h3 class="text-title2" style="margin-bottom: var(--space-2);">Área Restrita do Administrador</h3>
        <p class="text-subhead text-secondary" style="margin-bottom: var(--space-5);">
          Digite sua senha de administrador para gerenciar produtos, WhatsApp e personalização da vitrine.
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
            Entrar no Painel
          </button>
        </form>

        <div style="margin-top: var(--space-4);">
          <button
            type="button"
            class="hig-btn hig-btn-ghost hig-btn-sm"
            onclick="App.renderAdminResetScreen()"
            style="font-size: 12px; color: var(--label-secondary);"
          >
            🔑 Esqueci minha senha / Redefinir
          </button>
        </div>
      </div>
    `;
  }

  function renderAdminResetScreen() {
    const content = document.getElementById('admin-modal-body');
    if (!content) return;

    content.innerHTML = `
      <div style="max-width: 420px; margin: var(--space-4) auto; text-align: center;">
        <div class="empty-icon-circle" style="margin-bottom: var(--space-3);">🔑</div>
        <h3 class="text-title2" style="margin-bottom: var(--space-2);">Redefinir Senha do Administrador</h3>
        <p class="text-subhead text-secondary" style="margin-bottom: var(--space-5);">
          Por segurança, digite o <strong>Project ID do seu Firebase</strong> (código secreto de recuperação do dono) e escolha sua nova senha.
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

  function switchAdminTab(tab) {
    state.adminTab = tab;
    renderAdminDashboard();
  }

  /**
   * Renderiza o Painel do Administrador (Intuitivo, Visual e Sem Complicações)
   */
  function renderAdminDashboard() {
    const content = document.getElementById('admin-modal-body');
    if (!content) return;

    const supCreds = window.SupabaseService.getCredentials();

    content.innerHTML = `
      <div class="flex items-center justify-between flex-wrap gap-3" style="margin-bottom: var(--space-5);">
        <div class="segmented-control">
          <button type="button" class="segment-btn ${state.adminTab === 'produtos' ? 'active' : ''}" onclick="App.switchAdminTab('produtos')">
            📦 1. Cadastrar Produtos (${state.products.length})
          </button>
          <button type="button" class="segment-btn ${state.adminTab === 'whatsapp' ? 'active' : ''}" onclick="App.switchAdminTab('whatsapp')">
            💬 2. WhatsApp & Contato
          </button>
          <button type="button" class="segment-btn ${state.adminTab === 'personalizar' ? 'active' : ''}" onclick="App.switchAdminTab('personalizar')">
            🎨 3. Personalizar Site
          </button>
          <button type="button" class="segment-btn ${state.adminTab === 'seguranca' ? 'active' : ''}" onclick="App.switchAdminTab('seguranca')">
            🔐 4. Senha & Nuvem
          </button>
        </div>

        <button type="button" class="hig-btn hig-btn-destructive hig-btn-sm" onclick="App.lockAdminSession()">
          🔒 Sair / Bloquear Painel
        </button>
      </div>

      ${state.adminTab === 'produtos' ? renderAdminProductsTab() : ''}
      ${state.adminTab === 'whatsapp' ? renderAdminWhatsappTab() : ''}
      ${state.adminTab === 'personalizar' ? renderAdminPersonalizeTab() : ''}
      ${state.adminTab === 'seguranca' ? renderAdminSecurityAndCloudTab(supCreds) : ''}
    `;

    if (state.adminTab === 'seguranca') {
      refreshStorageDiagnostics();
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
      price: ''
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

            <!-- Passo 2: Nome e Preço -->
            <div class="grid" style="grid-template-columns: 1.4fr 1fr; gap: var(--space-3);">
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

              <!-- Miniaturas das fotos adicionadas -->
              <div class="uploaded-photos-strip" id="admin-photos-preview">
                ${state.formImages.map((imgSrc, idx) => `
                  <div class="uploaded-photo-item">
                    <img src="${escapeHtml(imgSrc)}" alt="Foto ${idx + 1}" />
                    <button type="button" class="uploaded-photo-remove" onclick="App.removeFormImage(${idx})" title="Remover foto">✕</button>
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

            <!-- Passo 5: Descrição curta -->
            <div class="form-group">
              <label class="form-label" for="prod-desc">5. Descrição Curta (Opcional)</label>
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
                          ${escapeHtml(catMeta.icon || '🏷️')} ${escapeHtml(catMeta.name)} • ${priceTxt}
                        </div>
                        <div class="text-caption2 text-tertiary">
                          Tam: ${(prod.sizes || []).join(', ')}
                        </div>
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
            1. <strong>Chinelo Nuvem Slide</strong> (1x)<br/>
            &nbsp;&nbsp;&nbsp;• Numeração: <strong>39/40</strong> | Valor: R$ 69,90<br/><br/>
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
  function renderAdminPersonalizeTab() {
    const s = state.settings;
    const sub = state.personalizeSubTab || 'identidade';
    const categories = getCategories();

    return `
      <div class="admin-card">
        <div class="flex items-center justify-between flex-wrap gap-3" style="margin-bottom: var(--space-3);">
          <div>
            <h4 class="text-title3" style="margin-bottom: 2px;">🎨 Editor de Aparência & Estrutura do Site</h4>
            <p class="text-caption1 text-secondary">
              As mudanças aparecem em tempo real. Quando gostar do resultado, clique em <strong>Salvar Tudo</strong> lá embaixo!
            </p>
          </div>
          <button type="button" class="hig-btn hig-btn-ghost hig-btn-sm" onclick="App.resetAppearanceDefaults()">
            ↺ Restaurar Padrão
          </button>
        </div>

        <!-- Sub-abas Visuais -->
        <div class="sub-tabs" role="tablist">
          <button type="button" class="sub-tab-btn ${sub === 'identidade' ? 'active' : ''}" onclick="App.switchPersonalizeSubTab('identidade')">
            🖼️ Identidade & Capa
          </button>
          <button type="button" class="sub-tab-btn ${sub === 'visual' ? 'active' : ''}" onclick="App.switchPersonalizeSubTab('visual')">
            🎨 Cores, Tema & Vidro
          </button>
          <button type="button" class="sub-tab-btn ${sub === 'estrutura' ? 'active' : ''}" onclick="App.switchPersonalizeSubTab('estrutura')">
            📐 Estrutura & Avisos
          </button>
          <button type="button" class="sub-tab-btn ${sub === 'categorias' ? 'active' : ''}" onclick="App.switchPersonalizeSubTab('categorias')">
            🏷️ Categorias (${categories.length})
          </button>
        </div>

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

        <!-- SUB-ABA 4: CATEGORIAS PERSONALIZÁVEIS -->
        ${sub === 'categorias' ? `
          <div class="flex flex-col gap-3">
            <p class="text-footnote text-secondary">
              Renomeie as categorias atuais, troque os ícones ou crie novas categorias (ex: Bonés, Bolsas, Acessórios, Promoções).
            </p>

            <!-- Lista de categorias existentes -->
            <div>
              ${categories.map((cat, idx) => `
                <div class="category-edit-row">
                  <div class="grid" style="grid-template-columns: 74px 1fr 1fr; gap: 8px; margin-bottom: 8px;">
                    <div>
                      <label class="form-label" style="font-size: 11px;">Ícone</label>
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
                  <div class="flex items-end gap-2">
                    <div style="flex: 1;">
                      <label class="form-label" style="font-size: 11px;">Tamanhos Padrão (separados por vírgula)</label>
                      <input
                        type="text"
                        class="form-input"
                        value="${escapeHtml((cat.defaultSizes || []).join(', '))}"
                        onchange="App.updateCategorySizes(${idx}, this.value)"
                      />
                    </div>
                    ${categories.length > 1 ? `
                      <button type="button" class="hig-btn hig-btn-destructive hig-btn-sm" onclick="App.deleteCategory(${idx})" title="Remover categoria">
                        Apagar
                      </button>
                    ` : ''}
                  </div>
                </div>
              `).join('')}
            </div>

            <!-- Adicionar Nova Categoria -->
            <div class="p-4 bg-tertiary rounded-xl" style="border: 1px dashed var(--separator-opaque);">
              <div class="text-subhead font-semibold" style="margin-bottom: 10px;">➕ Criar Nova Categoria</div>
              <div class="grid" style="grid-template-columns: 74px 1fr 1fr; gap: 8px; margin-bottom: 8px;">
                <div>
                  <label class="form-label" style="font-size: 11px;">Ícone</label>
                  <input type="text" id="new-cat-icon" class="form-input text-center" value="🧢" />
                </div>
                <div>
                  <label class="form-label" style="font-size: 11px;">Nome *</label>
                  <input type="text" id="new-cat-name" class="form-input" placeholder="Ex: Bonés ou Bolsas" />
                </div>
                <div>
                  <label class="form-label" style="font-size: 11px;">Medida</label>
                  <input type="text" id="new-cat-sizelabel" class="form-input" placeholder="Ex: Tamanho" value="Tamanho" />
                </div>
              </div>
              <div class="form-group" style="margin-bottom: 8px;">
                <label class="form-label" style="font-size: 11px;">Tamanhos Padrão (separados por vírgula)</label>
                <input type="text" id="new-cat-sizes" class="form-input" value="Único" placeholder="Ex: Único ou P, M, G" />
              </div>
              <div style="margin-bottom: 12px;">
                <span class="text-caption2 text-secondary">Toque para escolher um ícone rápido:</span>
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
    if (!state.editingProduct) {
      state.editingProduct = {
        id: '',
        name: document.getElementById('prod-name') ? document.getElementById('prod-name').value : '',
        category: newCat,
        description: document.getElementById('prod-desc') ? document.getElementById('prod-desc').value : '',
        price: document.getElementById('prod-price') ? document.getElementById('prod-price').value : ''
      };
    } else {
      state.editingProduct.category = newCat;
    }

    const catMeta = getCategoryMeta(newCat);
    state.formSizes = Array.isArray(catMeta.defaultSizes) && catMeta.defaultSizes.length > 0
      ? [...catMeta.defaultSizes]
      : ['P', 'M', 'G'];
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
  }

  function syncCustomSizesInput(rawVal) {
    state.formSizes = rawVal.split(',').map(s => s.trim()).filter(Boolean);
  }

  async function handleImageUpload(event) {
    const files = Array.from(event.target.files || []);
    if (files.length === 0) return;

    for (const file of files) {
      try {
        const compressedDataUrl = await compressImageFile(file, 900, 0.82);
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

  function refreshPhotosPreviewStrip() {
    const strip = document.getElementById('admin-photos-preview');
    if (!strip) return;
    strip.innerHTML = state.formImages.map((imgSrc, idx) => `
      <div class="uploaded-photo-item">
        <img src="${escapeHtml(imgSrc)}" alt="Foto ${idx + 1}" />
        <button type="button" class="uploaded-photo-remove" onclick="App.removeFormImage(${idx})" title="Remover foto">✕</button>
      </div>
    `).join('');
  }

  function compressImageFile(file, maxWidth = 900, quality = 0.82) {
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
    const description = document.getElementById('prod-desc').value.trim();
    const sizesRaw = document.getElementById('prod-custom-sizes').value;

    const sizes = sizesRaw.split(',').map(s => s.trim()).filter(Boolean);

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
        sizes,
        images: [...state.formImages]
      });

      state.editingProduct = null;
      state.formImages = [];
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
    state.editingProduct = JSON.parse(JSON.stringify(prod));
    state.formImages = Array.isArray(prod.images) ? [...prod.images] : [];
    const catMeta = getCategoryMeta(prod.category);
    state.formSizes = Array.isArray(prod.sizes) && prod.sizes.length > 0
      ? [...prod.sizes]
      : [...(catMeta.defaultSizes || ['P', 'M', 'G'])];
    renderAdminDashboard();
  }

  function cancelEditProduct() {
    state.editingProduct = null;
    state.formImages = [];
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
    const cleanPhone = (rawNum || '').replace(/\D/g, '');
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
    renderAdminDashboard();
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
        // Preserva 100% da animação de GIFs e Vídeos MP4/WebM
        if (file.size > 750 * 1024) {
          showToast('Atenção: este GIF/vídeo tem mais de 750 KB. Para sincronizar na nuvem Firebase, prefira um arquivo menor ou cole o link (URL) abaixo.');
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
    cats[idx] = { ...cats[idx], defaultSizes: parsed.length > 0 ? parsed : ['Único'] };
    state.settings.categories = cats;
  }

  function pickNewCategoryEmoji(emoji) {
    const el = document.getElementById('new-cat-icon');
    if (el) el.value = emoji;
  }

  function addNewCategory() {
    const icon = (document.getElementById('new-cat-icon')?.value || '🏷️').trim();
    const name = (document.getElementById('new-cat-name')?.value || '').trim();
    const sizeLabel = (document.getElementById('new-cat-sizelabel')?.value || 'Tamanho').trim();
    const sizesRaw = document.getElementById('new-cat-sizes')?.value || 'Único';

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
      sizeLabel: sizeLabel || 'Tamanho',
      defaultSizes: defaultSizes.length > 0 ? defaultSizes : ['Único']
    });

    state.settings.categories = cats;
    applyThemeAndBranding();
    renderCatalog();
    renderAdminDashboard();
    showToast(`Categoria "${name}" criada! Clique em "Salvar Todas as Alterações" para gravar.`);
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

    // Fechar modais com tecla Escape
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        ['pre-checkin-modal', 'admin-modal', 'lgpd-modal'].forEach(closeModal);
      }
    });

    // Fechar modais ao clicar no fundo escuro (backdrop)
    ['pre-checkin-modal', 'admin-modal', 'lgpd-modal'].forEach(id => {
      const modalEl = document.getElementById(id);
      if (modalEl) {
        modalEl.addEventListener('click', e => {
          if (e.target === modalEl) {
            closeModal(id);
          }
        });
      }
    });
  }

  return {
    init,
    setCategory,
    selectSize,
    changeProductImage,
    addToBag,
    removeFromBag,
    openPreCheckinModal,
    handlePreCheckinSubmit,
    openAdminModal,
    toggleAdminPasswordVisibility,
    renderAdminResetScreen,
    handleConfirmAdminReset,
    handleCreateInitialPassword,
    verifyAdminPin,
    lockAdminSession,
    switchAdminTab,
    handleCategoryChangeInForm,
    toggleAdminSize,
    syncCustomSizesInput,
    handleImageUpload,
    removeFormImage,
    handleSaveProduct,
    startEditProduct,
    cancelEditProduct,
    handleDeleteProduct,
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
    updateCategoryField,
    updateCategorySizes,
    pickNewCategoryEmoji,
    addNewCategory,
    deleteCategory,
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
