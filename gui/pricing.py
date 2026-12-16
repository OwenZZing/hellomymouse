import webbrowser
from datetime import date
import tkinter as tk
from tkinter import ttk


LINKS = {
    'Claude': 'https://platform.claude.com/docs/en/about-claude/pricing',
    'OpenAI': 'https://developers.openai.com/api/docs/pricing',
    'Gemini': 'https://ai.google.dev/gemini-api/docs/pricing',
    'OpenRouter': 'https://openrouter.ai/openrouter/free',
}


def show_prices(parent, tr):
    dialog = tk.Toplevel(parent, padx=14, pady=12)
    dialog.title(tr('API 요금표', 'API pricing'))
    dialog.transient(parent)
    ttk.Label(dialog, text=tr('텍스트 100만 토큰당 표준 요금 (USD) · 입력 10만 토큰 이하',
                              'Standard text rates in USD per 1M tokens · up to 100K input tokens'),
              wraplength=470).pack(anchor='w')
    frame = ttk.Frame(dialog)
    frame.pack(fill='both', expand=True, pady=8)
    table = ttk.Treeview(frame, columns=('model', 'input', 'output'), show='headings', height=10)
    scroll = ttk.Scrollbar(frame, orient='vertical', command=table.yview)
    table.configure(yscrollcommand=scroll.set)
    for key, label, width in [('model', tr('모델', 'Model'), 230),
                              ('input', tr('입력', 'Input'), 95), ('output', tr('출력', 'Output'), 95)]:
        table.heading(key, text=label)
        table.column(key, width=width, anchor='w' if key == 'model' else 'center')
    flash = (0.75, 3.75) if date.today() < date(2027, 1, 1) else (1.50, 7.50)
    for name, price_in, price_out in (
        ('Claude Sonnet 5.5', 2, 10), ('Claude Opus 5.5', 4, 20),
        ('Claude Haiku 5.5', .10, .50), ('Claude Opus 4.7', 5, 25),
        ('Claude Sonnet 4.6', 3, 15), ('Claude Haiku 4.5', 1, 5),
        ('GPT-6.1 Terra', 1, 5), ('GPT-6 Luna', .10, .50),
        ('GPT-6.2 Sol', 2, 10), ('GPT-6.3 Astra', 8, 40),
        ('GPT-5.2', 1.75, 14), ('GPT-4o', 2.50, 10),
        ('Gemini 4 Hydrogen', 1.50, 7.50), ('Gemini 4 Neon', 3, 15),
        ('Gemini 4 Carbon', 4, 20), ('Gemini 3.8 / 3.6 Flash', *flash),
        ('Gemini 3.5 Flash-Lite', .30, 2.50), ('Gemini 3.1 Pro Preview', 2, 12),
        ('OpenRouter · free', 0, 0),
    ):
        table.insert('', 'end', values=(name, f'${price_in:.2f}', f'${price_out:.2f}'))
    scroll.pack(side='right', fill='y')
    table.pack(side='left', expand=True, fill='both')
    ttk.Label(dialog, text=tr(
        '2026-12-15 기준 참고용입니다. 논문 길이와 응답량, 재시도에 따라 비용이 달라집니다. '
        '무료 모델도 분당·일일 한도가 있습니다. 최신 조건은 공식 요금표를 확인하세요.',
        'Reference rates as of 2026-12-15. Costs depend on paper length, output and retries. '
        'Free models also have rate limits. Check the official pages for current terms.'),
        wraplength=470, foreground='#505962').pack(anchor='w')
    links = ttk.Frame(dialog)
    links.pack(fill='x', pady=(10, 0))
    for name, url in LINKS.items():
        ttk.Button(links, text=name, command=lambda target=url: webbrowser.open(target)).pack(
            side='left', expand=True, fill='x', padx=2)
    dialog.bind('<Escape>', lambda _: dialog.destroy())
