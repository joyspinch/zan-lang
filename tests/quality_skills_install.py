"""Run with Python after building zan-mcp. Exercise SDK skill discovery in a fresh project."""
from pathlib import Path
import os
import subprocess
import tempfile


ROOT = Path(__file__).resolve().parents[1]
PACK = ROOT / 'tools' / 'ai_pack'
SKILLS = ('product-quality', 'interaction-design', 'performance-engineering', 'quality-assurance')


def main():
    mcp = ROOT / 'build' / ('zan-mcp.exe' if os.name == 'nt' else 'zan-mcp')
    mcp = Path(os.environ.get('ZAN_MCP_TEST', mcp)).resolve()
    scratch = ROOT / '_scratch'
    scratch.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='quality-init-', dir=scratch) as tmp:
        project = Path(tmp)
        command = [str(mcp), '--sdk-root', str(ROOT), '--init-agent', str(project)]
        subprocess.run(command, cwd=project, check=True, timeout=30)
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
        installed.write_text('local changes', encoding='utf-8')
        subprocess.run(command, cwd=project, check=True, timeout=30)
        assert agents.read_text(encoding='utf-8') == 'custom rules'
        assert installed.read_text(encoding='utf-8') == 'local changes'
        print('PASS quality skills installation and local overrides')


if __name__ == '__main__':
    main()
