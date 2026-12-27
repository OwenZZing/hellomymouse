# Research Starter Kit

> A Personalized Research Onboarding Guide for New Graduate Students
> Made by @hellomymouse · kby930@gmail.com

For questions that feel too small to ask a senior student,<br>
and too big to tackle alone.

## Your Lab Handbook

`Your Lab Handbook.docx` connects the concepts in your lab’s papers to the questions the researchers asked, what they measured and how they interpreted the results. Each chapter starts on a new page.

| Chapter | Contents |
|---|---|
| Introduction | The lab’s main question, why it matters and how the researchers approached it. |
| Concepts and Terms | Each entry starts with how the papers define or measure a concept, then explains its meaning with examples. The handbook labels general background separately when the papers provide no direct evidence. |
| Statistical Results and Interpretation | This chapter appears only when the papers involve statistical concepts. It explains what means, error bars and statistical significance can tell us about the results. |
| Methods and Tools | Each entry explains how a technique, test or program works and what the results mean. Citations beside the paper count link to the original PDF page and any reported version. |
| Lab Research and Projects | This chapter explains the questions the lab has explored and how your project connects to that work. |
| Paper Reading Guide | Each question links to a numbered reference. The first author and year appear below the question when both are available in the paper. |
| References | Each numbered entry lists the paper’s title and source. Verified quotations include the original PDF page number. |

The handbook introduces up to two levels of background concepts, starting with the broadest. For example, when the striatum and external globus pallidus appear together, a diagram shows how they connect within the basal ganglia. Diagrams require no extra AI calls.

In Korean handbooks, headings pair abbreviations from the papers with their full English names. The Korean translation appears once in smaller type underneath. When an abbreviation has multiple meanings, the full English names distinguish them.

Word’s Navigation pane lists chapter and section headings. Each citation, such as `[1]`, links to the matching entry in the reference list at the end.

The document uses A4 pages with 2.54 cm (1 inch) margins on all sides and single-spaced, 11-point body text. Page counts vary with the number of topics and papers, available fonts and print settings.

## Getting started

1. On the web, use the existing `/en/tools/hypothesis-maker` or `/tools/hypothesis-maker` route. For the Windows app, see the installation instructions below.
2. Choose your language, API provider and model. Enter your own key. Select **?** beside the model to estimate the cost of one report for 1, 5 or 10 lab papers. Once you select files, the estimate uses the counts of lab and external papers.
3. Choose at least one lab PDF with readable text. Put external recommendations in the separate reference group. Web uploads allow up to 20 files per group, 50 MB per file and 500 MB in total. The desktop app searches subfolders and treats papers in both selections as external.
4. On the web, select **Identify Projects** and choose your document language. On desktop, you can use **Find projects** and **Choose from list**. Select a topic or type an assigned project to see it first, alongside the broader research.
5. Explanations emphasize prerequisites and examples for beginners, interpreting papers and data for students with some background, and comparisons to familiar methods for experienced readers. You may leave lab name, major, experience, known skills, goal, project and supervisor’s instructions blank. The lab name appears only if you provide it.
6. On the web, check the cost notice and select **Create my handbook**. On desktop, choose a destination folder and select **Create Your Lab Handbook**. A review entered in the desktop app appears only in your handbook.

## Saving and retrying

- **Web** — Select **Download Word document**. Use the same browser to recover results or retry while the session is active. Save the handbook before the session expires.
- **Desktop** — Look for `Your Lab Handbook/Your Lab Handbook.docx` inside the folder you chose. If the subfolder already exists, the app creates a new one such as `Your Lab Handbook (2)`. Select **Open handbook** to read the document or **Open folder** to locate it. Each retry saves to a new folder so edits in earlier copies are preserved.
- If a chapter fails, you can still read the completed chapters in one document. The results identify missing chapters and explain what happened. A successful retry produces a new handbook that includes the recovered chapters.
- If only Word generation or saving failed, rebuild from the existing analysis without an API call. For analysis failures, check the reason and retry failed requests. Those requests may incur charges.
- The desktop app keeps the current analysis in memory while open. Editing only your review and rebuilding with the same papers and settings reuses completed analysis. Finish retries before starting a different analysis or closing the app.

## Sources and interpretation

- The app samples up to **24,000 characters per paper** across the pages of long PDFs. It flags partial coverage and pages without readable text. A scan or locked file may require a searchable, readable copy.
- A verified excerpt’s `PDF p.` counts from page 1 of the original PDF. The Word footer counts pages in that handbook file. Check important claims against the original because AI explanations may be inaccurate.
- The app also checks the PDF text outside the excerpts for evidence of software use. It groups spelling variants such as `ImageJ` and `Image J` and counts each tool once per paper. The denominator includes successfully analyzed lab papers only. External papers do not contribute to the lab’s method or equipment counts.
- This handbook helps you understand the papers. Published use does not establish current equipment access or project status. Ask a senior student if you need to know what is still in use.

## Hypothesis Maker on the web

Choose [Hypothesis Maker](https://hellomymouse.com/en/tools/hypotheses) directly below Research Starter Kit on the homepage. Upload lab and reference papers separately, then optionally select a project. The `Hypothesis Report.docx` compares H1–H7 with the original impact ratings, source papers and supporting evidence.

Each hypothesis is compared with findings in the uploaded excerpts. The report connects a prediction to an indicator and explains what a different outcome could mean. One additional request groups only flagged items, such as repeated findings or unsupported predictions of effect size. If the issue remains, the report shows **Rating pending** with a reason. Ratings do not establish novelty or predict success.

Each tool runs its own analysis and makes separate model calls. Retries within a job reuse saved paper analyses and completed hypotheses. If only Word rendering fails, you can retry without another model call.

## API costs and key storage

Web estimates include one key check and one project scan. Desktop estimates include a scan only when selected. Each paper is analyzed once. Starter Kit explains concepts and methods in separate batches of up to four items each, drawn from lab papers. The single request previously used for exercises now provides tailored background concepts and examples of how to interpret results. Hypothesis Maker requests all seven hypotheses together. Word export is free.

The two examples assume roughly 6,000 or 24,000 characters per English paper. For Starter Kit they assume one or four new concepts and as many new methods per lab paper. Both languages show estimates in US dollars (USD). Actual charges can fall outside this range depending on the text, output, reasoning, retries and account tier.

Even a small set of papers can exceed a per-minute token or request limit, a daily allowance or your credit balance. Wait before retrying a rate limit. Check the daily reset time or the provider’s billing settings if your quota or credits are exhausted.

| Provider | Default model | API keys | Pricing |
|---|---|---|---|
| Anthropic | Claude Sonnet 5.6 | [Get key](https://platform.claude.com/keys/api-keys) | [Pricing](https://platform.claude.com/docs/en/about-claude/pricing) |
| OpenAI | GPT-6.1 Terra | [Get key](https://platform.openai.com/api-keys) | [Pricing](https://developers.openai.com/api/docs/pricing) |
| Google | Gemini 3.5 Flash Lite | [Get key](https://aistudio.google.com/apikey) | [Pricing](https://aistudio.google.com/docs/pricing) |
| OpenRouter | `openrouter/free` | [Get key](https://openrouter.ai/settings/keys) | [Free model routing](https://openrouter.ai/openrouter/free) |

API costs depend on the model and the number of input and output tokens. Gemini free access and [request limits](https://aistudio.google.com/docs/rate-limits) vary by model and project tier. OpenRouter selects an available free model for each request, so quality and response time can vary. [Usage limits](https://openrouter.ai/docs/api_reference/limits) apply.

Paper analysis and writing each use requests. When Gemini reports a temporary per-minute limit during report generation, the tool waits and retries that request once. Daily limits stop automatic retries. If another Gemini model runs out of daily quota, select **Continue with Flash Lite** on the web, or change models and select **Retry failed items** on desktop. The new model’s limits and rates apply.

The desktop app uses `keyring` to save each provider’s API key in your operating system’s credential store. It leaves the key field blank in the settings file. If the store is unavailable, enter the key again next time. On shared computers, remove the `HypothesisMaker` credentials after use.

Analysis requires an internet connection and an API key. Use only papers and details you can share with the selected provider. Enter credentials only in the API key field.

## Web samples and privacy

The [sample handbook](https://hellomymouse.com/samples/handbook-en.docx) explores reward learning and habit formation through five published papers from Doo-Sup Choi’s lab. The [sample hypothesis report](https://hellomymouse.com/samples/hypotheses-en.docx) uses fictional papers. Both are free to download without an API key.

Turn off recovery on shared computers. Browser recovery expires after 24 hours. The server periodically removes inactive sessions after 6 hours and inactive jobs after 24 hours. A linked job can keep the PDF longer. Once a job finishes, use **Delete my data and clear API key** to remove the current tool’s server files and browser records. Scheduled cleanup clears the separate reply contact on new error reports after 30 days. See [Privacy and data use](https://hellomymouse.com/en/privacy) for exceptions and scope.

### Server configuration

- Homepage reviews and the guestbook use the existing Google Sheets connection. New posts get an ID and editing metadata. Existing rows in `Reviews` stay intact. Guestbook messages use a separate `Guestbook` tab. Keep the underlying spreadsheet private. Administrative review creation and deletion require a Bearer token matching the server’s `REVIEW_ADMIN_TOKEN`. Both administrative actions are disabled when unset. Keep this value out of the frontend.
- On Railway, the site domain and its www variant are allowed by default. Use `CORS_EXTRA_ORIGINS` for additional comma-separated HTTPS origins. Set Uvicorn’s `FORWARDED_ALLOW_IPS` only to trusted proxy addresses. Rate limits apply per process.
- Both analysis tools use a fresh CSP nonce per request. After deployment, check the cost table and model selection on all four localized pages.

## Windows installation

**Executable** — Double-click `Research Starter Kit.exe`. Python is not required. To open DOCX files, use Word or another compatible application.

**From source** — Use Python 3.11 or later with Tkinter. We recommend Python 3.14 on Windows. Run these commands in PowerShell.

```powershell
cd Hypothesis-Finder
python -m venv venv
.\venv\Scripts\python.exe -m pip install -r requirements.txt
.\venv\Scripts\python.exe main.py
```

Developers can run the desktop tests and build `dist/Research Starter Kit.exe` with these commands.

```powershell
.\venv\Scripts\python.exe -m unittest gui.test_app
.\venv\Scripts\python.exe -m PyInstaller build.spec
```

## Project structure

| Path | Purpose |
|---|---|
| `main.py`, `gui/` | Desktop entry point, interface, pricing and tests |
| `config.py`, `backend/config.py` | Desktop preferences, key storage and model selection |
| `analyzer/`, `parser/` | Desktop provider clients, PDF reading and project discovery |
| `backend/handbook/` | Shared analysis, chapters, Word generation and validation |
| `backend/main.py`, `frontend/app/` | Web sessions, API, downloads and interface |
| `build.spec`, `requirements.txt` | Windows build and Python dependencies |

## Offline checks and examples

Run from the repository root with backend and frontend development dependencies installed. The sample generator uses synthetic papers and mock responses.

```powershell
rtk python -m unittest discover -s backend/tests
rtk python backend/tests/handbook_samples.py
rtk npm --prefix frontend run test:handbook
rtk npm --prefix frontend run build
```

Look in `build/handbook/single` for `en` (one mathematics paper), `ko` (five imaging papers and one external paper) and `long` (twenty lab papers and one external paper). Web recovery requires session files to remain on the same server. Enter your API key again when switching to a new Windows computer.

## Tool reviews and guestbook

Choose Research Starter Kit or Hypothesis Maker in [Tool reviews](https://hellomymouse.com/en#reviews) to leave a rating or a review without a report or an API key. Each tool has its own reviews and average rating. Public nicknames may appear in that tool’s background. Reviews that predate Starter Kit appear under Hypothesis Maker.

The [Guestbook](https://hellomymouse.com/en#guestbook) is separate from tool reviews. All posts are public. Leave the nickname blank to post anonymously. A password of 8–128 characters is required for guestbook posts and optional for reviews. You can edit or delete a post yourself only if you set a password when posting. Lost passwords cannot be recovered.

> "연구실에서 나간 논문들을 한눈에 볼 수 있고 어떤 실험을 하는 곳인지 이해하는데 도움이 될 것 같아요"
> — @김진영

---

## Contact

- Threads: **@hellomymouse**
- Email: **kby930@gmail.com**
