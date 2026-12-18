let n = CommandLine.arguments.count > 1 ? Int(CommandLine.arguments[1])! : 100000
var map = [Int64: Int64]()
var x: UInt32 = 2463534242
for i in 0..<n {
    x ^= x << 13; x ^= x >> 17; x ^= x << 5
    let key = Int64(x % UInt32(n * 2))
    map[key, default: 0] += Int64(i)
}
var sum: Int64 = 0, hits: Int64 = 0
for k in 0..<Int64(n * 2) { if let v = map[k] { sum += v; hits += 1 } }
var k: Int64 = 0
while k < Int64(n * 2) { map.removeValue(forKey: k); k += 2 }
print("\(map.count) \(hits) \(sum)")
