import tkinter as tk
import unittest
from unittest.mock import Mock, patch

from gui.app import HypothesisMakerApp


class StarterKitTests(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch('gui.app.load_config', return_value={
            'last_folder': 'lab', 'last_ref_folder': 'lab/ref',
        }))
        self.enterContext(patch('gui.app.save_config'))
        self.enterContext(patch('gui.app._log'))
        self.enterContext(patch('gui.widgets.get_api_key', return_value=''))
        self.enterContext(patch('gui.app.messagebox.askyesno', return_value=True))
        self.enterContext(patch('gui.app.messagebox.showinfo'))
        self.errors = self.enterContext(patch('gui.app.messagebox.showerror'))
        self.enterContext(patch('gui.app.messagebox.showwarning'))
        self.pipeline = self.enterContext(patch('gui.app.AnalysisPipeline')).return_value
        try:
            self.app = HypothesisMakerApp()
        except tk.TclError as exc:
            if 'display' in str(exc).lower():
                self.skipTest(str(exc))
            raise
        self.app._root.withdraw()
        self.addCleanup(self.app._root.destroy)
        self.app._make_api_client = Mock()
        self.app._get_pdf_paths = {'lab': ['one.pdf', 'ref.pdf'], 'lab/ref': ['ref.pdf']}.__getitem__
        self.report = {'hypotheses': [{'id': i} for i in range(1, 8)]}
        self.pipeline.run_full_analysis.return_value = self.report

    def _finish_task(self):
        root = self.app._root
        timeout = root.after(4000, root.quit)

        def check():
            if self.app._analyze_btn.instate(['disabled']):
                root.after(20, check)
            else:
                root.quit()

        root.after(20, check)
        root.mainloop()
        root.after_cancel(timeout)
        self.assertTrue(self.app._analyze_btn.instate(['!disabled']))

    def test_analysis_excludes_nested_references_and_enables_report(self):
        self.assertIn('Research Starter Kit', self.app._root.title())
        self.app._analyze_btn.invoke()
        self._finish_task()
        self.pipeline.run_full_analysis.assert_called_once_with(['one.pdf'], ['ref.pdf'], '', '')
        self.assertEqual(self.app._report_data, self.report)
        self.assertTrue(self.app._gen_btn.instate(['!disabled']))

    def test_analysis_error_allows_retry_with_project_details(self):
        self.app._assigned_var.set('Project')
        self.app._prof_text.insert('1.0', 'Notes')
        self.pipeline.run_full_analysis.side_effect = [RuntimeError('try again'), self.report]
        self.app._analyze_btn.invoke()
        self._finish_task()
        self.errors.assert_called_once_with('오류 발생', 'try again')
        self.assertTrue(self.app._gen_btn.instate(['disabled']))
        self.assertIsNone(self.app._report_data)
        self.app._analyze_btn.invoke()
        self._finish_task()
        self.pipeline.run_full_analysis.assert_called_with(['one.pdf'], ['ref.pdf'], 'Project', 'Notes')
        self.assertEqual(self.app._report_data, self.report)
        self.assertTrue(self.app._gen_btn.instate(['!disabled']))
