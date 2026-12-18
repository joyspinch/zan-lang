import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(__dirname, '../dist/assets/js');

function formatBytes(bytes) {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${(bytes / k ** i).toFixed(2)} ${sizes[i]}`;
}

function analyzeDistFiles() {
  if (!fs.existsSync(distDir)) {
    console.log('❌ dist/assets/js 目录不存在，请先执行 build');
    return;
  }

  const files = fs.readdirSync(distDir);

  // 分析 JS 文件
  const jsFiles = files
    .filter(file => file.endsWith('.js'))
    .map(file => {
      const filePath = path.join(distDir, file);
      const stats = fs.statSync(filePath);

      // 检查是否有对应的 gzip 和 brotli 文件
      const gzPath = `${filePath}.gz`;
      const brPath = `${filePath}.br`;
      const gzSize = fs.existsSync(gzPath) ? fs.statSync(gzPath).size : null;
      const brSize = fs.existsSync(brPath) ? fs.statSync(brPath).size : null;

      return {
        name: file,
        size: stats.size,
        sizeFormatted: formatBytes(stats.size),
        gzSize,
        gzSizeFormatted: gzSize ? formatBytes(gzSize) : '-',
        brSize,
        brSizeFormatted: brSize ? formatBytes(brSize) : '-',
        gzRatio: gzSize ? `${((1 - gzSize / stats.size) * 100).toFixed(1)}%` : '-',
        brRatio: brSize ? `${((1 - brSize / stats.size) * 100).toFixed(1)}%` : '-'
      };
    })
    .sort((a, b) => b.size - a.size);

  console.log('\n📊 构建产物分析 (JS 文件)\n');
  console.log('文件名'.padEnd(45), '原始大小'.padEnd(12), 'Gzip'.padEnd(12), 'Brotli'.padEnd(12), '压缩率');
  console.log('-'.repeat(100));

  let totalSize = 0;
  let totalGzSize = 0;
  let totalBrSize = 0;

  jsFiles.forEach(file => {
    totalSize += file.size;
    if (file.gzSize) totalGzSize += file.gzSize;
    if (file.brSize) totalBrSize += file.brSize;

    const sizeColor = file.size > 1024 * 1024 ? '\x1B[31m' : file.size > 500 * 1024 ? '\x1B[33m' : '\x1B[32m';
    console.log(
      `${file.name.padEnd(45)} ` +
        `${sizeColor}${file.sizeFormatted.padEnd(12)}\x1B[0m` +
        `${file.gzSizeFormatted.padEnd(12)}` +
        `${file.brSizeFormatted.padEnd(12)}` +
        `${file.brRatio}`
    );
  });

  console.log('-'.repeat(100));
  console.log(
    `总计: ${jsFiles.length} 个文件`.padEnd(45),
    formatBytes(totalSize).padEnd(12),
    (totalGzSize ? formatBytes(totalGzSize) : '-').padEnd(12),
    (totalBrSize ? formatBytes(totalBrSize) : '-').padEnd(12),
    totalBrSize ? `${((1 - totalBrSize / totalSize) * 100).toFixed(1)}%` : '-'
  );
  console.log('');

  // 大文件警告
  const largeFiles = jsFiles.filter(f => f.size > 1024 * 1024);
  if (largeFiles.length > 0) {
    console.log('⚠️  超过 1MB 的文件:');
    largeFiles.forEach(file => {
      console.log(`   - ${file.name}: ${file.sizeFormatted} (Brotli: ${file.brSizeFormatted})`);
    });
    console.log('\n💡 建议: 考虑进一步拆分这些大文件\n');
  } else {
    console.log('✅ 所有文件都小于 1MB，分包效果良好！\n');
  }

  // 首屏加载分析
  const coreFiles = jsFiles.filter(
    f => f.name.includes('vue-core') || f.name.includes('index') || f.name.includes('naive-ui')
  );
  const coreSize = coreFiles.reduce((sum, f) => sum + (f.brSize || f.gzSize || f.size), 0);
  console.log(`📦 首屏核心文件 (压缩后): ${formatBytes(coreSize)}`);
  if (coreSize > 500 * 1024) {
    console.log('   ⚠️  首屏加载较大，建议优化');
  } else {
    console.log('   ✅ 首屏加载大小合理');
  }
}

analyzeDistFiles();
