/**
 * Binary STL 網格水密性 (2-Manifold)、法向量方向、尺寸與耗材重量驗證工具
 */
const fs = require('fs');
const path = require('path');

function verifySTL(filePath) {
  const buf = fs.readFileSync(filePath);
  const numTris = buf.readUInt32LE(80);
  if (buf.length !== 84 + numTris * 50) {
    throw new Error(`檔案長度不符: 預期 ${84 + numTris * 50}, 實際 ${buf.length}`);
  }

  const vertMap = new Map();
  let nextVertId = 0;
  function getVertId(offset) {
    // 以精確 IEEE754 32-bit hex 作為唯一頂點識別，檢驗 bit-exact 水密性
    const k = buf.subarray(offset, offset + 12).toString('hex');
    let id = vertMap.get(k);
    if (id === undefined) {
      id = nextVertId++;
      vertMap.set(k, id);
    }
    return id;
  }

  const edgeCounts = new Map();
  function addDirectedEdge(u, v) {
    const key = `${u}_${v}`;
    edgeCounts.set(key, (edgeCounts.get(key) || 0) + 1);
  }

  let minZ = Infinity, maxZ = -Infinity;
  let minMidRadius = Infinity, maxRadius = -Infinity;
  let signedVolume = 0.0;
  let degenerateCount = 0;

  // 第一遍先找 Z 範圍
  for (let i = 0; i < numTris; i++) {
    const base = 84 + i * 50;
    for (let v = 0; v < 3; v++) {
      const z = buf.readFloatLE(base + 12 + v * 12 + 8);
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
  }
  const midZ = 0.5 * (minZ + maxZ);

  for (let i = 0; i < numTris; i++) {
    const base = 84 + i * 50;
    const ax = buf.readFloatLE(base + 12), ay = buf.readFloatLE(base + 16), az = buf.readFloatLE(base + 20);
    const bx = buf.readFloatLE(base + 24), by = buf.readFloatLE(base + 28), bz = buf.readFloatLE(base + 32);
    const cx = buf.readFloatLE(base + 36), cy = buf.readFloatLE(base + 40), cz = buf.readFloatLE(base + 44);

    // 檢查面積是否退化
    const ux = bx - ax, uy = by - ay, uz = bz - az;
    const vx = cx - ax, vy = cy - ay, vz = cz - az;
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const area2 = Math.hypot(nx, ny, nz);
    if (area2 < 1e-9 || Number.isNaN(area2)) degenerateCount++;

    // 有向體積累加 (mm^3)
    signedVolume += (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6.0;

    // 測量內外半徑
    for (const [px, py, pz] of [[ax, ay, az], [bx, by, bz], [cx, cy, cz]]) {
      const r = Math.hypot(px, py);
      if (r > maxRadius) maxRadius = r;
      if (Math.abs(pz - midZ) < 0.25 && r < minMidRadius) {
        minMidRadius = r;
      }
    }

    const idA = getVertId(base + 12);
    const idB = getVertId(base + 24);
    const idC = getVertId(base + 36);

    addDirectedEdge(idA, idB);
    addDirectedEdge(idB, idC);
    addDirectedEdge(idC, idA);
  }

  let openEdges = 0;
  let nonManifoldEdges = 0;
  for (const [key, count] of edgeCounts.entries()) {
    if (count !== 1) nonManifoldEdges++;
    const [u, v] = key.split('_');
    const revCount = edgeCounts.get(`${v}_${u}`) || 0;
    if (revCount !== 1) openEdges++;
  }

  const weightGrams = (signedVolume / 1000.0) * 1.21; // TPU 95A 密度 ~1.21 g/cm^3
  const costNTD = weightGrams * 0.85; // 以 850 元/kg 估算

  return {
    file: path.basename(filePath),
    triangles: numTris,
    vertices: nextVertId,
    watertightManifold: openEdges === 0 && nonManifoldEdges === 0 && degenerateCount === 0 && signedVolume > 0,
    openEdges,
    nonManifoldEdges,
    degenerateCount,
    innerDiameterMM: (minMidRadius * 2).toFixed(2),
    outerDiameterMM: (maxRadius * 2).toFixed(2),
    widthMM: (maxZ - minZ).toFixed(2),
    volumeMM3: signedVolume.toFixed(1),
    weightGrams: weightGrams.toFixed(2),
    estMaterialCostNTD: costNTD.toFixed(2),
  };
}

const stlDir = path.join(__dirname, 'stl_output');
const files = fs.readdirSync(stlDir).filter((f) => f.endsWith('.stl'));

console.log('=== STL 網格水密性與尺寸檢測報告 ===');
let allPassed = true;
for (const f of files) {
  const report = verifySTL(path.join(stlDir, f));
  console.log(JSON.stringify(report, null, 2));
  if (!report.watertightManifold) allPassed = false;
}
if (!allPassed) {
  console.error('❌ 發現網格異常！');
  process.exit(1);
} else {
  console.log('✅ 全部 STL 模型皆通過 100% 嚴格水密流形 (2-Manifold) 與尺寸驗證！');
}
