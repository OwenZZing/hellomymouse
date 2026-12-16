import json
import tkinter as tk
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import Mock, patch
from zipfile import ZipFile

import pymupdf
from docx import Document

from analyzer.processor import AnalysisPipeline
from backend import handbook
from gui.app import HypothesisMakerApp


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
        progress('Preparing files', 85)
        cache['analysis_complete'] = not self.needs_api
        manifest = {'files': [], 'zip': {'filename': 'book.zip', 'status': 'pending'},
                    'warnings': [{'stage': 'paper', 'reason': 'partial_excerpt', 'paper': 1}]}
        for i in range(5):
            code = f'{i:02}'
            filename = code + '_test.docx'
            failed = self.fail == code
            if not failed:
                (output / filename).write_bytes(code.encode())
            manifest['files'].append({'filename': filename, 'id': code,
                                      'status': 'failed' if failed else 'ready',
                                      'error': 'render_failed' if failed else '',
                                      'needs_api': failed and self.needs_api})
            publish(manifest)
        if self.fail == 'zip':
            manifest['zip'].update(status='failed', error='zip_failed', needs_api=False)
        else:
            with ZipFile(output / 'book.zip', 'w') as archive:
                for item in manifest['files']:
                    if item['status'] == 'ready':
                        archive.write(output / item['filename'], item['filename'])
            manifest['zip'].update(status='ready', needs_api=False)
        return manifest

    def _finish_task(self):
        root = self.app._root
        timeout = root.after(4500, root.quit)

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
        self.assertEqual(len(self.app._open_buttons), 5)
        self.assertTrue(self.app._zip_btn.instate(['!disabled']))
        self.assertIsNone(self.app._retry_btn)
        self.pipeline.run_full_analysis.assert_not_called()
        self.assertNotIn('review', self.save.call_args.args[0])
        saved = self.base / 'saved.zip'
        with patch('gui.app.filedialog.asksaveasfilename', return_value=str(saved)) as dialog:
            self.app._zip_btn.invoke()
            self.assertTrue(dialog.call_args.kwargs['confirmoverwrite'])
        self.assertEqual(saved.read_bytes(), (output / 'book.zip').read_bytes())
        with patch('gui.app.os.startfile', create=True) as start:
            self.app._open_buttons['00'].invoke()
            start.assert_called_once_with(output / '00_test.docx')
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
        self.assertEqual(pricing.title(), 'API pricing')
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
        self.app._ref_sel._path_var.set('')
        self.assertTrue(self.app._select_proj_btn.instate(['disabled']))

    def test_partial_result_retry_without_api_and_no_overwrite(self):
        old = self.base / '우리 연구실 사용설명서' / '00_test.docx'
        old.parent.mkdir()
        old.write_bytes(b'edited')
        self.fail = '03'
        self._run()
        partial = self.app._output_dir
        self.assertEqual(old.read_bytes(), b'edited')
        self.assertTrue(self.app._open_buttons['03'].instate(['disabled']))
        self.assertTrue(self.app._open_buttons['04'].instate(['!disabled']))
        with ZipFile(partial / 'book.zip') as archive:
            self.assertEqual(len(archive.namelist()), 4)
        self.fail = None
        self.app._retry_btn.invoke()
        self._finish_task()
        self.app._make_api_client.assert_called_once()
        self.assertIsNone(self.build.call_args.args[0])
        self.assertIs(self.build.call_args_list[0].args[6], self.build.call_args_list[1].args[6])
        self.assertNotEqual(self.app._output_dir, partial)
        self.assertEqual(len(list(partial.glob('*.docx'))), 4)
        self.assertEqual(len(list(self.app._output_dir.glob('*.docx'))), 5)
        self.assertIsNone(self.app._retry_btn)

    def test_zip_retry_and_review_edit_reuse_cache(self):
        self.fail = 'zip'
        self._run()
        self.assertTrue(self.app._zip_btn.instate(['disabled']))
        self.assertTrue(all(b.instate(['!disabled']) for b in self.app._open_buttons.values()))
        self.fail = None
        self.app._retry_btn.invoke()
        self._finish_task()
        self.assertTrue(self.app._zip_btn.instate(['!disabled']))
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

    def test_pending_paper_retry_with_all_documents_ready(self):
        self.needs_api = True
        self._run()
        self.assertTrue(all(b.instate(['!disabled']) for b in self.app._open_buttons.values()))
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
                return json.dumps(dict(intro='We study graphs.', questions=['Which proof should I read?']))
            if stage == 'HB:practice':
                return json.dumps(dict(exercises=[dict(
                    paper='P01', title='Trace a path', purpose='Read a graph', prerequisite='Vertices',
                    tools='Pencil', minutes=5, task='Trace a path', check='Is it simple?')]))
            return json.dumps({'projects': [{'name': 'Graphs', 'related_papers': ['one.PDF']}]})

        self.app._make_api_client.return_value.call.side_effect = respond
        self.build.side_effect = handbook.build_handbook
        self.app._lang_buttons[0].invoke()
        with patch('gui.app.AnalysisPipeline', AnalysisPipeline):
            self.app._stage0_btn.invoke()
            self._finish_task()
        self.errors.assert_not_called()
        self.assertEqual(self.app._stage0_result['projects'][0]['name'], 'Graphs')
        render = handbook.render_volume

        def fail_third(number, *args):
            if number == '03':
                raise PermissionError
            return render(number, *args)

        with patch.object(handbook, 'render_volume', side_effect=fail_third):
            self._run()
        self.errors.assert_not_called()
        self.assertEqual(calls.count('HB:paper'), 2)
        self.assertEqual(len(calls), 5)
        self.assertEqual(len(list(self.app._output_dir.glob('*.docx'))), 4)
        self.app._retry_btn.invoke()
        self._finish_task()
        self.assertEqual(len(calls), 5)
        self.assertIsNone(self.app._retry_btn)
        folder = self.app._output_dir
        with ZipFile(folder / 'Your Lab Handbook.zip') as archive:
            self.assertEqual(len(archive.namelist()), 5)
            for name in archive.namelist():
                self.assertEqual((folder / name).read_bytes(), archive.read(name))
                self.assertTrue(Document(folder / name).paragraphs)
