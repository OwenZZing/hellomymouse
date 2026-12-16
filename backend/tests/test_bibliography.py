import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from handbook.bibliography import metadata
from parser.section_splitter import page_excerpts


class BibliographyTests(unittest.TestCase):
    title = "Patterns of change in published observations"

    def read(self, *pages, year=""):
        excerpt, evidence = page_excerpts(list(pages))
        return metadata({"title": self.title, "year": year}, {"excerpt": excerpt, "evidence": evidence})

    def test_journal_year_precedes_online_date(self):
        citation = "Journal of Examples (2024) 30, 145–155"
        result = self.read(f"{citation}\n{self.title}\n"
                           "Sam J. Fleet1,2, Alex Park2\n"
                           f"{citation}; doi:10.1234/example.2023.15; published online 12 December 2023",
                           year="2023")
        self.assertEqual(result, {"journal": "Journal of Examples", "year": "2024",
                                  "author": "Fleet et al.", "doi": "10.1234/example.2023.15"})

    def test_dates_and_split_affiliations(self):
        result = self.read(f"{self.title}\nReceived: 12 March 2021\nAccepted: 5 May 2022\n"
                           "Chris Smith\n1,7, Jae-Min Song\n1,2,7\n"
                           "Journal of Studies| (2022) 8:423")
        self.assertEqual(result["author"], "Smith et al.")
        self.assertEqual(result["year"], "2022")
        self.assertEqual(result["journal"], "Journal of Studies")

    def test_article_summary_page_with_same_title(self):
        result = self.read(f"{self.title}\nJess Taylor1†, Pat Jones2\nTaylor et al., J. Stud. 8, e042 (2020)",
                           "Other papers\nDOI: 10.1234/unrelated",
                           f"{self.title}\nJess Taylor and Pat Jones\nDOI: 10.1234/correct")
        self.assertEqual(result["doi"], "10.1234/correct")
        self.assertEqual(result["journal"], "J. Stud.")
        self.assertEqual(result["author"], "Taylor et al.")

    def test_do_not_use_cited_works_or_unmarked_names_and_dates(self):
        result = self.read(f"{self.title}\nJess Taylor\nReceived 2017\n"
                           "See also https://doi.org/10.1234/cited\nReferences\n"
                           "DOI: 10.1234/other\nDavis et al., J. Stud. 8, e042 (2020)")
        self.assertEqual(result, dict.fromkeys(("author", "journal", "doi", "year"), ""))

    def test_conflicting_dois_and_missing_sources(self):
        self.assertEqual(self.read("DOI: 10.1234/one\nDOI: 10.1234/two")["doi"], "")
        self.assertEqual(metadata({"year": 2018}, {})["year"], "2018")
        self.assertEqual(metadata({"filename": "Brown 2019.pdf"}, {})["author"], "")
