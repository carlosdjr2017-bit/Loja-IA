/**
 * ============================================================================
 * CAMADA DE INTEGRAÇÃO EM NUVEM: FIREBASE FIRESTORE + SUPABASE + COFRE LOCAL
 * ============================================================================
 * Suporta:
 * 1. Firebase Cloud Firestore (via REST API oficial v1 — zero configuração complexa,
 *    basta informar o Project ID e Web API Key no Painel do Administrador).
 * 2. Supabase Cloud (PostgreSQL + RLS).
 * 3. Cofre Local Criptografado (AES-256-GCM) — funciona mesmo offline e sincroniza
 *    automaticamente com o Firebase ou Supabase assim que conectado.
 */

const SupabaseService = (() => {
  const SUPABASE_CONFIG_KEY = 'hig_supabase_credentials_enc';
  const FIREBASE_CONFIG_KEY = 'hig_firebase_credentials_enc';
  const LOCAL_PRODUCTS_KEY = 'hig_catalog_products_enc';
  const LOCAL_SETTINGS_KEY = 'hig_store_settings_enc';
  const LOCAL_LGPD_LOGS_KEY = 'hig_lgpd_audit_logs_enc';
  const LOCAL_METRICS_KEY = 'hig_store_metrics_enc';

  function safeUUID() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }

  let supabaseClient = null;
  let currentConfig = { url: '', anonKey: '' };
  let firebaseConfig = {
    projectId: 'vitrine-loja-fb269',
    apiKey: 'AIzaSyCrFteCZ4kNTqiDVZq52KF72GG08P-drOo'
  };

  const DEFAULT_CATEGORIES = [
    {
      id: 'chinelos',
      name: 'Chinelos',
      icon: '🩴',
      sizeLabel: 'Numeração',
      defaultSizes: ['33/34', '35/36', '37/38', '39/40', '41/42', '43/44']
    },
    {
      id: 'roupas',
      name: 'Roupas',
      icon: '👕',
      sizeLabel: 'Tamanho',
      defaultSizes: ['PP', 'P', 'M', 'G', 'GG', 'XG']
    }
  ];

  const DEFAULT_BENEFITS = [
    { id: 'b1', icon: '💬', image: '', title: 'Pedido Fácil no WhatsApp', subtitle: 'Escolha aqui e confirme direto no chat', action: 'whatsapp' },
    { id: 'b2', icon: '👟', image: '', title: 'Numeração & Tamanho', subtitle: 'Reserve sua medida exata na vitrine', action: 'none' },
    { id: 'b3', icon: '🚚', image: '', title: 'Entrega Combinada', subtitle: 'Atendimento e entrega rápida', action: 'none' },
    { id: 'b4', icon: '🛡️', image: '', title: 'LGPD & Criptografia AES-256', subtitle: 'Dados protegidos de ponta a ponta', action: 'lgpd' }
  ];

  const DEFAULT_SETTINGS = {
    id: 'default',
    store_name: 'Vitrine Premium',
    store_subtitle: 'Moda dos pés à cabeça • Chinelos & Roupas',
    logo_url: '',
    hero_badge: 'NOVA COLEÇÃO • MODA DOS PÉS À CABEÇA',
    hero_title: 'Estilo dos pés à cabeça, confirmado no WhatsApp.',
    hero_description: 'Explore nossa vitrine de chinelos e roupas, escolha sua numeração ou tamanho e finalize seu pedido com atendimento rápido direto pelo WhatsApp.',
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
    accent_color: '#D90429',
    theme_mode: 'light',        // 'auto' | 'light' | 'dark'
    bg_tint: 'minimal',         // 'default' | 'warm' | 'cool' | 'rose' | 'minimal'
    font_style: 'apple',        // 'apple' | 'editorial' | 'rounded'
    glass_intensity: 'medium',  // 'low' | 'medium' | 'high'
    grid_columns: '4',          // 'auto' | '2' | '3' | '4' | 'list'
    photo_aspect: '3 / 4',      // '1 / 1' | '3 / 4' | '4 / 3'
    card_radius: 'soft',        // 'rounded' | 'soft' | 'sharp'
    announcement_enabled: true,
    announcement_text: '🔥 MODA DOS PÉS À CABEÇA • ESCOLHA NA VITRINE E CONFIRME SEU PEDIDO DIRETO NO WHATSAPP',
    announcement_bg: 'dark',    // 'accent' | 'dark' | 'green'
    show_hero: true,
    show_benefits_bar: true,
    show_category_circles: true,
    show_search: true,
    show_category_bar: true,
    show_footer: true,
    show_prices: true,
    allow_multiple_items: true,
    dept_frame_shape: 'circle',   // 'circle' | 'squircle' | 'square' | 'portrait' | 'frameless'
    dept_frame_border: 'solid',   // 'solid' | 'accent' | 'double' | 'glass' | 'none'
    dept_icon_size: 'md',         // 'sm' | 'md' | 'lg'
    all_category_icon: '🛍️',
    all_category_image: '',
    categories: DEFAULT_CATEGORIES,
    benefits_card_style: 'card',    // 'card' | 'glass' | 'accent' | 'minimal'
    benefits_icon_shape: 'circle',  // 'circle' | 'squircle' | 'square' | 'frameless'
    benefits_icon_border: 'soft',   // 'soft' | 'accent' | 'double' | 'glass' | 'none'
    benefits_icon_size: 'md',       // 'sm' | 'md' | 'lg'
    benefits_items: DEFAULT_BENEFITS,
    system_icon_shape: 'circle',    // 'circle' | 'squircle' | 'square' | 'frameless'
    system_icon_border: 'soft',     // 'soft' | 'accent' | 'double' | 'glass' | 'none'
    system_icon_size: 'md',         // 'sm' | 'md' | 'lg'
    system_icons: {
      whatsapp: { icon: '💬', image: '' },
      bag: { icon: '🛍️', image: '' },
      admin: { icon: '🔒', image: '' },
      instagram: { icon: '📸', image: '' },
      lgpd: { icon: '🛡️', image: '' },
      security: { icon: '🔐', image: '' }
    },
    admin_pin_hash: '',
    dpo_contact: 'privacidade@loja.com.br'
  };

  function getDefaultSettings() {
    return JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
  }

  /**
   * Inicializa conexões salvas (Firebase ou Supabase) descriptografando com AES-256-GCM
   */
  async function init() {
    const savedFb = await window.CryptoEngine.getSecureStorage(FIREBASE_CONFIG_KEY, null);
    if (savedFb && savedFb.projectId && savedFb.apiKey) {
      firebaseConfig = savedFb;
    }

    const savedSup = await window.CryptoEngine.getSecureStorage(SUPABASE_CONFIG_KEY, null);
    if (savedSup && savedSup.url && savedSup.anonKey) {
      currentConfig = savedSup;
      connectClient(savedSup.url, savedSup.anonKey);
    }

    return isConnected() || isFirebaseConnected();
  }

  // ==========================================================================
  // HELPERS FIREBASE FIRESTORE REST API (CONVERSÃO JSON <-> FIRESTORE FIELDS)
  // ==========================================================================

  function isFirebaseConnected() {
    return Boolean(firebaseConfig.projectId && firebaseConfig.apiKey);
  }

  function getFirebaseCredentials() {
    return { ...firebaseConfig, connected: isFirebaseConnected() };
  }

  function getFirestoreBaseUrl() {
    return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseConfig.projectId.trim())}/databases/(default)/documents`;
  }

  function toFirestoreValue(val) {
    if (val === null || val === undefined) return { nullValue: null };
    if (typeof val === 'boolean') return { booleanValue: val };
    if (typeof val === 'number') return { doubleValue: val };
    if (Array.isArray(val)) {
      return { arrayValue: { values: val.map(toFirestoreValue) } };
    }
    if (typeof val === 'object') {
      const fields = {};
      Object.keys(val).forEach(k => { fields[k] = toFirestoreValue(val[k]); });
      return { mapValue: { fields } };
    }
    return { stringValue: String(val) };
  }

  function fromFirestoreValue(fieldObj) {
    if (!fieldObj) return null;
    if ('stringValue' in fieldObj) return fieldObj.stringValue;
    if ('booleanValue' in fieldObj) return Boolean(fieldObj.booleanValue);
    if ('integerValue' in fieldObj) return Number(fieldObj.integerValue);
    if ('doubleValue' in fieldObj) return Number(fieldObj.doubleValue);
    if ('nullValue' in fieldObj) return null;
    if ('arrayValue' in fieldObj) {
      return (fieldObj.arrayValue.values || []).map(fromFirestoreValue);
    }
    if ('mapValue' in fieldObj) {
      return fromFirestoreDoc({ fields: fieldObj.mapValue.fields || {} });
    }
    return null;
  }

  function toFirestoreDoc(obj) {
    const fields = {};
    Object.keys(obj).forEach(k => {
      fields[k] = toFirestoreValue(obj[k]);
    });
    return { fields };
  }

  function fromFirestoreDoc(doc) {
    if (!doc || !doc.fields) return null;
    const obj = {};
    Object.keys(doc.fields).forEach(k => {
      obj[k] = fromFirestoreValue(doc.fields[k]);
    });
    return obj;
  }

  async function saveFirebaseCredentials(projectId, apiKey) {
    if (!projectId || !apiKey) {
      firebaseConfig = { projectId: '', apiKey: '' };
      await window.CryptoEngine.removeSecureStorage(FIREBASE_CONFIG_KEY);
      return { ok: true, mode: 'local' };
    }

    firebaseConfig = {
      projectId: projectId.trim(),
      apiKey: apiKey.trim()
    };
    await window.CryptoEngine.setSecureStorage(FIREBASE_CONFIG_KEY, firebaseConfig);

    try {
      const testUrl = `${getFirestoreBaseUrl()}/store_settings/default?key=${encodeURIComponent(firebaseConfig.apiKey)}`;
      const res = await fetch(testUrl);
      if (res.status === 403 || res.status === 400) {
        const errData = await res.json().catch(() => ({}));
        return {
          ok: false,
          message: `Verifique se o Firestore Database está ativado e com as Regras publicadas (${errData.error?.message || res.status}).`
        };
      }
      await syncLocalToFirebase();
      return { ok: true, mode: 'firebase' };
    } catch (err) {
      return {
        ok: false,
        message: `Erro ao conectar ao Firebase: ${err.message}`
      };
    }
  }

  async function syncLocalToFirebase() {
    if (!isFirebaseConnected()) return;
    try {
      const localSettings = await window.CryptoEngine.getSecureStorage(LOCAL_SETTINGS_KEY, DEFAULT_SETTINGS);
      await fetch(`${getFirestoreBaseUrl()}/store_settings/default?key=${encodeURIComponent(firebaseConfig.apiKey)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(toFirestoreDoc(localSettings))
      });

      const localProducts = await window.CryptoEngine.getSecureStorage(LOCAL_PRODUCTS_KEY, []);
      for (const prod of localProducts) {
        await fetch(`${getFirestoreBaseUrl()}/products/${encodeURIComponent(prod.id)}?key=${encodeURIComponent(firebaseConfig.apiKey)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(toFirestoreDoc(prod))
        });
      }
    } catch (err) {
      console.warn('[FirebaseSync] Aviso na sincronização inicial:', err);
    }
  }

  // ==========================================================================
  // CONEXÃO SUPABASE
  // ==========================================================================

  function connectClient(url, anonKey) {
    try {
      const cleanUrl = url.trim().replace(/\/$/, '');
      const cleanKey = anonKey.trim();
      if (window.supabase && typeof window.supabase.createClient === 'function') {
        supabaseClient = window.supabase.createClient(cleanUrl, cleanKey, {
          auth: { persistSession: true }
        });
      }
      currentConfig = { url: cleanUrl, anonKey: cleanKey };
      return true;
    } catch (err) {
      supabaseClient = null;
      return false;
    }
  }

  function isConnected() {
    return Boolean(supabaseClient && currentConfig.url && currentConfig.anonKey);
  }

  function getCredentials() {
    return { ...currentConfig, connected: isConnected() };
  }

  async function saveCredentials(url, anonKey) {
    if (!url || !anonKey) {
      supabaseClient = null;
      currentConfig = { url: '', anonKey: '' };
      await window.CryptoEngine.removeSecureStorage(SUPABASE_CONFIG_KEY);
      return { ok: true, mode: 'local' };
    }

    connectClient(url, anonKey);
    await window.CryptoEngine.setSecureStorage(SUPABASE_CONFIG_KEY, currentConfig);

    try {
      const { error } = await supabaseClient.from('store_settings').select('id').limit(1);
      if (error) {
        return {
          ok: false,
          connected: true,
          needsSchema: true,
          message: `Conectado ao Supabase, mas falta rodar o Script SQL (${error.message}).`
        };
      }
      await syncLocalToCloud();
      return { ok: true, mode: 'cloud' };
    } catch (err) {
      return {
        ok: false,
        connected: false,
        message: `Não foi possível alcançar o Supabase: ${err.message}`
      };
    }
  }

  async function syncLocalToCloud() {
    if (!isConnected()) return;
    try {
      const localSettings = await window.CryptoEngine.getSecureStorage(LOCAL_SETTINGS_KEY, null);
      if (localSettings) {
        await supabaseClient.from('store_settings').upsert({
          ...DEFAULT_SETTINGS,
          ...localSettings,
          id: 'default',
          updated_at: new Date().toISOString()
        });
      }

      const localProducts = await window.CryptoEngine.getSecureStorage(LOCAL_PRODUCTS_KEY, []);
      if (Array.isArray(localProducts) && localProducts.length > 0) {
        for (const prod of localProducts) {
          await supabaseClient.from('products').upsert({
            ...prod,
            updated_at: new Date().toISOString()
          });
        }
      }
    } catch (err) {
      console.warn('[SupabaseService] Aviso na sincronização:', err);
    }
  }

  // ==========================================================================
  // OPERAÇÕES DE DADOS UNIFICADAS (FIREBASE -> SUPABASE -> COFRE LOCAL AES-256)
  // ==========================================================================

  const SAME_AS_LEFT_TOKEN = '__SAME_AS_LEFT__';
  const LOCAL_MEDIA_ONLY_TOKEN = '__LOCAL_IDB_MEDIA__';
  const FIRESTORE_MEDIA_PREFIX = '__FS_MEDIA__:';
  const FIRESTORE_CHUNK_SIZE = 620 * 1024; // 620 KB por bloco (bem abaixo do limite de 1 MB por doc no Firestore)
  const FIRESTORE_EXTERNALIZE_THRESHOLD = 180 * 1024; // Mídias > 180 KB vão para coleção dedicada store_media
  const MEDIA_FIELDS = ['hero_side_left', 'hero_side_right', 'hero_bg_image'];

  /**
   * Salva uma mídia (GIF / Vídeo / Foto) em blocos na coleção `store_media` do Firestore
   * para sincronizar perfeitamente entre computador, celular e Cloudflare sem limite de 1 MB.
   */
  async function saveChunkedMediaToFirestore(mediaKey, dataUrl) {
    if (!isFirebaseConnected() || !dataUrl) return null;
    const version = String(Date.now());
    const totalChunks = Math.ceil(dataUrl.length / FIRESTORE_CHUNK_SIZE);
    const keyParam = `?key=${encodeURIComponent(firebaseConfig.apiKey)}`;
    const baseUrl = getFirestoreBaseUrl();

    // Envia todos os blocos em paralelo
    const chunkPromises = [];
    for (let i = 0; i < totalChunks; i++) {
      const slice = dataUrl.slice(i * FIRESTORE_CHUNK_SIZE, (i + 1) * FIRESTORE_CHUNK_SIZE);
      chunkPromises.push(
        fetch(`${baseUrl}/store_media/${encodeURIComponent(`${mediaKey}__c${i}`)}${keyParam}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(toFirestoreDoc({
            media_key: mediaKey,
            chunk_index: i,
            version,
            data: slice
          }))
        })
      );
    }

    const chunkResponses = await Promise.all(chunkPromises);
    if (chunkResponses.some(r => !r.ok)) {
      throw new Error(`Falha ao enviar blocos de mídia (${mediaKey}) para o Firebase.`);
    }

    // Grava o manifesto da mídia
    const manifestRes = await fetch(`${baseUrl}/store_media/${encodeURIComponent(mediaKey)}${keyParam}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(toFirestoreDoc({
        media_key: mediaKey,
        total_chunks: totalChunks,
        version,
        updated_at: new Date().toISOString()
      }))
    });

    if (!manifestRes.ok) {
      throw new Error(`Falha ao salvar manifesto de mídia (${mediaKey}).`);
    }

    return `${FIRESTORE_MEDIA_PREFIX}${mediaKey}:${version}`;
  }

  /**
   * Baixa e remonta uma mídia sincronizada na coleção `store_media` do Firestore
   */
  async function loadChunkedMediaFromFirestore(pointerStr) {
    if (!isFirebaseConnected() || !pointerStr || !pointerStr.startsWith(FIRESTORE_MEDIA_PREFIX)) {
      return null;
    }

    const body = pointerStr.slice(FIRESTORE_MEDIA_PREFIX.length);
    const [mediaKey, expectedVersion] = body.split(':');
    if (!mediaKey) return null;

    // Verifica cache local em IndexedDB primeiro para carregamento instantâneo
    const cacheKey = `hig_media_cache_${mediaKey}`;
    const cached = await window.CryptoEngine.getSecureStorage(cacheKey, null);
    if (cached && cached.version === expectedVersion && cached.data) {
      return cached.data;
    }

    try {
      const keyParam = `?key=${encodeURIComponent(firebaseConfig.apiKey)}`;
      const baseUrl = getFirestoreBaseUrl();

      const manifestRes = await fetch(`${baseUrl}/store_media/${encodeURIComponent(mediaKey)}${keyParam}`);
      if (!manifestRes.ok) return cached ? cached.data : null;

      const manifestDoc = fromFirestoreDoc(await manifestRes.json());
      if (!manifestDoc || !manifestDoc.total_chunks) return cached ? cached.data : null;

      const totalChunks = Number(manifestDoc.total_chunks);
      const chunkFetches = [];
      for (let i = 0; i < totalChunks; i++) {
        chunkFetches.push(
          fetch(`${baseUrl}/store_media/${encodeURIComponent(`${mediaKey}__c${i}`)}${keyParam}`)
            .then(r => (r.ok ? r.json() : null))
            .then(d => fromFirestoreDoc(d))
        );
      }

      const chunks = await Promise.all(chunkFetches);
      if (chunks.some(c => !c || typeof c.data !== 'string')) {
        return cached ? cached.data : null;
      }

      chunks.sort((a, b) => Number(a.chunk_index) - Number(b.chunk_index));
      const fullDataUrl = chunks.map(c => c.data).join('');

      await window.CryptoEngine.setSecureStorage(cacheKey, {
        version: expectedVersion || manifestDoc.version,
        data: fullDataUrl
      });

      return fullDataUrl;
    } catch (err) {
      console.warn(`[Firebase] Erro ao baixar mídia sincronizada ${mediaKey}:`, err);
      return cached ? cached.data : null;
    }
  }

  function normalizeSettings(raw, localBackup = null) {
    const merged = { ...getDefaultSettings(), ...(raw || {}) };
    if (!Array.isArray(merged.categories) || merged.categories.length === 0) {
      merged.categories = JSON.parse(JSON.stringify(DEFAULT_CATEGORIES));
    }
    if (!Array.isArray(merged.benefits_items) || merged.benefits_items.length === 0) {
      merged.benefits_items = JSON.parse(JSON.stringify(DEFAULT_BENEFITS));
    }

    // Restaura mídia pesada salva no cofre local IndexedDB caso exista marcador legado
    if (localBackup) {
      MEDIA_FIELDS.forEach(field => {
        if (merged[field] === LOCAL_MEDIA_ONLY_TOKEN && localBackup[field]) {
          merged[field] = localBackup[field];
        }
      });
    }

    // Expande referência deduplicada do lado direito
    if (merged.hero_side_right === SAME_AS_LEFT_TOKEN) {
      merged.hero_side_right = merged.hero_side_left || '';
    }

    return merged;
  }

  /**
   * Remove duplicação de Base64 idêntico entre hero_side_left e hero_side_right
   * (economiza até 50% do armazenamento quando a mesma mídia/GIF está nos dois lados)
   */
  function compactSettingsForStorage(settingsObj) {
    const copy = { ...settingsObj };
    delete copy._cloudMediaNote;
    if (
      copy.hero_side_left &&
      copy.hero_side_right &&
      copy.hero_side_left === copy.hero_side_right &&
      copy.hero_side_left.startsWith('data:')
    ) {
      copy.hero_side_right = SAME_AS_LEFT_TOKEN;
    }
    return copy;
  }

  async function resolveCloudMediaPointers(parsedObj) {
    const resolved = { ...parsedObj };
    for (const field of MEDIA_FIELDS) {
      if (typeof resolved[field] === 'string' && resolved[field].startsWith(FIRESTORE_MEDIA_PREFIX)) {
        const mediaData = await loadChunkedMediaFromFirestore(resolved[field]);
        if (mediaData) {
          resolved[field] = mediaData;
        }
      }
    }
    return resolved;
  }

  async function getSettings() {
    const localRaw = await window.CryptoEngine.getSecureStorage(LOCAL_SETTINGS_KEY, null);
    const localNormalized = localRaw ? normalizeSettings(localRaw) : null;

    // 1. Tenta Firebase Firestore se conectado
    if (isFirebaseConnected()) {
      try {
        const res = await fetch(`${getFirestoreBaseUrl()}/store_settings/default?key=${encodeURIComponent(firebaseConfig.apiKey)}`);
        if (res.ok) {
          const doc = await res.json();
          const parsed = fromFirestoreDoc(doc);
          if (parsed) {
            const hydrated = await resolveCloudMediaPointers(parsed);
            const merged = normalizeSettings(hydrated, localNormalized);
            await window.CryptoEngine.setSecureStorage(LOCAL_SETTINGS_KEY, compactSettingsForStorage(merged));
            return merged;
          }
        }
      } catch (err) {
        console.warn('[Firebase] Usando cache local criptografado:', err);
      }
    }

    // 2. Tenta Supabase se conectado
    if (isConnected()) {
      try {
        const { data, error } = await supabaseClient
          .from('store_settings')
          .select('*')
          .eq('id', 'default')
          .maybeSingle();

        if (!error && data) {
          const merged = normalizeSettings(data, localNormalized);
          await window.CryptoEngine.setSecureStorage(LOCAL_SETTINGS_KEY, compactSettingsForStorage(merged));
          return merged;
        }
      } catch (err) {
        console.warn('[Supabase] Usando cache local criptografado:', err);
      }
    }

    return localNormalized || getDefaultSettings();
  }

  async function updateSettings(newSettings) {
    const merged = normalizeSettings({
      ...newSettings,
      id: 'default',
      updated_at: new Date().toISOString()
    });

    const compacted = compactSettingsForStorage(merged);

    // 1. Salva a versão completa (já deduplicada) no Cofre Criptografado IndexedDB
    await window.CryptoEngine.setSecureStorage(LOCAL_SETTINGS_KEY, compacted);

    // 2. Sincroniza com o Firebase Firestore (externalizando GIFs/vídeos grandes em blocos na coleção store_media)
    if (isFirebaseConnected()) {
      const cloudPayload = { ...compacted };

      for (const field of MEDIA_FIELDS) {
        const val = cloudPayload[field];
        if (typeof val === 'string' && val.startsWith('data:') && val.length > FIRESTORE_EXTERNALIZE_THRESHOLD) {
          try {
            const pointer = await saveChunkedMediaToFirestore(field, val);
            if (pointer) {
              cloudPayload[field] = pointer;
              const version = pointer.split(':').pop();
              await window.CryptoEngine.setSecureStorage(`hig_media_cache_${field}`, { version, data: val });
            }
          } catch (err) {
            console.warn(`[Firebase] Fallback local para mídia ${field}:`, err);
            cloudPayload[field] = LOCAL_MEDIA_ONLY_TOKEN;
            merged._cloudMediaNote = true;
          }
        }
      }

      const res = await fetch(`${getFirestoreBaseUrl()}/store_settings/default?key=${encodeURIComponent(firebaseConfig.apiKey)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(toFirestoreDoc(cloudPayload))
      });
      if (!res.ok) {
        console.warn('[Firebase] Aviso ao gravar store_settings:', res.status);
      }
    }

    if (isConnected()) {
      const { error } = await supabaseClient.from('store_settings').upsert(compacted);
      if (error) throw new Error(`Erro ao salvar no Supabase: ${error.message}`);
    }

    return merged;
  }

  async function getProducts() {
    // 1. Tenta Firebase Firestore se conectado (percorre TODAS as páginas via nextPageToken)
    if (isFirebaseConnected()) {
      try {
        const allDocs = [];
        let pageToken = '';
        let pageCount = 0;
        let fetchedAnyPage = false;

        do {
          pageCount += 1;
          let url = `${getFirestoreBaseUrl()}/products?pageSize=100&key=${encodeURIComponent(firebaseConfig.apiKey)}`;
          if (pageToken) {
            url += `&pageToken=${encodeURIComponent(pageToken)}`;
          }
          const res = await fetch(url);
          if (!res.ok) {
            throw new Error(`Firestore HTTP ${res.status}`);
          }
          fetchedAnyPage = true;
          const data = await res.json();
          const pageDocs = (data.documents || []).map(fromFirestoreDoc).filter(Boolean);
          allDocs.push(...pageDocs);
          pageToken = data.nextPageToken || '';
        } while (pageToken && pageCount < 50);

        if (fetchedAnyPage) {
          allDocs.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
          try {
            await window.CryptoEngine.setSecureStorage(LOCAL_PRODUCTS_KEY, allDocs);
          } catch (cacheErr) {
            console.warn('[Firebase] Aviso ao atualizar cache local de produtos:', cacheErr);
          }
          return allDocs;
        }
      } catch (err) {
        console.warn('[Firebase] Usando produtos locais criptografados:', err);
      }
    }

    // 2. Tenta Supabase se conectado
    if (isConnected()) {
      try {
        const { data, error } = await supabaseClient
          .from('products')
          .select('*')
          .order('created_at', { ascending: false });

        if (!error && Array.isArray(data)) {
          await window.CryptoEngine.setSecureStorage(LOCAL_PRODUCTS_KEY, data);
          return data;
        }
      } catch (err) {
        console.warn('[Supabase] Usando produtos locais criptografados:', err);
      }
    }

    const localProducts = await window.CryptoEngine.getSecureStorage(LOCAL_PRODUCTS_KEY, []);
    return Array.isArray(localProducts) ? localProducts : [];
  }

  async function saveProduct(productData) {
    const products = await getProducts();
    const isEdit = Boolean(productData.id);
    const now = new Date().toISOString();

    const normalizedColors = Array.isArray(productData.colors)
      ? productData.colors
          .map(c => {
            if (typeof c === 'string') {
              const cleanName = window.CryptoEngine.sanitizeInput(c);
              return cleanName ? { name: cleanName, hex: '#1C1C1E' } : null;
            }
            if (c && c.name) {
              const cleanName = window.CryptoEngine.sanitizeInput(c.name);
              const cleanHex = String(c.hex || '#1C1C1E').trim().slice(0, 32);
              if (!cleanName) return null;
              const entry = { name: cleanName, hex: cleanHex };

              if (c.sizeStocks && typeof c.sizeStocks === 'object' && !Array.isArray(c.sizeStocks)) {
                const cleanSizeStocks = {};
                let sumBySize = 0;
                Object.keys(c.sizeStocks).forEach(szKey => {
                  const cleanKey = window.CryptoEngine.sanitizeInput(szKey).trim();
                  if (!cleanKey) return;
                  const q = Math.max(0, Math.floor(Number(c.sizeStocks[szKey]) || 0));
                  cleanSizeStocks[cleanKey] = q;
                  sumBySize += q;
                });
                if (Object.keys(cleanSizeStocks).length > 0) {
                  entry.sizeStocks = cleanSizeStocks;
                  entry.stock = sumBySize;
                }
              }

              if (entry.stock === undefined && c.stock !== undefined && c.stock !== null && c.stock !== '' && !isNaN(Number(c.stock))) {
                entry.stock = Math.max(0, Math.floor(Number(c.stock)));
              }
              return entry;
            }
            return null;
          })
          .filter(Boolean)
      : [];

    const hasPerColorStock = normalizedColors.length > 0 && normalizedColors.some(c => typeof c.stock === 'number');
    let parsedStock =
      productData.stock !== undefined && productData.stock !== null && productData.stock !== '' && !isNaN(Number(productData.stock))
        ? Math.max(0, Math.floor(Number(productData.stock)))
        : 0;

    if (hasPerColorStock) {
      normalizedColors.forEach(c => {
        if (typeof c.stock !== 'number' || isNaN(c.stock)) c.stock = 0;
      });
      parsedStock = normalizedColors.reduce((sum, c) => sum + c.stock, 0);
    }

    const normalizedProduct = {
      id: productData.id || safeUUID(),
      name: window.CryptoEngine.sanitizeInput(productData.name),
      category: window.CryptoEngine.sanitizeInput(productData.category || 'chinelos') || 'chinelos',
      description: window.CryptoEngine.sanitizeInput(productData.description || ''),
      price: productData.price !== null && productData.price !== '' && !isNaN(Number(productData.price))
        ? Number(productData.price)
        : null,
      stock: parsedStock,
      sizes: Array.isArray(productData.sizes) ? productData.sizes : [],
      colors: normalizedColors,
      images: Array.isArray(productData.images) && productData.images.length > 0 ? productData.images : [],
      active: productData.active !== false,
      created_at: productData.created_at || now,
      updated_at: now
    };

    const updatedList = isEdit
      ? products.map(p => (p.id === normalizedProduct.id ? normalizedProduct : p))
      : [normalizedProduct, ...products];

    await window.CryptoEngine.setSecureStorage(LOCAL_PRODUCTS_KEY, updatedList);

    if (isFirebaseConnected()) {
      await fetch(`${getFirestoreBaseUrl()}/products/${encodeURIComponent(normalizedProduct.id)}?key=${encodeURIComponent(firebaseConfig.apiKey)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(toFirestoreDoc(normalizedProduct))
      });
    }

    if (isConnected()) {
      const { error } = await supabaseClient.from('products').upsert(normalizedProduct);
      if (error) throw new Error(`Erro ao salvar produto no Supabase: ${error.message}`);
    }

    return normalizedProduct;
  }

  async function deleteProduct(productId) {
    const products = await getProducts();
    const filtered = products.filter(p => p.id !== productId);
    await window.CryptoEngine.setSecureStorage(LOCAL_PRODUCTS_KEY, filtered);

    if (isFirebaseConnected()) {
      await fetch(`${getFirestoreBaseUrl()}/products/${encodeURIComponent(productId)}?key=${encodeURIComponent(firebaseConfig.apiKey)}`, {
        method: 'DELETE'
      });
    }

    if (isConnected()) {
      const { error } = await supabaseClient.from('products').delete().eq('id', productId);
      if (error) throw new Error(`Erro ao excluir no Supabase: ${error.message}`);
    }

    return true;
  }

  async function recordLgpdConsent(consentHash, purpose = 'pre_checkin_whatsapp') {
    const entry = {
      id: safeUUID(),
      consent_hash: consentHash,
      purpose,
      policy_version: '1.0.0',
      encryption_cipher: 'AES-256-GCM + SHA-256',
      created_at: new Date().toISOString()
    };

    const logs = await window.CryptoEngine.getSecureStorage(LOCAL_LGPD_LOGS_KEY, []);
    logs.unshift(entry);
    await window.CryptoEngine.setSecureStorage(LOCAL_LGPD_LOGS_KEY, logs.slice(0, 100));

    if (isFirebaseConnected()) {
      try {
        await fetch(`${getFirestoreBaseUrl()}/lgpd_consent_logs/${encodeURIComponent(entry.id)}?key=${encodeURIComponent(firebaseConfig.apiKey)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(toFirestoreDoc(entry))
        });
      } catch (err) {
        console.warn('[Firebase] Log LGPD mantido localmente:', err);
      }
    }

    if (isConnected()) {
      try {
        await supabaseClient.from('lgpd_consent_logs').insert(entry);
      } catch (err) {
        console.warn('[Supabase] Log LGPD mantido localmente:', err);
      }
    }

    return entry;
  }

  /**
   * ==========================================================================
   * CONTROLE DE ESTOQUE (BAIXA AUTOMÁTICA AO FINALIZAR NO WHATSAPP)
   * ==========================================================================
   */
  async function updateProductStock(productId, newStock) {
    const products = await getProducts();
    const target = products.find(p => p.id === productId);
    if (!target) return null;

    const safeStock = Math.max(0, Math.floor(Number(newStock) || 0));
    const updatedProduct = {
      ...target,
      stock: safeStock,
      updated_at: new Date().toISOString()
    };

    const updatedList = products.map(p => (p.id === productId ? updatedProduct : p));
    await window.CryptoEngine.setSecureStorage(LOCAL_PRODUCTS_KEY, updatedList);

    if (isFirebaseConnected()) {
      try {
        await fetch(`${getFirestoreBaseUrl()}/products/${encodeURIComponent(productId)}?key=${encodeURIComponent(firebaseConfig.apiKey)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(toFirestoreDoc(updatedProduct))
        });
      } catch (err) {
        console.warn('[Firebase] Aviso ao atualizar estoque:', err);
      }
    }

    if (isConnected()) {
      try {
        await supabaseClient.from('products').upsert(updatedProduct);
      } catch (err) {
        console.warn('[Supabase] Aviso ao atualizar estoque:', err);
      }
    }

    return updatedProduct;
  }

  async function updateColorStock(productId, colorIndex, newStock) {
    const products = await getProducts();
    const target = products.find(p => p.id === productId);
    if (!target || !Array.isArray(target.colors) || !target.colors[colorIndex]) return null;

    const safeStock = Math.max(0, Math.floor(Number(newStock) || 0));
    const updatedColors = target.colors.map((c, idx) => {
      const base = typeof c === 'string' ? { name: c, hex: '#1C1C1E' } : { ...c };
      if (idx === colorIndex) {
        base.stock = safeStock;
      } else if (typeof base.stock !== 'number' || isNaN(base.stock)) {
        base.stock = 0;
      }
      return base;
    });

    const totalStock = updatedColors.reduce((sum, c) => sum + Math.max(0, Math.floor(Number(c.stock) || 0)), 0);
    const updatedProduct = {
      ...target,
      colors: updatedColors,
      stock: totalStock,
      updated_at: new Date().toISOString()
    };

    const updatedList = products.map(p => (p.id === productId ? updatedProduct : p));
    await window.CryptoEngine.setSecureStorage(LOCAL_PRODUCTS_KEY, updatedList);

    if (isFirebaseConnected()) {
      try {
        await fetch(`${getFirestoreBaseUrl()}/products/${encodeURIComponent(productId)}?key=${encodeURIComponent(firebaseConfig.apiKey)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(toFirestoreDoc(updatedProduct))
        });
      } catch (err) {
        console.warn('[Firebase] Aviso ao atualizar estoque por cor:', err);
      }
    }

    if (isConnected()) {
      try {
        await supabaseClient.from('products').upsert(updatedProduct);
      } catch (err) {
        console.warn('[Supabase] Aviso ao atualizar estoque por cor:', err);
      }
    }

    return updatedProduct;
  }

  async function updateColorSizeStock(productId, colorIndex, size, newStock) {
    const products = await getProducts();
    const target = products.find(p => p.id === productId);
    if (!target || !Array.isArray(target.colors) || !target.colors[colorIndex]) return null;

    const cleanSize = String(size || '').trim();
    if (!cleanSize) return null;
    const safeStock = Math.max(0, Math.floor(Number(newStock) || 0));
    const productSizes = Array.isArray(target.sizes) && target.sizes.length > 0 ? target.sizes : [cleanSize];

    const updatedColors = target.colors.map((c, idx) => {
      const base = typeof c === 'string' ? { name: c, hex: '#1C1C1E' } : { ...c };
      const existingMap = base.sizeStocks && typeof base.sizeStocks === 'object' ? { ...base.sizeStocks } : null;

      if (idx === colorIndex) {
        const nextMap = {};
        productSizes.forEach(sz => {
          if (existingMap && existingMap[sz] !== undefined) {
            nextMap[sz] = Math.max(0, Math.floor(Number(existingMap[sz]) || 0));
          } else {
            nextMap[sz] = 0;
          }
        });
        nextMap[cleanSize] = safeStock;
        base.sizeStocks = nextMap;
        base.stock = Object.values(nextMap).reduce((s, v) => s + v, 0);
      } else if (existingMap) {
        base.sizeStocks = existingMap;
        base.stock = Object.values(existingMap).reduce((s, v) => s + Math.max(0, Math.floor(Number(v) || 0)), 0);
      } else if (typeof base.stock !== 'number' || isNaN(base.stock)) {
        base.stock = 0;
      }
      return base;
    });

    const totalStock = updatedColors.reduce((sum, c) => sum + Math.max(0, Math.floor(Number(c.stock) || 0)), 0);
    const updatedProduct = {
      ...target,
      colors: updatedColors,
      stock: totalStock,
      updated_at: new Date().toISOString()
    };

    const updatedList = products.map(p => (p.id === productId ? updatedProduct : p));
    await window.CryptoEngine.setSecureStorage(LOCAL_PRODUCTS_KEY, updatedList);

    if (isFirebaseConnected()) {
      try {
        await fetch(`${getFirestoreBaseUrl()}/products/${encodeURIComponent(productId)}?key=${encodeURIComponent(firebaseConfig.apiKey)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(toFirestoreDoc(updatedProduct))
        });
      } catch (err) {
        console.warn('[Firebase] Aviso ao atualizar estoque por cor/tamanho:', err);
      }
    }

    if (isConnected()) {
      try {
        await supabaseClient.from('products').upsert(updatedProduct);
      } catch (err) {
        console.warn('[Supabase] Aviso ao atualizar estoque por cor/tamanho:', err);
      }
    }

    return updatedProduct;
  }

  async function decrementStockBatch(bagItems) {
    if (!Array.isArray(bagItems) || bagItems.length === 0) return [];
    const products = await getProducts();

    // Soma quantidades por produto, por cor e por (cor + tamanho)
    const qtyByProduct = {};
    const qtyByProductColor = {};
    const qtyByProductColorSize = {};
    bagItems.forEach(item => {
      if (item && item.product && item.product.id) {
        const pid = item.product.id;
        const q = Number(item.qty) || 1;
        qtyByProduct[pid] = (qtyByProduct[pid] || 0) + q;
        const colorName = item.color && item.color.name ? String(item.color.name).trim().toLowerCase() : '';
        const sizeKey = String(item.size || '').trim();
        if (colorName) {
          if (!qtyByProductColor[pid]) qtyByProductColor[pid] = {};
          qtyByProductColor[pid][colorName] = (qtyByProductColor[pid][colorName] || 0) + q;
          if (sizeKey) {
            if (!qtyByProductColorSize[pid]) qtyByProductColorSize[pid] = {};
            if (!qtyByProductColorSize[pid][colorName]) qtyByProductColorSize[pid][colorName] = {};
            qtyByProductColorSize[pid][colorName][sizeKey] = (qtyByProductColorSize[pid][colorName][sizeKey] || 0) + q;
          }
        }
      }
    });

    const changedProducts = [];
    const now = new Date().toISOString();

    const updatedList = products.map(prod => {
      const deduct = qtyByProduct[prod.id];
      if (!deduct) return prod;

      const hasPerColor =
        Array.isArray(prod.colors) &&
        prod.colors.length > 0 &&
        prod.colors.some(c => c && (typeof c.stock === 'number' || (c.sizeStocks && typeof c.sizeStocks === 'object')));

      if (hasPerColor && qtyByProductColor[prod.id]) {
        const colorMap = qtyByProductColor[prod.id];
        const colorSizeMap = qtyByProductColorSize[prod.id] || {};
        const nextColors = prod.colors.map(c => {
          const cObj = typeof c === 'string' ? { name: c, hex: '#1C1C1E', stock: 0 } : { ...c };
          const key = String(cObj.name || '').trim().toLowerCase();

          if (cObj.sizeStocks && typeof cObj.sizeStocks === 'object' && Object.keys(cObj.sizeStocks).length > 0) {
            const nextSizeStocks = { ...cObj.sizeStocks };
            const orderedSizesForColor = colorSizeMap[key] || {};
            Object.keys(orderedSizesForColor).forEach(sz => {
              const curSz = Math.max(0, Math.floor(Number(nextSizeStocks[sz]) || 0));
              nextSizeStocks[sz] = Math.max(0, curSz - orderedSizesForColor[sz]);
            });
            cObj.sizeStocks = nextSizeStocks;
            cObj.stock = Object.values(nextSizeStocks).reduce((s, v) => s + Math.max(0, Math.floor(Number(v) || 0)), 0);
            return cObj;
          }

          const curColorStock = typeof cObj.stock === 'number' && !isNaN(cObj.stock) ? Math.max(0, Math.floor(cObj.stock)) : 0;
          const cDeduct = colorMap[key] || 0;
          cObj.stock = Math.max(0, curColorStock - cDeduct);
          return cObj;
        });
        const nextTotalStock = nextColors.reduce((sum, c) => sum + c.stock, 0);
        const updated = { ...prod, colors: nextColors, stock: nextTotalStock, updated_at: now };
        changedProducts.push(updated);
        return updated;
      }

      const currentStock = typeof prod.stock === 'number' && !isNaN(prod.stock) ? prod.stock : 0;
      const nextStock = Math.max(0, currentStock - deduct);
      const updated = { ...prod, stock: nextStock, updated_at: now };
      changedProducts.push(updated);
      return updated;
    });

    if (changedProducts.length === 0) return products;

    await window.CryptoEngine.setSecureStorage(LOCAL_PRODUCTS_KEY, updatedList);

    if (isFirebaseConnected()) {
      await Promise.all(
        changedProducts.map(prod =>
          fetch(`${getFirestoreBaseUrl()}/products/${encodeURIComponent(prod.id)}?key=${encodeURIComponent(firebaseConfig.apiKey)}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(toFirestoreDoc(prod))
          }).catch(err => console.warn('[Firebase] Erro ao dar baixa no estoque:', err))
        )
      );
    }

    if (isConnected()) {
      await Promise.all(
        changedProducts.map(prod =>
          supabaseClient.from('products').upsert(prod).catch(() => {})
        )
      );
    }

    return updatedList;
  }

  /**
   * ==========================================================================
   * MÉTRICAS DA VITRINE (TOP 10 PEDIDOS WHATSAPP + TOP 10 MAIS CLICADOS/VISTOS)
   * ==========================================================================
   */
  const DEFAULT_METRICS = {
    total_whatsapp_orders: 0,
    total_clicks: 0,
    products: {},
    updated_at: ''
  };

  async function getMetrics() {
    if (isFirebaseConnected()) {
      try {
        const res = await fetch(`${getFirestoreBaseUrl()}/store_metrics/summary?key=${encodeURIComponent(firebaseConfig.apiKey)}`);
        if (res.ok) {
          const parsed = fromFirestoreDoc(await res.json());
          if (parsed) {
            const merged = {
              total_whatsapp_orders: Number(parsed.total_whatsapp_orders) || 0,
              total_clicks: Number(parsed.total_clicks) || 0,
              products: parsed.products && typeof parsed.products === 'object' ? parsed.products : {},
              updated_at: parsed.updated_at || ''
            };
            await window.CryptoEngine.setSecureStorage(LOCAL_METRICS_KEY, merged);
            return merged;
          }
        }
      } catch (err) {
        console.warn('[Firebase] Usando métricas locais:', err);
      }
    }

    const local = await window.CryptoEngine.getSecureStorage(LOCAL_METRICS_KEY, DEFAULT_METRICS);
    return {
      total_whatsapp_orders: Number(local?.total_whatsapp_orders) || 0,
      total_clicks: Number(local?.total_clicks) || 0,
      products: local?.products && typeof local.products === 'object' ? local.products : {},
      updated_at: local?.updated_at || ''
    };
  }

  async function saveMetrics(metricsObj) {
    const clean = {
      total_whatsapp_orders: Number(metricsObj.total_whatsapp_orders) || 0,
      total_clicks: Number(metricsObj.total_clicks) || 0,
      products: metricsObj.products || {},
      updated_at: new Date().toISOString()
    };

    await window.CryptoEngine.setSecureStorage(LOCAL_METRICS_KEY, clean);

    if (isFirebaseConnected()) {
      try {
        await fetch(`${getFirestoreBaseUrl()}/store_metrics/summary?key=${encodeURIComponent(firebaseConfig.apiKey)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(toFirestoreDoc(clean))
        });
      } catch (err) {
        console.warn('[Firebase] Aviso ao salvar métricas:', err);
      }
    }

    return clean;
  }

  async function recordProductClick(product) {
    if (!product || !product.id) return;
    try {
      const metrics = await getMetrics();
      const pid = product.id;
      const existing = metrics.products[pid] || {
        id: pid,
        name: product.name || 'Produto',
        category: product.category || '',
        orders: 0,
        units: 0,
        clicks: 0
      };

      metrics.total_clicks = (Number(metrics.total_clicks) || 0) + 1;
      metrics.products[pid] = {
        ...existing,
        name: product.name || existing.name,
        category: product.category || existing.category,
        clicks: (Number(existing.clicks) || 0) + 1,
        last_click_at: new Date().toISOString()
      };

      await saveMetrics(metrics);
    } catch (err) {
      console.warn('[Metrics] Aviso ao registrar clique:', err);
    }
  }

  async function recordOrderMetrics(bagItems) {
    if (!Array.isArray(bagItems) || bagItems.length === 0) return;
    try {
      const metrics = await getMetrics();
      metrics.total_whatsapp_orders = (Number(metrics.total_whatsapp_orders) || 0) + 1;
      const now = new Date().toISOString();

      bagItems.forEach(item => {
        if (!item || !item.product || !item.product.id) return;
        const prod = item.product;
        const pid = prod.id;
        const qty = Number(item.qty) || 1;
        const existing = metrics.products[pid] || {
          id: pid,
          name: prod.name || 'Produto',
          category: prod.category || '',
          orders: 0,
          units: 0,
          clicks: 0
        };

        metrics.products[pid] = {
          ...existing,
          name: prod.name || existing.name,
          category: prod.category || existing.category,
          orders: (Number(existing.orders) || 0) + 1,
          units: (Number(existing.units) || 0) + qty,
          last_order_at: now
        };
      });

      await saveMetrics(metrics);
    } catch (err) {
      console.warn('[Metrics] Aviso ao registrar métricas do pedido:', err);
    }
  }

  async function resetMetrics() {
    return saveMetrics({
      total_whatsapp_orders: 0,
      total_clicks: 0,
      products: {}
    });
  }

  return {
    init,
    getDefaultSettings,
    isConnected,
    getCredentials,
    saveCredentials,
    isFirebaseConnected,
    getFirebaseCredentials,
    saveFirebaseCredentials,
    syncLocalToCloud,
    getSettings,
    updateSettings,
    getProducts,
    saveProduct,
    deleteProduct,
    updateProductStock,
    updateColorStock,
    updateColorSizeStock,
    decrementStockBatch,
    getMetrics,
    recordProductClick,
    recordOrderMetrics,
    resetMetrics,
    recordLgpdConsent
  };
})();

window.SupabaseService = SupabaseService;
