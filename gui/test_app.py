import json
import tkinter as tk
import unittest
from datetime import date
from decimal import Decimal
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import Mock, patch

import pymupdf
from docx import Document

from analyzer.api_client import APIClient
from analyzer.processor import AnalysisPipeline
from backend import handbook
from backend.config import MODEL_OPTIONS
from gui.app import HypothesisMakerApp
from gui.pricing import cost_notice, estimate, examples, price_range


class DesktopModelTests(unittest.TestCase):
    @patch.object(APIClient, '_init_gemini')
    def test_flash_lite_and_saved_gemini_requests(self, _init):
        for selected in ('', 'gemini-helium', 'gemini-4-hydrogen'):
            client = APIClient('gemini', 'test', selected)
            client._client = Mock()
            client._safety_settings = []
            generate = client._client.models.generate_content
            generate.return_value = Mock(text='OK', candidates=[Mock(finish_reason='STOP')])
            self.assertEqual(client.call('test'), 'OK')
            request = generate.call_args.kwargs
            self.assertEqual(request['model'], selected or 'gemini-3.5-flash-lite')
            if selected != 'gemini-helium':
                self.assertNotIn('thinking_config', request['config'])
            else:
                self.assertEqual(request['config']['thinking_config'], {'thinking_level': 'LOW'})


class ReportCostTests(unittest.TestCase):
    def test_desktop_budget_counts_lab_batches_and_optional_scan_once(self):
        rates = {'test': [1, 5], 'free': [0, 0]}
        tokens = {
            'preflight': [999, 999, 999, 999],
            'scan': [300, 100, 520, 240],
            'scanLab': [120, 45, 360, 85],
            'handbook': {'fixed': [900, 300, 3500, 2100], 'paper': [2250, 310, 9250, 2000],
                         'lab': [180, 280, 2550, 4300], 'batch': [315, 10, 680, 30]},
        }
        with patch('gui.pricing.COSTS', {'rates': rates, 'tokens': tokens}):
            self.assertEqual(estimate('test', 1), (Decimal('0.00851'), Decimal('0.05896')))
            self.assertEqual(estimate('test', 5, 2), (Decimal('0.03836'), Decimal('0.2773')))
            self.assertEqual(estimate('test', 5, 2, 'test'), (Decimal('0.040885'), Decimal('0.282945')))
            self.assertEqual(estimate('test', 5, 2, 'free'), estimate('test', 5, 2))
            self.assertEqual(estimate('free', 5, 2, 'test'), (Decimal('0.002525'), Decimal('0.005645')))
            self.assertIsNone(estimate('test', 0, 1))

    def test_price_dates_supported_models_and_usd_in_both_languages(self):
        for models in MODEL_OPTIONS.values():
            for model in models:
                self.assertIsNotNone(estimate(model, 1), model)
        first = estimate('gemini-3.8-flash', 5, on=date(2026, 12, 31))
        second = estimate('gemini-3.8-flash', 5, on=date(2027, 1, 1))
        self.assertEqual(second, tuple(2 * value for value in first))

        def ko(k, e):
            return k

        def en(k, e):
            return e

        for tr in (ko, en):
            self.assertEqual(price_range(tr, (Decimal('0.0125'),) * 2), '$0.01')
            self.assertEqual(price_range(tr, (Decimal('0.0045'), Decimal('0.125'))), '$0.005–$0.13')
            self.assertEqual(price_range(tr, (Decimal('0'),) * 2), '$0.00')
            self.assertIn('USD', cost_notice(tr, 'gpt-5.2', 1, 0))
        self.assertEqual(examples(en, 'openrouter/free'),
                         [('1 paper', '$0.00'), ('5 papers', '$0.00'), ('10 papers', '$0.00')])
        self.assertIn('API key', cost_notice(en, 'openrouter/free', 1, 0))
        self.assertIn('Estimate unavailable', cost_notice(en, 'custom-model', 1, 0))
        with patch('gui.pricing.COSTS', {}):
            self.assertIn('공식 요금표', cost_notice(ko, 'gpt-5.2', 1, 0))


class StarterKitTests(unittest.TestCase):
    def setUp(self):
        self.base = Path(self.enterContext(TemporaryDirectory()))
        self.lab = self.base / 'lab[2]'
        self.ref = self.lab / 'ref'
        self.ref.mkdir(parents=True)
        self.lab_file, self.ref_file = self.lab / 'one.PDF', self.ref / 'extra.pdf'
        for item in (self.lab_file, self.ref_file):
            item.touch()
        self.enterContext(patch('gui.app.load_config', return_value={
            'last_folder': str(self.lab), 'last_ref_folder': str(self.ref),
            'last_output': str(self.base / 'legacy.docx'), 'roadmap': {'legacy': True},
            'api_provider': 'openai', 'model': 'gpt-5.2',
        }))
        self.save = self.enterContext(patch('gui.app.save_config'))
        self.enterContext(patch('gui.widgets.get_api_key', return_value=''))
        self.confirm = self.enterContext(patch('gui.app.messagebox.askyesno', return_value=True))
        self.errors = self.enterContext(patch('gui.app.messagebox.showerror'))
        self.warning = self.enterContext(patch('gui.app.messagebox.showwarning'))
        self.pipeline = self.enterContext(patch('gui.app.AnalysisPipeline')).return_value
        self.build = self.enterContext(patch('gui.app.build_handbook', side_effect=self._build))
        try:
            self.app = HypothesisMakerApp()
        except tk.TclError as exc:
            if 'display' in str(exc).lower():
                self.skipTest(str(exc))
            raise
        self.app._root.withdraw()
        self.addCleanup(self.app._root.destroy)
        self.app._make_api_client = Mock()
        self.fail = None
        self.needs_api = False

    def _build(self, client, lab, refs, options, output, progress, cache, publish):
        progress('Preparing chapters', 85)
        cache['analysis_complete'] = not self.needs_api
        filename = 'Your Lab Handbook.docx' if options['language'] == 'en' else '우리 연구실 사용설명서.docx'
        document = {'id': 'handbook', 'filename': filename, 'status': 'pending', 'error': '', 'needs_api': False}
        chapters = [{'id': code, 'status': 'pending', 'error': '', 'needs_api': False}
                    for code in ('02', '03', '01', '04', '00')]
        manifest = {'files': [document], 'chapters': chapters, 'needs_api': self.needs_api,
                    'warnings': [{'stage': 'paper', 'reason': 'partial_excerpt', 'paper': 1}]}
        for chapter in chapters:
            if self.fail == chapter['id']:
                chapter.update(status='failed', needs_api=self.needs_api,
                               error='json_parse_failure' if self.needs_api else 'render_failed')
            else:
                chapter.update(status='ready')
            publish(manifest)
        if self.fail == 'handbook':
            document.update(status='failed', error='render_failed')
        else:
            (output / filename).write_text(' '.join(c['id'] for c in chapters if c['status'] == 'ready'))
            document.update(status='ready')
        return manifest

    def _finish_task(self):
        root = self.app._root
        timeout = root.after(12000, root.quit)

        def check():
            if self.app._analyze_btn.instate(['disabled']):
                root.after(20, check)
            else:
                root.quit()

        root.after(20, check)
        root.mainloop()
        root.after_cancel(timeout)
        self.assertTrue(self.app._analyze_btn.instate(['!disabled']))

    def _run(self):
        self.app._analyze_btn.invoke()
        self._finish_task()

    def test_analysis_excludes_nested_references_and_enables_report(self):
        self.assertIn('Research Starter Kit', self.app._root.title())
        self._run()
        self.errors.assert_not_called()
        _, lab, refs, options, output, *_ = self.build.call_args.args
        self.assertEqual((lab, refs), ([str(self.lab_file)], [str(self.ref_file)]))
        self.assertEqual(options['language'], 'ko')
        self.assertEqual(options['student_level'], 'beginner')
        self.assertFalse(options['lab_name'])
        self.assertNotIn('roadmap', options)
        self.assertNotIn('review', options)
        self.assertEqual(output, self.base / '우리 연구실 사용설명서')
        book = output / '우리 연구실 사용설명서.docx'
        self.assertEqual(list(output.iterdir()), [book])
        self.assertTrue(self.app._open_btn.instate(['!disabled']))
        self.assertEqual(len(self.app._chapter_labels), 5)
        self.assertIsNone(self.app._retry_btn)
        self.pipeline.run_full_analysis.assert_not_called()
        self.assertNotIn('review', self.save.call_args.args[0])
        with patch('gui.app.os.startfile', create=True) as start:
            self.app._open_btn.invoke()
            start.assert_called_once_with(book)
            self.app._open_file('../legacy.docx')
            start.assert_called_once()

    def test_analysis_error_allows_retry_with_project_details(self):
        self.app._assigned_var.set('Project')
        self.app._prof_text.insert('1.0', 'Notes')
        self.build.side_effect = RuntimeError('invalid_api_key private_identifier')
        self._run()
        self.errors.assert_called_once()
        self.assertNotIn('private_identifier', str(self.errors.call_args))
        self.assertIsNotNone(self.app._retry_btn)
        self.build.side_effect = self._build
        self.app._retry_btn.invoke()
        self._finish_task()
        options = self.build.call_args.args[3]
        self.assertEqual(options['assigned_project'], 'Project')
        self.assertEqual(options['professor_instructions'], 'Notes')
        self.assertIs(self.build.call_args_list[0].args[6], self.build.call_args_list[1].args[6])

    def test_english_project_selection_review_and_prices(self):
        self.app._api_sel._key_var.set('in-memory-only')
        self.app._level.set('advanced')
        self.app._profile['major'].set('Physics')
        self.app._review_comment.insert('1.0', 'Great')
        self.app._review_stars.set(4)
        self.app._lang_buttons[0].invoke()
        self.assertEqual(self.app._api_sel.model, 'gpt-5.2')
        self.assertEqual(self.app._api_sel.api_key, 'in-memory-only')
        self.app._api_sel._prices.invoke()
        pricing = next(w for w in self.app._root.winfo_children() if isinstance(w, tk.Toplevel))
        self.assertEqual(pricing.title(), 'Estimated cost per handbook')
        self.assertIn('$0.03–$0.19', self.app._cost_label.cget('text'))
        self.assertIn('6,000–24,000', ' '.join(
            w.cget('text') for w in pricing.winfo_children() if 'text' in w.keys()))
        pricing.destroy()
        projects = [{'name': 'Optics'}]
        self.pipeline.run_stage0.return_value = {'lab_name_guess': 'Guessed lab', 'projects': projects}
        self.app._stage0_btn.invoke()
        self._finish_task()
        self.pipeline.run_stage0.assert_called_once_with([str(self.lab_file)], language='en')
        with patch('gui.app.ProjectSelectorDialog') as selector, patch.object(self.app._root, 'wait_window'):
            selector.return_value.result = 'Optics'
            self.app._select_proj_btn.invoke()
        self._run()
        self.assertIn('including one project scan', self.confirm.call_args.args[1])
        options, output = self.build.call_args.args[3:5]
        self.assertEqual(options['stage0_result'], {'projects': projects})
        self.assertEqual(options['assigned_project'], 'Optics')
        self.assertEqual(options['lab_name'], '')
        self.assertEqual(options['student_level'], 'advanced')
        self.assertEqual(options['language'], 'en')
        self.assertEqual(options['major'], 'Physics')
        self.assertEqual(options['review']['comment'], 'Great')
        self.assertEqual(options['review']['stars'], 4)
        self.assertEqual(output.name, 'Your Lab Handbook')
        self.assertEqual(list(output.iterdir()), [output / 'Your Lab Handbook.docx'])
        self.assertEqual(list(self.app._chapter_labels), ['02', '03', '01', '04', '00'])
        self.assertEqual(self.app._chapter_labels['02'].cget('text'), 'Concepts and Terms  ·  Ready')
        self.assertEqual(self.app._chapter_labels['00'].cget('text'), 'References  ·  Ready')
        self.assertTrue(self.app._warning_text({'stage': 'methods'}).startswith('Methods and Tools · '))
        self.assertTrue(self.app._warning_text({'stage': 'foundations'}).startswith('Concepts and Terms · '))
        self.assertTrue(self.app._warning_text({'stage': 'reading'}).startswith('Paper Reading Guide · '))
        self.app._ref_sel._path_var.set('')
        self.assertTrue(self.app._select_proj_btn.instate(['disabled']))

    def test_opening_title_and_failure_use_no_number_in_either_language(self):
        def visible_text():
            text = '\n'.join(str(w.cget('text')) for frame in (self.app._out_sel, self.app._out_frame)
                             for w in frame.winfo_children() if 'text' in w.keys())
            text = text.replace(str(self.app._output_dir), '')
            self.assertNotRegex(text, r'\b0[0-4]장|Chapter 0[0-4]|\bP01\b')
            return text

        self.fail = '00'
        self._run()
        self.assertIn('빠진 항목은 참고 문헌입니다.', visible_text())
        self.assertIn('연구실의 핵심 질문', visible_text())
        self.assertNotIn('맨 뒤 ‘참고 문헌’', visible_text())
        self.app._lang_buttons[0].invoke()
        self.assertIn('Retry References', visible_text())
        self.assertNotIn('references at the end', visible_text())
        self.fail = '02'
        self.app._retry_btn.invoke()
        self._finish_task()
        self.assertIn('Retry Concepts and Terms', visible_text())
        self.assertNotIn('The introduction explains', visible_text())
        self.fail = None
        self.app._retry_btn.invoke()
        self._finish_task()
        self.assertIn('The introduction explains', visible_text())
        self.assertIn('define or measure each concept', visible_text())
        self.assertIn('Paper Reading Guide  ·  Ready', visible_text())
        self.assertIn('[1] point to the references', visible_text())
        self.app._lang_buttons[1].invoke()
        self.assertIn('배경지식과 용어  ·  완료', visible_text())
        self.assertIn('연구실의 연구 흐름과 프로젝트  ·  완료', visible_text())
        self.assertIn('논문 읽기 길라잡이  ·  완료', visible_text())
        self.assertIn('정의하거나 측정', visible_text())
        self.assertIn('본문의 [1] 같은 번호', visible_text())
        self.assertIn('[1] · ', visible_text())
        self.app._make_api_client.assert_called_once()

    def test_korean_estimate_updates_for_selected_model_and_nested_external_folder(self):
        self.app._api_sel._prices.invoke()
        notice = self.app._cost_label.cget('text')
        self.assertIn('연구실 1편 + 외부 1편', notice)
        self.assertIn('$0.03–$0.19', notice)
        self.assertNotIn('환율', notice)
        self.assertNotRegex(notice, r'\d원')
        self.assertIn('Word 변환은 무료', notice)
        self.assertNotIn('토큰', notice)
        self.pipeline.run_stage0.return_value = {'projects': [{'name': '통계'}]}
        self.app._stage0_btn.invoke()
        self._finish_task()
        self.assertIn('$0.03–$0.20', self.confirm.call_args.args[1])
        self._run()
        self.assertIn('$0.03–$0.20', self.confirm.call_args.args[1])
        self.app._folder_sel._path_var.set('')
        self.app._api_sel._provider.set('openrouter')
        self.app._api_sel._on_provider_change()
        free = self.app._cost_label.cget('text')
        for item in ('1편', '5편', '10편', '$0.00', '한도', 'API 키'):
            self.assertIn(item, free)

    def test_background_estimate_refreshes_after_folder_edit_without_api(self):
        self.app._ref_sel._path_var.set('')
        root = self.app._root
        timeout = root.after(4000, root.quit)

        def check():
            if self.app._recount_id is None:
                root.quit()
            else:
                root.after(25, check)

        root.after(25, check)
        root.mainloop()
        root.after_cancel(timeout)
        self.assertIn('연구실 2편 + 외부 0편', self.app._cost_label.cget('text'))
        self.app._make_api_client.assert_not_called()
        self.warning.assert_not_called()

    def test_partial_result_retry_without_api_and_no_overwrite(self):
        old = self.base / '우리 연구실 사용설명서' / '우리 연구실 사용설명서.docx'
        old.parent.mkdir()
        old.write_bytes(b'edited')
        self.fail = '03'
        self._run()
        partial = self.app._output_dir / old.name
        self.assertEqual(old.read_bytes(), b'edited')
        self.assertTrue(self.app._open_btn.instate(['!disabled']))
        self.assertIn('실패', self.app._chapter_labels['03'].cget('text'))
        self.assertIn('완료', self.app._chapter_labels['04'].cget('text'))
        self.assertEqual(partial.read_text(), '02 01 04 00')
        self.fail = None
        self.app._retry_btn.invoke()
        self._finish_task()
        self.app._make_api_client.assert_called_once()
        self.assertIsNone(self.build.call_args.args[0])
        self.assertIs(self.build.call_args_list[0].args[6], self.build.call_args_list[1].args[6])
        complete = self.app._output_dir / old.name
        self.assertNotEqual(complete, partial)
        self.assertEqual(partial.read_text(), '02 01 04 00')
        self.assertEqual(complete.read_text(), '02 03 01 04 00')
        self.assertIn('완료', self.app._chapter_labels['03'].cget('text'))
        self.assertIsNone(self.app._retry_btn)

    def test_save_retry_and_review_edit_reuse_cache(self):
        self.fail = 'handbook'
        self._run()
        self.assertTrue(self.app._open_btn.instate(['disabled']))
        self.assertEqual(list(self.app._output_dir.iterdir()), [])
        self.fail = None
        self.app._retry_btn.invoke()
        self._finish_task()
        self.assertTrue(self.app._open_btn.instate(['!disabled']))
        self.app._review_name.set('Kim')
        self._run()
        self.app._make_api_client.assert_called_once()
        self.assertIsNone(self.build.call_args.args[0])
        self.assertEqual(self.build.call_args.args[3]['review']['name'], 'Kim')
        self.lab_file.write_bytes(b'changed')
        self._run()
        self.assertEqual(self.app._make_api_client.call_count, 2)
        self.assertIsNot(self.build.call_args_list[-2].args[6], self.build.call_args_list[-1].args[6])

    def test_cancel_or_no_lab_prevents_api_requests(self):
        self.confirm.return_value = False
        self.app._analyze_btn.invoke()
        self.app._stage0_btn.invoke()
        self.app._ref_sel._path_var.set(str(self.lab))
        self.app._analyze_btn.invoke()
        self.warning.assert_called_once()
        self.build.assert_not_called()
        self.pipeline.run_stage0.assert_not_called()

    def test_analysis_retry_asks_before_using_api(self):
        self.fail, self.needs_api = '01', True
        self._run()
        self.confirm.return_value = False
        self.app._retry_btn.invoke()
        self.build.assert_called_once()
        self.confirm.return_value = True
        self.fail, self.needs_api = None, False
        self.app._retry_btn.invoke()
        self._finish_task()
        self.assertIsNotNone(self.build.call_args.args[0])
        self.assertIsNone(self.app._retry_btn)

    def test_unreadable_lab_message(self):
        self.build.side_effect = RuntimeError('pdf_unreadable')
        self._run()
        self.assertIn('읽을 수 있는 연구실 논문이 없습니다', self.errors.call_args.args[1])

    def test_pending_paper_retry_with_all_chapters_ready(self):
        self.needs_api = True
        self._run()
        self.assertTrue(self.app._open_btn.instate(['!disabled']))
        self.assertIsNotNone(self.app._retry_btn)

    def test_real_pdf_to_word_and_render_only_retry(self):
        for path in (self.lab_file, self.ref_file):
            with pymupdf.open() as pdf:
                page = pdf.new_page()
                page.insert_text((50, 60), 'Exploring simple graphs\nPublished 2025\nAbstract\n'
                                 'We measure the distance between vertices in an unweighted graph.\n'
                                 'Results\nA tree has one simple path between any two vertices.')
                path.write_bytes(pdf.tobytes())
        calls = []

        def respond(prompt, system, **kwargs):
            stage = system.splitlines()[0]
            calls.append(stage)
            if stage == 'HB:paper':
                return json.dumps(dict(title='Exploring simple graphs', topic='Distance',
                                       question='How far apart are two vertices?', finding='A unique path.',
                                       why='Review simple paths.', ask='How are paths defined?',
                                       explain='Describe a simple path.', terms=[], methods=[], quotes=[]))
            if stage == 'HB:overview':
                return json.dumps(dict(intro='We study graphs.'))
            if stage == 'HB:foundations':
                return json.dumps(dict(items=[dict(
                    ko='정점', en='Vertex', definition='A point in a graph.',
                    easy='Each dot on a graph represents one object.', specialization=2)]))
            return json.dumps({'projects': [{'name': 'Graphs', 'related_papers': ['one.PDF']}]})

        self.app._make_api_client.return_value.call.side_effect = respond
        self.build.side_effect = handbook.build_handbook
        self.app._lang_buttons[0].invoke()
        with patch('gui.app.AnalysisPipeline', AnalysisPipeline):
            self.app._stage0_btn.invoke()
            self._finish_task()
        self.errors.assert_not_called()
        self.assertEqual(self.app._stage0_result['projects'][0]['name'], 'Graphs')
        render = handbook.render_chapter

        def fail_third(number, *args):
            if number == '03':
                raise PermissionError
            return render(number, *args)

        with patch.object(handbook, 'render_chapter', side_effect=fail_third):
            self._run()
        self.errors.assert_not_called()
        self.assertEqual(calls.count('HB:paper'), 2)
        self.assertEqual(calls.count('HB:foundations'), 1)
        self.assertNotIn('HB:practice', calls)
        self.assertEqual(len(calls), 5)
        partial = self.app._output_dir / 'Your Lab Handbook.docx'
        self.assertEqual(list(self.app._output_dir.iterdir()), [partial])
        self.assertIn('Failed', self.app._chapter_labels['03'].cget('text'))
        def headings(path):
            return [p.text for p in Document(path).paragraphs if p.style.name == 'Heading 1']

        self.assertNotIn(' · 00', self.app._progress._log.get('1.0', 'end'))
        self.assertEqual(headings(partial), ['Introduction', 'Concepts and Terms', 'Lab Research and Projects',
                                             'Paper Reading Guide', 'References'])
        self.app._retry_btn.invoke()
        self._finish_task()
        self.assertEqual(len(calls), 5)
        self.assertIsNone(self.app._retry_btn)
        self.assertTrue(all('Ready' in label.cget('text') for label in self.app._chapter_labels.values()))
        folder = self.app._output_dir
        book = folder / 'Your Lab Handbook.docx'
        self.assertEqual(list(folder.iterdir()), [book])
        self.assertEqual(headings(book), ['Introduction', 'Concepts and Terms', 'Methods and Tools',
                                          'Lab Research and Projects', 'Paper Reading Guide', 'References'])
        self.assertNotEqual(book, partial)
        with patch.object(handbook, 'validate_document', side_effect=OSError):
            self._run()
        self.assertTrue(self.app._open_btn.instate(['disabled']))
        self.assertEqual(list(self.app._output_dir.iterdir()), [])
        self.app._retry_btn.invoke()
        self._finish_task()
        self.assertEqual(headings(self.app._output_dir / book.name), headings(book))
        self.assertEqual(len(calls), 5)
