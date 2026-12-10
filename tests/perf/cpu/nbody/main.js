const PI = 3.141592653589793, SM = 4 * PI * PI, DPY = 365.24;
const mk = (x, y, z, vx, vy, vz, m) => ({ x, y, z, vx, vy, vz, m });
const b = [
  mk(0, 0, 0, 0, 0, 0, SM),
  mk(4.84143144246472090e+00, -1.16032004402742839e+00, -1.03622044471123109e-01, 1.66007664274403694e-03 * DPY, 7.69901118419740425e-03 * DPY, -6.90460016972063023e-05 * DPY, 9.54791938424326609e-04 * SM),
  mk(8.34336671824457987e+00, 4.12479856412430479e+00, -4.03523417114321381e-01, -2.76742510726862411e-03 * DPY, 4.99852801234917238e-03 * DPY, 2.30417297573763929e-05 * DPY, 2.85885980666130812e-04 * SM),
  mk(1.28943695621391310e+01, -1.51111514016986312e+01, -2.23307578892655734e-01, 2.96460137564761618e-03 * DPY, 2.37847173959480950e-03 * DPY, -2.96589568540237556e-05 * DPY, 4.36624404335156298e-05 * SM),
  mk(1.53796971148509165e+01, -2.59193146099879641e+01, 1.79258772950371181e-01, 2.68067772490389322e-03 * DPY, 1.62824170038242295e-03 * DPY, -9.51592254519715870e-05 * DPY, 5.15138902046611451e-05 * SM),
];
function energy() {
  let e = 0;
  for (let i = 0; i < 5; i++) {
    const bi = b[i];
    e += 0.5 * bi.m * (bi.vx * bi.vx + bi.vy * bi.vy + bi.vz * bi.vz);
    for (let j = i + 1; j < 5; j++) { const bj = b[j], dx = bi.x - bj.x, dy = bi.y - bj.y, dz = bi.z - bj.z; e -= bi.m * bj.m / Math.sqrt(dx * dx + dy * dy + dz * dz); }
  }
  return e;
}
function advance(dt) {
  for (let i = 0; i < 5; i++) {
    const bi = b[i];
    for (let j = i + 1; j < 5; j++) {
      const bj = b[j], dx = bi.x - bj.x, dy = bi.y - bj.y, dz = bi.z - bj.z, d2 = dx * dx + dy * dy + dz * dz, mag = dt / (d2 * Math.sqrt(d2));
      bi.vx -= dx * bj.m * mag; bi.vy -= dy * bj.m * mag; bi.vz -= dz * bj.m * mag;
      bj.vx += dx * bi.m * mag; bj.vy += dy * bi.m * mag; bj.vz += dz * bi.m * mag;
    }
  }
  for (const bi of b) { bi.x += dt * bi.vx; bi.y += dt * bi.vy; bi.z += dt * bi.vz; }
}
const n = process.argv.length > 2 ? parseInt(process.argv[2]) : 1000;
let px = 0, py = 0, pz = 0;
for (const bi of b) { px += bi.vx * bi.m; py += bi.vy * bi.m; pz += bi.vz * bi.m; }
b[0].vx = -px / SM; b[0].vy = -py / SM; b[0].vz = -pz / SM;
console.log(energy().toFixed(9));
for (let i = 0; i < n; i++) advance(0.01);
console.log(energy().toFixed(9));
