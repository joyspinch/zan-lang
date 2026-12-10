let n = CommandLine.arguments.count > 1 ? Int(CommandLine.arguments[1])! : 7
var perm = [Int](repeating: 0, count: n), perm1 = Array(0..<n), count = [Int](repeating: 0, count: n)
var maxFlips = 0, checksum = 0, permCount = 0, r = n
outer: while true {
    while r != 1 { count[r - 1] = r; r -= 1 }
    for i in 0..<n { perm[i] = perm1[i] }
    var flips = 0, k = perm[0]
    while k != 0 { var lo = 0, hi = k; while lo < hi { perm.swapAt(lo, hi); lo += 1; hi -= 1 }; flips += 1; k = perm[0] }
    if flips > maxFlips { maxFlips = flips }
    checksum += permCount % 2 == 0 ? flips : -flips
    while true {
        if r == n { print("\(checksum)\nPfannkuchen(\(n)) = \(maxFlips)"); break outer }
        let p0 = perm1[0]
        for i in 0..<r { perm1[i] = perm1[i + 1] }
        perm1[r] = p0
        count[r] -= 1
        if count[r] > 0 { break }
        r += 1
    }
    permCount += 1
}
