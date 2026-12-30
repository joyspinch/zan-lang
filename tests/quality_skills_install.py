"""Exercise SDK skill discovery, installation and local overrides using zan-mcp."""
from pathlib import Path
import os
import re
import subprocess
import sys
import tempfile


ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from sync_standards import published_files

PACK = ROOT / 'tools' / 'ai_pack'
SKILLS = ('product-quality', 'interaction-design', 'performance-engineering', 'quality-assurance')


def skill_files(root):
    return {f.relative_to(root) for f in root.glob('*/**/*') if f.is_file()}


def check_entries(root):
    names = set()
    for folder in root.iterdir():
        if not folder.is_dir():
            continue
        entry = folder / 'SKILL.md'
        header, separator, _ = entry.read_text(encoding='utf-8').partition('\n---\n')
        assert separator and header.startswith('---\n'), entry
        assert f'name: {folder.name}' in header.splitlines(), entry
        assert re.search(r'^description: [^\s].*$', header, re.MULTILINE), entry
        names.add(folder.name)
    return names


def check_installed_skills(project, mcp):
    workspace = ROOT / '.agents' / 'skills'
    published = PACK / 'skills'
    installed = project / '.agents' / 'skills'
    check_entries(workspace)
    expected = published_files(workspace)
    names = {p.parts[0] for p in expected}
    readme = (PACK / 'docs' / 'AI_README.md').read_text(encoding='utf-8')
    for name in names:
        assert f'`{name}`' in readme, name
    assert expected, 'no workspace skills found'
    for root in (published, installed):
        assert check_entries(root) == names, root
        difference = expected ^ skill_files(root)
        assert not difference, (root, sorted(difference))
    for path in sorted(expected):
        assert (workspace / path).read_bytes() == (published / path).read_bytes(), path
        body = (published / path).read_text(encoding='utf-8')
        for key, value in (('<ZAN_MCP>', mcp), ('<ZAN_SDK>', ROOT), ('<ZAN_PROJECT>', project)):
            body = body.replace(key, str(value))
        dest = installed / path
        assert dest.read_text(encoding='utf-8') == body, path
        if path.suffix != '.md':
            continue
        for target in re.findall(r'\]\(([^)#\s]+)(?:#[^)]*)?\)', body):
            if '://' not in target:
                resolved = (dest.parent / target).resolve()
                assert resolved.is_relative_to(installed) and resolved.is_file(), (path, target)
    print(f'PASS {len(names)} SDK skills, {len(expected)} files')


def main():
    mcp = ROOT / 'build' / ('zan-mcp.exe' if os.name == 'nt' else 'zan-mcp')
    mcp = Path(os.environ.get('ZAN_MCP_TEST', mcp)).resolve()
    scratch = ROOT / 'build/_probe'
    scratch.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='quality-init-', dir=scratch) as tmp:
        project = Path(tmp)
        command = [str(mcp), '--sdk-root', str(ROOT), '--init-agent', str(project)]
        subprocess.run(command, cwd=project, check=True, timeout=30)
        check_installed_skills(project, mcp)
        agents = project / 'AGENTS.md'
        instructions = agents.read_text(encoding='utf-8')
        for name in SKILLS:
            source = ROOT / '.agents' / 'skills' / name / 'SKILL.md'
            published = PACK / 'skills' / name / 'SKILL.md'
            installed = project / source.relative_to(ROOT)
            assert f'`{name}`' in instructions, name
            body = installed.read_text(encoding='utf-8')
            assert body == published.read_text(encoding='utf-8') == source.read_text(encoding='utf-8'), name
            assert body.startswith(f'---\nname: {name}\ndescription: '), name
        assert 'zan_route_lookup' in instructions and 'zan_orm_lookup' in instructions
        for name, example in (('zan-dev-standards', 'Orders.Export.zan'),
                              ('server-dev-standards', '/admin/crm/customers/save'),
                              ('server-db-design', 'crm_customer')):
            path = Path('skills') / name / 'SKILL.md'
            body = (project / '.agents' / path).read_text(encoding='utf-8')
            assert body == (PACK / path).read_text(encoding='utf-8'), name
            assert example in body and example in (ROOT / '.agents' / path).read_text(encoding='utf-8'), name
        # An upgrade must preserve local guidance.
        agents.write_text('custom rules', encoding='utf-8')
        local_skill = project / '.agents' / 'skills' / 'quality-assurance' / 'SKILL.md'
        local_skill.write_text('local changes', encoding='utf-8')
        subprocess.run(command, cwd=project, check=True, timeout=30)
        assert agents.read_text(encoding='utf-8') == 'custom rules'
        assert local_skill.read_text(encoding='utf-8') == 'local changes'
        print('PASS quality skills installation and local overrides')


if __name__ == '__main__':
    main()
