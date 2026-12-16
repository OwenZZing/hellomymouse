# Research Starter Kit — User Guide (English)

> A lab orientation guide for new graduate students
> Made by @hellomymouse · kby930@gmail.com

---

## What is this?

A tool for new graduate students (or undergraduate interns) joining a research lab.  
Drop your lab's PDF papers into a folder, and the AI automatically produces a Word document containing:

- Lab project list and overview
- "What is research?" intro section (written for undergrad-level readers)
- Lab techniques and equipment with plain-language explanations
- Individual paper summaries, sources, verified excerpts and PDF page numbers
- Number of papers using each software tool
- 7 research hypothesis candidates (H1–H6: safe/incremental, H7: trendy)
  - Each includes: impact stars, estimated timeline, evaluation metrics, baseline, and fallback plan
- Cost estimates (KRW, Korean market)
- PI confirmation checklist
- Background Knowledge Guide (core concepts / keywords / recommended journals)
- First 3-month roadmap

---

## ⚠ Always Check with Your Seniors Before Running Experiments

The AI analyzes only what is written in the papers. **There is often a large gap between what's published and current lab reality.**  
Before pursuing any hypothesis, confirm the following with a senior student or your advisor:

| Check | Why It Matters |
|-------|----------------|
| **Is the robot / equipment / sensor from the paper still in the lab?** | Hardware gets upgraded, replaced, or breaks down over time |
| **Can I actually use it?** | Parts may have been moved to another robot or project |
| **Is the experiment environment ready? (GPU servers, simulator licenses, etc.)** | Infrastructure changes |
| **Does this hypothesis align with the lab's current direction?** | AI-generated hypotheses are candidates, not guarantees |

> If hardware access is uncertain, refer to the **Fallback Plan** in each hypothesis for simulation alternatives (Isaac Gym, Gazebo, MuJoCo, etc.).

---

## No API Credits? — Manual Generation via Claude Code

If your API credits run out or you've hit your daily limit,  
you can generate the same report format by **pasting paper abstracts directly into Claude Code**.

### How it works

1. Copy the abstracts from your lab's papers  
2. Ask Claude Code something like:

```
Assigned project: [project name]
Please generate a Research Starter Kit report based on the abstracts below.
Papers folder: [folder path]

[paste abstracts here]
```

3. Claude writes a one-off report-generator script for you (save it inside a dedicated folder, e.g. `scratch/`, **not** at the repo root)
4. Run the script to produce the `.docx`:

```bash
python scratch/your_report_script.py
```

> Deprecated root-level scripts like `generate_report_*.py` have been moved to `../legacy_archive/`. Do not run them — they drift from the current app and are no longer maintained.

### Comparison

| | Program (API) | Claude Code manual |
|---|---|---|
| Paper analysis | Up to 24,000 characters per paper | Abstract-level |
| Speed | 3–10 min, automated | Instant after Claude responds |
| Cost | API credits | Depends on your Claude Code plan and usage |
| Output format | Same (.docx) | Same (.docx) |

> Output files land under `Output/` as `Research_Starter_Kit_<name>.docx`.

---

## Installation

Both installation options require an internet connection and an API key for AI analysis.

### Option A: Executable (recommended, no Python needed)

Double-click `Research Starter Kit.exe`. No installation required.

### Option B: Run from source (developers)

Use Python 3.11 or later with Tkinter. We recommend Python 3.14 on Windows. Run these commands in PowerShell.

```powershell
cd Hypothesis-Finder
python -m venv venv
.\venv\Scripts\python.exe -m pip install -r requirements.txt
.\venv\Scripts\python.exe main.py
```

---

## How to Use

### Step 1 — Gather Papers
Collect as many recent (last 5 years) PDF papers from your lab as possible into a single folder.  
**10–20 papers** is ideal. Fewer papers reduce analysis quality.

### Step 2 — Enter Your API Key
Select a provider at the top of the window and enter its API key.

| Provider | Default model | API keys | Pricing |
|---|---|---|---|
| Anthropic | Claude Sonnet 5.5 | [Get key](https://platform.claude.com/keys/api-keys) | [Pricing](https://platform.claude.com/docs/en/about-claude/pricing) |
| OpenAI | GPT-6.1 Terra | [Get key](https://platform.openai.com/api-keys) | [Pricing](https://developers.openai.com/api/docs/pricing) |
| Google | Gemini 4 Hydrogen | [Get key](https://aistudio.google.com/apikey) | [Pricing](https://aistudio.google.com/docs/pricing) |
| OpenRouter | `openrouter/free` | [Get key](https://openrouter.ai/settings/keys) | [Free model routing](https://openrouter.ai/openrouter/free) |

API costs depend on the model and the number of input and output tokens. Gemini free access and [request limits](https://aistudio.google.com/docs/rate-limits) vary by model and project tier. OpenRouter selects an available free model for each request, so quality and response time can vary. [Usage limits](https://openrouter.ai/docs/api_reference/limits) apply.

The desktop app uses `keyring` to save each provider’s API key in your operating system’s credential store. It leaves the key field blank in the settings file. If the store is unavailable, enter the key again next time. On shared computers, remove the `HypothesisMaker` credentials after use.

### Step 3 — Select Lab Papers Folder
Click **Browse** next to "Lab Papers Folder" and select the folder containing your PDFs.

### Step 4 — (Optional) Add Reference Papers
Select a separate folder for papers recommended by your supervisor. These papers are excluded from the lab’s equipment and techniques inventory.

### Step 5 — Detect Lab Projects (Stage 0)
Click **"🔍 Detect Project List"**.  
The AI reads only titles and abstracts to identify lab projects. (30 sec–1 min)

### Step 6 — Select Your Assigned Project
- If your professor assigned you a specific project, select it from the list or type it directly.
- Leave blank to analyze all projects equally.

### Step 7 — (Optional) Professor's Instructions
Enter any additional guidance your professor has given: preferred methods, specific papers to reference, target direction, etc.

### Step 8 — Choose a mode
The app samples sections of long papers and analyzes up to 24,000 characters per paper. Page numbers start at the first page of the PDF.

- In **standard mode**, click **분석 시작** to prepare a full report with seven AI hypotheses.
- Select **독립적 사고 모드** (independent thinking) before starting to read the lab overview, background and paper excerpts first. Enter three distinct limitations and your own hypothesis. Click **내 가설에 AI 피드백 받기** to send your responses to the selected AI provider for feedback. You can stop there or choose **AI 가설 7개 공개하기** to generate seven AI hypotheses and include them in the report.

### Step 9 — Save and Open
When analysis completes, choose a save location and click **"📄 Generate Report"**.  
Open the `.docx` file in Microsoft Word.

---

## Impact Star Rating Guide

| Stars | Meaning |
|-------|---------|
| ★☆☆☆☆ | Barely passable thesis. Expect heavy committee criticism |
| ★★☆☆☆ | Solid enough to graduate. Job market needs other credentials |
| ★★★☆☆ | Strong thesis. Explainable to employers as a key credential |
| ★★★★☆ | Takes longer, but you'll have your pick of positions when done |
| ★★★★★ | Field-changing paper. Worth it even if it takes 5+ years |

> ※ Time estimates assume you already know the techniques involved.  
> Add **2–3×** for learning curve when working with new methods.

---

## Disclaimer

- This tool produces **AI-generated drafts**. Content may be inaccurate or incomplete.
- Hypothesis ratings and timelines are AI estimates. Always **verify with your advisor and senior lab members**.
- Clearly state this is an AI-generated draft if you share it with your professor.
- Keep your API key secure and do not share it.

---

## Building the exe (developers)

```powershell
.\venv\Scripts\python.exe -m PyInstaller build.spec
```

The finished executable will be at `dist/Research Starter Kit.exe`.

---

## Project Structure

```
Hypothesis-Finder/
├── main.py                  # Entry point
├── config.py                # Config load/save
├── requirements.txt
├── gui/
│   ├── app.py               # Main window
│   └── widgets.py           # Custom widgets
├── parser/
│   ├── pdf_reader.py        # PDF text extraction (PyMuPDF)
│   └── section_splitter.py  # Section detection
├── analyzer/
│   ├── api_client.py        # Claude / OpenAI / Gemini / OpenRouter client
│   ├── prompts.py           # Stage 0 / 1 / 2 prompts
│   └── processor.py         # Analysis pipeline
├── report/
│   ├── docx_builder.py      # JSON → Word document
│   └── templates.py         # Style constants
├── build.spec               # PyInstaller build config
├── README_KO.md             # Korean user guide
└── README_EN.md             # This file
```

---

## User Reviews

> "연구실에서 나간 논문들을 한눈에 볼 수 있고 어떤 실험을 하는 곳인지 이해하는데 도움이 될 것 같아요"
> — @김진영

---

## Contact

- Threads: **@hellomymouse**
- Email: **kby930@gmail.com**
