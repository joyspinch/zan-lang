class Node { constructor(l, r) { this.l = l; this.r = r; } }
const create = (d) => d === 0 ? new Node(null, null) : new Node(create(d - 1), create(d - 1));
const check = (n) => n.l === null ? 1 : 1 + check(n.l) + check(n.r);
const n = process.argv.length > 2 ? parseInt(process.argv[2]) : 18;
const maxD = n < 6 ? 6 : n, st = maxD + 1;
const out = [];
out.push(`stretch tree of depth ${st}\t check: ${check(create(st))}`);
const ll = create(maxD);
for (let d = 4; d <= maxD; d += 2) {
  const it = 1 << (maxD - d + 4);
  let chk = 0;
  for (let i = 0; i < it; i++) chk += check(create(d));
  out.push(`${it}\t trees of depth ${d}\t check: ${chk}`);
}
out.push(`long lived tree of depth ${maxD}\t check: ${check(ll)}`);
console.log(out.join("\n"));
