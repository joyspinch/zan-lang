import Foundation
let PI = 3.141592653589793, SM = 4 * PI * PI, DPY = 365.24
struct Body { var x, y, z, vx, vy, vz, m: Double }
var b: [Body] = [
    Body(x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, m: SM),
    Body(x: 4.84143144246472090e+00, y: -1.16032004402742839e+00, z: -1.03622044471123109e-01, vx: 1.66007664274403694e-03 * DPY, vy: 7.69901118419740425e-03 * DPY, vz: -6.90460016972063023e-05 * DPY, m: 9.54791938424326609e-04 * SM),
    Body(x: 8.34336671824457987e+00, y: 4.12479856412430479e+00, z: -4.03523417114321381e-01, vx: -2.76742510726862411e-03 * DPY, vy: 4.99852801234917238e-03 * DPY, vz: 2.30417297573763929e-05 * DPY, m: 2.85885980666130812e-04 * SM),
    Body(x: 1.28943695621391310e+01, y: -1.51111514016986312e+01, z: -2.23307578892655734e-01, vx: 2.96460137564761618e-03 * DPY, vy: 2.37847173959480950e-03 * DPY, vz: -2.96589568540237556e-05 * DPY, m: 4.36624404335156298e-05 * SM),
    Body(x: 1.53796971148509165e+01, y: -2.59193146099879641e+01, z: 1.79258772950371181e-01, vx: 2.68067772490389322e-03 * DPY, vy: 1.62824170038242295e-03 * DPY, vz: -9.51592254519715870e-05 * DPY, m: 5.15138902046611451e-05 * SM),
]
func energy() -> Double {
    var e = 0.0
    for i in 0..<5 {
        e += 0.5 * b[i].m * (b[i].vx * b[i].vx + b[i].vy * b[i].vy + b[i].vz * b[i].vz)
        for j in (i + 1)..<5 { let dx = b[i].x - b[j].x, dy = b[i].y - b[j].y, dz = b[i].z - b[j].z; e -= b[i].m * b[j].m / (dx * dx + dy * dy + dz * dz).squareRoot() }
    }
    return e
}
func advance(_ dt: Double) {
    for i in 0..<5 {
        for j in (i + 1)..<5 {
            let dx = b[i].x - b[j].x, dy = b[i].y - b[j].y, dz = b[i].z - b[j].z
            let d2 = dx * dx + dy * dy + dz * dz, mag = dt / (d2 * d2.squareRoot())
            let mi = b[i].m, mj = b[j].m
            b[i].vx -= dx * mj * mag; b[i].vy -= dy * mj * mag; b[i].vz -= dz * mj * mag
            b[j].vx += dx * mi * mag; b[j].vy += dy * mi * mag; b[j].vz += dz * mi * mag
        }
    }
    for i in 0..<5 { b[i].x += dt * b[i].vx; b[i].y += dt * b[i].vy; b[i].z += dt * b[i].vz }
}
let n = CommandLine.arguments.count > 1 ? Int(CommandLine.arguments[1])! : 1000
var px = 0.0, py = 0.0, pz = 0.0
for bi in b { px += bi.vx * bi.m; py += bi.vy * bi.m; pz += bi.vz * bi.m }
b[0].vx = -px / SM; b[0].vy = -py / SM; b[0].vz = -pz / SM
print(String(format: "%.9f", energy()))
for _ in 0..<n { advance(0.01) }
print(String(format: "%.9f", energy()))
