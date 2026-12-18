const n = process.argv.length > 2 ? parseInt(process.argv[2]) : 100000;
const map = new Map();
let x = 2463534242 >>> 0;
for (let i = 0; i < n; i++) {
  x = (x ^ (x << 13)) >>> 0; x = (x ^ (x >>> 17)) >>> 0; x = (x ^ (x << 5)) >>> 0;
  const key = x % (n * 2);
  map.set(key, (map.get(key) || 0) + i);
}
let sum = 0, hits = 0;
for (let k = 0; k < n * 2; k++) { const v = map.get(k); if (v !== undefined) { sum += v; hits++; } }
for (let k = 0; k < n * 2; k += 2) map.delete(k);
console.log(`${map.size} ${hits} ${sum}`);
