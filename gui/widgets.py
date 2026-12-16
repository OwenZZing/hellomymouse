"""Custom tkinter widgets for Research Starter Kit."""
from __future__ import annotations
import tkinter as tk
from tkinter import ttk, filedialog
from config import DEFAULT_MODELS, MODEL_OPTIONS, get_api_key


class APISelector(ttk.LabelFrame):
    """API provider selection + key input."""

    def __init__(self, parent, cfg: dict, tr, show_prices, **kwargs):
        super().__init__(parent, text=tr('API 설정', 'API settings'), padding=10, **kwargs)

        self._cfg = cfg
        self._show_key = False

        # Provider radio buttons
        self._provider = tk.StringVar(value=cfg.get('api_provider', 'claude'))
        radio_frame = ttk.Frame(self)
        radio_frame.pack(fill='x', pady=(0, 6))
        for label, val in [('Claude', 'claude'), ('OpenAI', 'openai'),
                           ('Gemini', 'gemini'), ('OpenRouter', 'openrouter')]:
            ttk.Radiobutton(radio_frame, text=label, variable=self._provider,
                            value=val, command=self._on_provider_change).pack(side='left', padx=(0, 12))

        # API Key row
        key_frame = ttk.Frame(self)
        key_frame.pack(fill='x', pady=2)
        ttk.Label(key_frame, text=tr('API 키', 'API key'), width=10).pack(side='left')
        initial_key = cfg.get('api_key') or get_api_key(self._provider.get())
        self._key_var = tk.StringVar(value=initial_key)
        self._key_entry = ttk.Entry(key_frame, textvariable=self._key_var, show='●', width=36)
        self._key_entry.pack(side='left', fill='x', expand=True, padx=(0, 4))
        self._eye_btn = ttk.Checkbutton(key_frame, text=tr('표시', 'Show'), command=self._toggle_key_vis)
        self._eye_btn.pack(side='right')

        # Model row
        model_frame = ttk.Frame(self)
        model_frame.pack(fill='x', pady=2)
        ttk.Label(model_frame, text=tr('모델', 'Model'), width=10).pack(side='left')
        self._model_var = tk.StringVar(value=cfg.get('model', ''))
        self._model_combo = ttk.Combobox(model_frame, textvariable=self._model_var, width=34)
        self._prices = tk.Button(model_frame, text=tr('?  예상 비용', '?  Estimate'), fg='#68768a',
                                 relief='flat', cursor='hand2', command=show_prices)
        self._prices.pack(side='right', padx=(4, 0))
        self._model_combo.pack(side='left', fill='x', expand=True)
        self._model_combo['values'] = MODEL_OPTIONS.get(self.provider, [])
        if not self.model:
            self._model_var.set(DEFAULT_MODELS.get(self.provider, ''))

    def _toggle_key_vis(self):
        self._show_key = not self._show_key
        self._key_entry.config(show='' if self._show_key else '●')

    def _on_provider_change(self):
        provider = self._provider.get()
        options = MODEL_OPTIONS.get(provider, [])
        default = DEFAULT_MODELS.get(provider, '')
        self._model_combo['values'] = options
        # 현재 값이 목록에 없으면 기본값으로 초기화
        if self._model_var.get() not in options:
            self._model_var.set(default)
        # provider 전환 시 해당 provider 저장된 키를 로드 (빈 값이면 비워둠)
        if hasattr(self, '_key_var'):
            stored = get_api_key(provider)
            self._key_var.set(stored)

    @property
    def provider(self) -> str:
        return self._provider.get()

    @property
    def api_key(self) -> str:
        return self._key_var.get().strip()

    @property
    def model(self) -> str:
        return self._model_var.get().strip()

    def save_to_cfg(self, cfg: dict):
        cfg['api_provider'] = self.provider
        cfg['api_key'] = self.api_key
        cfg['model'] = self.model


class FolderSelector(ttk.LabelFrame):
    """Folder path selector with Browse button."""

    def __init__(self, parent, label: str, cfg_key: str, cfg: dict, tr, **kwargs):
        super().__init__(parent, text=label, padding=10, **kwargs)
        self._cfg_key = cfg_key
        self._cfg = cfg

        row = ttk.Frame(self)
        row.pack(fill='x')
        self._path_var = tk.StringVar(value=cfg.get(cfg_key, ''))
        ttk.Entry(row, textvariable=self._path_var).pack(side='left', fill='x', expand=True, padx=(0, 4))
        ttk.Button(row, text=tr('찾기', 'Browse'), command=self._browse).pack(side='left')

    def _browse(self):
        path = filedialog.askdirectory(initialdir=self._path_var.get() or '~')
        if path:
            self._path_var.set(path)

    @property
    def path(self) -> str:
        return self._path_var.get().strip()

    def save_to_cfg(self, cfg: dict):
        cfg[self._cfg_key] = self.path


class ProgressSection(ttk.LabelFrame):
    """Progress bar + scrollable log area."""

    def __init__(self, parent, tr, **kwargs):
        super().__init__(parent, text=tr('진행 상황', 'Activity'), padding=10, **kwargs)
        self._idle = tr('대기 중', 'Ready')

        self._pct_var = tk.IntVar(value=0)
        self._bar = ttk.Progressbar(self, variable=self._pct_var, maximum=100, length=400)
        self._bar.pack(fill='x', pady=(0, 4))

        self._pct_label = ttk.Label(self, text=self._idle, foreground='gray', wraplength=440)
        self._pct_label.pack(anchor='w')

        log_frame = ttk.Frame(self)
        log_frame.pack(fill='both', expand=True, pady=(4, 0))
        self._log = tk.Text(log_frame, height=3, state='disabled',
                            font=('Malgun Gothic', 9), bg='#1e1e1e', fg='#d4d4d4',
                            relief='flat', wrap='word')
        scrollbar = ttk.Scrollbar(log_frame, orient='vertical', command=self._log.yview)
        self._log.configure(yscrollcommand=scrollbar.set)
        self._log.pack(side='left', fill='both', expand=True)
        scrollbar.pack(side='right', fill='y')

    def update(self, message: str, percent: int):
        self._pct_var.set(percent)
        self._pct_label.config(text=f'{percent}%  {message}')
        self._log.config(state='normal')
        self._log.insert('end', f'{message}\n')
        self._log.see('end')
        self._log.config(state='disabled')

    def reset(self):
        self._pct_var.set(0)
        self._pct_label.config(text=self._idle)
        self._log.config(state='normal')
        self._log.delete('1.0', 'end')
        self._log.config(state='disabled')


class ProjectSelectorDialog(tk.Toplevel):
    """
    Shows detected projects as radio buttons.
    User selects their assigned project (or 'none').
    """

    def __init__(self, parent, projects: list[dict], tr):
        super().__init__(parent)
        self.title(tr('프로젝트 선택', 'Choose a project'))
        self.resizable(True, True)
        self.minsize(420, 300)
        self.grab_set()  # modal

        self.result: str | None = None
        self._custom_var = tk.StringVar()
        self._choice = tk.StringVar(value='__none__')

        # Header (fixed, outside scroll)
        ttk.Label(self, text=tr('논문에서 찾은 연구 주제', 'Research topics found in the papers'),
                  font=('Malgun Gothic', 10, 'bold'), padding=(10, 10, 10, 4)).pack(anchor='w')
        ttk.Label(self, text=tr('먼저 살펴볼 프로젝트를 선택하세요.', 'Choose a topic to explore first.'),
                  padding=(10, 0, 10, 6), foreground='gray').pack(anchor='w')
        btn_frame = ttk.Frame(self, padding=10)
        btn_frame.pack(side='bottom', fill='x')
        ttk.Button(btn_frame, text=tr('확인', 'Choose'), command=self._confirm).pack(side='right', padx=4)
        ttk.Button(btn_frame, text=tr('취소', 'Cancel'), command=self.destroy).pack(side='right')

        # Scrollable middle area
        canvas = tk.Canvas(self, highlightthickness=0)
        sb = ttk.Scrollbar(self, orient='vertical', command=canvas.yview)
        scroll_frame = ttk.Frame(canvas)
        scroll_frame.bind('<Configure>',
                          lambda e: canvas.configure(scrollregion=canvas.bbox('all')))
        win_id = canvas.create_window((0, 0), window=scroll_frame, anchor='nw')
        canvas.configure(yscrollcommand=sb.set)
        canvas.bind('<Configure>', lambda e: canvas.itemconfig(win_id, width=e.width))
        # Bind scroll only to this dialog's widgets — do NOT use bind_all
        _scroll = lambda e: canvas.yview_scroll(int(-1*(e.delta/120)), 'units')
        canvas.bind('<MouseWheel>', _scroll)
        scroll_frame.bind('<MouseWheel>', _scroll)
        self.bind('<MouseWheel>', _scroll)
        canvas.pack(side='left', fill='both', expand=True, padx=(14, 0), pady=4)
        sb.pack(side='right', fill='y')

        frame = scroll_frame

        # None option
        ttk.Radiobutton(frame, text=tr('배정 프로젝트 없음 · 전체 보기', 'No assignment · Explore all topics'),
                        variable=self._choice, value='__none__',
                        command=self._on_choice).pack(anchor='w', pady=3)
        ttk.Separator(frame, orient='horizontal').pack(fill='x', pady=6)

        for proj in projects:
            pid = str(proj.get('id', ''))
            pname = proj.get('name', f'Project {pid}')
            pdesc = proj.get('description', '')

            rb_frame = ttk.Frame(frame)
            rb_frame.pack(anchor='w', pady=2, fill='x')
            ttk.Radiobutton(rb_frame, text=f'  {pname}',
                            variable=self._choice, value=pname,
                            command=self._on_choice).pack(anchor='w')
            if pdesc:
                ttk.Label(rb_frame, text=f'     {pdesc}',
                          foreground='gray', font=('Malgun Gothic', 9),
                          wraplength=380).pack(anchor='w')

        ttk.Separator(frame, orient='horizontal').pack(fill='x', pady=6)

        # Custom input
        custom_frame = ttk.Frame(frame)
        custom_frame.pack(anchor='w', fill='x')
        ttk.Radiobutton(custom_frame, text=tr('직접 입력', 'Other'),
                        variable=self._choice, value='__custom__',
                        command=self._on_choice).pack(side='left')
        self._custom_entry = ttk.Entry(custom_frame, textvariable=self._custom_var, width=30)
        self._custom_entry.pack(side='left', padx=4, fill='x', expand=True)

        # Size: fit content but cap at 600×500
        self.update_idletasks()
        w = min(self.winfo_reqwidth() + 20, 600)
        h = min(self.winfo_reqheight() + 20, 500)
        x = parent.winfo_rootx() + 50
        y = parent.winfo_rooty() + 50
        self.geometry(f'{w}x{h}+{x}+{y}')

    def _on_choice(self):
        if self._choice.get() == '__custom__':
            self._custom_entry.focus()

    def _confirm(self):
        choice = self._choice.get()
        if choice == '__none__':
            self.result = ''
        elif choice == '__custom__':
            self.result = self._custom_var.get().strip()
        else:
            self.result = choice
        self.destroy()
