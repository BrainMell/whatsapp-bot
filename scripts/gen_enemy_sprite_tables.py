#!/usr/bin/env python3
"""Regenerate core/rpgasset/enemySpriteTables.json from Bot_genaration pkg/combat/sprites.go.
The Go service decides which enemy sprite combat draws; the Node end card must pick the SAME file.
Usage: python3 scripts/gen_enemy_sprite_tables.py <path/to/sprites.go>"""
import re, json, sys
src = open(sys.argv[1], encoding='utf8').read()
def block(name):
    m = re.search(r'\bvar\s+' + name + r'\b[^=]*=\s*', src)
    if not m: raise SystemExit('missing ' + name)
    i = src.index('{', m.end()); d = 0; j = i; ins = False
    while True:
        ch = src[j]
        if ch == '"' and src[j-1] != '\\': ins = not ins
        elif not ins:
            if ch == '{': d += 1
            elif ch == '}':
                d -= 1
                if d == 0: break
        j += 1
    body = src[i+1:j]
    return re.sub(r'(?m)^\s*//.*$|(?<=,)\s*//.*$', '', body)
def kv(name):
    return {k.upper() if name != 'mobNameToFrame' else k: v for k, v in re.findall(r'"([^"]+)"\s*:\s*"([^"]*)"', block(name))}
def lists(name):
    out = {}
    body = block(name)
    for k, arr in re.findall(r'"([^"]+)"\s*:\s*\{([^}]*)\}', body): out[k] = re.findall(r'"([^"]+)"', arr)
    return out
tables = {
  'EnemyNameSprites': kv('EnemyNameSprites'),
  'BossNameSprites': kv('BossNameSprites'),
  'mobNameToFrame': kv('mobNameToFrame'),
  'mobNameOrder': re.findall(r'"([^"]+)"', block('mobNameOrder')),
  'EnemySprites': lists('EnemySprites'),
  'BossSprites': lists('BossSprites'),
  # which way each sprite file's art faces (LEFT / RIGHT / CENTER) - combat flips players that face LEFT and enemies that face RIGHT
  'SpriteFacing': {k.lower(): v for k, v in re.findall(r'"([^"]+\.(?:png|gif))":\s*"(LEFT|RIGHT|CENTER)"', src)},
}
json.dump(tables, open('core/rpgasset/enemySpriteTables.json', 'w'), indent=0, sort_keys=True)
print({k: len(v) for k, v in tables.items()})
