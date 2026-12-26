import sys
import tempfile
import unittest
from pathlib import Path

import pymupdf

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from parser.pdf_reader import extract_paper_evidence, extract_title_abstract, verified_quotes
from parser.section_splitter import get_key_sections, page_excerpts, split_sections


class PaperEvidenceTests(unittest.TestCase):
    def read_pdf(self, pages):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'source.pdf'
            with pymupdf.open() as doc:
                for text in pages:
                    page = doc.new_page()
                    if text:
                        page.insert_text((36, 36), text, fontsize=9)
                doc.save(path)
            return extract_paper_evidence(str(path))

    def test_page_numbers_include_empty_pages_and_correct_model_errors(self):
        first = 'All colors were sorted into three groups.'
        second = 'The blue group contained the most squares.'
        text, evidence = self.read_pdf([
            'Methods\n' + first, '', 'Results\n' + second.replace('contained ', 'contained\n')
        ])
        self.assertIn('[PDF p. 3]', text)
        self.assertNotIn('[PDF p. 2]', text)
        candidates = [
            {'page': 1, 'quote': 'The red group contained the most squares.'},
            {'page': 2, 'quote': second},
            {'page': 3, 'quote': second},
            {'page': 1, 'quote': first},
        ]
        self.assertEqual(verified_quotes(evidence, candidates), [
            {'page': 3, 'quote': second}, {'page': 1, 'quote': first},
        ])

    def test_fallback_only_uses_an_actual_sentence_from_a_single_page(self):
        result = 'One square was included twice in the count.'
        _, evidence = self.read_pdf(['Methods\nThe count of squares', 'was recorded here.\nResults\n' + result])
        for invalid in (None, [42, {}, {'quote': 1}], [
            {'quote': 'The count of squares was recorded here.', 'page': 1}
        ]):
            self.assertEqual(verified_quotes(evidence, invalid), [{'page': 2, 'quote': result}])
        self.assertEqual(self.read_pdf(['', '']), ('', []))
        self.assertEqual(verified_quotes([], [{'page': 2, 'quote': result}]), [])

    def test_long_sections_share_the_limit_and_include_both_ends(self):
        headings = ['1. Introduction', 'Materials and methods', 'Results', 'Discussion', '한계점', '결론']
        pages = [f'{heading}\nStart{i} ' + str(i) * 12000 + f' End{i}' for i, heading in enumerate(headings)]
        pages.append('References\nSmall section.')
        text, evidence = page_excerpts(pages)
        self.assertLessEqual(len(text), 24000)
        self.assertGreater(len(text), 23900)
        self.assertIn('Small section.', text)
        for i in range(len(headings)):
            self.assertIn(f'Start{i}', text)
            self.assertIn(f'End{i}', text)
            selected = sum(len(s) for number, _, s in evidence if number == i + 1)
            self.assertTrue(3800 < selected < 4050)
        self.assertLessEqual(len(get_key_sections(split_sections('\n'.join(pages)))), 24000)

    def test_columns_keep_reading_order_and_cannot_form_a_quote(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'two-columns.pdf'
            with pymupdf.open() as doc:
                page = doc.new_page()
                page.insert_text((36, 36), 'Methods\nMeasurements were recorded', fontsize=9)
                page.insert_text((315, 36), 'Results\nThe red tiles had longer edges.', fontsize=9)
                page.insert_text((36, 130), 'The last left column line', fontsize=9)
                page.insert_text((315, 130), 'belongs to a separate paragraph.', fontsize=9)
                doc.save(path)
            text, evidence = extract_paper_evidence(str(path))
        self.assertLess(text.index('last left'), text.index('[RESULTS]'))
        mixed = 'The last left column line belongs to a separate paragraph.'
        self.assertFalse(any(mixed in part for _, _, part in evidence))
        self.assertEqual(verified_quotes(evidence, [dict(page=1, quote=mixed)]), [
            dict(page=1, quote='The red tiles had longer edges.')
        ])

    def test_subheadings_abbreviations_and_partial_candidates(self):
        result = 'We found a small difference (Supplementary Figs. 6a, 12b).'
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'heading.pdf'
            with pymupdf.open() as doc:
                page = doc.new_page()
                page.insert_text((36, 36), 'Results\nComparison of two sets', fontname='hebo', fontsize=9)
                page.insert_text((36, 60), result, fontsize=9)
                doc.save(path)
            _, evidence = extract_paper_evidence(str(path))
        for quote in [result, 'We found a small difference', 'We found a small difference (Supplementary Figs.',
                      'Comparison of two sets ' + result]:
            self.assertEqual(verified_quotes(evidence, [dict(page=1, quote=quote)]),
                             [dict(page=1, quote=result)])

    def test_article_title_keeps_wrapped_lines_and_excludes_issue_header(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'journal.pdf'
            with pymupdf.open() as doc:
                page = doc.new_page()
                page.insert_text((36, 36), 'Journal of Example Studies (2013) 15, 34-39', fontsize=9)
                page.insert_text((36, 75), 'Research article', fontsize=10)
                page.insert_text((36, 108), 'How to measure\nsmall statistical differences', fontsize=18)
                page.insert_text((36, 175), 'Abstract\nWe compared the two data series.\nIntroduction', fontsize=9)
                doc.save(path)
            article = extract_title_abstract(path)
        self.assertEqual(article['title'], 'How to measure small statistical differences')
        self.assertEqual(article['abstract'], 'We compared the two data series.')

    def test_no_fallback_from_fragments_controls_or_references(self):
        bad = ['evidence truncated at the start.', 'The last phrase is clipped',
               'The ratio was \x01 times higher.', 'A result was reported (Fig.']
        evidence = [(1, 'results', part) for part in bad]
        evidence.append((2, 'references', 'Jones and colleagues examined this finding.'))
        self.assertEqual(verified_quotes(evidence, [dict(quote=part) for _, _, part in evidence]), [])
        fallback = '두 그룹에서 관찰한 길이는 서로 다른 분포를 나타냈다.'
        self.assertEqual(verified_quotes(evidence + [(3, '결과', fallback)], []),
                         [dict(page=3, quote=fallback)])

    def test_continuation_before_next_heading_and_no_cross_gap_quote(self):
        text, evidence = page_excerpts(['2.1 Results\nFirst line', 'Second line\nDiscussion\nLast line'])
        self.assertIn((2, 'results', 'Second line'), evidence)
        self.assertIn('Last line', text)
        text, evidence = page_excerpts(['A' * 15000 + 'B' * 15000])
        self.assertIn('[…]', text)
        self.assertEqual(verified_quotes(evidence, [{'quote': 'A' * 15 + 'B' * 15, 'page': 1}]), [])

    def test_long_untitled_pdf_keeps_early_and_late_pages(self):
        text, _ = self.read_pdf([f'Page{i}\n' + (('square ' * 11 + '\n') * 45) for i in range(15)])
        self.assertGreater(len(text), 23000)
        self.assertLessEqual(len(text), 24000)
        for page in range(1, 16):
            self.assertIn(f'[PDF p. {page}]', text)
