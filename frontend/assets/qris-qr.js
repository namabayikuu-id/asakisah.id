/**
 * Asakisah.id — Local Zero-Dependency ISO/IEC 18004 QR Code Generator (SVG)
 * Supports Versions 1–20, Byte Mode (UTF-8), Error Correction Level M (up to 666 bytes),
 * ideal for Indonesian EMVCo QRIS payloads without ever sending payment data to third-party QR servers.
 */
(() => {
  // ECC Level M table: [totalCodewords, ecPerBlock, numBlocksGroup1, dataCodewordsGroup1, numBlocksGroup2, dataCodewordsGroup2]
  const VERSION_TABLE_M = [
    null,
    [26, 10, 1, 16, 0, 0],     // V1
    [44, 16, 1, 28, 0, 0],     // V2
    [70, 26, 1, 44, 0, 0],     // V3
    [100, 18, 2, 32, 0, 0],    // V4
    [134, 24, 2, 43, 0, 0],    // V5
    [172, 16, 4, 27, 0, 0],    // V6
    [196, 18, 4, 31, 0, 0],    // V7
    [242, 22, 2, 38, 2, 39],   // V8
    [292, 22, 3, 36, 2, 37],   // V9
    [346, 26, 4, 43, 1, 44],   // V10
    [404, 30, 1, 50, 4, 51],   // V11
    [466, 22, 6, 36, 2, 37],   // V12
    [532, 22, 8, 37, 1, 38],   // V13
    [581, 24, 4, 40, 5, 41],   // V14
    [655, 24, 5, 41, 5, 42],   // V15
    [733, 28, 7, 45, 3, 46],   // V16
    [815, 28, 10, 46, 1, 47],  // V17
    [901, 26, 9, 43, 4, 44],   // V18
    [991, 26, 3, 44, 11, 45],  // V19
    [1085, 26, 3, 41, 13, 42]  // V20
  ];

  const ALIGNMENT_CENTERS = [
    [],
    [],
    [6, 18],
    [6, 22],
    [6, 26],
    [6, 30],
    [6, 34],
    [6, 22, 38],
    [6, 24, 42],
    [6, 26, 46],
    [6, 28, 50],
    [6, 30, 54],
    [6, 32, 58],
    [6, 34, 62],
    [6, 26, 46, 66],
    [6, 26, 48, 70],
    [6, 26, 50, 74],
    [6, 30, 54, 78],
    [6, 30, 56, 82],
    [6, 30, 58, 86],
    [6, 34, 62, 90]
  ];

  // GF(256) with primitive polynomial 0x11d
  const GF_EXP = new Uint8Array(512);
  const GF_LOG = new Uint8Array(256);
  {
    let x = 1;
    for (let i = 0; i < 255; i += 1) {
      GF_EXP[i] = x;
      GF_LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (let i = 255; i < 512; i += 1) GF_EXP[i] = GF_EXP[i - 255];
  }

  function gfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return GF_EXP[GF_LOG[a] + GF_LOG[b]];
  }

  function rsGeneratorPoly(degree) {
    let poly = [1];
    for (let i = 0; i < degree; i += 1) {
      const next = new Array(poly.length + 1).fill(0);
      const factor = GF_EXP[i];
      for (let j = 0; j < poly.length; j += 1) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], factor);
      }
      poly = next;
    }
    return poly;
  }

  function rsRemainder(data, ecLen) {
    const gen = rsGeneratorPoly(ecLen);
    const rem = new Uint8Array(ecLen);
    for (let i = 0; i < data.length; i += 1) {
      const factor = data[i] ^ rem[0];
      for (let j = 0; j < ecLen - 1; j += 1) rem[j] = rem[j + 1];
      rem[ecLen - 1] = 0;
      if (factor !== 0) {
        for (let j = 0; j < ecLen; j += 1) {
          rem[j] ^= gfMul(gen[j + 1], factor);
        }
      }
    }
    return rem;
  }

  function chooseVersion(byteLen) {
    for (let v = 1; v < VERSION_TABLE_M.length; v += 1) {
      const [, , b1, d1, b2, d2] = VERSION_TABLE_M[v];
      const totalDataBytes = b1 * d1 + b2 * d2;
      const ccBits = v <= 9 ? 8 : 16;
      const neededBits = 4 + ccBits + byteLen * 8;
      if (neededBits <= totalDataBytes * 8) return v;
    }
    throw new Error('QRIS payload terlalu panjang (maksimal 666 byte).');
  }

  function buildCodewords(bytes, version) {
    const [, ecPerBlock, b1, d1, b2, d2] = VERSION_TABLE_M[version];
    const totalDataBytes = b1 * d1 + b2 * d2;
    const totalDataBits = totalDataBytes * 8;

    const bits = [];
    const pushBits = (val, len) => {
      for (let i = len - 1; i >= 0; i -= 1) bits.push((val >>> i) & 1);
    };

    // Byte mode indicator (0100)
    pushBits(0b0100, 4);
    pushBits(bytes.length, version <= 9 ? 8 : 16);
    for (let i = 0; i < bytes.length; i += 1) pushBits(bytes[i], 8);

    // Terminator (up to 4 zeros)
    const term = Math.min(4, totalDataBits - bits.length);
    pushBits(0, term);
    while (bits.length % 8 !== 0) bits.push(0);

    const dataBytes = [];
    for (let i = 0; i < bits.length; i += 8) {
      let b = 0;
      for (let j = 0; j < 8; j += 1) b = (b << 1) | bits[i + j];
      dataBytes.push(b);
    }

    let padToggle = true;
    while (dataBytes.length < totalDataBytes) {
      dataBytes.push(padToggle ? 0xec : 0x11);
      padToggle = !padToggle;
    }

    // Split into RS blocks & interleave
    const dataBlocks = [];
    const ecBlocks = [];
    let offset = 0;
    for (let i = 0; i < b1; i += 1) {
      const blk = dataBytes.slice(offset, offset + d1);
      offset += d1;
      dataBlocks.push(blk);
      ecBlocks.push(rsRemainder(blk, ecPerBlock));
    }
    for (let i = 0; i < b2; i += 1) {
      const blk = dataBytes.slice(offset, offset + d2);
      offset += d2;
      dataBlocks.push(blk);
      ecBlocks.push(rsRemainder(blk, ecPerBlock));
    }

    const result = [];
    const maxDataLen = Math.max(d1, d2);
    for (let i = 0; i < maxDataLen; i += 1) {
      for (let b = 0; b < dataBlocks.length; b += 1) {
        if (i < dataBlocks[b].length) result.push(dataBlocks[b][i]);
      }
    }
    for (let i = 0; i < ecPerBlock; i += 1) {
      for (let b = 0; b < ecBlocks.length; b += 1) {
        result.push(ecBlocks[b][i]);
      }
    }
    return result;
  }

  function makeMatrix(size) {
    const grid = Array.from({ length: size }, () => new Uint8Array(size));
    const isFunc = Array.from({ length: size }, () => new Uint8Array(size));
    return { size, grid, isFunc };
  }

  function setFunc(m, r, c, dark) {
    if (r < 0 || c < 0 || r >= m.size || c >= m.size) return;
    m.grid[r][c] = dark ? 1 : 0;
    m.isFunc[r][c] = 1;
  }

  function drawFinder(m, top, left) {
    for (let dr = -1; dr <= 7; dr += 1) {
      for (let dc = -1; dc <= 7; dc += 1) {
        const r = top + dr;
        const c = left + dc;
        if (r < 0 || c < 0 || r >= m.size || c >= m.size) continue;
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const dark = inOuter && (
          dr === 0 || dr === 6 || dc === 0 || dc === 6
          || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4)
        );
        setFunc(m, r, c, dark);
      }
    }
  }

  function drawAlignment(m, centerR, centerC) {
    for (let dr = -2; dr <= 2; dr += 1) {
      for (let dc = -2; dc <= 2; dc += 1) {
        const dist = Math.max(Math.abs(dr), Math.abs(dc));
        setFunc(m, centerR + dr, centerC + dc, dist !== 1);
      }
    }
  }

  function computeFormatBits(maskPattern) {
    // ECC M indicator = 00
    const data = (0b00 << 3) | (maskPattern & 7);
    let rem = data;
    for (let i = 0; i < 10; i += 1) {
      rem = (rem << 1) ^ (((rem >>> 9) & 1) * 0x537);
    }
    return ((data << 10) | rem) ^ 0x5412;
  }

  function computeVersionBits(version) {
    let rem = version;
    for (let i = 0; i < 12; i += 1) {
      rem = (rem << 1) ^ (((rem >>> 11) & 1) * 0x1f25);
    }
    return (version << 12) | rem;
  }

  function drawFormatInfo(m, maskPattern) {
    const bits = computeFormatBits(maskPattern);
    const s = m.size;
    // Around top-left finder
    for (let i = 0; i <= 5; i += 1) setFunc(m, 8, i, (bits >>> (14 - i)) & 1);
    setFunc(m, 8, 7, (bits >>> 8) & 1);
    setFunc(m, 8, 8, (bits >>> 7) & 1);
    setFunc(m, 7, 8, (bits >>> 6) & 1);
    for (let i = 9; i < 15; i += 1) setFunc(m, 14 - i, 8, (bits >>> (14 - i)) & 1);

    // Bottom-left & top-right
    for (let i = 0; i < 7; i += 1) setFunc(m, s - 1 - i, 8, (bits >>> (14 - i)) & 1);
    for (let i = 7; i < 15; i += 1) setFunc(m, 8, s - 15 + i, (bits >>> (14 - i)) & 1);
    setFunc(m, s - 8, 8, 1); // dark module
  }

  function drawVersionInfo(m, version) {
    if (version < 7) return;
    const bits = computeVersionBits(version);
    const s = m.size;
    for (let i = 0; i < 18; i += 1) {
      const bit = (bits >>> i) & 1;
      const a = Math.floor(i / 3);
      const b = s - 11 + (i % 3);
      setFunc(m, a, b, bit);
      setFunc(m, b, a, bit);
    }
  }

  function drawFunctionPatterns(m, version) {
    const s = m.size;
    // Timing patterns
    for (let i = 0; i < s; i += 1) {
      setFunc(m, 6, i, i % 2 === 0);
      setFunc(m, i, 6, i % 2 === 0);
    }
    // Finder patterns
    drawFinder(m, 0, 0);
    drawFinder(m, 0, s - 7);
    drawFinder(m, s - 7, 0);

    // Alignment patterns
    const centers = ALIGNMENT_CENTERS[version] || [];
    for (let i = 0; i < centers.length; i += 1) {
      for (let j = 0; j < centers.length; j += 1) {
        if ((i === 0 && j === 0) || (i === 0 && j === centers.length - 1) || (i === centers.length - 1 && j === 0)) continue;
        drawAlignment(m, centers[i], centers[j]);
      }
    }

    // Reserve format & version info areas
    drawFormatInfo(m, 0);
    drawVersionInfo(m, version);
  }

  function placeCodewords(m, codewords) {
    const s = m.size;
    let bitIndex = 0;
    const totalBits = codewords.length * 8;
    let upward = true;

    for (let right = s - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let step = 0; step < s; step += 1) {
        const r = upward ? (s - 1 - step) : step;
        for (let dx = 0; dx < 2; dx += 1) {
          const c = right - dx;
          if (m.isFunc[r][c]) continue;
          let dark = 0;
          if (bitIndex < totalBits) {
            dark = (codewords[bitIndex >>> 3] >>> (7 - (bitIndex & 7))) & 1;
            bitIndex += 1;
          }
          m.grid[r][c] = dark;
        }
      }
      upward = !upward;
    }
  }

  function maskCondition(mask, r, c) {
    switch (mask) {
      case 0: return (r + c) % 2 === 0;
      case 1: return r % 2 === 0;
      case 2: return c % 3 === 0;
      case 3: return (r + c) % 3 === 0;
      case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
      case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
      case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
      case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
      default: return false;
    }
  }

  function applyMask(m, mask) {
    for (let r = 0; r < m.size; r += 1) {
      for (let c = 0; c < m.size; c += 1) {
        if (!m.isFunc[r][c] && maskCondition(mask, r, c)) {
          m.grid[r][c] ^= 1;
        }
      }
    }
  }

  function penaltyScore(m) {
    const s = m.size;
    let score = 0;
    // Rule 1: runs of 5+
    for (let r = 0; r < s; r += 1) {
      let runColor = m.grid[r][0];
      let runLen = 1;
      for (let c = 1; c < s; c += 1) {
        if (m.grid[r][c] === runColor) {
          runLen += 1;
          if (runLen === 5) score += 3;
          else if (runLen > 5) score += 1;
        } else {
          runColor = m.grid[r][c];
          runLen = 1;
        }
      }
    }
    for (let c = 0; c < s; c += 1) {
      let runColor = m.grid[0][c];
      let runLen = 1;
      for (let r = 1; r < s; r += 1) {
        if (m.grid[r][c] === runColor) {
          runLen += 1;
          if (runLen === 5) score += 3;
          else if (runLen > 5) score += 1;
        } else {
          runColor = m.grid[r][c];
          runLen = 1;
        }
      }
    }
    // Rule 2: 2x2 blocks
    for (let r = 0; r < s - 1; r += 1) {
      for (let c = 0; c < s - 1; c += 1) {
        const v = m.grid[r][c];
        if (v === m.grid[r][c + 1] && v === m.grid[r + 1][c] && v === m.grid[r + 1][c + 1]) {
          score += 3;
        }
      }
    }
    // Rule 4: dark ratio
    let darkCount = 0;
    for (let r = 0; r < s; r += 1) {
      for (let c = 0; c < s; c += 1) darkCount += m.grid[r][c];
    }
    const pct = (darkCount * 100) / (s * s);
    score += Math.floor(Math.abs(pct - 50) / 5) * 10;
    return score;
  }

  function encodeQrMatrix(text) {
    const bytes = new TextEncoder().encode(String(text || ''));
    const version = chooseVersion(bytes.length);
    const size = version * 4 + 17;
    const codewords = buildCodewords(bytes, version);
    const base = makeMatrix(size);
    drawFunctionPatterns(base, version);
    placeCodewords(base, codewords);

    let bestMask = 0;
    let bestScore = Infinity;
    for (let mask = 0; mask < 8; mask += 1) {
      applyMask(base, mask);
      drawFormatInfo(base, mask);
      const sc = penaltyScore(base);
      if (sc < bestScore) {
        bestScore = sc;
        bestMask = mask;
      }
      applyMask(base, mask); // unapply
    }
    applyMask(base, bestMask);
    drawFormatInfo(base, bestMask);
    return base;
  }

  function renderQrSvg(text, { sizePx = 240, quietZone = 4, darkColor = '#1c1510', lightColor = '#ffffff' } = {}) {
    const m = encodeQrMatrix(text);
    const dim = m.size + quietZone * 2;
    const paths = [];
    for (let r = 0; r < m.size; r += 1) {
      for (let c = 0; c < m.size; c += 1) {
        if (m.grid[r][c]) {
          paths.push(`M${c + quietZone},${r + quietZone}h1v1h-1z`);
        }
      }
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dim} ${dim}" width="${sizePx}" height="${sizePx}" shape-rendering="crispEdges" role="img" aria-label="Kode QRIS Pembayaran"><rect width="${dim}" height="${dim}" fill="${lightColor}"/><path d="${paths.join('')}" fill="${darkColor}"/></svg>`;
  }

  const api = { encodeQrMatrix, renderQrSvg };
  if (typeof window !== 'undefined') {
    window.AsakisahQR = api;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})();
