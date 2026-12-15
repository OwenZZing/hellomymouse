import tkinter as tk
from tkinter import messagebox, ttk
from tkinter.scrolledtext import ScrolledText

from backend.starter_kit import validate_reflection


def study_text(study):
    lines = ['연구실 소개', study['lab_overview'], '', '배경지식', study['background'], '', '논문 원문']
    for paper in study['papers']:
        source = '추천 논문' if paper['is_reference'] else '연구실 논문'
        lines.extend(['', f"[{paper['source_id']} · {source}] {paper['title']}", paper['filename']])
        if not paper['quotes']:
            lines.append('확인할 수 있는 인용문이 없습니다.')
        for quote in paper['quotes']:
            lines.append(f"PDF {quote['page']}쪽  “{quote['quote']}”")
    return '\n'.join(lines)


def _readonly(parent, content):
    box = ScrolledText(parent, width=1, height=10, wrap='word', padx=6, pady=6,
                       font=('Malgun Gothic', 10), relief='solid', borderwidth=1)
    box.insert('1.0', content)
    box.configure(state='disabled')
    box.pack(fill='x', pady=(4, 8))


def _answer(parent, label, height):
    ttk.Label(parent, text=label).pack(anchor='w')
    box = tk.Text(parent, height=height, width=1, wrap='word', font=('Malgun Gothic', 10),
                  padx=4, pady=2, relief='solid', borderwidth=1, undo=True)
    box.pack(fill='x', pady=(2, 6))
    box.bind('<Tab>', lambda e: e.widget.tk_focusNext().focus_set() or 'break')
    box.bind('<Shift-Tab>', lambda e: e.widget.tk_focusPrev().focus_set() or 'break')
    return box


class IndependentStudy(ttk.LabelFrame):
    def __init__(self, parent, context, submit_feedback, reveal):
        super().__init__(parent, text='독립적 사고 모드', padding=10)
        self.context = context
        self._submit_feedback = submit_feedback
        self._phase = 'write'
        _readonly(self, study_text(context['study']))
        ttk.Label(self, text='논문에서 찾은 서로 다른 한계점 3개를 적어 보세요.',
                  wraplength=400).pack(anchor='w', pady=(0, 4))
        self.limitations = [_answer(self, f'한계점 {n} (최대 2,000자)', 2) for n in range(1, 4)]
        self.hypothesis = _answer(self, '내 가설 (최대 4,000자)', 3)
        ttk.Label(self, text='피드백을 요청하면 입력한 내용이 선택한 AI 제공사로 전송됩니다.',
                  wraplength=400, foreground='#505050').pack(anchor='w', pady=(0, 4))
        self._submit = ttk.Button(self, text='내 가설에 AI 피드백 받기', command=self._validate)
        self._submit.pack(fill='x')
        self.feedback_frame = ttk.Frame(self)
        self._reveal = ttk.Button(self, text='AI 가설 7개 공개하기', command=reveal, state='disabled')

    def _validate(self):
        limitations = [box.get('1.0', 'end-1c').strip() for box in self.limitations]
        hypothesis = self.hypothesis.get('1.0', 'end-1c').strip()
        try:
            validate_reflection(limitations, hypothesis)
        except ValueError:
            messagebox.showwarning('입력 확인', '서로 다른 한계점 3개(각 2,000자 이내)와 '
                                    '내 가설(4,000자 이내)을 모두 입력하세요.')
        else:
            self._submit_feedback(limitations, hypothesis)

    def set_busy(self, busy):
        if self._phase == 'write':
            state = 'disabled' if busy else 'normal'
            for box in [*self.limitations, self.hypothesis]:
                box.configure(state=state)
            self._submit.configure(state=state, text='처리 중…' if busy else '내 가설에 AI 피드백 받기')
        elif self._phase == 'feedback':
            self._reveal.configure(state='disabled' if busy else 'normal',
                                   text='처리 중…' if busy else 'AI 가설 7개 공개하기')

    def show_feedback(self, feedback):
        self._phase = 'feedback'
        self._submit.pack_forget()
        self.feedback_frame.pack(fill='x')
        ttk.Label(self.feedback_frame, text='AI 피드백', font=('Malgun Gothic', 10, 'bold')).pack(anchor='w')
        _readonly(self.feedback_frame, feedback)
        ttk.Label(self.feedback_frame, wraplength=400, foreground='#505050',
                  text='여기서 마쳐도 됩니다. 아래 버튼을 누르면 AI 가설 7개를 생성해 '
                       'Word 보고서에 담습니다. API 요금이 발생할 수 있습니다.').pack(anchor='w')
        self._reveal.pack(fill='x', pady=(6, 0))

    def complete(self):
        self._phase = 'done'
        self._reveal.configure(text='AI 가설 7개 생성 완료', state='disabled')
