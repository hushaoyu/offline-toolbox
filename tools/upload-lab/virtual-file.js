/**
 * 统一文件源：真实 File 与确定性虚拟文件。
 * 虚拟文件按固定 64KB 块生成，块内字节只由 (seed, blockIndex) 决定，
 * 因此刷新后重新生成的内容与上次完全一致，指纹也一致。
 */

const SAMPLE = 64 * 1024;
const GEN_BLOCK = 64 * 1024;
const VIRTUAL_LAST_MODIFIED = 1700000000000;

function genBlockBytes(seed, blockIndex) {
  const words = new Uint32Array(GEN_BLOCK / 4);
  let state = (seed ^ Math.imul(blockIndex + 1, 0x9e3779b9)) >>> 0;
  for (let i = 0; i < words.length; i += 1) {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    words[i] = (t ^ (t >>> 14)) >>> 0;
  }
  return new Uint8Array(words.buffer);
}

/**
 * 生成虚拟文件 [start, end) 区间的字节。
 * @param {number} seed
 * @param {number} start
 * @param {number} end
 * @returns {Uint8Array}
 */
export function virtualBytes(seed, start, end) {
  if (end <= start) return new Uint8Array(0);
  const out = new Uint8Array(end - start);
  const firstBlock = Math.floor(start / GEN_BLOCK);
  const lastBlock = Math.floor((end - 1) / GEN_BLOCK);
  for (let block = firstBlock; block <= lastBlock; block += 1) {
    const blockStart = block * GEN_BLOCK;
    const bytes = genBlockBytes(seed, block);
    const from = Math.max(start, blockStart);
    const to = Math.min(end, blockStart + GEN_BLOCK);
    out.set(bytes.subarray(from - blockStart, to - blockStart), from - start);
  }
  return out;
}

function hasSubtle() {
  return typeof crypto !== 'undefined' && !!crypto.subtle && typeof crypto.subtle.digest === 'function';
}

async function sha256Hex(input) {
  const buffer = input instanceof Blob ? await input.arrayBuffer() : input;
  const data = typeof buffer === 'string' ? new TextEncoder().encode(buffer) : buffer;
  const hash = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hash))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

async function composeFingerprint(meta, read) {
  const base = `${meta.name}|${meta.size}|${meta.lastModified}`;
  if (!hasSubtle()) {
    // 虚拟文件的 name/lastModified 固定，降级公式必须带上 seed，
    // 否则同尺寸不同 seed 会碰撞并复用同一会话、混传内容。真实文件无 seed，结果不变。
    return `fallback:${base}${meta.seed !== undefined ? `|${meta.seed}` : ''}`;
  }
  if (meta.size <= SAMPLE * 2) {
    const whole = await read(0, meta.size);
    return sha256Hex(new Blob([base, whole]));
  }
  const headHash = await sha256Hex(await read(0, SAMPLE));
  const tailHash = await sha256Hex(await read(meta.size - SAMPLE, meta.size));
  return sha256Hex(`${base}|${headHash}|${tailHash}`);
}

/**
 * @param {File} file
 */
export function fromFile(file) {
  return {
    name: file.name,
    size: file.size,
    type: file.type || 'application/octet-stream',
    lastModified: file.lastModified,
    source: 'real',
    seed: undefined,
    slice(start, end) {
      return file.slice(start, end);
    },
    fingerprint() {
      return composeFingerprint(
        { name: file.name, size: file.size, lastModified: file.lastModified },
        (start, end) => file.slice(start, end).arrayBuffer(),
      );
    },
  };
}

/**
 * @param {number} size
 * @param {number} seed
 */
export function fromVirtual(size, seed) {
  const normalizedSeed = seed >>> 0;
  const meta = {
    name: `demo-${Math.round(size / (1024 * 1024))}MB.bin`,
    size,
    type: 'application/octet-stream',
    lastModified: VIRTUAL_LAST_MODIFIED,
    source: 'virtual',
    seed: normalizedSeed,
  };
  return {
    ...meta,
    slice(start, end) {
      return new Blob([virtualBytes(normalizedSeed, start, end)], { type: meta.type });
    },
    fingerprint() {
      return composeFingerprint(meta, (start, end) => virtualBytes(normalizedSeed, start, end));
    },
  };
}
