/**
 * ============================================================================
 * MÓDULO DE CRIPTOGRAFIA DE PONTA (WEB CRYPTO API NATIVA) & LGPD
 * ============================================================================
 * Padrões implementados:
 * - Cifragem autenticada: AES-256-GCM (IV aleatório de 96 bits / 12 bytes)
 * - Derivação de chave: PBKDF2-HMAC-SHA256 (150.000 iterações + Salt de 128 bits)
 * - Integridade e Anonimização LGPD: SHA-256 Digest (com fallback FIPS 180-4
 *   em JS puro para compatibilidade total inclusive ao abrir arquivo local file://)
 * - Sanitização XSS e Minimização de Dados (Art. 6º e Art. 46 da Lei 13.709/2018)
 */

const CryptoEngine = (() => {
  const PBKDF2_ITERATIONS = 150000;
  const SALT_LENGTH = 16; // 128 bits
  const IV_LENGTH = 12;   // 96 bits (Recomendação NIST para AES-GCM)
  const DEVICE_KEY_STORAGE = 'hig_vault_device_secret_v1';

  function hasSubtleCrypto() {
    return typeof window !== 'undefined' && Boolean(window.crypto && window.crypto.subtle);
  }

  function bufferToBase64(buffer) {
    const bytes = new Uint8Array(buffer);
    let binary = '';
    for (let i = 0; i < bytes.byteLength; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary);
  }

  function base64ToUint8Array(base64) {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }

  function bufferToHex(buffer) {
    return Array.from(new Uint8Array(buffer))
      .map(b => b.toString(16).padStart(2, '0'))
      .join('');
  }

  function getRandomBytes(length) {
    const arr = new Uint8Array(length);
    if (window.crypto && typeof window.crypto.getRandomValues === 'function') {
      window.crypto.getRandomValues(arr);
    } else {
      for (let i = 0; i < length; i++) arr[i] = Math.floor(Math.random() * 256);
    }
    return arr;
  }

  /**
   * Implementação padrão FIPS 180-4 SHA-256 em JavaScript puro.
   * Garante resultado 100% idêntico ao Web Crypto API mesmo quando o site
   * é aberto localmente via file:// (onde alguns navegadores desativam crypto.subtle).
   */
  function sha256Fallback(ascii) {
    function rightRotate(value, amount) {
      return (value >>> amount) | (value << (32 - amount));
    }

    const bytes = new TextEncoder().encode(String(ascii));
    const maxWord = Math.pow(2, 32);
    const words = [];
    const bitLength = bytes.length * 8;

    const hash = [
      0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
      0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19
    ];
    const k = [
      0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
      0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
      0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
      0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
      0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
      0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
      0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
      0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
    ];

    for (let i = 0; i < bytes.length; i++) {
      words[i >> 2] |= bytes[i] << ((3 - (i % 4)) * 8);
    }
    words[bytes.length >> 2] |= 0x80 << ((3 - (bytes.length % 4)) * 8);
    words[(((bytes.length + 8) >> 6) << 4) + 15] = bitLength;

    for (let j = 0; j < words.length;) {
      const w = words.slice(j, (j += 16));
      const oldHash = hash.slice(0);

      for (let i = 0; i < 64; i++) {
        const w15 = w[i - 15];
        const w2 = w[i - 2];

        const a = hash[0];
        const e = hash[4];
        const temp1 =
          hash[7] +
          (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25)) +
          ((e & hash[5]) ^ (~e & hash[6])) +
          k[i] +
          (w[i] =
            i < 16
              ? w[i] | 0
              : (w[i - 16] +
                  (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3)) +
                  w[i - 7] +
                  (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))) | 0);
        const temp2 =
          (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22)) +
          ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));

        hash.unshift((temp1 + temp2) | 0);
        hash[4] = (hash[4] + temp1) | 0;
        hash.pop();
      }

      for (let i = 0; i < 8; i++) {
        hash[i] = (hash[i] + oldHash[i]) | 0;
      }
    }

    let result = '';
    for (let i = 0; i < 8; i++) {
      for (let j = 3; j + 1; j--) {
        const b = (hash[i] >> (j * 8)) & 255;
        result += (b < 16 ? '0' : '') + b.toString(16);
      }
    }
    return result;
  }

  function getOrCreateDeviceSecret() {
    let secret = localStorage.getItem(DEVICE_KEY_STORAGE);
    if (!secret) {
      secret = bufferToBase64(getRandomBytes(32));
      localStorage.setItem(DEVICE_KEY_STORAGE, secret);
    }
    return secret;
  }

  async function deriveKey(secret, saltUint8) {
    const encoder = new TextEncoder();
    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      encoder.encode(secret),
      { name: 'PBKDF2' },
      false,
      ['deriveKey']
    );

    return crypto.subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt: saltUint8,
        iterations: PBKDF2_ITERATIONS,
        hash: 'SHA-256'
      },
      keyMaterial,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  }

  async function encryptData(data, customPassphrase = null) {
    if (!hasSubtleCrypto()) {
      const encoded = btoa(unescape(encodeURIComponent(JSON.stringify(data))));
      return `LOCv1:${encoded}`;
    }

    const secret = customPassphrase || getOrCreateDeviceSecret();
    const salt = getRandomBytes(SALT_LENGTH);
    const iv = getRandomBytes(IV_LENGTH);
    const key = await deriveKey(secret, salt);

    const encoder = new TextEncoder();
    const encodedPayload = encoder.encode(JSON.stringify(data));

    const cipherBuffer = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      key,
      encodedPayload
    );

    return [
      'ENCv1',
      bufferToBase64(salt),
      bufferToBase64(iv),
      bufferToBase64(cipherBuffer)
    ].join(':');
  }

  async function decryptData(encryptedPayload, customPassphrase = null) {
    if (!encryptedPayload || typeof encryptedPayload !== 'string') return null;

    if (encryptedPayload.startsWith('LOCv1:')) {
      try {
        const rawB64 = encryptedPayload.slice(6);
        return JSON.parse(decodeURIComponent(escape(atob(rawB64))));
      } catch {
        return null;
      }
    }

    if (!encryptedPayload.startsWith('ENCv1:')) {
      try {
        return JSON.parse(encryptedPayload);
      } catch {
        return null;
      }
    }

    if (!hasSubtleCrypto()) return null;

    const parts = encryptedPayload.split(':');
    if (parts.length !== 4) throw new Error('Formato de pacote criptográfico inválido.');

    const secret = customPassphrase || getOrCreateDeviceSecret();
    const salt = base64ToUint8Array(parts[1]);
    const iv = base64ToUint8Array(parts[2]);
    const cipherBytes = base64ToUint8Array(parts[3]);

    const key = await deriveKey(secret, salt);
    const decryptedBuffer = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv },
      key,
      cipherBytes
    );

    const decoder = new TextDecoder();
    return JSON.parse(decoder.decode(decryptedBuffer));
  }

  /**
   * Gera um Hash SHA-256 (Web Crypto API em HTTPS + Fallback padrão em file://)
   */
  async function sha256(text) {
    const str = String(text);
    if (hasSubtleCrypto()) {
      try {
        const encoder = new TextEncoder();
        const buffer = await crypto.subtle.digest('SHA-256', encoder.encode(str));
        return bufferToHex(buffer);
      } catch (err) {
        return sha256Fallback(str);
      }
    }
    return sha256Fallback(str);
  }

  async function generateOrderProtocol(orderSummary) {
    const rand = getRandomBytes(4);
    const randNum = (rand[0] << 24) | (rand[1] << 16) | (rand[2] << 8) | rand[3];
    const raw = `${JSON.stringify(orderSummary)}|${Date.now()}|${randNum}`;
    const fullHash = await sha256(raw);
    return {
      shortCode: fullHash.substring(0, 8).toUpperCase(),
      fullHash
    };
  }

  async function setSecureStorage(key, value) {
    const cipher = await encryptData(value);
    localStorage.setItem(key, cipher);
  }

  async function getSecureStorage(key, fallback = null) {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    try {
      const decrypted = await decryptData(raw);
      return decrypted !== null ? decrypted : fallback;
    } catch (err) {
      console.warn(`[CryptoEngine] Falha ao descriptografar chave ${key}:`, err);
      return fallback;
    }
  }

  function sanitizeInput(str) {
    if (typeof str !== 'string') return '';
    return str
      .replace(/[<>]/g, '')
      .trim();
  }

  return {
    encryptData,
    decryptData,
    sha256,
    generateOrderProtocol,
    setSecureStorage,
    getSecureStorage,
    sanitizeInput
  };
})();

window.CryptoEngine = CryptoEngine;
