"""Main application window for Research Starter Kit."""
from __future__ import annotations

import os
import threading
import tkinter as tk
from copy import deepcopy
from pathlib import Path
from queue import Empty, SimpleQueue
from tkinter import messagebox, ttk

from analyzer.api_client import APIClient
from analyzer.processor import AnalysisPipeline
from backend.failures import failure_reason
from backend.handbook import build_handbook
from backend.gemini_limits import report_progress
from backend.handbook.word import BOOK_TITLE, TITLES
from config import load_config, resolve_model, save_config
from gui.messages import reason_text
from gui.pricing import cost_notice, show_prices
from gui.widgets import APISelector, FolderSelector, ProgressSection, ProjectSelectorDialog


class HypothesisMakerApp:
    def __init__(self):
        self._cfg = load_config()
        last = Path(self._cfg.get('last_output') or Path.home())
        if last.suffix.lower() == '.docx':
            last = last.parent
        self._cfg['last_output'] = str(last)
        self._stage0_result = None
        self._stage0_sources = ()
        self._scan_model = None
        self._counts = (0, 0)
        self._recount_id = None
        self._job = None
        self._manifest = {}
        self._output_dir = None
        self._events = SimpleQueue()
        self._running = False

        root = self._root = tk.Tk()
        root.title('Research Starter Kit')
        root.geometry(f'{min(740, root.winfo_screenwidth())}x{min(840, root.winfo_screenheight()-100)}')
        root.minsize(490, 400)
        root.protocol('WM_DELETE_WINDOW', self._on_close)
        root.bind('<Destroy>', self._cancel_count)
        self._language = tk.StringVar(value='en' if self._cfg.get('language') == 'en' else 'ko')
        self._level = tk.StringVar(value='beginner')
        self._profile = {key: tk.StringVar() for key in (
            'assigned_project', 'lab_name', 'major', 'experience', 'known_skills', 'goal')}
        self._assigned_var = self._profile['assigned_project']
        self._review_name = tk.StringVar()
        self._review_field = tk.StringVar()
        self._review_stars = tk.IntVar(value=0)
        style = ttk.Style(root)
        style.configure('.', font=('Malgun Gothic', 10), foreground='#1e2a35')
        style.configure('TLabelframe.Label', font=('Malgun Gothic', 10, 'bold'))
        style.configure('Treeview', rowheight=max(24, round(root.winfo_fpixels('16p'))))
        canvas = self._main_canvas = tk.Canvas(root, highlightthickness=0)
        scrollbar = ttk.Scrollbar(root, orient='vertical', command=canvas.yview)
        self._scroll_frame = ttk.Frame(canvas)
        self._scroll_frame.bind('<Configure>', lambda _: canvas.configure(scrollregion=canvas.bbox('all')))
        win = canvas.create_window((0, 0), window=self._scroll_frame, anchor='nw')
        canvas.configure(yscrollcommand=scrollbar.set)
        canvas.bind('<Configure>', lambda e: canvas.itemconfig(win, width=e.width))
        scrollbar.pack(side='right', fill='y')
        canvas.pack(side='left', fill='both', expand=True)
        root.bind('<MouseWheel>', self._on_mousewheel)
        self._build_ui()

    def _t(self, ko, en):
        return en if self._language.get() == 'en' else ko

    def _switch_language(self):
        prof = self._prof_text.get('1.0', 'end-1c')
        review = self._review_comment.get('1.0', 'end-1c')
        self._remember_settings()
        for child in self._scroll_frame.winfo_children():
            child.destroy()
        self._build_ui()
        self._prof_text.insert('1.0', prof)
        self._review_comment.insert('1.0', review)
        self._main_canvas.yview_moveto(0)

    @staticmethod
    def _note(parent, text, color='#505962'):
        note = ttk.Label(parent, text=text, foreground=color, justify='left', wraplength=440)
        note.pack(fill='x', pady=2)
        note.bind('<Configure>', lambda e: note.configure(wraplength=max(160, e.width-4)))
        return note

    @staticmethod
    def _entry(parent, label, variable):
        row = ttk.Frame(parent)
        row.pack(fill='x', pady=2)
        ttk.Label(row, text=label, width=18).pack(side='left')
        ttk.Entry(row, textvariable=variable).pack(side='left', fill='x', expand=True)
        return row

    def _build_ui(self):
        f, tr = self._scroll_frame, self._t
        pad = {'padx': 14, 'pady': 4, 'fill': 'x'}
        title = ttk.Frame(f)
        title.pack(**pad)
        heading = ttk.Frame(title)
        heading.pack(fill='x', pady=(10, 2))
        ttk.Label(heading, text='Research Starter Kit', font=('Segoe UI', 15, 'bold')).pack(side='left')
        self._lang_buttons = []
        for label, code in [('English', 'en'), ('한국어', 'ko')]:
            button = ttk.Radiobutton(heading, text=label, value=code, variable=self._language,
                                     command=self._switch_language)
            button.pack(side='right', padx=3)
            self._lang_buttons.append(button)
        self._note(title, tr('신입 대학원생을 위한 연구실 입문 가이드',
                             'A Personalized Research Onboarding Guide for New Graduate Students'))
        self._note(title, tr('선배에게 물어보기엔 너무 애매하고,\n혼자하기엔 너무 막막한 것들을 위하여',
                             'For questions that feel too small to ask a senior student,\n'
                             'and too big to tackle alone.'), '#285d71')
        self._api_sel = APISelector(f, self._cfg, tr, self._show_prices)
        self._api_sel.pack(**pad)
        self._folder_sel = FolderSelector(f, tr('연구실 논문 폴더 (PDF)', 'Lab papers (PDF folder)'),
                                          'last_folder', self._cfg, tr)
        self._folder_sel.pack(**pad)
        self._ref_sel = FolderSelector(f, tr('외부 추천 논문 폴더 (PDF, 선택)', 'External reading (optional PDF folder)'),
                                       'last_ref_folder', self._cfg, tr)
        self._ref_sel.pack(**pad)
        self._note(self._ref_sel, tr('외부 논문은 연구실 방법과 장비 집계에서 제외합니다.',
                                     'External papers do not count toward the lab’s methods or equipment.'))
        profile = ttk.LabelFrame(f, text=tr('맞춤 설정 (모두 선택)', 'Personalize your guide (all optional)'),
                                 padding=10)
        profile.pack(**pad)
        for key, ko, en in [('beginner', '입문자 · 쉬운 설명과 선수 개념부터', 'Beginner · Start with the basics'),
                            ('intermediate', '기초 전공자 · 논문과 데이터 해석부터',
                             'Some background · Read papers and data first'),
                            ('advanced', '연구 경험자 · 익숙한 방법과의 차이부터',
                             'Experienced · Compare methods and fields first')]:
            ttk.Radiobutton(profile, text=tr(ko, en), value=key, variable=self._level).pack(anchor='w')
        self._entry(profile, tr('배정 프로젝트', 'Assigned project'), self._assigned_var)
        scan = ttk.Frame(profile)
        scan.pack(fill='x', pady=(4, 0))
        self._stage0_btn = ttk.Button(scan, text=tr('프로젝트 자동 탐색', 'Find projects'), command=self._run_stage0)
        self._stage0_btn.pack(side='left')
        self._select_proj_btn = ttk.Button(scan, text=tr('목록에서 선택', 'Choose from list'),
                                           command=self._open_project_selector)
        self._select_proj_btn.pack(side='left', padx=4)
        self._project_label = self._note(profile, '')
        self._refresh_projects()
        for selector in (self._folder_sel, self._ref_sel):
            selector._path_var.trace_add('write', self._folders_changed)
        for key, ko, en in [('lab_name', '연구실 이름', 'Lab name'), ('major', '전공', 'Major'),
                            ('experience', '연구 경험', 'Experience'), ('known_skills', '이미 아는 기술', 'Known skills'),
                            ('goal', '학습 목표', 'Learning goal')]:
            self._entry(profile, tr(ko, en), self._profile[key])
        ttk.Label(profile, text=tr('지도교수 지시사항', 'Supervisor’s instructions')).pack(anchor='w', pady=(3, 0))
        self._prof_text = tk.Text(profile, height=2, wrap='word', font=('Malgun Gothic', 10), relief='solid', bd=1)
        self._prof_text.pack(fill='x', pady=3)

        self._out_sel = FolderSelector(f, tr('저장할 폴더', 'Save to folder'), 'last_output', self._cfg, tr)
        self._out_sel.pack(**pad)
        self._note(self._out_sel, tr('새 하위 폴더에 ‘우리 연구실 사용설명서.docx’ 파일 하나를 저장합니다.',
                                     'Your Lab Handbook.docx is saved as a single document in a new subfolder.'))
        review = ttk.LabelFrame(f, text=tr('리뷰 (선택)', 'Review (optional)'), padding=10)
        review.pack(**pad)
        self._note(review, tr('입력한 리뷰는 내 사용설명서에만 담습니다.', 'Your review appears only in your handbook.'))
        self._entry(review, tr('이름', 'Name'), self._review_name)
        self._entry(review, tr('연구 분야', 'Research field'), self._review_field)
        rating = ttk.Frame(review)
        rating.pack(fill='x', pady=4)
        ttk.Label(rating, text=tr('리뷰 별점', 'Rating')).pack(side='left', padx=(0, 10))
        for i in range(6):
            ttk.Radiobutton(rating, text=str(i) if i else tr('없음', 'None'), variable=self._review_stars,
                            value=i).pack(side='left', padx=3)
        ttk.Label(review, text=tr('한줄평', 'Comment')).pack(anchor='w')
        self._review_comment = tk.Text(review, height=2, font=('Malgun Gothic', 10), relief='solid', bd=1)
        self._review_comment.pack(fill='x', pady=3)

        run = ttk.Frame(f)
        run.pack(**pad)
        self._cost_label = self._note(run, '')
        self._api_sel._model_var.trace_add('write', self._refresh_estimate)
        self._schedule_count()
        self._analyze_btn = ttk.Button(run, text=tr('우리 연구실 사용설명서 만들기', 'Create Your Lab Handbook'),
                                       command=self._run_analysis)
        self._analyze_btn.pack(fill='x', pady=5)
        self._progress = ProgressSection(f, tr)
        self._progress.pack(**pad)
        self._out_frame = ttk.LabelFrame(f, text=tr('우리 연구실 사용설명서', 'Your Lab Handbook'), padding=10)
        self._out_frame.pack(**pad)
        self._render_results()
        ttk.Label(f, text='Made by @hellomymouse  ·  kby930@gmail.com', foreground='#68768a').pack(pady=10)

    def _selected_model(self):
        return resolve_model(self._api_sel.provider, self._api_sel.model)

    def _refresh_estimate(self, *_):
        self._cost_label.config(text=cost_notice(self._t, self._selected_model(), *self._counts, self._scan_model))

    def _show_prices(self):
        self._paper_paths(warn=False)
        show_prices(self._root, self._t, self._selected_model(), *self._counts, self._scan_model)

    def _folders_changed(self, *_):
        self._reset_projects()
        self._schedule_count()

    def _cancel_count(self, event=None):
        if self._recount_id is not None and (event is None or event.widget is self._root):
            self._root.after_cancel(self._recount_id)
            self._recount_id = None

    def _schedule_count(self):
        self._cancel_count()
        folders = self._folder_sel.path, self._ref_sel.path
        self._counts = (0, 0)
        self._refresh_estimate()
        if not folders[0]:
            return
        results = SimpleQueue()
        find_papers = self._find_papers

        def count():
            lab, refs = find_papers(*folders)
            results.put((len(lab), len(refs)))

        def poll():
            try:
                self._counts = results.get_nowait()
            except Empty:
                self._recount_id = self._root.after(100, poll)
                return
            self._recount_id = None
            self._refresh_estimate()

        def start():
            threading.Thread(target=count, daemon=True).start()
            poll()

        self._recount_id = self._root.after(450, start)

    @staticmethod
    def _get_pdf_paths(folder):
        if not folder or not os.path.isdir(folder):
            return []
        found = {}
        for parent, _, files in os.walk(folder):
            for filename in files:
                if filename.lower().endswith('.pdf'):
                    path = os.path.join(parent, filename)
                    found.setdefault(os.path.normcase(os.path.realpath(path)), path)
        return sorted(found.values())

    @classmethod
    def _find_papers(cls, folder, ref_folder):
        references = cls._get_pdf_paths(ref_folder)
        excluded = {os.path.normcase(os.path.realpath(path)) for path in references}
        lab = [path for path in cls._get_pdf_paths(folder)
               if os.path.normcase(os.path.realpath(path)) not in excluded]
        return lab, references

    def _paper_paths(self, warn=True):
        self._cancel_count()
        lab, references = self._find_papers(self._folder_sel.path, self._ref_sel.path)
        self._counts = (len(lab), len(references))
        self._refresh_estimate()
        if not lab and warn:
            messagebox.showwarning('PDF', self._t('외부 추천 논문을 제외한 연구실 논문 PDF가 없습니다.',
                                                 'No lab PDFs remain after excluding external papers.'))
        return lab, references

    @staticmethod
    def _sources(paths):
        sources = []
        for path in paths:
            try:
                item = os.stat(path)
                sources.append((path, item.st_size, item.st_mtime_ns))
            except OSError:
                sources.append((path, None, None))
        return tuple(sources)

    def _make_api_client(self):
        if not self._api_sel.api_key:
            messagebox.showwarning('API', self._t('API 키를 입력하세요.', 'Enter an API key.'))
            return None
        try:
            return APIClient(self._api_sel.provider, self._api_sel.api_key, self._api_sel.model)
        except Exception:
            messagebox.showerror('API', self._t('API 제공사와 설치된 패키지를 확인하세요.',
                                               'Check your API provider and installed packages.'))
            return None

    def _on_mousewheel(self, event):
        if isinstance(event.widget, tk.Text) and event.widget.yview() != (0.0, 1.0):
            return
        self._main_canvas.yview_scroll(int(-event.delta / 120), 'units')

    def _scroll_to(self, widget):
        self._root.update_idletasks()
        offset = widget.winfo_rooty() - self._scroll_frame.winfo_rooty()
        self._main_canvas.yview_moveto(offset / max(1, self._scroll_frame.winfo_height()))

    def _set_running(self, running):
        self._running = running
        for button in [self._stage0_btn, self._analyze_btn, *self._lang_buttons]:
            button.config(state='disabled' if running else 'normal')
        self._refresh_projects()
        self._render_results()

    def _run_task(self, task, done):
        self._set_running(True)
        self._progress.reset()
        self._scroll_to(self._progress)

        def worker():
            try:
                self._events.put(('done', task()))
            except Exception as exc:
                self._events.put(('error', failure_reason(exc)))

        def poll():
            try:
                while True:
                    event, data = self._events.get_nowait()
                    if event == 'progress':
                        self._progress.update(*data)
                    elif event == 'publish':
                        self._publish(*data)
                    else:
                        self._set_running(False)
                        if event == 'done':
                            done(data)
                        else:
                            self._on_error(data)
                        return
            except Empty:
                self._root.after(50, poll)

        threading.Thread(target=worker, daemon=True).start()
        self._root.after(50, poll)

    def _progress_event(self, message, percent):
        self._events.put(('progress', (message, percent)))

    def _reset_projects(self, *_):
        self._stage0_result = None
        self._stage0_sources = ()
        self._scan_model = None
        self._refresh_projects()

    def _refresh_projects(self):
        count = len((self._stage0_result or {}).get('projects', []))
        self._select_proj_btn.config(state='normal' if count and not self._running else 'disabled')
        self._project_label.config(text=(
            self._t(f'연구 주제 {count}개를 찾았습니다.', f'Found {count} research topics.') if count else
            self._t('제목과 초록에서 연구 주제를 찾습니다. API 요금이 발생할 수 있습니다.',
                    'Find research topics in titles and abstracts. API charges may apply.')))

    def _run_stage0(self):
        paths, _ = self._paper_paths()
        if not paths:
            return
        client = self._make_api_client()
        model = self._selected_model()
        prompt = cost_notice(self._t, model, *self._counts, model)
        prompt += '\n\n' + self._t('지금은 프로젝트만 탐색합니다. 계속할까요?',
                                  'This step only finds projects. Continue?')
        if client is None or not messagebox.askyesno('API', prompt):
            return
        self._reset_projects()
        sources = self._sources(paths)
        language = self._language.get()
        def task():
            pipeline = AnalysisPipeline(client, self._progress_event)
            result = pipeline.run_stage0(paths, language=language)
            return result, pipeline.warnings

        def done(response):
            result, warnings = response
            if self._sources(self._paper_paths()[0]) != sources:
                return
            projects = result.get('projects') if isinstance(result, dict) else None
            if not isinstance(projects, list) or not projects or not all(
                    isinstance(p, dict) and isinstance(p.get('name'), str) for p in projects):
                self._on_error('json_parse_failure')
                return
            self._stage0_result = {'projects': projects}
            self._stage0_sources = sources
            self._scan_model = model
            self._refresh_estimate()
            self._refresh_projects()
            for warning in warnings:
                self._progress.update(self._warning_text(warning), 90)
            self._progress.update(self._project_label.cget('text'), 100)
            self._scroll_to(self._stage0_btn)

        self._run_task(task, done)

    def _open_project_selector(self):
        if self._stage0_result:
            dialog = ProjectSelectorDialog(self._root, self._stage0_result['projects'], self._t)
            self._root.wait_window(dialog)
            if dialog.result is not None:
                self._assigned_var.set(dialog.result)

    def _options(self, lab_sources):
        options = {key: value.get().strip() for key, value in self._profile.items()}
        options.update(language=self._language.get(), student_level=self._level.get(),
                       professor_instructions=self._prof_text.get('1.0', 'end').strip(),
                       stage0_result=self._stage0_result if lab_sources == self._stage0_sources else None)
        review = {
            'name': self._review_name.get().strip(), 'field': self._review_field.get().strip(),
            'stars': self._review_stars.get(), 'comment': self._review_comment.get('1.0', 'end').strip(),
        }
        if any(review.values()):
            options['review'] = {key: value for key, value in review.items() if value}
        return options

    def _run_analysis(self):
        lab, refs = self._paper_paths()
        if not lab:
            return
        sources = (self._sources(lab), self._sources(refs))
        options = self._options(sources[0])
        previous = self._job
        same_input = (previous and previous['sources'] == sources and
                      all(previous['options'].get(k) == v for k, v in options.items() if k != 'review'))
        job = {'lab': lab, 'refs': refs, 'sources': sources, 'options': options,
               'scan_model': self._scan_model if options['stage0_result'] else None,
               'cache': previous['cache'] if same_input else {}}
        self._launch_build(job, self._needs_api() if same_input else True)

    def _needs_api(self):
        items = [*self._manifest.get('files', []), *self._manifest.get('chapters', [])]
        return (not self._manifest or self._manifest.get('needs_api')
                or (self._job and self._job['cache'].get('analysis_complete') is False)
                or any(item.get('needs_api') for item in items))

    def _retry(self):
        if self._job:
            self._launch_build(self._job, self._needs_api())

    def _new_folder(self, language):
        parent = self._out_sel.path
        if not parent:
            self._out_sel._browse()
            parent = self._out_sel.path
        if not parent:
            return None
        title = BOOK_TITLE[language == 'en']
        index = 1
        while True:
            target = Path(parent).expanduser() / (title if index == 1 else f'{title} ({index})')
            try:
                target.mkdir(parents=True, exist_ok=False)
                return target.resolve()
            except FileExistsError:
                index += 1
            except (OSError, ValueError):
                messagebox.showerror(self._t('저장 오류', 'Save error'),
                                     self._t('저장할 폴더 경로와 쓰기 권한을 확인하세요.',
                                             'Check your destination folder and write permissions.'))
                return None

    def _launch_build(self, job, needs_api):
        tr = self._t
        client = None
        if needs_api:
            client = self._make_api_client()
            if client is None:
                return
            lab, refs = len(job['lab']), len(job['refs'])
            prompt = cost_notice(tr, self._selected_model(), lab, refs, job['scan_model'])
            if job['cache']:
                prompt += '\n' + tr('저장된 분석은 재사용하고 실패한 항목만 다시 요청합니다.',
                                    'Only failed requests will be retried. Existing analysis is reused.')
            if not messagebox.askyesno(tr('분석 시작', 'Start analysis'), prompt):
                return
        output = self._new_folder(job['options']['language'])
        if output is None:
            return
        if not self._job or self._job['cache'] is not job['cache']:
            self._manifest = {}
            self._output_dir = None
        self._job = job
        self._remember_settings()
        save_config(self._cfg)

        def task():
            def publish(manifest):
                self._events.put(('publish', (deepcopy(manifest), output)))
            progress = report_progress(client, self._progress_event, job['options']['language'])
            return build_handbook(client, job['lab'], job['refs'], job['options'], output,
                                  progress, job['cache'], publish)

        def done(manifest):
            self._publish(manifest, output)
            if manifest['files'][0]['status'] != 'ready':
                message = tr('Word 사용설명서 저장 실패', 'Could not save the Word handbook')
            elif (manifest.get('needs_api') or any(item['status'] == 'failed' for item in manifest['chapters'])
                  or any(w.get('reason') == 'pdf_unreadable' for w in manifest.get('warnings', []))):
                message = tr('부분 결과를 저장했습니다. 아래에서 빠진 내용을 확인하세요.',
                             'Partial handbook saved. See the missing items below.')
            else:
                message = tr('Word 사용설명서 저장 완료', 'Word handbook saved')
            self._progress.update(message, 100)
            self._scroll_to(self._out_frame)

        self._run_task(task, done)

    def _publish(self, manifest, output):
        self._manifest = manifest
        self._output_dir = output
        self._render_results()

    def _render_results(self):
        tr = self._t
        frame = self._out_frame
        for widget in frame.winfo_children():
            widget.destroy()
        self._open_btn = self._retry_btn = None
        self._chapter_labels = {}
        if not self._manifest:
            self._note(frame, tr('여기에서 사용설명서를 열고 분석 항목별 진행 상황을 확인할 수 있습니다.',
                                 'Open your handbook here and check the analysis status by topic.'))
            if self._job and not self._running:
                self._retry_button()
            return
        document = self._manifest['files'][0]
        chapters = self._manifest['chapters']
        titles = TITLES[self._language.get() == 'en']
        failed = [item['id'] for item in chapters if item['status'] == 'failed']
        ready = {item['id'] for item in chapters if item['status'] == 'ready'}
        available = document['status'] == 'ready'
        missing_background = any(w.get('stage') == 'foundations' for w in self._manifest.get('warnings', []))
        if available and '02' in ready and not missing_background:
            guide = tr('서론에서는 연구실의 핵심 질문과 그 질문이 중요한 이유를 소개합니다. ‘배경지식과 용어’에서는 연구진이 각 개념을 어떻게 정의하거나 측정했는지 먼저 짚고, 그 의미를 예와 함께 풀이합니다.',
                       'The introduction explains what the lab studies and why it matters. The Concepts and Terms chapter shows how researchers define or measure each concept, then illustrates its meaning with examples.')
            if '00' in ready:
                guide += tr(' 본문의 [1] 같은 번호는 맨 뒤 ‘참고 문헌’과 연결됩니다.',
                            ' Numbers such as [1] point to the references at the end.')
            self._note(frame, guide, '#285d71')
        row = ttk.Frame(frame)
        row.pack(fill='x', pady=(6, 4))
        self._open_btn = ttk.Button(row, text=tr('사용설명서 열기', 'Open handbook'),
                                    command=lambda: self._open_file(document['filename']),
                                    state='normal' if available else 'disabled')
        self._open_btn.pack(side='right')
        self._note(row, document['filename'], '#1b3341')
        if document['status'] == 'failed':
            self._note(frame, reason_text(document.get('error'), tr), '#9c472b')
        elif available and failed:
            missing = ', '.join(titles[int(code)] for code in failed)
            self._note(frame, tr(f'완성된 내용은 지금 읽을 수 있습니다. 빠진 항목은 {missing}입니다.',
                                 f'You can read the completed sections now. Retry {missing} to finish the handbook.'),
                       '#9c472b')
        for item in chapters:
            code, status = item['id'], item['status']
            state = {'ready': tr('완료', 'Ready'), 'pending': tr('준비 중', 'Pending'),
                     'failed': tr('실패', 'Failed')}[status]
            if missing_background and code == '02' and status == 'ready':
                state = tr('기초 개념 보완 필요', 'Background incomplete')
            title = titles[int(code)]
            self._chapter_labels[code] = self._note(frame, f'{title}  ·  {state}',
                                                    '#9c472b' if status == 'failed' else '#285d71')
            if status == 'failed':
                self._note(frame, reason_text(item.get('error'), tr), '#9c472b')
        for warning in self._manifest.get('warnings', []):
            self._note(frame, self._warning_text(warning), '#9c472b')
        self._note(frame, str(self._output_dir))
        ttk.Button(frame, text=tr('저장 폴더 열기', 'Open folder'),
                   command=self._open_file).pack(anchor='w', pady=4)
        if (failed or not available or self._needs_api()) and not self._running:
            self._retry_button()

    def _warning_text(self, warning):
        number = warning.get('paper')
        section = {'overview': 1, 'concepts': 2, 'foundations': 2, 'methods': 3,
                   'reading': 4, 'practice': 4}.get(warning.get('stage'))
        label = f'[{number}]' if isinstance(number, int) else ''
        if not label and section is not None:
            label = TITLES[self._language.get() == 'en'][section]
        if warning.get('stage') == 'foundations':
            label += self._t(' · 선수 개념과 결과 해석', ' · Prerequisites and interpretation')
        return (label + ' · ' if label else '') + reason_text(warning.get('reason'), self._t)

    def _retry_button(self):
        tr = self._t
        self._note(self._out_frame, tr('기존 폴더를 보존하고 새 폴더에 다시 저장합니다.',
                                       'Retries save to a new folder and preserve the previous handbook.'))
        label = tr('실패한 항목 재시도', 'Retry failed items') if self._needs_api() else tr(
            '사용설명서 다시 만들기 · API 요금 없음', 'Rebuild handbook · No API charge')
        self._retry_btn = ttk.Button(self._out_frame, text=label, command=self._retry)
        self._retry_btn.pack(anchor='w', pady=4)

    def _file_path(self, name):
        path = (self._output_dir / name).resolve()
        if (path.parent != self._output_dir or path.name != name or path.suffix.lower() != '.docx'
                or not path.is_file()):
            raise FileNotFoundError
        return path

    def _open_file(self, name=None):
        try:
            os.startfile(self._file_path(name) if name else self._output_dir)
        except (OSError, AttributeError, ValueError):
            messagebox.showerror(self._t('열기 실패', 'Open failed'),
                                 self._t('파일 위치와 Word 연결 프로그램을 확인하세요.',
                                         'Check the file location and your default Word application.'))

    def _on_error(self, code):
        msg = reason_text(code, self._t)
        if code == 'pdf_unreadable':
            msg = self._t('읽을 수 있는 연구실 논문이 없습니다. ', 'No readable lab papers. ') + msg
        self._progress.update(msg, 0)
        messagebox.showerror(self._t('오류 발생', 'Error'), msg)

    def _remember_settings(self):
        self._cfg['language'] = self._language.get()
        self._api_sel.save_to_cfg(self._cfg)
        for folder in (self._folder_sel, self._ref_sel, self._out_sel):
            folder.save_to_cfg(self._cfg)

    def _on_close(self):
        if self._running and not messagebox.askyesno(
            self._t('작업 중', 'Job running'),
            self._t('진행 중인 작업이 중단됩니다. 종료할까요?', 'This will interrupt the current job. Close?')
        ):
            return
        self._remember_settings()
        save_config(self._cfg)
        self._root.destroy()

    def run(self):
        self._root.mainloop()
