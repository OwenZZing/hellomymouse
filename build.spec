# -*- mode: python ; coding: utf-8 -*-
# PyInstaller spec for Research Starter Kit
# Build command: pyinstaller build.spec

from PyInstaller.utils.hooks import collect_dynamic_libs
block_cipher = None

a = Analysis(
    ['main.py'],
    pathex=[],
    binaries=collect_dynamic_libs('pymupdf', search_patterns=['*.pyd', '*.dll']),
    datas=[('frontend/app/tools/hypothesis-maker/report-costs.json', 'frontend/app/tools/hypothesis-maker')],
    hiddenimports=[
        'pymupdf',
        'anthropic',
        'anthropic._models',
        'anthropic.types',
        'openai',
        'openai.resources',
        'google.genai',
        'docx',
        'docx.oxml',
        'docx.oxml.ns',
        'tkinter',
        'tkinter.ttk',
        'tkinter.filedialog',
        'tkinter.messagebox',
        'tkinter.font',
    ],
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=[
        'numpy', 'pandas', 'scipy', 'matplotlib',
        'PIL', 'Pillow', 'openpyxl',
    ],
    win_no_prefer_redirects=False,
    win_private_assemblies=False,
    cipher=block_cipher,
    noarchive=False,
)

pyz = PYZ(a.pure, a.zipped_data, cipher=block_cipher)

exe = EXE(
    pyz,
    a.scripts,
    a.binaries,
    a.zipfiles,
    a.datas,
    [],
    name='Research Starter Kit',
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=True,
    upx_exclude=[],
    runtime_tmpdir=None,
    console=False,
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
    icon='icon.ico',
)
