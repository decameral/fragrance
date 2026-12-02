"""Build one checked Fragrance ZIP; never include local secrets or backups."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
import argparse
import hashlib
import json
import re
import tempfile

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / 'output/Fragrance.zip'
DIAGRAMS = ['usecase', 'chen', 'logical', 'physical', 'algorithm', 'classes-A3', 'components', 'order-states']
ROOT_FILES = ['.env.example', '.gitattributes', '.gitignore', 'AGENTS.md', 'README.md', 'DEVELOPMENT.md', 'package.json', 'package-lock.json']
DOCUMENTS = [
    'docs/diagrams/README.md', 'docs/diagrams/Fragrance-complete.drawio',
    'docs/diagrams/physical-A3.pdf',
]
LOCAL_COURSEWORK = [
    'docs/coursework/PROGRESS.md', 'docs/coursework/REQUIREMENTS.md',
    'docs/coursework/references/README.md', 'docs/coursework/references/СТП_01-2024.pdf',
    'docs/coursework/references/Образец_задания.pdf',
    'output/coursework/Fragrance_курсовая_проверенная.docx',
    'output/coursework/Fragrance_курсовая_проверенная.pdf',
]
DIRECTORIES = {
    'db': {'.js', '.sql', '.md'}, 'lib': {'.js'}, 'routes': {'.js'},
    'tests': {'.js', '.sql'}, 'scripts': {'.js', '.py'},
    'images': {'.png', '.jpg', '.jpeg', '.webp', '.svg'},
}
FORBIDDEN = {'.git', '.idea', 'node_modules', 'test-results', 'coverage', '__pycache__'}


def digest(data):
    return hashlib.sha256(data).hexdigest()


def selected_files(include_coursework=False):
    names = ROOT_FILES + DOCUMENTS + (LOCAL_COURSEWORK if include_coursework else [])
    paths = [ROOT / name for name in names]
    paths += [ROOT / 'docs/diagrams' / (name + ext) for name in DIAGRAMS for ext in ('.drawio', '.png')]
    paths += [p for p in ROOT.iterdir() if p.is_file() and p.suffix.lower() in {'.js', '.html', '.css'}]
    for directory, suffixes in DIRECTORIES.items():
        paths += [p for p in (ROOT / directory).rglob('*') if p.is_file() and p.suffix.lower() in suffixes]
    result = {}
    for path in paths:
        if not path.is_file() or path.is_symlink() or not path.resolve().is_relative_to(ROOT):
            raise ValueError(f'Missing or unsafe package source: {path.relative_to(ROOT)}')
        relative = path.relative_to(ROOT).as_posix()
        if FORBIDDEN.intersection(path.relative_to(ROOT).parts) or path.name.startswith('~$'):
            raise ValueError(f'Local file cannot be packaged: {relative}')
        if path.name.startswith('.env') and path.name != '.env.example':
            raise ValueError('Local environment files cannot be packaged')
        if path.suffix.lower() == '.zip':
            raise ValueError('Nested archives cannot be packaged')
        result[relative] = path
    example = (ROOT / '.env.example').read_text(encoding='utf8')
    for variable in ['DB_PASSWORD', 'SESSION_SECRET', 'SMTP_PASSWORD']:
        if not re.search(rf'^{variable}=\s*$', example, re.M):
            raise ValueError(f'{variable} must be empty in .env.example')
    return dict(sorted(result.items()))


def build(include_coursework=False):
    if not OUTPUT.resolve().is_relative_to(ROOT):
        raise ValueError('Output leaves the workspace')
    files = selected_files(include_coursework)
    hashes = {name: digest(path.read_bytes()) for name, path in files.items()}
    manifest = ''.join(f'{value}  {name}\n' for name, value in hashes.items()).encode('utf8')
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(prefix='Fragrance-', suffix='.tmp.zip', dir=OUTPUT.parent, delete=False) as handle:
        temporary = Path(handle.name)
    try:
        with ZipFile(temporary, 'w', ZIP_DEFLATED, compresslevel=9) as archive:
            for name, path in files.items():
                data = path.read_bytes()
                if digest(data) != hashes[name]:
                    raise ValueError(f'Source changed during packaging: {name}')
                archive.writestr('Fragrance/' + name, data)
            archive.writestr('Fragrance/MANIFEST.sha256', manifest)
        with ZipFile(temporary) as archive:
            if archive.testzip() is not None:
                raise ValueError('ZIP CRC verification failed')
            expected = {'Fragrance/' + name for name in files} | {'Fragrance/MANIFEST.sha256'}
            if set(archive.namelist()) != expected or len(archive.namelist()) != len(expected):
                raise ValueError('Unexpected ZIP members')
            for name, path in files.items():
                if digest(archive.read('Fragrance/' + name)) != hashes[name] or digest(path.read_bytes()) != hashes[name]:
                    raise ValueError(f'ZIP content differs from source: {name}')
            if archive.read('Fragrance/MANIFEST.sha256') != manifest:
                raise ValueError('Checksum manifest differs')
        temporary.replace(OUTPUT)
    finally:
        if temporary.exists():
            temporary.unlink()
    print(json.dumps({'archive': str(OUTPUT), 'files': len(files) + 1,
        'bytes': OUTPUT.stat().st_size, 'sha256': digest(OUTPUT.read_bytes()),
        'crc_and_source_bytes_verified': True}, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--coursework', action='store_true', help='include the local coursework documents')
    build(parser.parse_args().coursework)
