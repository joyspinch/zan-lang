let n = CommandLine.arguments.count > 1 ? Int(CommandLine.arguments[1])! : 200
var inside = 0
for y in 0..<n {
    let ci = 2.0 * Double(y) / Double(n) - 1.0
    for x in 0..<n {
        let cr = 2.0 * Double(x) / Double(n) - 1.5
        var zr = 0.0, zi = 0.0, tr = 0.0, ti = 0.0, i = 0
        while i < 50 && tr + ti <= 4.0 { zi = 2.0 * zr * zi + ci; zr = tr - ti + cr; tr = zr * zr; ti = zi * zi; i += 1 }
        if tr + ti <= 4.0 { inside += 1 }
    }
}
print(inside)
