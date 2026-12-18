#include <stdio.h>
#include <stdlib.h>
typedef struct Node { struct Node *l, *r; } Node;
static Node *create(int d) { Node *n = malloc(sizeof(Node)); if (d == 0) { n->l = n->r = NULL; } else { n->l = create(d - 1); n->r = create(d - 1); } return n; }
static int check(Node *n) { return n->l ? 1 + check(n->l) + check(n->r) : 1; }
static void destroy(Node *n) { if (n->l) { destroy(n->l); destroy(n->r); } free(n); }
int main(int argc, char **argv) {
    int n = argc > 1 ? atoi(argv[1]) : 18, maxD = n < 6 ? 6 : n, st = maxD + 1;
    Node *s = create(st); printf("stretch tree of depth %d\t check: %d\n", st, check(s)); destroy(s);
    Node *ll = create(maxD);
    for (int d = 4; d <= maxD; d += 2) {
        int it = 1 << (maxD - d + 4), chk = 0;
        for (int i = 0; i < it; i++) { Node *t = create(d); chk += check(t); destroy(t); }
        printf("%d\t trees of depth %d\t check: %d\n", it, d, chk);
    }
    printf("long lived tree of depth %d\t check: %d\n", maxD, check(ll)); destroy(ll);
    return 0;
}
