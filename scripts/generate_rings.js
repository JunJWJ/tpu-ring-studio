/**
 * TPU 95A 機能運動戒指 3D STL 參數化生成器
 * 專為 Bambu Lab X1E (FDM 無支撐直印、<=45° 安全懸垂角、內圈舒適排汗槽) 設計
 */
const fs = require('fs');
const path = require('path');

// 常用戒圍標準內徑對照表 (單位: mm)
const RING_SIZES = {
  // 美圍 (US Sizes) - 歐美運動戒與常見男戒標準
  US_7: 17.35,
  US_8: 18.14,
  US_8_5: 18.53,
  US_9: 18.89,
  US_9_5: 19.41,
  US_10: 19.84,   // 標準 10 號男戒 (周長約 62.3 mm)
  US_10_5: 20.20,
  US_11: 20.68,
  US_12: 21.49,
  // 台灣國際圍 (TW / HK Sizes)
  TW_10: 16.00,   // 國際圍 10 號 (偏細，男款通常為小指尾戒)
  TW_15: 17.90,
  TW_16: 18.20,
  TW_17: 18.60,
  TW_18: 19.00,
  TW_19: 19.40,
  TW_20: 19.80,   // 國際圍 20 號約等於美圍 10 號
};

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
}

/**
 * 計算內圈半徑 r_in(z, theta)
 * 包含：
 * 1. FDM 安全角度 (<=40°) 上下緣導角 + Comfort Fit 內拱舒適弧面
 * 2. 12 道斜向螺旋透氣排汗溝槽 (避開上下邊緣各 1.0mm，確保貼合與底層平整)
 */
function getInnerRadius(z, theta, opts) {
  const {
    innerDiameter,
    width,
    comfortFlare = 0.42,   // 上下緣外擴量 (mm)，滑過指關節不刮手
    grooveDepth = 0.32,    // 排汗溝槽深度 (mm)
    grooveCount = 12,      // 排汗溝槽數量
  } = opts;

  const r0 = innerDiameter / 2.0;
  // 正規化高度 u in [-1, 1]
  const u = (2.0 * z - width) / width;
  const absU = Math.abs(u);

  // 1. Comfort Fit 內拱曲線 (u=0 為精準內徑 r0，往上下兩端平順外擴，最大斜率 |dr/dz| < 0.65，完全免支撐)
  let rIn = r0 + comfortFlare * Math.pow(absU, 3.2);

  // 上下端點 0.45mm 微倒角加強脫模與防刮手 (斜率約 0.45 <= 1.0)
  const edgeDist = Math.min(z, width - z);
  if (edgeDist < 0.45) {
    rIn += (0.45 - edgeDist) * 0.35;
  }

  // 2. 內圈螺旋排汗溝槽 (僅在中央 |u| < 0.72 區域平滑浮現，往外凹入不縮小內徑)
  if (grooveDepth > 0 && absU < 0.74) {
    const env = Math.pow(1.0 - Math.pow(absU / 0.74, 2.0), 2.0);
    // 螺旋傾角約 35 度，流汗時空氣可向兩側導出
    const spiralPhase = grooveCount * theta + (z / width) * Math.PI * 2.2;
    // 寬平凸脊 + 圓潤凹槽波形
    const wave = Math.pow(0.5 * (1.0 - Math.cos(spiralPhase)), 2.2);
    rIn += grooveDepth * env * wave;
  }

  return rIn;
}

/**
 * 計算外圈半徑 r_out(z, theta)
 * 支援兩種商用主打款式：
 * - 'tactical_bevel': 戰術雙槽斜切款 (俐落鑽石倒角 + 雙戰術環槽 + 6 組防滑斜刻)
 * - 'stealth_facet':  裝甲菱格多面體款 (12 面交錯反稜柱鑽石折面，極致機能光影)
 */
function getOuterRadius(z, theta, opts) {
  const {
    innerDiameter,
    width,
    thickness = 2.0,
    style = 'tactical_bevel',
  } = opts;

  const rBase = innerDiameter / 2.0 + thickness;
  const edgeDist = Math.min(z, width - z);

  if (style === 'tactical_bevel') {
    let rOut = rBase;

    // 上下 1.05mm 俐落 33° 戰術斜切倒角 (|dr/dz| = 0.65 < 1.0，免支撐直印超銳利)
    const bevelH = 1.05;
    if (edgeDist < bevelH) {
      rOut -= (bevelH - edgeDist) * 0.62;
    }

    // 中央雙道對稱戰術環線凹槽 (位於 z = 0.33W 與 z = 0.67W)
    const g1 = Math.abs(z - width * 0.33);
    const g2 = Math.abs(z - width * 0.67);
    const grooveW = 0.38;
    const minG = Math.min(g1, g2);
    if (minG < grooveW) {
      // 45° V-圓弧微槽，深 0.24mm
      const t = 1.0 - minG / grooveW;
      rOut -= 0.24 * (t * t * (3.0 - 2.0 * t));
    }

    // 中央腰帶 6 組戰術防滑微刻痕 (Tactical Grip Notches)
    const centerBand = Math.abs(z - width * 0.5);
    if (centerBand < width * 0.13) {
      const bandEnv = smoothstep(width * 0.13, width * 0.05, centerBand);
      // 6 組，每組包含 2 道俐落細刻痕
      const sectorAngle = ((theta % (Math.PI / 3)) + (Math.PI / 3)) % (Math.PI / 3);
      const deg = (sectorAngle * 180) / Math.PI; // 0 ~ 60 deg
      const n1 = Math.abs(deg - 27.0);
      const n2 = Math.abs(deg - 33.0);
      const minN = Math.min(n1, n2);
      if (minN < 1.8) {
        const nt = 1.0 - minN / 1.8;
        rOut -= 0.20 * bandEnv * (nt * nt);
      }
    }

    return rOut;
  }

  if (style === 'stealth_facet') {
    // 12 邊形反稜柱交錯鑽石平面切面 (Antiprism True Planar Facets)
    const N = 12;
    const step = (2.0 * Math.PI) / N;
    const halfStep = step / 2.0;

    // 輔助函數：正 N 邊形在相位 offset 下的精確平面極座標半徑 r(theta) = R_circum * cos(pi/N) / cos(delta)
    const polygonRadius = (ang, rCircum, phaseOffset) => {
      let local = ((ang - phaseOffset) % step + step) % step; // [0, step)
      let delta = local - halfStep; // [-pi/N, pi/N)
      return (rCircum * Math.cos(halfStep)) / Math.cos(delta);
    };

    const bevelH = 0.85;
    const rEdge = rBase - 0.15;   // 上下折線外接圓半徑
    const rWaist = rBase + 0.22;  // 中央腰線外接圓半徑 (微拱裝甲感)

    // 下折線 (z = bevelH) 與上折線 (z = width - bevelH) 相位為 0
    // 中央腰線 (z = width / 2) 相位偏移 halfStep (15°)，形成交錯三角鑽石平面！
    const rPolyBase = polygonRadius(theta, rEdge, 0.0);
    const rPolyWaist = polygonRadius(theta, rWaist, halfStep);

    if (z <= bevelH) {
      // 底部 12 邊形斜切倒角
      const t = z / bevelH;
      const rBottom = polygonRadius(theta, rEdge - 0.52, 0.0);
      return rBottom * (1.0 - t) + rPolyBase * t;
    } else if (z >= width - bevelH) {
      // 頂部 12 邊形斜切倒角
      const t = (width - z) / bevelH;
      const rTop = polygonRadius(theta, rEdge - 0.52, 0.0);
      return rTop * (1.0 - t) + rPolyBase * t;
    } else if (z <= width * 0.5) {
      // 下半圈交錯鑽石折面 (線性插值連接反稜柱上下邊界，形成銳利稜線)
      const t = (z - bevelH) / (width * 0.5 - bevelH);
      return rPolyBase * (1.0 - t) + rPolyWaist * t;
    } else {
      // 上半圈交錯鑽石折面
      const t = (width - bevelH - z) / (width * 0.5 - bevelH);
      return rPolyBase * (1.0 - t) + rPolyWaist * t;
    }
  }

  return rBase;
}

/**
 * 建構 100% 嚴格水密流形 (Watertight 2-Manifold) 環狀網格並輸出 Binary STL
 */
function generateRingSTL(outputPath, opts) {
  const {
    width = 7.0,
    nTheta = 360,     // 周向 360 等分 (每 1 度一個切面，圓滑無假多邊形感)
    nSide = 72,       // 內外圈高度方向取樣點數 (每 ~0.1mm 一點，精確捕捉倒角與排汗槽)
    nCap = 8,         // 頂底平整端面徑向分段
    label = 'TPU_95A_Ring',
  } = opts;

  // 橫截面輪廓參數表 (逆時針繞行 (r, z) 確保外法向量 100% 朝外):
  // 1. 底面 (z = 0): r 從 r_in(0) -> r_out(0)  [nCap 段]
  // 2. 外圈 (r_out): z 從 0 -> width           [nSide 段]
  // 3. 頂面 (z = W): r 從 r_out(W) -> r_in(W)  [nCap 段]
  // 4. 內圈 (r_in):  z 從 width -> 0           [nSide 段]
  const nProfile = nCap + nSide + nCap + nSide;

  const vertices = new Float32Array(nTheta * nProfile * 3);

  for (let i = 0; i < nTheta; i++) {
    const theta = (2.0 * Math.PI * i) / nTheta;
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);

    const rInBot = getInnerRadius(0.0, theta, opts);
    const rOutBot = getOuterRadius(0.0, theta, opts);
    const rInTop = getInnerRadius(width, theta, opts);
    const rOutTop = getOuterRadius(width, theta, opts);

    const profilePts = [];

    // 1. 底面 (不含終點，避免重複頂點)
    for (let k = 0; k < nCap; k++) {
      const t = k / nCap;
      profilePts.push([rInBot * (1.0 - t) + rOutBot * t, 0.0]);
    }
    // 2. 外圈由下往上
    for (let k = 0; k < nSide; k++) {
      const z = (width * k) / nSide;
      profilePts.push([getOuterRadius(z, theta, opts), z]);
    }
    // 3. 頂面由外往內
    for (let k = 0; k < nCap; k++) {
      const t = k / nCap;
      profilePts.push([rOutTop * (1.0 - t) + rInTop * t, width]);
    }
    // 4. 內圈由上往下
    for (let k = 0; k < nSide; k++) {
      const z = width * (1.0 - k / nSide);
      profilePts.push([getInnerRadius(z, theta, opts), z]);
    }

    for (let j = 0; j < nProfile; j++) {
      const [r, z] = profilePts[j];
      const idx = (i * nProfile + j) * 3;
      vertices[idx] = r * cosT;
      vertices[idx + 1] = r * sinT;
      vertices[idx + 2] = z;
    }
  }

  // 寫入 Binary STL
  const numTriangles = 2 * nTheta * nProfile;
  const buffer = Buffer.alloc(84 + numTriangles * 50);

  // 80-byte Header
  const headerStr = `Binary STL - ${label} - Designed for Bambu Lab X1E TPU 95A`;
  buffer.write(headerStr.slice(0, 79), 0, 'ascii');
  buffer.writeUInt32LE(numTriangles, 80);

  let offset = 84;

  function writeTriangle(idxA, idxB, idxC) {
    const ax = vertices[idxA], ay = vertices[idxA + 1], az = vertices[idxA + 2];
    const bx = vertices[idxB], by = vertices[idxB + 1], bz = vertices[idxB + 2];
    const cx = vertices[idxC], cy = vertices[idxC + 1], cz = vertices[idxC + 2];

    const ux = bx - ax, uy = by - ay, uz = bz - az;
    const vx = cx - ax, vy = cy - ay, vz = cz - az;
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1.0;
    nx /= len; ny /= len; nz /= len;

    buffer.writeFloatLE(nx, offset);
    buffer.writeFloatLE(ny, offset + 4);
    buffer.writeFloatLE(nz, offset + 8);

    buffer.writeFloatLE(ax, offset + 12);
    buffer.writeFloatLE(ay, offset + 16);
    buffer.writeFloatLE(az, offset + 20);

    buffer.writeFloatLE(bx, offset + 24);
    buffer.writeFloatLE(by, offset + 28);
    buffer.writeFloatLE(bz, offset + 32);

    buffer.writeFloatLE(cx, offset + 36);
    buffer.writeFloatLE(cy, offset + 40);
    buffer.writeFloatLE(cz, offset + 44);

    buffer.writeUInt16LE(0, offset + 48);
    offset += 50;
  }

  for (let i = 0; i < nTheta; i++) {
    const iNext = (i + 1) % nTheta;
    for (let j = 0; j < nProfile; j++) {
      const jNext = (j + 1) % nProfile;

      const v00 = (i * nProfile + j) * 3;
      const v10 = (iNext * nProfile + j) * 3;
      const v11 = (iNext * nProfile + jNext) * 3;
      const v01 = (i * nProfile + jNext) * 3;

      writeTriangle(v00, v10, v11);
      writeTriangle(v00, v11, v01);
    }
  }

  fs.writeFileSync(outputPath, buffer);
  return { outputPath, numTriangles, fileSizeKB: (buffer.length / 1024).toFixed(1) };
}

// 批次產生 10 號男戒測試與主打組合
const outDir = path.join(__dirname, 'stl_output');
if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });

const jobs = [
  {
    file: '1_US10_Tactical_Bevel_19.6mm_TPU貼合推薦.stl',
    opts: {
      innerDiameter: 19.60, // 美圍 10 號 (19.84mm) 扣除 TPU 95A 微彈性補償 -0.24mm，貼手不鬆脫
      width: 7.0,
      thickness: 2.0,
      style: 'tactical_bevel',
      label: 'US10_Tactical_19.6mm',
    },
  },
  {
    file: '2_US10_Stealth_Facet_19.6mm_裝甲菱格款.stl',
    opts: {
      innerDiameter: 19.60,
      width: 7.0,
      thickness: 2.05,
      style: 'stealth_facet',
      nTheta: 360, // 360 為 12 的整數倍 (每面恰好 30 等分，確保多面體稜線筆直銳利！)
      label: 'US10_Stealth_19.6mm',
    },
  },
  {
    file: '3_US10_Tactical_Bevel_19.84mm_標準原尺寸對照.stl',
    opts: {
      innerDiameter: RING_SIZES.US_10, // 19.84mm 原尺寸，方便套戒圍棒對照收縮率
      width: 7.0,
      thickness: 2.0,
      style: 'tactical_bevel',
      label: 'US10_Std_19.84mm',
    },
  },
  {
    file: '4_TW10_Tactical_Bevel_15.8mm_台灣國際圍10號尾戒對照.stl',
    opts: {
      innerDiameter: 15.80, // 台灣國際圍 10 號 (16.0mm - 0.2mm 補償)，以防是指國際圍 10 號尾戒
      width: 5.5,
      thickness: 1.9,
      style: 'tactical_bevel',
      label: 'TW10_Pinky_15.8mm',
    },
  },
];

console.log('開始生成 TPU 95A 機能戒指 STL 模型...');
for (const job of jobs) {
  const fullPath = path.join(outDir, job.file);
  const res = generateRingSTL(fullPath, job.opts);
  console.log(`✅ 已產出: ${job.file} (${res.numTriangles} 三角面, ${res.fileSizeKB} KB)`);
}
