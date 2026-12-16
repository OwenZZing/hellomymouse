import json
import tkinter as tk
import webbrowser
from datetime import date
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path
from tkinter import ttk


LINKS = {
    'Claude': 'https://platform.claude.com/docs/en/about-claude/pricing',
    'OpenAI': 'https://developers.openai.com/api/docs/pricing',
    'Gemini': 'https://ai.google.dev/gemini-api/docs/pricing',
    'OpenRouter': 'https://openrouter.ai/openrouter/free',
}

COST_PATH = Path(__file__).resolve().parents[1] / 'frontend/app/tools/hypothesis-maker/report-costs.json'
try:
    COSTS = json.loads(COST_PATH.read_text(encoding='utf-8'), parse_float=Decimal)
except (OSError, ValueError):
    COSTS = {}


def _rates(model, on):
    rates = COSTS.get('rates', {}).get(model)
    for change in COSTS.get('changes', []):
        if change['from'] <= on.isoformat():
            rates = change['rates'].get(model, rates)
    return rates


def estimate(model, lab, refs=0, scan_model=None, on=None):
    on = on or date.today()
    rates = _rates(model, on)
    scan = _rates(scan_model, on) if scan_model else (0, 0)
    if not rates or not scan or not lab:
        return None
    tokens = COSTS['tokens']
    guide = tokens['handbook']
    bounds = []
    for offset, depth in ((0, 1), (2, 4)):
        batches = 2 * ((lab * depth + 3) // 4)
        total = Decimal(0)
        for side in (0, 1):
            i = offset + side
            volume = (guide['fixed'][i] + guide['paper'][i] * (lab + refs)
                      + guide['lab'][i] * lab + guide['batch'][i] * batches)
            total += rates[side] * volume + scan[side] * (tokens['scan'][i] + tokens['scanLab'][i] * lab)
        bounds.append(total / 1_000_000)
    return tuple(bounds)


def _money(tr, amount):
    won = (amount * COSTS['krwPerUsd']).quantize(Decimal('1'), rounding=ROUND_HALF_UP)
    precision = Decimal('0.001') if 0 < amount < Decimal('0.01') else Decimal('0.01')
    dollars = amount.quantize(precision, rounding=ROUND_HALF_UP)
    return tr(f'{won:,}원', f'${dollars:,}')


def price_range(tr, bounds):
    if bounds is None:
        return tr('예상 금액 없음', 'Estimate unavailable')
    low, high = (_money(tr, amount) for amount in bounds)
    return low if low == high else tr(f'{low}~{high}', f'{low}–{high}')


def examples(tr, model):
    return [(tr(f'{n}편', f'{n} paper' if n == 1 else f'{n} papers'), price_range(tr, estimate(model, n)))
            for n in (1, 5, 10)]


def cost_notice(tr, model, lab, refs, scan_model=None):
    rates = _rates(model, date.today())
    if lab:
        amount = price_range(tr, estimate(model, lab, refs, scan_model))
        basis = tr(f'연구실 {lab}편 + 외부 {refs}편', f'{lab} lab + {refs} external')
        if scan_model:
            basis += tr(', 자동 탐색 1회 포함', ', including one project scan')
            if scan_model != model:
                basis += f' / {scan_model}'
        else:
            basis += tr(', 자동 탐색 제외', ', excluding project discovery')
        lines = [tr(f'보고서 한 권 예상 총비용  {amount}', f'Estimated total per handbook  {amount}'),
                 f'{model}  ({basis})']
    else:
        lines = [tr('보고서 한 권 예상 비용 (연구실 논문만, 자동 탐색 제외)',
                    'Estimated cost per handbook (lab papers only, no project scan)'),
                 model, '    '.join(f'{n}  {price}' for n, price in examples(tr, model))]
    if not rates:
        lines.append(tr('이 모델의 비용은 제공사 공식 요금표에서 확인하세요.',
                        'Check the provider’s pricing page for this model.'))
    elif not any(rates):
        lines.append(tr('무료 모델도 API 키가 필요하며 분당·일일 사용 한도가 있습니다.',
                        'Free models require an API key and have per-minute and daily limits.'))
    else:
        lines.append(tr('논문 길이, 응답량, 추론과 재시도에 따라 이 범위를 벗어날 수 있습니다.',
                        'Paper length, output, reasoning and retries can put actual charges outside this range.'))
    if COSTS and (any(rates or []) or scan_model and any(_rates(scan_model, date.today()) or [])):
        lines.append(tr(f"예시 환율은 1달러당 {COSTS['krwPerUsd']:,}원입니다. Word 변환은 무료입니다.",
                        'Estimates are in USD. Word conversion is free.'))
    else:
        lines.append(tr('Word 변환은 무료입니다.', 'Word conversion is free.'))
    return '\n'.join(lines)


def show_prices(parent, tr, model, lab, refs, scan_model=None):
    dialog = tk.Toplevel(parent, padx=14, pady=12)
    dialog.title(tr('보고서 한 권 예상 비용', 'Estimated cost per handbook'))
    dialog.transient(parent)
    ttk.Label(dialog, text=cost_notice(tr, model, lab, refs, scan_model),
              wraplength=480, justify='left', foreground='#285d71').pack(anchor='w')
    if lab:
        ttk.Label(dialog, text=tr('연구실 논문만 분석할 때 (자동 탐색 제외)',
                                  'Lab papers only, without project discovery')).pack(anchor='w', pady=(12, 3))
        table = ttk.Treeview(dialog, columns=('papers', 'price'), show='headings', height=3)
        table.heading('papers', text=tr('논문 수', 'Papers'))
        table.heading('price', text=tr('보고서 한 권', 'One handbook'))
        for key in ('papers', 'price'):
            table.column(key, anchor='center', width=210)
        for row in examples(tr, model):
            table.insert('', 'end', values=row)
        table.pack(fill='x')
    if COSTS:
        ttk.Label(dialog, text=tr(f"{COSTS['asOf']} 기준, 논문당 영문 원문 6,000~24,000자를 발췌한 예시입니다. "
                                  "최신 요금은 제공사에서 확인하세요.",
                                  f"Examples as of {COSTS['asOf']} assume 6,000–24,000 characters of English "
                                  "text per paper. Check current provider rates."),
                  wraplength=480, foreground='#505962').pack(anchor='w', pady=(12, 0))
    links = ttk.Frame(dialog)
    links.pack(fill='x', pady=(8, 0))
    for name, url in LINKS.items():
        ttk.Button(links, text=name, command=lambda target=url: webbrowser.open(target)).pack(
            side='left', expand=True, fill='x', padx=2)
    dialog.bind('<Escape>', lambda _: dialog.destroy())
