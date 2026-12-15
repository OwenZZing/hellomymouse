import tkinter as tk
import unittest
from unittest.mock import Mock, patch

from gui.app import HypothesisMakerApp
from gui.study import study_text


class StudyFlowTests(unittest.TestCase):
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
        self.warnings = self.enterContext(patch('gui.app.messagebox.showwarning'))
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
        self.study = {
            'lab_overview': 'Lab overview', 'background': 'Background',
            'papers': [{'source_id': 'P1', 'title': 'Paper', 'filename': 'one.pdf',
                        'is_reference': False, 'quotes': [{'page': 8, 'quote': 'Original excerpt.'}]}],
        }
        self.pipeline.run_independent.return_value = {'study': self.study}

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

    def test_regular_default_excludes_nested_references(self):
        self.assertIn('Research Starter Kit', self.app._root.title())
        self.app._analyze_btn.invoke()
        self._finish_task()
        self.pipeline.run_full_analysis.assert_called_once_with(['one.pdf'], ['ref.pdf'], '', '')
        self.pipeline.run_independent.assert_not_called()
        self.assertTrue(self.app._gen_btn.instate(['!disabled']))

    def test_feedback_then_optional_reveal_and_retries(self):
        self.app._mode_btn.invoke()
        self.app._analyze_btn.invoke()
        self._finish_task()
        pane = self.app._study
        self.assertIn('PDF 8쪽  “Original excerpt.”', study_text(self.study))
        self.assertTrue(self.app._gen_btn.instate(['disabled']))
        self.pipeline.run_full_analysis.assert_not_called()
        pane._submit.invoke()
        for box, value in zip(pane.limitations, ['one', 'two', ' ONE ']):
            box.insert('1.0', value)
        pane.hypothesis.insert('1.0', 'My hypothesis')
        pane._submit.invoke()
        self.assertEqual(self.warnings.call_count, 2)
        self.pipeline.give_feedback.assert_not_called()
        pane.limitations[2].delete('1.0', 'end')
        pane.limitations[2].insert('1.0', 'three')
        self.pipeline.give_feedback.side_effect = [RuntimeError('try again'), 'Feedback']
        pane._submit.invoke()
        self._finish_task()
        self.errors.assert_called_once_with('오류 발생', 'try again')
        self.assertTrue(pane._reveal.instate(['disabled']))
        self.assertEqual(pane.hypothesis.get('1.0', 'end-1c'), 'My hypothesis')
        pane._submit.invoke()
        self._finish_task()
        self.pipeline.give_feedback.assert_called_with(pane.context, ['one', 'two', 'three'], 'My hypothesis')
        self.pipeline.reveal_hypotheses.assert_not_called()
        self.assertTrue(self.app._gen_btn.instate(['disabled']))
        report = {'hypotheses': [{'id': i} for i in range(7)]}
        self.pipeline.reveal_hypotheses.side_effect = [RuntimeError('retry'), report]
        pane._reveal.invoke()
        self._finish_task()
        self.assertTrue(self.app._gen_btn.instate(['disabled']))
        pane._reveal.invoke()
        self._finish_task()
        self.assertEqual(self.app._report_data, report)
        self.assertTrue(self.app._gen_btn.instate(['!disabled']))
        self.assertTrue(pane._reveal.instate(['disabled']))
        self.pipeline.run_independent.assert_called_once()
