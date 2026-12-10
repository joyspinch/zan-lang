import Foundation
@inline(__always) func A(_ i: Int, _ j: Int) -> Double { 1.0 / Double((i + j) * (i + j + 1) / 2 + i + 1) }
func mulAv(_ v: [Double], _ av: inout [Double]) { let n = v.count; for i in 0..<n { var s = 0.0; for j in 0..<n { s += A(i, j) * v[j] }; av[i] = s } }
func mulAtv(_ v: [Double], _ atv: inout [Double]) { let n = v.count; for i in 0..<n { var s = 0.0; for j in 0..<n { s += A(j, i) * v[j] }; atv[i] = s } }
func mulAtAv(_ v: [Double], _ t: inout [Double], _ r: inout [Double]) { mulAv(v, &t); mulAtv(t, &r) }
let n = CommandLine.arguments.count > 1 ? Int(CommandLine.arguments[1])! : 100
var u = [Double](repeating: 1, count: n), v = [Double](repeating: 0, count: n), t = [Double](repeating: 0, count: n)
for _ in 0..<10 { mulAtAv(u, &t, &v); mulAtAv(v, &t, &u) }
var vbv = 0.0, vv = 0.0
for i in 0..<n { vbv += u[i] * v[i]; vv += v[i] * v[i] }
print(String(format: "%.9f", (vbv / vv).squareRoot()))
